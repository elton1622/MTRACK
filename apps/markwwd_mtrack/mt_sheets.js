'use strict';
/**
 * mt_sheets.js - the static art each shader colours: drawn once per configuration into R8 coverage sheets
 * (mt_raster.js) and sent to cluster-render as assets. Node 8.
 *
 *   bracketRect(side)                   the rev bracket layer's rect for side -1 (left) / +1 (right)
 *   gaugeRect(side)                     the dial layer's rect (fuel left, oil right)
 *   bracketSheet(side, scale, opts)     the scale's ticks and numerals for that bracket (opts.numerals both|left|off)
 *   gaugeSheet(kind)                    'fuel' or 'oil': fixed artwork above the metallic sweep in a single R8 texture
 */
const C = require('./mt_config');
const G = require('./mt_geom');
const F = require('./mt_fonts');
const { Sheet } = require('./mt_raster');

function mirrorRect(r) { return { x: C.PANEL.w - r.x - r.w, y: r.y, w: r.w, h: r.h }; }
function bracketRect(side) { return side > 0 ? mirrorRect(C.BRACKET.rect) : Object.assign({}, C.BRACKET.rect); }
function gaugeRect(side) { return side > 0 ? mirrorRect(C.GAUGE.rect) : Object.assign({}, C.GAUGE.rect); }

/**
 * Where a scale mark's numeral goes: on the centre's side of the bracket, its near edge `gap` px from the inner
 * contour at the mark, vertically centred on the mark. -> { x (the near edge), y (centre), align, baseline }
 */
function numeralPos(s, side) {
    const B = C.BRACKET, y = G.bracketY(s);
    const xl = G.bracketInnerX(y) + B.numeral.gap;
    return { x: G.mirrorX(xl, side), y, align: side > 0 ? 'right' : 'left', baseline: y + B.numeral.cap / 2 };
}

function bracketSheet(side, scale, opts) {
    const r = bracketRect(side);
    const sh = new Sheet(r.w, r.h, r.x, r.y);
    const B = C.BRACKET;
    const showNum = opts && opts.numerals ? opts.numerals : 'both';
    G.scaleMarks(scale.max).forEach((m) => {
        const y = G.bracketY(m.s), w = G.bracketWidth(y), xo = G.bracketOuterX(y);
        // A broad root on the silver rail and a narrower tip on the glass.
        const x1 = xo + w * (m.major ? B.tick.major : B.tick.minor);
        const h = m.major ? 4.1 : 2.8;
        sh.fill([[xo - 1, y - h], [x1, y - h * 0.55], [x1, y + h * 0.55], [xo - 1, y + h]]
            .map((p) => [G.mirrorX(p[0], side), p[1]]));
        if (m.label !== null && (showNum === 'both' || (showNum === 'left' && side < 0))) {
            const n = numeralPos(m.s, side);
            sh.text(F.track, m.label, n.x, n.baseline, B.numeral.cap, { align: n.align });
        }
    });
    return { rect: r, sheet: sh };
}

/** A fuel pump in strokes, about 22 x 24 px from its top-left (x, y). */
function fuelIcon(sh, x, y, k) {
    k = k || 1;
    const P = (a, b) => [x + a * k, y + b * k];
    sh.poly([P(2, 23), P(2, 3), P(13, 3), P(13, 23)], 2.2 * k);
    sh.line(P(0, 23.5)[0], P(0, 23.5)[1], P(15, 23.5)[0], P(15, 23.5)[1], 2.2 * k);
    sh.fill([P(4.5, 5.5), P(10.5, 5.5), P(10.5, 10.5), P(4.5, 10.5)]);
    sh.poly([P(13, 9), P(18, 12), P(18, 19), P(20.5, 19), P(20.5, 7), P(17, 3.5)], 1.8 * k);
}
/** Oil can with thermometer, handle, spout and drop. */
function oilCan(sh, x, y, scale) {
    const k = scale || 1, pt = (a, b) => [x + a * k, y + b * k];
    const line = (pts, w) => sh.poly(pts.map((p) => pt(p[0], p[1])), w || 1.65);
    line([[8, 11], [8, 18], [25, 18], [34, 9], [38, 10]]);
    line([[8, 16], [1, 10], [3, 7], [9, 11], [18, 11]]);
    line([[25, 11], [34, 9]]);
    line([[14, 11], [14, 7]]);
    line([[10, 7], [17, 7]]);
    line([[22, 2], [22, 14]], 2.2);
    [3, 6, 9].forEach((dy) => line([[22, dy], [25, dy]], 1.25));
    sh.disc(x + 22 * k, y + 14 * k, 2.1);
    sh.fill([pt(38, 13), pt(40, 17), pt(36, 17)]);
    sh.disc(x + 38 * k, y + 17 * k, 1.9);
}

