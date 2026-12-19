'use strict';
/**
 * tp_shaders.js - Track+'s fragment shaders, GLSL ES 1.00 with cluster-render's own vertex shader
 * (v_uv: 0,0 at the layer's top-left). Node 8.
 *
 * Kept well inside what KOMBIs were seen to take (docs/RESEARCH.md): at most 2 texture reads a pixel, loops
 * only with small constant bounds, at most 22 uniform vectors, a few hundred tokens each. Geometry comes from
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

/**
 * The whole panel: black (the black level), BMW's gear window and bottom row left open, and the few hairlines
 * and the tyre symbol of the side blocks (u_lines: x0, x1, y, alpha; u_ring: cx, cy, r, alpha).
 */
function background() {
    return HEAD + `
uniform vec3 u_base;
uniform vec3 u_line;
uniform vec4 u_gearWin;
uniform float u_strip;
uniform vec4 u_lines[3];
uniform vec4 u_ring;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    float ink = 0.0;
    for (int i = 0; i < 3; i++) {
        vec4 l = u_lines[i];
        float on = smoothstep(l.x - 0.5, l.x + 0.5, p.x) * (1.0 - smoothstep(l.y - 0.5, l.y + 0.5, p.x));
        ink = max(ink, on * (1.0 - smoothstep(0.25, 0.95, abs(p.y - l.z))) * l.w);
    }
    float dr = length(p - u_ring.xy);
    ink = max(ink, ((1.0 - smoothstep(0.55, 1.45, abs(dr - u_ring.z))) + (1.0 - smoothstep(2.2, 3.2, dr))) * u_ring.w);
    vec3 col = mix(u_base, u_line, clamp(ink, 0.0, 1.0));
    float a = 1.0;
    if (u_gearWin.z > 0.0 && p.x >= u_gearWin.x && p.x < u_gearWin.x + u_gearWin.z && p.y >= u_gearWin.y && p.y < u_gearWin.y + u_gearWin.w) a = 0.0;
    if (u_strip < 0.5 && p.y >= ${f(C.CAR.stripY)}) a = 0.0;
    gl_FragColor = vec4(col * u_bright, a * u_alive);
}
`;
}

/** Premultiplied "over" for the shaders that stack several marks. */
const OVER = `
vec4 over(vec4 d, vec3 c, float a) { return vec4(c * a + d.rgb * (1.0 - a), a + d.a * (1.0 - a)); }
`;

/**
 * One rev bracket (u_side -1 left, +1 right: the point is folded onto the left one). Per horizontal
 * cross-section y: the outer contour xo(y), the band width w(y), the scale position s(y) (a cubic per half,
 * tp_geom.bracketFit). A dark glass band between a bright outer and a faint inner contour; the warning and red
 * zones glow along the outer edge; the red pointer bar at u_ptr.x (the rpm's cross-section), a fill under it
 * (u_style.x: 0 none, 1 fading trail, 2 full); past the cold-engine limit the band is hatched amber.
 * u_sheet: the ticks and numerals.
 */
