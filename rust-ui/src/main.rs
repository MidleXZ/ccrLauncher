//! ccrLauncher — native front-end.
//!
//! The entire interface is drawn by rust-glass (the crate in
//! `liquid glass/crates/rust-glass`): its Panel, nav_list, Slider, Toggle,
//! Segmented, ComboBox, TextEdit, modal, alert, Window, ScrollArea and
//! toast widgets, with the real glass materials (REGULAR / THICK / CLEAR /
//! LENS / BLOB) bending the wallpaper behind them.
//!
//! Launcher logic stays in the existing TypeScript backend
//! (src/main), reached over the local bridge in src/main/bridge.ts.
//! Run with run-rust.bat. CCR_DEMO=1 uses built-in demo data.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, Sender};
use std::time::Duration;

use rust_glass::context::Cursor;
use rust_glass::prelude::*;
use rust_glass::widgets::press::PressEffect;
use rust_glass::WindowIcon;
use serde_json::{json, Value};

mod artwork;
mod sidebar;
mod frame;
mod backend;
mod theme;
use theme::*;
use backend::*;

/// The launcher's action color, used for play buttons and live status.
const GREEN: Color = Color::hex(0x59DD8C);
/// Deep ink that sits on the green action color.
const GREEN_INK: Color = Color::hex(0x07130B);
/// Height of the floating top bar.
const TOPBAR_H: f32 = 64.0;
/// Room for full navigation labels, even at the minimum window size.
const RAIL_W: f32 = 206.0;
/// Gap between the window edge and the panes.
const MARGIN: f32 = 14.0;

const NAV: [(Icon, &str); 7] = [
    (Icon::Home, "Home"),
    (Icon::Layers, "Instances"),
    (Icon::Grid, "Mods"),
    (Icon::Drop, "Shaders"),
    (Icon::Photo, "Resource Packs"),
    (Icon::Calendar, "Data Packs"),
    (Icon::Gear, "Settings"),
];
const LOADERS: [&str; 5] = ["Vanilla", "Fabric", "Quilt", "Forge", "NeoForge"];
const LOADER_IDS: [&str; 5] = ["vanilla", "fabric", "quilt", "forge", "neoforge"];
const ACCENTS: [&str; 5] = ["Violet", "Emerald", "Cyan", "Amber", "Rose"];
const ACCENT_IDS: [&str; 5] = ["violet", "emerald", "cyan", "amber", "rose"];
const SORTS: [&str; 5] = ["Relevance", "Downloads", "Follows", "Newest", "Updated"];
const SORT_IDS: [&str; 5] = ["relevance", "downloads", "follows", "newest", "updated"];
const CATEGORIES: [&str; 9] = [
    "All",
    "Performance",
    "Adventure",
    "Decoration",
    "Technology",
    "Magic",
    "Storage",
    "Utility",
    "Libraries",
];

#[derive(Debug)]
enum Msg {
    Poll {
        config: Value,
        tasks: Value,
        launch: Value,
    },
    Rpc {
        label: String,
        res: Result<Value, String>,
    },
}

#[derive(Default)]
struct ModsState {
    query: String,
    last_searched: String,
    search_at: f64,
    source_idx: usize,
    sort_idx: usize,
    category_idx: usize,
    browse_tab: usize, // 0 browse, 1 installed
    results: Vec<ModResult>,
    total: i64,
    loading: bool,
    installed: Vec<InstalledMod>,
    project: Option<ModProject>,
    project_open: bool,
}

struct LauncherApp {
    collapsed: bool,
    capturing: bool,
    game_settings: bool,
    client: Option<Client>,
    client_error: String,
    last_try: f64,
    demo: bool,

    bootstrap: Option<BootstrapData>,
    config: Option<AppConfig>,
    boot_inflight: bool,
    poll_inflight: bool,
    last_poll: f64,

    page: usize,
    prev_page: usize,

    tasks: Vec<Task>,
    hidden_tasks: Vec<String>,
    launch: LaunchState,
    logs: Vec<LogLine>,
    activity_open: bool,

    covers: HashMap<&'static str, ImageId>,
    cover_aspects: HashMap<&'static str, f32>,
    wallpaper: Option<ImageId>,
    logo: Option<ImageId>,
    avatar: Option<ImageId>,
    avatar_name: String,

    tx: Sender<Msg>,
    rx: Receiver<Msg>,

    instance_filter: usize,
    home_mods: Vec<ModResult>,

    // Create-instance modal
    create_open: bool,
    create_name: String,
    create_version_idx: usize,
    create_loader_idx: usize,
    create_loader_versions: Vec<String>,
    create_loader_idx2: usize,
    create_fetch_key: Option<(String, String)>,
    create_min_mb: f32,
    create_max_mb: f32,

    // Instance detail modal
    detail_open: bool,
    detail_id: Option<String>,
    detail_tab: usize,
    detail_name: String,
    detail_min_mb: f32,
    detail_max_mb: f32,
    detail_installed: Vec<InstalledMod>,
    confirm_delete: bool,

    // Onboarding
    onboarding_name: String,

    // Settings form (synced from config, guarded while editing)
    username_field: String,
    synced_username: String,
    java_path_field: String,
    synced_java_path: String,
    jvm_field: String,
    synced_jvm: String,
    wrapper_field: String,
    synced_wrapper: String,
    game_root_field: String,
    synced_game_root: String,
    cf_key_field: String,
    synced_cf_key: String,
    cf_connected: Option<bool>,
    set_min_mb: f32,
    set_max_mb: f32,
    set_min_held: bool,
    set_max_held: bool,
    show_snapshots: bool,
    close_on_play: bool,
    accent_idx: usize,
    accent_changed_at: f64,
    java_label: String,
    cf_status_fetched: bool,
    mods: ModsState,
    pending_onboarding: bool,
}

fn toggle_at(ui: &mut Ui, source: impl std::hash::Hash, rect: Rect, on: &mut bool) -> bool {
    let before = *on;
    ui.in_rect(source, rect, |ui| {
        ui.add(Toggle::new(on));
    });
    *on != before
}

#[allow(clippy::too_many_arguments)]
fn setting_toggle_row(
    ui: &mut Ui,
    source: (&'static str, u32),
    rect: Rect,
    title: &str,
    desc: &str,
    icon: Icon,
    tint: Color,
    on: &mut bool,
) -> bool {
    let tile = Rect::from_min_size(
        vec2(rect.min.x + 24.0, rect.center().y - 18.0),
        vec2(36.0, 36.0),
    );
    paint_icon_tile(ui, tile, icon, tint);
    let tx = tile.max.x + 12.0;
    let text_w = (rect.max.x - 24.0 - 70.0 - tx).max(40.0);
    let title = ellipsize(ui, title, 13.5, Weight::Semibold, text_w);
    let desc = ellipsize(ui, desc, 10.5, Weight::Regular, text_w);
    paint_text(
        ui,
        vec2(tx, rect.center().y - 17.0),
        &title,
        13.5,
        Weight::Semibold,
        Color::white(0.94),
    );
    paint_text(
        ui,
        vec2(tx, rect.center().y + 4.0),
        &desc,
        10.5,
        Weight::Regular,
        Color::white(0.46),
    );
    let toggle_rect = Rect::from_min_size(
        vec2(rect.max.x - 24.0 - 62.0, rect.center().y - 15.0),
        vec2(62.0, 30.0),
    );
    toggle_at(ui, (source, "toggle"), toggle_rect, on)
}

fn paint_hairline(ui: &mut Ui, x0: f32, x1: f32, y: f32) {
    ui.painter().fill(
        Rect::from_min_size(vec2(x0, y), vec2((x1 - x0).max(0.0), 1.0)),
        0.0,
        Color::white(0.07),
    );
}

fn paint_status_dot(ui: &mut Ui, center: Vec2, color: Color) {
    let ring = Rect::from_center_size(center, vec2(12.0, 12.0));
    let dot = Rect::from_center_size(center, vec2(7.0, 7.0));
    let mut p = ui.painter();
    p.fill(ring, Corner::Capsule, color.alpha(0.22));
    p.fill(dot, Corner::Capsule, color);
}

impl LauncherApp {
    fn new(demo: bool) -> Self {
        let (tx, rx) = channel();
        LauncherApp {
            collapsed: !demo && theme::read_collapsed(),
            capturing: false,
            game_settings: false,
            client: None,
            client_error: String::new(),
            last_try: -10.0,
            demo,
            bootstrap: None,
            config: None,
            boot_inflight: false,
            poll_inflight: false,
            last_poll: -10.0,
            page: 0,
            prev_page: usize::MAX,
            tasks: Vec::new(),
            hidden_tasks: Vec::new(),
            launch: LaunchState::default(),
            logs: Vec::new(),
            activity_open: false,
            covers: HashMap::new(),
            cover_aspects: HashMap::new(),
            wallpaper: None,
            logo: None,
            avatar: None,
            avatar_name: String::new(),
            tx,
            rx,
            instance_filter: 0,
            home_mods: Vec::new(),
            create_open: false,
            create_name: String::new(),
            create_version_idx: 0,
            create_loader_idx: 1,
            create_loader_versions: Vec::new(),
            create_loader_idx2: 0,
            create_fetch_key: None,
            create_min_mb: 1024.0,
            create_max_mb: 4096.0,
            detail_open: false,
            detail_id: None,
            detail_tab: 0,
            detail_name: String::new(),
            detail_min_mb: 1024.0,
            detail_max_mb: 4096.0,
            detail_installed: Vec::new(),
            confirm_delete: false,
            onboarding_name: String::new(),
            username_field: String::new(),
            synced_username: String::new(),
            java_path_field: String::new(),
            synced_java_path: String::new(),
            jvm_field: String::new(),
            synced_jvm: String::new(),
            wrapper_field: String::new(),
            synced_wrapper: String::new(),
            game_root_field: String::new(),
            synced_game_root: String::new(),
            cf_key_field: String::new(),
            synced_cf_key: String::new(),
            cf_connected: None,
            set_min_mb: 1024.0,
            set_max_mb: 4096.0,
            set_min_held: false,
            set_max_held: false,
            show_snapshots: false,
            close_on_play: false,
            accent_idx: 0,
            accent_changed_at: -10.0,
            java_label: String::new(),
            cf_status_fetched: false,
            mods: ModsState::default(),
            pending_onboarding: false,
        }
    }

    fn accent_color(&self) -> Color {
        let name = self
            .config
            .as_ref()
            .map(|c| c.settings.accent.as_str())
            .unwrap_or("cyan");
        accent_for(name)
    }

    fn active_instance(&self) -> Option<Instance> {
        let config = self.config.as_ref()?;
        config
            .instances
            .iter()
            .find(|i| Some(&i.id) == config.active_instance_id.as_ref())
            .or_else(|| config.instances.first())
            .cloned()
    }

    fn content_type_for_page(&self) -> Option<&'static str> {
        match self.page {
            2 => Some("mod"),
            3 => Some("shader"),
            4 => Some("resourcepack"),
            5 => Some("datapack"),
            _ => None,
        }
    }

    fn call_async(&mut self, label: &str, method: &str, args: Value, timeout_secs: u64) {
        let Some(client) = self.client.clone() else {
            return;
        };
        let tx = self.tx.clone();
        let label = label.to_string();
        let method = method.to_string();
        std::thread::spawn(move || {
            let res = client.call(&method, &args, timeout_secs);
            let _ = tx.send(Msg::Rpc { label, res });
        });
    }

    fn request_bootstrap(&mut self) {
        if self.boot_inflight || self.client.is_none() {
            return;
        }
        self.boot_inflight = true;
        self.call_async("bootstrap", "bootstrap", json!([]), 60);
    }

    fn refresh_featured(&mut self) {
        if let Some(active) = self.active_instance() {
            self.call_async(
                "featured",
                "featuredMods",
                json!([active.game_version, active.loader, "mod"]),
                60,
            );
        }
    }

    fn search_mods(&mut self) {
        let (Some(active), Some(content_type)) =
            (self.active_instance(), self.content_type_for_page())
        else {
            return;
        };
        let mut query = json!({
            "source": if self.mods.source_idx == 1 { "curseforge" } else { "modrinth" },
            "contentType": content_type,
            "query": self.mods.query,
            "instanceId": active.id,
            "gameVersion": active.game_version,
            "loader": active.loader,
            "sort": SORT_IDS[self.mods.sort_idx],
        });
        if self.mods.category_idx > 0 {
            query["category"] = json!(CATEGORIES[self.mods.category_idx].to_lowercase());
        }
        self.mods.loading = true;
        self.mods.last_searched = self.mods.query.clone();
        self.call_async("search", "searchMods", json!([query]), 60);
    }

    fn refresh_installed_mods_page(&mut self) {
        let (Some(active), Some(content_type)) =
            (self.active_instance(), self.content_type_for_page())
        else {
            return;
        };
        self.call_async(
            "installedModsPage",
            "installedMods",
            json!([active.id, content_type]),
            30,
        );
    }

    fn refresh_detail_installed(&mut self) {
        let Some(id) = self.detail_id.clone() else {
            return;
        };
        self.call_async("installedDetail", "installedMods", json!([id, "mod"]), 30);
    }

    fn on_page_enter(&mut self) {
        self.cf_status_fetched = false;
        if self.content_type_for_page().is_some() {
            self.mods.results.clear();
            self.mods.project = None;
            self.mods.project_open = false;
            self.mods.last_searched = "\u{1}".to_string();
            self.search_mods();
            self.refresh_installed_mods_page();
        }
        if self.page == 6 {
            // Settings: fetch CurseForge connection status once per visit.
            if !self.cf_status_fetched {
                self.cf_status_fetched = true;
                self.call_async("curseforgeStatus", "curseforgeStatus", json!([]), 30);
            }
        }
    }

    fn sync_settings_form(&mut self, config: &AppConfig) {
        self.username_field = config.profile.username.clone();
        self.synced_username = config.profile.username.clone();
        self.java_path_field = config.settings.java_path.clone();
        self.synced_java_path = config.settings.java_path.clone();
        self.jvm_field = config.settings.jvm_args.clone();
        self.synced_jvm = config.settings.jvm_args.clone();
        self.wrapper_field = config.settings.wrapper_command.clone();
        self.synced_wrapper = config.settings.wrapper_command.clone();
        self.game_root_field = config.settings.game_root.clone();
        self.synced_game_root = config.settings.game_root.clone();
        self.cf_key_field = config.settings.curseforge_key.clone();
        self.synced_cf_key = config.settings.curseforge_key.clone();
        self.set_min_mb = config.settings.memory_min_mb as f32;
        self.set_max_mb = config.settings.memory_max_mb as f32;
        self.show_snapshots = config.settings.show_snapshots;
        self.close_on_play = config.settings.close_launcher_on_play;
        self.accent_idx = ACCENT_IDS
            .iter()
            .position(|a| *a == config.settings.accent)
            .unwrap_or(0);
        if let Some(path) = self.bootstrap.as_ref().map(|b| b.paths.logs.clone()) {
            let _ = path;
        }
    }

    fn apply_bootstrap(&mut self, data: BootstrapData) {
        self.java_label = format_java(&data.java);
        self.config = Some(data.config.clone());
        self.sync_settings_form(&data.config);
        self.bootstrap = Some(data);
        self.refresh_featured();
        if self.content_type_for_page().is_some() {
            self.search_mods();
            self.refresh_installed_mods_page();
        }
    }

    fn handle_poll(&mut self, config_v: Value, tasks_v: Value, launch_v: Value, now: f64) {
        self.poll_inflight = false;
        if let Ok(config) = from_value::<AppConfig>(&config_v) {
            // Text fields: only follow the backend while the user is not editing.
            let sync_text = |field: &mut String, synced: &mut String, new: &str| {
                if *field == *synced {
                    *field = new.to_string();
                }
                *synced = new.to_string();
            };
            sync_text(
                &mut self.username_field,
                &mut self.synced_username,
                &config.profile.username,
            );
            sync_text(
                &mut self.java_path_field,
                &mut self.synced_java_path,
                &config.settings.java_path,
            );
            sync_text(
                &mut self.jvm_field,
                &mut self.synced_jvm,
                &config.settings.jvm_args,
            );
            sync_text(
                &mut self.wrapper_field,
                &mut self.synced_wrapper,
                &config.settings.wrapper_command,
            );
            sync_text(
                &mut self.game_root_field,
                &mut self.synced_game_root,
                &config.settings.game_root,
            );
            sync_text(
                &mut self.cf_key_field,
                &mut self.synced_cf_key,
                &config.settings.curseforge_key,
            );
            if !self.set_min_held {
                self.set_min_mb = config.settings.memory_min_mb as f32;
            }
            if !self.set_max_held {
                self.set_max_mb = config.settings.memory_max_mb as f32;
            }
            if now - self.accent_changed_at > 2.0 {
                self.accent_idx = ACCENT_IDS
                    .iter()
                    .position(|a| *a == config.settings.accent)
                    .unwrap_or(self.accent_idx);
            }
            self.show_snapshots = config.settings.show_snapshots;
            self.close_on_play = config.settings.close_launcher_on_play;
            self.config = Some(config);
        }
        if let Ok(tasks) = from_value::<Vec<Task>>(&tasks_v) {
            self.tasks = tasks;
        }
        if let Ok(snapshot) = from_value::<LaunchSnapshot>(&launch_v) {
            self.launch = snapshot.state;
            self.logs = snapshot.logs;
        }
    }

    fn handle_rpc(&mut self, label: &str, res: Result<Value, String>, ctx: &mut Context, now: f64) {
        let value = match res {
            Ok(v) => v,
            Err(e) => {
                match label {
                    "bootstrap" => {
                        self.boot_inflight = false;
                        if e.starts_with("Cannot reach") {
                            // Stale bridge.json (backend restarted or died):
                            // forget the client and re-discover next second.
                            self.client = None;
                            self.last_try = now - 1.5;
                        }
                    }
                    "search" => self.mods.loading = false,
                    _ => {}
                }
                if label != "config" {
                    ctx.toast(Some(Icon::Warning), e);
                }
                return;
            }
        };
        match label {
            "bootstrap" | "onboarding" | "signout" => {
                self.boot_inflight = false;
                if let Ok(data) = from_value::<BootstrapData>(&value) {
                    self.apply_bootstrap(data);
                }
            }
            "featured" => {
                if let Ok(mods) = from_value::<Vec<ModResult>>(&value) {
                    self.home_mods = mods;
                }
            }
            "search" => {
                self.mods.loading = false;
                if let Ok(results) = value
                    .get("results")
                    .map(|r| from_value::<Vec<ModResult>>(r))
                    .unwrap_or(Ok(Vec::new()))
                {
                    self.mods.results = results;
                }
                self.mods.total = value.get("total").and_then(Value::as_i64).unwrap_or(0);
            }
            "installedModsPage" => {
                if let Ok(list) = from_value::<Vec<InstalledMod>>(&value) {
                    self.mods.installed = list;
                }
            }
            "installedDetail" => {
                if let Ok(list) = from_value::<Vec<InstalledMod>>(&value) {
                    self.detail_installed = list;
                }
            }
            "loaders" => {
                if let Ok(list) = from_value::<Vec<LoaderVersion>>(&value) {
                    self.create_loader_versions = list.iter().map(|l| l.version.clone()).collect();
                    self.create_loader_idx2 = 0;
                }
            }
            "modProject" => {
                if let Ok(project) = from_value::<ModProject>(&value) {
                    self.mods.project = Some(project);
                    self.mods.project_open = true;
                }
            }
            "create" => {
                self.create_open = false;
                ctx.toast(Some(Icon::Check), "Instance created");
                self.boot_inflight = false;
                self.request_bootstrap();
            }
            "deleteInstance" => {
                self.detail_open = false;
                self.detail_id = None;
                ctx.toast(Some(Icon::Check), "Instance deleted");
            }
            "launch" => ctx.toast(Some(Icon::Play), "Launching Minecraft"),
            "stopLaunch" => ctx.toast(None, "Stopping the game"),
            "settingsSave" => ctx.toast(Some(Icon::Check), "Settings saved"),
            "settings" => {}
            "detectJava" => {
                if let Ok(java) = from_value::<JavaInfo>(&value) {
                    self.java_label = format_java(&java);
                    if java.found {
                        let name = java.version.clone().unwrap_or_else(|| "Java".into());
                        ctx.toast(Some(Icon::Check), format!("Found Java {name}"));
                    } else {
                        ctx.toast(Some(Icon::Warning), "No Java found at that path");
                    }
                }
            }
            "pickDirectory" => {
                if let Some(path) = value.as_str() {
                    self.game_root_field = path.to_string();
                    ctx.toast(None, format!("Folder: {path} — Save to apply"));
                }
            }
            "curseforgeStatus" => {
                self.cf_connected = Some(
                    value
                        .get("connected")
                        .and_then(Value::as_bool)
                        .unwrap_or(false),
                );
            }
            "curseforgeTest" => {
                let ok = value.get("ok").and_then(Value::as_bool).unwrap_or(false);
                let message = value
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or(if ok { "Connected" } else { "Not connected" })
                    .to_string();
                if ok {
                    ctx.toast(Some(Icon::Check), message);
                } else {
                    ctx.toast(Some(Icon::Warning), message);
                }
                self.cf_connected = Some(ok);
            }
            "installJava" => {
                let path = value.as_str().unwrap_or("Java installed").to_string();
                ctx.toast(Some(Icon::Check), format!("Java installed: {path}"));
            }
            "installMod" => {
                ctx.toast(Some(Icon::Download), "Installed");
                self.client_error.clear();
                self.refresh_installed_mods_page();
                self.refresh_detail_installed();
            }
            "toggleMod" | "deleteInstalled" => {
                self.refresh_installed_mods_page();
                self.refresh_detail_installed();
            }
            "authStart" => {
                ctx.toast(
                    Some(Icon::Check),
                    "Signed in: check the profile on Settings",
                );
            }
            _ => {
                let _ = now;
            }
        }
    }
}

#[derive(Clone, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct LaunchSnapshot {
    state: LaunchState,
    logs: Vec<LogLine>,
}

#[derive(Clone, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct LoaderVersion {
    version: String,
    #[allow(dead_code)]
    stable: bool,
}

fn loader_name(loader: &str) -> &str {
    LOADERS.iter().copied().find(|name| name.eq_ignore_ascii_case(loader)).unwrap_or(loader)
}

fn accent_for(name: &str) -> Color {
    match name {
        "emerald" => Color::hex(0x4ADE80),
        "cyan" => Color::hex(0x22D3EE),
        "amber" => Color::hex(0xFBBF24),
        "rose" => Color::hex(0xFB7185),
        _ => Color::hex(0xA78BFA),
    }
}

fn format_java(java: &JavaInfo) -> String {
    if !java.found {
        return "No Java detected yet".to_string();
    }
    let mut label = java.version.clone().unwrap_or_else(|| "Java".into());
    if let Some(vendor) = &java.vendor {
        if !vendor.is_empty() {
            label = format!("{vendor} {label}");
        }
    }
    if let Some(major) = java.major {
        label = format!("{label} (Java {major})");
    }
    label
}

fn cover_key(version: &str) -> &'static str {
    if version == "26.1" || version.starts_with("26.1.") {
        "26.1"
    } else if version.starts_with("1.21.6")
        || version.starts_with("1.21.7")
        || version.starts_with("1.21.8")
    {
        "1.21.6"
    } else if version.starts_with("1.21") {
        "1.21"
    } else if version.starts_with("1.20") {
        "1.20"
    } else if version.starts_with("1.19") {
        "1.19"
    } else if version.starts_with("1.18") {
        "1.18"
    } else if version.starts_with("1.17") {
        "1.17"
    } else {
        "other"
    }
}

