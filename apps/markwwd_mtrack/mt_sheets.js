'use strict';
/**
 * mt_sheets.js - the static art each shader colours: drawn once per configuration into R8 coverage sheets
 * (mt_raster.js) and sent to cluster-render as assets. Node 8.
 *
 *   bracketRect(side)                   the rev bracket layer's rect for side -1 (left) / +1 (right)
 *   gaugeRect(side)                     the dial layer's rect (fuel left, oil right)
 *   bracketSheet(side, scale, opts)     the scale's ticks and numerals for that bracket (opts.numerals both|left|off)
 *   gaugeSheet(kind, opts)              'fuel' or 'oil': the dial's print above its fill in a single R8 texture
 *                                       (opts.word: the fuel dial's word under the pump, 'DIESEL' or '')
 *   gaugeLine(kind)                     the dial's scale as lines of points (white, low end, high end), left frame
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
        const isEnd = m.s < 0.01 || m.s > 0.99;
        let x0, x1, h0, h1;
        if (isEnd) {
            x0 = xo + 0.5; x1 = xo + w * 0.64; h0 = 2.0; h1 = 1.35;
        } else if (m.major) {
            x0 = xo + 7.6; x1 = xo + w * 0.54; h0 = 1.65; h1 = 0.55;
        } else {
            x0 = xo + 7.6; x1 = xo + 8.0 + w * 0.11; h0 = 1.45; h1 = 0.25;
        }
        sh.fill([[x0, y - h0], [x1, y - h1], [x1, y + h1], [x0, y + h0]]
            .map((pt) => [G.mirrorX(pt[0], side), pt[1]]));
        if (m.label !== null && (showNum === 'both' || (showNum === 'left' && side < 0))) {
            const n = numeralPos(m.s, side);
            sh.text(F.track, m.label, n.x, n.baseline, B.numeral.cap, { align: n.align });
        }
    });
    return { rect: r, sheet: sh };
}

/** A fuel pump in strokes, about 25 x 27 px from its top-left (x, y): the column under its window, base, hose, nozzle. */
function fuelIcon(sh, x, y) {
    const P = (a, b) => [x + a, y + b];
    sh.poly([P(1.6, 24), P(1.6, 1.6), P(14.2, 1.6), P(14.2, 24)], 2);
    sh.fill([P(1.6, 11), P(14.2, 11), P(14.2, 24), P(1.6, 24)]);
    sh.line(P(-0.4, 24.6)[0], P(0, 24.6)[1], P(16.2, 0)[0], P(0, 24.6)[1], 2.2);
    sh.poly([P(14.2, 13), P(17.6, 13), P(18.6, 14.4), P(18.6, 21.6), P(20.2, 23.6), P(22.6, 23), P(23, 20.6), P(21.6, 14), P(21.6, 7.6), P(17.2, 4.4)], 1.8);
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

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth01 = (t) => { const c = clamp01(t); return c * c * (3 - 2 * c); };

/**
 * Visits the pixels of the dial's inside (left frame, whole x and y) along the diagonals y + x / 2: the traced needle
 * path (and the fill's edge along the empty end's return after it) meets each of them once. visit(x, y, d, s, past):
 * d the distance inside the path (negative: outside it, from `back` px), s the path's position (0 on the return),
 * past the x beyond which the return runs (or null).
 */
function eachInside(r, back, visit) {
    const Gc = C.GAUGE, samples = [];
    for (let i = 128; i >= 0; i--) {
        const p = G.gaugePoint(i / 128, -1);
        samples.push({ x: p[0], v: p[1] + p[0] / 2, s: i / 128 });
    }
    Gc.edge.forEach((p) => samples.push({ x: p[0], v: p[1] + p[0] / 2, s: 0 }));
    const n = samples.length, corner = samples[n - 2], limit = samples[n - 1].v;
    let j = 1;
    // At pixel centres 2v = 2y + x + 1.5. Walk every other x on a given diagonal.
    for (let q = Math.ceil(2 * samples[0].v - 1.5); q + 1.5 <= 2 * limit; q++) {
        const v = (q + 1.5) / 2;
        while (v > samples[j].v) j++;
        const a = samples[j - 1], b = samples[j], t = (v - a.v) / (b.v - a.v);
        const slope = (b.x - a.x) / (b.v - a.v), x0 = a.x + slope * (v - a.v), norm = Math.hypot(1 - slope / 2, slope);
        const start = 2 * Math.floor((x0 - back * norm) / 2) - 2 + q % 2;
        for (let x = start; x < C.GAUGE.rect.x + r.w; x += 2) {
            const y = (q - x) / 2;
            if (y < r.y) break;
            visit(x, y, (x + 0.5 - x0) / norm, a.s + (b.s - a.s) * t, v > corner.v ? corner.x : null, (x + 0.5 - x0) * 1.118);
        }
    }
}

// The sheet's second half: the fill. Its outer edge is a crisp light line (GAUGE.rim px, level 1) along the needle's
// path and on along the empty end's return, fading out there; the body beside it stays at or under GAUGE.body, so the
// shader can tell the two apart, and fades toward the centre. Thin dark lines cross it (GAUGE.sep).
function gaugeSweep(sh, r, side) {
    const Gc = C.GAUGE, seps = Gc.sep[side < 0 ? 'fuel' : 'oil'].map((s) => ({ p: G.gaugePoint(s, -1), d: G.gaugeDir(s, -1) }));
    const e0 = Gc.edge[0], end = Math.hypot(Gc.edge[1][0] - e0[0], Gc.edge[1][1] - e0[1]);
    const ex = (Gc.edge[1][0] - e0[0]) / end, ey = (Gc.edge[1][1] - e0[1]) / end;
    eachInside(r, 1, (x, y, d, s, past, across) => {
        const cover = clamp01(d + 0.5);
        if (!cover) return;
        const run = past === null ? across : Math.max(across, (x + 0.5 - past) * 1.118);
        let body = (1 - smooth01(run / Gc.fill)) * Gc.body;
        seps.forEach((q) => {
            const rx = x + 0.5 - q.p[0], ry = y + 0.5 - q.p[1], along = rx * q.d[0] + ry * q.d[1];
            if (along > 0) body *= 1 - 0.62 * clamp01(1.35 - Math.abs(ry * q.d[0] - rx * q.d[1]));
        });
        const fade = clamp01((y - 436) / 10) * clamp01((314 - x) / 20);
        // (on the return measured across it: the diagonals run almost along it)
        const rx = x + 0.5 - e0[0], ry = y + 0.5 - e0[1], along = rx * ex + ry * ey;
        const back = along > 0 ? clamp01(Gc.rim + 0.5 - (rx * ey - ry * ex)) * (1 - Math.pow(clamp01(along / end), 1.4)) : 0;
        const rim = Math.max(past === null ? clamp01(Gc.rim + 0.5 - d) : 0, back);
        sh.plot((side < 0 ? x : C.PANEL.w - 1 - x) - r.x, r.h + y - r.y, cover * fade * Math.max(body, rim));
    });
}

// The soft light inside the scale line, between its coloured ends: under the print's levels (GAUGE.glow.level), so the
// shader tells it from the print.
function gaugeGlow(sh, r, side) {
    const g = C.GAUGE.glow, line = 10;            // the scale line's middle is about 10 px outside the needle's path
    eachInside(r, line, (x, y, d, s, past) => {
        const t = d + line - 2.4;
        if (past !== null || t < 0 || t > g.deep) return;
        const along = smooth01((s - g.from) / 0.16) * smooth01((g.to - s) / 0.24);
        const v = g.level * along * clamp01(t / 2.2) * Math.pow(1 - t / g.deep, 1.6);
        if (v > 0.004) sh.plot((side < 0 ? x : C.PANEL.w - 1 - x) - r.x, y - r.y, v);
    });
}

/** Cuts a line of points in two where it crosses `at` on an axis (0 x, 1 y), leaving a gap `gap` px long. */
function cutLine(pts, axis, at, gap) {
    const L = [0];
    for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const lerp = (i, t) => [0, 1].map((k) => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * t);
    let where = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i][axis], b = pts[i + 1][axis];
        if ((a - at) * (b - at) <= 0 && a !== b) { where = L[i] + (L[i + 1] - L[i]) * (at - a) / (b - a); break; }
    }
    const point = (l) => { let i = 0; while (i + 2 < L.length && L[i + 1] < l) i++; return lerp(i, (l - L[i]) / (L[i + 1] - L[i])); };
    const l0 = where - gap / 2, l1 = where + gap / 2;
    return [pts.filter((p, i) => L[i] < l0).concat([point(l0)]), [point(l1)].concat(pts.filter((p, i) => L[i] > l1))];
}

