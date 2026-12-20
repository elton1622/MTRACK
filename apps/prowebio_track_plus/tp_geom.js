'use strict';
/**
 * tp_geom.js - M Track's geometry, the one source for the shaders' constants, the static art drawn on the CPU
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

/* ---- the rev brackets ------------------------------------------------------------------------------------ */

const B = C.BRACKET;
const halfOf = (y) => (y < B.bendY ? B.up : B.dn);

/** The left bracket's outer contour x at y. */
function bracketOuterX(y) {
    const h = halfOf(y), dy = y - B.bendY;
    return B.bendX + Math.sqrt(h.a * h.a + h.b * h.b * dy * dy) - h.a;
}
/** How far y is from the bend toward that half's end, 0..1. */
function bracketU(y) {
    return y < B.bendY ? Math.min(1, (B.bendY - y) / (B.bendY - B.top)) : Math.min(1, (y - B.bendY) / (B.bottom - B.bendY));
}
/** The band's horizontal width at y. */
function bracketWidth(y) { const h = halfOf(y); return B.wBend - (B.wBend - h.w) * Math.pow(bracketU(y), h.p); }
/** The left bracket's inner contour x at y. */
function bracketInnerX(y) { return bracketOuterX(y) + bracketWidth(y); }

// arc length of the outer contour from the bottom end, every px of y
const ARC = (() => {
    const ys = [], ls = [];
    let L = 0, px = bracketOuterX(B.bottom);
    for (let y = B.bottom; y >= B.top; y--) {
        const x = bracketOuterX(y);
        if (y < B.bottom) L += Math.sqrt(1 + (x - px) * (x - px));
        ys.push(y); ls.push(L); px = x;
    }
    return { ys, ls, len: L };
})();
const bracketLen = ARC.len;

/** The scale position s (0 at the bottom end, 1 at the top) of a cross-section y (exact, from the table). */
function bracketS(y) {
    const i = B.bottom - y;
    if (i <= 0) return (ARC.ls[0] - (y - B.bottom)) / ARC.len * 1;
    if (i >= ARC.ls.length - 1) return 1 + (B.top - y) / ARC.len;
    const i0 = Math.floor(i), f = i - i0;
    return (ARC.ls[i0] + (ARC.ls[i0 + 1] - ARC.ls[i0]) * f) / ARC.len;
}
/** The cross-section y at scale position s (inverse of bracketS). */
function bracketY(s) {
    const L = Math.max(0, Math.min(1, s)) * ARC.len;
    let lo = 0, hi = ARC.ls.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ARC.ls[m] < L) lo = m; else hi = m; }
    const d = ARC.ls[hi] - ARC.ls[lo] || 1;
    return ARC.ys[lo] - (L - ARC.ls[lo]) / d;
}

/** Least squares: coefficients c of sum c_k * t^(k + k0) fitted to (t, v) pairs. */
function polyFit(ts, vs, k0, n) {
    const A = [], b = [];
    for (let i = 0; i < n; i++) { A.push(new Array(n).fill(0)); b.push(0); }
    ts.forEach((t, j) => {
        const pw = []; for (let k = 0; k < n; k++) pw.push(Math.pow(t, k + k0));
        for (let r = 0; r < n; r++) { b[r] += pw[r] * vs[j]; for (let c = 0; c < n; c++) A[r][c] += pw[r] * pw[c]; }
    });
    for (let c = 0; c < n; c++) {
        let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
        const tA = A[c]; A[c] = A[piv]; A[piv] = tA; const tb = b[c]; b[c] = b[piv]; b[piv] = tb;
        for (let r = c + 1; r < n; r++) { const k = A[r][c] / A[c][c]; for (let q = c; q < n; q++) A[r][q] -= k * A[c][q]; b[r] -= k * b[c]; }
    }
    const x = new Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) { let v = b[r]; for (let q = r + 1; q < n; q++) v -= A[r][q] * x[q]; x[r] = v / A[r][r]; }
    return x;
}

/**
 * The shaders' s(y): a cubic in t per half (t = 0 at the bend, 1 at that half's end), through sBend at the bend:
 * s = sBend - (t, t^2, t^3) . lo below the bend, s = sBend + (t, t^2, t^3) . up above it.
 */
const bracketFit = (() => {
    const sBend = bracketS(B.bendY);
    const lo = { t: [], v: [] }, up = { t: [], v: [] };
    for (let y = B.top; y <= B.bottom; y++) {
        if (y >= B.bendY) { lo.t.push((y - B.bendY) / (B.bottom - B.bendY)); lo.v.push(sBend - bracketS(y)); }
        if (y <= B.bendY) { up.t.push((B.bendY - y) / (B.bendY - B.top)); up.v.push(bracketS(y) - sBend); }
    }
    const fit = { sBend, lo: polyFit(lo.t, lo.v, 1, 3), up: polyFit(up.t, up.v, 1, 3) };
    let err = 0;
    for (let y = B.top; y <= B.bottom; y++) err = Math.max(err, Math.abs(fitS(fit, y) - bracketS(y)));
    fit.maxErr = err;
    return fit;
})();
function fitS(fit, y) {
    const below = y >= B.bendY;
    const t = below ? (y - B.bendY) / (B.bottom - B.bendY) : (B.bendY - y) / (B.bendY - B.top);
    const c = below ? fit.lo : fit.up, v = c[0] * t + c[1] * t * t + c[2] * t * t * t;
    return below ? fit.sBend - v : fit.sBend + v;
}