fn format_playtime(ms: i64) -> String {
    if ms < 60_000 {
        return "0m".into();
    }
    let mins = ms / 60_000;
    if mins < 60 {
        format!("{mins}m")
    } else {
        let h = mins / 60;
        let m = mins % 60;
        if m == 0 {
            format!("{h}h")
        } else {
            format!("{h}h {m}m")
        }
    }
}

fn format_size(bytes: i64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.0} KB", bytes as f64 / 1024.0)
    } else if bytes < 1024 * 1024 * 1024 {
        format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
    } else {
        format!("{:.1} GB", bytes as f64 / (1024.0 * 1024.0 * 1024.0))
    }
}

fn format_downloads(n: i64) -> String {
    if n >= 1_000_000 {
        format!("{:.1}M", n as f64 / 1_000_000.0)
    } else if n >= 1_000 {
        format!("{:.1}K", n as f64 / 1_000.0)
    } else {
        n.to_string()
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn time_ago(then: Option<i64>) -> String {
    let Some(then) = then else {
        return "Ready to play".into();
    };
    let delta = (now_ms() - then).max(0);
    let minutes = delta / 60_000;
    if minutes < 1 {
        "just now".into()
    } else if minutes < 60 {
        format!("{minutes}m ago")
    } else if minutes < 60 * 24 {
        format!("{}h ago", minutes / 60)
    } else {
        format!("{}d ago", minutes / (60 * 24))
    }
}

fn date_label() -> String {
    let days = (now_ms() / 1000).div_euclid(86_400);
    let weekday = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
        [(days + 4).rem_euclid(7) as usize];
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let month_name = [
        "January", "February", "March", "April", "May", "June", "July", "August", "September",
        "October", "November", "December",
    ][(month - 1) as usize];
    format!("{weekday}, {month_name} {day}")
}

/// Crops an image of `aspect` to cover `rect`, keeping `anchor` of its height.
fn cover_uv(aspect: f32, rect: Rect, anchor: f32) -> Rect {
    let target = rect.width() / rect.height().max(1.0);
    let (u, v) = if target > aspect {
        (1.0, aspect / target)
    } else {
        (target / aspect, 1.0)
    };
    let center = vec2(0.5, (0.5 + (anchor - 0.5) * (1.0 - v)).clamp(v * 0.5, 1.0 - v * 0.5));
    Rect::from_center_size(center, vec2(u, v))
}

fn hash_str(value: &str) -> u32 {
    let mut hash: u32 = 2_166_136_261;
    for b in value.bytes() {
        hash ^= b as u32;
        hash = hash.wrapping_mul(16_777_619);
    }
    hash
}

/// A tiny 8 by 8 Minecraft-style face, scaled up with hard pixels.
fn make_avatar(name: &str) -> Vec<u8> {
    const SIZE: u32 = 64;
    const CELL: u32 = SIZE / 8;
    let seed = hash_str(name);
    let skins = [0xF3CBA3u32, 0xE3B087, 0xC99065, 0x9B6844, 0xF0D2B6, 0x7D5138];
    let hairs = [0x231B15u32, 0x4A3020, 0x8B642F, 0xC7C1CF, 0x33253B, 0x151515, 0xB85C38];
    let eyes = [0x2B3A55u32, 0x356042, 0x4B382A, 0x38506B, 0x4E3A63];
    let shirts = [0x3F7B5Fu32, 0x4B5C9D, 0x8B4B5B, 0xB56A3C, 0x3C8FA8, 0x6D4C9F, 0x57714A];
    let skin = Color::hex(skins[(seed as usize) % skins.len()]).to_array();
    let hair = Color::hex(hairs[(seed as usize >> 3) % hairs.len()]).to_array();
    let eye = Color::hex(eyes[(seed as usize >> 7) % eyes.len()]).to_array();
    let shirt = Color::hex(shirts[(seed as usize >> 11) % shirts.len()]).to_array();
    let shade = [
        skin[0] * 0.82,
        skin[1] * 0.82,
        skin[2] * 0.82,
        1.0,
    ];
    let style = (seed >> 5) % 4;
    let beard = (seed >> 9) % 5 == 0;
    let mut pixels = vec![0u8; (SIZE * SIZE * 4) as usize];
    for gy in 0..8u32 {
        for gx in 0..8u32 {
            let fringe = style == 0 && gy == 1 && (1..7).contains(&gx);
            let side = (gx == 0 || gx == 7) && gy <= 2;
            let top = gy == 0;
            let is_hair = top || side || fringe || (beard && gy == 6 && (1..7).contains(&gx));
            let is_eye = gy == 3 && (gx == 2 || gx == 5);
            let is_mouth = gy == 5 && (3..5).contains(&gx);
            let color = if is_hair {
                Some(hair)
            } else if is_eye {
                Some(eye)
            } else if is_mouth {
                Some(shade)
            } else if gy == 7 {
                Some(shirt)
            } else if gy < 7 {
                Some(skin)
            } else {
                None
            };
            let Some(color) = color else { continue };
            for y in gy * CELL..(gy + 1) * CELL {
                for x in gx * CELL..(gx + 1) * CELL {
                    let i = ((y * SIZE + x) * 4) as usize;
                    pixels[i] = (color[0] * 255.0) as u8;
                    pixels[i + 1] = (color[1] * 255.0) as u8;
                    pixels[i + 2] = (color[2] * 255.0) as u8;
                    pixels[i + 3] = 255;
                }
            }
        }
    }
    pixels
}

fn paint_text(
    ui: &mut Ui,
    pos: Vec2,
    text: &str,
    size: f32,
    weight: Weight,
    color: Color,
) -> Vec2 {
    let style = TextStyle::new(size).weight(weight);
    let layout = ui.layout_text(text, &style);
    ui.painter().text(pos, &layout, color);
    layout.size
}

fn paint_centered(
    ui: &mut Ui,
    rect: Rect,
    text: &str,
    size: f32,
    weight: Weight,
    color: Color,
) -> Vec2 {
    let style = TextStyle::new(size).weight(weight);
    let layout = ui.layout_text(text, &style);
    ui.painter().text_centered(rect, &layout, color, 1.0);
    layout.size
}

fn ellipsize(ui: &mut Ui, text: &str, size: f32, weight: Weight, max_width: f32) -> String {
    let style = TextStyle::new(size).weight(weight);
    if ui.layout_text(text, &style).size.x <= max_width {
        return text.to_string();
    }
    let mut out = String::new();
    for ch in text.chars() {
        let mut probe = out.clone();
        probe.push(ch);
        probe.push('…');
        if ui.layout_text(&probe, &style).size.x > max_width && !out.is_empty() {
            break;
        }
        out.push(ch);
    }
    out.push('…');
    out
}

fn paint_chip(
    ui: &mut Ui,
    rect: Rect,
    icon: Option<Icon>,
    text: &str,
    size: f32,
    fill: Color,
    border: Color,
    color: Color,
) {
    let layout = {
        let style = TextStyle::new(size).weight(Weight::Semibold);
        ui.layout_text(text, &style)
    };
    let mut p = ui.painter();
    p.fill(rect, Corner::Capsule, fill);
    if border.a > 0.0 {
        p.stroke(rect, Corner::Capsule, 1.0, border);
    }
    let icon_w = if icon.is_some() { size + 5.0 } else { 0.0 };
    let total = icon_w + layout.size.x;
    let mut x = rect.center().x - total * 0.5;
    if let Some(icon) = icon {
        p.icon(vec2(x + size * 0.5, rect.center().y), size, icon, color);
        x += icon_w;
    }
    let tr = Rect::from_min_size(vec2(x, rect.center().y - layout.size.y * 0.5), layout.size);
    p.text(tr.min, &layout, color);
}

fn paint_avatar(ui: &mut Ui, rect: Rect, avatar: Option<ImageId>, corner: f32) {
    let mut p = ui.painter();
    p.fill(rect, corner, Color::white(0.08));
    if let Some(image) = avatar {
        p.image(rect, corner, image, Rect::from_min_size(Vec2::ZERO, vec2(1.0, 1.0)), Color::WHITE);
    }
}

fn paint_cover(ui: &mut Ui, rect: Rect, image: Option<ImageId>, aspect: f32, corner: f32) {
    let accent = ui.ctx.theme.accent;
    let mut p = ui.painter();
    if let Some(image) = image {
        // Keep the scene below the title artwork in wide banners.
        p.image(rect, corner, image, cover_uv(aspect, rect, 0.5), Color::WHITE);
    } else {
        p.gradient(
            rect,
            corner,
            accent.alpha(0.55),
            Color::hex(0x0B0B16),
            vec2(0.4, 1.0),
        );
    }
}

fn cover_veil(ui: &mut Ui, rect: Rect, corner: f32, strong: bool) {
    let mut p = ui.painter();
    p.gradient(
        rect,
        corner,
        Color::TRANSPARENT,
        Color::black(if strong { 0.92 } else { 0.82 }),
        vec2(0.0, 1.0),
    );
    p.gradient(
        rect,
        corner,
        Color::black(0.35),
        Color::TRANSPARENT,
        vec2(0.0, 1.0),
    );
    p.stroke(rect, corner, 1.0, Color::white(0.10));
}

fn paint_icon_tile(ui: &mut Ui, rect: Rect, icon: Icon, tint: Color) {
    let mut p = ui.painter();
    p.gradient(
        rect,
        13.0,
        tint.alpha(0.32),
        tint.alpha(0.10),
        vec2(0.3, 1.0),
    );
    p.stroke(rect, 13.0, 1.0, tint.alpha(0.22));
    p.icon(rect.center(), rect.height() * 0.44, icon, tint);
}

fn paint_letter_tile(ui: &mut Ui, rect: Rect, letter: &str, accent: Color) {
    {
        let mut p = ui.painter();
        p.gradient(
            rect,
            13.0,
            accent.alpha(0.42),
            accent.alpha(0.12),
            vec2(0.3, 1.0),
        );
        p.stroke(rect, 13.0, 1.0, accent.alpha(0.28));
    }
    paint_centered(
        ui,
        rect,
        letter,
        rect.height() * 0.38,
        Weight::Bold,
        Color::WHITE,
    );
}

/// Inserts thin spaces between characters so small caps read as tracked labels.
fn tracked(text: &str) -> String {
    let mut out = String::with_capacity(text.len() * 2);
    for (i, ch) in text.chars().enumerate() {
        if i > 0 {
            out.push('\u{2009}');
        }
        out.push(ch);
    }
    out
}

fn paint_tracked(
    ui: &mut Ui,
    pos: Vec2,
    text: &str,
    size: f32,
    weight: Weight,
    color: Color,
) -> Vec2 {
    paint_text(ui, pos, &tracked(text), size, weight, color)
}

fn badge_size(ui: &mut Ui, icon: Option<Icon>, text: &str, size: f32) -> Vec2 {
    let layout = {
        let style = TextStyle::new(size).weight(Weight::Semibold);
        ui.layout_text(text, &style)
    };
    let icon_w = if icon.is_some() { size + 5.0 } else { 0.0 };
    vec2(icon_w + layout.size.x + 22.0, size + 13.0)
}

fn paint_badge(
    ui: &mut Ui,
    at: Vec2,
    icon: Option<Icon>,
    text: &str,
    size: f32,
    fill: Color,
    border: Color,
    color: Color,
) -> Rect {
    let rect = Rect::from_min_size(at, badge_size(ui, icon, text, size));
    paint_chip(ui, rect, icon, text, size, fill, border, color);
    rect
}

#[allow(clippy::too_many_arguments)]
fn capsule_button(
    ui: &mut Ui,
    source: impl std::hash::Hash,
    rect: Rect,
    label: &str,
    icon: Option<Icon>,
    fill: Color,
    hover_fill: Color,
    border: Color,
    text_color: Color,
) -> bool {
    let id = ui.make_id(source);
    let resp = ui.interact(id, rect, Sense::Click);
    ui.ctx.focusable(id);
    ui.ctx.access_label(id, label.to_string());
    let press = PressEffect::update(ui.ctx, &resp, 0.6);
    let layout = {
        let style = TextStyle::new(13.0).weight(Weight::Semibold);
        ui.layout_text(label, &style)
    };
    let icon_w = if icon.is_some() { 20.0 } else { 0.0 };
    let total = icon_w + layout.size.x;
    let mut x = press.rect.center().x - total * 0.5;
    let fill = fill.lerp(hover_fill, press.hover);
    {
        let mut p = ui.painter();
        p.fill(press.rect, RADIUS, fill);
        if border.a > 0.0 {
            p.stroke(press.rect, RADIUS, 1.0, border);
        }
        if let Some(icon) = icon {
            p.icon(
                vec2(x + 7.5, press.rect.center().y),
                15.0,
                icon,
                text_color,
            );
            x += icon_w;
        }
        p.text(
            vec2(x, press.rect.center().y - layout.size.y * 0.5),
            &layout,
            text_color,
        );
    }
    if resp.hovered() {
        ui.ctx.cursor = Cursor::Pointer;
    }
    resp.clicked()
}

#[allow(clippy::too_many_arguments)]
fn icon_square_button(
    ui: &mut Ui,
    source: impl std::hash::Hash,
    rect: Rect,
    icon: Icon,
    fill: Color,
    hover_fill: Color,
    border: Color,
    color: Color,
) -> bool {
    let id = ui.make_id(source);
    let resp = ui.interact(id, rect, Sense::Click);
    ui.ctx.focusable(id);
    ui.ctx.access_label(id, icon.name().to_string());
    let press = PressEffect::update(ui.ctx, &resp, 0.6);
    let fill = fill.lerp(hover_fill, press.hover);
    {
        let mut p = ui.painter();
        p.fill(press.rect, RADIUS, fill);
        if border.a > 0.0 {
            p.stroke(press.rect, RADIUS, 1.0, border);
        }
        p.icon(press.rect.center(), 18.0, icon, color);
    }
    if resp.hovered() {
        ui.ctx.cursor = Cursor::Pointer;
    }
    resp.clicked()
}

/// A row heading with an optional link on the right. Returns true when the
/// link was clicked.
fn section_header(
    ui: &mut Ui,
    rect: Rect,
    title: &str,
    count: Option<&str>,
    link: Option<(&str, Icon)>,
) -> bool {
    let title_layout = {
        let style = TextStyle::new(20.0).weight(Weight::Semibold);
        ui.layout_text(title, &style)
    };
    let title_y = rect.center().y - title_layout.size.y * 0.5;
    {
        let mut p = ui.painter();
        p.text(vec2(rect.min.x, title_y), &title_layout, Color::white(0.95));
    }
    if let Some(count) = count {
        paint_text(
            ui,
            vec2(rect.min.x + title_layout.size.x + 10.0, rect.center().y - 6.5),
            count,
            12.5,
            Weight::Medium,
            Color::white(0.60),
        );
    }
    let Some((label, icon)) = link else {
        return false;
    };
    let layout = {
        let style = TextStyle::new(13.0).weight(Weight::Semibold);
        ui.layout_text(label, &style)
    };
    let link_w = layout.size.x + 22.0;
    let link_rect = Rect::from_min_size(
        vec2(rect.max.x - link_w, rect.center().y - 16.0),
        vec2(link_w, 32.0),
    );
    let id = ui.make_id(("section-link", rect.min.x as i32, rect.min.y as i32));
    let resp = ui.interact(id, link_rect, Sense::Click);
    ui.ctx.focusable(id);
    ui.ctx.access_label(id, label.to_string());
    let color = Color::white(0.76).lerp(Color::WHITE, resp.hovered as u32 as f32);
    let text_x = link_rect.max.x - link_w + 4.0;
    {
        let mut p = ui.painter();
        p.text(
            vec2(text_x, link_rect.center().y - layout.size.y * 0.5),
            &layout,
            color,
        );
        p.icon(
            vec2(text_x + layout.size.x + 11.0, link_rect.center().y),
            13.0,
            icon,
            color,
        );
    }
    if resp.hovered() {
        ui.ctx.cursor = Cursor::Pointer;
    }
    resp.clicked()
}

fn paint_card(ui: &mut Ui, rect: Rect, _corner: f32, hover: f32) {
    ui.painter().fill(rect, RADIUS, SURFACE.alpha(0.88).lerp(BLUE.alpha(0.24), hover));
}

fn paint_card_header(ui: &mut Ui, card: Rect, kind: &str, title: &str, accent: Color) {
    let icon = match kind {
        "ACCOUNT" => Icon::User,
        "PERFORMANCE" => Icon::Sliders,
        "RUNTIME" => Icon::Flash,
        "STARTUP" => Icon::Play,
        "PREFERENCES" => Icon::Gear,
        "INTEGRATIONS" => Icon::Grid,
        _ => Icon::Window,
    };
    ui.painter().icon(card.min + vec2(34.0, 35.0), 21.0, icon, accent);
    paint_text(ui, card.min + vec2(55.0, 21.0), title, 20.0, Weight::Semibold, Color::WHITE);
}

fn chip_tab(
    ui: &mut Ui,
    source: impl std::hash::Hash,
    at: Vec2,
    height: f32,
    label: &str,
    selected: bool,
    accent: Color,
) -> (Rect, bool) {
    let layout = {
        let style = TextStyle::new(12.0).weight(if selected {
            Weight::Semibold
        } else {
            Weight::Medium
        });
        ui.layout_text(label, &style)
    };
    let rect = Rect::from_min_size(at, vec2(layout.size.x + 28.0, height));
    let id = ui.make_id(source);
    let resp = ui.interact(id, rect, Sense::Click);
    ui.ctx.focusable(id);
    ui.ctx.access_label(id, label.to_string());
    let hover = ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
    let fill = if selected {
        accent.alpha(0.20)
    } else {
        Color::white(0.05).lerp(Color::white(0.10), hover)
    };

    let color = if selected {
        Color::WHITE
    } else {
        Color::white(0.62).lerp(Color::WHITE, hover)
    };
    {
        let mut p = ui.painter();
        p.fill(rect, RADIUS, fill);
        p.text(
            vec2(
                rect.center().x - layout.size.x * 0.5,
                rect.center().y - layout.size.y * 0.5,
            ),
            &layout,
            color,
        );
    }
    if resp.hovered {
        ui.ctx.cursor = Cursor::Pointer;
    }
    (rect, resp.clicked)
}

fn chip_tabs(
    ui: &mut Ui,
    source: &'static str,
    rect: Rect,
    labels: &[&str],
    selected: usize,
    accent: Color,
) -> Option<usize> {
    let mut x = rect.min.x;
    let mut clicked = None;
    for (i, label) in labels.iter().enumerate() {
        if x + 36.0 > rect.max.x {
            break;
        }
        let (r, hit) = chip_tab(
            ui,
            (source, i),
            vec2(x, rect.min.y),
            rect.height(),
            label,
            i == selected,
            accent,
        );
        x = r.max.x + 8.0;
        if hit {
            clicked = Some(i);
        }
    }
    clicked
}

fn paint_empty_card(ui: &mut Ui, rect: Rect, icon: Icon, title: &str, message: &str) {
    paint_card(ui, rect, 24.0, 0.0);
    let accent = ui.ctx.theme.accent;
    let circle = Rect::from_center_size(rect.center() - vec2(0.0, 32.0), vec2(52.0, 52.0));
    {
        let mut p = ui.painter();
        p.fill(circle, Corner::Capsule, accent.alpha(0.16));
        p.stroke(circle, Corner::Capsule, 1.0, accent.alpha(0.28));
        p.icon(circle.center(), 22.0, icon, Color::white(0.86));
    }
    paint_centered(
        ui,
        Rect::from_center_size(rect.center() + vec2(0.0, 8.0), vec2(rect.width(), 24.0)),
        title,
        16.0,
        Weight::Semibold,
        Color::white(0.92),
    );
    paint_centered(
        ui,
        Rect::from_center_size(
            rect.center() + vec2(0.0, 32.0),
            vec2((rect.width() - 40.0).max(40.0), 18.0),
        ),
        message,
        12.0,
        Weight::Regular,
        Color::white(0.50),
    );
}

fn text_field_at(
    ui: &mut Ui,
    source: impl std::hash::Hash,
    rect: Rect,
    text: &mut String,
    hint: &str,
) {
    ui.in_rect(source, rect, |ui| {
        ui.add(TextEdit::new(text).hint(hint));
    });
}

fn slider_at(
    ui: &mut Ui,
    source: impl std::hash::Hash,
    rect: Rect,
    value: &mut f32,
    range: std::ops::RangeInclusive<f32>,
    step: f32,
    tint: Color,
) -> Response {
    let w = rect.width();
    ui.in_rect(source, rect, |ui| {
        ui.add(Slider::new(value, range).step(step).width(w).tint(tint))
    })
}

impl LauncherApp {
    fn load_cover(&self, ctx: &mut Context, key: &str, bytes: &[u8]) -> Option<(ImageId, f32)> {
        let img = image::load_from_memory(bytes).ok()?;
        let rgba = artwork::scene(&img.into_rgba8(), 1440)?;
        let (w, h) = rgba.dimensions();
        let id = ctx.add_image(w, h, rgba.into_raw());
        let _ = key;
        Some((id, w as f32 / h as f32))
    }

    fn cover_image(&self, version: &str) -> Option<ImageId> {
        self.covers.get(cover_key(version)).copied()
    }

    fn cover_aspect(&self, version: &str) -> f32 {
        self.cover_aspects
            .get(cover_key(version))
            .copied()
            .unwrap_or(16.0 / 9.0)
    }

    fn sync_avatar(&mut self, ctx: &mut Context) {
        let name = self
            .config
            .as_ref()
            .map(|c| c.profile.username.clone())
            .unwrap_or_else(|| "Player".into());
        if self.avatar.is_some() && self.avatar_name == name {
            return;
        }
        if let Some(old) = self.avatar.take() {
            ctx.remove_image(old);
        }
        self.avatar = Some(ctx.add_image(64, 64, make_avatar(&name)));
        self.avatar_name = name;
    }
}

impl App for LauncherApp {
    fn setup(&mut self, ctx: &mut Context) {
        ctx.theme.dark = true;
        ctx.theme.accent = accent_for("cyan");
        ctx.theme.glass_tint = 0.28;
        ctx.theme.body_size = 14.5;
        ctx.theme.caption_size = 12.0;
        ctx.theme.title_size = 28.0;
        ctx.theme.spacing = 10.0;
        let covers: [(&'static str, &[u8]); 8] = [
            (
                "26.1",
                include_bytes!("../../src/renderer/src/assets/covers/26.1.png"),
            ),
            (
                "1.21.6",
                include_bytes!("../../src/renderer/src/assets/covers/1.21.6.png"),
            ),
            (
                "1.21",
                include_bytes!("../../src/renderer/src/assets/covers/1.21.png"),
            ),
            (
                "1.20",
                include_bytes!("../../src/renderer/src/assets/covers/1.20.png"),
            ),
            (
                "1.19",
                include_bytes!("../../src/renderer/src/assets/covers/1.19.png"),
            ),
            (
                "1.18",
                include_bytes!("../../src/renderer/src/assets/covers/1.18.png"),
            ),
            (
                "1.17",
                include_bytes!("../../src/renderer/src/assets/covers/1.17.png"),
            ),
            (
                "other",
                include_bytes!("../../src/renderer/src/assets/covers/other.png"),
            ),
        ];
        for (key, bytes) in covers {
            if let Some((id, aspect)) = self.load_cover(ctx, key, bytes) {
                self.covers.insert(key, id);
                self.cover_aspects.insert(key, aspect);
            }
        }
        if let Ok(img) = image::load_from_memory(include_bytes!("../../logo/white.png")) {
            let rgba = img.to_rgba8();
            let (w, h) = rgba.dimensions();
            self.logo = Some(ctx.add_image(w, h, rgba.into_raw()));
        }
        if let Ok(img) = image::load_from_memory(include_bytes!("../assets/wallpaper.jpg")) {
            let rgba = img.to_rgba8();
            let (w, h) = rgba.dimensions();
            self.wallpaper = Some(ctx.add_image(w, h, rgba.into_raw()));
        }
        self.sync_avatar(ctx);
        if self.demo {
            self.client = Some(Client::Demo);
        }
        ctx.request_repaint();
    }

    fn close_requested(&mut self, _ctx: &mut Context) -> bool {
        if let Some(client) = &self.client {
            client.shutdown();
        }
        true
    }

    fn update(&mut self, ctx: &mut Context, _info: &FrameInfo) {
        let now = ctx.time as f64;

        // Backend calls that finished since last frame.
        while let Ok(msg) = self.rx.try_recv() {
            match msg {
                Msg::Poll {
                    config,
                    tasks,
                    launch,
                } => {
                    self.handle_poll(config, tasks, launch, now);
                }
                Msg::Rpc { label, res } => self.handle_rpc(&label, res, ctx, now),
            }
        }

        if self.client.is_none() && now - self.last_try > 1.0 {
            self.last_try = now;
            match Client::discover() {
                Ok(client) => {
                    self.client = Some(client);
                    self.client_error.clear();
                    self.request_bootstrap();
                }
                Err(e) => self.client_error = e,
            }
        }

        if self.client.is_some() && self.bootstrap.is_none() && !self.boot_inflight {
            self.request_bootstrap();
        }

        ctx.theme.dark = true;
        ctx.theme.accent = self.accent_color();
        ctx.theme.body_size = 14.5;
        ctx.theme.caption_size = 12.0;
        ctx.theme.title_size = 28.0;
        self.sync_avatar(ctx);

        self.draw_wallpaper(ctx);

        let onboarded = self.config.as_ref().map(|c| c.onboarded).unwrap_or(true);
        let draggable = self.bootstrap.is_some() && onboarded && !self.activity_open
            && !self.create_open && !self.detail_open && !self.confirm_delete;
        let controls = frame::show(ctx, draggable, self.capturing);
        if self.config.is_some() && !onboarded {
            self.onboarding(ctx);
            self.poll_backend(ctx, now);
            return;
        }

        if self.bootstrap.is_none() {
            self.connecting_page(ctx);
            self.poll_backend(ctx, now);
            return;
        }

        if self.page != self.prev_page {
            self.prev_page = self.page;
            self.on_page_enter();
        }

        self.main_layout(ctx, controls);
        self.poll_backend(ctx, now);
    }
}

impl LauncherApp {
    fn poll_backend(&mut self, ctx: &mut Context, now: f64) {
        if self.client.is_some() {
            ctx.request_repaint_after(Duration::from_millis(700));
            if !self.poll_inflight && now - self.last_poll > 0.7 {
                self.last_poll = now;
                self.poll_inflight = true;
                if let Some(client) = self.client.clone() {
                    let tx = self.tx.clone();
                    std::thread::spawn(move || {
                        let config = client
                            .call("config:get", &json!([]), 15)
                            .unwrap_or(Value::Null);
                        let tasks = client
                            .call("tasks:list", &json!([]), 15)
                            .unwrap_or(Value::Null);
                        let launch = client
                            .call("launch:getState", &json!([]), 15)
                            .unwrap_or(Value::Null);
                        let _ = tx.send(Msg::Poll {
                            config,
                            tasks,
                            launch,
                        });
                    });
                } else {
                    self.poll_inflight = false;
                }
            }
        }
    }

    fn draw_wallpaper(&self, ctx: &mut Context) {
        let screen = ctx.screen;
        if let Some(image) = self.wallpaper {
            let aspect = 1920.0 / 1080.0;
            let uv = cover_uv(aspect, screen, 0.5);
            let border = vec2(64.0, 64.0);
            let rect = Rect {
                min: screen.min,
                max: screen.max + border,
            };
            ctx.background().image(rect, 0.0, image, uv, Color::WHITE);
        } else {
            ctx.background().gradient(
                screen.expand(64.0),
                0.0,
                Color::hex(0x0A1520),
                Color::hex(0x07131A),
                vec2(0.4, 1.0),
            );
        }
        ctx.background().fill(screen.expand(64.0), 0.0, INK.alpha(0.63));
    }

    fn connecting_page(&mut self, ctx: &mut Context) {
        let area = ctx.screen.shrink(24.0);
        let accent = ctx.theme.accent;
        let logo = self.logo;
        let status = if self.client.is_none() {
            "Looking for the launcher backend…"
        } else {
            "Starting up…"
        };
        let error = self.client_error.clone();
        let cw: f32 = 456.0;
        let ch: f32 = 226.0;
        let card = Rect::from_center_size(
            vec2(area.center().x, area.center().y - 12.0),
            vec2(cw, ch),
        );
        Panel::new("connecting-panel", card)
            .corner(30.0)
            .material(Material::THICK)
            .padding(0.0)
            .show(ctx, |ui| {
                ui.spacing = 0.0;
                let base = ui.allocate(vec2(cw, ch));
                let cx = base.center().x;

                let logo_rect =
                    Rect::from_center_size(vec2(cx, base.min.y + 48.0), vec2(46.0, 46.0));
                if let Some(logo) = logo {
                    ui.painter().image(
                        logo_rect,
                        10.0,
                        logo,
                        Rect::from_min_size(Vec2::ZERO, vec2(1.0, 1.0)),
                        Color::WHITE,
                    );
                } else {
                    paint_centered(ui, logo_rect, "cr", 26.0, Weight::Bold, Color::WHITE);
                }
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 96.0), vec2(cw, 32.0)),
                    "ccrLauncher",
                    26.0,
                    Weight::Bold,
                    Color::white(0.97),
                );
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 126.0), vec2(cw, 12.0)),
                    &tracked("STARTING UP"),
                    9.0,
                    Weight::Semibold,
                    accent,
                );

                let style = TextStyle::new(11.5).weight(Weight::Regular);
                let layout = ui.layout_text(status, &style);
                let row_w = 24.0 + 8.0 + layout.size.x;
                let row_x = cx - row_w * 0.5;
                let row_y = base.min.y + 162.0;
                let spinner_rect = Rect::from_center_size(
                    vec2(row_x + 12.0, row_y),
                    vec2(24.0, 24.0),
                );
                ui.in_rect("connecting-spinner", spinner_rect, |ui| {
                    ui.add(Spinner::new().size(20.0));
                });
                paint_text(
                    ui,
                    vec2(row_x + 32.0, row_y - layout.size.y * 0.5),
                    status,
                    11.5,
                    Weight::Regular,
                    Color::white(0.72),
                );
                if !error.is_empty() {
                    let err = ellipsize(ui, &error, 10.0, Weight::Regular, cw - 56.0);
                    paint_centered(
                        ui,
                        Rect::from_center_size(vec2(cx, base.min.y + 194.0), vec2(cw, 14.0)),
                        &err,
                        10.0,
                        Weight::Regular,
                        Color::hex(0xFB7185).alpha(0.85),
                    );
                }
            });
    }

    fn onboarding(&mut self, ctx: &mut Context) {
        let area = ctx.screen.shrink(24.0);
        let accent = ctx.theme.accent;
        let logo = self.logo;
        let cw: f32 = 640.0;
        let ch: f32 = 438.0;
        let card = Rect::from_center_size(
            vec2(area.center().x, area.center().y - 12.0),
            vec2(cw.min(area.width()), ch),
        );
        let mut name = std::mem::take(&mut self.onboarding_name);
        let mut submitted = false;
        let mut signin = false;
        Panel::new("onboarding-panel", card)
            .corner(32.0)
            .material(Material::THICK)
            .padding(0.0)
            .show(ctx, |ui| {
                ui.spacing = 0.0;
                let width = card.width();
                let base = ui.allocate(vec2(width, ch));
                let cx = base.center().x;

                // ---- Brand + heading --------------------------------
                let logo_rect =
                    Rect::from_center_size(vec2(cx, base.min.y + 62.0), vec2(52.0, 52.0));
                if let Some(logo) = logo {
                    ui.painter().image(
                        logo_rect,
                        12.0,
                        logo,
                        Rect::from_min_size(Vec2::ZERO, vec2(1.0, 1.0)),
                        Color::WHITE,
                    );
                } else {
                    paint_centered(ui, logo_rect, "cr", 28.0, Weight::Bold, Color::WHITE);
                }
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 112.0), vec2(width, 12.0)),
                    &tracked("WELCOME TO CCRLAUNCHER"),
                    9.5,
                    Weight::Semibold,
                    accent,
                );
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 144.0), vec2(width, 38.0)),
                    "Choose your username",
                    30.0,
                    Weight::Bold,
                    Color::white(0.97),
                );
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 180.0), vec2(width, 16.0)),
                    "Pick the name you'll play with. You can change it later in Settings.",
                    11.5,
                    Weight::Regular,
                    Color::white(0.52),
                );

                // ---- Username ----------------------------------------
                let inner_w = (width - 96.0).max(200.0);
                let left = cx - inner_w * 0.5;
                paint_tracked(
                    ui,
                    vec2(left + 1.0, base.min.y + 222.0),
                    "USERNAME",
                    9.0,
                    Weight::Semibold,
                    Color::white(0.42),
                );
                text_field_at(
                    ui,
                    "onboarding-name",
                    Rect::from_min_size(
                        vec2(left, base.min.y + 238.0),
                        vec2(inner_w, 40.0),
                    ),
                    &mut name,
                    "Username",
                );

                // ---- Actions -----------------------------------------
                let primary_w = 230.0;
                let secondary_w = 222.0;
                let gap = 10.0;
                let total = primary_w + gap + secondary_w;
                let bx = cx - total * 0.5;
                let btn_y = base.min.y + 302.0;
                let primary_rect =
                    Rect::from_min_size(vec2(bx, btn_y), vec2(primary_w, 44.0));
                let secondary_rect = Rect::from_min_size(
                    vec2(bx + primary_w + gap, btn_y),
                    vec2(secondary_w, 44.0),
                );
                if capsule_button(
                    ui,
                    "onboarding-create",
                    primary_rect,
                    "Create offline profile",
                    Some(Icon::Check),
                    GREEN,
                    GREEN.lerp(Color::WHITE, 0.16),
                    Color::TRANSPARENT,
                    GREEN_INK,
                ) {
                    submitted = true;
                }
                if capsule_button(
                    ui,
                    "onboarding-signin",
                    secondary_rect,
                    "Sign in with Microsoft",
                    Some(Icon::User),
                    Color::white(0.06),
                    Color::white(0.13),
                    Color::white(0.13),
                    Color::white(0.86),
                ) {
                    signin = true;
                }
                paint_centered(
                    ui,
                    Rect::from_center_size(vec2(cx, base.min.y + 378.0), vec2(inner_w, 14.0)),
                    "Offline profiles can't join servers that require a Microsoft account.",
                    10.5,
                    Weight::Regular,
                    Color::white(0.40),
                );
            });
        self.onboarding_name = name;
        if signin {
            self.call_async("authStart", "startMicrosoftSignIn", json!([]), 600);
        }
        if submitted {
            self.pending_onboarding = true;
        }
        if self.pending_onboarding {
            self.pending_onboarding = false;
            let username = if self.onboarding_name.trim().is_empty() {
                "Player".to_string()
            } else {
                self.onboarding_name.clone()
            };
            self.call_async("onboarding", "completeOfflineSetup", json!([username]), 60);
        }
    }

    fn main_layout(&mut self, ctx: &mut Context, controls: f32) {
        let screen = ctx.screen;
        if ctx.input.modifiers.command && ctx.input.take_key(rust_glass::input::Key::Char('b')) {
            self.toggle_sidebar();
        }
        let progress = ctx.animate_bool(Id::new("sidebar-width"), self.collapsed, Tuning::SNAP);
        let full = RAIL_W.min(screen.width() * 0.165);
        let rail_width = full + (70.0 - full) * progress;
        let rail = Rect {
            min: vec2(MARGIN, MARGIN),
            max: vec2(MARGIN + rail_width, screen.max.y - MARGIN),
        };
        let main_rect = Rect {
            min: vec2(rail.max.x + 24.0, MARGIN),
            max: vec2(screen.max.x - 24.0, screen.max.y - MARGIN),
        };
        let topbar = Rect {
            min: main_rect.min,
            max: vec2(main_rect.max.x - controls, main_rect.min.y + TOPBAR_H),
        };
        let content = Rect {
            min: vec2(main_rect.min.x, topbar.max.y + 12.0),
            max: main_rect.max,
        };

        // Page first (glass bends what is behind it), bars on top.
        let now = ctx.time as f64;
        let page = self.page;
        match page {
            0 => self.home_page(ctx, content, now),
            1 => self.instances_page(ctx, content, now),
            2..=5 => self.mods_page(ctx, content, now),
            _ => self.settings_page(ctx, content, now),
        }

        self.sidebar(ctx, rail);
        self.topbar(ctx, topbar);

        // Overlays, called every frame.
        self.create_modal(ctx);
        self.detail_modal(ctx);
        self.mod_detail_sheet(ctx);
        self.activity_window(ctx);
        let mut confirm = self.confirm_delete;
        let picked = alert(
            ctx,
            Id::new("confirm-delete-instance"),
            &mut confirm,
            "Delete this instance?",
            "The instance folder goes to the recycle bin. This cannot be undone from here.",
            &["Cancel", "Delete"],
        );
        self.confirm_delete = confirm;
        if picked == Some(1) {
            if let Some(id) = self.detail_id.clone() {
                self.call_async("deleteInstance", "deleteInstance", json!([id]), 60);
            }
        }
    }

    fn toggle_sidebar(&mut self) {
        self.collapsed = !self.collapsed;
        if !self.demo { theme::save_collapsed(self.collapsed); }
    }

    fn sidebar(&mut self, ctx: &mut Context, rect: Rect) {
        let accent = BLUE;
        let mut clicked = None;
        let labels = ((rect.width() - 154.0) / 22.0).clamp(0.0, 1.0);
        Panel::new("sidebar", rect).corner(RADIUS).material(Material::THICK)
            .padding(0.0).show(ctx, |ui| {
            let x = rect.min.x + 12.0;
            let w = rect.width() - 24.0;
            if sidebar::toggle(ui, rect, labels, self.collapsed, self.logo) {
                self.toggle_sidebar();
            }
            clicked = sidebar::navigation(ui, rect, self.page, labels);
            let create = Rect::from_min_size(vec2(x, rect.max.y - 120.0), vec2(w, 42.0));
            if labels < 1.0 {
                let id = ui.make_id("nav-create-mini");
                let resp = ui.interact(id, create, Sense::Click);
                ui.ctx.focusable(id);
                ui.ctx.access_label(id, "New instance");
                ui.painter().fill(create, RADIUS, BLUE);
                ui.painter().icon(create.center(), 18.0, Icon::Plus, INK);
                if resp.hovered() {
                    ui.ctx.cursor = Cursor::Pointer;
                    tooltip(ui.ctx, id, create, "New instance");
                }
                if resp.clicked() { self.open_create(); }
            } else if capsule_button(ui, "nav-create", create, "New instance", Some(Icon::Plus),
                accent, accent.lerp(Color::WHITE, 0.15), Color::TRANSPARENT, INK) {
                self.open_create();
            }
        });

        if let Some(page) = clicked {
            if page != self.page {
                self.page = page;
                ctx.request_relayout();
            }
        }
    }

    fn topbar(&mut self, ctx: &mut Context, rect: Rect) {
        let (title, subtitle) = match self.page {
            0 => ("Home", "Your library at a glance"),
            1 => ("Instances", "Worlds, loaders and modpacks"),
            2 => ("Mods", "Discover and install in one click"),
            3 => ("Shaders", "Lighting, shadows and atmosphere"),
            4 => ("Resource Packs", "Textures, models and sound packs"),
            5 => ("Data Packs", "World generation, recipes and mechanics"),
            _ => ("Settings", if self.game_settings { "Memory, Java and launch options" } else { "Profile, preferences and storage" }),
        };
        let username = self
            .config
            .as_ref()
            .map(|c| c.profile.username.clone())
            .unwrap_or_default();
        let mode = self
            .config
            .as_ref()
            .map(|c| c.profile.mode.clone())
            .unwrap_or_default();
        let avatar = self.avatar;
        let status = self.launch.status.clone();
        let message = self.launch.message.clone().unwrap_or_default();
        let active_tasks = self.tasks.iter().filter(|t| t.status == "active").count();
        let activity_open = self.activity_open;
        let accent = self.accent_color();
        let mut go_settings = false;
        let mut toggle_activity = false;

        region(ctx, "topbar", rect, |ui| {
                let (heading, caption) = if self.page == 0 {
                    (format!("Welcome back, {username}"), date_label())
                } else {
                    (title.to_string(), subtitle.to_string())
                };
                let heading = ellipsize(ui, &heading, 28.0, Weight::Bold, rect.width() - 420.0);
                paint_text(ui, rect.min, &heading, 28.0, Weight::Bold, Color::WHITE);
                paint_text(ui, rect.min + vec2(1.0, 40.0), &caption,
                    13.0, Weight::Medium, Color::white(0.66));

                let account = Rect::from_center_size(
                    vec2(rect.max.x - 88.0, rect.center().y),
                    vec2(176.0, 40.0),
                );
                let bell = Rect::from_center_size(
                    vec2(account.min.x - 28.0, rect.center().y),
                    vec2(38.0, 38.0),
                );

                let busy = status == "running" || status == "preparing" || status == "downloading";
                if busy {
                    let label = if status == "running" {
                        "Running".to_string()
                    } else if !message.is_empty() {
                        ellipsize(ui, &message, 9.5, Weight::Semibold, 120.0)
                    } else {
                        "Starting…".to_string()
                    };
                    let chip = Rect::from_min_size(
                        vec2(bell.min.x - 24.0 - 138.0, rect.center().y - 13.0),
                        vec2(138.0, 26.0),
                    );
                    paint_chip(
                        ui,
                        chip,
                        Some(if status == "running" { Icon::Play } else { Icon::Download }),
                        &label,
                        10.0,
                        GREEN.alpha(0.12),
                        GREEN.alpha(0.28),
                        GREEN,
                    );
                }

                // Activity.
                let id = ui.make_id("topbar-activity");
                let resp = ui.interact(id, bell, Sense::Click);
                ui.ctx.focusable(id);
                ui.ctx.access_label(id, "Activity");
                {
                    let mut p = ui.painter();
                    p.fill(
                        resp.rect,
                        Corner::Capsule,
                        Color::white(if activity_open { 0.14 } else { 0.055 })
                            .lerp(Color::white(0.10), resp.hovered as u32 as f32),
                    );
                    p.stroke(resp.rect, Corner::Capsule, 1.0, Color::white(0.09));
                    p.icon(
                        resp.rect.center(),
                        18.0,
                        Icon::Bell,
                        if activity_open { Color::WHITE } else { Color::white(0.72) },
                    );
                    if active_tasks > 0 {
                        let badge = Rect::from_center_size(
                            vec2(resp.rect.max.x - 6.0, resp.rect.min.y + 6.0),
                            vec2(14.0, 14.0),
                        );
                        p.fill(badge, Corner::Capsule, accent);
                    }
                }
                if resp.hovered() {
                    ui.ctx.cursor = Cursor::Pointer;
                }
                if resp.clicked() {
                    toggle_activity = true;
                }

                // Account chip.
                let id = ui.make_id("topbar-account");
                let resp = ui.interact(id, account, Sense::Click);
                ui.ctx.focusable(id);
                ui.ctx.access_label(id, "Account settings");
                {
                    let mut p = ui.painter();
                    p.fill(
                        account,
                        Corner::Capsule,
                        Color::white(if resp.hovered { 0.085 } else { 0.055 }),
                    );
                    p.stroke(account, Corner::Capsule, 1.0, Color::white(0.10));
                }
                let face = Rect::from_min_size(account.min + vec2(5.0, 5.0), vec2(30.0, 30.0));
                paint_avatar(ui, face, avatar, 9.0);
                let shown_name = ellipsize(ui, &username, 13.0, Weight::Semibold, 82.0);
                paint_text(
                    ui,
                    vec2(face.max.x + 9.0, account.min.y + 4.0),
                    &shown_name,
                    13.0,
                    Weight::Semibold,
                    Color::white(0.94),
                );
                paint_text(
                    ui,
                    vec2(face.max.x + 9.0, account.min.y + 22.0),
                    if mode == "online" { "Microsoft profile" } else { "Offline profile" },
                    10.5,
                    Weight::Regular,
                    Color::white(0.65),
                );
                ui.painter().icon(
                    vec2(account.max.x - 14.0, account.center().y),
                    10.0,
                    Icon::ChevronDown,
                    Color::white(0.4),
                );
                if resp.hovered() {
                    ui.ctx.cursor = Cursor::Pointer;
                }
                if resp.clicked() {
                    go_settings = true;
                }
            });

        if toggle_activity {
            self.activity_open = !self.activity_open;
        }
        if go_settings {
            self.game_settings = false;
            self.page = 6;
            ctx.request_relayout();
        }
    }
}

