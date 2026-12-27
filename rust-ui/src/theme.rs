//! The look of the launcher: what the Appearance settings hold, how they are
//! kept, and the colors every page draws with.

use rust_glass::prelude::{Color, Theme};
use rust_glass::{DotStyle, Flat};
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use std::path::PathBuf;

pub const AMBER: Color = Color::hex(0xF6C860);
/// Only for destructive actions and errors.
pub const RED: Color = Color::hex(0xFF646C);

/// The animated backgrounds, in the order of their ids in rust-glass.
/// Saved settings hold the id, so add new ones at the end.
pub const BACKGROUNDS: [&str; 25] = [
    "Aurora", "Silk", "Plasma", "Ripples", "Warp Stars",
    "Tunnel", "Galaxy", "Lava Lamp", "Cells", "Contours",
    "Dunes", "Digital Rain", "Fireflies", "Snowfall", "Moonlit Sea",
    "Neon Grid", "Nebula", "Pulse", "Moiré", "Kaleidoscope",
    "Voxel Hills", "Portal", "Truchet", "Planet", "Torus",
];

/// Name, primary, secondary and ink.
pub const PRESETS: [(&str, [u32; 3]); 8] = [
    ("Blue & Jade", [0x4D9BFF, 0x1FD6A0, 0x060F16]),
    ("Deep Sea", [0x22D3EE, 0x5B7CFA, 0x041018]),
    ("Violet", [0xA78BFA, 0xF472B6, 0x0D0A1A]),
    ("Emerald", [0x4ADE80, 0xB5E34A, 0x06120C]),
    ("Amber", [0xFBBF24, 0xFB8B5E, 0x140E06]),
    ("Rose", [0xFB7185, 0xF0ABFC, 0x160A10]),
    ("Mono", [0xE5E7EB, 0x9CA3AF, 0x0A0B0D]),
    ("Pocket", [0xC4D84A, 0x7DB24A, 0x0B140A]),
];

pub const DOTS: [(&str, DotStyle); 4] = [
    ("Dither", DotStyle::Bayer),
    ("Halftone", DotStyle::Halftone),
    ("Matrix", DotStyle::Matrix),
    ("Blocks", DotStyle::Blocks),
];
pub const FPS: [(&str, f32); 3] = [("15", 15.0), ("30", 30.0), ("60", 60.0)];
pub const SURFACES: [&str; 4] = ["Dither", "Dots", "Solid", "Glass"];
pub const GLASS: usize = 3;
pub const ARTWORK: [&str; 3] = ["Dither", "Duotone", "Original"];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Appearance {
    /// Primary, secondary and ink as RGB.
    pub colors: [u32; 3],
    pub background: usize,
    pub animate: bool,
    pub unfocused: bool,
    pub speed: f32,
    pub fps: usize,
    pub dots: usize,
    pub dot_size: f32,
    pub strength: f32,
    pub surface: usize,
    pub opacity: f32,
    pub radius: f32,
    pub artwork: usize,
    pub dotted_titles: bool,
    pub reduce_motion: bool,
}

impl Default for Appearance {
    fn default() -> Self {
        Self {
            colors: PRESETS[0].1,
            background: 0,
            animate: true,
            unfocused: false,
            speed: 1.0,
            fps: 1,
            dots: 0,
            dot_size: 3.0,
            strength: 0.5,
            surface: 0,
            opacity: 0.92,
            radius: 6.0,
            artwork: 0,
            dotted_titles: true,
            reduce_motion: false,
        }
    }
}

impl Appearance {
    /// The file can be edited by hand, so every value goes back in its range.
    pub fn checked(mut self) -> Self {
        let last = |v: usize, len: usize| v.min(len - 1);
        self.colors = self.colors.map(|c| c & 0xFF_FFFF);
        // All text is light, so the ink has to stay dark.
        let (h, s, v) = Color::hex(self.colors[2]).to_hsv();
        if v > 0.24 {
            self.colors[2] = Color::from_hsv(h, s, 0.24).to_hex();
        }
        self.background = last(self.background, BACKGROUNDS.len());
        self.fps = last(self.fps, FPS.len());
        self.dots = last(self.dots, DOTS.len());
        self.surface = last(self.surface, SURFACES.len());
        self.artwork = last(self.artwork, ARTWORK.len());
        self.speed = self.speed.clamp(0.1, 3.0);
        self.dot_size = self.dot_size.clamp(2.0, 8.0);
        self.strength = self.strength.clamp(0.1, 1.0);
        self.opacity = self.opacity.clamp(0.6, 1.0);
        self.radius = self.radius.clamp(0.0, 14.0);
        self
    }

    /// The colors that match an accent picked before there were themes.
    pub fn for_accent(accent: &str) -> Self {
        let colors = PRESETS.iter().find(|(name, _)| name.eq_ignore_ascii_case(accent));
        Self { colors: colors.map_or(PRESETS[0].1, |p| p.1), ..Self::default() }
    }