function bracket() {
    const B = C.BRACKET, fit = G.bracketFit;
    const upH = B.bendY - B.top, dnH = B.bottom - B.bendY;
    return HEAD + OVER + `
uniform float u_side;
uniform float u_rpm;
uniform vec2 u_ptr;
uniform vec4 u_zone;
uniform vec4 u_style;
uniform vec3 u_lit;
uniform vec3 u_litLow;
uniform vec3 u_warn;
uniform vec3 u_red;
uniform vec3 u_unlit;
uniform vec3 u_silver;
uniform vec3 u_num;
uniform sampler2D u_sheet;
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    if (u_side > 0.0) p.x = 1920.0 - p.x;
    float dy = p.y - ${f(B.bendY)};
    float up = step(dy, 0.0);
    float ka = mix(${f(B.dn.a)}, ${f(B.up.a)}, up), kb = mix(${f(B.dn.b)}, ${f(B.up.b)}, up);
    float root = sqrt(ka * ka + kb * kb * dy * dy);
    float xo = ${f(B.bendX)} + root - ka;
    float slope = kb * kb * dy / root;
    float tt = clamp(abs(dy) / mix(${f(dnH)}, ${f(upH)}, up), 0.0, 1.0);
    float w = ${f(B.wBend)} - mix(${f(B.wBend - B.dn.w)}, ${f(B.wBend - B.up.w)}, up) * pow(max(tt, 0.00001), mix(${f(B.dn.p)}, ${f(B.up.p)}, up));
    float xi = xo + w;
    vec3 c3 = mix(vec3(${f(fit.lo[0])}, ${f(fit.lo[1])}, ${f(fit.lo[2])}), vec3(${f(fit.up[0])}, ${f(fit.up[1])}, ${f(fit.up[2])}), up);
    float poly = tt * (c3.x + tt * (c3.y + tt * c3.z));
    float s = ${f(fit.sBend)} + mix(-poly, poly, up);
    float k = inversesqrt(1.0 + slope * slope);
    float dO = (p.x - xo) * k, dI = (p.x - xi) * k;
    float inY = smoothstep(${f(B.top - 0.5)}, ${f(B.top + 0.5)}, p.y) * (1.0 - smoothstep(${f(B.bottom - 0.5)}, ${f(B.bottom + 0.5)}, p.y));
    float body = smoothstep(-0.5, 0.5, dO) * (1.0 - smoothstep(-0.5, 0.5, dI)) * inY;
    float q = clamp((p.x - xo) / w, 0.0, 1.0);
    float has = step(0.0, u_rpm);
    // the band: dark glass, the zones along the outer edge
    // Keep the inner face dark behind the numbers and catch light at the rim.
    float rim = 1.0 - smoothstep(0.0, 6.0, dO);
    vec3 band = u_unlit * mix(1.85, 0.58, smoothstep(0.0, 1.0, q)) + u_silver * (0.18 * rim);
    if (s > u_zone.z && s > u_rpm) band = mix(band, u_warn * 0.30, step(0.5, fract((p.x + p.y) / 9.0)));
    float zs = smoothstep(u_zone.x - 0.004, u_zone.x + 0.012, s);
    vec3 zc = mix(u_warn, u_red, smoothstep(u_zone.x, u_zone.y, s));
    band = mix(band, zc, zs * (1.0 - smoothstep(0.03, 0.57, q)) * mix(0.55, 0.95, smoothstep(u_zone.x, u_zone.y, s)));
    float under = p.y - u_ptr.x;
    float trail = u_style.x > 1.5 ? 0.36 : (u_style.x > 0.5 ? 0.46 * exp(-max(under, 0.0) / 72.0) : 0.0);
    band = mix(band, mix(u_litLow, u_lit, 0.35 + 0.65 * trail) * mix(1.05, 0.7, q), smoothstep(-0.5, 0.5, under) * trail * has);
    vec4 acc = vec4(band * body, body);
    // contours: a bright outer edge, a faint inner one
    float lo = (1.0 - smoothstep(0.55, 1.45, abs(dO + 0.4))) * inY;
    float li = (1.0 - smoothstep(0.35, 1.1, abs(dI))) * inY * 0.42;
    acc = over(acc, mix(u_silver, zc, zs), lo);
    acc = over(acc, u_silver * 0.85, li);
    // ticks and numerals
    float art = texture2D(u_sheet, v_uv).r * u_style.z;
    acc = over(acc, p.x < xi + 1.0 && zs > 0.5 ? mix(zc, vec3(1.0), 0.25) : u_num, art);
    // the pointer: a red bar across the band with a hot core, and its glow
    float pd = abs(p.y - u_ptr.x);
    float px = smoothstep(xo - 2.5, xo - 1.0, p.x) * (1.0 - smoothstep(xi + 1.0, xi + 2.5, p.x));
    float halfBar = ${f(B.pointer.h / 2)} * mix(1.0, 0.78, q);
    float bar = has * px * (1.0 - smoothstep(halfBar - 0.6, halfBar + 0.6, pd));
    float gx = max(max(xo - p.x, p.x - xi), 0.0);
    float glow = has * exp(-(max(pd - halfBar, 0.0) + gx) / 5.5) * (1.0 - bar) * u_style.y;
    acc = over(acc, u_red, glow * 0.55);
    acc = over(acc, mix(u_red, vec3(1.0, 0.80, 0.74), (1.0 - smoothstep(0.0, 2.4, pd)) * 0.72), bar);
    gl_FragColor = vec4(acc.rgb / max(acc.a, 0.001) * u_bright, clamp(acc.a, 0.0, 1.0) * u_alive);
}
`;
}