impl LauncherApp {
    fn play_instance(&mut self, id: &str, name: &str) {
        self.call_async("launch", "launchInstance", json!([id]), 600);
        let _ = name;
    }

    fn open_detail(&mut self, instance: &Instance) {
        self.detail_id = Some(instance.id.clone());
        self.detail_name = instance.name.clone();
        self.detail_min_mb = instance.memory_min_mb as f32;
        self.detail_max_mb = instance.memory_max_mb as f32;
        self.detail_tab = 0;
        self.detail_installed.clear();
        self.detail_open = true;
        self.refresh_detail_installed();
    }

    fn instance_menu(&mut self, ui: &mut Ui, target: &Response, instance: &Instance) {
        context_menu(ui.ctx, target, 192.0, |menu| {
            if menu.add(MenuItem::new("Play").icon(Icon::Play)).clicked() {
                self.play_instance(&instance.id, &instance.name);
            } else if menu.add(MenuItem::new("Manage").icon(Icon::Sliders)).clicked() {
                self.open_detail(instance);
            } else if menu.add(MenuItem::new("Open folder").icon(Icon::Folder)).clicked() {
                self.call_async("openFolder", "openInstanceFolder", json!([instance.id]), 30);
            } else {
                return;
            }
            menu.ctx.set_popup(target.id.with("ctx"), false);
        });
    }

