//! The Appearance tab of Settings: every change shows at once.

use super::*;

/// Rows of a card, from top to bottom.
struct Rows {
    x: f32,
    w: f32,
    y: f32,
}

impl Rows {
    fn new(ui: &mut Ui, card: Rect, icon: Icon, title: &str) -> Self {
        paint_card(ui, card, 0.0);
        paint_card_header(ui, card, icon, title);
        Self { x: card.min.x + 24.0, w: card.width() - 48.0, y: card.min.y + 64.0 }
    }

    fn next(&mut self, height: f32) -> Rect {
        let r = Rect::from_min_size(vec2(self.x, self.y), vec2(self.w, height));
        self.y += height;
        r
    }

    /// A row with its name on the left. Returns the place of the control.
    fn named(&mut self, ui: &mut Ui, name: &str, width: f32) -> Rect {
        let r = self.next(44.0);
        paint_text(ui, vec2(r.min.x, r.center().y - 9.0), name, 13.5, Weight::Medium, Color::white(0.86));
        Rect::from_min_size(vec2(r.max.x - width, r.center().y - 18.0), vec2(width, 36.0))
    }

    fn slider(&mut self, ui: &mut Ui, name: &'static str, value: &mut f32, range: (f32, f32), step: f32, text: fn(f32) -> String) {
        let r = self.named(ui, name, self.w - 120.0);
        paint_text(ui, vec2(r.max.x - 44.0, r.center().y - 8.0), &text(*value), 12.5, Weight::Medium, Color::white(0.72));
        let track = Rect::from_min_size(r.min + vec2(0.0, 1.0), vec2(r.width() - 58.0, 34.0));
        let slider = slider_at(ui, name, track, value, range.0..=range.1, step, primary());
        ui.ctx.access_label(slider.id, name);
    }

    fn toggle(&mut self, ui: &mut Ui, name: &'static str, on: &mut bool) {
        let r = self.named(ui, name, 60.0);
        toggle_at(ui, name, Rect::from_min_size(r.min + vec2(0.0, 2.0), vec2(60.0, 32.0)), on);
    }

    fn choice(&mut self, ui: &mut Ui, name: &'static str, picked: &mut usize, labels: &[&str]) {
        let r = self.named(ui, name, self.w - 120.0);
        ui.in_rect(name, r, |ui| ui.add(Segmented::new(picked, labels).width(r.width()).scale(0.94)));
    }
}

