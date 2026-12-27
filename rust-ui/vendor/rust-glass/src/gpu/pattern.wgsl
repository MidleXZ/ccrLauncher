// Animated backgrounds. Each is evaluated once per dither cell into a small
// texture, never once per pixel, by a pipeline that holds only that pattern: x is the brightness of the cell, y its place
// between the two theme colors. shape.wgsl turns the cells into dots.

struct Pattern {
    rect: vec4f,    // place in the atlas: x, y, width, height, in cells
    atlas: vec2f,
    id: u32,
    time: f32,
};

/// The one pattern of this pipeline. Built together they take seconds.
override PATTERN: u32 = 0u;

@group(0) @binding(0) var<storage, read> patterns: array<Pattern>;

struct VOut {
    @builtin(position) pos: vec4f,
    @location(0) cell: vec2f,
    @location(1) @interpolate(flat) i: u32,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
    let s = patterns[ii];
    let c = vec2f(f32(vi & 1u), f32((vi >> 1u) & 1u));
    let q = (s.rect.xy + c * s.rect.zw) / s.atlas * 2.0 - 1.0;
    var o: VOut;
    o.pos = vec4f(q.x, -q.y, 0.0, 1.0);
    o.cell = c * s.rect.zw;
    o.i = ii;
    return o;
}

const TAU: f32 = 6.2831853;