/** The scale's lines, left frame: { white: [...], low, high }: low and high the coloured ends (or null), corner to gap. */
function gaugeLine(kind) {
    const Gc = C.GAUGE, E = Gc.ends[kind], upper = G.gaugeCurve(Gc.line.upper), lower = G.gaugeCurve(Gc.line.lower);
    const lo = cutLine(lower, 0, E.bottomX, Gc.ends.gap), hi = E.topY ? cutLine(upper, 1, E.topY, Gc.ends.gap) : [null, upper];
    return { white: [hi[1], lo[0]], low: lo[1], high: hi[0] };
}

/** A line of even width whose free ends are cut square (the ends in `butt`: 0 the first, 1 the last). */
function band(sh, pts, w, butt) {
    const own = new Sheet(sh.w, sh.h, sh.ox, sh.oy), n = pts.length;
    own.poly(pts, w);
    butt.forEach((e) => {
        const p = pts[e ? n - 1 : 0], q = pts[e ? n - 2 : 1], L = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1e-9;
        const ux = (p[0] - q[0]) / L, uy = (p[1] - q[1]) / L, R = Math.ceil(w) + 1;
        const cx = Math.floor(p[0] - sh.ox), cy = Math.floor(p[1] - sh.oy);
        for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
            if (x < 0 || y < 0 || x >= sh.w || y >= sh.h) continue;
            const over = (x + 0.5 + sh.ox - p[0]) * ux + (y + 0.5 + sh.oy - p[1]) * uy;
            own.data[y * sh.w + x] = Math.round(own.data[y * sh.w + x] * clamp01(0.5 - over));
        }
    });
    for (let i = 0; i < own.data.length; i++) if (own.data[i] > sh.data[i]) sh.data[i] = own.data[i];
}

