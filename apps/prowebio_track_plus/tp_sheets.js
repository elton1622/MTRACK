'use strict';
/**
 * tp_sheets.js - the static art each shader colours: drawn once per configuration into R8 coverage sheets
 * (tp_raster.js) and sent to cluster-render as assets. Node 8.
 *
 *   bladeRect(side)                     the blade layer's rect for side -1 (left) / +1 (right)
 *   gaugeRect(side)                     the gauge layer's rect (fuel left, oil right)
 *   bladeSheet(side, scale, opts)       scale ticks and numerals beside that blade (opts.numerals both|left|off)
 *   gaugeSheet(kind)                    'fuel' or 'oil': ticks, end labels and the icon
 */
const C = require('./tp_config');
const G = require('./tp_geom');
const F = require('./tp_fonts');
const { Sheet } = require('./tp_raster');

function mirrorRect(r) { return { x: C.PANEL.w - r.x - r.w, y: r.y, w: r.w, h: r.h }; }
function bladeRect(side) { return side > 0 ? mirrorRect(C.BLADE.rect) : Object.assign({}, C.BLADE.rect); }
function gaugeRect(side) { return side > 0 ? mirrorRect(C.GAUGE.rect) : Object.assign({}, C.GAUGE.rect); }

/** Where a scale mark's numeral sits: its centre, just past the blade's outer edge and the tick. */
function numeralPos(s, side) {
    const B = C.BLADE;
    const rho = B.r + G.bladeWidth(s) + B.tick.gap + B.tick.major + B.numeral.gap - 8;
    return G.bladePoint(s, rho, side);
}

function bladeSheet(side, scale, opts) {
    const r = bladeRect(side);
    const sh = new Sheet(r.w, r.h, r.x, r.y);
    const B = C.BLADE;
    const marks = G.scaleMarks(scale.max);
    const showNum = opts && opts.numerals ? opts.numerals : 'both';
    marks.forEach((m) => {
        const w = G.bladeWidth(m.s);
        const r0 = B.r + w + B.tick.gap, r1 = r0 + (m.major ? B.tick.major : B.tick.minor);
        const a = G.bladePoint(m.s, r0, side), b = G.bladePoint(m.s, r1, side);
        sh.line(a[0], a[1], b[0], b[1], m.major ? 2.4 : 1.6);
        if (m.label !== null && (showNum === 'both' || (showNum === 'left' && side < 0))) {
            const c = numeralPos(m.s, side), cap = B.numeral.cap;
            sh.text(F.num, m.label, c[0], c[1] + cap / 2, cap, { align: 'center' });
        }
    });
    // the scale's unit, left of the left blade's 0
    if (side < 0 && showNum !== 'off') {
        const c = numeralPos(0, -1);
        sh.text(F.lbl, '\u00d71000 rpm', c[0] - 20, c[1] + 6, 12, { align: 'right', spacing: 1 });
    }
    return { rect: r, sheet: sh };
}

/** Fuel pump and oil can, drawn in strokes at (x, y) (their top-left), about 26 x 26 px. */
function fuelIcon(sh, x, y) {
    sh.poly([[x + 3, y + 25], [x + 3, y + 4], [x + 15, y + 4], [x + 15, y + 25]], 2.2);
    sh.line(x + 1, y + 25.5, x + 17, y + 25.5, 2.2);
    sh.fill([[x + 5.5, y + 6.5], [x + 12.5, y + 6.5], [x + 12.5, y + 12], [x + 5.5, y + 12]]);
    sh.poly([[x + 15, y + 10], [x + 20, y + 13], [x + 20, y + 21], [x + 22.5, y + 21], [x + 22.5, y + 8], [x + 19, y + 4.5]], 1.8);
}
function oilIcon(sh, x, y) {
    // a thermometer in an oil drop's place: the BMW-style oil temperature symbol, simplified
    sh.line(x + 13, y + 3, x + 13, y + 17, 2.4);
    sh.ring(x + 13, y + 20, 4.2, 2.2);
    sh.disc(x + 13, y + 20, 2.2);
    [7, 11, 15].forEach((yy) => sh.line(x + 15.5, y + yy, x + 19.5, y + yy, 1.6));
    sh.poly([[x + 2, y + 25], [x + 6, y + 23], [x + 10, y + 25], [x + 16, y + 25], [x + 20, y + 23], [x + 24, y + 25]], 1.6);
}

function gaugeSheet(kind) {
    const side = kind === 'oil' ? 1 : -1;
    const r = gaugeRect(side);
    const sh = new Sheet(r.w, r.h, r.x, r.y);
    const Gc = C.GAUGE;
    const inner = Gc.r - Gc.band;
    [0, 0.25, 0.5, 0.75, 1].forEach((s) => {
        const major = s === 0 || s === 0.5 || s === 1;
        const a = G.gaugePoint(s, inner - 5, side), b = G.gaugePoint(s, inner - (major ? 16 : 11), side);
        sh.line(a[0], a[1], b[0], b[1], major ? 2.2 : 1.5);
    });
    const label = (s, str) => {
        const p = G.gaugePoint(s, inner - 36, side);
        sh.text(F.lbl, str, p[0], p[1] + 7, 15, { align: 'center' });
    };
    if (kind === 'fuel') {
        label(1, 'F'); label(0, 'E');
        const p = G.gaugePoint(0, Gc.r, side);
        fuelIcon(sh, p[0] + 26, p[1] - 4);
    } else {
        label(1, String(Gc.oil.max)); label(0.5, String((Gc.oil.min + Gc.oil.max) / 2)); label(0, String(Gc.oil.min));
        const p = G.gaugePoint(0, Gc.r, side);
        oilIcon(sh, p[0] - 52, p[1] - 4);
    }
    return { rect: r, sheet: sh };
}

module.exports = { bladeRect, gaugeRect, mirrorRect, numeralPos, bladeSheet, gaugeSheet };
