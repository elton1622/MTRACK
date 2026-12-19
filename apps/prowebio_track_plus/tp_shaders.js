'use strict';
/**
 * tp_shaders.js - Track+'s fragment shaders, GLSL ES 1.00 with cluster-render's own vertex shader
 * (v_uv: 0,0 at the layer's top-left). Node 8.
 *
 * Kept well inside what KOMBIs were seen to take (docs/RESEARCH.md): at most 2 texture reads a pixel, loops
 * only with small constant bounds, at most 22 uniform vectors, under 4,000 tokens each. Geometry comes from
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
uniform vec4 u_setup;
uniform float u_mSetup;
uniform vec4 u_wheels;
uniform sampler2D u_panel;
float edge(float d) { return 1.0 - smoothstep(-0.55, 0.55, d); }
float box(vec2 p, vec2 h) { return edge(max(abs(p.x) - h.x, abs(p.y) - h.y)); }
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    vec3 col = u_base;
    // The wings curve in towards the instruments at the lower corners.
    float x = min(p.x, 1920.0 - p.x);
    if (x < 627.0 && p.y < 606.0) {
        float dy = p.y - 360.0;
        float reach = sqrt(2250.0 + dy * dy) - 47.434;
        float left = 179.0 + reach * 0.79;
        float top = 143.0 + 0.00075 * (x - 598.0) * (x - 598.0);
        vec2 d = vec2(left - x, max(top - p.y, p.y - 579.0));
        float sd = length(max(d + 42.0, vec2(0.0))) + min(max(d.x, d.y) + 42.0, 0.0) - 42.0;
        float fade = 1.0 - smoothstep(448.0, 594.0, x);
        vec3 blue = vec3(0.007, 0.055, 0.112) * (1.0 + 0.62 * smoothstep(190.0, 510.0, x));
        col += fade * (blue * edge(sd) + vec3(0.13, 0.17, 0.22) * edge(abs(sd) - 0.75));
    }
    // Only one patch of the small art atlas is needed at any panel pixel.
    vec2 uv = vec2(0.0);
    vec3 paint = vec3(0.98);
    if (abs(p.x - 960.0) < 66.0 && p.y > 170.0 && p.y < 208.0) {
        uv = p - vec2(894.0, 170.0);
        float slant = uv.x + (uv.y - 32.0) * (14.0 / 26.0);
        if (slant < 40.0) paint = slant < 16.0 ? vec3(0.17, 0.74, 1.0) :
            (slant < 28.0 ? vec3(0.06, 0.22, 0.68) : vec3(1.0, 0.10, 0.14));
        paint *= 1.0 - 0.23 * smoothstep(16.0, 34.0, uv.y);
    }
    if (u_ring.w > 0.0 && p.x < 500.0) {
        vec2 q = p - vec2((u_lines[0].x + u_lines[0].y) * 0.5, u_lines[0].z);
        vec2 a = abs(q);
        if (length(p - u_ring.xy) < 17.0) uv = p - u_ring.xy + vec2(22.0, 62.0);
        float crosshair = max(box(a - vec2(46.0, 0.0), vec2(25.0, 1.35)),
                              box(a - vec2(0.0, 51.0), vec2(1.25, 19.0)));
        col = mix(col, u_line, crosshair * u_lines[0].w);
        if (a.x < 15.0 && a.y < 23.0) {
            uv = q + vec2(22.0, 114.0);
            paint = vec3(0.54, 0.58, 0.66);
            float status = q.y < 0.0 ? (q.x < 0.0 ? u_wheels.x : u_wheels.y) : (q.x < 0.0 ? u_wheels.z : u_wheels.w);
            float wheel = box(a - vec2(8.7, 10.1), vec2(2.4, 5.2));
            if (wheel > 0.0) {
                vec3 tint = status < 0.0 ? vec3(1.0, 0.55, 0.05) : (status > 0.0 ? vec3(0.70, 0.97, 0.08) : vec3(0.38));
                paint = mix(paint, tint, wheel);
                col = mix(col, tint, wheel);
            }
        }
    }
    if (u_setup.x >= 0.0 && p.x > 1390.0 && p.y > 231.0 && p.y < 471.0) {
        vec2 q = p - vec2(1472.0, 231.0);
        float row = floor(q.y / 60.0);
        float y = mod(q.y, 60.0) - 54.0;
        if (abs(p.x - 1431.0) < 19.0 && p.y > 248.0) uv = p - vec2(1346.0, 210.0);
        if (u_mSetup > 0.5 && row > 0.5 && uv.x > 0.0) uv.x += 60.0;
        float level = row < 0.5 ? u_setup.x : row < 1.5 ? u_setup.y : row < 2.5 ? u_setup.z : u_setup.w;
        float bx = q.x + y + 4.0;
        float idx = floor(bx / 82.0);
        if (idx >= 0.0 && idx < (row > (u_mSetup > 0.5 ? 1.5 : 2.5) ? 2.0 : 3.0)) {
            vec3 c = level < 0.5 ? u_line * 0.25 : u_line * 0.88;
            if (abs(idx + 1.0 - level) < 0.5) c = (u_mSetup > 0.5 || row < 1.5) ? vec3(1.0, 0.24, 0.25) : vec3(1.0);
            col = mix(col, c, box(vec2(mod(bx, 82.0) - 38.0, y), vec2(38.0, 4.4)));
        }
    } else if (u_setup.x < 0.0 && p.x > 1380.0) {
        for (int i = 1; i < 3; i++) {
            vec4 l = u_lines[i];
            col = mix(col, u_line, l.w * box(p - vec2((l.x + l.y) * 0.5, l.z), vec2((l.y - l.x) * 0.5, 0.9)));
        }
    }
    col = mix(col, paint, texture2D(u_panel, uv / vec2(192.0, 256.0)).r);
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
    // Brushed glass in a double rail. The middle of the bend catches the light.
    float fold = 1.0 - smoothstep(0.20, 0.62, tt);
    float rim = (1.0 - smoothstep(6.0, 25.0, dO)) + smoothstep(-16.0, 0.0, dI);
    vec3 band = u_unlit * vec3(1.05, 1.67, 2.45) + u_silver * (0.18 * rim + 0.075 * fold);
    float under = p.y - u_ptr.x;
    float trail = u_style.x > 1.5 ? 1.0 : (u_style.x > 0.5 ? exp(-max(under, 0.0) / 118.0) : 0.0);
    band = mix(band, mix(u_litLow, u_lit, 0.35 + rim * 0.4), smoothstep(3.0, 7.0, under) * trail * has);
    // Square red highlights climb away from the bar on the high RPM side.
    vec2 grid = abs(fract((p - vec2(0.0, u_ptr.x)) / 9.0) - 0.5);
    float mesh = smoothstep(0.33, 0.50, max(grid.x, grid.y));
    float haze = has * step(0.5, u_style.x) * (1.0 - smoothstep(0.0, 108.0, -under)) * (1.0 - step(0.0, under));
    band += vec3(0.94, 0.012, 0.135) * haze * haze * (0.58 + mesh * 0.40) * (1.0 - 0.55 * q);
    if (s > u_zone.z && s > u_rpm) band = mix(band, u_warn * 0.58, step(0.5, fract((p.x + p.y) / 9.0)));
    float zs = smoothstep(u_zone.x - 0.002, u_zone.x + 0.002, s);
    vec3 zc = mix(u_warn, u_red, smoothstep(u_zone.y - 0.004, u_zone.y + 0.004, s));
    band = mix(band, zc, 0.22 * zs * (1.0 - smoothstep(7.0, 22.0, dO)));
    vec4 acc = vec4(band * body, body);
    float rail = (1.0 - smoothstep(1.8, 2.8, abs(dO - 1.0))) * inY;
    float slit = (1.0 - smoothstep(2.2, 3.2, abs(dO - 6.0))) * inY;
    float bevel = (1.0 - smoothstep(0.8, 1.8, abs(dO - 10.0))) * inY;
    acc = over(acc, vec3(0.006, 0.01, 0.025), slit);
    acc = over(acc, u_num, rail);
    acc = over(acc, u_num * 0.88, bevel);
    acc = over(acc, zc, zs * (1.0 - smoothstep(2.0, 3.0, abs(dO - 10.5))) * inY);
    acc = over(acc, u_silver * (0.83 + 0.33 * fold), (1.0 - smoothstep(0.65, 1.65, abs(dI))) * inY);
    // The silver shoes at both ends extend a few pixels past the scale.
    float endY = max(p.y - ${f(B.bottom)}, ${f(B.top)} - p.y);
    float cap = clamp(endY / 14.0, 0.0, 1.0);
    float shoe = max(max(-dO + 8.0 * cap * cap, dI), max(-endY, endY - 14.0));
    acc = over(acc, mix(vec3(0.12, 0.11, 0.18), u_silver, smoothstep(-2.2, -0.5, shoe)), (1.0 - smoothstep(-0.5, 0.5, shoe)) * (1.0 - cap * 0.72));
    float art = texture2D(u_sheet, v_uv).r * u_style.z;
    acc = over(acc, u_num, art);
    float pd = abs(under);
    float px = smoothstep(9.0, 11.0, dO) * (1.0 - smoothstep(-0.8, 0.6, dI));
    float halfBar = ${f(B.pointer.h / 2)};
    float bar = has * px * (1.0 - smoothstep(halfBar - 0.6, halfBar + 0.6, pd));
    float glow = has * px * exp(-max(pd - halfBar, 0.0) / 5.5) * (1.0 - bar) * u_style.y;
    acc = over(acc, u_red, glow * 0.58);
    acc = over(acc, vec3(0.09, 0.015, 0.03), has * px * (1.0 - smoothstep(halfBar + 1.0, halfBar + 2.0, pd)));
    acc = over(acc, mix(u_red, vec3(1.0, 0.71, 0.57), 0.84 - 0.7 * smoothstep(0.5, halfBar, pd)), bar);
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
    ${[0, 1, 2, 3, 4, 5].map((i) => `{
        vec4 d = u_dst[${i}];
        if (d.z > 0.0 && p.x >= d.x && p.x < d.x + d.z && p.y >= d.y && p.y < d.y + d.w) {
            cellT = (p - d.xy) / d.zw;
            uv = u_src[${i}].xy + cellT * u_src[${i}].zw;
            which = ${f(i)};
        }
    }`).join('\n    ')}
    vec4 acc = vec4(0.0);
    // Narrow central rule with bevelled ends and two separated slashes.
    float rx = abs(p.x - 960.0);
    float ry = p.y - u_rule.x;
    float end = rx + ry * 1.22 - u_rule.y;
    float stroke = (1.0 - smoothstep(0.85, 1.85, abs(ry))) * (1.0 - smoothstep(-u_rule.z - 1.5, -u_rule.z, rx - u_rule.y));
    float cap = smoothstep(-u_rule.z + 2.0, -u_rule.z + 3.0, end) * (1.0 - smoothstep(-8.0, -6.5, end));
    cap += (1.0 - smoothstep(1.0, 2.0, abs(end + 3.0))) + (1.0 - smoothstep(1.0, 2.0, abs(end - 2.0)));
    acc = over(acc, u_ruleCol, u_rule.w * stroke);
    acc = over(acc, vec3(0.98), u_rule.w * cap * (1.0 - smoothstep(2.4, 3.4, abs(ry))));
    // Three folded bars, with an increasingly steep bevel towards the top.
    if (u_stack.w > 0.5) {
        for (int j = 0; j < 3; j++) {
            float fj = float(j);
            vec2 q = p - u_stack.xy;
            float bend = max(0.0, q.x - ${f(S.w * 0.59)}) * (0.10 + 0.11 * fj);
            float bottom = -fj * ${f(S.bar + S.barGap)} + bend;
            float dist = max(max(-q.x, q.x - ${f(S.w)}), max(q.y - bottom, bottom - ${f(S.bar)} - q.y));
            acc = over(acc, mix(u_ruleCol * 0.35, vec3(0.99), step(fj + 0.5, u_stack.z)), 1.0 - smoothstep(-0.5, 0.5, dist));
        }
    }
    if (which >= 0.0) {
        float v = texture2D(u_atlas, uv).r;
        float aa = which < 1.5 ? u_aa.x : (which < 2.5 ? u_aa.y : u_aa.z);
        float cov = smoothstep(0.5 - aa, 0.5 + aa, v);
        if (which < 1.5) {
            acc = over(acc, u_gearCol, smoothstep(0.18, 0.5, v) * (1.0 - cov) * 0.13);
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
    // Bright metallic sector under the pointer with a narrow double bezel.
    float side = dot(p - u_ptr.xy, u_norm);
    float fin = smoothstep(9.0, 11.0, r) * (1.0 - smoothstep(19.0, ${f(Gc.fill)}, r)) * onArc;
    float along = clamp(s / max(u_value, 0.02), 0.0, 1.0);
    vec3 fc = u_zone.w > 0.5 ? u_warn : u_lit;
    acc = over(acc, vec3(0.04, 0.095, 0.16), fin);
    acc = over(acc, fc * (0.44 + 0.56 * along), fin * has * smoothstep(0.0, 3.0, side));
    float cold = 1.0 - smoothstep(u_zone.x - 0.006, u_zone.x + 0.006, s);
    float hot = smoothstep(u_zone.y - 0.006, u_zone.y + 0.006, s);
    float reserve = (u_side < 0.0 ? 1.0 : 0.0) * (1.0 - smoothstep(0.13, 0.14, s));
    vec3 arcColor = mix(mix(u_num, u_cold, cold), u_red, max(reserve, hot));
    acc = over(acc, arcColor, (1.0 - smoothstep(1.1, 2.1, abs(r - 6.0))) * onArc);
    acc = over(acc, arcColor, (1.0 - smoothstep(0.0, 1.0, abs(r - 18.0))) * onArc * 0.56);
    acc = over(acc, arcColor, max(cold, max(hot, reserve)) * fin * 0.36);
    // the arc
    acc = over(acc, u_silver, (1.0 - smoothstep(${f(Gc.line / 2 - 0.5)}, ${f(Gc.line / 2 + 0.5)}, abs(r))) * onArc);
    // A folded, coloured return at each end of the metallic sweep.
    float tail = min(sp, ${f(arc)} - sp);
    float taper = clamp(-tail / 31.0, 0.0, 1.0);
    float tip = max(max(tail, -31.0 - tail), abs(r - 8.0 - taper * 16.0) - 7.0 * (1.0 - taper));
    acc = over(acc, arcColor * (0.66 - taper * 0.44), 1.0 - smoothstep(-0.4, 0.6, tip));
    // labels, ticks, the symbol (the bottom row's pump goes with BMW's own row)
    float art = texture2D(u_sheet, v_uv).r * (u_strip > 0.5 || pp.y < ${f(C.CAR.stripY)} ? 1.0 : 0.0);
    acc = over(acc, u_num, art);
    // the pointer: from the arc toward the focus with a luminous core
    vec2 q = p - u_ptr.xy;
    float t = dot(q, u_ptr.zw);
    float off = abs(dot(q, vec2(-u_ptr.w, u_ptr.z)));
    float hw = mix(${f(Gc.pointer.w / 2)}, ${f(Gc.pointer.w * 0.3)}, clamp(t / ${f(Gc.pointer.len)}, 0.0, 1.0));
    float inLen = smoothstep(9.0, 10.0, t) * (1.0 - smoothstep(${f(Gc.pointer.len - 1)}, ${f(Gc.pointer.len)}, t));
    float bar = has * inLen * (1.0 - smoothstep(hw - 0.6, hw + 0.6, off));
    float glow = has * inLen * exp(-max(off - hw, 0.0) / 4.0) * (1.0 - bar) * 0.5;
    acc = over(acc, u_red, glow);
    acc = over(acc, mix(u_red, vec3(1.0, 0.68, 0.59), (1.0 - smoothstep(0.0, hw, off)) * 0.8), bar);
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
