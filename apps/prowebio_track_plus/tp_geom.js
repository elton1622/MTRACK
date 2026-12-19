'use strict';
/**
 * tp_geom.js - Track+'s geometry, the one source for the shaders' constants, the static art drawn on the CPU
 * (tp_sheets.js), the centre-screen preview (tp_preview.js) and the emulator's overlays. Pure, Node 8.
 *
 * Panel pixels: (0, 0) top-left of the 1920 x 720 cluster panel, y down.
 */
const C = require('./tp_config');

const RAD = Math.PI / 180;

/** The first visible y at x on the panel (the binnacle hood hides the top corners). */
function hoodY(x) {
    const H = C.CAR.hood;
    if (x <= H[0][0]) return H[0][1];
    for (let i = 1; i < H.length; i++) {
        if (x <= H[i][0]) {
            const a = H[i - 1], b = H[i];
            return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
        }
    }
    return H[H.length - 1][1];
}

/** side: -1 the left blade, +1 the right one (its mirror image about x 960). */
function mirrorX(x, side) { return side > 0 ? 2 * C.PANEL.cx - x : x; }

const B = C.BLADE;
const bladeCentreX = C.PANEL.cx + B.offset;      // the left blade's circle

/** The blade's angle (deg) at s in 0..1. */
function bladeAngle(s) { return B.a0 + (B.a1 - B.a0) * s; }
/** Its thickness at s. */
function bladeWidth(s) { return B.w0 + (B.w1 - B.w0) * s; }
/** A point at radius rho (from the circle's centre) and s on the blade of side. */
function bladePoint(s, rho, side) {
    const a = bladeAngle(s) * RAD;
    return [mirrorX(bladeCentreX - rho * Math.cos(a), side || -1), B.cy + rho * Math.sin(a)];
}
/** The arc length of the inner edge per unit of s, in px. */
const bladeArcLen = B.r * Math.abs(B.a1 - B.a0) * RAD;

/**
 * Where a point of the panel falls on the left blade's frame: { s, rho } (s outside 0..1 beyond the ends).
 * Points right of x 960 are folded onto the left blade first, as the shader does.
 */
function bladeCoords(x, y) {
    const mx = x > C.PANEL.cx ? 2 * C.PANEL.cx - x : x;
    const dx = bladeCentreX - mx, dy = y - B.cy;
    const a = Math.atan2(dy, dx) / RAD;
    return { s: (a - B.a0) / (B.a1 - B.a0), rho: Math.sqrt(dx * dx + dy * dy) };
}

/** Scale marks for a max rpm: every 1000 a major tick with its numeral, every 500 a minor one (250 past 8000: none). */
function scaleMarks(maxRpm) {
    const out = [];
    const minor = maxRpm <= 9000 ? 500 : 1000;
    for (let rpm = 0; rpm <= maxRpm + 1; rpm += minor) {
        out.push({ rpm, s: rpm / maxRpm, major: rpm % 1000 === 0, label: rpm % 1000 === 0 ? String(rpm / 1000) : null });
    }
    return out;
}

const G = C.GAUGE;
const gaugeCentreX = G.xEdge + G.r;
function gaugeAngle(s) { return G.a0 + (G.a1 - G.a0) * s; }
/** A point at radius rho on the gauge of side (-1 fuel on the left, +1 oil on the right). */
function gaugePoint(s, rho, side) {
    const a = gaugeAngle(s) * RAD;
    return [mirrorX(gaugeCentreX - rho * Math.cos(a), side || -1), G.cy + rho * Math.sin(a)];
}

/**
 * The shift lights: perSide segments each side, lit from the outside in. Each segment is a slanted
 * parallelogram on a gentle curve; i = 0 is the outermost. Returns its four corners (panel px).
 */
function shiftSegment(i, side) {
    const S = C.SHIFT;
    const pitch = S.seg + S.segGap;
    const inner = C.PANEL.cx - S.centreGap / 2 - (S.perSide - 1 - i) * pitch;   // the segment's inner end (left side)
    const x1 = inner, x0 = inner - S.seg;
    const yc = (x) => S.y + S.sag * Math.pow((C.PANEL.cx - x) / (S.perSide * pitch), 2);
    const t0 = yc(x0), t1 = yc(x1);
    // the top leans toward the middle
    const pts = [[x0 + S.slant, t0 - S.h / 2], [x1 + S.slant, t1 - S.h / 2], [x1 - S.slant * 0, t1 + S.h / 2], [x0, t0 + S.h / 2]];
    return pts.map((p) => [mirrorX(p[0], side), p[1]]);
}

/** Whether a rect lies wholly in what the driver sees (under the hood line, off the seat-belt light). */
function visibleRect(r) {
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
        const x = r.x + r.w * i / steps;
        if (r.y < hoodY(x) - 0.5) return false;
    }
    const b = C.CAR.belt;
    if (r.x < b[2] && r.x + r.w > b[0] && r.y < b[3] && r.y + r.h > b[1]) return false;
    return true;
}

module.exports = {
    RAD, hoodY, mirrorX,
    bladeCentreX, bladeAngle, bladeWidth, bladePoint, bladeArcLen, bladeCoords, scaleMarks,
    gaugeCentreX, gaugeAngle, gaugePoint, shiftSegment, visibleRect,
};