    fn home_hero(&mut self, ui: &mut Ui, rect: Rect, instance: &Instance, busy: bool) {
        let image = self.cover_image(&instance.game_version);
        let aspect = self.cover_aspect(&instance.game_version);
        let pad = 36.0;
        let x = rect.min.x + pad;
        let btn_y = rect.max.y - pad - 46.0;
        paint_cover(ui, rect, image, aspect, RADIUS);
        // Keep white controls readable against light version artwork.
        ui.painter().gradient(rect, RADIUS, INK, Color::TRANSPARENT, vec2(0.84, 0.0));
        let running = self.launch.status == "running";
        let state = if running { "Running" } else if busy { "Launching…" } else { "Ready to play" };
        paint_status_dot(ui, vec2(x + 6.0, rect.min.y + 38.0), GREEN);
        paint_text(ui, vec2(x + 21.0, rect.min.y + 29.0), state, 13.0, Weight::Semibold, Color::WHITE);

        let size = (rect.width() * 0.047).clamp(36.0, 54.0);
        let title = ellipsize(ui, &instance.name, size, Weight::Bold, rect.width() * 0.78);
        paint_text(ui, vec2(x - 2.0, btn_y - 62.0 - size * 1.25),
            &title, size, Weight::Bold, Color::WHITE);
        let loader = LOADERS.iter().find(|l| l.eq_ignore_ascii_case(&instance.loader))
            .copied().unwrap_or(&instance.loader);
        let meta = format!("Minecraft {}    /    {}    /    {} mods    /    {} played",
            instance.game_version, loader, instance.mod_count.unwrap_or(0),
            format_playtime(instance.play_time_ms));
        paint_text(ui, vec2(x, btn_y - 45.0), &meta, 15.0, Weight::Medium, Color::white(0.88));

        let play_rect = Rect::from_min_size(vec2(rect.min.x + pad, btn_y), vec2(168.0, 46.0));
        let manage_rect = Rect::from_min_size(vec2(play_rect.max.x + 10.0, btn_y), vec2(126.0, 46.0));
        let folder_rect = Rect::from_min_size(vec2(manage_rect.max.x + 10.0, btn_y), vec2(46.0, 46.0));
        {
            let mut p = ui.painter();
            p.shadow(play_rect, 14.0, 18.0, GREEN.alpha(0.20));
        }
        let play_label = if busy { state } else { "Play now" };
        let play_clicked = capsule_button(
            ui,
            "home-hero-play",
            play_rect,
            play_label,
            Some(if busy { Icon::Download } else { Icon::Play }),
            GREEN,
            GREEN.lerp(Color::WHITE, 0.16),
            Color::TRANSPARENT,
            GREEN_INK,
        );
        let manage_clicked = capsule_button(
            ui,
            "home-hero-manage",
            manage_rect,
            "Manage",
            Some(Icon::Sliders),
            Color::white(0.075),
            Color::white(0.14),
            Color::white(0.16),
            Color::white(0.92),
        );
        let folder_clicked = icon_square_button(
            ui,
            "home-hero-folder",
            folder_rect,
            Icon::Folder,
            Color::white(0.075),
            Color::white(0.14),
            Color::white(0.16),
            Color::white(0.80),
        );

        if play_clicked {
            if busy {
                self.activity_open = true;
            } else {
                self.play_instance(&instance.id, &instance.name);
            }
        } else if folder_clicked {
            self.call_async(
                "openFolder",
                "openInstanceFolder",
                json!([instance.id.clone()]),
                30,
            );
        } else if manage_clicked {
            self.open_detail(instance);
        }
    }


    fn home_page(&mut self, ctx: &mut Context, area: Rect, _now: f64) {
        let config = self.config.clone().unwrap_or_default();
        let active = self.active_instance();
        let featured = self.home_mods.clone();
        let instances = config.instances;
        let accent = self.accent_color();
        let busy = matches!(
            self.launch.status.as_str(),
            "running" | "preparing" | "downloading"
        );

        region(ctx, "home-page", area, |ui| {
            ScrollArea::new()
                .id("home-scroll")
                .fade(16.0, 30.0)
                .insets(10.0, 26.0)
                .show(ui, |ui| {
                    ui.spacing = 0.0;
                    let width = ui.available_width();
                    let height = (area.height() * 0.43).clamp(265.0, 410.0);
                    let hero_rect = ui.allocate(vec2(width, height));
                    match active.as_ref() {
                        Some(instance) => {
                            self.home_hero(ui, hero_rect, instance, busy)
                        }
                        None => {
                            paint_card(ui, hero_rect, 26.0, 0.0);
                            paint_text(
                                ui,
                                vec2(hero_rect.min.x + 30.0, hero_rect.center().y - 40.0),
                                "No instance yet",
                                28.0,
                                Weight::Bold,
                                Color::white(0.95),
                            );
                            paint_text(
                                ui,
                                vec2(hero_rect.min.x + 30.0, hero_rect.center().y - 2.0),
                                "Create a world, pick a loader and start playing in one click.",
                                13.0,
                                Weight::Regular,
                                Color::white(0.55),
                            );
                            if capsule_button(
                                ui,
                                "hero-create",
                                Rect::from_min_size(
                                    vec2(hero_rect.min.x + 30.0, hero_rect.center().y + 30.0),
                                    vec2(160.0, 44.0),
                                ),
                                "New instance",
                                Some(Icon::Plus),
                                GREEN,
                                GREEN.lerp(Color::WHITE, 0.15),
                                Color::TRANSPARENT,
                                GREEN_INK,
                            ) {
                                self.open_create();
                            }
                        }
                    }

                    if instances.is_empty() { return; }
                    let total_play = instances.iter().map(|i| i.play_time_ms).sum();
                    let total_mods: i64 = instances.iter().map(|i| i.mod_count.unwrap_or(0)).sum();
                    ui.allocate(vec2(width, 22.0));
                    let header = ui.allocate(vec2(width, 34.0));
                    let count_label = format!("{} total   ·   {} mods   ·   {} played",
                        instances.len(), total_mods, format_playtime(total_play));
                    let view_all = section_header(
                        ui,
                        header,
                        "Your instances",
                        Some(&count_label),
                        Some(("View all", Icon::ChevronRight)),
                    );
                    if view_all {
                        self.page = 1;
                        ui.ctx.request_relayout();
                    }
                    ui.allocate(vec2(width, 10.0));

                    let strip = ui.allocate(vec2(width, (height * 0.57).clamp(158.0, 210.0)));
                    let cols = instances.len().clamp(2, if width >= 1250.0 { 4 } else { 3 });
                    let gap = 14.0;
                    let tile_w = (strip.width() - gap * (cols as f32 - 1.0)) / cols as f32;
                    let shown = cols;
                    let mut open_instance: Option<Instance> = None;
                    let mut new_clicked = false;
                    for (i, instance) in instances.iter().take(shown).enumerate() {
                        let r = Rect::from_min_size(
                            vec2(strip.min.x + i as f32 * (tile_w + gap), strip.min.y),
                            vec2(tile_w, strip.height()),
                        );
                        let id = ui.make_id(("home-tile", i));
                        let resp = ui.interact(id, r, Sense::Click);
                        ui.ctx.focusable(id);
                        ui.ctx.access_label(id, format!("Open {}", instance.name));
                        self.instance_menu(ui, &resp, instance);
                        let hover = ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
                        let image = self.cover_image(&instance.game_version);
                        let aspect = self.cover_aspect(&instance.game_version);
                        paint_card(ui, r, 18.0, hover);
                        let art = Rect::from_min_size(r.min + vec2(6.0, 6.0),
                            vec2(tile_w - 12.0, r.height() - 73.0));
                        paint_cover(ui, art, image, aspect, INSET);
                        paint_badge(ui, art.min + vec2(10.0, 10.0), None,
                            loader_name(&instance.loader), 11.5, INK.alpha(0.85), Color::TRANSPARENT, Color::WHITE);
                        if instance.pinned.unwrap_or(false) {
                            let center = vec2(art.max.x - 24.0, art.min.y + 23.0);
                            let mut p = ui.painter();
                            p.fill(Rect::from_center_size(center, vec2(28.0, 28.0)), 10.0, Color::black(0.65));
                            p.icon(center, 16.0, Icon::Star, Color::hex(0xFFCE69));
                        }
                        let title = ellipsize(ui, &instance.name, 17.0, Weight::Semibold, tile_w - 60.0);
                        paint_text(ui, vec2(r.min.x + 16.0, art.max.y + 9.0), &title,
                            17.0, Weight::Semibold, Color::WHITE);
                        let meta = format!("Minecraft {}   ·   {} mods", instance.game_version,
                            instance.mod_count.unwrap_or(0));
                        paint_text(ui, vec2(r.min.x + 16.0, art.max.y + 34.0), &meta,
                            12.5, Weight::Medium, Color::white(0.68));
                        ui.painter().icon(vec2(r.max.x - 24.0, art.max.y + 32.0),
                            17.0, Icon::ChevronRight, Color::white(0.55).lerp(accent, hover));
                        if resp.hovered {
                            ui.ctx.cursor = Cursor::Pointer;
                        }
                        if resp.clicked {
                            open_instance = Some(instance.clone());
                        }
                    }
                    if instances.len() < cols {
                        let i = instances.len();
                        let r = Rect::from_min_size(
                            vec2(strip.min.x + i as f32 * (tile_w + gap), strip.min.y),
                            vec2(tile_w, strip.height()),
                        );
                        let id = ui.make_id("home-new-instance");
                        let resp = ui.interact(id, r, Sense::Click);
                        ui.ctx.focusable(id);
                        ui.ctx.access_label(id, "New instance");
                        let hover = ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
                        paint_card(ui, r, 22.0, hover);
                        {
                            let mut p = ui.painter();
                            p.stroke(r, 22.0, 1.0, accent.alpha(0.18 + 0.32 * hover));
                        }
                        let plus =
                            Rect::from_center_size(vec2(r.center().x, r.center().y - 22.0), vec2(44.0, 44.0));
                        {
                            let mut p = ui.painter();
                            p.fill(plus, Corner::Capsule, accent.alpha(0.16 + 0.12 * hover));
                            p.icon(plus.center(), 19.0, Icon::Plus, Color::white(0.88));
                        }
                        paint_centered(
                            ui,
                            Rect::from_center_size(
                                vec2(r.center().x, r.center().y + 22.0),
                                vec2(r.width(), 20.0),
                            ),
                            "New instance",
                            13.0,
                            Weight::Semibold,
                            Color::white(0.82).lerp(Color::WHITE, hover),
                        );
                        paint_centered(
                            ui,
                            Rect::from_center_size(
                                vec2(r.center().x, r.center().y + 42.0),
                                vec2(r.width(), 16.0),
                            ),
                            "Vanilla · Fabric · Forge",
                            10.0,
                            Weight::Regular,
                            Color::white(0.42),
                        );
                        if resp.hovered {
                            ui.ctx.cursor = Cursor::Pointer;
                        }
                        if resp.clicked {
                            new_clicked = true;
                        }
                    }
                    if let Some(instance) = open_instance {
                        self.open_detail(&instance);
                    }
                    if new_clicked {
                        self.open_create();
                    }

                    // ---- Featured mods -------------------------------------
                    if !featured.is_empty() {
                        ui.allocate(vec2(width, 22.0));
                        let header = ui.allocate(vec2(width, 34.0));
                        let count_label = format!("{} picks for you", featured.len());
                        let browse = section_header(
                            ui,
                            header,
                            "Trending on Modrinth",
                            Some(&count_label),
                            Some(("Browse mods", Icon::ChevronRight)),
                        );
                        if browse {
                            self.page = 2;
                            ui.ctx.request_relayout();
                        }
                        ui.allocate(vec2(width, 10.0));
                        let mods_row = ui.allocate(vec2(width, 92.0));
                        let mod_cols = if width >= 1000.0 {
                            3
                        } else if width >= 640.0 {
                            2
                        } else {
                            1
                        };
                        let mod_gap = 14.0;
                        let card_w =
                            (mods_row.width() - mod_gap * (mod_cols as f32 - 1.0)) / mod_cols as f32;
                        let mut picked: Option<ModResult> = None;
                        for (i, m) in featured.iter().take(mod_cols).enumerate() {
                            let r = Rect::from_min_size(
                                vec2(mods_row.min.x + i as f32 * (card_w + mod_gap), mods_row.min.y),
                                vec2(card_w, mods_row.height()),
                            );
                            let id = ui.make_id(("home-mod", i));
                            let resp = ui.interact(id, r, Sense::Click);
                            ui.ctx.focusable(id);
                            ui.ctx.access_label(id, format!("{} by {}", m.name, m.author));
                            let hover =
                                ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
                            paint_card(ui, r, 20.0, hover);
                            let tile = Rect::from_min_size(r.min + vec2(14.0, 20.0), vec2(52.0, 52.0));
                            let icons = [
                                Icon::Drop,
                                Icon::Sliders,
                                Icon::Layers,
                                Icon::Grid,
                                Icon::Flash,
                                Icon::Palette,
                            ];
                            let icon = icons[(hash_str(&m.name) as usize) % icons.len()];
                            let tints = [
                                GREEN,
                                accent,
                                Color::hex(0x64B5F6),
                                Color::hex(0xF6C860),
                            ];
                            let tint = tints[(hash_str(&m.slug) as usize) % tints.len()];
                            paint_icon_tile(ui, tile, icon, tint);
                            let text_x = tile.max.x + 12.0;
                            let title_w = (r.max.x - 88.0 - text_x).max(40.0);
                            let title = ellipsize(ui, &m.name, 13.5, Weight::Semibold, title_w);
                            paint_text(
                                ui,
                                vec2(text_x, r.min.y + 22.0),
                                &title,
                                13.5,
                                Weight::Semibold,
                                Color::white(0.95),
                            );
                            let sub = format!(
                                "by {}  ·  {} downloads",
                                m.author,
                                format_downloads(m.downloads)
                            );
                            let sub = ellipsize(ui, &sub, 10.5, Weight::Regular, r.max.x - 88.0 - text_x);
                            paint_text(
                                ui,
                                vec2(text_x, r.min.y + 42.0),
                                &sub,
                                10.5,
                                Weight::Regular,
                                Color::white(0.48),
                            );
                            let summary = ellipsize(ui, &m.summary, 10.5, Weight::Regular, r.max.x - 24.0 - text_x);
                            paint_text(
                                ui,
                                vec2(text_x, r.min.y + 60.0),
                                &summary,
                                10.5,
                                Weight::Regular,
                                Color::white(0.36),
                            );
                            let get_rect = Rect::from_min_size(
                                vec2(r.max.x - 14.0 - 62.0, r.center().y - 16.0),
                                vec2(62.0, 32.0),
                            );
                            let get = capsule_button(
                                ui,
                                ("home-get", i),
                                get_rect,
                                "Get",
                                Some(Icon::Plus),
                                accent.alpha(0.16),
                                accent.alpha(0.28),
                                accent.alpha(0.32),
                                Color::white(0.95),
                            );
                            if resp.hovered {
                                ui.ctx.cursor = Cursor::Pointer;
                            }
                            if get || resp.clicked {
                                picked = Some(m.clone());
                            }
                        }
                        if let Some(m) = picked {
                            self.mods.query = m.name.clone();
                            self.mods.browse_tab = 0;
                            self.page = 2;
                            ui.ctx.request_relayout();
                        }
                    }
                    ui.allocate(vec2(width, 12.0));
                });
        });
    }

    fn instance_grid_card(&mut self, ui: &mut Ui, r: Rect, instance: &Instance, accent: Color) {
        let id = ui.make_id(("instance-card", &instance.id));
        let resp = ui.interact(id, r, Sense::Click);
        ui.ctx.focusable(id);
        ui.ctx.access_label(id, format!("Open {}", instance.name));
        self.instance_menu(ui, &resp, instance);
        let hover = ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);

        paint_card(ui, r, 22.0, hover);
        if hover > 0.01 {
            ui.painter().stroke(r, 22.0, 1.0, accent.alpha(0.35 * hover));
        }

        let cover = Rect::from_min_size(r.min + vec2(10.0, 10.0), vec2(r.width() - 20.0, 156.0));
        let image = self.cover_image(&instance.game_version);
        let aspect = self.cover_aspect(&instance.game_version);
        paint_cover(ui, cover, image, aspect, INSET);
        let loader = loader_name(&instance.loader);
        paint_badge(
            ui,
            cover.min + vec2(10.0, 10.0),
            None,
            &loader,
            8.5,
            Color::black(0.45),
            Color::white(0.15),
            Color::white(0.86),
        );
        if instance.pinned.unwrap_or(false) {
            let star_w = badge_size(ui, Some(Icon::Star), "", 8.5).x;
            paint_badge(
                ui,
                vec2(cover.max.x - 10.0 - star_w, cover.min.y + 10.0),
                Some(Icon::Star),
                "",
                8.5,
                Color::black(0.45),
                Color::white(0.15),
                Color::hex(0xF6C860),
            );
        }

        let tx = r.min.x + 18.0;
        let name = ellipsize(ui, &instance.name, 17.0, Weight::Semibold, r.width() - 36.0);
        paint_text(
            ui,
            vec2(tx, cover.max.y + 16.0),
            &name,
            17.0,
            Weight::Semibold,
            Color::white(0.97),
        );
        let meta = format!(
            "Minecraft {}  ·  {}",
            instance.game_version, instance.loader
        );
        paint_text(
            ui,
            vec2(tx, cover.max.y + 41.0),
            &meta,
            11.5,
            Weight::Regular,
            Color::white(0.52),
        );
        let stats = format!(
            "{} mods  ·  {} played  ·  {}",
            instance.mod_count.unwrap_or(0),
            format_playtime(instance.play_time_ms),
            time_ago(instance.last_played)
        );
        paint_text(
            ui,
            vec2(tx, cover.max.y + 60.0),
            &stats,
            11.0,
            Weight::Regular,
            Color::white(0.40),
        );

        let btn_y = r.max.y - 14.0 - 36.0;
        let play_rect = Rect::from_min_size(vec2(r.min.x + 14.0, btn_y), vec2(96.0, 36.0));
        let manage_rect = Rect::from_min_size(vec2(play_rect.max.x + 8.0, btn_y), vec2(96.0, 36.0));
        let folder_rect = Rect::from_min_size(vec2(manage_rect.max.x + 8.0, btn_y), vec2(36.0, 36.0));
        let play = capsule_button(
            ui,
            ("instance-play", &instance.id),
            play_rect,
            "Play",
            Some(Icon::Play),
            GREEN,
            GREEN.lerp(Color::WHITE, 0.16),
            Color::TRANSPARENT,
            GREEN_INK,
        );
        let manage = capsule_button(
            ui,
            ("instance-manage", &instance.id),
            manage_rect,
            "Manage",
            Some(Icon::Sliders),
            Color::white(0.06),
            Color::white(0.13),
            Color::white(0.13),
            Color::white(0.88),
        );
        let folder = icon_square_button(
            ui,
            ("instance-folder", &instance.id),
            folder_rect,
            Icon::Folder,
            Color::white(0.06),
            Color::white(0.13),
            Color::white(0.13),
            Color::white(0.78),
        );