/**
 * Scale marks for a max rpm: a numeral every 1000 rpm up to a 6000 scale, else every 2000 (as BMW's M scale
 * 0 2 4 6 8), and a tick halfway between.
 */
function scaleMarks(maxRpm) {
    const step = maxRpm <= 6000 ? 1000 : 2000, out = [];
    for (let rpm = 0; rpm <= maxRpm + 1; rpm += step / 2) {
        const major = rpm % step === 0;
        out.push({ rpm, s: rpm / maxRpm, major, label: major ? String(rpm / 1000) : null });
    }
    return out;
}

/* ---- fuel and oil dials ------------------------------------------------------------------------------------ */

// Sample the cubic segments of a scale rail in the left coordinate frame.
function gaugeCurve(pts) {
    const path = [pts[0]];
    for (let i = 1; i < pts.length; i += 3) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1], d = pts[i + 2];
        for (let k = 1; k <= 18; k++) {
            const t = k / 18, u = 1 - t;
            path.push([0, 1].map((j) => u * u * u * a[j] + 3 * t * u * u * b[j] + 3 * t * t * u * c[j] + t * t * t * d[j]));
        }
    }
    return path;
}

// The four equal intervals on the glass are different lengths in screen space.
// Sample the measured anchors with a cubic so the pointer travels smoothly.
const G = C.GAUGE;
function gaugePoint(s, side) {
    const k = G.track, last = k.length - 1;
    const t = Math.max(0, Math.min(1, s)) * last, i = Math.min(last - 1, Math.floor(t)), u = t - i;
    const a = k[Math.max(i - 1, 0)], b = k[i], c = k[i + 1], d = k[Math.min(i + 2, last)];
    const value = (j) => {
        const m = (c[j] - a[j]) / 2, n = (d[j] - b[j]) / 2;
        const delta = c[j] - b[j];
        return b[j] + u * (m + u * (3 * delta - 2 * m - n + u * (m + n - 2 * delta)));
    };
    return [mirrorX(value(0), side), value(1)];
}
// Even near full the needle tilts slightly upwards. The two sides face one another.
function gaugeAngle(s) { return G.emptyAngle + (G.fullAngle - G.emptyAngle) * Math.max(0, Math.min(1, s)); }
function gaugeDir(s, side) {
    const a = gaugeAngle(s) * RAD;
    return [(side > 0 ? -1 : 1) * Math.cos(a), Math.sin(a)];
}

/* ---- the theme's size on the panel (C.ZOOM) ---------------------------------------------------------------- */

const ZM = C.ZOOM;
/** The zoom a group of layers uses: { k, cx, cy } ('centre', 'left', 'right'), or null (drawn as designed). */
function zoomOf(group) {
    if (group === 'centre') return { k: ZM.k, cx: ZM.centre[0], cy: ZM.centre[1] };
    if (group === 'left') return { k: ZM.k, cx: ZM.side[0], cy: ZM.side[1] };
    if (group === 'right') return { k: ZM.k, cx: C.PANEL.w - ZM.side[0], cy: ZM.side[1] };
    return null;
}
/** A design point on the panel, and back. */
function toPanel(z, x, y) { return z ? [z.cx + (x - z.cx) * z.k, z.cy + (y - z.cy) * z.k] : [x, y]; }
function toDesign(z, x, y) { return z ? [z.cx + (x - z.cx) / z.k, z.cy + (y - z.cy) / z.k] : [x, y]; }
/** A design rect's place on the panel (whole pixels), and a panel rect in design coordinates. */
function placeRect(z, r) {
    if (!z) return { x: r.x, y: r.y, w: r.w, h: r.h };
    const a = toPanel(z, r.x, r.y);
    return { x: Math.round(a[0]), y: Math.round(a[1]), w: Math.round(r.w * z.k), h: Math.round(r.h * z.k) };
}
function designRect(z, r) {
    if (!z) return { x: r.x, y: r.y, w: r.w, h: r.h };
    const a = toDesign(z, r.x, r.y);
    return { x: a[0], y: a[1], w: r.w / z.k, h: r.h / z.k };
}

/* ---- the wings ------------------------------------------------------------------------------------------- */

const W = C.WING;
/** The wing's outer contour (px from the panel's nearer side edge) at y, before the corners' rounding. */
function wingEdgeX(y) { const dy = y - W.midY; return W.edge + W.k * (Math.sqrt(W.a2 + dy * dy) - Math.sqrt(W.a2)); }
/** Signed distance (about px, negative inside) from a panel point to the nearer wing's contour: the shader's. */
function wingDistance(px, py) {
    const x = Math.min(px, C.PANEL.w - px);
    const dx = wingEdgeX(py) - x, dv = Math.max(W.top + W.topK * (x - W.topX) * (x - W.topX) - py, py - W.bottom);
    const qx = Math.max(dx + W.round, 0), qy = Math.max(dv + W.round, 0);
    return Math.sqrt(qx * qx + qy * qy) + Math.min(Math.max(dx, dv) + W.round, 0) - W.round;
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
    bracketOuterX, bracketWidth, bracketInnerX, bracketU, bracketS, bracketY, bracketLen, bracketFit, fitS, scaleMarks,
    wingEdgeX, wingDistance, zoomOf, toPanel, toDesign, placeRect, designRect,
    gaugeCurve, gaugeAngle, gaugePoint, gaugeDir, shiftSegment, visibleRect,
};