fn hash1(n: f32) -> f32 {
    var p = fract(n * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}

fn hash2(p: vec2f) -> f32 {
    var q = fract(p.xyx * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}

fn hash22(p: vec2f) -> vec2f {
    var q = fract(p.xyx * vec3f(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.xx + q.yz) * q.zy);
}

fn noise(p: vec2f) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (3.0 - 2.0 * f);
    let a = mix(hash2(i), hash2(i + vec2f(1.0, 0.0)), u.x);
    let b = mix(hash2(i + vec2f(0.0, 1.0)), hash2(i + vec2f(1.0, 1.0)), u.x);
    return mix(a, b, u.y);
}

fn rot(a: f32) -> mat2x2f {
    let c = cos(a);
    let s = sin(a);
    return mat2x2f(c, s, -s, c);
}

fn fbm(p: vec2f) -> f32 {
    var q = p;
    var v = 0.0;
    var a = 0.5;
    for (var i = 0; i < 4; i++) {
        v += a * noise(q);
        q = rot(0.6) * q * 2.03 + 11.7;
        a *= 0.5;
    }
    return v / 0.9375;
}

// Sparse twinkling points, for skies.
fn stars(p: vec2f, t: f32) -> f32 {
    let q = p * 14.0;
    let h = hash22(floor(q));
    let d = length(fract(q) - 0.5 - (h - 0.5) * 0.7);
    let on = step(0.80, hash2(floor(q) + 7.7));
    return on * smoothstep(0.10, 0.03, d) * (0.45 + 0.45 * sin(t * (0.6 + h.x * 2.0) + h.y * TAU));
}

fn aurora(p: vec2f, t: f32) -> vec2f {
    var v = 0.0;
    var m = 0.0;
    for (var i = 0; i < 3; i++) {
        let f = f32(i);
        let x = p.x * (0.7 + 0.25 * f) + f * 3.1;
        let base = 0.05 + 0.34 * f + 0.26 * sin(x * 1.3 + t * 0.25 + f * 2.0)
            + 0.30 * (noise(vec2f(x * 1.6 - t * 0.12, t * 0.10 + f * 9.0)) - 0.5);
        let d = base - p.y;
        let ray = 0.45 + 0.55 * noise(vec2f(x * 9.0 + t * 0.4, f * 7.0 + t * 0.15));
        let c = smoothstep(-0.05, 0.04, d) * exp(-max(d, 0.0) * 2.1) * ray;
        v += c * 0.8;
        m += c * 0.8 * (1.0 - 0.45 * f);
    }
    return vec2f(v + stars(p, t) * 0.7, m / max(v, 0.01));
}

fn silk(p: vec2f, t: f32) -> vec2f {
    var out = vec2f(0.0);
    for (var i = 0; i < 7; i++) {
        let f = f32(i);
        let w = sin(p.x * (1.1 + f * 0.13) + t * (0.35 + 0.05 * f) + f * 1.3) * 0.20
            + sin(p.x * 2.3 - t * 0.28 + f) * 0.07;
        let d = p.y + 0.85 - f * 0.27 - w;
        let band = smoothstep(0.0, 0.015, d) * exp(-d * 5.5) * (0.62 + 0.38 * sin(p.x * 1.7 + f + t * 0.3));
        if (band > out.x) {
            out = vec2f(band, f / 6.0);
        }
    }
    return out;
}

fn plasma(p: vec2f, t: f32) -> vec2f {
    let c = vec2f(sin(t * 0.30), cos(t * 0.23));
    let a = sin(p.x * 2.1 + t * 0.7) + sin(p.y * 2.7 - t * 0.5) + sin((p.x + p.y) * 1.9 + t * 0.4)
        + sin(length(p + c) * 4.0 - t);
    let v = 0.5 + 0.5 * sin(a * 1.6);
    return vec2f(v * v * 0.9, 0.5 + 0.5 * cos(a * 0.9 + t * 0.2));
}

fn ripples(p: vec2f, t: f32) -> vec2f {
    var w = 0.0;
    for (var i = 0; i < 4; i++) {
        let f = f32(i);
        let c = vec2f(cos(t * 0.11 + f * 1.9) * 1.2, sin(t * 0.13 + f * 2.7) * 0.7);
        let d = length(p - c);
        w += sin(d * 17.0 - t * 2.2) * exp(-d * 1.1);
    }
    return vec2f(w * 0.65 + 0.12, 0.5 + 0.6 * w);
}

fn warp_stars(p: vec2f, t: f32) -> vec2f {
    let dir = p / max(length(p), 0.001);
    var v = 0.0;
    var m = 0.0;
    for (var i = 0; i < 6; i++) {
        let f = f32(i);
        let z = fract(f / 6.0 + t * 0.085);
        let fade = smoothstep(0.0, 0.3, z) * smoothstep(1.0, 0.85, z);
        let q = p * mix(9.0, 0.5, z) + f * 17.3;
        let h = hash22(floor(q));
        let g = fract(q) - 0.5 - (h - 0.5) * 0.6;
        let along = dot(g, dir);
        let d = length(vec2f(along * 0.22, length(g - dir * along)));
        let c = smoothstep(0.012 + 0.055 * h.x, 0.0, d) * fade;
        v += c * 1.4;
        m += c * h.y;
    }
    return vec2f(v + exp(-length(p) * 5.0) * 0.35, m * 1.2);
}

fn tunnel(p: vec2f, t: f32) -> vec2f {
    let q = p - 0.25 * vec2f(sin(t * 0.30), cos(t * 0.37));
    let r = max(length(q), 0.02);
    let a = atan2(q.y, q.x);
    let z = 0.45 / r + t * 0.45;
    let w = sin(z * TAU) * sin(a * 6.0 + t * 0.3 + z * 0.6);
    return vec2f(smoothstep(-0.1, 0.7, w) * smoothstep(0.03, 0.75, r) * 0.9, 0.5 + 0.5 * sin(z * 2.0));
}

fn galaxy(p: vec2f, t: f32) -> vec2f {
    var q = rot(0.35) * p;
    q.y *= 1.75;
    let r = length(q);
    let a = atan2(q.y, q.x);
    let arm = 0.5 + 0.5 * cos(2.0 * a + 5.0 * log(r + 0.06) - t * 0.35);
    let n = fbm(rot(t * 0.05) * q * 3.2);
    let v = exp(-r * 1.25) * (0.22 + 1.25 * arm * arm * (0.35 + n)) + exp(-r * r * 26.0) * 0.8;
    return vec2f(v + stars(p, t), smoothstep(0.1, 1.1, r + n * 0.3));
}

fn lava(p: vec2f, t: f32) -> vec2f {
    var s = 0.0;
    for (var i = 0; i < 9; i++) {
        let f = f32(i);
        let c = vec2f(sin(t * (0.13 + 0.02 * f) + f * 2.4) * 1.5, sin(t * (0.19 + 0.02 * f) + f * 4.1) * 0.95);
        let r = 0.15 + 0.13 * hash1(f + 3.0);
        s += r * r / max(dot(p - c, p - c), 0.0005);
    }
    let body = smoothstep(0.85, 1.05, s);
    let glow = smoothstep(0.25, 0.9, s) * 0.22;
    return vec2f(glow + body * (0.22 + 0.7 * exp(-(s - 1.0) * 0.55)), clamp((s - 0.9) * 0.35, 0.0, 1.0));
}

fn cells(p: vec2f, t: f32) -> vec2f {
    let q = p * 2.6;
    let ip = floor(q);
    let fp = fract(q);
    var d1 = 8.0;
    var d2 = 8.0;
    var id = vec2f(0.0);
    for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
            let g = vec2f(f32(x), f32(y));
            let o = 0.5 + 0.42 * sin(t * 0.55 + TAU * hash22(ip + g));
            let d = length(g + o - fp);
            if (d < d1) {
                d2 = d1;
                d1 = d;
                id = ip + g;
            } else if (d < d2) {
                d2 = d;
            }
        }
    }
    let edge = 1.0 - smoothstep(0.0, 0.16, d2 - d1);
    return vec2f(edge * 0.85 + 0.35 * max(0.55 - d1, 0.0), hash2(id));
}

