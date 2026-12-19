'use strict';
/**
 * tp_sheets.js - the static art each shader colours: drawn once per configuration into R8 coverage sheets
 * (tp_raster.js) and sent to cluster-render as assets. Node 8.
 *
 *   bracketRect(side)                   the rev bracket layer's rect for side -1 (left) / +1 (right)
 *   gaugeRect(side)                     the dial layer's rect (fuel left, oil right)
 *   bracketSheet(side, scale, opts)     the scale's ticks and numerals for that bracket (opts.numerals both|left|off)
 *   gaugeSheet(kind)                    'fuel' or 'oil': ticks, labels, the icon (fuel: also the range icon in the bottom row)
 */
const C = require('./tp_config');
const G = require('./tp_geom');
const F = require('./tp_fonts');
const { Sheet } = require('./tp_raster');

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
/** The oil temperature symbol, simplified: a thermometer over two waves, about 24 x 24 px. */
function oilIcon(sh, x, y) {
    sh.line(x + 12, y + 2, x + 12, y + 15, 2.4);
    sh.ring(x + 12, y + 18, 3.8, 2.2);
    sh.disc(x + 12, y + 18, 2.0);
    [6, 10].forEach((yy) => sh.line(x + 14.5, y + yy, x + 18.5, y + yy, 1.6));
    sh.poly([[x + 1, y + 24], [x + 5, y + 22], [x + 9, y + 24], [x + 15, y + 24], [x + 19, y + 22], [x + 23, y + 24]], 1.6);
}

/** A dial label's centre: along the pointer direction from the arc, far enough for its width. */
function gaugeLabelPos(s, side, w, cap) {
    const p = G.gaugePoint(s, side), d = G.gaugeDir(s, side);
    const k = 42 + 0.5 * w * Math.abs(d[0]) + 0.5 * cap * Math.abs(d[1]);
    return [p[0] + d[0] * k, p[1] + d[1] * k];
}

function gaugeSheet(kind) {
    const side = kind === 'oil' ? 1 : -1;
    const r = gaugeRect(side);
    const sh = new Sheet(r.w, r.h, r.x, r.y);
    const Gc = C.GAUGE, cap = Gc.labelCap;
    // short ticks at the ends and the middle, pointing like the pointer
    [0, 0.25, 0.5, 0.75, 1].forEach((s) => {
        const p = G.gaugePoint(s, side), d = G.gaugeDir(s, side);
        const len = s === 0.25 || s === 0.75 ? 9 : 15;
        sh.line(p[0], p[1], p[0] + d[0] * len, p[1] + d[1] * len, len === 9 ? 2 : 3.6);
    });
    const labels = kind === 'fuel' ? [[1, '1'], [0.5, '1/2'], [0, '0']]
        : [[1, String(Gc.oil.max)], [0.5, String((Gc.oil.min + Gc.oil.max) / 2)], [0, String(Gc.oil.min)]];
    // the middle label sits a little above its tick (as BMW's), so a pointer at the usual value runs under it
    labels.forEach((l) => {
        const w = F.width(F.num, l[1], cap, 0), c = gaugeLabelPos(l[0] === 0.5 ? 0.65 : l[0], side, w, cap);
        sh.text(F.num, l[1], c[0], c[1] + cap / 2, cap, { align: 'center' });
    });
    // the symbol outside the arc's lower part (BMW's place for it)
    const a = G.gaugePoint(0.32, side);
    if (kind === 'fuel') {
        fuelIcon(sh, a[0] - 42, a[1] + 1);
        // the range's pump in the bottom row
        fuelIcon(sh, C.PANELS.strip.rangeX - 32, C.PANELS.strip.baseline - 21, 0.9);
    } else {
        sh.text(F.lbl, '°C', a[0] + 16, a[1] + 8, 17);
        oilIcon(sh, a[0] + 15, a[1] + 12);
    }
    return { rect: r, sheet: sh };
}

/**
 * Compact R8 atlas for the static panel details. Local coordinates in 192 x 256.
 * The shader adds colour to the stripes, tyre indicators and bars at runtime.
 */
function panelSheet() {
    const sh = new Sheet(192, 256);
    // M3 wordmark. Keep the 3 separate from the sloping M stems.
    for (let j = 0; j < 3; j++) {
        const x = 4 + j * 12;
        sh.fill([[x, 32], [x + 14, 6], [x + 25.5, 6], [x + 11.5, 32]]);
    }
    sh.fill([[40, 32], [54, 6], [66, 6], [52, 32]]);
    sh.fill([[54, 6], [66, 6], [66, 32], [55, 32]]);
    sh.fill([[55, 32], [71, 6], [82, 6], [66, 32]]);
    sh.fill([[72, 6], [83, 6], [83, 32], [72, 32]]);
    [[88, 6, 117, 12], [100, 16, 117, 22], [88, 26, 117, 32], [116, 6, 127, 32]].forEach((q) => {
        sh.fill([[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]]);
    });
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
    oilIcon(sh, 73, 163);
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
