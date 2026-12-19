'use strict';
/**
 * tp_shaders.js - Track+'s fragment shaders, GLSL ES 1.00 with cluster-render's own vertex shader
 * (v_uv: 0,0 at the layer's top-left). Node 8.
 *
 * Kept well inside what KOMBIs were seen to take (docs/RESEARCH.md): at most 2 texture reads a pixel, loops
 * only with small constant bounds, under 20 uniform vectors, a few hundred tokens each. Geometry comes from
 * tp_config.js as constants. Every shader multiplies its alpha by u_alive: its own value is 1 (the KOMBI
 * draws it even if it never plays renderer animations); linked to the watchdog value it fades the theme out
 * if the app stops re-arming it.
 *
 * Colours are straight (not premultiplied); layers blend with cluster-render's default 'alpha'.
 */
const C = require('./tp_config');
const G = require('./tp_geom');

const f = (x) => { const s = Number(x).toFixed(5); return s.indexOf('.') < 0 ? s + '.0' : s; };

const HEAD = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec2 v_uv;',
    'uniform vec4 u_rect;',
    'uniform float u_alive;',
    'uniform float u_bright;',
    '',
].join('\n');

/** The whole panel: the near-black base, a soft lift, the bottom hairline, BMW's gear window, the BC dots. */
function background() {
    return HEAD + `
uniform vec3 u_base;
uniform vec3 u_line;
uniform vec4 u_gearWin;
uniform float u_strip;
uniform vec4 u_dots;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec2 q = (p - vec2(960.0, 390.0)) / vec2(1150.0, 560.0);
    float lift = 1.0 - smoothstep(0.0, 1.0, dot(q, q));
    vec3 col = u_base + vec3(0.012, 0.012, 0.015) * lift;
    float dy = abs(p.y - ${f(C.CAR.stripY - 10.5)});
    float line = (1.0 - smoothstep(0.35, 1.1, dy)) * smoothstep(150.0, 560.0, p.x) * (1.0 - smoothstep(1360.0, 1770.0, p.x));
    col = mix(col, u_line, line * 0.5);
    if (u_dots.x > 0.5 && abs(p.y - u_dots.z) < 6.0 && p.x > 1500.0) {
        for (int i = 0; i < 6; i++) {
            float fi = float(i);
            if (fi < u_dots.x) {
                vec2 c = vec2(u_dots.w - (u_dots.x - 1.0 - fi) * 16.0, u_dots.z);
                float d = length(p - c);
                float on = abs(fi - u_dots.y) < 0.5 ? 1.0 : 0.32;
                col = mix(col, u_line * (0.55 + 0.9 * on), (1.0 - smoothstep(2.2, 3.4, d)) * on);
            }
        }
    }
    float a = 1.0;
    if (u_gearWin.z > 0.0 && p.x >= u_gearWin.x && p.x < u_gearWin.x + u_gearWin.z && p.y >= u_gearWin.y && p.y < u_gearWin.y + u_gearWin.w) a = 0.0;
    if (u_strip < 0.5 && p.y >= ${f(C.CAR.stripY)}) a = 0.0;
    gl_FragColor = vec4(col * u_bright, a * u_alive);
}
`;
}

/**
 * One RPM blade (u_side -1 left, +1 right: the point is folded onto the left blade). Segments light from the
 * lower end up; the leading segment fades in; white to the warning band, amber to the redline, red past it.
 * Past the cold-engine limit the unlit segments are hatched amber. u_sheet: the ticks and numerals.
 */