// The second half of the R8 sheet holds a static metallic gradient. Slice the
// measured pointer path on y + x / 2 so even the flat lower return is single-valued.
// Its outer edge is a crisp bright line (GAUGE.rim px, level 1) along the track; the body under it stays at or
// under GAUGE.body, so the shader can tell the line from the body. Thin darker separators cross the body at the
// quarters (GAUGE.sep), along the needle's direction there.
function gaugeSweep(sh, r, side) {
    const Gc = C.GAUGE;
    const seps = Gc.sep.map((s) => ({ p: G.gaugePoint(s, -1), d: G.gaugeDir(s, -1) }));
    const samples = [];
    for (let i = 128; i >= 0; i--) {
        const p = G.gaugePoint(i / 128, -1);
        samples.push({ x: p[0], v: p[1] + p[0] / 2 });
    }
    const limit = samples[samples.length - 1].v;
    let j = 1;
    const clamp = (x) => Math.min(1, Math.max(0, x));
    // At pixel centres 2v = 2y + x + 1.5. Walk every other x on a given diagonal.
    for (let q = Math.ceil(2 * samples[0].v - 1.5); q + 1.5 <= 2 * limit; q++) {
        const v = (q + 1.5) / 2;
        while (v > samples[j].v) j++;
        const a = samples[j - 1], b = samples[j];
        const slope = (b.x - a.x) / (b.v - a.v);
        const x0 = a.x + slope * (v - a.v);
        const norm = Math.hypot(1 - slope / 2, slope);
        const start = 2 * Math.floor(x0 / 2) - 2 + q % 2;
        for (let x = start; x < C.GAUGE.rect.x + r.w; x += 2) {
            const y = (q - x) / 2;
            if (y < r.y) break; // stop at the rect's top (the shader keeps the bottom row clear)
            const d = (x + 0.5 - x0) / norm;
            const t = clamp(d / Gc.fill);
            let sheen = (1 - t * t * (3 - 2 * t)) * Gc.body * (0.86 + 0.14 * clamp(d / 10));
            const rim = 1 - clamp(d - Gc.rim + 0.5);
            const fade = clamp((limit - v) / 8) * clamp((y - 455) / 15) * clamp((289 - x) / 38);
            if (sheen === 0 || fade === 0) break;
            // the quarter separators: a thin darker line from the rim inward
            for (let i = 0; i < seps.length; i++) {
                const q = seps[i], rx = x + 0.5 - q.p[0], ry = y + 0.5 - q.p[1];
                const along = rx * q.d[0] + ry * q.d[1], across = Math.abs(ry * q.d[0] - rx * q.d[1]);
                if (along > 0 && along < Gc.fill) sheen *= 1 - 0.42 * clamp(1.3 - across) * (1 - along / Gc.fill);
            }
            const px = side < 0 ? x : C.PANEL.w - 1 - x;
            sh.plot(px - r.x, r.h + y - r.y, clamp(d + 0.5) * Math.max(sheen * fade, rim * clamp(fade * 3)));
        }
    }
}

/**
 * The dial's foot past the coloured line: a bar running up and away from its end face (GAUGE.foot), crisp on all
 * sides, with a bright top edge over a dimmer body, fading out toward its tip. Left-dial coordinates, mirrored for
 * the right dial.
 */
function gaugeFoot(sh, r, side) {
    const Ft = C.GAUGE.foot, A = Ft.apex, B = Ft.base;
    const n = Math.sqrt(1 + Ft.slope * Ft.slope), ux = 1 / n, uy = Ft.slope / n;      // along the bar
    const fx = B[0] - A[0], fy = B[1] - A[1], fl = Math.sqrt(fx * fx + fy * fy);       // down its end face
    const clamp = (v) => Math.min(1, Math.max(0, v)), smooth = (t) => t * t * (3 - 2 * t);
    const aa = (d) => clamp(d + 0.5);
    for (let y = Math.floor(A[1] + Ft.slope * Ft.len) - 2; y <= Math.ceil(B[1]) + 2; y++) {
        for (let x = Math.floor(A[0]) - 2; x <= Math.ceil(B[0] + Ft.len) + 2; x++) {
            const rx = x + 0.5 - A[0], ry = y + 0.5 - A[1];
            const along = rx * ux + ry * uy, across = ry * ux - rx * uy;                // across: below the top edge
            const face = (fy * rx - fx * ry) / fl;                                      // right of the end face
            const cover = aa(across) * aa(Ft.thick - across) * aa(face) * (1 - smooth(clamp((along - 0.3 * Ft.len) / (0.7 * Ft.len))));
            if (cover <= 0) continue;
            const level = Math.max(1 - smooth(clamp((across - 1.4) / 1.6)), 0.66 - 0.30 * clamp(across / Ft.thick));
            const px = side < 0 ? x : C.PANEL.w - 1 - x;
            sh.plot(px - r.x, y - r.y, cover * level);
        }
    }
}

