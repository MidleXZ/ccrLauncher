//! Client for the ccrLauncher backend.
//!
//! The Electron main process stays the launcher engine (services, downloads,
//! auth, game launching) and exposes a token-authenticated HTTP bridge
//! (see src/main/bridge.ts). This client speaks to it over plain HTTP/1.1
//! on loopback — no extra dependencies. Set CCR_DEMO=1 to run against
//! built-in demo data instead (used for headless screenshots).

use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Clone, Debug)]
pub enum Client {
    Real { port: u16, token: String },
    Demo,
}

impl Client {
    /// Finds bridge.json (written by the backend next to the executable's
    /// working directory and in the app's userData folder).
    pub fn discover() -> Result<Client, String> {
        let mut candidates: Vec<std::path::PathBuf> = Vec::new();
        if let Ok(file) = std::env::var("CCR_BRIDGE_FILE") {
            candidates.push(file.into());
        }
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("bridge.json"));
        }
        if let Ok(appdata) = std::env::var("APPDATA") {
            candidates.push(
                std::path::Path::new(&appdata)
                    .join("ccrLauncher")
                    .join("bridge.json"),
            );
            candidates.push(
                std::path::Path::new(&appdata)
                    .join("ccr-launcher")
                    .join("bridge.json"),
            );
        }
        if let Ok(home) = std::env::var("HOME") {
            candidates.push(std::path::Path::new(&home).join(".config/ccrLauncher/bridge.json"));
        }
        for path in candidates {
            let Ok(text) = std::fs::read_to_string(&path) else {
                continue;
            };
            let Ok(info) = serde_json::from_str::<Value>(&text) else {
                continue;
            };
            let (Some(port), Some(token)) = (
                info.get("port").and_then(Value::as_u64),
                info.get("token").and_then(Value::as_str),
            ) else {
                continue;
            };
            return Ok(Client::Real {
                port: port as u16,
                token: token.to_string(),
            });
        }
        Err(
            "Backend bridge not found. Start the launcher with run-rust.bat \
             (it launches the backend first), or set CCR_BRIDGE_FILE."
                .to_string(),
        )
    }

    /// Calls a WindowApi method (the same names the preload exposes) or a
    /// bridge fast path (`config:get`, `tasks:list`, `launch:getState`).
    pub fn call(&self, method: &str, args: &Value, timeout_secs: u64) -> Result<Value, String> {
        match self {
            Client::Demo => demo_call(method, args),
            Client::Real { port, token } => {
                let body = json!({ "token": token, "method": method, "args": args }).to_string();
                let request = format!(
                    "POST /rpc HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\
                     Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let mut stream = TcpStream::connect(("127.0.0.1", *port)).map_err(|e| {
                    format!("Cannot reach the launcher backend on port {port}: {e}")
                })?;
                let timeout = Duration::from_secs(timeout_secs.max(1));
                stream.set_write_timeout(Some(timeout)).ok();
                stream.set_read_timeout(Some(timeout)).ok();
                stream
                    .write_all(request.as_bytes())
                    .map_err(|e| e.to_string())?;
                let mut raw = Vec::new();
                stream.read_to_end(&mut raw).map_err(|e| e.to_string())?;
                let text = String::from_utf8_lossy(&raw);
                let Some(split) = text.find("\r\n\r\n") else {
                    return Err("Malformed response from the launcher backend.".into());
                };
                let (headers, body_text) = text.split_at(split + 4);
                let decoded;
                let body_text = if headers
                    .to_lowercase()
                    .contains("transfer-encoding: chunked")
                {
                    decoded = decode_chunked(body_text);
                    &decoded
                } else {
                    body_text
                };
                let value: Value = serde_json::from_str(body_text)
                    .map_err(|e| format!("Bad response from the launcher backend: {e}"))?;
                if value.get("ok").and_then(Value::as_bool) == Some(true) {
                    Ok(value.get("result").cloned().unwrap_or(Value::Null))
                } else {
                    Err(value
                        .get("error")
                        .and_then(Value::as_str)
                        .unwrap_or("Backend call failed")
                        .to_string())
                }
            }
        }
    }

    /// Tells the Electron backend to quit (called when the window closes).
    pub fn shutdown(&self) {
        if let Client::Real { port, token } = self {
            let body = json!({ "token": token }).to_string();
            let request = format!(
                "POST /shutdown HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\n\
                 Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            if let Ok(mut stream) = TcpStream::connect(("127.0.0.1", *port)) {
                stream.set_write_timeout(Some(Duration::from_secs(2))).ok();
                stream.set_read_timeout(Some(Duration::from_secs(2))).ok();
                let _ = stream.write_all(request.as_bytes());
                let mut sink = [0u8; 512];
                let _ = stream.read(&mut sink);
            }
        }
    }
}