/** A sharp outer corner at p between the lines from a and to b (both w px wide): the part both bands share, filled. */
function mitre(sh, a, p, b, w) {
    const dir = (q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[0] - p[0]) / L, (q[1] - p[1]) / L]; };
    const u = dir(a), v = dir(b), R = Math.ceil(w * 1.1) + 1;
    const cx = Math.floor(p[0] - sh.ox), cy = Math.floor(p[1] - sh.oy);
    for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
        const rx = x + 0.5 + sh.ox - p[0], ry = y + 0.5 + sh.oy - p[1];
        const d = Math.max(Math.abs(rx * u[1] - ry * u[0]), Math.abs(rx * v[1] - ry * v[0]));
        sh.plot(x, y, Math.min(w / 2 + 0.5 - d, w * 1.1 + 0.5 - Math.hypot(rx, ry)));
    }
}

/** The line's thinner end past a corner, from a to b: narrowing from w[0] to w[1] px and fading out. */
function tail(sh, a, b, w, level) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    const x0 = Math.floor(Math.min(a[0], b[0]) - sh.ox) - 4, x1 = Math.ceil(Math.max(a[0], b[0]) - sh.ox) + 4;
    const y0 = Math.floor(Math.min(a[1], b[1]) - sh.oy) - 4, y1 = Math.ceil(Math.max(a[1], b[1]) - sh.oy) + 4;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const rx = x + 0.5 + sh.ox - a[0], ry = y + 0.5 + sh.oy - a[1], t = (rx * ux + ry * uy) / L;
        if (t < 0 || t > 1) continue;
        const half = (w[0] + (w[1] - w[0]) * t) / 2;
        sh.plot(x, y, level * (1 - smooth01(t * 1.05)) * clamp01(half + 0.5 - Math.abs(rx * uy - ry * ux)));
    }
}

