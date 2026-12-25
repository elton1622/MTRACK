'use strict';
/**
 * mt_shaders.js - M Track's fragment shaders, GLSL ES 1.00 with cluster-render's own vertex shader
 * (v_uv: 0,0 at the layer's top-left). Node 8.
 *
 * Kept well inside what KOMBIs were seen to take (docs/RESEARCH.md): at most 2 texture reads a pixel, loops
 * only with small constant bounds, at most 22 uniform vectors, under 4,000 tokens each. Geometry comes from
 * mt_config.js as constants. Every shader multiplies its alpha by u_alive: its own value is 1 (the KOMBI
 * draws it even if it never plays renderer animations); linked to the watchdog value it fades the theme out
 * if the app stops re-arming it.
 *
 * Colours are straight (not premultiplied); layers blend with cluster-render's default 'alpha'.
 */
const C = require('./mt_config');
const G = require('./mt_geom');
const art = require('./mt_art_car');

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
 * The background: black (the black level), BMW's gear window and bottom row left open, and what belongs to the side
 * blocks and the message bar (u_lines: x0, x1, y, alpha; u_ring: cx, cy, r, alpha).
 *
 * It covers the panel, and the KOMBI draws all of it again whenever a rev pointer moves: it is by far the dearest part of
 * a frame. So it is three layers side by side (C.BACKGROUND), each with the work of its own part alone:
 *   'left'    the wing, the tyre block, the range's pump, M Track's speed-limit sign, the sign, LIM ASSIST and lane windows
 *   'centre'  the message bar, the door notice and the door windows: next to nothing while no message shows
 *   'right'   the wing, the setup block, BMW's AUTO H and (P) windows
 * BMW's gear and badge windows can be moved by a setting: every part has them.
 */
