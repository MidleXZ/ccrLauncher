use super::*;

#[cfg(windows)]
unsafe extern "C" {
    fn ccr_frame_state(draggable: i32) -> i32;
    fn ccr_window_action(index: i32);
}

/// Returns the horizontal space occupied by in-client window buttons.
/// Other platforms retain their system controls.
pub fn show(ctx: &mut Context, draggable: bool, capture: bool) -> f32 {
    #[cfg(windows)]
    let state = if capture {
        0
    } else {
        // SAFETY: this is the winit event thread. No pointers cross this boundary.
        unsafe { ccr_frame_state(i32::from(draggable)) }
    };
    #[cfg(not(windows))]
    let state = {
        let _ = (draggable, capture);
        -1
    };
    if state < 0 {
        return 0.0;
    }
    let maximized = state == 1;
    let origin = vec2(ctx.screen.max.x - 146.0, MARGIN + TOPBAR_H * 0.5 - 18.0);
    let bar = Rect::from_min_size(origin, vec2(126.0, 36.0));
    region(ctx, "window-controls", bar, |ui| {
        let titles = [
            "Minimize",
            if maximized { "Restore" } else { "Maximize" },
            "Close",
        ];
        for (i, label) in titles.into_iter().enumerate() {
            let r = Rect::from_min_size(origin + vec2(42.0 * i as f32, 0.0), vec2(40.0, 36.0));
            let id = ui.make_id(("window-action", i));
            let response = ui.interact(id, r, Sense::Click);
            ui.ctx.focusable(id);
            ui.ctx.access_label(id, label);
            let hover = ui.ctx.animate_bool(id, response.hovered, Tuning::SNAP);
            if response.hovered {
                ui.ctx.cursor = Cursor::Pointer;
                tooltip(ui.ctx, id, r, label);
            }
            let color = Color::white(0.80 + 0.20 * hover);
            let mut p = ui.painter();
            p.fill(
                r,
                radius(),
                if i == 2 {
                    Color::hex(0xD23C4B).alpha(hover)
                } else {
                    Color::white(hover * 0.12)
                },
            );
            match i {
                0 => p.icon(r.center(), 19.0, Icon::Minus, color),
                1 => {
                    let size = Vec2::splat(if maximized { 10.0 } else { 12.0 });
                    let shift = if maximized {
                        vec2(1.5, -1.5)
                    } else {
                        Vec2::ZERO
                    };
                    if maximized {
                        p.stroke(
                            Rect::from_center_size(r.center() + shift, size),
                            2.0,
                            1.4,
                            color,
                        );
                    }
                    let front = Rect::from_center_size(r.center() - shift, size);
                    if maximized {
                        p.fill(front, 2.0, ink());
                    }
                    p.stroke(front, 2.0, 1.4, color);
                }
                _ => p.icon(r.center(), 20.0, Icon::Close, color),
            }
            #[cfg(windows)]
            if response.clicked && !capture {
                // SAFETY: i is one of the three indices accepted by frame.cpp.
                unsafe { ccr_window_action(i as i32) };
            }
        }
    });
    140.0
}