/**
 * The gear (2 glyph cells), the shifter's letter (1) and the speed (3) from the distance-field atlas; the setup
 * bars right of the gear (u_stack: x, bottom y, lit bars, shown); the rule with brighter end caps (u_rule: y,
 * half length, cap length, alpha). Rule and bars share u_ruleCol (22 uniform vectors in all).
 */
function centre() {
    const S = C.CENTRE.stack;
    return HEAD + OVER + `
uniform vec4 u_dst[6];
uniform vec4 u_src[6];
uniform vec3 u_gearCol;
uniform vec3 u_stageCol;
uniform vec3 u_speedCol;
uniform vec3 u_aa;
uniform vec4 u_rule;
uniform vec3 u_ruleCol;
uniform vec4 u_stack;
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
    vec4 acc = vec4(0.0);
    // the rule: a hairline with brighter, heavier ends
    float rx = abs(p.x - 960.0);
    float ends = smoothstep(u_rule.y - u_rule.z - 0.5, u_rule.y - u_rule.z + 0.5, rx);
    float rIn = 1.0 - smoothstep(u_rule.y - 0.5, u_rule.y + 0.5, rx);
    float rd = abs(p.y - u_rule.x);
    float rule = rIn * mix((1.0 - smoothstep(0.2, 0.9, rd)) * 0.42, 1.0 - smoothstep(0.8, 1.6, rd), ends) * u_rule.w;
    acc = over(acc, u_ruleCol, rule * mix(0.72, 1.0, smoothstep(0.0, u_rule.y, rx)));
    // the setup bars: three, rounded at the right, the lit ones light from the bottom
    if (u_stack.w > 0.5) {
        for (int j = 0; j < 3; j++) {
            float fj = float(j);
            float yc = u_stack.y - ${f(S.bar / 2)} - fj * ${f(S.bar + S.barGap)};
            float len = ${f(S.w)} - abs(fj - 1.0) * 6.0;
            vec2 q = vec2(p.x - u_stack.x, p.y - yc);
            float dx = max(q.x - (len - ${f(S.bar / 2)}), 0.0);
            float dd = length(vec2(dx, q.y)) - ${f(S.bar / 2)};
            float cov = (1.0 - smoothstep(-0.5, 0.5, dd)) * smoothstep(-0.5, 0.5, q.x);
            float lit = step(fj + 0.5, u_stack.z);
            vec3 c = u_ruleCol * mix(0.55, 1.0, clamp(q.x / len, 0.0, 1.0)) * mix(0.16, 1.0, lit);
            acc = over(acc, c, cov);
        }
    }
    if (which >= 0.0) {
        float v = texture2D(u_atlas, uv).r;
        float aa = which < 1.5 ? u_aa.x : (which < 2.5 ? u_aa.y : u_aa.z);
        float cov = smoothstep(0.5 - aa, 0.5 + aa, v);
        if (which < 1.5) {
            acc = over(acc, u_gearCol, smoothstep(0.12, 0.5, v) * (1.0 - cov) * 0.16);
            acc = over(acc, u_gearCol * mix(1.0, 0.93, smoothstep(0.55, 1.0, cellT.y)), cov);
        } else if (which < 2.5) {
            acc = over(acc, u_stageCol, cov);
        } else {
            acc = over(acc, u_speedCol * mix(1.0, 0.96, smoothstep(0.55, 1.0, cellT.y)), cov);
        }
    }
    gl_FragColor = vec4(acc.rgb / max(acc.a, 0.001) * u_bright, clamp(acc.a, 0.0, 1.0) * u_alive);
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
uniform float u_ghost;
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
    body *= max(lit, u_ghost);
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

/**
 * Fuel (u_side -1) or oil temperature (+1), BMW's dial: a thin silver arc, the cold (blue) and hot (red) zones
 * along its inner side (u_zone.x / .y in s), a grey fill under the pointer and the red pointer itself, which
 * points at the dial's focus (u_ptr: the arc point at the value, u_dir: toward the focus, and the normal
 * that points to the empty side). u_value < 0: no value, no pointer.
 */
function gauge() {
    const Gc = C.GAUGE, RAD = Math.PI / 180;
    const a0 = Gc.a0 * RAD, a1 = Gc.a1 * RAD, arc = Gc.r * (a1 - a0);
    return HEAD + OVER + `
uniform float u_side;
uniform float u_value;
uniform vec4 u_ptr;
uniform vec2 u_norm;
uniform vec4 u_zone;
uniform float u_strip;
uniform vec3 u_lit;
uniform vec3 u_warn;
uniform vec3 u_red;
uniform vec3 u_cold;
uniform vec3 u_silver;
uniform vec3 u_num;
uniform sampler2D u_sheet;
void main() {
    vec2 pp = u_rect.xy + v_uv * u_rect.zw;
    vec2 p = pp;
    if (u_side > 0.0) p.x = 1920.0 - p.x;
    vec2 d = p - vec2(${f(Gc.cx)}, ${f(Gc.cy)});
    float rho = length(d);
    float ang = atan(d.y, d.x);
    if (ang < 0.0) ang += 6.2831853;
    float s = (ang - ${f(a0)}) / ${f(a1 - a0)};
    float sp = s * ${f(arc)};
    float onArc = smoothstep(-0.5, 0.5, sp) * (1.0 - smoothstep(${f(arc - 0.5)}, ${f(arc + 0.5)}, sp));
    float r = ${f(Gc.r)} - rho;
    float has = step(0.0, u_value);
    vec4 acc = vec4(0.0);
    // the fill: inside the arc, on the empty side of the pointer, fading inward
    float side = dot(p - u_ptr.xy, u_norm);
    float fin = smoothstep(-0.5, 0.5, r) * (1.0 - smoothstep(${f(Gc.fill * 0.35)}, ${f(Gc.fill)}, r)) * smoothstep(-0.5, 0.5, side) * smoothstep(-0.5, 0.5, sp);
    float along = clamp(s / max(u_value, 0.02), 0.0, 1.0);
    vec3 fc = u_zone.w > 0.5 ? u_warn : u_lit;
    acc = over(acc, fc * (0.30 + 0.30 * along), fin * has * (0.75 - 0.45 * clamp(r / ${f(Gc.fill)}, 0.0, 1.0)));
    // zones along the inner side
    float zb = smoothstep(-0.5, 0.5, r) * (1.0 - smoothstep(${f(Gc.zone * 0.3)}, ${f(Gc.zone)}, r)) * onArc;
    acc = over(acc, u_cold, zb * (1.0 - smoothstep(u_zone.x - 0.02, u_zone.x + 0.02, s)) * 0.95);
    acc = over(acc, u_red, zb * smoothstep(u_zone.y - 0.02, u_zone.y + 0.02, s) * 0.95);
    // the arc
    acc = over(acc, u_silver, (1.0 - smoothstep(${f(Gc.line / 2 - 0.5)}, ${f(Gc.line / 2 + 0.5)}, abs(r))) * onArc);
    // labels, ticks, the symbol (the bottom row's pump goes with BMW's own row)
    float art = texture2D(u_sheet, v_uv).r * (u_strip > 0.5 || pp.y < ${f(C.CAR.stripY)} ? 1.0 : 0.0);
    acc = over(acc, u_num, art);
    // the pointer: from the arc toward the focus, tapering, white at its root
    vec2 q = p - u_ptr.xy;
    float t = dot(q, u_ptr.zw);
    float off = abs(dot(q, vec2(-u_ptr.w, u_ptr.z)));
    float hw = mix(${f(Gc.pointer.w / 2)}, ${f(Gc.pointer.w * 0.3)}, clamp(t / ${f(Gc.pointer.len)}, 0.0, 1.0));
    float inLen = smoothstep(1.0, 2.0, t) * (1.0 - smoothstep(${f(Gc.pointer.len - 1)}, ${f(Gc.pointer.len)}, t));
    float bar = has * inLen * (1.0 - smoothstep(hw - 0.6, hw + 0.6, off));
    float glow = has * inLen * exp(-max(off - hw, 0.0) / 4.0) * (1.0 - bar) * 0.5;
    acc = over(acc, u_red, glow);
    acc = over(acc, mix(vec3(0.95), u_red, smoothstep(4.0, 11.0, t)), bar);
    gl_FragColor = vec4(acc.rgb / max(acc.a, 0.001) * u_bright, clamp(acc.a, 0.0, 1.0) * u_alive);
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

module.exports = { background, bracket, centre, shift, gauge, testPattern };
