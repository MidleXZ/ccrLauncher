use super::*;
use rust_glass::Glass;

const PITCH: f32 = 48.0;
const ROW: f32 = 42.0;

/// The tab bar's press, follow and release springs, applied on the vertical axis.
pub fn navigation(ui: &mut Ui, rect: Rect, selected: usize, labels: f32) -> Option<usize> {
    let x = rect.min.x + 12.0;
    let w = rect.width() - 24.0;
    let start = rect.min.y + 96.0;
    let centers = std::array::from_fn::<_, 7, _>(|i| {
        start + PITCH * i as f32 + if i >= 2 { 16.0 } else { 0.0 } + if i == 6 { 16.0 } else { 0.0 }
    });
    let nearest = |y: f32| {
        (0..NAV.len())
            .min_by(|&a, &b| (centers[a] - y).abs().total_cmp(&(centers[b] - y).abs()))
            .unwrap_or(selected)
    };
    let mut target = centers[selected];
    let mut held = false;
    let mut pick = None;
    let mut hover = [0.0; 7];
    for (i, &(_, label)) in NAV.iter().enumerate() {
        let item = Rect::from_center_size(vec2(rect.center().x, centers[i]), vec2(w, PITCH));
        let id = ui.make_id(("rail-nav", i));
        let resp = ui.interact(id, item, Sense::Drag);
        ui.ctx.focusable(id);
        ui.ctx.access_label(id, label);
        hover[i] = ui
            .ctx
            .animate_bool(id.with("hover"), resp.hovered, Tuning::SNAP);
        if resp.hovered || resp.held {
            ui.ctx.cursor = Cursor::Pointer;
        }
        if resp.hovered && labels == 0.0 && !resp.held {
            tooltip(ui.ctx, id, item, label);
        }
        if resp.held {
            held = true;
            let y = resp.pointer.unwrap_or(item.center()).y;
            target = y.clamp(centers[0], centers[6]);
        }
        if resp.released {
            if let Some(p) = resp.pointer.filter(|p| rect.contains(*p)) {
                pick = Some(nearest(p.y));
            }
        } else if resp.clicked {
            pick = Some(i);
        }
        if resp.focused {
            use rust_glass::input::Key;
            if ui.ctx.input.take_key(Key::Enter) || ui.ctx.input.take_key(Key::Space) {
                pick = Some(i);
            }
        }
    }
    if let Some(i) = pick {
        target = centers[i];
    }
    let id = ui.make_id("vertical-lens");
    let follow = if held {
        Tuning::new(0.12, 0.94)
    } else {
        Tuning::new(0.30, 0.90)
    };
    let y = ui.ctx.animate(id, target, follow);
    let lift = ui
        .ctx
        .animate_bool(id.with("press"), held, Tuning::new(0.30, 0.74))
        .clamp(0.0, 1.0);
    let stretch = if ui.ctx.theme.reduce_motion {
        0.0
    } else {
        ((target - y).abs() / 70.0).min(1.0)
    };
    let center = vec2(rect.center().x, y);
    let size = vec2(
        w + 12.0 * lift - 5.0 * stretch,
        ROW + 12.0 * lift + 14.0 * stretch,
    );
    let lens = Rect::from_center_size(center, size);
    let corner = radius() + 10.0 * lift;
    let glass = Glass::new(lens, corner, ui.ctx.theme.blob)
        .presence(lift)
        .glow(center, 0.24 * lift);
    {
        let mut p = ui.painter();
        // Solid on the left, dots on the right.
        p.dither(lens, corner, primary().alpha(0.42), primary().alpha(0.10), vec2(1.0, 0.0), 0.05, 2.0, DotStyle::Bayer);
        p.fill(Rect::from_min_size(lens.min, vec2(3.0, lens.height())), 0.0, primary());
        if lift > 0.005 {
            p.glass(&glass);
        }
    }
    for (i, &(icon, label)) in NAV.iter().enumerate() {
        let cy = centers[i];
        let proximity = (1.0 - (cy - y).abs() / PITCH).clamp(0.0, 1.0);
        let amount = proximity * lift;
        let color = Color::white(0.74 + 0.26 * hover[i].max(proximity));
        let item = Rect::from_center_size(vec2(center.x, cy), vec2(w, ROW));
        {
            let mut p = ui.painter();
            if hover[i] > 0.0 && proximity < 1.0 {
                let over = primary().alpha(0.22 * (1.0 - proximity));
                p.dither(item, radius(), over.alpha(0.0), over, vec2(-1.0, 0.0), -hover[i], 2.0, DotStyle::Bayer);
            }
            p.icon(vec2(x + 23.0, cy), 19.0 + 3.5 * amount, icon, color.lerp(primary(), 0.6 * proximity));
        }
        if labels > 0.0 {
            paint_text(
                ui,
                vec2(x + 43.0, cy - 9.5 - amount),
                label,
                14.0 + amount,
                Weight::Semibold,
                color.fade(labels),
            );
        }
    }
    pick
}

pub fn toggle(
    ui: &mut Ui,
    rect: Rect,
    labels: f32,
    collapsed: bool,
    logo: Option<ImageId>,
) -> bool {
    let hit = Rect::from_min_size(rect.min + vec2(8.0, 8.0), vec2(rect.width() - 16.0, 52.0));
    let id = ui.make_id("toggle-sidebar");
    let resp = ui.interact(id, hit, Sense::Click);
    let title = if collapsed {
        "Expand sidebar"
    } else {
        "Collapse sidebar"
    };
    ui.ctx.focusable(id);
    ui.ctx.access_label(id, title);
    if resp.hovered {
        ui.ctx.cursor = Cursor::Pointer;
        tooltip(ui.ctx, id, hit, &format!("{title} (Ctrl/Cmd+B)"));
    }
    if labels > 0.0 {
        if let Some(image) = logo {
            let mark = Rect::from_min_size(rect.min + vec2(14.0, 17.0), vec2(34.0, 34.0));
            ui.painter().image(
                mark,
                0.0,
                image,
                Rect::from_min_size(Vec2::ZERO, Vec2::splat(1.0)),
                primary().fade(labels),
            );
        }
        paint_text(
            ui,
            rect.min + vec2(50.0, 24.0),
            "ccrLauncher",
            14.0,
            Weight::Bold,
            Color::white(labels),
        );
    }
    let c = vec2(rect.max.x - 35.0, hit.center().y);
    let mut p = ui.painter();
    p.fill(
        Rect::from_center_size(c, Vec2::splat(34.0)),
        inset(),
        Color::white(if resp.hovered { 0.14 } else { 0.06 }),
    );
    p.stroke(
        Rect::from_center_size(c, vec2(19.0, 16.0)),
        3.0,
        1.5,
        Color::white(0.85),
    );
    p.line(
        c + vec2(-3.0, -7.0),
        c + vec2(-3.0, 7.0),
        1.5,
        Color::white(0.85),
    );
    p.icon(
        c + vec2(3.0, 0.0),
        12.0,
        if collapsed {
            Icon::ChevronRight
        } else {
            Icon::ChevronLeft
        },
        primary(),
    );
    resp.clicked
}
