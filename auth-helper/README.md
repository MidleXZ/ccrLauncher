# CCR Minecraft authentication bridge

This small Java process calls the public MinecraftAuth 5.0.2 API. Its default `JavaAuthManager`
configuration uses the library's Minecraft Java title-auth settings and device-code flow; CCR does
not substitute another launcher's OAuth client ID. The helper is deliberately separate from the
Electron application and communicates over newline-delimited JSON on standard input/output.

MinecraftAuth is licensed under LGPL-3.0. Its source and license are available at
https://github.com/RaphiMC/MinecraftAuth. The runtime dependency jars are distributed separately in
`runtime/lib`; run `./gradlew stageRuntime` after changing the helper or dependency version.

The helper has two modes:

- `login`: emits a device code, waits for approval, then emits a Minecraft session and serialized
  refresh state.
- `session`: reads the serialized refresh state from stdin, refreshes it, and emits the session.