function blade() {
    const B = C.BLADE, RAD = Math.PI / 180;
    const a0 = B.a0 * RAD, a1 = B.a1 * RAD, arc = B.r * (a0 - a1);
    return HEAD + `
uniform float u_side;
uniform float u_rpm;
uniform vec4 u_zone;
uniform vec2 u_flash;
uniform vec4 u_style;
uniform vec3 u_lit;
uniform vec3 u_litLow;
uniform vec3 u_warn;
uniform vec3 u_red;
uniform vec3 u_unlit;
uniform vec3 u_unlitRed;
uniform vec3 u_label;
uniform sampler2D u_sheet;
#define ARC ${f(arc)}
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    if (u_side > 0.0) p.x = 1920.0 - p.x;
    vec2 d = vec2(${f(G.bladeCentreX)} - p.x, p.y - ${f(B.cy)});
    float rho = length(d);
    float s = (${f(a0)} - atan(d.y, d.x)) / ${f(a0 - a1)};
    float sc = clamp(s, 0.0, 1.0);
    float w = mix(${f(B.w0)}, ${f(B.w1)}, sc);
    float r = rho - ${f(B.r)};
    float sp = s * ARC;
    float body = smoothstep(-0.5, 0.5, r) * (1.0 - smoothstep(w - 0.5, w + 0.5, r))
               * smoothstep(-0.5, 0.5, sp) * (1.0 - smoothstep(ARC - 0.5, ARC + 0.5, sp));
    float n = u_zone.w;
    float k = floor(sc * n);
    float segPx = ARC / n;
    float into = (sc * n - k) * segPx;
    float gap = u_style.x > 0.5 ? smoothstep(${f(B.gap - 0.5)}, ${f(B.gap + 0.5)}, into) : 1.0;
    float mid = u_style.x > 0.5 ? (k + 0.5) / n : sc;
    float lit = u_style.x > 0.5 ? clamp((u_rpm - k / n) * n, 0.0, 1.0) : clamp((u_rpm - sc) * ARC + 0.5, 0.0, 1.0);
    vec3 hot = mid >= u_zone.y ? u_red : (mid >= u_zone.x ? u_warn : mix(u_litLow, u_lit, smoothstep(0.0, u_zone.x, mid)));
    vec3 off = mid >= u_zone.y ? u_unlitRed : u_unlit;
    if (mid > u_zone.z) {
        float hatch = step(0.5, fract((p.x + p.y) / 9.0));
        off = mix(off, u_warn * 0.30, hatch);
        hot = u_red;
    }
    float t = clamp(r / w, 0.0, 1.0);
    float bevel = mix(1.16, 0.80, t) + 0.30 * (1.0 - smoothstep(0.0, 2.2, r));
    vec3 col = mix(off * mix(1.25, 0.85, t), hot * bevel, lit);
    float tipD = (s - u_rpm) * ARC;
    col += mix(hot, vec3(1.0), 0.5) * exp(-tipD * tipD / 4.0) * step(0.003, u_rpm) * 0.9 * (0.6 + 0.4 * u_flash.y);
    float alpha = body * gap;
    // a fine machined bezel just outside the outer edge, brighter toward the top, fading at both ends
    float bz = (1.0 - smoothstep(0.35, 1.0, abs(r - w - 3.0))) * smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.96, 1.0, s));
    vec3 bezel = u_label * mix(0.35, 0.75, sc);
    col = mix(bezel, col, alpha);
    alpha = max(alpha, bz * 0.85);
    float gr = r < 0.0 ? -r : max(0.0, r - w);
    float lightAt = smoothstep(-24.0, 10.0, (u_rpm - s) * ARC) * smoothstep(-0.05, 0.04, s) * step(0.003, u_rpm);
    float glow = exp(-gr / 12.0) * lightAt * u_style.y * 0.30 * (1.0 - alpha);
    float art = texture2D(u_sheet, v_uv).r * u_style.z;
    vec3 artCol = (s >= u_zone.y - 0.002 && s <= 1.03 && rho > ${f(B.r)}) ? u_red : u_label;
    vec3 sum = col * alpha + hot * glow + artCol * art;
    float a = clamp(alpha + glow + art, 0.0, 1.0);
    gl_FragColor = vec4(sum / max(a, 0.001) * u_bright, a * u_alive);
}
`;
}

/** The gear and the speed: up to 6 glyph cells sampled from the distance-field atlas, plus the rule between. */
function centre() {
    return HEAD + `
uniform vec4 u_dst[6];
uniform vec4 u_src[6];
uniform vec3 u_gearCol;
uniform vec3 u_stageCol;
uniform vec3 u_speedCol;
uniform vec3 u_aa;
uniform vec4 u_rule;
uniform vec3 u_ruleCol;
uniform sampler2D u_atlas;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec2 uv = vec2(0.0);
    float which = -1.0;
    vec2 cellT = vec2(0.0);
    for (int i = 0; i < 6; i++) {
        vec4 d = u_dst[i];
        if (d.z > 0.0 && p.x >= d.x && p.x < d.x + d.z && p.y >= d.y && p.y < d.y + d.w) {
            cellT = (p - d.xy) / d.zw;
            uv = u_src[i].xy + cellT * u_src[i].zw;
            which = float(i);
        }
    }
    vec3 col = vec3(0.0);
    float a = 0.0;
    if (which >= 0.0) {
        float v = texture2D(u_atlas, uv).r;
        float aa = which < 1.5 ? u_aa.x : (which < 2.5 ? u_aa.y : u_aa.z);
        float cov = smoothstep(0.5 - aa, 0.5 + aa, v);
        if (which < 1.5) {
            col = u_gearCol * mix(1.0, 0.80, smoothstep(0.30, 1.0, cellT.y));
            float bloom = smoothstep(0.10, 0.5, v) * (1.0 - cov) * 0.20;
            a = cov + bloom;
        } else if (which < 2.5) {
            col = u_stageCol; a = cov;
        } else {
            col = u_speedCol * mix(1.0, 0.86, smoothstep(0.35, 1.0, cellT.y)); a = cov;
        }
    }
    float rd = abs(p.y - u_rule.x);
    float rx = abs(p.x - 960.0) / u_rule.y;
    float rule = (1.0 - smoothstep(0.3, 1.0, rd)) * (1.0 - smoothstep(0.4, 1.0, rx)) * u_rule.z;
    col = mix(u_ruleCol, col, step(0.001, a));
    a = max(a, rule);
    gl_FragColor = vec4(col * u_bright, clamp(a, 0.0, 1.0) * u_alive);
}
`;
}