fn contours(p: vec2f, t: f32) -> vec2f {
    let h = fbm(p * 1.15 + vec2f(t * 0.045, -t * 0.03)) + 0.35 * noise(p * 0.7 - t * 0.05);
    let l = abs(fract(h * 9.0 - t * 0.06) - 0.5);
    let major = abs(fract(h * 1.8 - t * 0.012) - 0.5);
    let v = (1.0 - smoothstep(0.05, 0.13, l)) * 0.7 + (1.0 - smoothstep(0.0, 0.05, major)) * 0.3;
    return vec2f(v + h * 0.10, smoothstep(0.35, 0.95, h));
}

fn dunes(p: vec2f, t: f32) -> vec2f {
    let y = p.y * 0.5 + 0.5;
    var out = vec2f(smoothstep(0.30, 0.285, length(p - vec2f(0.75, -0.42))) * 0.85 + stars(p, t) * 0.8, 0.95);
    for (var i = 0; i < 6; i++) {
        let f = f32(i);
        let x = p.x + t * (0.02 + 0.025 * f);
        let w = 0.40 + f * 0.105 + 0.065 * sin(x * (1.2 + 0.25 * f) + f * 2.0)
            + 0.06 * (noise(vec2f(x * 1.7 + f * 5.0, f)) - 0.5);
        if (y > w) {
            let d = y - w;
            let sand = 0.5 + 0.5 * sin(d * 150.0 / (1.0 + f * 0.6) + sin(x * 7.0) * 1.4);
            out = vec2f(0.08 + 0.62 * exp(-d * 13.0) + 0.14 * sand, f / 6.0);
        }
    }
    return out;
}

fn digital_rain(p: vec2f, t: f32) -> vec2f {
    let g = vec2f(0.052, 0.072);
    let c = floor(p / g);
    let seed = hash1(c.x + 71.0);
    let head = fract(t * (0.10 + 0.16 * hash1(c.x + 9.0)) + seed) * 3.6 - 1.2;
    let d = head - c.y * g.y;
    if (d < 0.0) {
        return vec2f(0.0);
    }
    let f = fract(p / g);
    let sub = floor(f * vec2f(4.0, 5.0));
    let ink = step(0.42, hash2(c * vec2f(3.1, 7.3) + sub + floor(t * 2.0 + seed * 9.0)));
    let gap = step(sub.x, 2.5) * step(sub.y, 3.5);
    let trail = exp(-d * 1.8);
    return vec2f(ink * gap * max(trail, step(d, g.y)), 0.15 + trail * 0.85);
}

fn fireflies(p: vec2f, t: f32) -> vec2f {
    var v = smoothstep(0.1, 1.5, p.y + 0.18 * sin(p.x * 1.6 + t * 0.2)) * 0.30;
    var m = 0.0;
    for (var i = 0; i < 3; i++) {
        let f = f32(i);
        let q = p * (2.2 + 1.5 * f) + vec2f(sin(t * 0.2 + f) + f * 9.0, t * (0.16 + 0.08 * f));
        let h = hash22(floor(q));
        let o = 0.5 + 0.32 * sin(t * (0.5 + h) + TAU * h.yx);
        let d = length(fract(q) - o);
        let blink = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * (0.8 + h.x) + h.y * 30.0), 2.0);
        let c = (exp(-d * d * 240.0) + 0.24 * exp(-d * d * 22.0)) * blink;
        v += c;
        m += c * (0.4 + 0.8 * h.x);
    }
    return vec2f(v, m * 1.5);
}