/** Fixed centres on the inside of the scale. The centre number sits above the half tick. */
function gaugeLabelPos(s, side) {
    const a = C.GAUGE.labels[side > 0 ? 'oil' : 'fuel'];
    const p = a[Math.round(s * 2)];
    return [G.mirrorX(p[0], side), p[1]];
}

function gaugeSheet(kind) {
    const side = kind === 'oil' ? 1 : -1;
    const r = gaugeRect(side), cap = C.GAUGE.labelCap;
    const sh = new Sheet(r.w, 2 * r.h, r.x, r.y);
    const pt = (x, y) => [G.mirrorX(x, side), y];
    const line = (pts, width) => sh.poly(pts.map((p) => pt(p[0], p[1])), width);
    // Outer hairline and inset silver scale. Both turn horizontal at the bottom.
    line(G.gaugeCurve([[140, 454], [112, 486], [109, 498], [120, 532], [131, 567], [159, 614], [178, 631],
        [201, 652], [217, 650], [250, 650]]), 0.94);
    // Dim the outside line without affecting the printing to follow.
    for (let i = 0; i < r.w * r.h; i++) sh.data[i] = Math.round(sh.data[i] * 0.39);
    line(G.gaugeCurve(C.GAUGE.rail), 2.45);
    line(C.GAUGE.bottom, 2.2);
    line(C.GAUGE.top, 2.6);
    C.GAUGE.marks.forEach((mark) => line(mark, mark.length === 3 ? 3 : 2.3));
    // Feather the tips of the half mark, coloured stops and upper return.
    for (let i = 0; i < 38; i++) {
        const t = i / 38;
        const tip = (x, y, slope, w, strength) => {
            const p = pt(x + i, y + slope * i);
            const x0 = Math.floor(p[0]) - r.x - (side > 0 ? 1 : 0);
            for (let j = Math.floor(p[1]) - w; j <= Math.ceil(p[1]) + w; j++) {
                const falloff = Math.max(0, 1 - Math.abs(j + 0.5 - p[1]) / (w + 0.5));
                sh.plot(x0, j - r.y, strength * (1 - t) * falloff);
            }
        };
        tip(155, 574, -0.22, 3, 0.89);
        tip(150, 464, -0.075, 3, 0.77);
    }
    gaugeFoot(sh, r, side);
    const labels = C.GAUGE.numbers[kind];
    labels.forEach((v, i) => {
        const p = gaugeLabelPos(i / 2, side), y = p[1] + cap / 2;
        if (v === '1/2') {
            sh.text(F.track, '1', p[0] - 19, y, cap, { align: 'center' });
            sh.line(p[0] - 9, y, p[0] + 1, y - cap, 3.1);
            sh.text(F.track, '2', p[0] + 15, y, cap, { align: 'center' });
        } else sh.text(F.track, v, p[0], y, cap, { align: 'center', spacing: 0 });
    });
    if (side < 0) {
        fuelIcon(sh, 109, 593, 1);
        sh.fill([[137, 601], [145, 606], [137, 611]]);
        // (the bottom row's pump is the background's: a panel place, while the dial grows with the left side)
    } else {
        sh.text(F.lbl, '°C', G.mirrorX(126, side), 602, 19, { align: 'center' });
        oilCan(sh, G.mirrorX(153, side), 605);
    }
    gaugeSweep(sh, r, side);
    return { rect: r, sheet: sh };
}

/**
 * Compact R8 atlas for the static panel details. The last 64 rows hold the door notice.
 * The shader adds colour to the stripes, tyre indicators and bars at runtime.
 */