fn decode_chunked(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    loop {
        let Some(nl) = rest.find("\r\n") else { break };
        let Ok(size) = usize::from_str_radix(rest[..nl].trim(), 16) else {
            break;
        };
        if size == 0 {
            break;
        }
        let start = nl + 2;
        let end = (start + size).min(rest.len());
        out.push_str(&rest[start..end]);
        let next = (end + 2).min(rest.len());
        rest = &rest[next..];
    }
    out
}

// ---------------------------------------------------------------------------
// Demo data (CCR_DEMO=1): just enough to render every page without a backend.
// ---------------------------------------------------------------------------

fn demo_config() -> Value {
    json!({
        "version": 1, "onboarded": true,
        "profile": { "username": "Steve", "uuid": "00000000-0000-0000-0000-000000000001", "mode": "offline" },
        "settings": {
            "javaPath": "", "memoryMinMb": 1024, "memoryMaxMb": 4096, "gameRoot": "",
            "accent": "cyan", "jvmArgs": "", "wrapperCommand": "", "curseforgeKey": "",
            "showSnapshots": false, "closeLauncherOnPlay": false
        },
        "instances": [
            { "id": "i1", "name": "Survival World", "gameVersion": "1.21.4", "loader": "fabric",
              "loaderVersion": "0.16.9", "createdAt": 1734300000000i64, "lastPlayed": 1765800000000i64,
              "playTimeMs": 7200000, "accent": "#a78bfa", "pinned": true,
              "memoryMinMb": 1024, "memoryMaxMb": 4096, "modCount": 2 },
            { "id": "i2", "name": "Modpack Adventures", "gameVersion": "1.20.1", "loader": "neoforge",
              "loaderVersion": "47.1.0", "createdAt": 1734300000000i64,
              "playTimeMs": 3600000, "accent": "#fbbf24",
              "memoryMinMb": 2048, "memoryMaxMb": 8192, "modCount": 48 },
            { "id": "i3", "name": "Vanilla+", "gameVersion": "1.21.4", "loader": "vanilla",
              "createdAt": 1734300000000i64, "playTimeMs": 600000, "accent": "#59dd8c",
              "memoryMinMb": 512, "memoryMaxMb": 2048, "modCount": 0 }
        ],
        "activeInstanceId": "i1"
    })
}

fn demo_mod(n: u32) -> Value {
    json!({
        "id": format!("mod{n}"), "source": "modrinth", "name": format!("Example Mod {n}"),
        "slug": format!("example-{n}"), "author": "MidleXZ",
        "summary": "A sample mod used by the demo data of the Rust front-end.",
        "iconUrl": null, "downloads": 123456 * n as i64, "follows": 4321 * n as i64,
        "categories": ["utility"], "gameVersions": ["1.21.4"], "loaders": ["fabric"],
        "updatedAt": "2026-12-01", "projectUrl": "https://example.invalid", "featured": true
    })
}

fn demo_call(method: &str, args: &Value) -> Result<Value, String> {
    Ok(match method {
        "bootstrap" => json!({
            "appVersion": env!("CARGO_PKG_VERSION"), "onlineAvailable": false, "config": demo_config(),
            "versions": [
                { "id": "1.21.4", "type": "release", "releaseTime": "2024-12-03" },
                { "id": "1.21.1", "type": "release", "releaseTime": "2024-08-08" },
                { "id": "1.20.1", "type": "release", "releaseTime": "2023-06-12" }
            ],
            "java": { "path": "java", "found": true, "version": "21.0.5", "vendor": "Microsoft", "major": 21 },
            "paths": { "userData": "demo", "instanceRoot": "demo/instances", "minecraftRoot": "demo/minecraft", "logs": "demo/logs" },
            "platform": "demo"
        }),
        "config:get" => demo_config(),
        "tasks:list" => json!([]),
        "auth:getState" => json!({
            "status": "waiting", "userCode": "DEMO1234", "verificationUri": "https://www.microsoft.com/link"
        }),
        "launch:getState" => json!({ "state": { "status": "idle" }, "logs": [] }),
        "searchMods" => {
            json!({ "results": [demo_mod(1), demo_mod(2), demo_mod(3), demo_mod(4)], "total": 4 })
        }
        "featuredMods" => json!([demo_mod(1), demo_mod(2), demo_mod(3), demo_mod(4)]),
        "installedMods" => json!([
            { "id": "m1", "fileName": "sodium.jar", "name": "Sodium", "source": "modrinth",
              "contentType": "mod", "projectId": "m1", "enabled": true, "size": 1200000, "installedAt": 1765800000000i64 },
            { "id": "m2", "fileName": "lithium.jar", "name": "Lithium", "source": "modrinth",
              "contentType": "mod", "projectId": "m2", "enabled": false, "size": 900000, "installedAt": 1765800000000i64 }
        ]),
        "loaderVersions" => json!([
            { "version": "0.16.9", "stable": true },
            { "version": "0.15.0", "stable": false }
        ]),
        "getModProject" => json!({
            "result": demo_mod(1), "description": "Example", "body": "A longer body about the example mod.",
            "gallery": [], "websiteUrl": "", "sourceUrl": "",
            "versions": [{ "id": "v1", "fileName": "example.jar", "url": "", "size": 1200000,
                           "gameVersions": ["1.21.4"], "loaders": ["fabric"], "versionNumber": "1.0.0",
                           "releaseType": "release", "dependencies": [] }]
        }),
        "curseforgeStatus" => json!({ "connected": false }),
        "detectJava" => {
            json!({ "path": "java", "found": true, "version": "21.0.5", "vendor": "Microsoft", "major": 21 })
        }
        "updateSettings" => demo_call("bootstrap", args)?,
        "createInstance" => {
            let mut instance = args[0].clone();
            instance["id"] = json!("demo-new");
            instance
        }
        _ => Value::Null,
    })
}