        if resp.hovered {
            ui.ctx.cursor = Cursor::Pointer;
        }
        if play {
            self.play_instance(&instance.id, &instance.name);
        } else if folder {
            self.call_async(
                "openFolder",
                "openInstanceFolder",
                json!([instance.id.clone()]),
                30,
            );
        } else if manage || resp.clicked {
            self.open_detail(instance);
        }
    }

    fn instances_page(&mut self, ctx: &mut Context, area: Rect, _now: f64) {
        let instances = self
            .config
            .as_ref()
            .map(|c| c.instances.clone())
            .unwrap_or_default();
        let accent = self.accent_color();
        region(ctx, "instances-page", area, |ui| {
            ScrollArea::new()
                .id("instances-scroll")
                .fade(16.0, 30.0)
                .insets(10.0, 26.0)
                .show(ui, |ui| {
                    ui.spacing = 0.0;
                    let width = ui.available_width();

                    // ---- Loader filters -----------------------------------
                    let filters = ui.allocate(vec2(width, 34.0));
                    let labels: Vec<&str> = LOADERS.to_vec();
                    let mut options = vec!["All"];
                    options.extend(labels.iter().copied());
                    if let Some(pick) =
                        chip_tabs(ui, "instance-filter", filters, &options, self.instance_filter, accent)
                    {
                        self.instance_filter = pick;
                    }
                    ui.allocate(vec2(width, 18.0));

                    // ---- Grid ---------------------------------------------
                    let shown: Vec<Instance> = instances
                        .iter()
                        .filter(|i| {
                            self.instance_filter == 0
                                || i.loader
                                    .eq_ignore_ascii_case(LOADERS[self.instance_filter - 1])
                        })
                        .cloned()
                        .collect();
                    if shown.is_empty() {
                        let r = ui.allocate(vec2(width, 220.0));
                        paint_empty_card(
                            ui,
                            r,
                            Icon::Layers,
                            "No instances here",
                            "Try another loader filter or create a fresh world.",
                        );
                    } else {
                        let cols: usize = if width >= 1020.0 {
                            3
                        } else if width >= 700.0 {
                            2
                        } else {
                            1
                        };
                        let gap = 16.0;
                        let card_w = (width - gap * (cols as f32 - 1.0)) / cols as f32;
                        let card_h = 316.0;
                        for chunk in shown.chunks(cols) {
                            let row = ui.allocate(vec2(width, card_h));
                            for (i, instance) in chunk.iter().enumerate() {
                                let r = Rect::from_min_size(
                                    vec2(row.min.x + i as f32 * (card_w + gap), row.min.y),
                                    vec2(card_w, card_h),
                                );
                                self.instance_grid_card(ui, r, instance, accent);
                            }
                            ui.allocate(vec2(width, gap));
                        }
                    }
                    ui.allocate(vec2(width, 10.0));
                });
        });
    }

    fn open_create(&mut self) {
        if let Some(config) = &self.config {
            self.create_min_mb = config.settings.memory_min_mb as f32;
            self.create_max_mb = config.settings.memory_max_mb as f32;
        }
        self.create_name.clear();
        self.create_fetch_key = None;
        self.create_open = true;
    }

    #[allow(clippy::too_many_arguments)]
    fn mod_result_card(
        &mut self,
        ui: &mut Ui,
        r: Rect,
        m: &ModResult,
        is_installed: bool,
        active: Option<&Instance>,
        content_type: &'static str,
        index: usize,
    ) {
        let id = ui.make_id(("mod-card", index));
        let resp = ui.interact(id, r, Sense::Click);
        ui.ctx.focusable(id);
        ui.ctx.access_label(id, format!("{} by {}", m.name, m.author));
        let hover = ui.ctx.animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
        paint_card(ui, r, 20.0, hover);

        let palette = [
            GREEN,
            self.accent_color(),
            Color::hex(0x64B5F6),
            Color::hex(0xF6C860),
            Color::hex(0xFB7185),
        ];
        let tint = palette[(hash_str(&m.slug) as usize) % palette.len()];
        let tile = Rect::from_min_size(vec2(r.min.x + 14.0, r.center().y - 27.0), vec2(54.0, 54.0));
        let letter: String = m.name.chars().take(1).collect();
        paint_letter_tile(ui, tile, &letter.to_uppercase(), tint);

        let right = r.max.x - 14.0;
        let install_rect = Rect::from_min_size(vec2(right - 94.0, r.min.y + 16.0), vec2(94.0, 34.0));
        let details_rect = Rect::from_min_size(vec2(right - 94.0, r.min.y + 56.0), vec2(94.0, 30.0));
        let tx = tile.max.x + 14.0;
        let text_w = (install_rect.min.x - 12.0 - tx).max(60.0);

        let title = ellipsize(ui, &m.name, 14.5, Weight::Semibold, text_w);
        paint_text(
            ui,
            vec2(tx, r.min.y + 14.0),
            &title,
            14.5,
            Weight::Semibold,
            Color::white(0.95),
        );
        let cats = if m.categories.is_empty() {
            String::new()
        } else {
            format!("  ·  {}", m.categories.join(", "))
        };
        let sub = ellipsize(
            ui,
            &format!("by {}{}", m.author, cats),
            10.5,
            Weight::Regular,
            text_w,
        );
        paint_text(
            ui,
            vec2(tx, r.min.y + 36.0),
            &sub,
            10.5,
            Weight::Regular,
            Color::white(0.46),
        );
        let summary = ellipsize(ui, &m.summary, 11.5, Weight::Regular, text_w);
        paint_text(
            ui,
            vec2(tx, r.min.y + 54.0),
            &summary,
            11.5,
            Weight::Regular,
            Color::white(0.58),
        );
        let mut stats = format!(
            "{} downloads  ·  {} follows",
            format_downloads(m.downloads),
            format_downloads(m.follows)
        );
        if let Some(updated) = &m.updated_at {
            if !updated.is_empty() {
                let date = updated.get(0..10).unwrap_or(updated);
                stats.push_str(&format!("  ·  updated {date}"));
            }
        }
        let stats = ellipsize(ui, &stats, 10.0, Weight::Regular, text_w);
        paint_text(
            ui,
            vec2(tx, r.min.y + 78.0),
            &stats,
            10.0,
            Weight::Regular,
            Color::white(0.36),
        );

        let mut install_clicked = false;
        if is_installed {
            paint_chip(
                ui,
                install_rect,
                Some(Icon::Check),
                "Installed",
                11.5,
                GREEN.alpha(0.12),
                GREEN.alpha(0.32),
                GREEN,
            );
        } else {
            install_clicked = capsule_button(
                ui,
                ("mod-install", index),
                install_rect,
                "Install",
                Some(Icon::Download),
                GREEN,
                GREEN.lerp(Color::WHITE, 0.16),
                Color::TRANSPARENT,
                GREEN_INK,
            );
        }
        let details = capsule_button(
            ui,
            ("mod-details", index),
            details_rect,
            "Details",
            None,
            Color::white(0.05),
            Color::white(0.12),
            Color::white(0.10),
            Color::white(0.80),
        );

        if resp.hovered {
            ui.ctx.cursor = Cursor::Pointer;
        }
        if install_clicked {
            if let Some(active) = active {
                self.call_async(
                    "installMod",
                    "installMod",
                    json!([m.source, m.id, active.id, null, content_type]),
                    600,
                );
            }
        } else if details || resp.clicked {
            if let Some(active) = active {
                self.call_async(
                    "modProject",
                    "getModProject",
                    json!([
                        m.source,
                        m.id,
                        active.game_version,
                        active.loader,
                        content_type
                    ]),
                    60,
                );
            }
        }
    }

    fn mods_page(&mut self, ctx: &mut Context, area: Rect, now: f64) {
        let content_type = self.content_type_for_page().unwrap_or("mod");
        let active = self.active_instance();
        let results = self.mods.results.clone();
        let installed = self.mods.installed.clone();
        let installed_ids: Vec<String> = installed
            .iter()
            .filter_map(|m| m.project_id.clone())
            .collect();
        let loading = self.mods.loading;
        let accent = self.accent_color();

        let search_hint = match content_type {
            "shader" => "Search shaders…",
            "resourcepack" => "Search resource packs…",
            "datapack" => "Search data packs…",
            _ => "Search mods…",
        };

        region(ctx, "mods-page", area, |ui| {
            ScrollArea::new()
                .id("mods-scroll")
                .fade(16.0, 30.0)
                .insets(10.0, 26.0)
                .show(ui, |ui| {
                    ui.spacing = 0.0;
                    let width = ui.available_width();
                    if let Some(target) = &active {
                        let row = ui.allocate(vec2(width, 40.0));
                        let label = format!("Installing to   {}   ·   Minecraft {}   ·   {}",
                            target.name, target.game_version, target.loader);
                        let label = ellipsize(ui, &label, 14.0, Weight::Semibold, width - 36.0);
                        ui.painter().icon(row.min + vec2(10.0, 10.0), 18.0, Icon::Layers, accent);
                        paint_text(ui, row.min + vec2(28.0, 0.0), &label,
                            14.0, Weight::Semibold, Color::white(0.85));
                    }

                    // ---- Toolbar ------------------------------------------
                    let bar = ui.allocate(vec2(width, 156.0));
                    paint_card(ui, bar, 24.0, 0.0);
                    let pad = 16.0;
                    let row1_y = bar.min.y + 14.0;
                    let source_w = 224.0;
                    let btn_w = 100.0;
                    let gap = 10.0;
                    let search_w =
                        (bar.width() - pad * 2.0 - source_w - btn_w - gap * 2.0).max(200.0);
                    let search_rect =
                        Rect::from_min_size(vec2(bar.min.x + pad, row1_y), vec2(search_w, 38.0));
                    text_field_at(
                        ui,
                        "mods-search",
                        search_rect,
                        &mut self.mods.query,
                        search_hint,
                    );
                    let btn_rect = Rect::from_min_size(
                        vec2(search_rect.max.x + gap, row1_y),
                        vec2(btn_w, 38.0),
                    );
                    if capsule_button(
                        ui,
                        "mods-search-go",
                        btn_rect,
                        "Search",
                        Some(Icon::Search),
                        accent.alpha(0.22),
                        accent.alpha(0.36),
                        accent.alpha(0.45),
                        Color::WHITE,
                    ) {
                        self.search_mods();
                    }
                    let source_rect = Rect::from_min_size(
                        vec2(btn_rect.max.x + gap, row1_y),
                        vec2(source_w, 38.0),
                    );
                    ui.in_rect("mods-source", source_rect, |ui| {
                        let mut source = self.mods.source_idx;
                        if ui
                            .add(
                                Segmented::new(&mut source, &["Modrinth", "CurseForge"])
                                    .width(source_w),
                            )
                            .changed()
                        {
                            self.mods.source_idx = source;
                            self.search_mods();
                        }
                    });

                    let row2_y = row1_y + 38.0 + 10.0;
                    let tab_rect =
                        Rect::from_min_size(vec2(bar.min.x + pad, row2_y), vec2(240.0, 36.0));
                    ui.in_rect("mods-tab", tab_rect, |ui| {
                        let mut tab = self.mods.browse_tab;
                        if ui
                            .add(Segmented::new(&mut tab, &["Browse", "Installed"]).fit())
                            .changed()
                        {
                            self.mods.browse_tab = tab;
                        }
                    });
                    let sort_label = tracked("SORT");
                    let sort_label_layout = {
                        let style = TextStyle::new(8.5).weight(Weight::Semibold);
                        ui.layout_text(&sort_label, &style)
                    };
                    let sort_x = tab_rect.max.x + 22.0;
                    paint_text(
                        ui,
                        vec2(
                            sort_x,
                            row2_y + 18.0 - sort_label_layout.size.y * 0.5,
                        ),
                        &sort_label,
                        8.5,
                        Weight::Semibold,
                        Color::white(0.40),
                    );
                    let combo_rect = Rect::from_min_size(
                        vec2(sort_x + sort_label_layout.size.x + 10.0, row2_y),
                        vec2(170.0, 36.0),
                    );
                    ui.in_rect("mods-sort", combo_rect, |ui| {
                        let mut sort = self.mods.sort_idx;
                        let sort_labels: Vec<&str> = SORTS.to_vec();
                        if ComboBox::new(&mut sort, &sort_labels)
                            .width(170.0)
                            .show(ui)
                        {
                            self.mods.sort_idx = sort;
                            self.search_mods();
                        }
                    });

                    let row3_y = row2_y + 36.0 + 10.0;
                    let cats_rect = Rect::from_min_size(
                        vec2(bar.min.x + pad, row3_y),
                        vec2(bar.width() - pad * 2.0, 36.0),
                    );
                    if let Some(idx) = chip_tabs(
                        ui,
                        "mods-category",
                        cats_rect,
                        &CATEGORIES,
                        self.mods.category_idx,
                        accent,
                    ) {
                        if idx != self.mods.category_idx {
                            self.mods.category_idx = idx;
                            self.search_mods();
                        }
                    }

                    ui.allocate(vec2(width, 16.0));

                    // ---- Section heading ----------------------------------
                    let installed_mode = self.mods.browse_tab == 1;
                    let total = self.mods.total.max(results.len() as i64);
                    let sec = ui.allocate(vec2(width, 32.0));
                    let sec_count = if installed_mode {
                        format!(
                            "{} on {}",
                            installed.len(),
                            active
                                .as_ref()
                                .map(|a| a.name.as_str())
                                .unwrap_or("no instance")
                        )
                    } else {
                        format!("{} project{}", total, if total == 1 { "" } else { "s" })
                    };
                    let _ = section_header(
                        ui,
                        sec,
                        if installed_mode {
                            "Installed"
                        } else {
                            "Browse results"
                        },
                        Some(&sec_count),
                        None,
                    );
                    ui.allocate(vec2(width, 8.0));

                    // ---- Content ------------------------------------------
                    if installed_mode {
                        if installed.is_empty() {
                            let r = ui.allocate(vec2(width, 200.0));
                            paint_empty_card(
                                ui,
                                r,
                                Icon::Layers,
                                "Nothing installed yet",
                                "Browse projects and install them into your active instance.",
                            );
                        } else {
                            for (i, inst_mod) in installed.iter().enumerate() {
                                let row = ui.allocate(vec2(width, 72.0));
                                paint_card(ui, row, 18.0, 0.0);
                                let tile = Rect::from_min_size(
                                    vec2(row.min.x + 14.0, row.center().y - 20.0),
                                    vec2(40.0, 40.0),
                                );
                                paint_icon_tile(ui, tile, Icon::Layers, accent);
                                let tx = tile.max.x + 14.0;
                                let controls_w = 60.0 + 10.0 + 36.0 + 14.0;
                                let name = ellipsize(
                                    ui,
                                    &inst_mod.name,
                                    14.5,
                                    Weight::Semibold,
                                    (row.max.x - controls_w - tx - 12.0).max(60.0),
                                );
                                paint_text(
                                    ui,
                                    vec2(tx, row.min.y + 16.0),
                                    &name,
                                    14.5,
                                    Weight::Semibold,
                                    Color::white(0.95),
                                );
                                let mut meta = format!(
                                    "{}  ·  {}",
                                    inst_mod.file_name,
                                    format_size(inst_mod.size)
                                );
                                if let Some(v) = inst_mod
                                    .version_number
                                    .as_ref()
                                    .filter(|v| !v.is_empty())
                                {
                                    meta.push_str(&format!("  ·  v{v}"));
                                }
                                let meta = ellipsize(
                                    ui,
                                    &meta,
                                    10.5,
                                    Weight::Regular,
                                    (row.max.x - controls_w - tx - 12.0).max(60.0),
                                );
                                paint_text(
                                    ui,
                                    vec2(tx, row.min.y + 38.0),
                                    &meta,
                                    10.5,
                                    Weight::Regular,
                                    Color::white(0.45),
                                );

                                let toggle_rect = Rect::from_min_size(
                                    vec2(
                                        row.max.x - 14.0 - 36.0 - 10.0 - 60.0,
                                        row.center().y - 16.0,
                                    ),
                                    vec2(60.0, 32.0),
                                );
                                let mut enabled = self.mods.installed[i].enabled;
                                let before = enabled;
                                ui.in_rect(("installed-enabled", i), toggle_rect, |ui| {
                                    ui.add(Toggle::new(&mut enabled));
                                });
                                if enabled != before {
                                    self.mods.installed[i].enabled = enabled;
                                    if let Some(active) = &active {
                                        self.call_async(
                                            "toggleMod",
                                            "toggleMod",
                                            json!([
                                                active.id,
                                                inst_mod.id,
                                                enabled,
                                                content_type
                                            ]),
                                            30,
                                        );
                                    }
                                }
                                let trash_rect = Rect::from_center_size(
                                    vec2(row.max.x - 14.0 - 18.0, row.center().y),
                                    vec2(36.0, 36.0),
                                );
                                if icon_square_button(
                                    ui,
                                    ("installed-trash", i),
                                    trash_rect,
                                    Icon::Trash,
                                    Color::white(0.04),
                                    Color::hex(0xFB7185).alpha(0.20),
                                    Color::white(0.09),
                                    Color::white(0.62),
                                ) {
                                    self.mods.installed.retain(|m| m.id != inst_mod.id);
                                    if let Some(active) = &active {
                                        self.call_async(
                                            "deleteInstalled",
                                            "deleteMod",
                                            json!([active.id, inst_mod.id, content_type]),
                                            30,
                                        );
                                    }
                                }
                                ui.allocate(vec2(width, 10.0));
                            }
                        }
                    } else if loading {
                        let r = ui.allocate(vec2(width, 150.0));
                        paint_card(ui, r, 24.0, 0.0);
                        let label = tracked("SEARCHING");
                        let layout = {
                            let style = TextStyle::new(9.5).weight(Weight::Semibold);
                            ui.layout_text(&label, &style)
                        };
                        paint_text(
                            ui,
                            vec2(
                                r.center().x - 26.0 - layout.size.x,
                                r.center().y - layout.size.y * 0.5,
                            ),
                            &label,
                            9.5,
                            Weight::Semibold,
                            Color::white(0.55),
                        );
                        let t = ui.ctx.time as f32;
                        for k in 0..3 {
                            let phase =
                                ((t * 2.0 - k as f32 * 0.22).sin() * 0.5 + 0.5).clamp(0.0, 1.0);
                            let dot = Rect::from_center_size(
                                vec2(r.center().x + k as f32 * 14.0, r.center().y),
                                vec2(6.0, 6.0),
                            );
                            ui.painter()
                                .fill(dot, Corner::Capsule, accent.alpha(0.25 + 0.75 * phase));
                        }
                        ui.ctx.request_repaint();
                    } else if results.is_empty() {
                        let r = ui.allocate(vec2(width, 200.0));
                        paint_empty_card(
                            ui,
                            r,
                            Icon::Search,
                            "No results yet",
                            "Try another search term, source or category.",
                        );
                    } else {
                        let cols: usize = if width >= 1020.0 { 2 } else { 1 };
                        let gap = 14.0;
                        let card_w = (width - gap * (cols as f32 - 1.0)) / cols as f32;
                        let card_h = 108.0;
                        for (ci, chunk) in results.chunks(cols).enumerate() {
                            let row = ui.allocate(vec2(width, card_h));
                            for (j, m) in chunk.iter().enumerate() {
                                let idx = ci * cols + j;
                                let r = Rect::from_min_size(
                                    vec2(row.min.x + j as f32 * (card_w + gap), row.min.y),
                                    vec2(card_w, card_h),
                                );
                                let is_installed = installed_ids.contains(&m.id);
                                self.mod_result_card(
                                    ui,
                                    r,
                                    m,
                                    is_installed,
                                    active.as_ref(),
                                    content_type,
                                    idx,
                                );
                            }
                            ui.allocate(vec2(width, gap));
                        }
                    }

                    // Debounced search: fire when the query settled and differs.
                    if self.mods.browse_tab == 0
                        && self.mods.query != self.mods.last_searched
                        && now - self.mods.search_at > 0.8
                    {
                        self.mods.search_at = now;
                        self.search_mods();
                    }
                    if self.mods.query != self.mods.last_searched {
                        // Keystrokes keep resetting the debounce clock.
                        self.mods.search_at = now;
                    }
                    ui.allocate(vec2(width, 8.0));
                });
        });
    }

    fn settings_page(&mut self, ctx: &mut Context, area: Rect, now: f64) {
        let config = self.config.clone().unwrap_or_default();
        let java_label = self.java_label.clone();
        let cf_connected = self.cf_connected;
        let bootstrap = self.bootstrap.clone();
        let accent = self.accent_color();
        let online = config.profile.mode == "online";
        let tabs = Rect::from_min_size(area.min + vec2(0.0, 4.0), vec2(320.0, 44.0));
        Panel::new("settings-nav", tabs).corner(RADIUS).material(Material::REGULAR)
            .padding(0.0).show(ctx, |ui| {
                let offset = ui.ctx.animate_bool(Id::new("game-tab"), self.game_settings, Tuning::SNAP);
                let indicator = Rect::from_min_size(tabs.min + vec2(4.0 + 156.0 * offset, 4.0), vec2(156.0, 36.0));
                ui.painter().fill(indicator, 9.0, accent.alpha(0.22));
                for (i, (icon, label)) in [(Icon::Gear, "Launcher"), (Icon::Sliders, "Game & Java")].into_iter().enumerate() {
                    let row = Rect::from_min_size(tabs.min + vec2(4.0 + 156.0 * i as f32, 4.0), vec2(156.0, 36.0));
                    let id = ui.make_id(("settings-category", i));
                    let resp = ui.interact(id, row, Sense::Click);
                    ui.ctx.focusable(id);
                    ui.ctx.access_label(id, label);
                    let active = self.game_settings == (i == 1);
                    let tint = if active { accent } else { Color::white(if resp.hovered {1.0} else {0.72}) };
                    ui.painter().icon(row.min + vec2(23.0, 18.0), 17.0, icon, tint);
                    paint_text(ui, row.min + vec2(41.0, 8.5), label, 14.0, Weight::Semibold, tint);
                    if resp.hovered { ui.ctx.cursor = Cursor::Pointer; }
                    if resp.clicked { self.game_settings = i == 1; ui.ctx.request_relayout(); }
                }
            });
        let area = Rect { min: area.min + vec2(0.0, 56.0), max: area.max };
        region(ctx, "settings-page", area, |ui| {
            ScrollArea::new()
                .id(if self.game_settings { "game-scroll" } else { "launcher-scroll" })
                .fade(16.0, 30.0)
                .insets(10.0, 26.0)
                .show(ui, |ui| {
                    ui.spacing = 0.0;
                    let width = ui.available_width();
                    let gap = 16.0;
                    let stacked = width < 940.0;
                    let left_w = if stacked { width } else { ((width-gap)*0.52).floor() };
                    let right_w = if stacked { width } else { width-gap-left_w };
                    let height = if self.game_settings { 488.0 } else { 416.0 };
                    let base = ui.allocate(vec2(width, if stacked { height * 2.0 + gap } else { height }));
                    let left_x = base.min.x;
                    let right_x = base.max.x - right_w;
                    let top = base.min.y;
                    let right_top = if stacked { top + height + gap } else { top };

                    if !self.game_settings {
                    let card = Rect::from_min_size(vec2(left_x, top), vec2(left_w, 214.0));
                    paint_card(ui, card, 24.0, 0.0);
                    paint_card_header(ui, card, "ACCOUNT", "Profile", accent);
                    let inner_left = card.min.x + 24.0;
                    let inner_right = card.max.x - 24.0;

                    let avatar = Rect::from_min_size(
                        vec2(inner_left, card.min.y + 74.0),
                        vec2(64.0, 64.0),
                    );
                    paint_avatar(ui, avatar, self.avatar, RADIUS);
                    paint_status_dot(
                        ui,
                        vec2(avatar.max.x - 4.0, avatar.max.y - 4.0),
                        if online { GREEN } else { Color::white(0.38) },
                    );
                    let avatar_x = avatar.max.x + 16.0;
                    let save_rect = Rect::from_min_size(
                        vec2(inner_right - 112.0, card.min.y + 76.0),
                        vec2(112.0, 38.0),
                    );
                    let field_rect = Rect::from_min_size(
                        vec2(avatar_x, card.min.y + 76.0),
                        vec2((save_rect.min.x - 10.0 - avatar_x).max(120.0), 38.0),
                    );
                    text_field_at(
                        ui,
                        "settings-username",
                        field_rect,
                        &mut self.username_field,
                        "Display name",
                    );
                    if capsule_button(
                        ui,
                        "settings-save-name",
                        save_rect,
                        "Save name",
                        Some(Icon::Check),
                        accent.alpha(0.22),
                        accent.alpha(0.36),
                        accent.alpha(0.45),
                        Color::WHITE,
                    ) {
                        self.call_async(
                            "settingsSave",
                            "updateSettings",
                            json!([{ "username": self.username_field }]),
                            60,
                        );
                    }
                    paint_text(ui, vec2(avatar_x, card.min.y + 122.0),
                        if online { "Microsoft account" } else { "Offline profile" },
                        13.0, Weight::Medium, if online { GREEN } else { Color::white(0.70) });
                    let sign_rect = Rect::from_min_size(
                        vec2(inner_left, card.min.y + 156.0),
                        vec2(if online { 136.0 } else { 210.0 }, 38.0),
                    );
                    if online {
                        if capsule_button(
                            ui,
                            "settings-signout",
                            sign_rect,
                            "Sign out",
                            Some(Icon::User),
                            Color::white(0.06),
                            Color::white(0.13),
                            Color::white(0.13),
                            Color::white(0.86),
                        ) {
                            self.call_async("signout", "signOutMicrosoft", json!([]), 60);
                        }
                    } else if capsule_button(
                        ui,
                        "settings-signin",
                        sign_rect,
                        "Sign in with Microsoft",
                        Some(Icon::User),
                        accent.alpha(0.24),
                        accent.alpha(0.38),
                        accent.alpha(0.48),
                        Color::WHITE,
                    ) {
                        self.call_async("authStart", "startMicrosoftSignIn", json!([]), 600);
                    }

                    } else {
                    let mem = Rect::from_min_size(vec2(left_x, top), vec2(left_w, 246.0));
                    paint_card(ui, mem, 24.0, 0.0);
                    paint_card_header(ui, mem, "PERFORMANCE", "Memory", accent);
                    let inner_left = mem.min.x + 24.0;
                    let inner_right = mem.max.x - 24.0;
                    let col_gap_in = 20.0;
                    let sub_w = (inner_right - inner_left - col_gap_in) * 0.5;
                    let min_x = inner_left;
                    let max_x = inner_left + sub_w + col_gap_in;
                    let min_r = slider_at(
                        ui,
                        "settings-min",
                        Rect::from_min_size(vec2(min_x, mem.min.y + 128.0), vec2(sub_w, 34.0)),
                        &mut self.set_min_mb,
                        512.0..=32768.0,
                        256.0,
                        GREEN,
                    );
                    ui.ctx.access_label(min_r.id, "Minimum memory");
                    self.set_min_held = min_r.held;
                    let max_r = slider_at(
                        ui,
                        "settings-max",
                        Rect::from_min_size(vec2(max_x, mem.min.y + 128.0), vec2(sub_w, 34.0)),
                        &mut self.set_max_mb,
                        512.0..=65536.0,
                        256.0,
                        GREEN,
                    );
                    ui.ctx.access_label(max_r.id, "Maximum memory");
                    self.set_max_held = max_r.held;

                    paint_text(
                        ui,
                        vec2(min_x, mem.min.y + 72.0),
                        "Minimum memory",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    paint_text(
                        ui,
                        vec2(min_x, mem.min.y + 88.0),
                        &format!("{:.1} GB", self.set_min_mb / 1024.0),
                        25.0,
                        Weight::Bold,
                        Color::white(0.96),
                    );
                    let min_mb_label = format!("{} MB", self.set_min_mb.round() as i64);
                    let min_mb_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&min_mb_label, &style)
                    };
                    paint_text(
                        ui,
                        vec2(min_x + sub_w - min_mb_layout.size.x, mem.min.y + 99.0),
                        &min_mb_label,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    paint_text(
                        ui,
                        vec2(max_x, mem.min.y + 72.0),
                        "Maximum memory",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    paint_text(
                        ui,
                        vec2(max_x, mem.min.y + 88.0),
                        &format!("{:.1} GB", self.set_max_mb / 1024.0),
                        25.0,
                        Weight::Bold,
                        Color::white(0.96),
                    );
                    let max_mb_label = format!("{} MB", self.set_max_mb.round() as i64);
                    let max_mb_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&max_mb_label, &style)
                    };
                    paint_text(
                        ui,
                        vec2(max_x + sub_w - max_mb_layout.size.x, mem.min.y + 99.0),
                        &max_mb_label,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    ui.painter().fill(
                        Rect::from_min_size(
                            vec2(inner_left + sub_w + col_gap_in * 0.5 - 0.5, mem.min.y + 72.0),
                            vec2(1.0, 104.0),
                        ),
                        0.0,
                        Color::white(0.07),
                    );

                    let reset_rect = Rect::from_min_size(
                        vec2(inner_right - 184.0, mem.min.y + 192.0),
                        vec2(184.0, 34.0),
                    );
                    if capsule_button(
                        ui,
                        "settings-memory-defaults",
                        reset_rect,
                        "Defaults · 1 GB / 4 GB",
                        None,
                        Color::white(0.05),
                        Color::white(0.12),
                        Color::white(0.12),
                        Color::white(0.82),
                    ) {
                        self.set_min_mb = 1024.0;
                        self.set_max_mb = 4096.0;
                        self.call_async(
                            "settingsSave",
                            "updateSettings",
                            json!([{ "memoryMinMb": 1024, "memoryMaxMb": 4096 }]),
                            60,
                        );
                    }
                    let mem_note = ellipsize(
                        ui,
                        "Leave headroom for the rest of your desktop.",
                        10.5,
                        Weight::Regular,
                        (reset_rect.min.x - 12.0 - inner_left).max(40.0),
                    );
                    paint_text(
                        ui,
                        vec2(inner_left, mem.min.y + 201.0),
                        &mem_note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.44),
                    );
                    if (min_r.changed() && !min_r.held) || (max_r.changed() && !max_r.held) {
                        let mut min_mb = self.set_min_mb as i64;
                        let mut max_mb = self.set_max_mb as i64;
                        if max_mb < min_mb {
                            max_mb = min_mb;
                            self.set_max_mb = max_mb as f32;
                        }
                        if min_mb > max_mb {
                            min_mb = max_mb;
                        }
                        self.call_async(
                            "settings",
                            "updateSettings",
                            json!([{ "memoryMinMb": min_mb, "memoryMaxMb": max_mb }]),
                            60,
                        );
                    }

                    let java = Rect::from_min_size(vec2(left_x, top + 262.0), vec2(left_w, 226.0));
                    paint_card(ui, java, 24.0, 0.0);
                    paint_card_header(ui, java, "RUNTIME", "Java", accent);
                    let inner_left = java.min.x + 24.0;
                    let inner_right = java.max.x - 24.0;
                    let inner_w = inner_right - inner_left;
                    let java_ok = !java_label.is_empty() && !java_label.starts_with("No Java");
                    paint_status_dot(
                        ui,
                        vec2(inner_left + 6.0, java.min.y + 78.0),
                        if java_ok {
                            GREEN
                        } else {
                            Color::hex(0xF6C860)
                        },
                    );
                    let java_status = ellipsize(
                        ui,
                        &java_label,
                        12.0,
                        Weight::Medium,
                        (inner_w - 22.0).max(60.0),
                    );
                    paint_text(
                        ui,
                        vec2(inner_left + 16.0, java.min.y + 71.0),
                        &java_status,
                        12.0,
                        Weight::Medium,
                        Color::white(0.86),
                    );
                    let detect_rect = Rect::from_min_size(
                        vec2(inner_right - 108.0, java.min.y + 102.0),
                        vec2(108.0, 38.0),
                    );
                    let path_rect = Rect::from_min_size(
                        vec2(inner_left, java.min.y + 102.0),
                        vec2((detect_rect.min.x - 10.0 - inner_left).max(120.0), 38.0),
                    );
                    text_field_at(
                        ui,
                        "settings-java-path",
                        path_rect,
                        &mut self.java_path_field,
                        "Java executable (auto-detect)",
                    );
                    if capsule_button(
                        ui,
                        "settings-detect-java",
                        detect_rect,
                        "Detect",
                        Some(Icon::Search),
                        accent.alpha(0.20),
                        accent.alpha(0.34),
                        accent.alpha(0.42),
                        Color::WHITE,
                    ) {
                        let path = self.java_path_field.clone();
                        self.call_async(
                            "detectJava",
                            "detectJava",
                            json!([if path.is_empty() { Value::Null } else { json!(path) }]),
                            60,
                        );
                    }
                    let j21_rect = Rect::from_min_size(
                        vec2(inner_left, java.min.y + 150.0),
                        vec2(154.0, 36.0),
                    );
                    let j17_rect = Rect::from_min_size(
                        vec2(j21_rect.max.x + 8.0, java.min.y + 150.0),
                        vec2(154.0, 36.0),
                    );
                    if capsule_button(
                        ui,
                        "settings-java21",
                        j21_rect,
                        "Install Java 21",
                        Some(Icon::Download),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.12),
                        Color::white(0.86),
                    ) {
                        self.call_async("installJava", "installJava", json!([21]), 900);
                    }
                    if capsule_button(
                        ui,
                        "settings-java17",
                        j17_rect,
                        "Install Java 17",
                        Some(Icon::Download),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.12),
                        Color::white(0.86),
                    ) {
                        self.call_async("installJava", "installJava", json!([17]), 900);
                    }
                    let java_note = ellipsize(
                        ui,
                        "Managed runtimes install into the launcher's data folder.",
                        10.5,
                        Weight::Regular,
                        inner_w,
                    );
                    paint_text(
                        ui,
                        vec2(inner_left, java.min.y + 198.0),
                        &java_note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.44),
                    );

                    let launch = Rect::from_min_size(vec2(right_x, right_top), vec2(right_w, 258.0));
                    paint_card(ui, launch, 24.0, 0.0);
                    paint_card_header(ui, launch, "STARTUP", "Launch options", accent);
                    let inner_left = launch.min.x + 24.0;
                    let inner_w = launch.width() - 48.0;
                    paint_text(
                        ui,
                        vec2(inner_left, launch.min.y + 72.0),
                        "JVM arguments",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    text_field_at(
                        ui,
                        "settings-jvm",
                        Rect::from_min_size(vec2(inner_left, launch.min.y + 88.0), vec2(inner_w, 38.0)),
                        &mut self.jvm_field,
                        "-Xmx4G …",
                    );
                    paint_text(
                        ui,
                        vec2(inner_left, launch.min.y + 138.0),
                        "Wrapper command",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    text_field_at(
                        ui,
                        "settings-wrapper",
                        Rect::from_min_size(vec2(inner_left, launch.min.y + 154.0), vec2(inner_w, 38.0)),
                        &mut self.wrapper_field,
                        "mangohud …",
                    );
                    let save_launch = Rect::from_min_size(
                        vec2(inner_left, launch.min.y + 202.0),
                        vec2(196.0, 38.0),
                    );
                    if capsule_button(
                        ui,
                        "settings-save-launch",
                        save_launch,
                        "Save launch options",
                        Some(Icon::Check),
                        accent.alpha(0.22),
                        accent.alpha(0.36),
                        accent.alpha(0.45),
                        Color::WHITE,
                    ) {
                        self.call_async(
                            "settingsSave",
                            "updateSettings",
                            json!([{
                                "jvmArgs": self.jvm_field,
                                "wrapperCommand": self.wrapper_field
                            }]),
                            60,
                        );
                    }

                    }
                    if !self.game_settings {
                    let general = Rect::from_min_size(vec2(right_x, right_top), vec2(right_w, 414.0));
                    paint_card(ui, general, 24.0, 0.0);
                    paint_card_header(ui, general, "PREFERENCES", "General", accent);
                    let inner_left = general.min.x + 24.0;
                    let inner_right = general.max.x - 24.0;
                    let inner_w = inner_right - inner_left;

                    let row1 = Rect::from_min_size(
                        vec2(inner_left, general.min.y + 68.0),
                        vec2(inner_w, 60.0),
                    );
                    let mut snapshots = self.show_snapshots;
                    if setting_toggle_row(
                        ui,
                        ("settings-snapshots", 0),
                        row1,
                        "Show snapshots",
                        "Include experimental game versions.",
                        Icon::Camera,
                        Color::hex(0xF6C860),
                        &mut snapshots,
                    ) {
                        self.show_snapshots = snapshots;
                        self.call_async(
                            "settings",
                            "updateSettings",
                            json!([{ "showSnapshots": snapshots }]),
                            60,
                        );
                    }
                    paint_hairline(ui, inner_left, inner_right, general.min.y + 130.0);

                    let row2 = Rect::from_min_size(
                        vec2(inner_left, general.min.y + 132.0),
                        vec2(inner_w, 60.0),
                    );
                    let mut close_on_play = self.close_on_play;
                    if setting_toggle_row(
                        ui,
                        ("settings-close", 0),
                        row2,
                        "Close on launch",
                        "Quit the launcher when Minecraft starts.",
                        Icon::Window,
                        Color::hex(0x64B5F6),
                        &mut close_on_play,
                    ) {
                        self.close_on_play = close_on_play;
                        self.call_async(
                            "settings",
                            "updateSettings",
                            json!([{ "closeLauncherOnPlay": close_on_play }]),
                            60,
                        );
                    }
                    paint_hairline(ui, inner_left, inner_right, general.min.y + 194.0);

                    paint_text(
                        ui,
                        vec2(inner_left, general.min.y + 206.0),
                        "Accent color",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    let seg_rect = Rect::from_min_size(
                        vec2(inner_left, general.min.y + 222.0),
                        vec2(inner_w, 38.0),
                    );
                    for (accent_pick, name) in ACCENTS.iter().enumerate() {
                        let swatch = Rect::from_min_size(seg_rect.min + vec2(46.0 * accent_pick as f32, 2.0), Vec2::splat(36.0));
                        let color = accent_for(ACCENT_IDS[accent_pick]);
                        let id = ui.make_id(("color", accent_pick));
                        let response = ui.interact(id, swatch, Sense::Click);
                        ui.ctx.focusable(id);
                        ui.ctx.access_label(id, *name);
                        ui.painter().fill(swatch, 10.0, color);
                        if self.accent_idx == accent_pick {
                            ui.painter().icon(swatch.center(), 19.0, Icon::Check, INK);
                        }
                        if response.hovered {
                            ui.ctx.cursor = Cursor::Pointer;
                            tooltip(ui.ctx, id, swatch, name);
                        }
                        if response.clicked {
                            self.accent_idx = accent_pick;
                            self.accent_changed_at = now;
                            let id = ACCENT_IDS[accent_pick];
                            self.call_async(
                                "settings",
                                "updateSettings",
                                json!([{ "accent": id }]),
                                60,
                            );
                        }
                    }
                    let accent_note = ellipsize(
                        ui,
                        "Tints buttons, highlights and selection states.",
                        10.5,
                        Weight::Regular,
                        inner_w,
                    );
                    paint_text(
                        ui,
                        vec2(inner_left, general.min.y + 264.0),
                        &accent_note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.44),
                    );
                    paint_hairline(ui, inner_left, inner_right, general.min.y + 286.0);

                    paint_text(
                        ui,
                        vec2(inner_left, general.min.y + 296.0),
                        "Game folder",
                        12.0,
                        Weight::Semibold,
                        Color::white(0.68),
                    );
                    text_field_at(
                        ui,
                        "settings-game-root",
                        Rect::from_min_size(vec2(inner_left, general.min.y + 312.0), vec2(inner_w, 38.0)),
                        &mut self.game_root_field,
                        "Game folder",
                    );
                    let pick_rect = Rect::from_min_size(
                        vec2(inner_left, general.min.y + 358.0),
                        vec2(104.0, 34.0),
                    );
                    let save_root_rect = Rect::from_min_size(
                        vec2(pick_rect.max.x + 8.0, general.min.y + 358.0),
                        vec2(80.0, 34.0),
                    );
                    let logs_w = (inner_w - 104.0 - 80.0 - 16.0).clamp(92.0, 124.0);
                    let logs_rect = Rect::from_min_size(
                        vec2(inner_right - logs_w, general.min.y + 358.0),
                        vec2(logs_w, 34.0),
                    );
                    if capsule_button(
                        ui,
                        "settings-pick-dir",
                        pick_rect,
                        "Pick folder…",
                        Some(Icon::Folder),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.12),
                        Color::white(0.86),
                    ) {
                        self.call_async("pickDirectory", "pickDirectory", json!([]), 120);
                    }
                    if capsule_button(
                        ui,
                        "settings-save-root",
                        save_root_rect,
                        "Save",
                        Some(Icon::Check),
                        accent.alpha(0.20),
                        accent.alpha(0.34),
                        accent.alpha(0.42),
                        Color::WHITE,
                    ) {
                        self.call_async(
                            "settingsSave",
                            "updateSettings",
                            json!([{ "gameRoot": self.game_root_field }]),
                            60,
                        );
                    }
                    if capsule_button(
                        ui,
                        "settings-open-logs",
                        logs_rect,
                        "Open logs",
                        Some(Icon::Folder),
                        Color::white(0.05),
                        Color::white(0.12),
                        Color::white(0.10),
                        Color::white(0.78),
                    ) {
                        let logs = self
                            .bootstrap
                            .as_ref()
                            .map(|b| b.paths.logs.clone())
                            .unwrap_or_default();
                        if !logs.is_empty() {
                            self.call_async("openFolder", "openFolder", json!([logs]), 30);
                        }
                    }

                    } else {
                    let cf = Rect::from_min_size(vec2(right_x, right_top + 274.0), vec2(right_w, 214.0));
                    paint_card(ui, cf, 24.0, 0.0);
                    paint_card_header(ui, cf, "INTEGRATIONS", "CurseForge", accent);
                    let inner_left = cf.min.x + 24.0;
                    let inner_w = cf.width() - 48.0;
                    let (dot_color, status, status_color, cf_note) = match cf_connected {
                        Some(true) => (
                            GREEN,
                            "Connected",
                            GREEN,
                            "CurseForge downloads are ready to use.",
                        ),
                        Some(false) => (
                            Color::hex(0xF6C860),
                            "Not connected",
                            Color::hex(0xF6C860),
                            "Add an API key to enable CurseForge downloads.",
                        ),
                        None => (
                            Color::white(0.42),
                            "Checking connection…",
                            Color::white(0.62),
                            "Checking whether a key is configured.",
                        ),
                    };
                    paint_status_dot(ui, vec2(inner_left + 6.0, cf.min.y + 79.0), dot_color);
                    paint_text(
                        ui,
                        vec2(inner_left + 16.0, cf.min.y + 71.0),
                        status,
                        12.5,
                        Weight::Semibold,
                        status_color,
                    );
                    let cf_note = ellipsize(ui, cf_note, 10.5, Weight::Regular, (inner_w - 16.0).max(60.0));
                    paint_text(
                        ui,
                        vec2(inner_left + 16.0, cf.min.y + 90.0),
                        &cf_note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.45),
                    );
                    ui.in_rect(
                        "settings-cf-key",
                        Rect::from_min_size(vec2(inner_left, cf.min.y + 108.0), vec2(inner_w, 38.0)),
                        |ui| {
                            ui.add(
                                TextEdit::new(&mut self.cf_key_field)
                                    .hint("CurseForge API key")
                                    .password(),
                            );
                        },
                    );
                    let save_cf_rect = Rect::from_min_size(
                        vec2(inner_left, cf.min.y + 154.0),
                        vec2(118.0, 36.0),
                    );
                    let test_cf_rect = Rect::from_min_size(
                        vec2(save_cf_rect.max.x + 8.0, cf.min.y + 154.0),
                        vec2(112.0, 36.0),
                    );
                    if capsule_button(
                        ui,
                        "settings-save-cf",
                        save_cf_rect,
                        "Save key",
                        Some(Icon::Check),
                        accent.alpha(0.20),
                        accent.alpha(0.34),
                        accent.alpha(0.42),
                        Color::WHITE,
                    ) {
                        self.call_async(
                            "settingsSave",
                            "updateSettings",
                            json!([{ "curseforgeKey": self.cf_key_field }]),
                            60,
                        );
                    }
                    if capsule_button(
                        ui,
                        "settings-test-cf",
                        test_cf_rect,
                        "Test key",
                        Some(Icon::Flash),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.12),
                        Color::white(0.86),
                    ) {
                        self.call_async(
                            "curseforgeTest",
                            "testCurseforgeKey",
                            json!([self.cf_key_field]),
                            60,
                        );
                    }

                    }
                    if !self.game_settings {
                    if let Some(bootstrap) = &bootstrap {
                        let about = Rect::from_min_size(vec2(left_x, top + 230.0), vec2(left_w, 186.0));
                        paint_card(ui, about, 24.0, 0.0);
                        paint_card_header(
                            ui,
                            about,
                            "ABOUT",
                            &format!("ccrLauncher {}", bootstrap.app_version),
                            accent,
                        );
                        let inner_left = about.min.x + 24.0;
                        let inner_w = about.width() - 48.0;
                        paint_text(
                            ui,
                            vec2(inner_left, about.min.y + 70.0),
                            "Platform",
                            12.0,
                        Weight::Semibold,
                            Color::white(0.68),
                        );
                        let platform =
                            ellipsize(ui, &bootstrap.platform, 11.5, Weight::Medium, inner_w);
                        paint_text(
                            ui,
                            vec2(inner_left, about.min.y + 84.0),
                            &platform,
                            11.5,
                            Weight::Medium,
                            Color::white(0.78),
                        );
                        paint_text(
                            ui,
                            vec2(inner_left, about.min.y + 104.0),
                            "Data folder",
                            12.0,
                        Weight::Semibold,
                            Color::white(0.68),
                        );
                        let data = ellipsize(
                            ui,
                            &bootstrap.paths.user_data,
                            10.5,
                            Weight::Regular,
                            inner_w,
                        );
                        paint_text(
                            ui,
                            vec2(inner_left, about.min.y + 118.0),
                            &data,
                            10.5,
                            Weight::Regular,
                            Color::white(0.52),
                        );
                        let copy_rect = Rect::from_min_size(
                            vec2(inner_left, about.min.y + 138.0),
                            vec2(156.0, 30.0),
                        );
                        if capsule_button(
                            ui,
                            "settings-copy-data",
                            copy_rect,
                            "Copy data path",
                            Some(Icon::Copy),
                            Color::white(0.06),
                            Color::white(0.13),
                            Color::white(0.12),
                            Color::white(0.84),
                        ) {
                            ui.ctx.copy_text(bootstrap.paths.user_data.clone());
                        }
                    }
                    }
                });
        });
    }

    fn create_modal(&mut self, ctx: &mut Context) {
        let mut open = self.create_open;
        let mut cancelled = false;
        let versions: Vec<String> = self
            .bootstrap
            .as_ref()
            .map(|b| b.versions.iter().map(|v| v.id.clone()).collect())
            .unwrap_or_default();
        let version_names: Vec<&str> = versions.iter().map(|s| s.as_str()).collect();
        modal(ctx, Id::new("create-instance"), &mut open, 620.0, |ui| {
            ui.spacing = 0.0;
            let accent = ui.ctx.theme.accent;
            let w = ui.available_width();
            let gap = 14.0;
            let col_w = ((w - gap) * 0.5).max(140.0);

            // ---- Header -----------------------------------------------
            let head = ui.allocate(vec2(w, 84.0));
            paint_tracked(
                ui,
                vec2(head.min.x, head.min.y + 2.0),
                "NEW INSTANCE",
                9.5,
                Weight::Semibold,
                accent,
            );
            paint_text(
                ui,
                vec2(head.min.x, head.min.y + 18.0),
                "Create a world.",
                26.0,
                Weight::Bold,
                Color::white(0.97),
            );
            paint_text(
                ui,
                vec2(head.min.x + 1.0, head.min.y + 52.0),
                "Pick a version, loader and memory budget.",
                12.0,
                Weight::Regular,
                Color::white(0.50),
            );
            paint_hairline(ui, head.min.x, head.max.x, head.max.y - 1.0);
            ui.allocate(vec2(w, 16.0));

            // ---- Name --------------------------------------------------
            let name_block = ui.allocate(vec2(w, 60.0));
            paint_tracked(
                ui,
                vec2(name_block.min.x, name_block.min.y),
                "NAME",
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            text_field_at(
                ui,
                "create-name",
                Rect::from_min_size(
                    vec2(name_block.min.x, name_block.min.y + 16.0),
                    vec2(w, 38.0),
                ),
                &mut self.create_name,
                "My instance",
            );
            ui.allocate(vec2(w, 4.0));

            // ---- Version + loader version ------------------------------
            let ver_block = ui.allocate(vec2(w, 64.0));
            let v_label = tracked("MINECRAFT VERSION");
            paint_text(
                ui,
                vec2(ver_block.min.x, ver_block.min.y),
                &v_label,
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            let v_rect = Rect::from_min_size(
                vec2(ver_block.min.x, ver_block.min.y + 16.0),
                vec2(col_w, 38.0),
            );
            if version_names.is_empty() {
                paint_tracked(
                    ui,
                    vec2(v_rect.min.x + 2.0, v_rect.min.y + 12.0),
                    "Loading versions…",
                    10.0,
                    Weight::Regular,
                    Color::white(0.48),
                );
            } else {
                ui.in_rect("create-version", v_rect, |ui| {
                    let _ = ComboBox::new(&mut self.create_version_idx, &version_names)
                        .width(col_w)
                        .show(ui);
                });
            }
            let lv_x = ver_block.min.x + col_w + gap;
            let lv_label = tracked("LOADER VERSION");
            paint_text(
                ui,
                vec2(lv_x, ver_block.min.y),
                &lv_label,
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            if self.create_loader_idx == 0 {
                paint_text(
                    ui,
                    vec2(lv_x + 2.0, ver_block.min.y + 29.0),
                    "Not needed for Vanilla",
                    11.5,
                    Weight::Regular,
                    Color::white(0.40),
                );
            } else if self.create_loader_versions.is_empty() {
                paint_tracked(
                    ui,
                    vec2(lv_x + 2.0, ver_block.min.y + 28.0),
                    "Loading versions…",
                    10.0,
                    Weight::Regular,
                    Color::white(0.48),
                );
            } else {
                ui.in_rect(
                    "create-loader-version",
                    Rect::from_min_size(
                        vec2(lv_x, ver_block.min.y + 16.0),
                        vec2(col_w, 38.0),
                    ),
                    |ui| {
                        let options: Vec<&str> = self
                            .create_loader_versions
                            .iter()
                            .map(|s| s.as_str())
                            .collect();
                        let _ = ComboBox::new(&mut self.create_loader_idx2, &options)
                            .width(col_w)
                            .show(ui);
                    },
                );
            }
            ui.allocate(vec2(w, 10.0));

            // ---- Loader ------------------------------------------------
            let loader_block = ui.allocate(vec2(w, 62.0));
            paint_tracked(
                ui,
                vec2(loader_block.min.x, loader_block.min.y),
                "LOADER",
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            let seg_rect = Rect::from_min_size(
                vec2(loader_block.min.x, loader_block.min.y + 16.0),
                vec2(w, 38.0),
            );
            ui.in_rect("create-loader", seg_rect, |ui| {
                let mut loader = self.create_loader_idx;
                if ui
                    .add(Segmented::new(&mut loader, &LOADERS).width(w))
                    .changed()
                {
                    self.create_loader_idx = loader;
                    self.create_fetch_key = None;
                }
            });
            ui.allocate(vec2(w, 12.0));

            // ---- Memory ------------------------------------------------
            let mem = ui.allocate(vec2(w, 126.0));
            let max_x = mem.min.x + col_w + gap;
            let min_r = slider_at(
                ui,
                "create-min",
                Rect::from_min_size(vec2(mem.min.x, mem.min.y + 68.0), vec2(col_w, 34.0)),
                &mut self.create_min_mb,
                512.0..=32768.0,
                256.0,
                GREEN,
            );
            ui.ctx.access_label(min_r.id, "Minimum memory");
            let max_r = slider_at(
                ui,
                "create-max",
                Rect::from_min_size(vec2(max_x, mem.min.y + 68.0), vec2(col_w, 34.0)),
                &mut self.create_max_mb,
                512.0..=65536.0,
                256.0,
                GREEN,
            );
            ui.ctx.access_label(max_r.id, "Maximum memory");

            paint_tracked(
                ui,
                vec2(mem.min.x, mem.min.y),
                "MINIMUM MEMORY",
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            paint_text(
                ui,
                vec2(mem.min.x, mem.min.y + 16.0),
                &format!("{:.1} GB", self.create_min_mb / 1024.0),
                24.0,
                Weight::Bold,
                Color::white(0.96),
            );
            let min_mb = format!("{} MB", self.create_min_mb.round() as i64);
            let min_layout = {
                let style = TextStyle::new(10.0).weight(Weight::Regular);
                ui.layout_text(&min_mb, &style)
            };
            paint_text(
                ui,
                vec2(
                    mem.min.x + col_w - min_layout.size.x,
                    mem.min.y + 28.0,
                ),
                &min_mb,
                10.0,
                Weight::Regular,
                Color::white(0.40),
            );
            paint_tracked(
                ui,
                vec2(max_x, mem.min.y),
                "MAXIMUM MEMORY",
                9.0,
                Weight::Semibold,
                Color::white(0.42),
            );
            paint_text(
                ui,
                vec2(max_x, mem.min.y + 16.0),
                &format!("{:.1} GB", self.create_max_mb / 1024.0),
                24.0,
                Weight::Bold,
                Color::white(0.96),
            );
            let max_mb = format!("{} MB", self.create_max_mb.round() as i64);
            let max_layout = {
                let style = TextStyle::new(10.0).weight(Weight::Regular);
                ui.layout_text(&max_mb, &style)
            };
            paint_text(
                ui,
                vec2(
                    max_x + col_w - max_layout.size.x,
                    mem.min.y + 28.0,
                ),
                &max_mb,
                10.0,
                Weight::Regular,
                Color::white(0.40),
            );
            ui.allocate(vec2(w, 6.0));

            // ---- Footer ------------------------------------------------
            let footer = ui.allocate(vec2(w, 56.0));
            paint_hairline(ui, footer.min.x, footer.max.x, footer.min.y);
            let create_w = 178.0;
            let cancel_w = 112.0;
            let create_rect = Rect::from_min_size(
                vec2(footer.max.x - create_w, footer.min.y + 14.0),
                vec2(create_w, 40.0),
            );
            let cancel_rect = Rect::from_min_size(
                vec2(create_rect.min.x - 10.0 - cancel_w, footer.min.y + 14.0),
                vec2(cancel_w, 40.0),
            );
            if capsule_button(
                ui,
                "create-cancel",
                cancel_rect,
                "Cancel",
                None,
                Color::white(0.06),
                Color::white(0.13),
                Color::white(0.13),
                Color::white(0.86),
            ) {
                cancelled = true;
            }
            if capsule_button(
                ui,
                "create-submit",
                create_rect,
                "Create instance",
                Some(Icon::Plus),
                GREEN,
                GREEN.lerp(Color::WHITE, 0.16),
                Color::TRANSPARENT,
                GREEN_INK,
            ) {
                let version = versions
                    .get(self.create_version_idx)
                    .cloned()
                    .unwrap_or_default();
                let loader = LOADER_IDS[self.create_loader_idx].to_string();
                let loader_version = if self.create_loader_idx == 0 {
                    Value::Null
                } else {
                    json!(self
                        .create_loader_versions
                        .get(self.create_loader_idx2)
                        .cloned()
                        .unwrap_or_default())
                };
                self.call_async(
                    "create",
                    "createInstance",
                    json!([{
                        "name": self.create_name,
                        "gameVersion": version,
                        "loader": loader,
                        "loaderVersion": loader_version,
                        "memoryMinMb": self.create_min_mb as i64,
                        "memoryMaxMb": self.create_max_mb.max(self.create_min_mb) as i64,
                    }]),
                    60,
                );
            }
        });
        if cancelled {
            open = false;
        }
        self.create_open = open;

        // Fetch loader versions when version/loader changes.
        if open {
            if self.create_loader_idx > 0 {
                if let Some(version) = versions.get(self.create_version_idx) {
                    let key = (
                        version.clone(),
                        LOADER_IDS[self.create_loader_idx].to_string(),
                    );
                    if self.create_fetch_key.as_ref() != Some(&key) {
                        self.create_fetch_key = Some(key.clone());
                        self.create_loader_versions.clear();
                        self.call_async("loaders", "loaderVersions", json!([key.0, key.1]), 60);
                    }
                }
            } else {
                self.create_loader_versions.clear();
            }
        }
    }

    fn detail_modal(&mut self, ctx: &mut Context) {
        let mut open = self.detail_open;
        let instance = self.config.as_ref().and_then(|c| {
            self.detail_id
                .as_ref()
                .and_then(|id| c.instances.iter().find(|i| &i.id == id).cloned())
        });
        modal(ctx, Id::new("instance-detail"), &mut open, 720.0, |ui| {
            ui.spacing = 0.0;
            let accent = ui.ctx.theme.accent;
            let w = ui.available_width();
            let Some(instance) = instance.clone() else {
                let head = ui.allocate(vec2(w, 92.0));
                paint_tracked(
                    ui,
                    vec2(head.min.x, head.min.y + 2.0),
                    "INSTANCE",
                    9.5,
                    Weight::Semibold,
                    accent,
                );
                paint_text(
                    ui,
                    vec2(head.min.x, head.min.y + 18.0),
                    "Instance not found.",
                    24.0,
                    Weight::Bold,
                    Color::white(0.97),
                );
                paint_text(
                    ui,
                    vec2(head.min.x + 1.0, head.min.y + 52.0),
                    "It may have been deleted or moved.",
                    12.0,
                    Weight::Regular,
                    Color::white(0.50),
                );
                return;
            };

            // ---- Hero --------------------------------------------------
            let hero = ui.allocate(vec2(w, 152.0));
            paint_card(ui, hero, 26.0, 0.0);
            let cover = hero.shrink(6.0);
            let image = self.cover_image(&instance.game_version);
            let aspect = self.cover_aspect(&instance.game_version);
            paint_cover(ui, cover, image, aspect, 20.0);
            cover_veil(ui, cover, 20.0, true);

            let ver_label = tracked(&format!("MINECRAFT {}", instance.game_version));
            let ver_w = badge_size(ui, None, &ver_label, 8.5).x;
            paint_badge(
                ui,
                cover.min + vec2(14.0, 14.0),
                None,
                &ver_label,
                8.5,
                Color::black(0.45),
                Color::white(0.15),
                Color::white(0.88),
            );
            let loader_label = tracked(&instance.loader.to_uppercase());
            let loader_rect = paint_badge(
                ui,
                vec2(cover.min.x + 14.0 + ver_w + 6.0, cover.min.y + 14.0),
                None,
                &loader_label,
                8.5,
                Color::black(0.45),
                Color::white(0.15),
                Color::white(0.88),
            );
            let mod_label = tracked(&format!("{} MODS", instance.mod_count.unwrap_or(0)));
            paint_badge(
                ui,
                vec2(loader_rect.max.x + 6.0, cover.min.y + 14.0),
                None,
                &mod_label,
                8.5,
                Color::black(0.45),
                Color::white(0.15),
                Color::white(0.88),
            );
            if instance.pinned.unwrap_or(false) {
                let star_w = badge_size(ui, Some(Icon::Star), "", 8.5).x;
                paint_badge(
                    ui,
                    vec2(cover.max.x - 14.0 - star_w, cover.min.y + 14.0),
                    Some(Icon::Star),
                    "",
                    8.5,
                    Color::black(0.45),
                    Color::white(0.15),
                    Color::hex(0xF6C860),
                );
            }
            let title = ellipsize(
                ui,
                &instance.name.to_uppercase(),
                25.0,
                Weight::Bold,
                (cover.width() - 40.0).max(80.0),
            );
            paint_text(
                ui,
                vec2(cover.min.x + 20.0, cover.max.y - 46.0),
                &title,
                25.0,
                Weight::Bold,
                Color::white(0.98),
            );
            let meta = format!(
                "{} mods  ·  {} played  ·  {}",
                instance.mod_count.unwrap_or(0),
                format_playtime(instance.play_time_ms),
                time_ago(instance.last_played)
            );
            let meta = ellipsize(
                ui,
                &meta,
                10.5,
                Weight::Medium,
                (cover.width() - 40.0).max(80.0),
            );
            paint_text(
                ui,
                vec2(cover.min.x + 21.0, cover.max.y - 19.0),
                &meta,
                10.5,
                Weight::Medium,
                Color::white(0.62),
            );
            ui.allocate(vec2(w, 14.0));

            // ---- Tabs --------------------------------------------------
            let tabs_rect = ui.allocate(vec2(w, 34.0));
            let tab_labels = ["Overview", "Settings", "Mods"];
            if let Some(pick) =
                chip_tabs(ui, "detail-tab", tabs_rect, &tab_labels, self.detail_tab, accent)
            {
                if pick != self.detail_tab {
                    self.detail_tab = pick;
                    if pick == 2 {
                        self.refresh_detail_installed();
                    }
                }
            }
            ui.allocate(vec2(w, 16.0));

            match self.detail_tab {
                0 => {
                    let status = self.launch.status.clone();
                    let busy = matches!(status.as_str(), "running" | "preparing" | "downloading");
                    if busy {
                        let bus = ui.allocate(vec2(w, 62.0));
                        paint_card(ui, bus, 18.0, 0.0);
                        let tint = if status == "running" { GREEN } else { accent };
                        paint_status_dot(ui, vec2(bus.min.x + 24.0, bus.center().y), tint);
                        let status_label = tracked(&status.to_uppercase());
                        paint_text(
                            ui,
                            vec2(bus.min.x + 38.0, bus.min.y + 12.0),
                            &status_label,
                            9.0,
                            Weight::Semibold,
                            tint,
                        );
                        let mut msg = self.launch.message.clone().unwrap_or_default();
                        if msg.is_empty() {
                            msg = "Minecraft is getting ready…".to_string();
                        }
                        let stop_w = 126.0;
                        let msg = ellipsize(
                            ui,
                            &msg,
                            11.5,
                            Weight::Regular,
                            (bus.max.x - 14.0 - stop_w - 8.0 - (bus.min.x + 38.0)).max(60.0),
                        );
                        paint_text(
                            ui,
                            vec2(bus.min.x + 38.0, bus.min.y + 28.0),
                            &msg,
                            11.5,
                            Weight::Regular,
                            Color::white(0.72),
                        );
                        let stop_rect = Rect::from_min_size(
                            vec2(bus.max.x - 14.0 - stop_w, bus.center().y - 18.0),
                            vec2(stop_w, 36.0),
                        );
                        if capsule_button(
                            ui,
                            "detail-stop",
                            stop_rect,
                            "Stop game",
                            Some(Icon::Close),
                            Color::hex(0xFB7185).alpha(0.18),
                            Color::hex(0xFB7185).alpha(0.30),
                            Color::hex(0xFB7185).alpha(0.38),
                            Color::hex(0xFFD0D6),
                        ) {
                            self.call_async("stopLaunch", "stopInstance", json!([]), 30);
                        }
                        ui.allocate(vec2(w, 12.0));
                    }

                    let actions = ui.allocate(vec2(w, 56.0));
                    let play_rect = Rect::from_min_size(
                        vec2(actions.min.x, actions.min.y + 6.0),
                        vec2(148.0, 44.0),
                    );
                    let folder_rect = Rect::from_min_size(
                        vec2(play_rect.max.x + 10.0, actions.min.y + 6.0),
                        vec2(148.0, 44.0),
                    );
                    let mods_rect = Rect::from_min_size(
                        vec2(folder_rect.max.x + 10.0, actions.min.y + 6.0),
                        vec2(184.0, 44.0),
                    );
                    if capsule_button(
                        ui,
                        "detail-play",
                        play_rect,
                        "Play",
                        Some(Icon::Play),
                        GREEN,
                        GREEN.lerp(Color::WHITE, 0.16),
                        Color::TRANSPARENT,
                        GREEN_INK,
                    ) {
                        self.play_instance(&instance.id, &instance.name);
                    }
                    if capsule_button(
                        ui,
                        "detail-folder",
                        folder_rect,
                        "Open folder",
                        Some(Icon::Folder),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.13),
                        Color::white(0.86),
                    ) {
                        self.call_async(
                            "openFolder",
                            "openInstanceFolder",
                            json!([instance.id.clone()]),
                            30,
                        );
                    }
                    if capsule_button(
                        ui,
                        "detail-mods-folder",
                        mods_rect,
                        "Open mods folder",
                        Some(Icon::Layers),
                        Color::white(0.06),
                        Color::white(0.13),
                        Color::white(0.13),
                        Color::white(0.86),
                    ) {
                        self.call_async(
                            "openFolder",
                            "openModsFolder",
                            json!([instance.id.clone(), "mod"]),
                            30,
                        );
                    }
                    let mem = format!(
                        "{:.0}–{:.0} MB allocated",
                        instance.memory_min_mb, instance.memory_max_mb
                    );
                    let mem_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&mem, &style)
                    };
                    if mem_layout.size.x < actions.width() - 520.0 {
                        paint_text(
                            ui,
                            vec2(
                                actions.max.x - mem_layout.size.x,
                                actions.min.y + 27.0,
                            ),
                            &mem,
                            10.0,
                            Weight::Regular,
                            Color::white(0.42),
                        );
                    }

                    let del_row = ui.allocate(vec2(w, 64.0));
                    paint_hairline(ui, del_row.min.x, del_row.max.x, del_row.min.y + 2.0);
                    let del_w = 170.0;
                    let del_rect = Rect::from_min_size(
                        vec2(del_row.max.x - del_w, del_row.min.y + 16.0),
                        vec2(del_w, 38.0),
                    );
                    if capsule_button(
                        ui,
                        "detail-delete",
                        del_rect,
                        "Delete instance",
                        Some(Icon::Trash),
                        Color::hex(0xFB7185).alpha(0.14),
                        Color::hex(0xFB7185).alpha(0.26),
                        Color::hex(0xFB7185).alpha(0.32),
                        Color::hex(0xFFC7CE),
                    ) {
                        self.confirm_delete = true;
                    }
                    let note = ellipsize(
                        ui,
                        "Moves the instance folder to the recycle bin.",
                        10.5,
                        Weight::Regular,
                        (del_rect.min.x - 12.0 - del_row.min.x).max(80.0),
                    );
                    paint_text(
                        ui,
                        vec2(del_row.min.x, del_row.min.y + 29.0),
                        &note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.42),
                    );
                }
                1 => {
                    let name_block = ui.allocate(vec2(w, 62.0));
                    paint_tracked(
                        ui,
                        vec2(name_block.min.x, name_block.min.y),
                        "NAME",
                        9.0,
                        Weight::Semibold,
                        Color::white(0.42),
                    );
                    text_field_at(
                        ui,
                        "detail-name",
                        Rect::from_min_size(
                            vec2(name_block.min.x, name_block.min.y + 16.0),
                            vec2(w, 38.0),
                        ),
                        &mut self.detail_name,
                        "Instance name",
                    );
                    ui.allocate(vec2(w, 6.0));

                    let mem = ui.allocate(vec2(w, 124.0));
                    let gap = 14.0;
                    let col_w = ((w - gap) * 0.5).max(140.0);
                    let max_x = mem.min.x + col_w + gap;
                    let min_r = slider_at(
                        ui,
                        "detail-min",
                        Rect::from_min_size(vec2(mem.min.x, mem.min.y + 68.0), vec2(col_w, 34.0)),
                        &mut self.detail_min_mb,
                        512.0..=32768.0,
                        256.0,
                        GREEN,
                    );
                    ui.ctx.access_label(min_r.id, "Minimum memory");
                    let max_r = slider_at(
                        ui,
                        "detail-max",
                        Rect::from_min_size(vec2(max_x, mem.min.y + 68.0), vec2(col_w, 34.0)),
                        &mut self.detail_max_mb,
                        512.0..=65536.0,
                        256.0,
                        GREEN,
                    );
                    ui.ctx.access_label(max_r.id, "Maximum memory");
                    paint_tracked(
                        ui,
                        vec2(mem.min.x, mem.min.y),
                        "MINIMUM MEMORY",
                        9.0,
                        Weight::Semibold,
                        Color::white(0.42),
                    );
                    paint_text(
                        ui,
                        vec2(mem.min.x, mem.min.y + 16.0),
                        &format!("{:.1} GB", self.detail_min_mb / 1024.0),
                        24.0,
                        Weight::Bold,
                        Color::white(0.96),
                    );
                    let min_mb = format!("{} MB", self.detail_min_mb.round() as i64);
                    let min_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&min_mb, &style)
                    };
                    paint_text(
                        ui,
                        vec2(mem.min.x + col_w - min_layout.size.x, mem.min.y + 28.0),
                        &min_mb,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    paint_tracked(
                        ui,
                        vec2(max_x, mem.min.y),
                        "MAXIMUM MEMORY",
                        9.0,
                        Weight::Semibold,
                        Color::white(0.42),
                    );
                    paint_text(
                        ui,
                        vec2(max_x, mem.min.y + 16.0),
                        &format!("{:.1} GB", self.detail_max_mb / 1024.0),
                        24.0,
                        Weight::Bold,
                        Color::white(0.96),
                    );
                    let max_mb = format!("{} MB", self.detail_max_mb.round() as i64);
                    let max_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&max_mb, &style)
                    };
                    paint_text(
                        ui,
                        vec2(max_x + col_w - max_layout.size.x, mem.min.y + 28.0),
                        &max_mb,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    ui.allocate(vec2(w, 6.0));

                    let footer = ui.allocate(vec2(w, 58.0));
                    paint_hairline(ui, footer.min.x, footer.max.x, footer.min.y);
                    let save_w = 176.0;
                    let save_rect = Rect::from_min_size(
                        vec2(footer.max.x - save_w, footer.min.y + 14.0),
                        vec2(save_w, 40.0),
                    );
                    if capsule_button(
                        ui,
                        "detail-save",
                        save_rect,
                        "Save settings",
                        Some(Icon::Check),
                        accent.alpha(0.24),
                        accent.alpha(0.38),
                        accent.alpha(0.48),
                        Color::WHITE,
                    ) {
                        self.call_async(
                            "settingsSave",
                            "updateInstance",
                            json!([instance.id.clone(), {
                                "name": self.detail_name,
                                "memoryMinMb": self.detail_min_mb as i64,
                                "memoryMaxMb": self.detail_max_mb.max(self.detail_min_mb) as i64,
                                "loader": instance.loader,
                                "gameVersion": instance.game_version,
                            }]),
                            60,
                        );
                    }
                    let note = ellipsize(
                        ui,
                        "Applies to this instance only.",
                        10.5,
                        Weight::Regular,
                        (save_rect.min.x - 12.0 - footer.min.x).max(80.0),
                    );
                    paint_text(
                        ui,
                        vec2(footer.min.x, footer.min.y + 28.0),
                        &note,
                        10.5,
                        Weight::Regular,
                        Color::white(0.42),
                    );
                }
                _ => {
                    if self.detail_installed.is_empty() {
                        let empty = ui.allocate(vec2(w, 144.0));
                        paint_empty_card(
                            ui,
                            empty,
                            Icon::Layers,
                            "No mods installed",
                            "Install mods from the Mods page and they will show up here.",
                        );
                    } else {
                        let mut i = 0;
                        while i < self.detail_installed.len() {
                            let row = ui.allocate(vec2(w, 58.0));
                            paint_card(ui, row, 16.0, 0.0);
                            let tile = Rect::from_min_size(
                                vec2(row.min.x + 12.0, row.center().y - 16.0),
                                vec2(32.0, 32.0),
                            );
                            paint_icon_tile(ui, tile, Icon::Layers, accent);
                            let name = self.detail_installed[i].name.clone();
                            let file = self.detail_installed[i].file_name.clone();
                            let mod_id = self.detail_installed[i].id.clone();
                            let tx = tile.max.x + 12.0;
                            let right_space = 62.0 + 8.0 + 34.0 + 12.0;
                            let text_w = (row.max.x - right_space - tx).max(60.0);
                            let title = ellipsize(ui, &name, 13.5, Weight::Semibold, text_w);
                            let sub = ellipsize(ui, &file, 10.5, Weight::Regular, text_w);
                            paint_text(
                                ui,
                                vec2(tx, row.min.y + 12.0),
                                &title,
                                13.5,
                                Weight::Semibold,
                                Color::white(0.95),
                            );
                            paint_text(
                                ui,
                                vec2(tx, row.min.y + 32.0),
                                &sub,
                                10.5,
                                Weight::Regular,
                                Color::white(0.45),
                            );
                            let trash_rect = Rect::from_center_size(
                                vec2(row.max.x - 12.0 - 17.0, row.center().y),
                                vec2(34.0, 34.0),
                            );
                            let toggle_rect = Rect::from_min_size(
                                vec2(trash_rect.min.x - 10.0 - 62.0, row.center().y - 15.0),
                                vec2(62.0, 30.0),
                            );
                            let mut enabled = self.detail_installed[i].enabled;
                            if toggle_at(ui, ("detail-mod-toggle", i), toggle_rect, &mut enabled) {
                                self.detail_installed[i].enabled = enabled;
                                self.call_async(
                                    "toggleMod",
                                    "toggleMod",
                                    json!([instance.id.clone(), mod_id.clone(), enabled, "mod"]),
                                    30,
                                );
                            }
                            let mut removed = false;
                            if icon_square_button(
                                ui,
                                ("detail-mod-trash", i),
                                trash_rect,
                                Icon::Trash,
                                Color::white(0.05),
                                Color::hex(0xFB7185).alpha(0.20),
                                Color::white(0.10),
                                Color::hex(0xFB7185).alpha(0.85),
                            ) {
                                self.detail_installed.retain(|m| m.id != mod_id);
                                self.call_async(
                                    "deleteInstalled",
                                    "deleteMod",
                                    json!([instance.id.clone(), mod_id, "mod"]),
                                    30,
                                );
                                removed = true;
                            }
                            ui.allocate(vec2(w, 8.0));
                            if !removed {
                                i += 1;
                            }
                        }
                        ui.allocate(vec2(w, 4.0));
                    }
                }
            }
        });
        self.detail_open = open;
        if !open {
            self.detail_id = None;
        }
    }

    fn mod_detail_sheet(&mut self, ctx: &mut Context) {
        let mut open = self.mods.project_open;
        let project = self.mods.project.clone();
        let active = self.active_instance();
        sheet(ctx, Id::new("mod-detail"), &mut open, 680.0, 580.0, |ui| {
            ScrollArea::new()
                .id("mod-detail-scroll")
                .fade(14.0, 18.0)
                .insets(2.0, 18.0)
                .show(ui, |ui| {
                    ui.spacing = 0.0;
                    let w = ui.available_width();
                    let accent = ui.ctx.theme.accent;
                    let Some(project) = project.clone() else {
                        let r = ui.allocate(vec2(w, 140.0));
                        paint_empty_card(
                            ui,
                            r,
                            Icon::Search,
                            "Loading project…",
                            "Fetching the description and compatible files.",
                        );
                        return;
                    };
                    let result = project.result.clone();

                    // ---- Project header --------------------------------
                    let head = ui.allocate(vec2(w, 88.0));
                    let tile = Rect::from_min_size(
                        vec2(head.min.x, head.min.y + 4.0),
                        vec2(60.0, 60.0),
                    );
                    let palette = [
                        GREEN,
                        accent,
                        Color::hex(0x64B5F6),
                        Color::hex(0xF6C860),
                        Color::hex(0xFB7185),
                    ];
                    let tint = palette[(hash_str(&result.slug) as usize) % palette.len()];
                    let letter: String = result
                        .name
                        .chars()
                        .next()
                        .map(|c| c.to_uppercase().collect())
                        .unwrap_or_else(|| "M".to_string());
                    paint_letter_tile(ui, tile, &letter, tint);
                    let tx = tile.max.x + 16.0;
                    let text_w = (w - (tx - head.min.x)).max(100.0);
                    let kind = self
                        .content_type_for_page()
                        .unwrap_or("mod")
                        .replace("resourcepack", "RESOURCE PACK")
                        .replace("datapack", "DATA PACK")
                        .to_uppercase();
                    let kicker = tracked(&format!("{}  ·  {}", result.source.to_uppercase(), kind));
                    paint_text(
                        ui,
                        vec2(tx, head.min.y + 2.0),
                        &kicker,
                        9.0,
                        Weight::Semibold,
                        Color::white(0.44),
                    );
                    let title = ellipsize(ui, &result.name, 22.0, Weight::Bold, text_w);
                    paint_text(
                        ui,
                        vec2(tx, head.min.y + 16.0),
                        &title,
                        22.0,
                        Weight::Bold,
                        Color::white(0.97),
                    );
                    let byline = ellipsize(
                        ui,
                        &format!("by {}", result.author),
                        12.0,
                        Weight::Regular,
                        text_w,
                    );
                    paint_text(
                        ui,
                        vec2(tx, head.min.y + 44.0),
                        &byline,
                        12.0,
                        Weight::Regular,
                        Color::white(0.56),
                    );
                    let mut stats_line = format!(
                        "{} downloads  ·  {} follows",
                        format_downloads(result.downloads),
                        format_downloads(result.follows)
                    );
                    if !result.categories.is_empty() {
                        stats_line.push_str(&format!("  ·  {}", result.categories.join(", ")));
                    }
                    let stats_line = ellipsize(ui, &stats_line, 10.5, Weight::Regular, text_w);
                    paint_text(
                        ui,
                        vec2(tx, head.min.y + 64.0),
                        &stats_line,
                        10.5,
                        Weight::Regular,
                        Color::white(0.42),
                    );
                    paint_hairline(ui, head.min.x, head.max.x, head.max.y - 1.0);

                    // ---- Description -----------------------------------
                    let raw_body = if !project.body.trim().is_empty() {
                        project.body.trim()
                    } else if !project.description.trim().is_empty() {
                        project.description.trim()
                    } else {
                        result.summary.trim()
                    };
                    let mut body: String = raw_body.chars().take(1400).collect();
                    if raw_body.chars().count() > 1400 {
                        body.push('…');
                    }
                    if body.is_empty() {
                        body = "No description provided.".to_string();
                    }
                    let body_layout = {
                        let style = TextStyle::new(12.5).wrap(w).weight(Weight::Regular);
                        ui.layout_text(&body, &style)
                    };
                    let body_h = body_layout.size.y.max(18.0);
                    let body_rect = ui.allocate(vec2(w, body_h + 30.0));
                    ui.painter().text(
                        vec2(body_rect.min.x, body_rect.min.y + 14.0),
                        &body_layout,
                        Color::white(0.70),
                    );

                    // ---- Versions --------------------------------------
                    let sec = ui.allocate(vec2(w, 36.0));
                    let count_label = format!(
                        "{} file{}",
                        project.versions.len(),
                        if project.versions.len() == 1 { "" } else { "s" }
                    );
                    let _ = section_header(ui, sec, "Versions", Some(&count_label), None);
                    ui.allocate(vec2(w, 4.0));
                    if project.versions.is_empty() {
                        let empty = ui.allocate(vec2(w, 124.0));
                        paint_empty_card(
                            ui,
                            empty,
                            Icon::Download,
                            "No compatible files",
                            "No files match this instance's game version and loader.",
                        );
                    } else {
                        let source = result.source.clone();
                        let project_id = result.id.clone();
                        for (i, version) in project.versions.iter().take(8).enumerate() {
                            let version = version.clone();
                            let row = ui.allocate(vec2(w, 64.0));
                            paint_card(ui, row, 16.0, 0.0);
                            let icon_rect = Rect::from_min_size(
                                vec2(row.min.x + 12.0, row.center().y - 17.0),
                                vec2(34.0, 34.0),
                            );
                            paint_icon_tile(ui, icon_rect, Icon::Download, accent);
                            let install_w = 104.0;
                            let install_rect = Rect::from_min_size(
                                vec2(row.max.x - 12.0 - install_w, row.center().y - 17.0),
                                vec2(install_w, 34.0),
                            );
                            let tx = icon_rect.max.x + 12.0;
                            let text_w = (install_rect.min.x - 10.0 - tx).max(60.0);
                            let version_title = if version.version_number.trim().is_empty() {
                                version.file_name.clone()
                            } else {
                                version.version_number.clone()
                            };
                            let version_title =
                                ellipsize(ui, &version_title, 13.5, Weight::Semibold, text_w);
                            let meta = format!(
                                "{}  ·  {}  ·  {}",
                                version.file_name,
                                format_size(version.size),
                                version.release_type
                            );
                            let meta = ellipsize(ui, &meta, 10.5, Weight::Regular, text_w);
                            paint_text(
                                ui,
                                vec2(tx, row.min.y + 13.0),
                                &version_title,
                                13.5,
                                Weight::Semibold,
                                Color::white(0.95),
                            );
                            paint_text(
                                ui,
                                vec2(tx, row.min.y + 33.0),
                                &meta,
                                10.5,
                                Weight::Regular,
                                Color::white(0.45),
                            );
                            if capsule_button(
                                ui,
                                ("mod-version-install", i),
                                install_rect,
                                "Install",
                                Some(Icon::Download),
                                GREEN,
                                GREEN.lerp(Color::WHITE, 0.16),
                                Color::TRANSPARENT,
                                GREEN_INK,
                            ) {
                                if let (Some(active), Some(content_type)) =
                                    (&active, self.content_type_for_page())
                                {
                                    self.call_async(
                                        "installMod",
                                        "installMod",
                                        json!([
                                            source.clone(),
                                            project_id.clone(),
                                            active.id,
                                            version.id,
                                            content_type
                                        ]),
                                        600,
                                    );
                                }
                            }
                            ui.allocate(vec2(w, 8.0));
                        }
                    }
                    ui.allocate(vec2(w, 4.0));
                });
        });
        self.mods.project_open = open;
    }

    fn activity_window(&mut self, ctx: &mut Context) {
        let mut open = self.activity_open;
        let tasks = self.tasks.clone();
        let logs = self.logs.clone();
        let hidden = self.hidden_tasks.clone();
        Window::new("Activity")
            .pos(vec2(ctx.screen.max.x - 440.0, 92.0))
            .width(414.0)
            .open(&mut open)
            .show(ctx, |ui| {
                ui.spacing = 0.0;
                let w = ui.available_width();
                let accent = ui.ctx.theme.accent;
                let visible: Vec<Task> = tasks
                    .into_iter()
                    .filter(|t| !hidden.contains(&t.id))
                    .collect();
                let mut dismissed: Option<String> = None;

                if visible.is_empty() && logs.is_empty() {
                    let empty = ui.allocate(vec2(w, 142.0));
                    paint_empty_card(
                        ui,
                        empty,
                        Icon::Bell,
                        "All quiet",
                        "Downloads, installs and launches will show up here.",
                    );
                }

                if !visible.is_empty() {
                    let head = ui.allocate(vec2(w, 26.0));
                    paint_tracked(
                        ui,
                        vec2(head.min.x, head.min.y + 4.0),
                        "TASK QUEUE",
                        8.5,
                        Weight::Semibold,
                        Color::white(0.42),
                    );
                    let count = format!(
                        "{} item{}",
                        visible.len(),
                        if visible.len() == 1 { "" } else { "s" }
                    );
                    let count_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&count, &style)
                    };
                    paint_text(
                        ui,
                        vec2(head.max.x - count_layout.size.x, head.min.y + 2.0),
                        &count,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    ui.allocate(vec2(w, 4.0));

                    for task in &visible {
                        let active = task.status == "active";
                        let card_h = if active { 86.0 } else { 64.0 };
                        let row = ui.allocate(vec2(w, card_h));
                        paint_card(ui, row, 18.0, 0.0);
                        let (status_color, status_text) = match task.status.as_str() {
                            "active" => (
                                accent,
                                if task.indeterminate.unwrap_or(true) {
                                    task.status.to_uppercase()
                                } else {
                                    format!("{:.0}%", task.progress)
                                },
                            ),
                            "done" | "completed" | "complete" => (GREEN, "done".to_string()),
                            "error" | "failed" => (Color::hex(0xFB7185), "failed".to_string()),
                            other => (Color::white(0.55), other.to_string()),
                        };
                        let kind = task.kind.to_lowercase();
                        let icon = if kind.contains("install") || kind.contains("download") {
                            Icon::Download
                        } else if kind.contains("launch") {
                            Icon::Play
                        } else {
                            Icon::Layers
                        };
                        let tile = Rect::from_min_size(
                            vec2(row.min.x + 12.0, row.min.y + 12.0),
                            vec2(30.0, 30.0),
                        );
                        paint_icon_tile(ui, tile, icon, status_color);

                        let dismissable = !active;
                        let dismiss_rect = Rect::from_center_size(
                            vec2(row.max.x - 12.0 - 13.0, row.min.y + 27.0),
                            vec2(26.0, 26.0),
                        );
                        let status_label = tracked(&status_text.to_uppercase());
                        let status_w = {
                            let style = TextStyle::new(8.5).weight(Weight::Semibold);
                            ui.layout_text(&status_label, &style).size.x
                        };
                        let status_right = if dismissable {
                            dismiss_rect.min.x - 8.0
                        } else {
                            row.max.x - 12.0
                        };
                        let tx = tile.max.x + 10.0;
                        let title_w = (status_right - status_w - 8.0 - tx).max(60.0);
                        let title = ellipsize(ui, &task.title, 13.0, Weight::Semibold, title_w);
                        paint_text(
                            ui,
                            vec2(tx, row.min.y + 10.0),
                            &title,
                            13.0,
                            Weight::Semibold,
                            Color::white(0.95),
                        );
                        paint_text(
                            ui,
                            vec2(status_right - status_w, row.min.y + 15.0),
                            &status_label,
                            8.5,
                            Weight::Semibold,
                            status_color,
                        );
                        if let Some(detail) = &task.detail {
                            let detail = ellipsize(
                                ui,
                                detail,
                                10.5,
                                Weight::Regular,
                                (row.max.x - 12.0 - tx).max(60.0),
                            );
                            paint_text(
                                ui,
                                vec2(tx, row.min.y + 30.0),
                                &detail,
                                10.5,
                                Weight::Regular,
                                Color::white(0.48),
                            );
                        }
                        if active {
                            let track = Rect::from_min_size(
                                vec2(tx, row.max.y - 18.0),
                                vec2((row.max.x - 12.0 - tx).max(40.0), 6.0),
                            );
                            ui.painter().fill(track, Corner::Capsule, Color::white(0.08));
                            if task.indeterminate.unwrap_or(true) {
                                let pill_w = (track.width() * 0.34).max(36.0);
                                let s = 0.5 + 0.5 * ((ui.ctx.time as f32) * 1.8).sin();
                                let px = track.min.x + (track.width() - pill_w).max(0.0) * s;
                                let pill = Rect::from_min_size(
                                    vec2(px, track.min.y),
                                    vec2(pill_w, track.height()),
                                );
                                ui.painter().fill(pill, Corner::Capsule, accent);
                                ui.ctx.request_repaint();
                            } else {
                                let frac = (task.progress / 100.0).clamp(0.0, 1.0) as f32;
                                if frac > 0.0 {
                                    let fill = Rect::from_min_size(
                                        track.min,
                                        vec2((track.width() * frac).max(4.0), track.height()),
                                    );
                                    ui.painter().fill(fill, Corner::Capsule, accent);
                                }
                            }
                        }
                        if dismissable
                            && icon_square_button(
                                ui,
                                ("activity-dismiss", &task.id),
                                dismiss_rect,
                                Icon::Close,
                                Color::TRANSPARENT,
                                Color::white(0.10),
                                Color::TRANSPARENT,
                                Color::white(0.52),
                            )
                        {
                            dismissed = Some(task.id.clone());
                        }
                        ui.allocate(vec2(w, 8.0));
                    }
                }

                if !logs.is_empty() {
                    if !visible.is_empty() {
                        ui.allocate(vec2(w, 4.0));
                    }
                    let head = ui.allocate(vec2(w, 28.0));
                    paint_tracked(
                        ui,
                        vec2(head.min.x, head.min.y + 5.0),
                        "GAME LOG",
                        8.5,
                        Weight::Semibold,
                        Color::white(0.42),
                    );
                    let shown: Vec<&LogLine> = logs.iter().rev().take(14).rev().collect();
                    let count = format!("latest {}", shown.len());
                    let count_layout = {
                        let style = TextStyle::new(10.0).weight(Weight::Regular);
                        ui.layout_text(&count, &style)
                    };
                    paint_text(
                        ui,
                        vec2(head.max.x - count_layout.size.x, head.min.y + 3.0),
                        &count,
                        10.0,
                        Weight::Regular,
                        Color::white(0.40),
                    );
                    let line_h = 16.0;
                    let card_h = 18.0 + shown.len() as f32 * line_h;
                    let card = ui.allocate(vec2(w, card_h));
                    paint_card(ui, card, 18.0, 0.0);
                    let text_w = (card.width() - 24.0).max(60.0);
                    for (i, line) in shown.iter().enumerate() {
                        let text = ellipsize(ui, &line.text, 9.5, Weight::Regular, text_w);
                        let color = if line.stream.to_lowercase().contains("err") {
                            Color::hex(0xFB7185).alpha(0.85)
                        } else {
                            Color::white(0.58)
                        };
                        paint_text(
                            ui,
                            vec2(card.min.x + 12.0, card.min.y + 9.0 + i as f32 * line_h),
                            &text,
                            9.5,
                            Weight::Regular,
                            color,
                        );
                    }
                }

                if let Some(id) = dismissed {
                    self.hidden_tasks.push(id);
                }
                ui.allocate(vec2(w, 4.0));
            });
        self.activity_open = open;
    }
}