/** The printed figures' centres on the inside of the scale (the fuel dial's: 0, 1/2 and 1). */
function gaugeLabelPos(s, side) {
    const p = C.GAUGE.labels[side > 0 ? 'oil' : 'fuel'][Math.round(s * 2)];
    return [G.mirrorX(p[0], side), p[1]];
}

/**
 * The dial's figures, squarer and narrower than the rev scale's (F.track), centred on (x, y) and h px tall: 0, 1, 2 and
 * 1/2 (a small raised 1, a slash and a small lowered 2).
 */
function figure(sh, v, x, y, h) {
    if (v.length > 1 && v !== '1/2') {
        const hh = v.length >= 3 ? h * 0.88 : h * 0.94;
        const chs = v.split(''), ws = chs.map((c) => (c === '1' ? 0.54 : 0.80) * hh), gap = hh * 0.11;
        const tot = ws.reduce((a, b) => a + b, 0) + gap * (chs.length - 1);
        let pen = x - tot / 2;
        chs.forEach((c, i) => { figure(sh, c, pen + ws[i] / 2, y, hh); pen += ws[i] + gap; });
        return;
    }
    const bar = (x0, y0, x1, y1) => sh.fill([[x + x0 * h, y + y0 * h], [x + x1 * h, y + y0 * h], [x + x1 * h, y + y1 * h], [x + x0 * h, y + y1 * h]]);
    if (v === '1/2') {
        figure(sh, '1', x - 13.4, y - 1.5, h * 0.80);
        sh.line(x - 5.4, y + 9.2, x + 2.4, y - 9.2, 3.1);
        figure(sh, '2', x + 11.4, y + 1.5, h * 0.80);
    } else if (v === '1') {
        sh.fill([[x - 0.30 * h, y - 0.5 * h], [x + 0.14 * h, y - 0.5 * h], [x + 0.14 * h, y - 0.25 * h], [x - 0.18 * h, y - 0.25 * h], [x - 0.30 * h, y - 0.32 * h]]);
        bar(-0.04, -0.5, 0.28, 0.5);
    } else if (v === '2') {
        bar(-0.42, -0.5, 0.40, -0.24); bar(0.14, -0.46, 0.42, 0.11); bar(-0.41, -0.12, 0.41, 0.12); bar(-0.42, -0.09, -0.14, 0.46); bar(-0.42, 0.24, 0.42, 0.5);
    } else if (v === '5') {
        bar(-0.42, -0.5, 0.42, -0.24); bar(-0.42, -0.5, -0.14, 0.09); bar(-0.42, -0.12, 0.40, 0.12); bar(0.14, -0.09, 0.42, 0.46); bar(-0.42, 0.24, 0.42, 0.5);
    } else {
        const box = (px, py, w, k, r) => { const dx = Math.abs(px) - w + r, dy = Math.abs(py) - k + r; return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - r; };
        for (let j = Math.floor(y - h / 2 - sh.oy) - 1; j <= Math.ceil(y + h / 2 - sh.oy) + 1; j++) {
            for (let i = Math.floor(x - h / 2 - sh.ox) - 1; i <= Math.ceil(x + h / 2 - sh.ox) + 1; i++) {
                const px = i + 0.5 + sh.ox - x, py = j + 0.5 + sh.oy - y;
                sh.plot(i, j, 0.5 - Math.max(box(px, py, 0.41 * h, 0.5 * h, 0.12 * h), -box(px, py, 0.14 * h, 0.24 * h, 0.04 * h)));
            }
        }
    }
}