// ---------------------------------------------------------------------------
// Wire types (mirrors src/shared/types.ts)
// ---------------------------------------------------------------------------

pub fn from_value<T: serde::de::DeserializeOwned>(value: &Value) -> Result<T, String> {
    serde_json::from_value(value.clone()).map_err(|e| e.to_string())
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BootstrapData {
    pub app_version: String,
    pub online_available: bool,
    pub config: AppConfig,
    pub versions: Vec<GameVersion>,
    pub java: JavaInfo,
    pub paths: Paths,
    pub platform: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    pub version: i64,
    pub onboarded: bool,
    pub profile: Profile,
    pub settings: Settings,
    pub instances: Vec<Instance>,
    pub active_instance_id: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Profile {
    pub username: String,
    pub uuid: String,
    pub mode: String,
    pub skin_url: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AuthState {
    pub status: String,
    pub user_code: String,
    pub verification_uri: String,
    pub message: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub java_path: String,
    pub memory_min_mb: i64,
    pub memory_max_mb: i64,
    pub game_root: String,
    pub accent: String,
    pub jvm_args: String,
    pub wrapper_command: String,
    pub curseforge_key: String,
    pub show_snapshots: bool,
    pub close_launcher_on_play: bool,
    #[serde(skip)]
    pub username: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Instance {
    pub id: String,
    pub name: String,
    pub game_version: String,
    pub loader: String,
    pub loader_version: Option<String>,
    pub created_at: i64,
    pub last_played: Option<i64>,
    pub play_time_ms: i64,
    pub accent: String,
    pub pinned: Option<bool>,
    pub memory_min_mb: i64,
    pub memory_max_mb: i64,
    pub mod_count: Option<i64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GameVersion {
    pub id: String,
    #[serde(rename = "type")]
    pub typ: String,
    pub release_time: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct JavaInfo {
    pub path: String,
    pub found: bool,
    pub version: Option<String>,
    pub vendor: Option<String>,
    pub major: Option<i64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Paths {
    pub user_data: String,
    pub instance_root: String,
    pub minecraft_root: String,
    pub logs: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Task {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub detail: Option<String>,
    pub progress: f64,
    pub indeterminate: Option<bool>,
    pub status: String,
    pub instance_id: Option<String>,
    pub created_at: i64,
    pub finished_at: Option<i64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LaunchState {
    pub instance_id: Option<String>,
    pub status: String,
    pub message: Option<String>,
    pub code: Option<i64>,
    pub started_at: Option<i64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LogLine {
    pub stream: String,
    pub text: String,
    pub time: i64,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModResult {
    pub id: String,
    pub source: String,
    pub content_type: Option<String>,
    pub name: String,
    pub slug: String,
    pub author: String,
    pub summary: String,
    pub icon_url: Option<String>,
    pub downloads: i64,
    pub follows: i64,
    pub categories: Vec<String>,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub updated_at: Option<String>,
    pub project_url: String,
    pub featured: Option<bool>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModFile {
    pub id: String,
    pub file_name: String,
    pub url: String,
    pub size: i64,
    pub game_versions: Vec<String>,
    pub loaders: Vec<String>,
    pub version_number: String,
    pub release_type: String,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModProject {
    pub result: ModResult,
    pub description: String,
    pub body: String,
    pub gallery: Vec<String>,
    pub website_url: String,
    pub source_url: String,
    pub versions: Vec<ModFile>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InstalledMod {
    pub id: String,
    pub file_name: String,
    pub name: String,
    pub source: String,
    pub content_type: Option<String>,
    pub project_id: Option<String>,
    pub version_number: Option<String>,
    pub icon_url: Option<String>,
    pub enabled: bool,
    pub size: i64,
    pub installed_at: i64,
}