function background(part) {
    const left = part === 'left', right = part === 'right', centre = !left && !right;
    const W = C.WING, SU = C.PANELS.setup, ZL = G.zoomOf('left') || { k: 1, cx: 0, cy: 0 }, ZR = G.zoomOf('right') || ZL;
    const SG = C.CAR.signWindow, LM = C.CAR.limWindow, LN = C.CAR.laneWindow, MS = C.PANELS.message, LS = C.PANELS.limit, DW = C.CAR.doorWindow;
    const DN = C.PANELS.doorNotice;
    const PUMP = [C.PANELS.strip.rangeX - 28, C.PANELS.strip.baseline - 23];      // the range's pump, top left
    return HEAD + `
${right ? '' : 'uniform vec4 u_msg;\n'}uniform vec3 u_base;
uniform vec3 u_line;
uniform vec4 u_gearWin;
uniform vec4 u_badgeWin;
uniform vec4 u_fade;
uniform float u_strip;
${centre ? 'uniform float u_mBadge;\n' : 'uniform vec4 u_lines[3];\n'}${left ? 'uniform vec4 u_ring;\nuniform vec4 u_wheels;\nuniform vec2 u_sign;\nuniform vec4 u_pod;\n' : ''}${right ? `uniform float u_bcIcons;
uniform vec4 u_holdWin;
uniform vec4 u_parkWin;
uniform vec4 u_setup;
uniform float u_mSetup;
` : ''}uniform sampler2D u_panel;
float edge(float d) { return 1.0 - smoothstep(-0.55, 0.55, d); }
float box(vec2 p, vec2 h) { return edge(max(abs(p.x) - h.x, abs(p.y) - h.y)); }
// a window onto the KOMBI's own drawing under the panel (x, y, w, h; w 0: closed): 0 inside, 1 outside, the edge
// fading over f px (0: a hard edge) so M Track's black level meets the car's black with no seam
float win(vec2 p, vec4 r, float f) {
    if (r.z <= 0.0) return 1.0;
    vec2 q = max(r.xy - p, p - r.xy - r.zw);
    float d = max(q.x, q.y);
    return f > 0.0 ? smoothstep(-f, 0.0, d) : step(0.0, d);
}
void main() {
    // pp: the panel; p: the design point the side block is drawn at (C.ZOOM: the left half grows about the left side's
    // point, the right half about its mirror image); the windows and the bottom row stay panel places
    vec2 pp = u_rect.xy + v_uv * u_rect.zw;
    vec3 col = u_base;
    vec2 uv = vec2(0.0);           // a place in the small art atlas: only one patch of it is needed at any panel pixel
    vec3 paint = vec3(0.98);
${centre ? '' : `    vec2 zc = vec2(${f((left ? ZL : ZR).cx)}, ${f((left ? ZL : ZR).cy)});
    vec2 p = zc + (pp - zc) * ${f(1 / (left ? ZL : ZR).k)};
    // The wings curve in towards the instruments at the lower corners.
    float x = ${left ? 'p.x' : '1920.0 - p.x'};
    if (x < 594.0 && p.y < 606.0) {
        float dy = p.y - ${f(W.midY)};
        float reach = sqrt(${f(W.a2)} + dy * dy) - ${f(Math.sqrt(W.a2))};
        float left = ${f(W.edge)} + reach * ${f(W.k)};
        float top = ${f(W.top)} + ${f(W.topK)} * (x - ${f(W.topX)}) * (x - ${f(W.topX)});
        vec2 d = vec2(left - x, max(top - p.y, p.y - ${f(W.bottom)}));
        float sd = length(max(d + ${f(W.round)}, vec2(0.0))) + min(max(d.x, d.y) + ${f(W.round)}, 0.0) - ${f(W.round)};
        float fade = 1.0 - smoothstep(448.0, 594.0, x);
        vec3 blue = vec3(0.016, 0.018, 0.022) * (1.0 + 0.42 * smoothstep(190.0, 510.0, x));
        col += fade * (blue * edge(sd) + vec3(0.17, 0.18, 0.20) * edge(abs(sd) - 0.75));
    }
`}${left ? `    if (u_pod.z > 0.5 && p.x > 260.0 && p.x < 515.0 && p.y > 220.0 && p.y < 430.0) {
        if (abs(p.x - 324.0) < 16.0 && abs(p.y - 250.0) < 17.0) { uv = p - vec2(324.0, 250.0) + vec2(20.0, 19.0); paint = vec3(0.95); }
        if (abs(p.x - 324.0) < 17.0 && abs(p.y - 362.0) < 17.0) { uv = p - vec2(324.0, 362.0) + vec2(58.0, 19.0); paint = vec3(0.95); }
        float bx = p.x - 300.0, bw = 186.0;
        float cy = p.y - 290.0;
        if (bx > -6.0 && bx < bw + 6.0 && abs(cy) < 11.0) {
            float tx = clamp(bx / bw, 0.0, 1.0);
            float rail = box(vec2(bx - bw * 0.5, cy), vec2(bw * 0.5, 2.3));
            vec3 rCol = tx > 0.72 ? vec3(0.92, 0.12, 0.12) : vec3(0.34, 0.36, 0.40);
            float notch = 1.0 - box(vec2(bx - bw * 0.5, cy), vec2(1.4, 3.8));
            col = mix(col, rCol, rail * notch);
            float fillEnd = u_pod.x * bw + cy * 0.45;
            float ht = clamp(bx / max(fillEnd, 1.0), 0.0, 1.0);
            float fillM = smoothstep(-0.6, 0.6, bx) * (1.0 - smoothstep(fillEnd - 0.6, fillEnd + 0.6, bx)) * (1.0 - smoothstep(4.1, 5.0, abs(cy))) * step(0.01, u_pod.x);
            float grad = mix(0.20, 1.0, pow(ht, 1.25));
            float vert = 0.78 + 0.24 * (1.0 - abs(cy) / 4.5);
            vec3 baseC = u_pod.x > 0.75 ? vec3(0.98, 0.16, 0.14) : vec3(0.96, 0.97, 1.0);
            float tipGlow = exp(-abs(bx - fillEnd) / 7.0) * (1.0 - smoothstep(4.0, 10.5, abs(cy))) * step(0.03, u_pod.x) * 0.16;
            col += baseC * tipGlow;
            col = mix(col, baseC * grad * vert, fillM);
        }
        float ty = p.y - 400.0;
        if (bx > -6.0 && bx < bw + 6.0 && abs(ty) < 11.0) {
            float rail2 = box(vec2(bx - bw * 0.5, ty), vec2(bw * 0.5, 2.3));
            float notch2 = 1.0 - box(vec2(bx - bw * 0.5, ty), vec2(1.4, 3.8));
            col = mix(col, vec3(0.34, 0.36, 0.40), rail2 * notch2);
            float fillEnd2 = u_pod.y * bw + ty * 0.45;
            float ht2 = clamp(bx / max(fillEnd2, 1.0), 0.0, 1.0);
            float fillM2 = smoothstep(-0.6, 0.6, bx) * (1.0 - smoothstep(fillEnd2 - 0.6, fillEnd2 + 0.6, bx)) * (1.0 - smoothstep(4.1, 5.0, abs(ty))) * step(0.01, u_pod.y);
            float grad2 = mix(0.20, 1.0, pow(ht2, 1.25));
            float vert2 = 0.78 + 0.24 * (1.0 - abs(ty) / 4.5);
            float tipGlow2 = exp(-abs(bx - fillEnd2) / 7.0) * (1.0 - smoothstep(4.0, 10.5, abs(ty))) * step(0.03, u_pod.y) * 0.16;
            col += vec3(0.96, 0.97, 1.0) * tipGlow2;
            col = mix(col, vec3(0.96, 0.97, 1.0) * grad2 * vert2, fillM2);
        }
    }
    if (u_ring.w > 0.0 && p.x < 500.0) {
        vec2 q = p - vec2((u_lines[0].x + u_lines[0].y) * 0.5, u_lines[0].z);
        vec2 a = abs(q);
        if (length(p - u_ring.xy) < 17.0) uv = p - u_ring.xy + vec2(22.0, 62.0);
        float crosshair = max(box(a - vec2(46.0, 0.0), vec2(25.0, 1.35)),
                              box(a - vec2(0.0, 51.0), vec2(1.25, 19.0)));
        col = mix(col, u_line, crosshair * u_lines[0].w);
        if (a.x < 15.0 && a.y < 23.0 && u_fade.x < 1.5) {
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
` : ''}${right ? `    if (u_setup.x >= 0.0 && p.x > ${f(SU.x - SU.pitch)} && p.y > ${f(SU.top)} && p.y < ${f(SU.top + 4 * SU.rowH)}) {
        vec2 q = p - vec2(${f(SU.x)}, ${f(SU.top)});
        float row = floor(q.y / ${f(SU.rowH)});
        float y = mod(q.y, ${f(SU.rowH)}) - ${f(SU.barY)};
        if (abs(p.x - ${f(SU.iconX)}) < 19.0 && p.y > ${f(SU.top + 17)}) uv = p - vec2(${f(SU.iconX - 85)}, ${f(SU.top - 21)});
        if (u_mSetup > 0.5 && row > 0.5 && uv.x > 0.0) uv.x += 60.0;
        float level = row < 0.5 ? u_setup.x : row < 1.5 ? u_setup.y : row < 2.5 ? u_setup.z : u_setup.w;
        float bx = q.x + y + 4.0;
        float idx = floor(bx / ${f(SU.pitch)});
        if (idx >= 0.0 && idx < (row > (u_mSetup > 0.5 ? 1.5 : 2.5) ? 2.0 : 3.0)) {
            vec3 c = level < 0.5 ? u_line * 0.25 : u_line * 0.88;
            if (abs(idx + 1.0 - level) < 0.5) c = (u_mSetup > 0.5 || row < 1.5) ? vec3(1.0, 0.24, 0.25) : vec3(1.0);
            // the bar's own x from idx (not mod(): at a cell's edge the two can disagree by a whole pitch and light a stray pixel)
            col = mix(col, c, box(vec2(bx - idx * ${f(SU.pitch)} - ${f(SU.bar / 2)}, y), vec2(${f(SU.bar / 2)}, ${f(SU.barH)})));
        }
    } else if (u_setup.x < 0.0 && p.x > 1380.0) {
        for (int i = 1; i < 3; i++) {
            vec4 l = u_lines[i];
            col = mix(col, u_line, l.w * box(p - vec2((l.x + l.y) * 0.5, l.z), vec2((l.y - l.x) * 0.5, 0.85)));
        }
        if (u_bcIcons > 0.5) {
            if (abs(p.x - 1468.0) < 13.0 && abs(p.y - 435.0) < 11.0) { uv = p - vec2(1468.0, 435.0) + vec2(92.0, 19.0); paint = vec3(0.76, 0.79, 0.84); }
            if (abs(p.x - 1468.0) < 12.0 && abs(p.y - 483.0) < 13.0) { uv = p - vec2(1468.0, 483.0) + vec2(118.0, 19.0); paint = vec3(0.76, 0.79, 0.84); }
        }
    }
` : ''}${left ? `    // the range's pump in the bottom row (a panel place: the atlas's pump, and an arrow), beside the range figures
    vec2 rq = pp - vec2(${f(PUMP[0])}, ${f(PUMP[1])});
    if (rq.x > -1.0 && rq.x < 24.0 && rq.y > -1.0 && rq.y < 27.0) { uv = rq * ${f(1.08 / 0.96)} + vec2(74.0, 223.0); paint = vec3(0.98); }
    float arrow = edge(max(max(${f(PUMP[0] - 11)} - pp.x, pp.x - ${f(PUMP[0] - 3)}), abs(pp.y - ${f(PUMP[1] + 16)}) - (${f(PUMP[0] - 3)} - pp.x) * 0.625));
    arrow = max(arrow, box(pp - vec2(${f(PUMP[0] - 12.5)}, ${f(PUMP[1] + 16)}), vec2(2.5, 1.5)));
    col = mix(col, vec3(0.98), arrow);
    // M Track's own speed-limit sign, where the M cluster has it: a white disc in a red ring (the figure is a text layer);
    // u_sign: its size (1 its own) and its glow while it changes
    float sr = length(pp - vec2(${f(LS.cx)}, ${f(LS.cy)}));
    if (u_msg.w > 0.5 && sr < ${f(LS.r * 1.1 + LS.halo)}) {
        float halo = max(0.0, 1.0 - max(0.0, sr - ${f(LS.r)} * u_sign.x) / ${f(LS.halo)});
        col += vec3(1.0, 0.55, 0.50) * 0.6 * u_sign.y * halo * halo;
        col = mix(col, vec3(0.96), edge(sr - ${f(LS.r)} * u_sign.x));
        col = mix(col, vec3(0.86, 0.06, 0.08), edge(abs(sr - ${f(LS.r * (LS.ring[0] + LS.ring[1]) / 2)} * u_sign.x) - ${f(LS.r * (LS.ring[1] - LS.ring[0]) / 2)} * u_sign.x) * step(0.05, u_sign.x));
    }
` : ''}${centre ? `    // The message bar, as the M cluster's (u_msg: x 1 shown, 2 BMW's own door picture through its windows instead, 3 the same
    // with M Track's notice, 4 the notice alone, no window, 5 BMW's own bar alone, through a window along its lip;
    // y the open doors as bits 1 FL 2 FR 4 RL 8 RR, z the warning triangle 1 white 2 amber 3 red, w M Track's own
    // speed-limit sign): a line between the brackets' "0"s whose ends turn down and fade, the triangle above its right
    // end, the car with its open doors under it in the bottom row.
    // Style 3 retains the KOMBI car, but draws the notice here. The other styles keep their existing bar.
    if (u_mBadge > 0.5 && abs(pp.x - 960.0) < 64.0 && abs(pp.y - 102.0) < 28.0) {
        float H = 24.0;
        float u = (pp.x - 960.0) / H, v = (pp.y - 102.0) / H, y01 = v + 0.5;
        float aa = 0.65 / H, aaS = aa * 1.24;
        float hy = smoothstep(-0.5 - aa, -0.5 + aa, v) * (1.0 - smoothstep(0.5 - aa, 0.5 + aa, v));
        float sl = 0.74, wS = 0.44, wV = 0.36, ws = 0.37, g = 0.035, um = 0.31;
        float stepM = sl + wS - wV;
        float sx = u + sl * y01;
        float sL = um - g - 3.0 * ws, sR = um - g;
        float b1 = um - g - 2.0 * ws, b2 = um - g - ws;
        vec2 gS = max(vec2(max(sL - sx, sx - sR), abs(v) - 0.5), 0.0);
        float glowS = exp(-dot(gS, gS) * 14.0) * 0.22;
        vec3 sGlowCol = mix(vec3(0.14, 0.64, 0.96), vec3(0.92, 0.14, 0.18), smoothstep(sL, sR, sx));
        vec2 gM = max(vec2(max(um - sx, u - (um + stepM + wS)), abs(v) - 0.5), 0.0);
        float glowM = exp(-dot(gM, gM) * 11.0) * 0.24;
        col += sGlowCol * glowS + vec3(0.76, 0.80, 0.88) * glowM;
        float sMask = smoothstep(sL - aaS, sL + aaS, sx) * (1.0 - smoothstep(sR - aaS, sR + aaS, sx)) * hy;
        vec3 sCol = mix(vec3(0.14, 0.66, 0.96), vec3(0.09, 0.23, 0.62), smoothstep(b1 - aaS * 0.45, b1 + aaS * 0.45, sx));
        sCol = mix(sCol, vec3(0.92, 0.12, 0.16), smoothstep(b2 - aaS * 0.45, b2 + aaS * 0.45, sx));
        float sheen = 0.80 + 0.28 * exp(-pow((y01 - 0.28) / 0.32, 2.0)) + 0.08 * (1.0 - smoothstep(0.0, 0.18, y01));
        col = mix(col, min(sCol * sheen, vec3(1.0)), sMask);
        float m1 = smoothstep(um - aaS, um + aaS, sx) * (1.0 - smoothstep(um + wS - aaS, um + wS + aaS, sx));
        float m2 = smoothstep(um + wS - wV - aa, um + wS - wV + aa, u) * (1.0 - smoothstep(um + wS - aa, um + wS + aa, u));
        float m3 = smoothstep(um + stepM - aaS, um + stepM + aaS, sx) * (1.0 - smoothstep(um + stepM + wS - aaS, um + stepM + wS + aaS, sx));
        float m4 = smoothstep(um + stepM + wS - wV - aa, um + stepM + wS - wV + aa, u) * (1.0 - smoothstep(um + stepM + wS - aa, um + stepM + wS + aa, u));
        float mMask = max(max(m1, m2), max(m3, m4)) * hy;
        float mChrome = mix(0.96, 0.66, smoothstep(0.18, 0.76, y01)) + 0.22 * exp(-pow((y01 - 0.22) / 0.22, 2.0)) + 0.14 * smoothstep(0.76, 1.0, y01);
        col = mix(col, min(vec3(0.88, 0.91, 0.96) * mChrome, vec3(1.0)), mMask);
    }
    bool notice = u_msg.x > 2.5, bmwBar = u_msg.x > 4.5;
    vec2 mq = vec2(abs(pp.x - ${f(MS.cx)}), pp.y - ${f(MS.y)});
    float noticeMark = 0.0, noticeTri = bmwBar ? ${f(DW.bar.triY)} : ${f(DN.tri[1])};
    if (u_msg.x > 0.5 || u_msg.z > 0.5) {
        if (notice && !bmwBar && pp.y >= ${f(DN.top)} && mq.x < ${f(DW.bottom.w / 2)}) {
            // Shallow curved shoulders, chrome lip, dark seam, then a soft graphite face.
            float xBar = abs(pp.x - ${f(DN.cx)});
            float shoulder = max(0.0, xBar - ${f(DN.half - 49)});
            float depth = pp.y - ${f(DN.lip)} - 0.0085 * shoulder * shoulder;
            float side = 1.0 - smoothstep(${f(DN.half - 16)}, ${f(DN.half)}, xBar);
            float sheen = 0.32 * (1.0 - smoothstep(4.0, 132.0, depth));
            sheen += 0.13 * (1.0 - smoothstep(0.0, 75.0, depth)) * (1.0 - smoothstep(25.0, 245.0, xBar));
            col += vec3(0.95, 0.94, 1.04) * sheen * side * smoothstep(3.0, 7.0, depth);
            float rim = edge(abs(depth) - 2.9) * (1.0 - smoothstep(0.0, 23.0, shoulder - 26.0));
            col = mix(col, vec3(1.0, 0.99, 0.96) - vec3(0.08 * depth), rim);
            // The caption is baked into the panel sheet with a heavier weight than the readouts.
            vec2 label = pp - vec2(${f(DN.cx)}, ${f(DN.baseline)});
            if (abs(label.x) < 84.0 && label.y > -35.0 && label.y < 14.0) {
                uv = vec2(96.0, 301.0) + label * vec2(1.12, 1.0);
                paint = vec3(1.0);
            }
        }
        if (mq.x < ${f(DW.bottom.w / 2)} && pp.y > (notice ? noticeTri - 21.0 : ${f(MS.y - 52)})) {
            bool compact = abs(u_msg.x - 1.0) < 0.5 && mq.x < ${f(MS.half + 2)};
            if (compact) {
                float ex = mq.x - ${f(MS.half - MS.r)};
                float ld = ex > 0.0 ? abs(length(vec2(ex, mq.y - ${f(MS.r)})) - ${f(MS.r)}) + step(${f(MS.r)}, mq.y) * 9.0 : abs(mq.y);
                col = mix(col, u_line, edge(ld - 1.5) * (1.0 - smoothstep(${f(MS.r * 0.35)}, ${f(MS.r)}, mq.y) * step(0.0, ex)));
                // the plate under the line: a faint sheen fading down
                col += vec3(0.055, 0.060, 0.070) * step(1.0, mq.y) * (1.0 - smoothstep(1.0, 20.0, mq.y)) * (1.0 - smoothstep(${f(MS.half - 60)}, ${f(MS.half - MS.r)}, mq.x));
            }
            if (notice || compact) {
                vec2 c = pp - (notice ? vec2(${f(DN.icon[0])}, ${f(DN.icon[1])}) : vec2(${f(MS.icon[0])}, ${f(MS.icon[1])}));
                if (u_msg.y > 0.5 && abs(c.x) < 26.0 && abs(c.y) < 28.0) {
                    if (abs(c.x) < 14.5) { uv = c + (notice ? vec2(175.0, 70.0) : vec2(26.0, 196.0)); paint = notice ? vec3(1.0) : vec3(0.90, 0.91, 0.93); }
                    // an open door: a stroke from its hinge out and back (the front doors above the middle, the rear below)
                    float front = step(c.y, 0.0), sx = sign(c.x);
                    float bit = sx < 0.0 ? mix(4.0, 1.0, front) : mix(8.0, 2.0, front);
                    vec2 pa = c - vec2(sx * 12.5, mix(2.0, -11.5, front)), dv = vec2(sx * 10.0, 8.5);
                    float seg = length(pa - dv * clamp(dot(pa, dv) / dot(dv, dv), 0.0, 1.0));
                    col = mix(col, vec3(0.95), edge(seg - (notice ? 2.5 : 1.25)) * mod(floor(u_msg.y / bit), 2.0));
                }
            }
            if (u_msg.z > 0.5) {
                vec2 t = notice ? (pp - vec2(${f(DN.tri[0])}, noticeTri)) / 1.77
                                : (pp - vec2(${f(MS.tri[0])}, ${f(MS.tri[1])})) / ${f(MS.triK)};
                float td = max(t.y - 10.0, abs(t.x) * 0.866 - (t.y + 12.0) * 0.5);
                float mark = max(edge(abs(td + 1.5) - 1.0), max(box(t - vec2(0.0, -0.5), vec2(1.1, 4.0)), box(t - vec2(0.0, 6.0), vec2(1.1, 1.1))) * step(td, -3.0));
                if (notice) {
                    // Round the three corners and separate the dot from the exclamation stroke.
                    vec2 q = vec2(abs(t.x), t.y);
                    vec2 slope = vec2(10.0, 17.5);
                    vec2 v = q - vec2(0.0, -9.5);
                    float slant = length(v - slope * clamp(dot(v, slope) / dot(slope, slope), 0.0, 1.0));
                    float base = length(q - vec2(min(q.x, 10.0), 8.0));
                    noticeMark = max(edge(min(slant, base) - 1.05), max(box(t + vec2(0.0, 1.0), vec2(1.05, 3.0)), edge(length(t - vec2(0.0, 4.3)) - 1.2)));
                }
                vec3 warning = u_msg.z > 2.5 ? vec3(1.0, 0.20, 0.15) : (u_msg.z > 1.5 ? vec3(1.0, 0.72, 0.10) : (notice ? vec3(1.0) : u_line));
                // (over BMW's window only the strokes are opaque: their edge is in the alpha)
                col = mix(col, warning, notice ? (u_msg.x > 3.5 ? noticeMark : step(0.0001, noticeMark)) : mark * step(td, 0.5));
            }
        }
        col = mix(col, paint, texture2D(u_panel, uv / vec2(192.0, 320.0)).r);
    }
` : `    col = mix(col, paint, texture2D(u_panel, uv / vec2(192.0, 320.0)).r);
`}    // BMW's gear letter, the car's own badge, BMW's AUTO H and (P) show through (M Track draws none of them)
    float a = win(pp, u_gearWin, 0.0) * win(pp, u_badgeWin, u_fade.y);
${right ? `    a *= win(pp, u_holdWin, u_fade.z) * win(pp, u_parkWin, u_fade.w);
` : ''}${left ? `    // and, where u_fade.x says so (1: the sign, 2: LIM ASSIST, 3: both), BMW's recognized speed-limit sign through a
    // round window and its LIM ASSIST symbol through one in the tyre block
    if (mod(u_fade.x, 2.0) > 0.5) a *= smoothstep(${f(SG.r - SG.fade)}, ${f(SG.r)}, length(pp - vec2(${f(SG.cx)}, ${f(SG.cy)})));
    if (u_fade.x > 1.5) a *= win(pp, vec4(${f(LM.x)}, ${f(LM.y)}, ${f(LM.w)}, ${f(LM.h)}), ${f(LM.fade)});
    // BMW's lane symbol, always
    a *= win(pp, vec4(${f(LN.x)}, ${f(LN.y)}, ${f(LN.w)}, ${f(LN.h)}), ${f(LN.fade)});
` : ''}${centre ? `    // BMW's own door picture (the car in 3D, the seat-belt overview, its message bar) through two windows while a door is open
    if (u_msg.x > 1.5 && u_msg.x < 3.5) a *= win(pp, vec4(${f(DW.top.x)}, ${f(DW.top.y)}, ${f(DW.top.w)}, ${f(DW.top.h)}), ${f(DW.fade)}) * win(pp, vec4(${f(DW.bottom.x)}, ${f(DW.bottom.y)}, ${f(DW.bottom.w)}, ${f(DW.bottom.h)}), ${f(DW.fade)});
    // the picture has had its time (5): BMW's bar stays, from its lip's upper edge down, whose ends slope
    if (bmwBar) {
        float s = max(0.0, abs(pp.x - ${f(DW.bar.cx)}) - ${f(DW.bar.half)}), bend = min(s, 35.0);
        a *= max(win(pp, vec4(${f(DW.bottom.x)}, ${f(DW.bottom.y)}, ${f(DW.bottom.w)}, ${f(DW.bottom.h)}), ${f(DW.fade)}), 1.0 - smoothstep(-1.5, 0.5, pp.y - ${f(DW.bar.y)} - 0.0085 * bend * bend - 0.6 * (s - bend)));
    }
    // Cover BMW's original notice, even when the rest of the bottom row belongs to BMW.
    // Above the lip only the triangle strokes are opaque. Keep the rest of the BMW window open.
    if (notice && mq.x < ${f(DW.bottom.w / 2)}) a = max(a, bmwBar ? noticeMark : max(noticeMark, smoothstep(${f(DN.top - 3)}, ${f(DN.top)}, pp.y)));
    // BMW's own bottom row (setting): open, but for M Track's message while one shows
    bool keepBar = notice ? (!bmwBar && pp.x >= 675.0 && pp.x <= 1226.0) : (abs(u_msg.x - 1.0) < 0.5 && mq.x <= ${f(MS.half)});
` : ''}    if (u_strip < 0.5 && pp.y >= ${f(C.CAR.stripY)}${centre ? ' && !keepBar' : ''}) a = 0.0;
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
 * mt_geom.bracketFit). A dark glass band between a bright outer and a faint inner contour; the warning and red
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
    float k = inversesqrt(1.0 + slope * slope);
    float dO = (p.x - xo) * k, dI = (p.x - xi) * k;
    float art = texture2D(u_sheet, v_uv).r * u_style.z;
    // most of the layer lies beside the band: numerals and nothing else
    if (dO < -4.0 || dI > 4.0) { gl_FragColor = vec4(u_num * art / max(art, 0.001) * u_bright, art * u_alive); return; }
    vec3 c3 = mix(vec3(${f(fit.lo[0])}, ${f(fit.lo[1])}, ${f(fit.lo[2])}), vec3(${f(fit.up[0])}, ${f(fit.up[1])}, ${f(fit.up[2])}), up);
    float poly = tt * (c3.x + tt * (c3.y + tt * c3.z));
    float s = ${f(fit.sBend)} + mix(-poly, poly, up);
    float inY = smoothstep(${f(B.top - 0.5)}, ${f(B.top + 0.5)}, p.y) * (1.0 - smoothstep(${f(B.bottom - 0.5)}, ${f(B.bottom + 0.5)}, p.y));
    float body = smoothstep(-0.5, 0.5, dO) * (1.0 - smoothstep(-0.5, 0.5, dI)) * inY;
    float q = clamp((p.x - xo) / w, 0.0, 1.0);
    float has = step(0.0, u_rpm);
    // Brushed glass in a double rail. The middle of the bend catches the light.
    float fold = 1.0 - smoothstep(0.20, 0.62, tt);
    float rim = (1.0 - smoothstep(6.0, 25.0, dO)) + smoothstep(-16.0, 0.0, dI);
    vec3 band = u_unlit * vec3(1.12, 1.15, 1.20) + u_silver * (0.18 * rim + 0.075 * fold);
    float under = p.y - u_ptr.x;
    float trail = u_style.x > 1.5 ? 1.0 : (u_style.x > 0.5 ? exp(-max(under, 0.0) / 96.0) : 0.0);
    vec2 grid = abs(fract((p - vec2(0.0, u_ptr.x)) / 7.0) - 0.5);
    float mesh = smoothstep(0.32, 0.49, max(grid.x, grid.y));
    float below = has * smoothstep(2.5, 6.5, under) * trail;
    vec3 baseTint = mix(u_litLow, u_lit, 0.35 + rim * 0.4);
    vec3 redFill = mix(baseTint * 0.10, vec3(0.68, 0.02, 0.05) + vec3(0.30, 0.02, 0.04) * mesh, 0.94);
    band = mix(band, redFill * (1.12 - 0.45 * q), below * 0.94);
    if (s > u_zone.z && s > u_rpm) band = mix(band, u_warn * 0.58, step(0.5, fract((p.x + p.y) / 9.0)));
    float zs = smoothstep(u_zone.x - 0.002, u_zone.x + 0.002, s);
    vec3 zc = mix(u_warn, u_red, smoothstep(u_zone.y - 0.004, u_zone.y + 0.004, s));
    band = mix(band, zc, 0.22 * zs * (1.0 - smoothstep(7.0, 22.0, dO)));
    vec4 acc = vec4(band * body, body);
    float rail = (1.0 - smoothstep(1.5, 2.4, abs(dO - 1.0))) * inY;
    float slit = (1.0 - smoothstep(2.0, 3.0, abs(dO - 5.5))) * inY;
    float bevel = (1.0 - smoothstep(0.7, 1.6, abs(dO - 9.5))) * inY;
    acc = over(acc, vec3(0.006, 0.01, 0.025), slit);
    acc = over(acc, u_num, rail);
    acc = over(acc, u_silver * 0.68, bevel);
    acc = over(acc, zc, zs * (1.0 - smoothstep(2.0, 3.0, abs(dO - 10.5))) * inY);
    acc = over(acc, u_silver * (0.83 + 0.33 * fold), (1.0 - smoothstep(0.65, 1.65, abs(dI))) * inY);
    // The silver shoes at both ends extend a few pixels past the scale.
    float endY = max(p.y - ${f(B.bottom)}, ${f(B.top)} - p.y);
    float cap = clamp(endY / 14.0, 0.0, 1.0);
    float shoe = max(max(-dO + 8.0 * cap * cap, dI), max(-endY, endY - 14.0));
    acc = over(acc, mix(vec3(0.12, 0.11, 0.18), u_silver, smoothstep(-2.2, -0.5, shoe)), (1.0 - smoothstep(-0.5, 0.5, shoe)) * (1.0 - cap * 0.72));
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

/**
 * Shift lights: slanted segments on a gentle curve, lit from the outside in; at the shift point all red. The lit ones of a
 * side stand side by side, so they share one halo: it falls off around the whole row of them, in the colour of the nearest.
 */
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
    vec3 hot = u_mono > 0.5 ? u_white : (t < 0.5 ? u_c1 : (t < 0.85 ? u_c2 : u_red));
    if (u_flash.x > 0.5) { hot = u_red; lit = u_flash.y; }
    float vy = (p.y - (yc - ${f(S.h / 2)})) / ${f(S.h)};
    vec3 lamp = mix(hot * mix(1.18, 0.86, vy), min(hot * 1.15 + 0.12, 1.0), (1.0 - abs(vy * 2.0 - 1.0)) * 0.7);     // brightest along its middle
    vec3 col = mix(u_unlit * mix(1.5, 0.8, vy), lamp, lit);
    body *= max(lit, u_ghost);
    // the halo: the distance to the row of lit ones (a new one's part of it grows with its light)
    float on = u_flash.x > 0.5 ? u_flash.y : min(u_lit, 1.0), from = u_flash.x > 0.5 ? 0.0 : (${f(S.perSide)} - u_lit) * ${f(pitch)};
    float ds = dx + ${f(S.slant)} * clamp((yc - p.y) / ${f(S.h / 2)}, -1.0, 1.0);
    vec2 off = max(vec2(max(from - ds, ds - ${f(S.perSide * pitch - S.segGap)}), abs(p.y - yc) - ${f(S.h / 2)}), 0.0);
    float glow = max(1.0 - length(off) / ${f(S.glow.reach)}, 0.0), tg = (${f(S.perSide - 0.5)} - ds / ${f(pitch)}) / ${f(S.perSide - 1)};
    glow *= glow * on * ${f(S.glow.on)} * (1.0 - body);
    vec3 halo = u_mono > 0.5 ? u_white : mix(mix(u_c1, u_c2, smoothstep(0.45, 0.6, tg)), u_red, smoothstep(0.82, 0.94, tg));
    if (u_flash.x > 0.5) halo = u_red;
    float a = clamp(body + glow, 0.0, 1.0);
    vec3 sum = col * body + halo * glow;
    gl_FragColor = vec4(sum / max(a, 0.001) * u_bright, a * u_alive);
}
`;
}

/**
 * The top half of each sheet carries the print (and, under GAUGE.glow.level, the soft light inside the scale); the
 * lower half the fill, shown on the live needle's empty side. The oil gauge is folded into the fuel dial's frame for
 * all maths except the text.
 */
function gauge() {
    const stripY = G.toDesign(G.zoomOf('left'), 0, C.CAR.stripY)[1];   // BMW's bottom row, in the dials' design coordinates
    const gc = C.GAUGE, N = gc.needle, foot = gc.line.lower[gc.line.lower.length - 1], R = gc.returns.bottom;
    const fall = (foot[1] - R[1]) / (R[0] - foot[0]);
    const vec = (a) => 'vec' + a.length + '(' + a.map(f).join(', ') + ')';
    const tick = (t) => 'tick(p, ' + vec(t[0].concat(t[1])) + ', lit)';
    const T = gc.ticks;
    return HEAD + OVER + `
uniform float u_side;
uniform float u_value;
uniform vec4 u_ptr;
uniform vec4 u_edge;
uniform vec4 u_foot;
uniform vec2 u_span;
uniform vec4 u_zone;
uniform float u_strip;
uniform vec3 u_lit;
uniform vec3 u_warn;
uniform vec3 u_red;
uniform vec3 u_cold;
uniform vec3 u_silver;
uniform vec3 u_num;
uniform sampler2D u_sheet;
/* a free tick from t.xy to t.zw; the fill covers all but its outer end */
float tick(vec2 p, vec4 t, float lit) {
    vec2 d = t.zw - t.xy;
    float k = clamp(dot(p - t.xy, d) / dot(d, d), 0.0, mix(1.0, 0.22, lit));
    return clamp(${f(T.w / 2 + 0.5)} - length(p - t.xy - k * d), 0.0, 1.0);
}
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    if (u_side > 0.0) p.x = 1920.0 - p.x;
    float oil = step(0.0, u_side);
    vec2 uv = vec2(v_uv.x, v_uv.y * 0.5);
    float ink = texture2D(u_sheet, uv).r;
    float sweep = texture2D(u_sheet, uv + vec2(0.0, 0.5)).r;
    vec4 acc = vec4(0.0);

    // the scale's coloured ends by their place: red reserve, or the oil dial's blue and red
    vec3 red = vec3(u_red.r * 0.95, u_red.g * 0.9, u_red.b * 1.6);
    float low = step(mix(${f(gc.ends.fuel.bottomX)}, ${f(gc.ends.oil.bottomX)}, oil), p.x) * step(${f(foot[1] - 11)} - max(p.x - ${f(foot[0])}, 0.0) * ${f(fall)}, p.y);
    float high = oil * step(p.y, ${f(gc.ends.oil.topY)}) * step(p.x, 155.0);
    vec3 printCol = mix(u_num, mix(red, u_cold, oil), low);
    printCol = mix(printCol, red, high);
    // the symbol outside the scale: the pump amber in reserve, COLD only while the oil is cold
    if (p.y > 590.0 && p.x < 147.0 + 0.8 * (p.y - 590.0)) {
        printCol = u_zone.w > 0.5 ? u_warn : u_num * 0.86;
        // oil COLD label removed
    }

    vec2 d = p - u_ptr.xy;
    // the needle in its fold's frame: along it, and across toward empty; its edges run straight to either side of the fold,
    // which is a little round
    float along = dot(d, u_ptr.zw);
    float side = dot(d, vec2(-u_ptr.w, u_ptr.z));
    float fold = sqrt(along * along + 9.0), out_ = 0.5 * (fold - along), in_ = 0.5 * (fold + along);
    float upper = u_edge.x * out_ + u_edge.w * in_ - u_edge.z;
    float lower = u_edge.y * out_ - u_edge.w * in_ + u_edge.z;
    float lit = u_value < 0.0 ? 0.0 : smoothstep(-0.7, 0.7, side - lower - ${f(N.gap)}) * smoothstep(0.0, 0.04, u_value);

    // the free ticks: under the fill
    float marks = mix(max(${tick(T.fuel[0])}, ${tick(T.fuel[1])}), max(${tick(T.oil[0])}, ${tick(T.oil[1])}), oil);
    acc = over(acc, u_num, marks);
    acc = over(acc, red, ${tick(T.fuel[2])} * (1.0 - oil));

    if (u_value >= 0.0 && p.y < ${f(stripY)}) {
        // grey, as BMW's; amber in reserve and with hot oil, red from critical (u_zone: cold, hot, critical, reserve)
        vec3 fill = mix(u_silver, u_lit, 0.5) * 0.86;
        if (u_zone.w > 0.5) fill = u_warn;
        if (oil > 0.5 && u_value >= u_zone.y) fill = u_value >= u_zone.z ? u_red : u_warn;
        // the fill's edge line (the sheet's level above the body's) is light, the body dimmer
        float rim = smoothstep(${f(gc.body + 0.02)}, ${f(gc.body + 0.3)}, sweep);
        acc = over(acc, mix(fill, mix(u_num, fill, 0.2) * 0.92, rim), mix(sweep * ${f(0.65 / gc.body)}, sweep, rim) * lit);
        // the needle: its foot cut along the scale, the piece up to the fold brighter and more orange than the rest, which
        // fades out toward the tip; at the low end its underside shows, darker and gone sooner
        float progress = clamp((along + u_span.x) / u_span.y, 0.0, 1.0);
        float blade = clamp(side - upper + 0.5, 0.0, 1.0) * clamp(lower - side + 0.5, 0.0, 1.0) * clamp(dot(d, u_foot.xy) + u_foot.z + 0.5, 0.0, 1.0);
        float under = u_foot.w * clamp(1.15 - out_ / u_span.x, 0.0, 1.0);
        under = clamp(side - lower + under + 0.5, 0.0, 1.0) * step(0.05, under);
        blade *= 1.0 - smoothstep(mix(${f(N.solid)}, 0.2, under), mix(1.0, 0.85, under), progress);
        vec3 bar = mix(vec3(u_red.r, u_red.g + 0.07, u_red.b + 0.03), vec3(u_red.r * 0.94, u_red.g + 0.02, u_red.b + 0.02), smoothstep(-9.0, 9.0, along));
        acc = over(acc, bar * mix(1.0, 0.6, under), blade);
    }
    // the soft light inside the scale is the sheet's level under the print's; the fill covers it
    float soft = (1.0 - low) * (1.0 - high) * step(480.0, p.y) * (1.0 - smoothstep(${f(gc.glow.level + 0.02)}, ${f(gc.glow.level + 0.2)}, ink));
    ink *= 1.0 - soft * (u_value < 0.0 ? 0.0 : max(lit, smoothstep(-16.0, 0.0, side)));
    float visible = u_strip > 0.5 || p.y < ${f(stripY)} ? 1.0 : 0.0;
    acc = over(acc, mix(printCol, u_silver, soft), ink * visible);
    gl_FragColor = vec4(acc.rgb / max(acc.a, 0.001) * u_bright, clamp(acc.a, 0.0, 1.0) * u_alive);
}
`;
}

/**
 * A symbol in one colour from its own sheet, which holds two of them, one above the other (u_row 0: LIM ASSIST, 1: the cruise
 * control's); under u_col.w of its height only when there is that part (u_part: ASSIST).
 */
function symbol() {
    return HEAD + `
uniform vec4 u_col;
uniform float u_part;
uniform float u_row;
uniform sampler2D u_sheet;
void main() {
    float a = texture2D(u_sheet, vec2(v_uv.x, (v_uv.y + u_row) * 0.5)).r;
    if (v_uv.y > u_col.w) a *= u_part;
    gl_FragColor = vec4(u_col.rgb * u_bright, a * u_alive);
}
`;
}

/**
 * The active cruise control in the tyre block's place (PANELS.acc): the distance to the car ahead as a dark surface in
 * perspective with u_col.w bright bars on it (a fraction: the last one still growing), and the car itself from its picture over
 * them, at u_car 0 farther ahead and not yet there. The bars glow: brightest along their middle, their light on the surface
 * around them, on the car's bumper and just outside. u_move: how far the surface has opened (0..1), where the light that runs up
 * the bars is (px below the surface's top edge; far away: none), how strong the glow is.
 */
function acc() {
    const A = C.PANELS.acc, B = A.bars, Q = A.glow, w = art.w, h = art.h, side = 1 / Math.sqrt(1 + A.slope * A.slope), foot = A.car[1] + h;
    return HEAD + OVER + `
uniform vec4 u_col;
uniform float u_car;
uniform vec3 u_move;
uniform sampler2D u_sheet;
float edge(float d) { return 1.0 - smoothstep(-0.55, 0.55, d); }
float light(float d) { float t = max(1.0 - abs(d) / ${f(A.light.half)}, 0.0); return t * t * (3.0 - 2.0 * t); }
void main() {
    vec2 p = u_rect.xy + v_uv * u_rect.zw;
    float y = p.y - ${f(A.top)};
    float dx = (abs(p.x - ${f(A.cx)}) - ${f(A.half)} - y * ${f(A.slope)}) * ${f(side)};     // from the surface's side, square to it
    float n = max(u_col.w, 1.0);
    float len = (${f(B.lead + B.tail - B.gap)} + n * ${f(B.h + B.gap)} + n * (n - 1.0) * ${f(B.grow / 2)}) * u_move.x;
    float end = len - ${f(B.tail)};                                                       // the bars' lower end
    float lit = min(u_col.w, 1.0) * u_move.x * u_move.z, run = light(y - u_move.y);
    float nigh = max(1.0 - length(max(vec2(dx + ${f(B.inset)}, max(${f(B.lead)} - y, y - end)), 0.0)) / ${f(Q.reach[0])}, 0.0);
    float glow = nigh * nigh * lit, past = max(1.0 - length(max(vec2(dx, max(-y, y - len)), 0.0)) / ${f(Q.reach[1])}, 0.0);
    vec4 acc = over(vec4(0.0), u_col.rgb, past * past * lit * ${f(Q.off)});
    acc = over(acc, u_col.rgb * (${f(A.surface)} + glow * ${f(Q.on)} + run * 0.10), edge(max(max(-y, y - len), dx)) * u_move.x);
    float at = ${f(B.lead)};
    for (int i = 0; i < ${B.max}; i++) {
        float tall = ${f(B.h)} + float(i) * ${f(B.grow)}, v = (y - at) / tall * 2.0 - 1.0;
        vec3 col = mix(u_col.rgb, min(u_col.rgb * 1.2 + 0.12, 1.0), (1.0 - v * v) * u_move.z);       // brightest along its middle
        col = mix(col, vec3(1.0), run * ${f(A.light.white)});
        acc = over(acc, col, clamp((u_col.w - float(i)) * 3.0, 0.0, 1.0) * edge(max(max(max(at - y, y - at - tall), y - end), dx + ${f(B.inset)})));
        at += tall + ${f(B.gap)};
    }
    float away = 1.0 - u_car;
    vec2 q = (p - vec2(${f(A.cx)}, ${f(foot)} - away * 7.0)) / (vec2(${f(w)}, ${f(h)}) * (1.0 - away * 0.22)) + vec2(0.5, 1.0);
    vec4 car = texture2D(u_sheet, clamp(q, 0.0, 1.0));
    car.rgb += u_col.rgb * smoothstep(0.72, 1.0, q.y) * lit * (0.12 + 0.30 * light(u_move.y));      // the bars' light on it
    acc = over(acc, min(car.rgb, vec3(1.0)), car.a * u_car * step(max(abs(q.x - 0.5), abs(q.y - 0.5)), 0.5));
    gl_FragColor = vec4(acc.rgb / max(acc.a, 0.001) * u_bright, clamp(acc.a, 0.0, 1.0) * u_alive);
}
`;
}

/**
 * The parked test pattern (Diagnostics): a 40 px grid, brighter every 200 px, the panel's edge, the hood line
 * as measured on an X3 (amber), BMW's bottom strip, gear window and seat-belt light (red), the car's badge window
 * and BMW's Auto Hold and parking-brake windows (cyan), the centre cross. The windows come as uniforms, where the
 * theme has them now (the badge-position settings move its box); the speed-limit sign's round window, LIM
 * ASSIST's box and the lane symbol's are outlined at their fixed places. Photograph it on the car to check where the
 * glass clips the panel and that BMW's badge, AUTO H and (P) sit in their boxes.
 */
function testPattern() {
    const H = C.CAR.hood;
    // the hood line as straight pieces between the measured points
    let hood = '';
    for (let i = 1; i < H.length; i++) {
        const a = H[i - 1], b = H[i];
        hood += `    if (p.x >= ${f(a[0])} && p.x < ${f(b[0])}) hy = mix(${f(a[1])}, ${f(b[1])}, (p.x - ${f(a[0])}) / ${f(b[0] - a[0])});\n`;
    }
    const bl = C.CAR.belt, SG = C.CAR.signWindow, LM = C.CAR.limWindow, LN = C.CAR.laneWindow, DW = C.CAR.doorWindow;
    return HEAD + `
uniform vec4 u_gearWin;
uniform vec4 u_badgeWin;
uniform vec4 u_holdWin;
uniform vec4 u_parkWin;
/* inside a window (x, y, w, h; w 0: none), a tint; on its edge, 2 px solid */
float box(vec2 p, vec4 r) {
    if (r.z <= 0.0) return 0.0;
    vec2 a = step(r.xy, p) * step(p, r.xy + r.zw);
    vec2 e = min(abs(p - r.xy), abs(p - r.xy - r.zw));
    return a.x * a.y * (min(e.x, e.y) < 2.0 ? 1.0 : 0.45);
}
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
    col = mix(col, vec3(1.0, 0.2, 0.2), box(p, u_gearWin) * 0.6);
    vec2 bm = step(vec2(${f(bl[0])}, ${f(bl[1])}), p) * step(p, vec2(${f(bl[2])}, ${f(bl[3])}));
    col = mix(col, vec3(1.0, 0.2, 0.2), bm.x * bm.y * 0.5);
    col = mix(col, vec3(0.2, 0.85, 1.0), box(p, u_badgeWin));
    col = mix(col, vec3(0.2, 0.85, 1.0), box(p, u_holdWin));
    col = mix(col, vec3(0.2, 0.85, 1.0), box(p, u_parkWin));
    // BMW's speed-limit sign (the round window) and LIM ASSIST (the tyre block's window, when opened in the settings)
    float sd = length(p - vec2(${f(SG.cx)}, ${f(SG.cy)})) - ${f(SG.r)};
    col = mix(col, vec3(0.2, 0.85, 1.0), sd < 0.0 ? (sd > -2.0 ? 1.0 : 0.45) : 0.0);
    col = mix(col, vec3(0.2, 0.85, 1.0), box(p, vec4(${f(LM.x)}, ${f(LM.y)}, ${f(LM.w)}, ${f(LM.h)})) * 0.6);
    col = mix(col, vec3(0.2, 0.85, 1.0), box(p, vec4(${f(LN.x)}, ${f(LN.y)}, ${f(LN.w)}, ${f(LN.h)})));
    // where BMW's door picture shows through while a door is open (two windows, in violet)
    col = mix(col, vec3(0.72, 0.45, 1.0), max(box(p, vec4(${f(DW.top.x)}, ${f(DW.top.y)}, ${f(DW.top.w)}, ${f(DW.top.h)})), box(p, vec4(${f(DW.bottom.x)}, ${f(DW.bottom.y)}, ${f(DW.bottom.w)}, ${f(DW.bottom.h)}))) * 0.5);
    float cross = (1.0 - step(1.5, abs(p.x - 960.0))) + (1.0 - step(1.5, abs(p.y - 360.0)));
    col = mix(col, vec3(0.3, 1.0, 0.4), clamp(cross, 0.0, 1.0));
    gl_FragColor = vec4(col * u_bright, u_alive);
}
`;
}

module.exports = { background, bracket, centre, shift, gauge, symbol, acc, testPattern };