fn capture(dir: &str, demo: bool) -> Result<(), String> {
    use rust_glass::headless::Headless;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut app = LauncherApp::new(demo);
    app.capturing = true;
    let compact = std::env::args().any(|arg| arg == "--compact");
    app.collapsed = std::env::args().any(|arg| arg == "--collapsed");
    let (width, height) = if compact { (1080, 700) } else { (1440, 900) };
    let mut host = Headless::new(width, height, 1.0)?;
    app.setup(&mut host.ctx);
    let names = [
        "01-home",
        "02-instances",
        "03-mods",
        "04-shaders",
        "05-settings",
        "06-resources",
        "07-data",
    ];
    let pages = [0usize, 1, 2, 3, 6, 4, 5];
    for (name, page) in names.iter().zip(pages) {
        app.page = page;
        app.prev_page = usize::MAX;
        for _ in 0..3 {
            host.settle(&mut app, 1.2);
            std::thread::sleep(Duration::from_millis(500));
        }
        let path = PathBuf::from(dir).join(format!("{name}.png"));
        image::save_buffer(&path, &host.pixels(), width, height, image::ColorType::Rgba8)
            .map_err(|e| e.to_string())?;
        println!("saved {}", path.display());
        if page == 6 {
            app.game_settings = true;
            host.settle(&mut app, 1.2);
            let path = PathBuf::from(dir).join("05-game-settings.png");
            image::save_buffer(path, &host.pixels(), width, height, image::ColorType::Rgba8)
                .map_err(|e| e.to_string())?;
            app.game_settings = false;
        }
    }
    if demo && !compact && !app.collapsed {
        use rust_glass::input::{Event, Key, Modifiers};
        app.page = 0;
        host.settle(&mut app, 1.2);
        // Exercise the same press, drag and release gesture as the tab bar preview.
        host.step(&mut app, 0.016, &[Event::PointerMoved(vec2(80.0, 110.0)), Event::PointerDown]);
        for i in 1..=16 {
            host.step(&mut app, 0.016, &[Event::PointerMoved(vec2(80.0, 110.0 + 7.0 * i as f32))]);
        }
        image::save_buffer(PathBuf::from(dir).join("09-sidebar-drag.png"), &host.pixels(),
            width, height, image::ColorType::Rgba8).map_err(|e| e.to_string())?;
        host.step(&mut app, 0.016, &[Event::PointerUp]);
        host.settle(&mut app, 1.2);
        if app.page != 2 { return Err(format!("Sidebar drag selected page {}", app.page)); }
        app.page = 0;
        host.settle(&mut app, 1.2);
        host.step(&mut app, 0.016, &[Event::PointerMoved(vec2(360.0, 560.0))]);
        host.step(&mut app, 0.016, &[Event::SecondaryDown]);
        host.settle(&mut app, 1.2);
        let path = PathBuf::from(dir).join("08-instance-menu.png");
        image::save_buffer(path, &host.pixels(), width, height, image::ColorType::Rgba8)
            .map_err(|e| e.to_string())?;
        host.step(&mut app, 0.016, &[Event::Key(Key::Escape)]);
        host.settle(&mut app, 1.2);
        host.step(&mut app, 0.016, &[
            Event::Modifiers(Modifiers { command: true, ..Default::default() }),
            Event::Key(Key::Char('b')),
        ]);
        host.settle(&mut app, 1.2);
        if !app.collapsed {
            return Err("Sidebar shortcut did not collapse navigation".into());
        }
    }
    Ok(())
}

