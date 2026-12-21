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

const hex2 = (v) => { const n = Math.max(0, Math.min(255, Math.round(v * 255))); return (n < 16 ? '0' : '') + n.toString(16); };
const hex = (c, k, a) => '#' + hex2(c[0] * (k || 1)) + hex2(c[1] * (k || 1)) + hex2(c[2] * (k || 1)) + (a !== undefined ? hex2(a) : '');
const num = (v) => typeof v === 'number' && isFinite(v);

// The head unit uses the kit's image recorder, not the cluster's shader.
// Cache just the last view and keep the same image id as doors change.
let lastDoor = 0;
function drawDoor(cv, mask, x, y, k) {
    const id = 21, car = C.PANELS.doorCar, w = car.w, h = car.h;
    if (lastDoor !== mask) {
        const pixels = require('./mt_door_art').pixels();
        const frame = Buffer.alloc(w * h * 4);
        const row = mask === 2 ? 2 * h : mask >= 4 ? h : 0, flip = mask === 2 || mask === 8;
        for (let j = 0; j < h; j++) {
            for (let i = 0; i < w; i++) {
                const src = ((row + j) * w + (flip ? w - 1 - i : i)) * 4, dst = (j * w + i) * 4;
                // The kit's software renderer treats image() as opaque.
                const a = pixels[src + 3] / 255;
                for (let c = 0; c < 3; c++) frame[dst + c] = pixels[src + c] * a + (c === 2 ? 4 : 3) * (1 - a);
                frame[dst + 3] = 255;
            }
        }
        require('./kit/record').setImage(id, w, h, frame);
        lastDoor = mask;
    }
    cv.image(id, x, y, w * k, h * k);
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
    // Both side dials share the cluster's scale paths and needle positions.
    const dialRail = G.gaugeCurve(C.GAUGE.rail);
    const dial = (side, v) => {
        const gauge = C.GAUGE, kind = side > 0 ? 'oil' : 'fuel', P = Pz(side > 0 ? 'right' : 'left');
        const stroke = (pts, colour) => cv.polyline(pts.map((p) => P(G.mirrorX(p[0], side), p[1])), Math.max(1, 2.4 * k), hex(colour));
        stroke(dialRail, pal.silver);
        stroke(gauge.bottom, side > 0 ? pal.cold : pal.red);
        stroke(gauge.top, side > 0 ? pal.red : pal.silver);
        gauge.marks.forEach((mark) => stroke(mark, pal.silver));
        if (v >= 0) {
            const p = G.gaugePoint(v, side), d = G.gaugeDir(v, side), len = gauge.pointer.len * 0.8;
            const a = P(p[0], p[1]), b = P(p[0] + d[0] * len, p[1] + d[1] * len);
            cv.line(a[0], a[1], b[0], b[1], Math.max(2, gauge.pointer.w * k), hex(pal.red));
        }
        gauge.numbers[kind].forEach((label, i) => {
            const pos = S.gaugeLabelPos(i / 2, side), at = P(pos[0], pos[1] + gauge.labelCap / 2);
            cv.text(label, at[0], at[1], gauge.labelCap * k * 1.42, hex(pal.value), { align: 'center', font: 'num', literal: true });
        });
    };
    if (view) {
        dial(-1, view.uniforms.fuel.u_value[0]);
        dial(1, view.uniforms.oil.u_value[0]);
        const tx = view.texts, CE = C.CENTRE;
        const levels = view.uniforms.bg.u_setup;
        if (levels[0] >= 0) levels.forEach((v, i) => {
            for (let j = 0; j < (i === 3 ? 2 : 3); j++) {
                const SU = C.PANELS.setup, x = SU.x - 4 + SU.pitch * j, y = SU.top + SU.barY + SU.rowH * i;
                const color = j + 1 === v ? (i < 2 ? '#ff4040' : '#ffffff') : hex(pal.silver, v ? 0.88 : 0.25);
                const PR = Pz('right'); cv.quad([PR(x, y + 4), PR(x + 8, y - 4), PR(x + SU.bar + 8, y - 4), PR(x + SU.bar, y + 4)], color);
            }
        });
        if (bgU.u_msg[0] === 3) {
            const car = C.PANELS.doorCar, pos = P(car.x, car.y);
            drawDoor(cv, bgU.u_msg[1], pos[0], pos[1], k);
            const bar = C.PANELS.message, lip = P(bar.cx - bar.half, bar.y - 15);
            cv.roundRect(lip[0], lip[1], 2 * bar.half * k, 102 * k, 12 * k, '#24252d');
            cv.fillRect(lip[0] + 8, lip[1], 2 * bar.half * k - 16, 2, '#e6e7ea');
        } else if (view.show.centre !== false) {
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
            const xx = typeof s.x === 'number' ? s.x : spec.x, p = Pz(spec.zoom)(xx, spec.baseline);
            const isNum = spec.face === 'num', zk = (G.zoomOf(spec.zoom) || { k: 1 }).k;
            cv.text(s.text, p[0], p[1], Math.max(8, spec.cap * k * zk * (isNum ? 1.42 : 1.45) * (s.scale || 1)), hex([s.color[0], s.color[1], s.color[2]]),
                { align: spec.align, font: isNum ? 'num' : (spec.name === 'mode' ? 'bold' : 'label'), literal: true });
        });
        if (tx.demo && tx.demo.text) { const dp = PC(960, V.TEXT.demo.baseline); cv.text('DEMO', dp[0], dp[1], 15 * k * 1.6, hex(pal.warn), { align: 'center', font: 'bold', spacing: 3, literal: true }); }
    }
}

module.exports = { draw, hex };