fn snowfall(p: vec2f, t: f32) -> vec2f {
    var v = 0.0;
    for (var i = 0; i < 6; i++) {
        let f = f32(i);
        let sc = 2.4 + f * 1.7;
        var q = p * sc;
        q.y -= t * (0.75 + 0.10 * f);
        q.x += sin(t * 0.3 + f * 2.0 + p.y * 1.5) * 0.5 + f * 13.0;
        let h = hash22(floor(q));
        let d = length(fract(q) - 0.5 - (h - 0.5) * 0.65);
        v += step(0.35, hash2(floor(q) + 3.3)) * smoothstep(0.11, 0.04, d) * (1.0 - f * 0.11);
    }
    let drift = 0.72 + 0.09 * sin(p.x * 1.4 + 0.6) + 0.05 * sin(p.x * 3.7);
    if (p.y > drift) {
        return vec2f(0.75 - (p.y - drift) * 1.5, 0.25);
    }
    return vec2f(v, 0.55 + 0.4 * p.y);
}

fn moonlit_sea(p: vec2f, t: f32) -> vec2f {
    let y0 = 0.02;
    if (p.y < y0) {
        let q = p - vec2f(0.0, -0.48);
        let d = length(q);
        let moon = smoothstep(0.31, 0.29, d) * (0.95 - 0.55 * smoothstep(0.45, 0.75, fbm(q * 5.0 + 3.0)));
        return vec2f(max(moon, exp(-d * 2.6) * 0.38) + stars(p, t) * step(0.33, d), 0.08);
    }
    let z = 1.0 / (p.y - y0 + 0.07);
    let w = sin(z * 2.4 + t * 1.3 + noise(vec2f(p.x * z * 1.1, z + t * 0.4)) * 6.0);
    let path = exp(-p.x * p.x * (5.5 - 3.5 * p.y));
    return vec2f(smoothstep(0.0, 0.9, w) * (0.14 + 0.80 * path), 0.35 + 0.65 * smoothstep(0.0, 0.8, p.y));
}

fn neon_grid(p: vec2f, t: f32) -> vec2f {
    let y0 = 0.05;
    let d = p.y - y0;
    if (d > 0.0) {
        let z = 0.42 / (d + 0.015);
        let w = 0.035 + 0.012 * z;
        let lx = 1.0 - smoothstep(w * 0.6, w, abs(fract(p.x * z * 0.9) - 0.5));
        let lz = 1.0 - smoothstep(w * 0.8, w * 1.4, abs(fract(z * 1.3 + t * 0.5) - 0.5));
        return vec2f(max(lx, lz) * smoothstep(0.0, 0.35, d) * 0.9 + exp(-d * 14.0) * 0.6, 0.2 + d * 0.7);
    }
    let q = p - vec2f(0.0, -0.30);
    let r = length(q);
    let slit = step(0.30 * smoothstep(-0.5, 0.35, q.y + 0.1), fract(q.y * 11.0 - t * 0.25));
    let sun = step(r, 0.52) * slit * (0.95 - 0.35 * (q.y + 0.5));
    return vec2f(max(sun, exp(-r * 2.6) * 0.30) + stars(p, t) * step(0.6, r), smoothstep(-0.5, 0.3, q.y));
}

fn nebula(p: vec2f, t: f32) -> vec2f {
    let q = vec2f(fbm(p * 1.1 + t * 0.05), fbm(p * 1.1 + vec2f(5.2, 1.3) - t * 0.04));
    let r = fbm(p * 1.3 + q * 2.6 + t * 0.03);
    return vec2f(pow(r, 2.4) * 2.3 + stars(p, t) * 0.8, smoothstep(0.3, 0.7, q.x));
}

fn pulse(p: vec2f, t: f32) -> vec2f {
    let d = length(p);
    let a = atan2(p.y, p.x) / TAU + 0.5;
    var v = exp(-d * 7.0) * (0.75 + 0.25 * sin(t * 2.0));
    for (var i = 0; i < 4; i++) {
        let f = f32(i);
        let r = fract(t * 0.10 + f * 0.25) * 2.2;
        let k = (d - r) * 9.0;
        let gap = 0.35 + 0.65 * step(0.22, fract(a * (6.0 + f * 3.0) + t * 0.05 * (f - 1.5)));
        v += exp(-k * k) * (1.0 - r / 2.2) * gap;
    }
    return vec2f(v, d * 0.7);
}