function panelSheet() {
    const sh = new Sheet(192, 320);
    // White silhouette with cut-out glass at (175, 70). The shader draws each door at its hinge.
    sh.fill([[168, 44], [182, 44], [186, 47], [187, 56], [187, 88], [185, 94], [181, 96],
        [169, 96], [165, 94], [163, 88], [163, 56], [164, 47]]);
    for (let y = 57; y <= 89; y++) {
        const half = y <= 62 ? 9 - (y - 57) * 0.45 : y >= 86 ? 7 + (y - 86) * 0.35 : 0;
        for (let x = 165; x < 185; x++) {
            const dx = Math.abs(x + 0.5 - 175);
            if (dx < half || (y >= 64 && y <= 83 && dx > 7)) sh.data[y * sh.w + x] = 0;
        }
    }
    // A heavier caption than the normal labels, without changing the shared font.
    sh.text(F.lbl, C.PANELS.doorNotice.text, 96, 301, 25, { align: 'center', spacing: 1.2, expand: 1.08 });
    // (The top 132 x 38 is free: the badge is the car's own, shown through the background's window.)
    // Wheel and plan view of the car between the four tyre readings.
    sh.ring(22, 62, 13, 3.8);
    sh.disc(22, 62, 4);
    for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * 0.4 - Math.PI / 2;
        sh.line(22, 62, 22 + Math.cos(a) * 11, 62 + Math.sin(a) * 11, 3);
    }
    sh.fill([[12, 100], [15, 94], [29, 94], [32, 100], [32, 128], [29, 134], [15, 134], [12, 128]]);
    // Windows are holes in the mask.
    for (let y = 102; y < 128; y++) {
        const half = y < 111 ? 7 - (y - 102) * 0.25 : y > 120 ? 5 + (y - 120) * 0.3 : 0;
        for (let x = 15; x < 29; x++) if (Math.abs(x + 0.5 - 22) < half) sh.data[y * sh.w + x] = 45;
    }
    // The message bar's car, as BMW's door picture: a plan view in outline, 28 x 54 about (26, 196), the windscreen and
    // rear window as strokes, the roof a soft plate. The background's shader adds the open doors.
    sh.poly([[20, 170], [32, 170], [37, 174], [38.5, 184], [38.5, 213], [37, 219], [32, 222], [20, 222], [15, 219], [13.5, 213], [13.5, 184], [15, 174], [20, 170]], 2.3);
    sh.poly([[17.5, 186], [26, 183.5], [34.5, 186]], 2.1);
    sh.poly([[18.5, 211], [26, 213], [33.5, 211]], 2.0);
    for (let y = 191; y < 207; y++) for (let x = 19; x < 33; x++) sh.data[y * sh.w + x] = Math.max(sh.data[y * sh.w + x], 62);
    // Drive mode, transmission, oil and tank pictograms, centres 60 px apart.
    const x = 85;
    for (let i = 0; i < 32; i++) {
        const a = 2.4 + i * 0.145;
        sh.line(x + 14 * Math.cos(a), 56 + 14 * Math.sin(a),
            x + 14 * Math.cos(a + 0.145), 56 + 14 * Math.sin(a + 0.145), 2.6);
    }
    sh.disc(x, 56, 3);
    sh.line(x, 56, x + 7, 48, 2.9);
    sh.line(73, 116, 97, 116, 2.6);
    [73, 85, 97].forEach((xx) => {
        sh.line(xx, 106, xx, 126, 2.6);
        sh.disc(xx, 106, 3);
        sh.disc(xx, 126, 3);
    });
    oilCan(sh, 69, 168, 0.8);
    fuelIcon(sh, 74, 223, 1.08);
    // Separate column for M chassis data when a source provides it.
    const mx = 145;
    sh.line(mx - 12, 104, mx + 12, 128, 3.2);
    sh.ring(mx - 12, 104, 3.1, 2.2);
    sh.ring(mx + 12, 128, 3.1, 2.2);
    for (let j = -6; j <= 6; j += 4) sh.line(mx + j - 4, 116 + j + 4, mx + j + 4, 116 + j - 4, 2.6);
    sh.ring(mx, 176, 14, 3);
    sh.disc(mx, 176, 5.2);
    sh.poly([[mx - 12, 173], [mx, 176], [mx + 12, 173]], 3.8);
    sh.line(mx, 177, mx, 189, 4);
    sh.ring(mx, 236, 10.5, 2.6);
    sh.ring(mx, 236, 4, 1.9);
    [-1, 1].forEach((side) => {
        const arc = [];
        for (let j = -5; j <= 5; j++) arc.push([mx + 15 * side * Math.cos(j * 0.16), 236 + 15 * Math.sin(j * 0.16)]);
        sh.poly(arc, 2.2);
    });
    return sh;
}

module.exports = { panelSheet, bracketRect, gaugeRect, mirrorRect, numeralPos, bracketSheet, gaugeSheet, gaugeLabelPos };