fn capture_overlays(dir: &str, demo: bool) -> Result<(), String> {
    use rust_glass::headless::Headless;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut app = LauncherApp::new(demo);
    app.capturing = true;
    let mut host = Headless::new(1440, 900, 1.0)?;
    app.setup(&mut host.ctx);
    let settle = |app: &mut LauncherApp, host: &mut Headless, rounds: usize| {
        for _ in 0..rounds {
            host.settle(app, 1.0);
            std::thread::sleep(Duration::from_millis(300));
        }
    };
    let save = |host: &Headless, name: &str| -> Result<(), String> {
        let path = PathBuf::from(dir).join(name);
        image::save_buffer(&path, &host.pixels(), 1440, 900, image::ColorType::Rgba8)
            .map_err(|e| e.to_string())?;
        println!("saved {}", path.display());
        Ok(())
    };

    settle(&mut app, &mut host, 4);

    // Create-instance modal over the library.
    app.page = 1;
    app.prev_page = usize::MAX;
    app.create_open = true;
    settle(&mut app, &mut host, 5);
    save(&host, "06-create-modal.png")?;
    app.create_open = false;
    settle(&mut app, &mut host, 3);

    // Instance detail: overview, settings, mods.
    if let Some(inst) = app
        .config
        .as_ref()
        .and_then(|c| c.instances.first().cloned())
    {
        app.open_detail(&inst);
    }
    settle(&mut app, &mut host, 4);
    save(&host, "07-detail-overview.png")?;
    app.detail_tab = 1;
    settle(&mut app, &mut host, 3);
    save(&host, "08-detail-settings.png")?;
    app.detail_tab = 2;
    app.refresh_detail_installed();
    settle(&mut app, &mut host, 5);
    save(&host, "09-detail-mods.png")?;
    app.detail_open = false;
    settle(&mut app, &mut host, 3);
    app.detail_id = None;

    // Mod detail sheet over the Mods page.
    app.page = 2;
    app.prev_page = usize::MAX;
    settle(&mut app, &mut host, 5);
    if let (Some(active), Some(first)) = (
        app.active_instance(),
        app.mods.results.first().cloned(),
    ) {
        app.call_async(
            "modProject",
            "getModProject",
            json!([
                first.source,
                first.id,
                active.game_version,
                active.loader,
                "mod"
            ]),
            60,
        );
    }
    settle(&mut app, &mut host, 5);
    save(&host, "10-mod-sheet.png")?;
    app.mods.project_open = false;
    settle(&mut app, &mut host, 3);

    // Activity window: empty, then populated demo tasks + logs.
    app.activity_open = true;
    settle(&mut app, &mut host, 4);
    save(&host, "11-activity-empty.png")?;
    app.client = None;
    app.last_try = f64::MAX * 0.5;
    app.tasks = vec![
        Task {
            id: "t1".into(),
            kind: "install".into(),
            title: "Installing Sodium".into(),
            detail: Some("Downloading sodium-fabric-0.6.1.jar".into()),
            progress: 64.0,
            indeterminate: Some(false),
            status: "active".into(),
            instance_id: Some("i1".into()),
            created_at: 0,
            finished_at: None,
        },
        Task {
            id: "t2".into(),
            kind: "install".into(),
            title: "Updating Lithium".into(),
            detail: Some("Resolving dependencies…".into()),
            progress: 0.0,
            indeterminate: Some(true),
            status: "active".into(),
            instance_id: Some("i1".into()),
            created_at: 0,
            finished_at: None,
        },
        Task {
            id: "t3".into(),
            kind: "launch".into(),
            title: "Launched Survival World".into(),
            detail: Some("Game exited with code 0".into()),
            progress: 100.0,
            indeterminate: Some(false),
            status: "done".into(),
            instance_id: Some("i1".into()),
            created_at: 0,
            finished_at: Some(1),
        },
    ];
    app.logs = vec![
        LogLine {
            stream: "stdout".into(),
            text: "[12:04:01] [main/INFO]: Loading Minecraft 1.21.4 with Fabric Loader 0.16.9".into(),
            time: 0,
        },
        LogLine {
            stream: "stdout".into(),
            text: "[12:04:02] [main/INFO]: Loading 2 mods: sodium, lithium".into(),
            time: 0,
        },
        LogLine {
            stream: "stderr".into(),
            text: "[12:04:04] [Render thread/WARN]: Option renderDistance clamped to 32".into(),
            time: 0,
        },
        LogLine {
            stream: "stdout".into(),
            text: "[12:04:06] [main/INFO]: Sound engine started".into(),
            time: 0,
        },
    ];
    settle(&mut app, &mut host, 4);
    save(&host, "12-activity.png")?;

    // First-run onboarding over the wallpaper.
    app.activity_open = false;
    if let Some(config) = app.config.as_mut() {
        config.onboarded = false;
    }
    settle(&mut app, &mut host, 4);
    save(&host, "13-onboarding.png")?;

    // Connecting card while the backend is unreachable.
    if let Some(config) = app.config.as_mut() {
        config.onboarded = true;
    }
    app.bootstrap = None;
    app.boot_inflight = true;
    app.client_error = "No bridge.json found. Start the launcher through Electron or run-rust.bat.".into();
    settle(&mut app, &mut host, 4);
    save(&host, "14-connecting.png")?;
    Ok(())
}

fn window_icon() -> Option<WindowIcon> {
    let image = image::load_from_memory(include_bytes!("../../logo/white.png"))
        .ok()?
        .to_rgba8();
    let (width, height) = image.dimensions();
    Some(WindowIcon {
        width,
        height,
        rgba: image.into_raw(),
    })
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let demo = args.iter().any(|a| a == "--demo")
        || std::env::var("CCR_DEMO").map(|v| v == "1").unwrap_or(false);
    if let Some(i) = args.iter().position(|a| a == "--capture") {
        let dir = args.get(i + 1).map(|s| s.as_str()).unwrap_or("captures");
        if let Err(e) = capture(dir, demo) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    if let Some(i) = args.iter().position(|a| a == "--capture-overlays") {
        let dir = args
            .get(i + 1)
            .map(|s| s.as_str())
            .unwrap_or("captures-overlays");
        if let Err(e) = capture_overlays(dir, demo) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    let result = run(
        Options {
            title: "ccrLauncher".into(),
            size: (1440.0, 900.0),
            min_size: (1080.0, 700.0),
            icon: window_icon(),
            ..Default::default()
        },
        LauncherApp::new(demo),
    );
    if let Err(e) = result {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

#[cfg(all(windows, test))]
mod frame_tests;