fn moire(p: vec2f, t: f32) -> vec2f {
    let c = vec2f(sin(t * 0.21) * 0.55, cos(t * 0.17) * 0.35);
    let a = sin(length(p - c) * 34.0);
    let b = sin(length(p + c) * 34.0);
    return vec2f(smoothstep(-0.2, 1.0, a * b) * 0.85, 0.5 + 0.5 * sin(length(p) * 3.0 - t * 0.4));
}

fn kaleidoscope(p: vec2f, t: f32) -> vec2f {
    let r = length(p);
    let a = abs(fract(atan2(p.y, p.x) / TAU * 8.0 + 0.5) - 0.5) * TAU / 8.0;
    var q = vec2f(cos(a), sin(a)) * r * 1.2 + vec2f(sin(t * 0.13), cos(t * 0.11)) * 0.5;
    for (var i = 0; i < 3; i++) {
        q = abs(rot(0.5 + t * 0.02) * q) * 1.45 - 0.55;
    }
    let w = sin(q.x * 4.0 + t * 0.5) * cos(q.y * 4.0 - t * 0.35);
    return vec2f(smoothstep(-0.2, 1.0, w) * smoothstep(2.3, 0.2, r), 0.5 + 0.5 * sin(q.x + q.y + r * 2.0));
}

fn voxel_hills(p: vec2f, t: f32) -> vec2f {
    let m = abs(p - vec2f(0.85, -0.55));
    let cloud = floor((p + vec2f(t * 0.03, 0.0)) / vec2f(0.12, 0.08));
    let sky = step(0.60, noise(cloud * vec2f(0.23, 0.55))) * step(p.y, -0.35) * step(-0.85, p.y) * 0.16;
    var out = vec2f(max(select(sky, 0.9, max(m.x, m.y) < 0.15), stars(p, t) * 0.8), 0.9);
    for (var i = 0; i < 4; i++) {
        let f = f32(i);
        let s = 0.040 + 0.022 * f;
        let q = p + vec2f(t * (0.015 + 0.022 * f), 0.0);
        let x = floor(q.x / s);
        let h = noise(vec2f(x * s * 1.7 + f * 13.0, f)) + 0.35 * noise(vec2f(x * s * 5.0, f + 4.0));
        let top = floor((0.30 + 0.26 * f - h * 0.52) / s) * s;
        if (p.y >= top) {
            let row = floor((p.y - top) / s);
            let shade = 0.08 + 0.07 * f + 0.12 * hash2(vec2f(x, row + f * 31.0));
            out = vec2f(shade + select(0.0, 0.50, row < 1.0), select(0.10, 0.95, row < 1.0));
        }
    }
    return out;
}

fn portal(p: vec2f, t: f32) -> vec2f {
    let q = floor(p * 16.0) / 16.0;
    let r = length(q);
    let s = rot(r * 2.4 - t * 0.35) * q;
    let n = fbm(s * 2.2 + vec2f(0.0, t * 0.18)) * 0.85 + noise(s * 5.0 - t * 0.4) * 0.35;
    return vec2f(smoothstep(0.42, 0.98, n) * (0.35 + 0.75 * exp(-r * 0.5)), smoothstep(0.35, 0.8, n));
}

fn truchet(p: vec2f, t: f32) -> vec2f {
    let q = p * 3.0 + vec2f(t * 0.10, t * 0.04);
    let c = floor(q);
    var f = fract(q);
    let h = hash2(c);
    if (h > 0.5) {
        f.x = 1.0 - f.x;
    }
    let a = abs(length(f) - 0.5);
    let b = abs(length(f - 1.0) - 0.5);
    let line = 1.0 - smoothstep(0.07, 0.13, min(a, b));
    let flow = 0.5 + 0.5 * sin((q.x - q.y) * 2.2 - t * 1.4);
    return vec2f(line * (0.28 + 0.72 * flow), 0.5 + 0.5 * sin(q.x * 0.9 + q.y * 0.6));
}