impl LauncherApp {
    pub(super) fn appearance_page(&mut self, ctx: &mut Context, area: Rect) {
        region(ctx, "appearance-page", area, |ui| {
            ScrollArea::new().id("appearance-scroll").fade(16.0, 30.0).insets(10.0, 26.0).show(ui, |ui| {
                ui.spacing = 0.0;
                let width = ui.available_width();
                let gap = 16.0;
                let stacked = width < 940.0;
                let side = if stacked { width } else { 416.0 };
                let gallery_w = if stacked { width } else { width - side - gap };
                let cols = (gallery_w / 164.0).floor().clamp(2.0, 6.0) as usize;
                let rows = BACKGROUNDS.len().div_ceil(cols) as f32;
                let heights = [244.0, 388.0, 410.0];
                let side_h: f32 = heights.iter().sum::<f32>() + gap * 2.0;
                let thumb_w = (gallery_w - 48.0 - 12.0 * (cols as f32 - 1.0)) / cols as f32;
                let thumb_h = (thumb_w * 0.58).round();
                let gallery_h = 64.0 + rows * (thumb_h + 38.0) + 10.0;
                let base = ui.allocate(vec2(width, if stacked { gallery_h + gap + side_h } else { gallery_h.max(side_h) }));
                let gallery = Rect::from_min_size(vec2(base.max.x - gallery_w, base.min.y), vec2(gallery_w, gallery_h));
                self.background_gallery(ui, gallery, cols, vec2(thumb_w, thumb_h));

                let mut y = if stacked { gallery.max.y + gap } else { base.min.y };
                let [theme, dots, interface] = heights.map(|h| {
                    let card = Rect::from_min_size(vec2(base.min.x, y), vec2(side, h));
                    y += h + gap;
                    card
                });
                self.theme_card(ui, theme);

                let px = |v: f32| format!("{v:.0} px");
                let percent = |v: f32| format!("{:.0}%", v * 100.0);
                let look = &mut self.look;
                let mut rows = Rows::new(ui, dots, Icon::Grid, "Dots and motion");
                rows.choice(ui, "Style", &mut look.dots, &DOTS.map(|d| d.0));
                rows.slider(ui, "Dot size", &mut look.dot_size, (2.0, 8.0), 1.0, px);
                rows.slider(ui, "Brightness", &mut look.strength, (0.1, 1.0), 0.05, percent);
                rows.slider(ui, "Speed", &mut look.speed, (0.1, 3.0), 0.1, |v| format!("{v:.1}×"));
                rows.choice(ui, "Frame rate", &mut look.fps, &FPS.map(|f| f.0));
                rows.toggle(ui, "Animate the background", &mut look.animate);
                rows.toggle(ui, "Keep moving in the background", &mut look.unfocused);

                let mut rows = Rows::new(ui, interface, Icon::Window, "Interface");
                rows.choice(ui, "Surfaces", &mut look.surface, &SURFACES);
                rows.slider(ui, "Opacity", &mut look.opacity, (0.6, 1.0), 0.02, percent);
                rows.slider(ui, "Corners", &mut look.radius, (0.0, 14.0), 1.0, px);
                rows.choice(ui, "Artwork", &mut look.artwork, &ARTWORK);
                rows.toggle(ui, "Titles made of dots", &mut look.dotted_titles);
                rows.toggle(ui, "Reduce motion", &mut look.reduce_motion);
                let reset = rows.next(58.0);
                let reset = Rect::from_min_size(reset.min + vec2(0.0, 14.0), vec2(178.0, 38.0));
                if capsule_button(ui, "reset-look", reset, "Reset to defaults", Some(Icon::Trash), Tone::Danger) {
                    self.confirm_reset = true;
                }
            });
        });
    }

    fn theme_card(&mut self, ui: &mut Ui, card: Rect) {
        let mut rows = Rows::new(ui, card, Icon::Palette, "Theme");
        let grid = rows.next(112.0);
        let w = (grid.width() - 24.0) / 4.0;
        for (i, (name, colors)) in PRESETS.into_iter().enumerate() {
            let at = grid.min + vec2((i % 4) as f32 * (w + 8.0), (i / 4) as f32 * 54.0);
            let r = Rect::from_min_size(at, vec2(w, 48.0));
            let id = ui.make_id(("preset", i));
            let resp = ui.interact(id, r, Sense::Click);
            ui.ctx.focusable(id);
            ui.ctx.access_label(id, name);
            let hover = ui.ctx.animate_bool(id, resp.hovered, Tuning::SNAP);
            let picked = self.look.colors == colors;
            let swatch = Rect::from_min_size(r.min, vec2(w, 26.0));
            let [first, second, ink] = colors.map(Color::hex);
            let mut p = ui.painter();
            p.dither(swatch, inset(), first, second, vec2(1.0, 0.0), 0.0, 3.0, DotStyle::Bayer);
            if picked {
                p.stroke(swatch.expand(3.0), radius(), 2.0, Color::WHITE);
                p.icon(swatch.center(), 16.0, Icon::Check, ink);
            }
            paint_centered(ui, Rect::from_min_size(r.min + vec2(0.0, 29.0), vec2(w, 18.0)), name, 12.0, Weight::Medium,
                Color::white(if picked { 1.0 } else { 0.72 + 0.28 * hover }));
            if resp.hovered {
                ui.ctx.cursor = Cursor::Pointer;
            }
            if resp.clicked {
                self.look.colors = colors;
            }
        }
        let pickers = rows.next(56.0);
        let w = pickers.width() / 3.0;
        for (i, name) in ["Primary", "Secondary", "Ink"].into_iter().enumerate() {
            let at = pickers.min + vec2(i as f32 * w, 10.0);
            let mut color = Color::hex(self.look.colors[i]);
            let picker = ui.in_rect(name, Rect::from_min_size(at, vec2(46.0, 34.0)), |ui| ui.add(ColorPicker::new(&mut color)));
            ui.ctx.access_label(picker.id, format!("{name} color"));
            if picker.changed() {
                self.look.colors[i] = color.to_hex();
            }
            paint_text(ui, at + vec2(54.0, 7.0), name, 12.5, Weight::Medium, Color::white(0.86));
        }
    }

