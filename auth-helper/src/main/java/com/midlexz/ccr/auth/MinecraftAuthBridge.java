package com.midlexz.ccr.auth;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.lenni0451.commons.httpclient.HttpClient;
import net.raphimc.minecraftauth.MinecraftAuth;
import net.raphimc.minecraftauth.java.JavaAuthManager;
import net.raphimc.minecraftauth.java.model.MinecraftProfile;
import net.raphimc.minecraftauth.java.model.MinecraftToken;
import net.raphimc.minecraftauth.msa.model.MsaDeviceCode;
import net.raphimc.minecraftauth.msa.service.impl.DeviceCodeMsaAuthService;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.function.Consumer;

/** Small line-oriented process bridge around MinecraftAuth's documented Java API. */
public final class MinecraftAuthBridge {
    private static final Gson GSON = new Gson();
    private static final String USER_AGENT = "CCRLauncher/0.1.0";

    private MinecraftAuthBridge() {}

    public static void main(String[] args) {
        try {
            if (args.length != 1) throw new IllegalArgumentException("Expected login or session mode.");
            if ("login".equals(args[0])) {
                login();
            } else if ("session".equals(args[0])) {
                refreshSession();
            } else {
                throw new IllegalArgumentException("Unknown auth helper mode.");
            }
        } catch (Throwable error) {
            JsonObject response = new JsonObject();
            response.addProperty("type", "error");
            response.addProperty("message", readableMessage(error));
            emit(response);
            System.exit(2);
        }
    }

    private static void login() throws Exception {
        HttpClient http = MinecraftAuth.createHttpClient(USER_AGENT);
        Consumer<MsaDeviceCode> onDeviceCode = code -> {
            JsonObject response = new JsonObject();
            response.addProperty("type", "device_code");
            response.addProperty("userCode", code.getUserCode());
            response.addProperty("verificationUri", code.getDirectVerificationUri());
            response.addProperty("expiresAt", code.getExpireTimeMs());
            emit(response);
        };

        JavaAuthManager auth = JavaAuthManager.create(http)
            .login(DeviceCodeMsaAuthService::new, onDeviceCode);
        emitSession(auth);
    }

    private static void refreshSession() throws Exception {
        StringBuilder input = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) input.append(line);
        }
        if (input.length() == 0) throw new IllegalArgumentException("Missing saved authentication state.");

        HttpClient http = MinecraftAuth.createHttpClient(USER_AGENT);
        JsonObject saved = JsonParser.parseString(input.toString()).getAsJsonObject();
        JavaAuthManager auth = JavaAuthManager.fromJson(http, saved);
        emitSession(auth);
    }

    private static void emitSession(JavaAuthManager auth) throws Exception {
        MinecraftToken token = auth.getMinecraftToken().getUpToDate();
        MinecraftProfile profile = auth.getMinecraftProfile().getUpToDate();

        JsonObject response = new JsonObject();
        response.addProperty("type", "success");
        response.addProperty("accessToken", token.getToken());
        response.addProperty("expiresAt", token.getExpireTimeMs());
        response.addProperty("uuid", profile.getId().toString());
        response.addProperty("name", profile.getName());
        response.add("authData", JavaAuthManager.toJson(auth));
        emit(response);
    }

    private static synchronized void emit(JsonObject response) {
        System.out.println(GSON.toJson(response));
        System.out.flush();
    }

    private static String readableMessage(Throwable error) {
        Throwable current = error;
        while (current.getCause() != null && current.getCause() != current) current = current.getCause();
        String message = current.getMessage();
        return message == null || message.trim().isEmpty() ? current.getClass().getSimpleName() : message;
    }
}