fn planet(p: vec2f, t: f32) -> vec2f {
    let q = (p - vec2f(0.55, 0.05)) / 0.62;
    let d = dot(q, q);
    var out = vec2f(stars(p, t) + exp(-max(sqrt(d) - 1.0, 0.0) * 5.0) * 0.20, 0.1);
    if (d < 1.0) {
        let n = vec3f(q, sqrt(1.0 - d));
        let land = fbm(vec2f((atan2(n.x, n.z) + t * 0.12) * 1.5, asin(n.y) * 2.4));
        let light = max(dot(n, normalize(vec3f(-0.65, -0.45, 0.55))), 0.0);
        out = vec2f(light * (0.42 + 0.75 * smoothstep(0.45, 0.6, land)) + 0.04, smoothstep(0.42, 0.62, land));
    }
    let e = rot(0.38) * q;
    let r = length(vec2f(e.x, e.y * 4.4));
    let ring = smoothstep(1.30, 1.36, r) * smoothstep(2.05, 1.95, r) * (0.30 + 0.60 * noise(vec2f(r * 16.0, 1.0)));
    if (ring > 0.02 && (e.y > 0.0 || d > 1.0)) {
        out = vec2f(ring, 0.95);
    }
    return out;
}

fn torus_at(p: vec3f, t: f32) -> f32 {
    var q = p;
    let a = rot(t * 0.35) * q.xz;
    q = vec3f(a.x, q.y, a.y);
    let b = rot(t * 0.27 + 0.9) * q.yz;
    q = vec3f(q.x, b.x, b.y);
    return length(vec2f(length(q.xz) - 1.0, q.y)) - 0.42;
}

fn torus(p: vec2f, t: f32) -> vec2f {
    let o = vec3f(0.0, 0.0, -3.3);
    let dir = normalize(vec3f(p, 1.9));
    var s = 1.2;
    for (var i = 0; i < 36; i++) {
        let d = torus_at(o + dir * s, t);
        if (d < 0.004 || s > 6.0) {
            break;
        }
        s += d;
    }
    if (s > 6.0) {
        return vec2f(0.16 * smoothstep(0.4, 1.9, length(p)), 0.0);
    }
    let h = o + dir * s;
    let e = vec2f(0.004, -0.004);
    let n = normalize(e.xyy * torus_at(h + e.xyy, t) + e.yyx * torus_at(h + e.yyx, t)
        + e.yxy * torus_at(h + e.yxy, t) + e.xxx * torus_at(h + e.xxx, t));
    let light = max(dot(n, normalize(vec3f(-0.5, -0.7, -0.6))), 0.0);
    return vec2f(0.05 + light * 0.75 + pow(light, 14.0) * 0.35, 0.5 - 0.5 * n.x);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
    let s = patterns[in.i];
    // y runs from -1 at the top to 1 at the bottom, x keeps the proportions.
    let p = (in.cell * 2.0 - s.rect.zw) / s.rect.w;
    let t = s.time;
    var c = vec2f(0.0);
    switch PATTERN {
        case 0u: { c = aurora(p, t); }
        case 1u: { c = silk(p, t); }
        case 2u: { c = plasma(p, t); }
        case 3u: { c = ripples(p, t); }
        case 4u: { c = warp_stars(p, t); }
        case 5u: { c = tunnel(p, t); }
        case 6u: { c = galaxy(p, t); }
        case 7u: { c = lava(p, t); }
        case 8u: { c = cells(p, t); }
        case 9u: { c = contours(p, t); }
        case 10u: { c = dunes(p, t); }
        case 11u: { c = digital_rain(p, t); }
        case 12u: { c = fireflies(p, t); }
        case 13u: { c = snowfall(p, t); }
        case 14u: { c = moonlit_sea(p, t); }
        case 15u: { c = neon_grid(p, t); }
        case 16u: { c = nebula(p, t); }
        case 17u: { c = pulse(p, t); }
        case 18u: { c = moire(p, t); }
        case 19u: { c = kaleidoscope(p, t); }
        case 20u: { c = voxel_hills(p, t); }
        case 21u: { c = portal(p, t); }
        case 22u: { c = truchet(p, t); }
        case 23u: { c = planet(p, t); }
        default: { c = torus(p, t); }
    }
    return vec4f(clamp(c, vec2f(0.0), vec2f(1.0)), 0.0, 1.0);
}