/** Shift lights: slanted segments on a gentle curve, lit from the outside in; at the shift point all red. */
function shift() {
    const S = C.SHIFT, pitch = S.seg + S.segGap;
    return HEAD + `
uniform float u_lit;
uniform vec2 u_flash;
uniform float u_mono;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_red;
uniform vec3 u_unlit;
uniform vec3 u_white;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    float dx = abs(p.x - 960.0) - ${f(S.centreGap / 2)};
    float u = (dx + ${f(S.centreGap / 2)}) / ${f(S.perSide * pitch)};
    float yc = ${f(S.y)} + ${f(S.sag)} * u * u;
    float lean = ${f(S.slant)} * (yc - p.y) / ${f(S.h / 2)};
    float dl = dx + lean;
    float j = floor(dl / ${f(pitch)});
    float lx = dl - j * ${f(pitch)};
    float inside = step(0.0, dl) * step(j, ${f(S.perSide - 1)});
    float bx = smoothstep(-0.5, 0.5, lx) * (1.0 - smoothstep(${f(S.seg)} - 0.5, ${f(S.seg)} + 0.5, lx));
    float by = 1.0 - smoothstep(${f(S.h / 2)} - 0.5, ${f(S.h / 2)} + 0.5, abs(p.y - yc));
    float body = bx * by * inside;
    float i = ${f(S.perSide - 1)} - j;
    float lit = clamp(u_lit - i, 0.0, 1.0);
    float t = i / ${f(S.perSide - 1)};
    vec3 hot = u_mono > 0.5 ? u_white : (t < 0.5 ? u_c1 : (t < 0.8 ? u_c2 : u_red));
    if (u_flash.x > 0.5) { hot = u_red; lit = u_flash.y; }
    float vy = (p.y - (yc - ${f(S.h / 2)})) / ${f(S.h)};
    vec3 col = mix(u_unlit * mix(1.5, 0.8, vy), hot * mix(1.18, 0.86, vy), lit);
    float gy = max(0.0, abs(p.y - yc) - ${f(S.h / 2)});
    float gxd = lx < 0.0 ? -lx : max(0.0, lx - ${f(S.seg)});
    float near = inside * clamp(u_lit - i, 0.0, 1.0);
    if (u_flash.x > 0.5) near = inside * u_flash.y;
    float glow = exp(-(gy + gxd * 0.8) / 4.5) * near * 0.24 * (1.0 - body);
    float a = clamp(body + glow, 0.0, 1.0);
    vec3 sum = col * body + hot * glow;
    gl_FragColor = vec4(sum / max(a, 0.001) * u_bright, a * u_alive);
}
`;
}