function gaugeSheet(kind, opts) {
    const side = kind === 'oil' ? 1 : -1, Gc = C.GAUGE, r = gaugeRect(side), sh = new Sheet(r.w, 2 * r.h, r.x, r.y);
    const at = (p) => [G.mirrorX(p[0], side), p[1]], all = (pts) => pts.map(at), w = Gc.line.w;
    gaugeGlow(sh, r, side);

    // Cornice esterna sottile grigio-argento (doppia parete OEM, liscia dietro la tacca a V di 1/2 e 100)
    const upFull = G.gaugeCurve(Gc.line.upper), loFull = G.gaugeCurve(Gc.line.lower);
    const fullCurve = upFull.concat(loFull);
    const rimPts = [[143.5, 447.2]];
    for (let i = 0; i < fullCurve.length; i++) {
        const a = fullCurve[Math.max(0, i - 1)], b = fullCurve[Math.min(fullCurve.length - 1, i + 1)];
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        rimPts.push([fullCurve[i][0] - (dy / len) * 5.4, fullCurve[i][1] + (dx / len) * 5.4]);
    }
    rimPts.push([261.0, 647.3]);
    const rimSh = new Sheet(r.w, r.h, r.x, r.y);
    rimSh.poly(all(rimPts), 1.85);
    for (let i = 0; i < rimSh.data.length; i++) {
        if (rimSh.data[i] > 0) {
            const v = Math.round(rimSh.data[i] * 0.56);
            if (v > sh.data[i]) sh.data[i] = v;
        }
    }

    // Linea principale della scala + estremi colorati
    const L = gaugeLine(kind), N = Gc.notch, white = L.white;
    band(sh, all(white[0]), w, L.high ? [0] : []);
    band(sh, all(white[1]), w, [1]);
    band(sh, all(L.low), w, [0]);
    if (L.high) band(sh, all(L.high), w, [1]);

    // Tacca a V centrale (1/2 e 100) netta e vuota all'esterno
    sh.poly(all(N.pts), N.w);
    const up = white[0], lo = white[1];
    mitre(sh, at(up[up.length - 8]), at(N.pts[0]), at(N.pts[1]), w);
    mitre(sh, at(lo[8]), at(N.pts[2]), at(N.pts[1]), w);

    // Tacche intermedie (3/4 & 1/4 su diesel; 125 & 75 su olio) saldate direttamente al bordo
    const addSpike = (pts, axis, target, lenIn) => {
        let best = 0, bestD = 1e9;
        for (let i = 2; i + 2 < pts.length; i++) {
            const d = Math.abs(pts[i][axis] - target);
            if (d < bestD) { bestD = d; best = i; }
        }
        const p0 = pts[best], a = pts[best - 2], b = pts[best + 2];
        const dx = b[0] - a[0], dy = b[1] - a[1], L0 = Math.hypot(dx, dy) || 1;
        const tx = dx / L0, ty = dy / L0, nx = ty, ny = -tx;
        const p1 = [p0[0] + nx * lenIn, p0[1] + ny * lenIn];
        const h0 = 1.65, h1 = 0.65;
        sh.fill(all([
            [p0[0] - tx * h0, p0[1] - ty * h0],
            [p1[0] - tx * h1, p1[1] - ty * h1],
            [p1[0] + tx * h1, p1[1] + ty * h1],
            [p0[0] + tx * h0, p0[1] + ty * h0],
        ]));
    };
    addSpike(upFull, 1, kind === 'oil' ? 507.0 : 508.0, 9.0);
    addSpike(loFull, 0, kind === 'oil' ? 181.0 : 183.0, 8.5);

    // Angolo superiore con dente OEM e ritorno sfumato (rosso su olio, bianco su diesel)
    const R = Gc.returns;
    const topP = [140.5, 451.4], topDip = [145.8, 455.2], topTurn = [151.8, 449.2];
    sh.poly(all([topP, topDip, topTurn]), 3.0);
    mitre(sh, at(Gc.line.upper[3]), at(topP), at(topDip), 3.0);
    tail(sh, at(topTurn), at(R.top), R.w, R.level);
    if (kind === 'oil') tail(sh, at([150.0, 452.5]), at([188.0, 449.5]), [6.0, 1.8], 0.26);

    // Angolo inferiore con dente verso l'alto OEM e ritorno inclinato colorato + leggero bevel
    const botBase = [246.5, 641.9], botPeak = [251.5, 632.5], botTurn = [257.5, 636.8];
    sh.poly(all([botBase, botPeak, botTurn]), 3.2);
    mitre(sh, at([235.0, 641.9]), at(botBase), at(botPeak), 3.2);
    mitre(sh, at(botBase), at(botPeak), at(botTurn), 3.0);
    tail(sh, at(botTurn), at(R.bottom), [3.4, 1.9], 0.94);
    tail(sh, at([253.5, 639.2]), at([299.0, 624.8]), [5.8, 1.8], 0.30);

    // Cifre e simboli
    Gc.numbers[kind].forEach((v, i) => {
        const p = gaugeLabelPos(i / 2, side);
        figure(sh, v, p[0], p[1], Gc.labelCap);
    });
    const S = Gc.symbol, word = (opts && opts.word) || '', wp = at(S.word[kind]);
    if (word) sh.text(F.lbl, word, wp[0], wp[1], S.cap, { align: 'center', expand: 0.45 });
    if (kind === 'fuel') {
        fuelIcon(sh, S.pump[0], S.pump[1]);
        sh.fill([[S.arrow[0], S.arrow[1] - 5.2], [S.arrow[0] + 8.4, S.arrow[1]], [S.arrow[0], S.arrow[1] + 5.2]]);
    } else {
        const c = at(S.can);
        oilCan(sh, c[0] - 18, c[1] - 4, 1.02);
        sh.text(F.lbl, '\u00b0C', c[0] + 5, c[1] - 12, 17, { align: 'center', expand: 0.25 });
    }
    gaugeSweep(sh, r, side);
    return { rect: r, sheet: sh };
}

