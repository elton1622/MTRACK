'use strict';
/**
 * tp_preview.js - a live miniature of the Track+ cluster for the centre screen, drawn with the MGU App Kit's
 * 2D canvas (the centre screen cannot run the cluster's shaders). Same geometry (tp_geom.js) and values as the
 * real theme, simplified: segments, ticks, numerals, gear and speed, shift lights, gauges and the panels' values.
 * Node 8.
 *
 *   draw(cv, x, y, scale, m)   m: engine.previewModel() ({ view, t, sc, cold, rpm, shift, mode, get })
 */
const C = require('./tp_config');
const G = require('./tp_geom');
const V = require('./tp_view');

const hex2 = (v) => { const n = Math.max(0, Math.min(255, Math.round(v * 255))); return (n < 16 ? '0' : '') + n.toString(16); };
const hex = (c, k, a) => '#' + hex2(c[0] * (k || 1)) + hex2(c[1] * (k || 1)) + hex2(c[2] * (k || 1)) + (a !== undefined ? hex2(a) : '');
const num = (v) => typeof v === 'number' && isFinite(v);

function draw(cv, x0, y0, k, m) {
    const P = (x, y) => [x0 + x * k, y0 + y * k];
    const pal = V.palette(m.get);
    const W = C.PANEL.w, H = C.PANEL.h;
    cv.roundRect(x0 - 6, y0 - 6, W * k + 12, H * k + 12, 14, '#0a0b0e');
    cv.roundRect(x0, y0, W * k, H * k, 10, '#030304');
    if (!m || !m.sc) return;
    const sc = m.sc, view = m.view;
    const rpmF = num(m.rpm) ? Math.max(0, Math.min(1, m.rpm / sc.max)) : 0;
    const warnF = sc.warn / sc.max, redF = sc.redline / sc.max, coldF = num(m.cold) ? m.cold / sc.max : 2;
    const n = m.get('bladeStyle') === 'solid' ? 48 : Math.round(sc.max / 250);
    const B = C.BLADE;
    [-1, 1].forEach((side) => {
        for (let i = 0; i < n; i++) {
            const s0 = i / n + (n > 30 ? 0.0 : 0.006), s1 = (i + 1) / n - 0.006, mid = (i + 0.5) / n;
            const w0 = G.bladeWidth(s0), w1 = G.bladeWidth(s1);
            const q = [G.bladePoint(s0, B.r, side), G.bladePoint(s1, B.r, side), G.bladePoint(s1, B.r + w1, side), G.bladePoint(s0, B.r + w0, side)].map((p) => P(p[0], p[1]));
            const lit = mid <= rpmF;
            let col = mid >= redF ? (lit ? pal.red : pal.unlitRed) : mid >= warnF ? (lit ? pal.warn : pal.unlit) : (lit ? pal.lit : pal.unlit);
            if (mid > coldF && !lit) col = [pal.warn[0] * 0.32, pal.warn[1] * 0.32, pal.warn[2] * 0.32];
            cv.quad(q, hex(col, lit ? 1 : 1.6));
        }
        G.scaleMarks(sc.max).forEach((mk) => {
            if (mk.label === null) return;
            const p = G.bladePoint(mk.s, B.r + G.bladeWidth(mk.s) + 38, side), pp = P(p[0], p[1]);
            cv.text(mk.label, pp[0], pp[1] + 6, 15, hex(mk.s >= redF - 0.001 ? pal.red : pal.silver), { align: 'center', font: 'num', literal: true });
        });
    });
    // shift lights
    const lit = m.shift ? m.shift.lit : 0, flash = m.shift && (m.shift.atPoint || m.shift.flash);
    for (let i = 0; i < C.SHIFT.perSide; i++) {
        const on = flash ? m.shift.on : i < lit;
        const t = i / (C.SHIFT.perSide - 1);
        const col = flash ? pal.red : on ? (t < 0.5 ? pal.warn : t < 0.8 ? [1, 0.4, 0.1] : pal.red) : [0.16, 0.165, 0.19];
        [-1, 1].forEach((side) => cv.quad(G.shiftSegment(i, side).map((p) => P(p[0], p[1])), hex(col)));
    }
    // gauges
    const gauge = (side, v, col) => {
        const Gc = C.GAUGE, steps = 24;
        for (let i = 0; i < steps; i++) {
            const s0 = i / steps, s1 = (i + 1) / steps;
            const q = [G.gaugePoint(s0, Gc.r - Gc.band, side), G.gaugePoint(s1, Gc.r - Gc.band, side), G.gaugePoint(s1, Gc.r, side), G.gaugePoint(s0, Gc.r, side)].map((p) => P(p[0], p[1]));
            cv.quad(q, s1 <= v ? col : '#24262c');
        }
    };
    if (view) {
        const fu = view.uniforms.fuel.u_value[0], oi = view.uniforms.oil.u_value[0];
        gauge(-1, fu, fu >= 0 && fu < 0.15 ? hex(pal.warn) : hex(pal.lit));
        gauge(1, oi, oi > 0.8 ? hex(pal.red) : hex(pal.lit));
        // gear and speed
        const tx = view.texts;
        const gg = V.gearGlyphs(m.t || {});
        const gp = P(960, C.CENTRE.gear.baseline), spd = P(960, C.CENTRE.speed.baseline);
        cv.text(gg.big, gp[0], gp[1], 190 * k * 1.38, hex(m.shift && m.shift.atPoint && m.shift.on && m.get('gearFlash') !== false ? pal.red : pal.value), { align: 'center', font: 'gear', literal: true });
        if (gg.small) { const sp = P(860, C.CENTRE.gear.baseline - 140); cv.text(gg.small, sp[0], sp[1], 44 * k * 1.38, hex(pal.silver), { align: 'center', font: 'gear', literal: true }); }
        const speedStr = view.uniforms.centre ? (m.speedText || '') : '';
        cv.text(speedStr, spd[0], spd[1], 72 * k * 1.42, hex(pal.value), { align: 'center', font: 'num', literal: true });
        const unit = P(960, C.CENTRE.unit.baseline);
        cv.text('km/h', unit[0], unit[1], 19 * k * 1.4, hex(pal.silver), { align: 'center', literal: true });
        if (tx.mode && tx.mode.text) { const mp = P(960, C.CENTRE.mode.baseline); cv.text(tx.mode.text, mp[0], mp[1], 17 * k * 1.4, hex([tx.mode.color[0], tx.mode.color[1], tx.mode.color[2]]), { align: 'center', font: 'bold', spacing: 2, literal: true }); }
        if (tx.demo && tx.demo.text) { const dp = P(960, 182); cv.text('DEMO', dp[0], dp[1], 15 * k * 1.6, hex(pal.warn), { align: 'center', font: 'bold', spacing: 3, literal: true }); }
        // panels
        V.TEXTS.forEach((spec) => {
            if (!/^(l|r)\d(Label|Value)$|^title$|^clock$|^temp$|^range$/.test(spec.name)) return;
            const s = tx[spec.name];
            if (!s || !s.text) return;
            const isValue = /Value$/.test(spec.name);
            const xx = typeof s.x === 'number' ? s.x : spec.x;
            const p = P(xx, spec.baseline);
            const size = spec.cap * k * (isValue ? 1.42 : 1.45);
            cv.text(s.text, p[0], p[1], Math.max(9, size), hex([s.color[0], s.color[1], s.color[2]]), { align: spec.align, font: isValue ? 'num' : 'label', literal: true });
        });
    }
    cv.fillRect(x0 + 160 * k, y0 + (C.CAR.stripY - 10) * k, (1760 - 160) * k, 1, '#ffffff22');
}

module.exports = { draw, hex };