/** Fuel (u_side -1) or oil temperature (+1): a curved band filled from the bottom, zones by value. */
function gauge() {
    const Gc = C.GAUGE, RAD = Math.PI / 180;
    const a0 = Gc.a0 * RAD, a1 = Gc.a1 * RAD, arc = Gc.r * (a0 - a1);
    return HEAD + `
uniform float u_side;
uniform float u_value;
uniform vec4 u_zone;
uniform float u_cold;
uniform vec3 u_lit;
uniform vec3 u_warn;
uniform vec3 u_red;
uniform vec3 u_unlit;
uniform vec3 u_label;
uniform sampler2D u_sheet;
#define ARC ${f(arc)}
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    if (u_side > 0.0) p.x = 1920.0 - p.x;
    vec2 d = vec2(${f(G.gaugeCentreX)} - p.x, p.y - ${f(Gc.cy)});
    float rho = length(d);
    float s = (${f(a0)} - atan(d.y, d.x)) / ${f(a0 - a1)};
    float r = ${f(Gc.r)} - rho;
    float sp = s * ARC;
    float body = smoothstep(-0.5, 0.5, r) * (1.0 - smoothstep(${f(Gc.band)} - 0.5, ${f(Gc.band)} + 0.5, r))
               * smoothstep(-0.5, 0.5, sp) * (1.0 - smoothstep(ARC - 0.5, ARC + 0.5, sp));
    float v = u_value;
    float valid = step(0.0, v);
    float lit = valid * clamp((v - s) * ARC + 0.5, 0.0, 1.0);
    vec3 hot = u_lit;
    if (v <= u_zone.y || v >= u_zone.w) hot = u_red;
    else if (v <= u_zone.x || v >= u_zone.z) hot = u_warn;
    else if (v < u_cold) hot = u_lit * 0.62;
    float t = clamp(r / ${f(Gc.band)}, 0.0, 1.0);
    vec3 col = mix(u_unlit * mix(0.9, 1.3, t), hot * mix(0.85, 1.15, t), lit);
    float tipD = (s - v) * ARC;
    col += hot * exp(-tipD * tipD / 4.0) * valid * 0.7;
    float gr = r < 0.0 ? -r : max(0.0, r - ${f(Gc.band)});
    float glowLit = valid * smoothstep(-14.0, 6.0, (v - s) * ARC) * smoothstep(-0.06, 0.03, s);
    vec2 e = min(v_uv, 1.0 - v_uv) * u_rect.zw;
    float edge = smoothstep(0.0, 14.0, min(e.x, e.y));
    float glow = exp(-gr / 7.0) * glowLit * 0.22 * (1.0 - body) * edge;
    float art = texture2D(u_sheet, v_uv).r;
    vec3 sum = col * body + hot * glow + u_label * art;
    float a = clamp(body + glow + art, 0.0, 1.0);
    gl_FragColor = vec4(sum / max(a, 0.001) * u_bright, a * u_alive);
}
`;
}

/**
 * The parked test pattern (Diagnostics): a 40 px grid, brighter every 200 px, the panel's edge, the hood line
 * as measured on an X3 (amber), BMW's bottom strip, gear window and seat-belt light (red), the centre cross.
 * Photograph it on the car to check where the glass clips the panel.
 */
function testPattern() {
    const H = C.CAR.hood;
    // the hood line as straight pieces between the measured points
    let hood = '';
    for (let i = 1; i < H.length; i++) {
        const a = H[i - 1], b = H[i];
        hood += `    if (p.x >= ${f(a[0])} && p.x < ${f(b[0])}) hy = mix(${f(a[1])}, ${f(b[1])}, (p.x - ${f(a[0])}) / ${f(b[0] - a[0])});\n`;
    }
    const gw = C.CAR.gearWindow, bl = C.CAR.belt;
    return HEAD + `
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec3 col = vec3(0.02);
    vec2 g = mod(p, 40.0);
    float grid = (1.0 - step(1.0, g.x)) + (1.0 - step(1.0, g.y));
    vec2 g2 = mod(p, 200.0);
    float major = (1.0 - step(2.0, g2.x)) + (1.0 - step(2.0, g2.y));
    col = mix(col, vec3(0.22), clamp(grid, 0.0, 1.0));
    col = mix(col, vec3(0.6), clamp(major, 0.0, 1.0));
    float edge = step(p.x, 2.0) + step(1918.0, p.x) + step(p.y, 2.0) + step(718.0, p.y);
    col = mix(col, vec3(1.0), clamp(edge, 0.0, 1.0));
    float hy = 0.0;
${hood}    col = mix(col, vec3(1.0, 0.62, 0.1), 1.0 - smoothstep(1.0, 2.5, abs(p.y - hy)));
    if (p.y < hy) col *= 0.45;
    float strip = 1.0 - smoothstep(1.0, 2.0, abs(p.y - ${f(C.CAR.stripY)}));
    col = mix(col, vec3(1.0, 0.2, 0.2), strip);
    vec2 gm = step(vec2(${f(gw.x)}, ${f(gw.y)}), p) * step(p, vec2(${f(gw.x + gw.w)}, ${f(gw.y + gw.h)}));
    col = mix(col, vec3(1.0, 0.2, 0.2), gm.x * gm.y * 0.5);
    vec2 bm = step(vec2(${f(bl[0])}, ${f(bl[1])}), p) * step(p, vec2(${f(bl[2])}, ${f(bl[3])}));
    col = mix(col, vec3(1.0, 0.2, 0.2), bm.x * bm.y * 0.5);
    float cross = (1.0 - step(1.5, abs(p.x - 960.0))) + (1.0 - step(1.5, abs(p.y - 360.0)));
    col = mix(col, vec3(0.3, 1.0, 0.4), clamp(cross, 0.0, 1.0));
    gl_FragColor = vec4(col * u_bright, u_alive);
}
`;
}

module.exports = { background, blade, centre, shift, gauge, testPattern };