/**
 * The two symbols of the place left of the tyre block (PANELS.lim), one above the other in one sheet: M Track's LIM ASSIST (the
 * speedometer with its needle, LIM beside it, ASSIST under both) and the active cruise control's (a car from behind, the
 * speedometer in front of it, ASSIST under both at the very same place).
 */
function limRect() { const L = C.PANELS.lim; return { x: L.cx - L.w / 2, y: L.cy - L.h / 2 - L.rise, w: L.w, h: L.h + L.rise }; }
function limSheet() {
    const L = C.PANELS.lim, r = limRect(), sh = new Sheet(r.w, r.h * 2, r.x, r.y);
    const x = L.cx - L.size[0] / 2, y = L.cy - L.size[1] / 2, g = L.gauge, cx = x + g[0], cy = y + g[1];
    const at = (deg, k) => [cx + g[2] * k * Math.cos(deg * G.RAD), cy - g[2] * k * Math.sin(deg * G.RAD)];
    const arc = [];
    for (let d = 43; d <= 226; d += 6.1) arc.push(at(d, 1));
    sh.poly(arc.concat([at(226, 1), at(226, 0.76)]), g[3]);
    // the needle: a wedge from the upper left, thick at the hub
    const a = at(136, 0.68), b = at(-44, 0.2), n = [Math.SQRT1_2, -Math.SQRT1_2];
    sh.fill([[a[0] - n[0] * 1.7, a[1] - n[1] * 1.7], [a[0] + n[0] * 1.7, a[1] + n[1] * 1.7], [b[0] + n[0] * 3, b[1] + n[1] * 3], [b[0] - n[0] * 3, b[1] - n[1] * 3]]);
    sh.text(F.lbl, 'LIM', x + L.lim[0], y + L.lim[1], L.cap, { fit: L.lim[2], expand: 0.55 });
    const assist = () => sh.text(F.lbl, 'ASSIST', x + L.assist[0], y + L.assist[1], L.cap, { fit: L.assist[2], expand: 0.55 });
    assist();
    // the lower half: the sheet's origin one symbol higher. Points as measured on a photo of BMW's, in units of ASSIST's
    // width / 420 from its lower left corner (x 50, y 485)
    sh.oy -= r.h;
    const k = L.assist[2] / 420, at2 = (a, b) => [x + L.assist[0] + (a - 50) * k, y + L.assist[1] + (b - 485) * k];
    const part = (pts, w) => sh.poly(pts.map((p) => at2(p[0], p[1])), w * k);
    part([[60, 132], [98, 57], [222, 57], [262, 132]], 24);                 // the roof and its pillars
    part([[82, 106], [246, 106]], 22);                                    // the window's lower edge
    part([[240, 112], [286, 148]], 24);
    sh.fill([at2(37, 128), at2(88, 128), at2(84, 232), at2(37, 232)]);        // the left side and wheel; the right one is behind the gauge
    part([[88, 122], [108, 144]], 20);
    part([[136, 183], [212, 183]], 27);                                   // the number plate
    const dial = [];
    for (let d = 58; d <= 180; d += 6.1) dial.push([385 + 139 * Math.cos(d * G.RAD), 306 - 139 * Math.sin(d * G.RAD)]);
    part(dial.concat([[246, 306], [276, 306]]), 27);
    const n0 = at2(316, 226), n1 = at2(368, 304);
    sh.line(n0[0], n0[1], n1[0], n1[1], 26 * k); sh.disc(n1[0], n1[1], 21 * k);
    assist();
    sh.oy += r.h;
    sh.glow(r.h, r.h, 2.6, 0.5);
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
    // Top 132 x 38: coolant thermometer (20,19), turbo snail (58,19), BC route (92,19), BC clock (118,19)
    sh.line(20, 5, 20, 22, 2.8);
    sh.disc(20, 23, 3.8);
    [8, 12.5, 17].forEach((yy) => sh.line(23, yy, 27.5, yy, 1.9));
    sh.poly([[7, 29], [11.5, 27], [16, 29], [20.5, 27], [25, 29], [29.5, 27], [33, 29]], 1.9);
    sh.poly([[9, 33.5], [14, 31.8], [20, 33.5], [26, 31.8], [31, 33.5]], 1.8);
    sh.ring(58, 21, 11.2, 3.0);
    sh.line(47, 11, 60, 11, 3.8);
    sh.disc(58, 21, 3.0);
    for (let j = 0; j < 6; j++) {
        const a = j * Math.PI / 3;
        sh.poly([[58 + Math.cos(a) * 2.5, 21 + Math.sin(a) * 2.5], [58 + Math.cos(a + 0.35) * 6, 21 + Math.sin(a + 0.35) * 6], [58 + Math.cos(a + 0.65) * 9, 21 + Math.sin(a + 0.65) * 9]], 1.7);
    }
    sh.disc(81.5, 19, 2.3);
    sh.line(85.5, 19, 97, 19, 2.1);
    sh.poly([[93.5, 15.5], [97.5, 19], [93.5, 22.5]], 2.0);
    sh.line(101, 12.5, 101, 25.5, 2.2);
    sh.ring(118, 20, 9.5, 2.1);
    sh.line(115, 8, 121, 8, 2.1);
    sh.line(118, 8.5, 118, 11, 2.0);
    sh.line(118, 20, 118, 14, 2.0);
    sh.line(118, 20, 123, 22.5, 1.9);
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

module.exports = { limRect, limSheet, panelSheet, bracketRect, gaugeRect, mirrorRect, numeralPos, bracketSheet, gaugeLine, gaugeSheet, gaugeLabelPos };
