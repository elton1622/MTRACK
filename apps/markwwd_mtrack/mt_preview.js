'use strict';
/**
 * mt_preview.js - a live miniature of the M Track cluster for the centre screen, drawn with the MGU App Kit's
 * 2D canvas (the centre screen cannot run the cluster's shaders). Same geometry (mt_geom.js) and values as the
 * real theme, simplified: the rev brackets with ticks, numerals and the pointer, gear and speed, shift lights,
 * the dials and every text the cluster shows.
 * Node 8.
 *
 *   draw(cv, x, y, scale, m)   m: engine.previewModel() ({ view, t, sc, cold, rpm, shift, mode, get })
 */
const C = require('./mt_config');
const G = require('./mt_geom');
const V = require('./mt_view');
const S = require('./mt_sheets');
const Door = require('./mt_door');

const hex2 = (v) => { const n = Math.max(0, Math.min(255, Math.round(v * 255))); return (n < 16 ? '0' : '') + n.toString(16); };
const hex = (c, k, a) => '#' + hex2(c[0] * (k || 1)) + hex2(c[1] * (k || 1)) + hex2(c[2] * (k || 1)) + (a !== undefined ? hex2(a) : '');
const num = (v) => typeof v === 'number' && isFinite(v);

const INK = '#ffffff';
/** The small car of a door message about (x, y): its open doors (1 FL, 2 FR, 4 RL, 8 RR) as strokes `w` px wide. */
function doorCar(cv, P, k, at, mask, w) {
    const icon = P(at[0], at[1]);
    cv.roundRect(icon[0] - 12 * k, icon[1] - 26 * k, 24 * k, 52 * k, 5 * k, INK);
    [-13, 12].forEach((dy) => cv.fillRect(icon[0] - 8 * k, icon[1] + dy * k, 16 * k, 5 * k, '#24242a'));
    [1, 2, 4, 8].forEach((bit, i) => {
        if (!(mask & bit)) return;
        const s = i % 2 ? 1 : -1, y = icon[1] + (i < 2 ? -11 : 2) * k;
        cv.line(icon[0] + s * 12 * k, y, icon[0] + s * 23 * k, y + 8 * k, w * k, INK);
    });
}
/** The warning triangle about (x, y): 1 white, 2 amber, 3 red. */
function triangle(cv, P, k, at, level) {
    const t = P(at[0], at[1]), color = level === 3 ? '#ff3326' : level === 2 ? '#ffb819' : INK, top = [t[0], t[1] - 17 * k];
    cv.polyline([top, [t[0] - 18 * k, t[1] + 14 * k], [t[0] + 18 * k, t[1] + 14 * k], top], 3.5 * k, color);
    cv.text('!', t[0], t[1] + 8 * k, 21 * k, color, { align: 'center', font: 'bold', literal: true });
}
/** M Track's own message bar (u_msg style 1): its line, and the car while a door is open (the message is a text layer). */
function messageBar(cv, P, k, msg) {
    const b = C.PANELS.message, a = P(b.cx - b.half + b.r, b.y), e = P(b.cx + b.half - b.r, b.y), d = b.r * 0.7 * k;
    cv.polyline([[a[0] - b.r * k, a[1] + d], [a[0], a[1]], [e[0], e[1]], [e[0] + b.r * k, e[1] + d]], Math.max(1, 3 * k), INK);
    if (msg[1]) doorCar(cv, P, k, b.icon, msg[1], 3);
}
/** Where BMW's own door picture shows through (styles 2 and 3): an outline, as for its badge; the miniature cannot show it. */
function doorWindow(cv, P, k, bottom) {
    const t = C.CAR.doorWindow.top, y = t.y, a = P(t.x, y), c = P(t.x + t.w / 2, y + (bottom - y) / 2);
    cv.strokeRoundRect(a[0], a[1], t.w * k, (bottom - y) * k, 4, 1, '#ffffff30');
    cv.text('BMW\'s door picture', c[0], c[1], Math.max(9, 24 * k), '#8d929c', { align: 'center', literal: true });
}
/**
 * M Track's own door picture (style 4) in the miniature: the car of tools/door_car.js in a few flat shapes, as the page's
 * GPU surface draws shapes only. Points in the picture's pixels (PANELS.doorCar); a shape is a colour and its quads.
 */
