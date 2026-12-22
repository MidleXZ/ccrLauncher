use rust_glass::prelude::Color;
use std::path::PathBuf;

pub const INK: Color = Color::hex(0x081421);
pub const BLUE: Color = Color::hex(0x62BEFF);
pub const SURFACE: Color = Color::hex(0x152433);
pub const RADIUS: f32 = 12.0;
pub const INSET: f32 = 6.0;

fn preference_path() -> Option<PathBuf> {
    let home = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("XDG_CONFIG_HOME"))
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(home.join("ccrLauncher").join("sidebar.txt"))
}

pub fn read_collapsed() -> bool {
    preference_path().and_then(|p| std::fs::read_to_string(p).ok()).as_deref() == Some("compact")
}

pub fn save_collapsed(collapsed: bool) {
    if let Some(path) = preference_path() {
        if let Some(dir) = path.parent() {
            if std::fs::create_dir_all(dir).is_ok() {
                let _ = std::fs::write(path, if collapsed { "compact" } else { "expanded" });
            }
        }
    }
}