    /// Live thumbnails of every background in the colors and dots of the look.
    fn background_gallery(&mut self, ui: &mut Ui, card: Rect, cols: usize, size: Vec2) {
        let rows = Rows::new(ui, card, Icon::Photo, "Animated backgrounds");
        for (i, name) in BACKGROUNDS.into_iter().enumerate() {
            let at = vec2(rows.x + (i % cols) as f32 * (size.x + 12.0), rows.y + (i / cols) as f32 * (size.y + 38.0));
            let r = Rect::from_min_size(at, size + vec2(0.0, 26.0));
            let id = ui.make_id(("background", i));
            let resp = ui.interact(id, r, Sense::Click);
            ui.ctx.focusable(id);
            ui.ctx.access_label(id, format!("{name} background"));
            let hover = ui.ctx.animate_bool(id, resp.hovered, Tuning::SNAP);
            let picked = self.look.background == i;
            let thumb = Rect::from_min_size(at, size);
            let mut p = ui.painter();
            p.fill(thumb, inset(), ink());
            p.pattern(thumb, inset(), i as u32, 2.0, DOTS[self.look.dots].1, 0.70 + 0.30 * hover.max(picked as u32 as f32));
            p.stroke(thumb, inset(), if picked { 2.0 } else { 1.0 },
                if picked { primary() } else { Color::white(0.16 + 0.40 * hover) });
            if picked {
                let mark = Rect::from_min_size(vec2(thumb.max.x - 30.0, thumb.min.y + 8.0), vec2(22.0, 22.0));
                p.fill(mark, inset(), primary());
                p.icon(mark.center(), 14.0, Icon::Check, ink());
            }
            paint_text(ui, vec2(at.x + 1.0, thumb.max.y + 6.0), name, 12.5,
                if picked { Weight::Semibold } else { Weight::Medium },
                Color::white(if picked { 1.0 } else { 0.72 + 0.28 * hover }));
            if resp.hovered {
                ui.ctx.cursor = Cursor::Pointer;
            }
            if resp.clicked {
                self.look.background = i;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_glass::{headless::Headless, input::Event};

    #[test]
    #[ignore = "needs a GPU"]
    fn every_background_is_its_own_and_moves_without_the_app() {
        let mut host = Headless::new(1080, 700, 1.0).unwrap();
        let mut app = LauncherApp::new(true);
        app.capturing = true;
        app.setup(&mut host.ctx);
        for _ in 0..3 {
            host.settle(&mut app, 1.0);
            std::thread::sleep(Duration::from_millis(100));
        }
        let mut seen: Vec<Vec<u8>> = Vec::new();
        for (i, name) in BACKGROUNDS.into_iter().enumerate() {
            app.look.background = i;
            host.settle(&mut app, 0.5);
            let first = host.pixels();
            assert!(!seen.contains(&first), "{name} looks like another background");
            for _ in 0..15 {
                host.tick(1.0 / 30.0);
            }
            let moved = host.pixels();
            assert_ne!(first, moved, "{name} does not move");
            // The app draws the same picture as the tick did.
            host.set_full_redraw(true);
            host.step(&mut app, 0.0, &[]);
            host.set_full_redraw(false);
            assert!(host.pixels() == moved, "{name} differs between a tick and a frame");
            seen.push(first);
        }
        // A thumbnail picks its background, and the change is kept.
        (app.page, app.settings_tab) = (6, 1);
        host.settle(&mut app, 0.5);
        host.step(&mut app, 0.016, &[Event::PointerMoved(vec2(475.0, 260.0)), Event::PointerDown]);
        host.step(&mut app, 0.016, &[Event::PointerUp]);
        host.settle(&mut app, 0.5);
        assert_eq!(app.look.background, 1);
        assert!(app.look_chosen && app.kept_look == app.look);
        app.look.animate = false;
        host.settle(&mut app, 0.5);
        let still = host.pixels();
        host.tick(1.0);
        assert!(host.pixels() == still, "a held background moved");
    }
}