    /// Makes this the look of the interface. `still` holds the background.
    pub fn apply(&self, theme: &mut Theme, still: bool) {
        LOOK.set(*self);
        theme.dark = true;
        theme.accent = primary();
        theme.reduce_motion = self.reduce_motion;
        theme.flat = (self.surface != GLASS).then(|| Flat {
            fill: surface(),
            well: ink().lerp(primary(), 0.05),
            line: primary().lerp(Color::WHITE, 0.4).alpha(0.16),
            ramp: primary().alpha(if self.surface < 2 { 0.20 } else { 0.0 }),
            radius: self.radius,
            cell: 2.0,
        });
        theme.palette = [ink(), primary(), secondary()];
        theme.pattern_fps = if self.animate && !self.reduce_motion && !still { FPS[self.fps].1 } else { 0.0 };
        theme.pattern_speed = self.speed;
        theme.pattern_unfocused = self.unfocused;
    }
}

thread_local! {
    static LOOK: Cell<Appearance> = Cell::new(Appearance::default());
}

/// The look this frame is drawn with.
pub fn look() -> Appearance {
    LOOK.get()
}

/// A picked color, light enough to stand out from the ink.
fn visible(rgb: u32) -> Color {
    let c = Color::hex(rgb);
    c.lerp(Color::WHITE, ((0.42 - c.luma()) / 0.58).clamp(0.0, 1.0))
}

/// Selections, links and highlights. Blue by default.
pub fn primary() -> Color {
    visible(look().colors[0])
}

/// Play, progress and anything that is on. Jade by default.
pub fn secondary() -> Color {
    visible(look().colors[1])
}

/// The background, and text on bright fills.
pub fn ink() -> Color {
    Color::hex(look().colors[2])
}

pub fn surface() -> Color {
    ink().lerp(primary(), 0.09)
}

pub fn radius() -> f32 {
    look().radius
}

/// Corners of what sits in a card, close to its edge.
pub fn inset() -> f32 {
    (look().radius - 4.0).max(0.0)
}

fn path(name: &str) -> Option<PathBuf> {
    let home = std::env::var_os("APPDATA")
        .or_else(|| std::env::var_os("XDG_CONFIG_HOME"))
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(home.join("ccrLauncher").join(name))
}

fn read(name: &str) -> Option<String> {
    std::fs::read_to_string(path(name)?).ok()
}

fn write(name: &str, text: &str) {
    if let Some(path) = path(name) {
        if path.parent().is_some_and(|dir| std::fs::create_dir_all(dir).is_ok()) {
            let _ = std::fs::write(path, text);
        }
    }
}

pub fn read_collapsed() -> bool {
    read("sidebar.txt").as_deref() == Some("compact")
}

pub fn save_collapsed(collapsed: bool) {
    write("sidebar.txt", if collapsed { "compact" } else { "expanded" });
}

/// `None` until something in Appearance was changed.
pub fn read_appearance() -> Option<Appearance> {
    parse(&read("appearance.json")?)
}

fn parse(text: &str) -> Option<Appearance> {
    serde_json::from_str::<Appearance>(text).ok().map(Appearance::checked)
}

pub fn save_appearance(look: &Appearance) {
    if let Ok(text) = serde_json::to_string_pretty(look) {
        write("appearance.json", &text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appearance_survives_saving_and_bad_files() {
        let look = Appearance { background: 24, dot_size: 5.0, colors: PRESETS[7].1, ..Default::default() };
        assert_eq!(parse(&serde_json::to_string(&look).unwrap()), Some(look));
        // Missing values are the defaults.
        assert_eq!(parse(r#"{"background":3}"#).unwrap().background, 3);
        assert_eq!(parse("{}"), Some(Appearance::default()));
        assert_eq!(parse("not json"), None);
        let wild = parse(r#"{"background":99,"surface":9,"dots":9,"fps":9,"artwork":9,"dotSize":0,
            "opacity":-4,"radius":900,"speed":1e30,"colors":[0,4294967295,16777215]}"#).unwrap();
        assert_eq!(wild, wild.checked());
        assert_eq!((wild.background, wild.surface, wild.dot_size, wild.radius), (24, 3, 2.0, 14.0));
        LOOK.set(wild);
        assert!(ink().luma() < 0.25 && primary().luma() > 0.4);
        LOOK.set(Appearance::default());
    }

    #[test]
    fn old_accents_keep_their_color() {
        assert_eq!(Appearance::for_accent("cyan"), Appearance::default());
        for accent in ["violet", "emerald", "amber", "rose"] {
            assert_ne!(Appearance::for_accent(accent).colors, PRESETS[0].1, "{accent}");
        }
    }
}
