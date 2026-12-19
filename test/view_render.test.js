'use strict';
const assert = require('assert');
const A = '../apps/prowebio_track_plus/';
const C = require(A + 'tp_config');
const V = require(A + 'tp_view');
const R = require(A + 'tp_rpm');
const S = require(A + 'tp_sheets');
const SH = require(A + 'tp_shaders');
const Geo = require(A + 'tp_geom');
const F = require(A + 'tp_fonts');

const get = (o) => (k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const T0 = { speed: 87.4, rpm: 3900, coolant: 90, oil: 104, stage: 'D', gear: 3, program: null, mode: 'sport', engine: 'diesel', fuelL: 38,
    rangeKm: 643, outside: 4.5, consumption: 5.9, avgSpeed: 47, tripKm: 23, tripMin: 31, clock: { h: 7, m: 42 }, dayNight: 'day' };
function build(t, settings, extra) {
    const g = get(settings);
    const sc = R.resolveScale(g, 'diesel');
    return V.build(Object.assign({ t, sc, cold: null, rpm: t.rpm, shift: { lit: 4.5, flash: false, on: true }, mode: t.mode, bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get: g }, extra || {}));
}
const inside = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= C.PANEL.w && r.y + r.h <= C.PANEL.h;
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

module.exports = {
    'view: uniforms for every effect layer, arrays whole'() {
        const v = build(T0);
        V.EFFECTS.forEach((e) => assert.ok(v.uniforms[e.name], e.name));
        assert.strictEqual(v.uniforms.centre.u_dst.length, 24);
        assert.strictEqual(v.uniforms.centre.u_src.length, 24);
        Object.keys(v.uniforms).forEach((l) => Object.keys(v.uniforms[l]).forEach((u) => {
            v.uniforms[l][u].forEach((x) => assert.ok(typeof x === 'number' && isFinite(x), l + '.' + u));
        }));
    },
    'view: every uniform it sets exists in its shader'() {
        const v = build(T0);
        const src = { background: SH.background(), blade: SH.blade(), centre: SH.centre(), shift: SH.shift(), gauge: SH.gauge() };
        V.EFFECTS.forEach((e) => Object.keys(v.uniforms[e.name]).forEach((u) => {
            assert.ok(new RegExp('uniform\\s+\\w+\\s+' + u + '\\b').test(src[e.shader]), e.name + ': ' + u + ' not in the ' + e.shader + ' shader');
        }));
    },
    'view: gear glyphs'() {
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'P', gear: 0 }), { big: 'P', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'R', gear: -1 }), { big: 'R', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 4 }), { big: '4', small: 'D' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 4, program: 'S' }), { big: '4', small: 'S' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: null }), { big: 'D', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({}), { big: '-', small: '' });
    },
    'view: no invented numbers when signals are missing'() {
        const v = build({ speed: null, rpm: null, mode: null });
        assert.strictEqual(v.texts.l1Value.text, '--');
        assert.strictEqual(v.texts.r1Value.text, '--');
        assert.strictEqual(v.texts.clock.text, '--:--');
        assert.strictEqual(v.texts.range.text, '-- km');
        assert.strictEqual(v.uniforms.fuel.u_value[0], -1);
        assert.strictEqual(v.uniforms.oil.u_value[0], -1);
        assert.strictEqual(v.uniforms.bladeL.u_rpm[0], 0);
        assert.strictEqual(v.texts.mode.text, '');
    },
    'view: speed calibration and BC page rows'() {
        const v = build(T0, { speedCal: 3 });
        const sp = v.uniforms.centre.u_dst.slice(12).filter((x, i) => i % 4 === 2 && x > 0).length;
        assert.strictEqual(sp, 2);    // "90"
        const r = build(T0, {}, { bc: { page: 'range', index: 1, count: 4 } });
        assert.strictEqual(r.texts.title.text, 'RANGE');
        assert.strictEqual(r.texts.r1Value.text, '643');
        assert.strictEqual(r.texts.r2Unit.text, 'L');
        const off = build(T0, { bcMode: 'off' });
        assert.strictEqual(off.texts.title.text, '');
        assert.strictEqual(off.uniforms.bg.u_dots[0], 0);
    },
    'view: BMW strip mode opens the strip and hides our row'() {
        const v = build(T0, { strip: 'bmw' });
        assert.strictEqual(v.uniforms.bg.u_strip[0], 0);
        assert.strictEqual(v.show.strip, false);
        const w = build(T0, { gearWindowX: 1420 });
        assert.strictEqual(w.uniforms.bg.u_gearWin[0], 1420);
    },
    'view: shift point all red, flash phases, solid when the flash is off'() {
        const at = { lit: 10, atPoint: true, flash: true, on: false };
        assert.deepStrictEqual(build(T0, {}, { shift: at }).uniforms.shift.u_flash, [1, 0]);
        assert.deepStrictEqual(build(T0, { shiftFlash: false }, { shift: { lit: 10, atPoint: true, flash: false, on: true } }).uniforms.shift.u_flash, [1, 1]);
        assert.deepStrictEqual(build(T0, {}, { shift: { lit: 3, flash: false, on: true } }).uniforms.shift.u_flash, [0, 0]);
    },
    'night dims everything'() {
        const d = build(T0), n = build(T0, {}, { night: true });
        assert.ok(n.bright < d.bright && n.bright > 0.2);
        assert.ok(n.texts.l1Value.color[0] < d.texts.l1Value.color[0]);
    },
    'layout: layers inside the panel, under the hood line, clear of BMW gear window and seat-belt light'() {
        const gw = C.CAR.gearWindow, belt = { x: C.CAR.belt[0], y: C.CAR.belt[1], w: C.CAR.belt[2] - C.CAR.belt[0], h: C.CAR.belt[3] - C.CAR.belt[1] };
        V.EFFECTS.forEach((e) => {
            assert.ok(inside(e.rect), e.name);
            if (e.name !== 'bg') assert.ok(!overlap(e.rect, gw), e.name + ' covers BMW\'s gear letter');
        });
        V.TEXTS.forEach((t) => {
            assert.ok(inside(t.rect), t.name);
            assert.ok(!overlap(t.rect, gw), t.name + ' covers BMW\'s gear letter');
            // the glyphs themselves (cap height above the baseline) under the hood line
            const glyphTop = t.baseline - t.cap - 4;
            [t.rect.x, t.rect.x + t.rect.w].forEach((x) => assert.ok(glyphTop >= Geo.hoodY(Math.max(0, Math.min(1920, x))), t.name + ' under the hood at x ' + x));
        });
        ['clock', 'temp'].forEach((n) => {
            const t = V.TEXT[n], w = F.width(F.lbl, n === 'clock' ? '00:00' : '+12.5 \u00b0C', t.cap, t.spacing);
            assert.ok(!overlap({ x: t.x, y: t.baseline - t.cap, w, h: t.cap }, belt), n + ' under the seat-belt light');
        });
    },
    'layout: the blades, numerals and shift lights stay visible'() {
        for (let s = 0; s <= 1.0001; s += 0.05) {
            [-1, 1].forEach((side) => {
                const p = Geo.bladePoint(s, C.BLADE.r + Geo.bladeWidth(s), side);
                assert.ok(p[1] > Geo.hoodY(p[0]) + 10, 'blade at s ' + s.toFixed(2));
                const n = S.numeralPos(s, side);
                assert.ok(n[1] - C.BLADE.numeral.cap > Geo.hoodY(n[0]), 'numeral at s ' + s.toFixed(2));
            });
        }
        for (let i = 0; i < C.SHIFT.perSide; i++) [-1, 1].forEach((side) => Geo.shiftSegment(i, side).forEach((p) => assert.ok(p[1] > Geo.hoodY(p[0]), 'shift light ' + i)));
    },
    'sheets: drawn inside their rects, nothing cut at the edges'() {
        [6000, 8000].forEach((max) => [-1, 1].forEach((side) => {
            const b = S.bladeSheet(side, R.resolveScale(get({ rpmMax: max }), max > 6000 ? 'petrol' : 'diesel'), {});
            const sh = b.sheet;
            let sum = 0, edge = 0;
            for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) {
                const v = sh.data[y * sh.w + x];
                sum += v;
                if (x === 0 || y === 0 || x === sh.w - 1 || y === sh.h - 1) edge += v;
            }
            assert.ok(sum > 50000, 'something drawn');
            assert.strictEqual(edge, 0, 'blade sheet ' + side + ' max ' + max + ' cut at its edge');
        }));
        ['fuel', 'oil'].forEach((k) => {
            const sh = S.gaugeSheet(k).sheet;
            let edge = 0;
            for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) if (x === 0 || y === 0 || x === sh.w - 1 || y === sh.h - 1) edge += sh.data[y * sh.w + x];
            assert.strictEqual(edge, 0, k + ' sheet cut at its edge');
        });
    },
    'fonts cover every string the theme can show'() {
        const strings = ['SPORT+', 'SPORT INDIVIDUAL', 'ECO PRO', 'COMFORT', 'ADAPTIVE', 'DEMO', 'km/h', 'TRIP AVERAGE', 'RANGE', 'SINCE START', 'TEMPERATURES',
            'AVG CONSUMPTION', 'l/100 km', 'AVG SPEED', 'DISTANCE', 'DRIVE TIME', 'OIL', 'COOLANT', 'OUTSIDE', 'FUEL', '\u00b0C', '+4.5 \u00b0C', '\u00d71000 rpm', '12:59', '-- km'];
        strings.forEach((s) => assert.ok(F.covers(F.lbl, s), s));
        ['0123456789', '--', '-:--', '5.9', '1:05', 'PRNDSM'].forEach((s) => assert.ok(F.covers(F.num, s), s));
    },
    'shaders stay inside what KOMBIs were seen to take'() {
        const all = { background: SH.background(), blade: SH.blade(), centre: SH.centre(), shift: SH.shift(), gauge: SH.gauge(), testPattern: SH.testPattern() };
        Object.keys(all).forEach((n) => {
            const src = all[n].replace(/\/\/.*$/gm, '');
            const tokens = (src.match(/[A-Za-z_]\w*|\d+\.?\d*|[-+*/<>=!&|]=?|[(){}[\];,.?:]/g) || []).length;
            const reads = (src.match(/texture2D\s*\(/g) || []).length;
            let vectors = 0;
            src.replace(/uniform\s+(float|vec2|vec3|vec4|mat4|sampler2D)\s+\w+(\[(\d+)\])?/g, (m, t, a, len) => { if (t !== 'sampler2D') vectors += (t === 'mat4' ? 4 : 1) * (len ? Number(len) : 1); return m; });
            const loops = src.match(/for\s*\(int \w+ = 0; \w+ < (\d+);/g) || [];
            assert.ok(tokens < 4000, n + ': ' + tokens + ' tokens');
            assert.ok(reads <= 2, n + ': ' + reads + ' texture reads');
            assert.ok(vectors <= 22, n + ': ' + vectors + ' uniform vectors');
            loops.forEach((l) => assert.ok(Number(l.match(/< (\d+)/)[1]) <= 8, n + ': loop ' + l));
            assert.ok(/GL_FRAGMENT_PRECISION_HIGH/.test(src), n + ': precision');
            assert.ok(/u_alive/.test(src), n + ': watchdog alpha');
            assert.ok(src.length < 65536, n + ': size');
        });
    },
};
