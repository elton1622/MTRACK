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
        // ticks run inward from the outer contour, level (as BMW's); the end marks would sit on the band's ends
        if (m.s > 0.004 && m.s < 0.996) {
            const x0 = xo + 2.5, x1 = xo + w * (m.major ? B.tick.major : B.tick.minor);
            sh.line(G.mirrorX(x0, side), y, G.mirrorX(x1, side), y, m.major ? 2.6 : 2.0);
        }
        if (m.label !== null && (showNum === 'both' || (showNum === 'left' && side < 0))) {
            const n = numeralPos(m.s, side);
            sh.text(F.num, m.label, n.x, n.baseline, B.numeral.cap, { align: n.align });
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
    const k = 24 + 0.5 * w * Math.abs(d[0]) + 0.5 * cap * Math.abs(d[1]);
    return [p[0] + d[0] * k, p[1] + d[1] * k];
}

function gaugeSheet(kind) {
    const side = kind === 'oil' ? 1 : -1;
    const r = gaugeRect(side);
    const sh = new Sheet(r.w, r.h, r.x, r.y);
    const Gc = C.GAUGE, cap = Gc.labelCap;
    // short ticks at the ends and the middle, pointing like the pointer
    [0, 0.5, 1].forEach((s) => {
        const p = G.gaugePoint(s, side), d = G.gaugeDir(s, side);
        sh.line(p[0] + d[0] * 2, p[1] + d[1] * 2, p[0] + d[0] * 9, p[1] + d[1] * 9, 2.0);
    });
    const labels = kind === 'fuel' ? [[1, '1'], [0.5, '1/2'], [0, '0']]
        : [[1, String(Gc.oil.max)], [0.5, String((Gc.oil.min + Gc.oil.max) / 2)], [0, String(Gc.oil.min)]];
    // the middle label sits a little above its tick (as BMW's), so a pointer at the usual value runs under it
    labels.forEach((l) => {
        const w = F.width(F.num, l[1], cap, 0), c = gaugeLabelPos(l[0] === 0.5 ? 0.66 : l[0], side, w, cap);
        sh.text(F.num, l[1], c[0], c[1] + cap / 2, cap, { align: 'center' });
    });
    // the symbol outside the arc's lower part (BMW's place for it)
    const a = G.gaugePoint(0.32, side);
    if (kind === 'fuel') {
        fuelIcon(sh, a[0] - 40, a[1] + 10);
        // the range's pump in the bottom row
        fuelIcon(sh, C.PANELS.strip.rangeX - 32, C.PANELS.strip.baseline - 21, 0.9);
    } else {
        oilIcon(sh, a[0] + 16, a[1] + 10);
    }
    return { rect: r, sheet: sh };
}

module.exports = { bracketRect, gaugeRect, mirrorRect, numeralPos, bracketSheet, gaugeSheet, gaugeLabelPos };