const CAR_FAR = {
    FR: [[[241, 110], [243, 48], [292, 14], [310, 101]], [[292, 14], [323, 7], [321, 44], [310, 101]]],
    RR: [[[300, 128], [314, 31], [384, 29], [394, 54]], [[300, 128], [394, 54], [351, 124], [330, 126]]],
};
const CAR_NEAR = {
    hood: [[[121, 79], [219, 52], [183, 28], [84, 54]], [[84, 54], [183, 28], [151, 14], [63, 36]], [[63, 36], [71, 28], [127, 13], [151, 14]]],
    FL: [[[97, 78], [110, 69], [115, 100], [88, 96]], [[88, 95], [115, 98], [116, 139], [94, 163]], [[82, 112], [88, 95], [94, 163], [79, 181]], [[74, 123], [82, 112], [79, 181], [74, 172]],
        [[79, 80], [97, 78], [88, 95], [78, 92]]],
    RL: [[[139, 100], [156, 83], [155, 188], [150, 185]], [[139, 100], [150, 185], [141, 153], [134, 132]], [[156, 83], [171, 72], [175, 120], [176, 169]], [[156, 83], [176, 169], [155, 188], [155, 186]]],
    tail: [[[321, 93], [341, 58], [374, 38], [400, 68]], [[374, 38], [452, 15], [435, 30], [400, 68]]],
};
const CAR_BODY = [
    ['#7d7a72', [[40, 78], [80, 58], [180, 46], [116, 77]]],                                                             // bonnet
    ['#5c5a55', [[38, 84], [40, 78], [116, 76], [118, 151]], [[38, 84], [118, 151], [80, 143], [44, 125]]],              // front wing
    ['#6b6862', [[116, 80], [258, 124], [222, 197], [118, 152]]],                                                        // doors
    ['#a09d92', [[116, 80], [180, 46], [250, 31], [310, 96]], [[250, 31], [345, 55], [400, 80], [310, 96]], [[116, 80], [310, 96], [306, 131], [258, 125]],
        [[310, 96], [400, 80], [345, 181], [306, 130]]],                                                                 // roof, pillars
    ['#7d7a73', [[256, 124], [306, 130], [345, 181], [322, 216]], [[256, 124], [322, 216], [280, 221], [222, 197]], [[345, 181], [438, 160], [433, 190], [322, 218]]],   // rear side, bumper
    ['#1c1c20', [[122, 82], [160, 61], [205, 64], [188, 104]], [[192, 105], [208, 65], [252, 78], [254, 122]], [[259, 84], [285, 95], [304, 129], [259, 123]],
        [[322, 107], [400, 81], [433, 118], [344, 144]]],                                                                // glass
];
const CAR_BOOT = ['#59564f', [[344, 144], [433, 118], [428, 160], [353, 182]]], CAR_LAMP = ['#e0402c', [[308, 153], [342, 160], [346, 172], [316, 172]]];
const CAR_IN = { hood: [[48, 76], [160, 47], [180, 47], [116, 77]], FL: [[118, 82], [190, 64], [181, 104], [168, 164]], RL: [[202, 67], [253, 82], [253, 126], [214, 183]], tail: [[322, 107], [400, 81], [430, 154], [352, 182]] };
const CAR_IN2 = { FL: [[118, 82], [168, 164], [118, 148], [118, 120]], RL: [[202, 67], [214, 183], [168, 164], [181, 104]] };
function doorPicture(cv, P, k, mask) {
    const r = C.PANELS.doorCar, at = (q) => q.map((p) => P(r.x + p[0], r.y + p[1]));
    const fill = (c, quads) => quads.forEach((q) => cv.quad(at(q), c));
    const red = (quads) => fill('#ef3529', quads);
    const isOpen = (n) => mask & Door.BIT[n];
    Object.keys(CAR_FAR).forEach((n) => { if (isOpen(n)) red(CAR_FAR[n]); });
    CAR_BODY.forEach((s) => fill(s[0], s.slice(1)));
    if (!isOpen('tail')) fill(CAR_BOOT[0], [CAR_BOOT[1]]);
    fill(CAR_LAMP[0], [CAR_LAMP[1]]);
    Object.keys(CAR_IN).forEach((n) => { if (isOpen(n)) fill('#17171b', [CAR_IN[n]].concat(CAR_IN2[n] ? [CAR_IN2[n]] : [])); });
    [[62, 122, 15, 24], [249, 197, 21, 30]].forEach((w) => {
        const ring = (s) => { const o = []; for (let i = 0; i <= 12; i++) { const a = i * Math.PI / 6; o.push([w[0] + s * (w[2] * Math.cos(a) + 0.16 * w[3] * Math.sin(a)), w[1] + s * w[3] * Math.sin(a)]); } return o; };
        const tyre = ring(1.12);
        for (let i = 0; i < 6; i++) cv.quad(at([tyre[i], tyre[i + 1], tyre[11 - i], tyre[12 - i]]), '#1b1b1e');
        cv.polyline(at(ring(0.86)), Math.max(1, 5 * k), '#d8d8d4');
    });
    Object.keys(CAR_NEAR).forEach((n) => { if (isOpen(n)) red(CAR_NEAR[n]); });
}
// The notice under the picture. (BMW's own car above it, style 3, cannot be shown here.)
function doorNotice(cv, P, k, msg) {
    const n = C.PANELS.doorNotice, lip = P(n.cx - n.half, n.lip), ink = INK;
    cv.card(lip[0], lip[1], n.half * 2 * k, (720 - n.lip) * k, 18 * k,
        [[0, '#797981'], [0.46, '#3c3b42'], [1, '#030304']]);
    const edge = [];
    for (let x = -n.half; x <= n.half; x += 7) {
        const d = Math.max(0, Math.abs(x) - n.half + 49);
        edge.push(P(n.cx + x, n.lip + 0.0085 * d * d));
    }
    cv.polyline(edge, Math.max(1, 5 * k), ink);
    const label = P(n.cx, n.baseline);
    cv.text(n.texts[msg[1] % 16 ? 0 : msg[1] & 16 ? 1 : 2], label[0], label[1], 35 * k, ink, { font: 'bold', literal: true, align: 'center' });
    doorCar(cv, P, k, n.icon, msg[1], 5);
}

function draw(cv, x0, y0, k, m) {
    const P = (x, y) => [x0 + x * k, y0 + y * k];
    // the cluster's size groups (C.ZOOM): a design point of a group onto the miniature
    const Pz = (group) => { const z = G.zoomOf(group); return (x, y) => { const q = G.toPanel(z, x, y); return P(q[0], q[1]); }; };
    const PC = Pz('centre'), ZK = (G.zoomOf('centre') || { k: 1 }).k;
    const W = C.PANEL.w, H = C.PANEL.h;
    cv.roundRect(x0 - 6, y0 - 6, W * k + 12, H * k + 12, 14, '#0a0b0e');
    cv.roundRect(x0, y0, W * k, H * k, 10, '#030304');
    if (!m || !m.sc) return;
    const pal = V.palette(m.get);
    const sc = m.sc, view = m.view, B = C.BRACKET;
    const rpmF = num(m.rpm) ? Math.max(0, Math.min(1, m.rpm / sc.max)) : -1;
    const warnF = sc.warn / sc.max, redF = sc.redline / sc.max;
    const fill = m.get('revFill') || 'trail';
    // Simplified wing panels and top emblem for the head-unit miniature.
    [-1, 1].forEach((side) => {
        for (let i = 0; i < 16; i++) {
            const edge = (j) => {
                const y = 172 + j * 25;
                const x = G.wingEdgeX(y) + 7;
                const PS = Pz(side < 0 ? 'left' : 'right'); return [PS(G.mirrorX(x, side), y), PS(G.mirrorX(524, side), y)];
            };
            const a = edge(i), b = edge(i + 1);
            cv.quad([a[0], a[1], b[1], b[0]], '#07182c');
        }
    });
    // where the car's own badge, AUTO H and (P) show through (M Track draws none of them)
    const bgU = (m.view && m.view.uniforms.bg) || {};
    [bgU.u_badgeWin, bgU.u_holdWin, bgU.u_parkWin].forEach((w) => {
        if (w && w[2] > 0) { const a = P(w[0], w[1]); cv.strokeRoundRect(a[0], a[1], w[2] * k, w[3] * k, 4, 1, '#ffffff30'); }
    });
    // the rev brackets: the band in slices, the zones, the fill, the contours, ticks, numerals, the pointer
    const N = 48;
    [-1, 1].forEach((side) => {
        const X = (x) => G.mirrorX(x, side);
        for (let i = 0; i < N; i++) {
            const ya = B.top + (B.bottom - B.top) * i / N, yb = B.top + (B.bottom - B.top) * (i + 1) / N;
            const s = G.bracketS((ya + yb) / 2);
            let col = [pal.unlit[0] * 1.3, pal.unlit[1] * 1.3, pal.unlit[2] * 1.3];
            if (rpmF >= 0 && s <= rpmF && fill !== 'pointer') {
                const k2 = fill === 'full' ? 0.36 : 0.46 * Math.exp(-(rpmF - s) * G.bracketLen / 72);
                col = [col[0] + (pal.lit[0] - col[0]) * k2, col[1] + (pal.lit[1] - col[1]) * k2, col[2] + (pal.lit[2] - col[2]) * k2];
            }
            const q = [[X(G.bracketOuterX(ya)), ya], [X(G.bracketInnerX(ya)), ya], [X(G.bracketInnerX(yb)), yb], [X(G.bracketOuterX(yb)), yb]].map((p) => PC(p[0], p[1]));
            cv.quad(q, hex(col));
            // the warning and red zones glow along the outer edge only
            if (s >= warnF) {
                const z = [[X(G.bracketOuterX(ya)), ya], [X(G.bracketOuterX(ya) + G.bracketWidth(ya) * 0.3), ya], [X(G.bracketOuterX(yb) + G.bracketWidth(yb) * 0.3), yb], [X(G.bracketOuterX(yb)), yb]].map((p) => PC(p[0], p[1]));
                cv.quad(z, hex(s >= redF ? pal.red : pal.warn, 0.8));
            }
        }
        const outer = [], inner = [];
        for (let y = B.top; y <= B.bottom; y += 12) { outer.push(PC(X(G.bracketOuterX(y)), y)); inner.push(PC(X(G.bracketInnerX(y)), y)); }
        cv.polyline(outer, Math.max(1, 2.2 * k * ZK), hex(pal.silver));
        cv.polyline(inner, Math.max(1, 1 * k), hex(pal.silver, 0.5));
        cv.polyline(outer.map((pt) => [pt[0] - side * 9 * k, pt[1]]), Math.max(1, k), hex(pal.silver));
        G.scaleMarks(sc.max).forEach((mk) => {
            const y = G.bracketY(mk.s), xo = G.bracketOuterX(y), w = G.bracketWidth(y);
            if (mk.s > 0.004 && mk.s < 0.996) { const a = PC(X(xo + 2), y), b = PC(X(xo + w * (mk.major ? B.tick.major : B.tick.minor)), y); cv.line(a[0], a[1], b[0], b[1], Math.max(1, 2.4 * k), hex(pal.value)); }
            if (mk.label === null) return;
            const n = S.numeralPos(mk.s, side), pp = PC(n.x, n.baseline);
            cv.text(mk.label, pp[0], pp[1], B.numeral.cap * k * ZK * 1.42, hex(pal.value), { align: n.align, font: 'num', literal: true });
        });
        if (rpmF >= 0) {
            const half = B.pointer.h / 2;   // the view's clamp
            const y = Math.max(B.top + half, Math.min(B.bottom - half, G.bracketY(rpmF)));
            const a = PC(X(G.bracketOuterX(y) - 1), y), b = PC(X(G.bracketInnerX(y) + 1), y);
            cv.line(a[0], a[1], b[0], b[1], Math.max(2, B.pointer.h * k * ZK), hex(pal.red));
        }
    });
    // shift lights (dark until lit; none when switched off; white when mono, red at the shift point)
    const lit = m.shift ? m.shift.lit : 0, flash = m.shift && (m.shift.atPoint || m.shift.flash);
    const mono = m.get('shiftStyle') === 'mono';
    for (let i = 0; m.get('shiftLights') !== false && i < C.SHIFT.perSide; i++) {
        const on = flash ? m.shift.on : i < lit;
        if (!on) continue;
        const t = i / (C.SHIFT.perSide - 1);
        const col = flash ? pal.red : mono ? pal.lit : (t < 0.5 ? pal.warn : t < 0.8 ? [1, 0.4, 0.1] : pal.red);
        [-1, 1].forEach((side) => cv.quad(G.shiftSegment(i, side).map((p) => P(p[0], p[1])), hex(col)));
    }
    // Both side dials share the cluster's scale lines and needle positions.
    const dial = (side, v, zone) => {
        const gauge = C.GAUGE, kind = side > 0 ? 'oil' : 'fuel', P = Pz(side > 0 ? 'right' : 'left'), L = S.gaugeLine(kind);
        const at = (p) => P(G.mirrorX(p[0], side), p[1]);
        const stroke = (pts, w, colour, alpha) => cv.polyline(pts.map(at), Math.max(1, w * k), hex(colour, alpha));
        const low = side > 0 ? pal.cold : pal.red, first = gauge.line.upper[0], last = gauge.line.lower[gauge.line.lower.length - 1];
        const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        gauge.ticks[kind].forEach((t, i) => stroke(t, gauge.ticks.w, i > 1 ? pal.red : pal.silver));
        if (v >= 0) {
            // the fill's light edge from the needle to empty, and the needle: the piece up to its fold, then the rest
            const edge = [];
            for (let s = v; s > 0; s -= 0.04) edge.push(G.gaugePoint(s, -1));
            const colour = zone[3] ? pal.warn : side > 0 && v >= zone[1] ? (v >= zone[2] ? pal.red : pal.warn) : pal.silver;
            if (edge.length > 1) stroke(edge.concat([G.gaugePoint(0, -1), gauge.edge[0], mid(gauge.edge[0], gauge.edge[1])]), gauge.rim, colour, 0.75);
            const n = G.gaugeNeedle(v), part = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            const u = n.upper, l = n.lower, colour_ = (g) => hex([pal.red[0], pal.red[1] + g, pal.red[2] + 0.07]);
            cv.quad([u[1], part(u[1], u[2], 0.7), part(l[1], l[2], 0.7), l[1]].map(at), colour_(0.16));
            cv.quad([u[0], u[1], l[1], l[0]].map(at), colour_(0.23));
        }
        L.white.forEach((pts) => stroke(pts, gauge.line.w, pal.value));
        stroke(gauge.notch.pts, gauge.notch.w, pal.value);
        stroke(L.low, gauge.line.w, low);
        if (L.high) stroke(L.high, gauge.line.w, pal.red);
        stroke([first, mid(first, gauge.returns.top)], gauge.returns.w[0], side > 0 ? pal.red : pal.value, 0.6);
        stroke([last, mid(last, gauge.returns.bottom)], gauge.returns.w[0], low, 0.6);
        gauge.numbers[kind].forEach((label, i) => {
            const pos = S.gaugeLabelPos(i / 2, side), at_ = P(pos[0], pos[1] + gauge.labelCap / 2);
            cv.text(label, at_[0], at_[1], gauge.labelCap * k * 1.42, hex(pal.value), { align: 'center', font: 'num', literal: true });
        });
        const word = side > 0 ? (v >= 0 && v < zone[0] ? 'COLD' : '') : m.sc.profile === 'diesel' ? 'DIESEL' : '', w = at(gauge.symbol.word[kind]);
        if (word) cv.text(word, w[0], w[1], gauge.symbol.cap * k * 1.42, hex(zone[3] ? pal.warn : pal.label), { align: 'center', font: 'lbl', literal: true });
    };
    if (view) {
        dial(-1, view.uniforms.fuel.u_value[0], view.uniforms.fuel.u_zone);
        dial(1, view.uniforms.oil.u_value[0], view.uniforms.oil.u_zone);
        const tx = view.texts, CE = C.CENTRE;
        if (bgU.u_msg[3] && tx.limit.text) {
            const sign = C.PANELS.limit, p = P(sign.cx, sign.cy), radius = sign.r * k;
            cv.circle(p[0], p[1], radius, '#f5f5f5');
            cv.circle(p[0], p[1], radius * sign.ring[1], '#db0f14');
            cv.circle(p[0], p[1], radius * sign.ring[0], '#f5f5f5');
        }
        if (view.show.lim) {
            // LIM ASSIST: its speedometer, LIM beside it, ASSIST under both
            const L = C.PANELS.lim, U = view.uniforms.lim, x = L.cx - L.size[0] / 2, y = L.cy - L.size[1] / 2, g = L.gauge, col = hex(U.u_col), arc = [];
            for (let d = 43; d <= 226; d += 15.25) arc.push(P(x + g[0] + g[2] * Math.cos(d * G.RAD), y + g[1] - g[2] * Math.sin(d * G.RAD)));
            cv.polyline(arc, Math.max(1, g[3] * k), col);
            const a = P(x + g[0] - 8, y + g[1] - 8), b = P(x + g[0] + 2.5, y + g[1] + 2.5);
            cv.line(a[0], a[1], b[0], b[1], Math.max(1, 5 * k), col);
            [['LIM', L.lim, true], ['ASSIST', L.assist, U.u_part[0] > 0]].forEach((w) => {
                if (!w[2]) return;
                const p = P(x + w[1][0] + w[1][2] / 2, y + w[1][1]);
                cv.text(w[0], p[0], p[1], L.cap * k * 1.22, col, { align: 'center', font: 'bold', literal: true });
            });
            const s = P(L.cx, L.set.baseline);
            if (tx.limSet.text) cv.text(tx.limSet.text, s[0], s[1], L.set.cap * k * 1.42, col, { align: 'center', font: 'lbl', literal: true });
        }
        const levels = view.uniforms.bg.u_setup;
        if (levels[0] >= 0) levels.forEach((v, i) => {
            for (let j = 0; j < (i === 3 ? 2 : 3); j++) {
                const SU = C.PANELS.setup, x = SU.x - 4 + SU.pitch * j, y = SU.top + SU.barY + SU.rowH * i;
                const color = j + 1 === v ? (i < 2 ? '#ff4040' : '#ffffff') : hex(pal.silver, v ? 0.88 : 0.25);
                const PR = Pz('right'); cv.quad([PR(x, y + 4), PR(x + 8, y - 4), PR(x + SU.bar + 8, y - 4), PR(x + SU.bar, y + 4)], color);
            }
        });
        // the message bar, or the notice with the door picture (BMW's: where it is); the triangle by itself too
        const msg = bgU.u_msg, style = msg[0], notice = style > 2;
        if (style === 4) doorPicture(cv, P, k, msg[1]);
        else if (style > 1) doorWindow(cv, P, k, notice ? C.PANELS.doorNotice.tri[1] - 24 : C.CAR.doorWindow.bottom.y + C.CAR.doorWindow.bottom.h);
        if (notice) doorNotice(cv, P, k, msg);
        else if (style === 1) messageBar(cv, P, k, msg);
        if (msg[2]) triangle(cv, P, k, notice ? C.PANELS.doorNotice.tri : C.PANELS.message.tri, msg[2]);
        if (view.show.centre !== false) {
            // gear, setup bars, rule, speed
            const gg = V.gearGlyphs(m.t || {});
            const gp = PC(CE.gear.x, CE.gear.baseline), spd = PC(CE.speed.x, CE.speed.baseline);
            cv.text(gg.big, gp[0], gp[1], CE.gear.cap * k * ZK * 1.42, hex(m.shift && m.shift.atPoint && m.shift.on && m.get('gearFlash') !== false ? pal.red : pal.value), { align: 'center', font: 'gear', literal: true });
            if (gg.small) { const sp = PC(CE.gear.x - 62, CE.gear.baseline - CE.gear.cap + CE.stage.cap); cv.text(gg.small, sp[0], sp[1], CE.stage.cap * k * ZK * 1.42, hex(pal.silver), { align: 'right', font: 'gear', literal: true }); }
            const st = view.uniforms.centre.u_stack;
            for (let j = 0; j < 3; j++) {
                const y = st[1] - CE.stack.bar - j * (CE.stack.bar + CE.stack.barGap), a = PC(st[0], y);
                cv.roundRect(a[0], a[1], (CE.stack.w - Math.abs(j - 1) * 6) * k, CE.stack.bar * k, CE.stack.bar * k / 2, hex(pal.silver, j < st[2] ? 1 : 0.2));
            }
            const ra = PC(960 - CE.rule.half, CE.rule.y);
            cv.fillRect(ra[0], ra[1], CE.rule.half * 2 * k, 1, hex(pal.silver, 0.5));
            cv.text(m.speedText || '', spd[0], spd[1], CE.speed.cap * k * ZK * 1.42, hex(pal.value), { align: 'center', font: 'num', literal: true });
        }
        // every text layer that shows something
        V.TEXTS.forEach((spec) => {
            const s = tx[spec.name];
            if (!s || !s.text || (spec.name === 'demo')) return;
            if (V.STRIP_TEXTS.indexOf(spec.name) >= 0 && view.show.strip === false) return;
            // a smaller string keeps its baseline, or (mid) its middle
            const lift = s.mid ? spec.cap * (1 - (s.scale || 1)) / 2 : 0;
            const xx = typeof s.x === 'number' ? s.x : spec.x, p = Pz(spec.zoom)(xx, spec.baseline - lift);
            const isNum = spec.face === 'num', zk = (G.zoomOf(spec.zoom) || { k: 1 }).k;
            cv.text(s.text, p[0], p[1], Math.max(8, spec.cap * k * zk * (isNum ? 1.42 : 1.45) * (s.scale || 1)), hex([s.color[0], s.color[1], s.color[2]]),
                { align: spec.align, font: isNum ? 'num' : (spec.name === 'mode' ? 'bold' : 'label'), literal: true });
        });
        if (tx.demo && tx.demo.text) { const dp = PC(960, V.TEXT.demo.baseline); cv.text('DEMO', dp[0], dp[1], 15 * k * 1.6, hex(pal.warn), { align: 'center', font: 'bold', spacing: 3, literal: true }); }
    }
}

module.exports = { draw, hex };
