'use strict';
const assert = require('assert');
const A = '../apps/markwwd_mtrack/';
const C = require(A + 'mt_config');
const V = require(A + 'mt_view');
const R = require(A + 'mt_rpm');
const S = require(A + 'mt_sheets');
const SH = require(A + 'mt_shaders');
const Geo = require(A + 'mt_geom');
const F = require(A + 'mt_fonts');
const BG = ['left', 'centre', 'right'].map(SH.background).join('\n');

const get = (o) => (k) => (o && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const T0 = { speed: 87.4, rpm: 3900, coolant: 90, oil: 104, stage: 'D', gear: 3, program: null, mode: 'sport', engine: 'diesel', fuelL: 38,
    rangeKm: 643, outside: 4.5, consumption: 5.9, avgSpeed: 47, tripKm: 23, tripMin: 31, clock: { h: 7, m: 42 }, dayNight: 'day', odoKm: 23810,
    tyreP: { FL: 2.6, FR: 1.9, RL: 2.5, RR: 2.5 }, tyreT: { FL: 27, FR: 26, RL: 26, RR: 26 }, tyreTarget: { FL: 2.5, FR: 2.5, RL: 2.7, RR: 2.7 } };
function build(t, settings, extra) {
    const g = get(settings);
    const sc = R.resolveScale(g, 'diesel');
    return V.build(Object.assign({ t, sc, cold: null, rpm: t.rpm, shift: { lit: 4.5, flash: false, on: true }, mode: t.mode, bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get: g }, extra || {}));
}
const inside = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= C.PANEL.w && r.y + r.h <= C.PANEL.h;
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

module.exports = {
    'centre: reference setup bars and full glyph padding fit the layer'() {
        for (let gear = 0; gear <= 8; gear++) {
            const c = build(Object.assign({}, T0, { gear, stage: gear ? 'D' : 'P', speed: 288 })).uniforms.centre;
            const [x, y, w, h] = c.u_rect;
            assert.strictEqual(c.u_stack[0], 1044);
            for (let i = 0; i < c.u_dst.length; i += 4) {
                const [l, t, width, height] = c.u_dst.slice(i, i + 4);
                if (!width) continue;
                assert.ok(l >= x && t >= y && l + width <= x + w && t + height <= y + h, 'gear ' + gear + ', cell ' + i / 4);
            }
        }
    },
    'view: uniforms for every effect layer, arrays whole'() {
        const v = build(T0);
        V.EFFECTS.forEach((e) => assert.ok(v.uniforms[e.of || e.name], e.name));
        assert.strictEqual(v.uniforms.centre.u_dst.length, 24);
        assert.strictEqual(v.uniforms.centre.u_src.length, 24);
        Object.keys(v.uniforms).forEach((l) => Object.keys(v.uniforms[l]).forEach((u) => {
            v.uniforms[l][u].forEach((x) => assert.ok(typeof x === 'number' && isFinite(x), l + '.' + u));
        }));
    },
    'background: three layers side by side cover the panel, each with its own work only'() {
        const parts = V.EFFECTS.filter((e) => e.of === 'bg');
        assert.deepStrictEqual(parts.map((e) => e.part), ['left', 'centre', 'right']);
        assert.strictEqual(parts.reduce((x, e) => { assert.deepStrictEqual([e.place.x, e.place.y, e.place.h, e.place.x % 1, e.place.w % 1], [x, 0, C.PANEL.h, 0, 0], 'no gap, no overlap'); return x + e.place.w; }, 0), C.PANEL.w);
        const src = {};
        parts.forEach((e) => { src[e.part] = SH.background(e.part); });
        // what each part draws ends inside it: the wing (its fade to x 594 of the design), the windows, the sign, the message bar
        const L = C.BACKGROUND.left, M = C.BACKGROUND.centre, Rt = C.BACKGROUND.right, z = Geo.zoomOf('left');
        const wing = z.cx + (594 - z.cx) * z.k;
        assert.ok(wing < L.w && C.PANEL.w - wing > Rt.x, 'the wings end at ' + wing);
        const SG = C.CAR.signWindow, LS = C.PANELS.limit, LM = C.CAR.limWindow, DW = C.CAR.doorWindow;
        assert.ok(SG.cx + SG.r <= L.w && LS.cx + LS.r + 2 <= L.w && LM.x + LM.w <= L.w);
        assert.ok(C.CAR.holdWindow.x >= Rt.x && C.CAR.parkWindow.x >= Rt.x);
        assert.ok(DW.bottom.x >= M.x && DW.bottom.x + DW.bottom.w <= M.x + M.w && C.PANELS.doorNotice.cx === M.x + M.w / 2);
        // (the pieces themselves)
        const has = (re) => ['left', 'centre', 'right'].map((k) => re.test(src[k]));
        assert.deepStrictEqual(has(/vec3 blue/), [true, false, true], 'the wing');
        assert.deepStrictEqual(has(/u_wheels|u_ring/), [true, false, false], 'the tyre block');
        assert.deepStrictEqual(has(/u_setup|u_parkWin|u_holdWin/), [false, false, true]);
        assert.deepStrictEqual(has(/noticeMark/), [false, true, false], 'the notice');
        assert.deepStrictEqual(has(/win\(pp, u_gearWin, 0\.0\) \* win\(pp, u_badgeWin/), [true, true, true], 'these two can be moved anywhere');
        // a uniform a shader declares and never reads is dropped by its compiler, and the service refuses to set it
        parts.forEach((e) => src[e.part].replace(/^uniform\s+\w+\s+(\w+)/gm, (m, u) => { assert.ok(src[e.part].replace(/\/\/.*$/gm, '').split(new RegExp('\\b' + u + '\\b')).length > 2, e.name + ' never reads ' + u); return m; }));
        // no message: the middle does none of its work, the art's texture read included
        const main = src.centre.slice(src.centre.indexOf('void main')), open = main.indexOf('if (u_msg.x > 0.5 || u_msg.z > 0.5) {');
        assert.ok(open > 0 && main.indexOf('texture2D') > open && main.indexOf('smoothstep') > open);
    },
    'motion: the pointers go in quarter pixels: what nobody can see is not sent'() {
        const sc = R.resolveScale(get({}), 'diesel'), at = (rpm) => V.motion(rpm, sc).revL.u_ptr[0];
        const seen = {};
        for (let r = 0; r <= sc.max; r++) seen[at(r)] = 1;
        const ys = Object.keys(seen).map(Number).sort((a, b) => a - b), gaps = ys.slice(1).map((y, i) => y - ys[i]);
        assert.ok(Math.max.apply(null, gaps) < 0.45, 'no step the eye could see: ' + Math.max.apply(null, gaps));
        assert.ok(ys.length < sc.max / 2, ys.length + ' places for ' + sc.max + ' rpm');
        assert.strictEqual(at(-5), at(0));
        assert.strictEqual(at(sc.max + 500), at(sc.max));
    },
    'view: every uniform it sets exists in its shader'() {
        const v = build(T0);
        const src = { bg: ['left', 'centre', 'right'].map(SH.background).join('') };
        V.EFFECTS.forEach((e) => { if (!e.of) src[e.name] = SH[e.shader](); });
        Object.keys(v.uniforms).forEach((n) => Object.keys(v.uniforms[n]).forEach((u) => {
            assert.ok(new RegExp('uniform\\s+\\w+\\s+' + u + '\\b').test(src[n]), n + ': ' + u + ' is in no shader of it');
        }));
    },
    'TRACK: M settings require explicit inputs and cannot leak into the G21 overview'() {
        const ref = require('./track_reference')();
        const m = V.build(ref);
        assert.strictEqual(m.texts.mode.text, 'TRACK');
        assert.strictEqual(m.texts.period.text, 'am');
        assert.strictEqual(build(T0).texts.period.text, '');
        assert.strictEqual(build(Object.assign({}, T0, { clock: { h: 12, m: 0 } }), { clock24: false }).texts.period.text, 'pm');
        assert.deepStrictEqual(m.uniforms.bg.u_setup, [3, 3, 2, 1]);
        assert.deepStrictEqual([0, 1, 2, 3].map((i) => m.texts['setup' + i].text), ['SPORT PLUS', 'SPORT PLUS', 'SPORT', 'COMFORT']);
        const extra = { bc: { page: 'setup' } };
        const v = build(T0, {}, extra);
        assert.deepStrictEqual(v.uniforms.bg.u_mSetup, [0]);
        assert.deepStrictEqual([0, 1, 2, 3].map((i) => v.texts['setup' + i].text), ['SPORT', 'DRIVE', '104 °C', '38 L']);
        assert.deepStrictEqual(v.uniforms.bg.u_wheels, [1, -1, 1, 1]);
        assert.strictEqual(v.texts.odoLabel.text, '');
        assert.strictEqual(v.texts.title1.text, '');
        assert.strictEqual(v.texts.mode.text, 'SPORT');
        const lost = build({}, {}, extra);
        assert.deepStrictEqual(lost.uniforms.bg.u_setup, [0, 0, 0, 0]);
        assert.deepStrictEqual(lost.uniforms.bg.u_wheels, [0, 0, 0, 0]);
        [0, 1, 2, 3].forEach((i) => assert.strictEqual(lost.texts['setup' + i].text, '--'));
        const trip = build(T0);
        assert.strictEqual(trip.uniforms.bg.u_setup[0], -1);
        assert.strictEqual(trip.texts.setup0.text, '');
        assert.strictEqual(trip.texts.odoValue.text, '23810');
    },
    'TRACK: all numeric cells fit, including three-digit speeds and two-digit gears'() {
        for (let i = 0; i <= 9; i++) {
            const c = V.cells(String(i), 96, 405, 960, 'center').cells[0];
            assert.ok(c.src[0] + c.src[2] <= 1 && c.src[1] + c.src[3] <= 1);
            const view = build(Object.assign({}, T0, { speed: 200 + 11 * i, gear: i + 1 }));
            const u = view.uniforms.centre;
            assert.ok(u.u_dst[20] + u.u_dst[22] < C.CENTRE.unit.x);
            assert.ok(u.u_stack[0] + C.CENTRE.stack.w < C.CENTRE.rect.x + C.CENTRE.rect.w);
        }
        const art = S.panelSheet();
        assert.ok(art.data.some((v) => v === 255));
        assert.strictEqual(art.data[0], 0);
    },
    'view: gear glyphs'() {
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'P', gear: 0 }), { big: 'P', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'R', gear: -1 }), { big: 'R', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 4 }), { big: '4', small: 'D' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 4, program: 'S' }), { big: '4', small: 'S' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 4, program: 'M' }), { big: '4', small: 'M' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: 0, program: 'S' }), { big: 'S', small: '' }, 'at a stop with the gearbox in neutral');
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'P', gear: 0, program: 'S' }), { big: 'P', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({ stage: 'D', gear: null }), { big: 'D', small: '' });
        assert.deepStrictEqual(V.gearGlyphs({}), { big: '-', small: '' });
    },
    'view: no invented numbers when signals are missing'() {
        const v = build({ speed: null, rpm: null, mode: null });
        ['pFL', 'pRR', 'tFR', 'r1Value', 'odoValue', 'range', 'temp'].forEach((n) => assert.strictEqual(v.texts[n].text, '--', n));
        assert.strictEqual(build({ speed: null }, { speed2: 'mph' }).texts.speed2.text, '--');
        assert.strictEqual(v.texts.clock.text, '--:--');
        assert.strictEqual(v.uniforms.fuel.u_value[0], -1);
        assert.strictEqual(v.uniforms.oil.u_value[0], -1);
        assert.strictEqual(v.uniforms.revL.u_rpm[0], -1, 'no rpm: no pointer');
        assert.strictEqual(v.texts.off.text, '', 'no rpm is not "OFF"');
        assert.strictEqual(v.texts.mode.text, '');
        assert.strictEqual(v.uniforms.centre.u_stack[2], 0, 'no mode: no setup bars lit');
        const e = build({ speed: null, rpm: null }, { leftBlock: 'engine' });
        assert.strictEqual(e.texts.l1Value.text, '--');
        assert.strictEqual(e.texts.pFL.text, '');
    },
    'view: speed calibration and BC page rows'() {
        const v = build(T0, { speedCal: 3 });
        const sp = v.uniforms.centre.u_dst.slice(12).filter((x, i) => i % 4 === 2 && x > 0).length;
        assert.strictEqual(sp, 2);    // "90"
        const r = build(T0, {}, { bc: { page: 'range', index: 1, count: 4 } });
        assert.strictEqual(r.texts.title1.text, 'RANGE');
        assert.strictEqual(r.texts.r1Value.text, '643');
        assert.strictEqual(r.texts.r2Unit.text, 'L');
        const off = build(T0, { bcMode: 'off' });
        assert.strictEqual(off.texts.title1.text, '');
        assert.strictEqual(off.texts.r1Unit.text, 'l/100 km');
        assert.strictEqual(off.texts.odoValue.text, '23810');
    },
    'view: the M layout\'s own readouts: km/h and mph, OFF, the setup bars, the tyres'() {
        const v = build(T0);
        assert.strictEqual(v.texts.speed2.text, '');
        assert.strictEqual(build(T0, { speed2: 'mph' }).texts.speed2.text, '54');                     // 87.4 km/h
        assert.strictEqual(build(T0, { speed2: 'off' }).texts.speed2.text, '');
        assert.strictEqual(v.texts.off.text, '');
        assert.strictEqual(build(Object.assign({}, T0, { rpm: 0 })).texts.off.text, 'OFF');
        assert.strictEqual(v.uniforms.centre.u_stack[2], 2);               // SPORT
        assert.strictEqual(build(T0, {}, { mode: 'sportplus' }).uniforms.centre.u_stack[2], 3);
        assert.deepStrictEqual([v.texts.pFL.text, v.texts.tFL.text], ['2.6', '27']);
        assert.ok(v.texts.pFR.color[0] > 0.9 && v.texts.pFR.color[2] < 0.3, 'FR 0.6 bar under its target: amber');
        assert.ok(v.texts.pFL.color[2] > 0.8, 'FL at its target: white');
        assert.strictEqual(v.uniforms.bg.u_ring[3] > 0, true);
        assert.strictEqual(build(T0, { leftBlock: 'engine' }).uniforms.bg.u_ring[3], 0);
        // the pointer on the bracket at the rpm's cross-section, the dial's needle at the tank's reading
        const y = v.uniforms.revL.u_ptr[0];
        assert.ok(Math.abs(Geo.bracketS(y) - 3900 / 6000) < 0.003, 'pointer at 3900 of 6000');
        const fp = v.uniforms.fuel.u_ptr, nd = Geo.gaugeNeedle(38 / 59).at;
        assert.ok(Math.abs(fp[0] - nd[0]) < 0.01 && Math.abs(fp[1] - nd[1]) < 0.01);
        const n = [-fp[3], fp[2]], e = Geo.gaugePoint(0, -1);
        assert.ok((e[0] - fp[0]) * n[0] + (e[1] - fp[1]) * n[1] > 0, 'the fill side is the empty side');
    },
    'view: the message bar as the M cluster\'s: the text in the mode\'s place under the line, the triangle in OFF\'s place'() {
        const P = C.PANELS.message;
        const none = build(T0, { speed2: 'mph' });
        assert.deepStrictEqual(none.uniforms.bg.u_msg, [0, 0, 0, 0]);
        assert.deepStrictEqual([none.texts.msg.text, none.texts.mode.text, none.texts.speed2.text], ['', 'SPORT', '54']);
        const d = build(Object.assign({}, T0, { rpm: 0 }), { speed2: 'mph' }, { message: { text: 'Door open', doors: 5, triangle: 1 } });
        assert.deepStrictEqual(d.uniforms.bg.u_msg, [1, 5, 1, 0]);
        assert.deepStrictEqual([d.texts.msg.text, d.texts.msg.scale, d.texts.mode.text, d.texts.off.text], ['Door open', 1, '', ''], 'the mode and OFF make room');
        assert.strictEqual(d.texts.speed2.text, '54', 'the second speed stays: the line runs under it');
        assert.strictEqual(build(Object.assign({}, T0, { rpm: 0 })).texts.off.text, 'OFF');
        // the triangle alone (a message still active, its name no longer shown): no line, the mode stays
        const tri = build(T0, {}, { message: { text: '', doors: 0, triangle: 3 } });
        assert.deepStrictEqual([tri.uniforms.bg.u_msg, tri.texts.mode.text], [[0, 0, 3, 0], 'SPORT']);
        // the car's own words: accents dropped, unknown letters as spaces, a long name smaller so it ends inside the frame
        const long = build(T0, {}, { message: { text: 'Reifendruck pr\u00fcfen: \u00d6lstand \u2013 Stra\u00dfe \u4e2d gesperrt!', doors: 0, triangle: 1 } });
        assert.strictEqual(long.texts.msg.text, 'Reifendruck prufen: Olstand Strasse gesp');
        assert.ok(F.covers(F.lbl, long.texts.msg.text) && F.covers(F.lbl, 'Door open') && F.covers(F.lbl, 'Check Control message'));
        assert.ok(long.texts.msg.scale < 1 && long.texts.msg.scale >= 0.6);
        assert.ok(F.width(F.lbl, long.texts.msg.text, P.cap, 0.4) * long.texts.msg.scale <= P.room + 0.5, 'inside its room');
        // as measured on BMW\'s M cluster: the line between the brackets\' "0"s at their lower half, the triangle above
        // its right end, the car and the text under it in the bottom row; clear of BMW\'s sign, gear letter and belt light
        const m = V.TEXT.msg.rect, SG = C.CAR.signWindow, g = C.CAR.gearWindow, n0 = S.numeralPos(0, -1), zc = Geo.zoomOf('centre');
        const zero = Geo.placeRect(zc, { x: n0.x, y: n0.baseline - C.BRACKET.numeral.cap, w: F.width(F.track, '0', C.BRACKET.numeral.cap, 0), h: C.BRACKET.numeral.cap });
        assert.ok(P.y > zero.y + zero.h / 2 && P.y < zero.y + zero.h + 4, 'the line at the lower half of the "0"s (' + P.y + ' in ' + Math.round(zero.y) + '-' + Math.round(zero.y + zero.h) + ')');
        assert.ok(P.cx - P.half > zero.x + zero.w + 8 && P.cx - P.half < zero.x + zero.w + 60, 'its end just inside the "0"');
        assert.ok(P.cx - P.half > SG.cx + SG.r + 8, 'right of BMW\'s speed-limit sign');
        assert.ok(P.cx + P.half < g.x - 8, 'left of BMW\'s gear letter');
        assert.ok(P.tri[1] + 16 * P.triK < P.y && P.tri[0] + 14 * P.triK < P.cx + P.half, 'the triangle above the line, inside its end');
        assert.ok(P.icon[1] - 27 > P.y + P.r && P.icon[1] + 27 <= C.PANEL.h - 10 && P.icon[0] - 24 > P.cx - P.half, 'the car under the line, on the panel');
        assert.ok(P.icon[0] - 24 > 626 + 20, 'clear of BMW\'s seat-belt light');
        assert.ok(P.cx - P.room / 2 > P.icon[0] + 24, 'the text clear of the car');
        assert.ok(m.y > P.y + 4 && m.y + m.h <= C.PANEL.h, 'the text layer under the line');
    },
    'view: with a door open BMW\'s own door picture shows through two windows; M Track\'s middle makes room, the speed small above'() {
        const DW = C.CAR.doorWindow, DS = C.PANELS.doorSpeed;
        const door = { text: 'Door open', doors: 1, triangle: 1, view: 'window' };
        assert.ok(DW.bottom.y + DW.bottom.h - DW.fade > 700, 'BMW\'s bottom row (to y 697) is not cut');
        const v = build(Object.assign({}, T0, { speed: 0, rpm: 0 }), { speed2: 'mph' }, { message: door });
        assert.deepStrictEqual(v.uniforms.bg.u_msg, [2, 0, 0, 0], 'the windows, no bar or triangle of M Track\'s own');
        assert.strictEqual(v.show.centre, false);
        ['msg', 'mode', 'unit', 'speed2', 'unit2', 'off'].forEach((k) => assert.strictEqual(v.texts[k].text, '', k + ' makes room'));
        assert.deepStrictEqual([v.texts.doorSpeed.text, v.texts.doorUnit.text], ['0', 'km/h']);
        const w0 = F.width(F.num, '0', DS.cap, 0), wu = F.width(F.lbl, 'km/h', DS.unitCap, 0.5);
        assert.ok(Math.abs((v.texts.doorSpeed.x + (w0 + DS.gap + wu) / 2) - DS.x) <= 1, 'figure and unit centred as one');
        assert.ok(v.texts.doorUnit.x > v.texts.doorSpeed.x + w0);
        // without a door, or with M Track's own bar: the middle is M Track's
        const n = build(T0);
        assert.deepStrictEqual([n.show.centre, n.texts.doorSpeed.text, n.texts.doorUnit.text, n.texts.unit.text], [true, '', '', 'km/h']);
        const bar = build(T0, {}, { message: { text: 'Door open', doors: 1, triangle: 1, view: 'bar' } });
        assert.deepStrictEqual([bar.uniforms.bg.u_msg[0], bar.show.centre, bar.texts.msg.text], [1, true, 'Door open']);
        assert.strictEqual(build(T0, {}, { message: { text: '', doors: 0, triangle: 0, view: 'window' } }).uniforms.bg.u_msg[0], 0, 'no door, no window');
        // the windows: over what BMW draws (fitted on photos of the G21), between the brackets' numerals, under the small speed
        const inWin = (r, w) => r.x >= w.x && r.y >= w.y && r.x + r.w <= w.x + w.w && r.y + r.h <= w.y + w.h;
        assert.ok(inWin({ x: 743, y: 293, w: 412, h: 175 }, DW.top), 'BMW\'s car in 3D (its upper part)');
        assert.ok(inWin({ x: 743, y: 456, w: 412, h: 46 }, DW.bottom) && inWin({ x: 698, y: 466, w: 517, h: 128 }, DW.bottom), 'its lower part and the seat-belt overview');
        assert.ok(inWin({ x: 698, y: 589, w: 513, h: 106 }, DW.bottom), 'BMW\'s message bar');
        assert.ok(DW.top.y + DW.top.h > DW.bottom.y, 'the two join');
        assert.ok(DW.top.x >= 706, 'the upper one clear of BMW\'s own speed readout (to about x 692)');
        assert.ok(DW.bottom.x + DW.bottom.w < 1235, 'BMW\'s triangle (x 1235-1281) stays covered');
        const zc = Geo.zoomOf('centre');
        for (let i = 0; i <= 6; i++) {
            const p = S.numeralPos(i / 6, -1), r = Geo.placeRect(zc, { x: p.x, y: p.baseline - C.BRACKET.numeral.cap, w: F.width(F.track, String(i), C.BRACKET.numeral.cap, 0), h: C.BRACKET.numeral.cap });
            [DW.top, DW.bottom].forEach((w) => { if (r.y < w.y + w.h && r.y + r.h > w.y) assert.ok(r.x + r.w <= w.x, 'numeral ' + i + ' left of the window (' + Math.round(r.x + r.w) + ')'); });
            const m = C.PANEL.w - (r.x + r.w);                                   // the right bracket's, mirrored
            [DW.top, DW.bottom].forEach((w) => { if (r.y < w.y + w.h && r.y + r.h > w.y) assert.ok(m >= w.x + w.w, 'numeral ' + i + ' right of the window'); });
        }
        assert.ok(DW.bottom.y + DW.bottom.h <= C.PANEL.h, 'on the panel');
        const ds = V.TEXT.doorSpeed.rect, bw = C.CAR.badgeWindow;
        assert.ok(ds.y + ds.h <= DW.top.y + 14 && DS.baseline < DW.top.y - 20, 'the small speed above BMW\'s picture');
        assert.ok(DS.baseline - DS.cap > bw.y + bw.h + 20, 'and under the car\'s badge');
    },
    'notice keeps the BMW picture layout, shows the warning severity and occupies only the lower strip'() {
        const door = { doors: 1, triangle: 3, text: 'Door open' };
        ['bmw', 'mtrack'].forEach((strip) => {
            const view = (mode) => build(T0, { strip, speed2: 'mph' }, { message: Object.assign({ view: mode }, door) });
            const a = view('window'), b = view('notice');
            assert.deepStrictEqual(b.uniforms.bg.u_msg, [3, 1, 3, 0]);
            b.uniforms.bg.u_msg = a.uniforms.bg.u_msg;
            assert.deepStrictEqual(b, a, 'only the background notice changes');
        });
        const n = C.PANELS.doorNotice, w = C.CAR.doorWindow.bottom;
        assert.ok(n.top > 502 && n.lip > n.top && n.baseline < 695);
        const right = n.cx + n.half;
        assert.strictEqual(n.cx, w.x + w.w / 2, 'centered between the zeros');
        assert.ok(n.cx - n.half >= w.x && right < w.x + w.w);
        assert.ok(n.tri[0] > right - 49 && n.tri[0] + 20 <= right, 'above the right shoulder, clear of the zero');
        assert.ok(n.tri[1] - 20 > 502 && n.tri[1] + 17 < n.lip - 6, 'clear of the BMW car and silver lip');
        const sh = S.panelSheet();
        assert.ok(sh.data.slice(256 * sh.w).some((c) => c === 255), 'caption has solid strokes');
        assert.strictEqual(sh.data[50 * sh.w + 175], 255, 'solid bonnet');
        assert.strictEqual(sh.data[59 * sh.w + 175], 0, 'windscreen cutout');
    },
    'view: 3 degrees or colder: the notice with a snowflake and the temperature, or BMW\'s own bar; the sign\'s window stays as it is'() {
        const at = (m, more) => build(T0, { speed2: 'mph' }, Object.assign({ message: Object.assign({ text: '', doors: 0, triangle: 0, view: 'bar' }, m) }, more || {}));
        const own = at({ cold: 2.5 }), bmw = at({ cold: 2.5, view: 'bmwbar' });
        assert.deepStrictEqual([own.uniforms.bg.u_msg, bmw.uniforms.bg.u_msg], [[6, 0, 0, 0], [5, 0, 0, 0]]);
        assert.deepStrictEqual([own.texts.cold.text, bmw.texts.cold.text], ['Outside temperature +2.5 \u00b0C', '']);
        assert.strictEqual(at({ cold: -10.5 }).texts.cold.text, 'Outside temperature -10.5 \u00b0C');
        assert.strictEqual(at({ cold: 0 }).texts.cold.text, 'Outside temperature 0 \u00b0C');
        [own, bmw].forEach((v) => {
            assert.deepStrictEqual([v.show.centre, v.texts.mode.text, v.texts.msg.text, v.texts.speed2.text, v.texts.unit.text], [true, '', '', '', 'km/h'], 'gear and speed stay, the bar has the bottom row');
            assert.strictEqual(v.uniforms.bg.u_fade[0], 1, 'BMW\'s own speed-limit sign is still seen');
        });
        assert.strictEqual(at({ cold: 1, triangle: 2 }).uniforms.bg.u_msg[2], 2, 'an active Check Control message keeps its triangle');
        // a door has the bar before it, and without the warning nothing changes
        const d = at({ cold: 1, doors: 1, text: 'Door open', triangle: 1, view: 'bmwbar' });
        assert.deepStrictEqual([d.uniforms.bg.u_msg[0], d.texts.cold.text], [5, '']);
        assert.deepStrictEqual([at({}).uniforms.bg.u_msg[0], at({}).texts.cold.text], [0, '']);
        // it fits between the snowflake and the bar's end, in every length
        const n = C.PANELS.doorNotice, place = V.TEXT.cold.place;
        assert.deepStrictEqual([V.TEXT.cold.zoom, V.TEXT.cold.psize, place.x + place.w / 2], [null, V.TEXT.cold.rect.size, n.cold.cx], 'a panel place, as the bar is');
        [-29.5, -10.5, 2.5, 3].forEach((c) => {
            const t = at({ cold: c }).texts.cold, w = F.width(F.lbl, t.text, n.cold.cap, 0.4) * t.scale;
            assert.ok(n.cold.cx - w / 2 > n.icon[0] + 22 && n.cold.cx + w / 2 < n.cx + n.half - 10, t.text + ': ' + w);
        });
    },
    'view: M Track\'s sign in motion: its size and glow go to the wing, the figure\'s size to its text; without them it stands'() {
        const at = (sign) => { const v = build(T0, {}, { sign }); return [v.uniforms.bg.u_msg[3], v.uniforms.bg.u_sign, v.texts.limit.text, v.texts.limit.grow, v.uniforms.bg.u_fade[0]]; };
        assert.deepStrictEqual(at({ limit: 50, off: false }), [1, [1, 0], '50', 1, 0]);
        assert.deepStrictEqual(at({ limit: 50, off: false, size: 0.4, glow: 0 }), [1, [0.4, 0], '50', 0.4, 0]);
        assert.deepStrictEqual(at({ limit: 90, off: false, size: 0, glow: 1 }), [1, [0, 1], '90', 0.02, 0], 'never a layer with no size at all');
        assert.deepStrictEqual(at({ limit: 90, off: true, size: 1, glow: 0.5 }), [0, [0, 0], '', 1, 0], 'the dark part of BMW\'s warning: nothing');
        assert.deepStrictEqual(at({ limit: 50, none: true, size: 0.3, glow: 0 }), [1, [0.3, 0], '50', 0.3, 0], 'the car says there is none now: it goes, BMW\'s window closed');
        assert.ok(SH.background('left').indexOf('uniform vec2 u_sign') > 0 && SH.background('right').indexOf('u_sign') < 0);
    },
    'view: BMW\'s picture has had its time: no window, M Track\'s gear and speed with the notice; the sign\'s window closed while a door is open'() {
        const at = (view, more) => build(Object.assign({}, T0, { speed: 0, rpm: 0 }), { speed2: 'mph' }, Object.assign({ message: { text: view ? 'Door open' : '', doors: view ? 9 : 0, triangle: view ? 1 : 0, view: view || 'bar' } }, more || {}));
        const v = at('after'), n = at('');
        assert.deepStrictEqual(v.uniforms.bg.u_msg, [4, 9, 1, 0]);
        assert.deepStrictEqual([v.show.centre, v.texts.doorSpeed.text, v.texts.doorUnit.text, v.texts.unit.text], [true, '', '', 'km/h']);
        // the second speed's line is where the notice (and BMW's own bar) begins: it makes room, all the time a door is open
        assert.ok(n.texts.speed2.text && C.CENTRE.speed2.baseline > C.PANELS.doorNotice.top, 'they would stand in each other');
        ['window', 'notice', 'after', 'bmwbar'].forEach((x) => assert.deepStrictEqual([at(x).texts.speed2.text, at(x).texts.unit2.text], ['', ''], x));
        assert.deepStrictEqual([v.texts.msg.text, v.texts.mode.text, v.texts.off.text], ['', '', ''], 'the notice has the bottom row, the triangle OFF\'s place');
        // the shader opens BMW's windows for styles 2 and 3 only
        assert.ok(/if \(u_msg\.x > 1\.5 && u_msg\.x < 3\.5\) a \*= win\(/.test(SH.background('centre')));
        // with no sign there, a piece of BMW's bottom line would stand in the sign's window
        assert.deepStrictEqual(['', 'bar', 'window', 'notice', 'after', 'bmwbar'].map((x) => at(x).uniforms.bg.u_fade[0]), [1, 1, 0, 0, 0, 0]);
        assert.strictEqual(at('', { sign: { limit: 0, none: true } }).uniforms.bg.u_fade[0], 0, 'the car says there is no sign');
        assert.strictEqual(at('after', { sign: { limit: 80, off: false } }).uniforms.bg.u_msg[3], 1, 'M Track\'s own sign stays');
        // clear of M Track's middle: the notice begins under the speed and its unit
        const s = V.EFFECTS.filter((e) => e.name === 'centre')[0].place;
        assert.ok(C.PANELS.doorNotice.lip > s.y + s.h - 40);
    },
    'view: after BMW\'s car its own bar stays: the window follows the bar\'s lip as on the photos, no map above it'() {
        const v = build(Object.assign({}, T0, { speed: 0 }), {}, { message: { text: 'Door open', doors: 9, triangle: 1, view: 'bmwbar' } });
        assert.deepStrictEqual([v.uniforms.bg.u_msg, v.show.centre, v.texts.mode.text, v.texts.msg.text, v.texts.unit.text], [[5, 0, 1, 0], true, '', '', 'km/h']);
        // the shader's own line, computed here: 0 BMW's drawing shows, 1 M Track's black
        const src = SH.background('centre'), m = /float s = (max\(.*?), bend = (min\(s, 35\.0\));\s*a \*= max\(win\(pp, vec4\(([^)]*)\), ([\d.]+)\), 1\.0 - smoothstep\((-[\d.]+), ([\d.]+), pp\.y - (.*)\)\);/.exec(src);
        assert.ok(m, 'the window is there');
        const smooth = (a, b, x) => { const q = Math.min(1, Math.max(0, (x - a) / (b - a))); return q * q * (3 - 2 * q); };
        const box = m[3].split(',').map(Number), fade = Number(m[4]);
        const s = new Function('max', 'abs', 'x', 'return ' + m[1].replace('pp.x', 'x')), depth = new Function('y', 's', 'bend', 'return y - ' + m[7]);
        const alpha = (x, y) => {
            const k = s(Math.max, Math.abs, x), d = Math.max(box[0] - x, x - box[0] - box[2], box[1] - y, y - box[1] - box[3]);
            return Math.max(smooth(-fade, 0, d), 1 - smooth(Number(m[5]), Number(m[6]), depth(y, k, Math.min(k, 35))));
        };
        // BMW has two bars, each with a bright line along its lip, measured on photos of the G21 straightened to the panel. The
        // seat-belt overview's is the higher one: its upper edge, open from there down, so that none of the line is cut off
        [[704, 602.8], [708, 600.8], [712, 598.8], [716, 596.8], [722, 594.2], [730, 591.5], [740, 589.8], [752, 588.8], [960, 588.8], [1165, 588.8], [1175, 589.5], [1185, 591.2], [1195, 594.2], [1200, 596.2], [1205, 598.5], [1210, 600.8], [1214, 603.2]].forEach((e) => {
            assert.ok(alpha(e[0], e[1] - 4) > 0.95, 'closed 4 px above the line at x ' + e[0]);
            assert.ok(alpha(e[0], e[1] + 0.8) < (e[0] < 706 ? 0.1 : 0.05), 'the whole line at x ' + e[0]);      // (the window's own soft side ends at 706)
        });
        // that of "Door open." is lower: whole too, with no more than a thin strip above it
        [[712, 614], [718, 610.9], [724, 608.2], [730, 606], [736, 604.5], [742, 603.5], [754, 602.5], [800, 602.3], [960, 602.1], [1120, 602.3], [1168, 602.5], [1180, 603.2], [1186, 604.5], [1192, 606], [1198, 608.3], [1204, 610.9], [1210, 614]].forEach((e) => {
            assert.ok(alpha(e[0], e[1] - 19) > 0.95, 'closed 19 px above the lip at x ' + e[0]);
            assert.ok(alpha(e[0], e[1] + 2) < 0.05, 'open from the lip down at x ' + e[0]);
        });
        [[960, 560], [716, 500], [1180, 585], [960, 300]].forEach((p) => assert.strictEqual(alpha(p[0], p[1]), 1, 'nothing of BMW\'s map at ' + p));
        // the bar whole: its car, its text, its plate, and BMW's bottom row in the same place (its mileage: y 660-697)
        [[720, 660], [731, 634], [756, 686], [887, 644], [1051, 677], [1205, 660], [960, 707]].forEach((p) => assert.ok(alpha(p[0], p[1]) < 0.01, 'open at ' + p));
        // M Track's triangle clear of the lip, its speed above it
        const n = C.PANELS.doorNotice, sp = V.EFFECTS.filter((e) => e.name === 'centre')[0].place;
        const tri = C.CAR.doorWindow.bar.triY;
        assert.ok(src.indexOf('noticeTri = bmwBar ? ' + tri.toFixed(1)) > 0, 'the triangle has its own height there');
        assert.ok(tri + 18 < C.CAR.doorWindow.bar.y - 8 && tri - 22 > sp.y + 200 && sp.y + sp.h - 40 < C.CAR.doorWindow.bar.y);
    },
    'preview: the centre screen draws what the cluster shows: no gear or speed over BMW\'s door picture, the bar, the triangle, the sign'() {
        const Pv = require(A + 'mt_preview'), { Recorder } = require('../kit/runtime/record');
        // a canvas that only notes the strings and colours it is given
        const draw = (message, limit) => {
            const texts = [], colours = [];
            const cv = new Proxy({}, { get: (o, name) => function () {
                const a = Array.prototype.slice.call(arguments);
                // the page's GPU surface on the head unit: only what it has
                assert.strictEqual(typeof Recorder.prototype[name], 'function', 'cv.' + String(name));
                if (name === 'text') texts.push(String(a[0]));
                a.forEach((x) => { if (typeof x === 'string' && x[0] === '#') colours.push(x); });
                return 0;
            } });
            const t = Object.assign({}, T0, { speed: 0, gear: 0, stage: 'P' }), g = get({}), view = build(t, {}, { message, sign: limit ? { limit, off: false } : null });
            Pv.draw(cv, 0, 0, 0.4, { view, t, sc: R.resolveScale(g, 'diesel'), rpm: 800, shift: { lit: 0 }, mode: 'sport', get: g, speedText: '0' });
            return { texts, n: (s) => texts.filter((x) => x === s).length, has: (c) => colours.indexOf(c) >= 0 };
        };
        const none = draw(null), zeros = none.n('0');
        assert.deepStrictEqual([none.n('P'), none.n('!'), none.n('BMW\'s door picture')], [1, 0, 0]);
        const door = { text: 'Door open', doors: 1, triangle: 1 };
        const win = draw(Object.assign({ view: 'window' }, door));
        assert.deepStrictEqual([win.n('P'), win.n('0'), win.n('BMW\'s door picture'), win.n('!')], [0, zeros, 1, 0], 'one speed, no gear, no triangle of M Track\'s own');
        const notice = draw(Object.assign({ view: 'notice' }, door, { triangle: 3 }));
        assert.deepStrictEqual([notice.n('P'), notice.n('0'), notice.n('Door open.'), notice.n('!'), notice.has('#ff3326')], [0, zeros, 1, 1, true]);
        const after = draw(Object.assign({ view: 'after' }, door));
        assert.deepStrictEqual([after.n('P'), after.n('0'), after.n('Door open.'), after.n('!'), after.n('BMW\'s door picture')], [1, zeros, 1, 1, 0]);
        const own = draw(Object.assign({}, door, { view: 'bmwbar' }));
        assert.deepStrictEqual([own.n('P'), own.n('0'), own.n('Door open.'), own.n('Door open'), own.n('!'), own.n('BMW\'s door picture'), own.n('BMW\'s own bar')], [1, zeros, 0, 0, 1, 0, 1], 'gear and speed over the place of BMW\'s bar');
        const bar = draw(Object.assign({ view: 'bar' }, door));
        assert.deepStrictEqual([bar.n('P'), bar.n('Door open'), bar.n('!')], [1, 1, 1]);
        const cc = draw({ text: '', doors: 0, triangle: 2, view: 'bar' }, 120);
        assert.deepStrictEqual([cc.n('P'), cc.n('!'), cc.has('#ffb819'), cc.n('120'), cc.has('#db0f14')], [1, 1, true, 1, true], 'the triangle by itself; the sign');
    },
    'view: M Track\'s own speed-limit sign on the left wing\'s bottom edge; BMW\'s window closes while it shows'() {
        const L = C.PANELS.limit, SG = C.CAR.signWindow;
        const v = build(T0, {}, { sign: { limit: 50, off: false } });
        assert.deepStrictEqual([v.uniforms.bg.u_msg[3], v.uniforms.bg.u_fade[0], v.texts.limit.text, v.texts.limit.scale], [1, 0, '50', 1]);
        const three = build(T0, {}, { sign: { limit: 120, off: false } });
        assert.ok(three.texts.limit.text === '120' && three.texts.limit.scale < 1, 'three figures smaller');
        assert.ok(F.width(F.lbl, '120', L.cap, 0) * three.texts.limit.scale < 2 * L.r * L.ring[0] - 4, 'inside the ring');
        assert.ok(F.width(F.lbl, '90', L.cap, 0) < 2 * L.r * L.ring[0] - 8);
        // the dark part of a speed warning's flash: neither the sign nor its figure, and BMW's window stays closed
        const dark = build(T0, {}, { sign: { limit: 50, off: true } });
        assert.deepStrictEqual([dark.uniforms.bg.u_msg[3], dark.uniforms.bg.u_fade[0], dark.texts.limit.text], [0, 0, '']);
        // no limit known, or one that is no sign's figure: BMW's own sign through its window, as before
        [undefined, null, 0, 3, 400, NaN, '50'].forEach((x) => {
            const b = build(T0, {}, { sign: x === undefined ? undefined : { limit: x } });
            assert.deepStrictEqual([b.uniforms.bg.u_msg[3], b.uniforms.bg.u_fade[0], b.texts.limit.text], [0, 1, ''], String(x));
        });
        assert.strictEqual(build(T0, { carSign: false }, {}).uniforms.bg.u_fade[0], 0);
        // the place: centred on the wing's bottom contour (within a few px), clear of the dial, the tyre figures, the bottom row
        const edge = Geo.placeRect(Geo.zoomOf('left'), { x: 0, y: C.WING.bottom, w: 1, h: 1 }).y;
        assert.ok(Math.abs(L.cy - edge) <= 6, 'on the wing\'s bottom edge (' + Math.round(edge) + ')');
        const TY = C.PANELS.tyres, mid = Geo.toPanel(Geo.zoomOf('left'), (TY.divider[0] + TY.divider[1]) / 2, 0)[0];
        assert.ok(Math.abs(L.cx - mid) <= 1, 'centred under the tyre block (' + mid.toFixed(1) + ')');
        const dial = V.EFFECTS.filter((e) => e.name === 'fuel')[0].place;
        assert.ok(L.cx - L.r > dial.x + dial.w + 4, 'right of the fuel dial');
        assert.ok(L.cx + L.r < SG.cx - SG.r, 'left of where BMW draws its own');
        assert.ok(L.cy + L.r < C.PANELS.strip.baseline - C.PANELS.strip.cap - 20, 'above the bottom row');
        ['pRL', 'tRL', 'pRR', 'tRR'].forEach((k) => { const r = V.TEXT[k].place; assert.ok(r.y + r.h < L.cy - L.r + 12 || r.x > L.cx + L.r || r.x + r.w < L.cx - L.r, k); });
        const r = V.TEXT.limit.rect;
        assert.ok(inside(r) && Math.abs(r.x + r.w / 2 - L.cx) <= 1, 'the figure\'s layer centred on the sign');
    },
    'view: no badge of M Track\'s own; the car\'s badge shows through a window nothing else covers'() {
        const bw = C.CAR.badgeWindow, v = build(T0);
        // panel places: the background works in panel coordinates and keeps the windows where BMW draws
        const onPanel = (u) => u;
        assert.deepStrictEqual(onPanel(v.uniforms.bg.u_badgeWin), [bw.x, bw.y, bw.w, bw.h]);
        assert.deepStrictEqual(build(T0, { carBadge: false }).uniforms.bg.u_badgeWin, [0, 0, 0, 0]);
        assert.deepStrictEqual(onPanel(build(T0, { badgeWindowX: 920, badgeWindowY: 120 }).uniforms.bg.u_badgeWin).slice(0, 2), [920, 120]);
        // the car runs with every setting at its app.json default: those must be the measured place (0.2.0 shipped 900/90)
        const app = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'apps', 'markwwd_mtrack', 'app.json'), 'utf8'));
        const defaults = {};
        app.settings.forEach((x) => { defaults[x.key] = x.default; });
        assert.deepStrictEqual(build(T0, defaults).uniforms.bg.u_badgeWin, [bw.x, bw.y, bw.w, bw.h], 'app.json defaults = C.CAR.badgeWindow');
        ['badgeWindowX', 'badgeWindowY'].forEach((k) => {
            const it = app.settings.filter((x) => x.key === k)[0];
            assert.ok(it.steps.indexOf(it.default) >= 0, k + ': the default is one of the steps');
        });
        // the badge as the G21 shows it (photo of BMW's own display: x 912-1000, y 85-114; under M Track: x 918-1005,
        // y 93-119) wholly inside the open part of the window, clear of its fading edge
        const f = bw.fade;
        assert.ok(bw.x + f <= 912 && bw.x + bw.w - f >= 1005 && bw.y + f <= 85 && bw.y + bw.h - f >= 119, 'the whole badge open');
        assert.ok(bw.y + bw.h <= 136, 'BMW\'s map frame under the badge kept covered');
        const win = { x: bw.x, y: bw.y, w: bw.w, h: bw.h };
        V.EFFECTS.forEach((e) => { if (e.of !== 'bg') assert.ok(!overlap(e.place, win), e.name + ' covers the car\'s badge'); });
        V.TEXTS.forEach((t) => {
            const z = Geo.zoomOf(t.zoom), k = z ? z.k : 1, top = Geo.toPanel(z, 0, t.baseline)[1] - t.cap * k;
            assert.ok(!overlap({ x: t.place.x, y: top, w: t.place.w, h: t.cap * k }, win), t.name + ' covers the car\'s badge');
        });
        // the art atlas carries no badge any more (its top left was the drawn M3)
        const panel = S.panelSheet();
        let ink = 0;
        for (let y = 0; y < 40; y++) for (let x = 0; x < 134; x++) ink += panel.data[y * panel.w + x];
        assert.strictEqual(ink, 0, 'no badge in the atlas');
        assert.ok(!/0\.17, 0\.74, 1\.0|vec3\(1\.0, 0\.10, 0\.14\)/.test(BG), 'no stripe colours in the background');
    },
    'size: drawn larger (C.ZOOM), the side blocks keep clear of the brackets and the dials of BMW\'s bottom row'() {
        const zc = Geo.zoomOf('centre'), zl = Geo.zoomOf('left'), zr = Geo.zoomOf('right');
        const outerAt = (yPanel, side) => { const d = Geo.toDesign(zc, 0, yPanel)[1]; return Geo.toPanel(zc, Geo.mirrorX(Geo.bracketOuterX(d), side), d)[0]; };
        // the overview's icon column (right) and the tyre block's right edge (left), at their rows, on the panel
        const SU = C.PANELS.setup;
        for (let y = SU.top + 17; y <= SU.top + 4 * SU.rowH; y += 4) {
            const p = Geo.toPanel(zr, SU.iconX - 19, y);
            assert.ok(p[0] - outerAt(p[1], 1) >= 10, 'overview icons ' + (p[0] - outerAt(p[1], 1)).toFixed(1) + ' px from the right bracket at y ' + p[1].toFixed(0));
        }
        V.TEXTS.filter((t) => t.zoom === 'left' && /^[pt](FL|FR|RL|RR)$/.test(t.name)).forEach((t) => {
            const top = Geo.toPanel(zl, 0, t.baseline - t.cap)[1], bot = Geo.toPanel(zl, 0, t.baseline)[1];
            const right = Geo.toPanel(zl, t.x + F.width(F[t.face], '2.6', t.cap, 0) / (t.align === 'center' ? 2 : 1), 0)[0];
            [top, bot].forEach((y) => assert.ok(outerAt(y, -1) - right >= 10, t.name + ' clear of the left bracket'));
        });
        // the dials' scales and the word under the symbols stay above BMW's bottom row, drawn larger
        const dl = C.GAUGE.line.lower.concat([C.GAUGE.returns.bottom, C.GAUGE.symbol.word.fuel, C.GAUGE.symbol.word.oil]);
        dl.forEach((p) => assert.ok(Geo.toPanel(zl, p[0], p[1])[1] <= C.CAR.stripY - 4, 'the dials at y ' + p[1]));
    },
    'wings: every level bar of the drive overview sits inside the right wing, clear of its edge'() {
        const SU = C.PANELS.setup;
        let worst = -1e9;
        // three bars a row, two in the last (the shader's own counts for the car's rows)
        for (let row = 0; row < 4; row++) for (let j = 0; j < (row === 3 ? 2 : 3); j++) [-SU.barH, SU.barH].forEach((yy) => [j * SU.pitch, j * SU.pitch + SU.bar].forEach((bx) => {
            // a bar's corner as the background shader places it (bx = x - SU.x + y + 4)
            worst = Math.max(worst, Geo.wingDistance(SU.x + bx - yy - 4, SU.top + SU.rowH * row + SU.barY + yy));
        }));
        assert.ok(worst < -8, 'the nearest bar corner is ' + (-worst).toFixed(1) + ' px inside the contour');
        // the texts start with the bars, the icons stay clear of the right bracket
        assert.strictEqual(V.TEXT.setup0.x, SU.x);
        for (let y = SU.top; y < SU.top + 4 * SU.rowH; y += 10) assert.ok(SU.iconX - 19 > C.PANEL.w - Geo.bracketOuterX(y) + 12, 'icon column clear of the bracket at y ' + y);
        // the wing's contour: its widest at mid-height, mirrored, and clear of both dials' labels
        assert.ok(Math.abs(Geo.wingDistance(C.WING.edge, C.WING.midY)) < 0.01 && Math.abs(Geo.wingDistance(C.PANEL.w - C.WING.edge, C.WING.midY)) < 0.01);
        ['fuel', 'oil'].forEach((k) => C.GAUGE.labels[k].forEach((l) => assert.ok(Geo.wingDistance(l[0] + l[2], l[1] - C.GAUGE.labelCap / 2) > 4, k + ' label outside the wing')));
        assert.ok(!/mod\(bx/.test(SH.background('right')), 'bars placed from their index, not mod()');
    },
    'dials: one slim line of an even stroke, its ends coloured, as BMW draws them'() {
        const Gc = C.GAUGE, sheets = { fuel: S.gaugeSheet('fuel', { word: 'DIESEL' }), oil: S.gaugeSheet('oil') };
        const at = (d, x, y) => d.sheet.data[(Math.round(y - 0.5) - d.rect.y) * d.rect.w + Math.round(x - 0.5) - d.rect.x] / 255;
        ['fuel', 'oil'].forEach((kind) => {
            const L = S.gaugeLine(kind), X = (x) => Geo.mirrorX(x, kind === 'oil' ? 1 : -1);
            L.white.concat([L.low], L.high ? [L.high] : []).forEach((l) => {
                for (let i = 6; i + 6 < l.length; i += 8) {
                    const a = l[i], e = l[i + 1], k = Math.hypot(e[0] - a[0], e[1] - a[1]), n = [-(e[1] - a[1]) / k, (e[0] - a[0]) / k];
                    let wide = 0;
                    for (let t = -7; t <= 7; t += 0.25) if (at(sheets[kind], X(a[0] + n[0] * t), a[1] + n[1] * t) > 0.5) wide += 0.25;
                    assert.ok(wide >= 3.5 && wide <= 5.25, kind + ': the line ' + wide + ' px wide at ' + a);
                }
            });
            // the coloured end starts right where the white stops, a hair's gap between them
            const w = L.white[1][L.white[1].length - 1], c = L.low[0], gap = Math.hypot(w[0] - c[0], w[1] - c[1]);
            assert.ok(Math.abs(gap - Gc.ends.gap) < 0.1 && Math.abs((w[0] + c[0]) / 2 - Gc.ends[kind].bottomX) < 0.5, kind + ': the gap ' + gap);
        });
        // BMW's fuel dial has a red end at empty only, its temperature dial blue at cold and red at hot
        assert.strictEqual(S.gaugeLine('fuel').high, null);
        const hot = S.gaugeLine('oil').high;
        assert.ok(hot[hot.length - 1][1] < Gc.ends.oil.topY && S.gaugeLine('oil').white[0][0][1] > Gc.ends.oil.topY);
        // past its lower corner the line runs back inwards, thinner and fading: nothing left at its end
        const f0 = Gc.line.lower[Gc.line.lower.length - 1], e0 = Gc.returns.bottom;
        const back = [0.1, 0.4, 0.7, 1.1].map((t) => at(sheets.fuel, f0[0] + (e0[0] - f0[0]) * t, f0[1] + (e0[1] - f0[1]) * t));
        assert.ok(back[0] > 0.7 && back[0] > back[1] && back[1] > back[2] && back[2] > 0 && back[3] === 0, 'fading ' + back);
        // the figures of the photos: 0, a half and 1 on the fuel dial, none on the temperature dial
        assert.deepStrictEqual([Gc.numbers.fuel, Gc.numbers.oil, Gc.labels.oil], [['0', '1/2', '1'], [], []]);
        // the fuel's name under the pump only when it is known; COLD is printed, and shown by the shader while cold
        const ink = (d, kind) => { let n = 0; const w = Gc.symbol.word[kind], X = Geo.mirrorX(w[0], kind === 'oil' ? 1 : -1); for (let y = w[1] - 14; y < w[1]; y++) for (let x = X - 24; x < X + 24; x++) n += at(d, x + 0.5, y + 0.5) > 0.5 ? 1 : 0; return n; };
        assert.ok(ink(sheets.fuel, 'fuel') > 150 && ink(sheets.oil, 'oil') > 100);
        assert.strictEqual(ink(S.gaugeSheet('fuel', { word: '' }), 'fuel'), 0);
    },
    'view: BMW\'s Auto Hold and parking brake show through a window nothing of M Track\'s covers'() {
        const hw = C.CAR.holdWindow, pw = C.CAR.parkWindow, v = build(T0);
        const onPanel = (u) => u;
        assert.deepStrictEqual(onPanel(v.uniforms.bg.u_holdWin), [hw.x, hw.y, hw.w, hw.h]);
        assert.deepStrictEqual(onPanel(v.uniforms.bg.u_parkWin), [pw.x, pw.y, pw.w, pw.h]);
        // the setting closes AUTO H's window only: the red (P) is a warning light and always shows
        const off = build(T0, { carHold: false }).uniforms.bg;
        assert.deepStrictEqual([off.u_holdWin, off.u_parkWin], [[0, 0, 0, 0], [pw.x, pw.y, pw.w, pw.h]]);
        // the G21 photos, fitted to M Track's elements: AUTO H x 1777-1874, y 175-202 and the (P) x 1840-1906,
        // y 214-258 wholly open (inside the fading edges); BMW's rev-counter rim x 1764-1819, y 205-269 in neither
        const inOpen = (r, w) => r[0] >= w.x + w.fade && r[2] <= w.x + w.w - w.fade && r[1] >= w.y + w.fade && r[3] <= w.y + w.h - w.fade;
        assert.ok(inOpen([1777, 175, 1874, 202], hw), 'AUTO H open');
        assert.ok(inOpen([1840, 214, 1906, 258], pw), 'the (P) open');
        const rim = { x: 1764, y: 205, w: 55, h: 64 };
        [hw, pw].forEach((w) => assert.ok(!(rim.x < w.x + w.w && rim.x + rim.w > w.x && rim.y < w.y + w.h && rim.y + rim.h > w.y), 'BMW\'s rim covered'));
        [hw, pw].forEach((w) => {
            const win = { x: w.x, y: w.y, w: w.w, h: w.h };
            V.EFFECTS.forEach((e) => { if (e.of !== 'bg') assert.ok(!overlap(e.place, win), e.name + ' covers BMW\'s Auto Hold'); });
            V.TEXTS.forEach((t) => assert.ok(!overlap(t.place, win), t.name + ' covers BMW\'s Auto Hold'));
            // outside the right wing as it is drawn on the panel (the right side's zoom)
            for (let y = w.y; y <= w.y + w.h; y += 5) { const d = Geo.toDesign(Geo.zoomOf('right'), w.x, y); assert.ok(Geo.wingDistance(d[0], d[1]) > 0, 'window outside the wing at y ' + y); }
        });
    },
    'view: BMW\'s lane symbol shows through a window at the top left nothing of M Track\'s covers'() {
        const w = C.CAR.laneWindow, at = (s) => s.indexOf('vec4(' + [w.x, w.y, w.w, w.h].map((n) => n.toFixed(5)).join(', ') + ')') >= 0;
        // cut in the left part of the background alone, and outlined by the test pattern
        assert.ok(w.x + w.w < C.BACKGROUND.left.w);
        assert.deepStrictEqual([at(SH.background('left')), at(SH.background('centre')), at(SH.background('right')), at(SH.testPattern())], [true, false, false, true]);
        // two photos of the G21: the symbol x 66-112, y 150-207 wholly open, BMW's rim (from (160, 219) up to the right) not
        assert.ok(w.x + w.fade <= 66 - 6 && w.x + w.w - w.fade >= 112 + 6 && w.y + w.fade <= 150 - 6 && w.y + w.h - w.fade >= 207 + 6);
        assert.ok(w.x + w.w <= 160 - 12 && w.y + w.h <= 219);
        V.EFFECTS.forEach((e) => { if (e.of !== 'bg') assert.ok(!overlap(e.place, w), e.name + ' covers BMW\'s lane symbol'); });
        V.TEXTS.forEach((t) => assert.ok(!overlap(t.place, w), t.name + ' covers BMW\'s lane symbol'));
        for (let y = w.y; y <= w.y + w.h; y += 5) { const d = Geo.toDesign(Geo.zoomOf('left'), w.x + w.w, y); assert.ok(Geo.wingDistance(d[0], d[1]) > 0, 'window outside the wing at y ' + y); }
    },
    'view: BMW\'s speed-limit sign shows through a round window clear of M Track\'s own drawing'() {
        const sg = C.CAR.signWindow, v = build(T0);
        assert.strictEqual(v.uniforms.bg.u_fade[0], 1, 'open by default');
        assert.strictEqual(build(T0, { carSign: false }).uniforms.bg.u_fade[0], 0);
        // the G21 photos: the sign's ring x 489-582, y 575-665 (and x 495-577, y 578-663): inside the window
        [[489, 620], [582, 620], [536, 575], [536, 665]].forEach((p) => assert.ok(Math.hypot(p[0] - sg.cx, p[1] - sg.cy) <= sg.r + 1, 'the ring at ' + p));
        const box = { x: sg.cx - sg.r, y: sg.cy - sg.r, w: 2 * sg.r, h: 2 * sg.r };
        for (let a = 0; a < 360; a += 3) {
            const x = sg.cx + sg.r * Math.cos(a * Geo.RAD), y = sg.cy + sg.r * Math.sin(a * Geo.RAD);
            // the left rev bracket (its outer contour, on the panel through the centre's zoom) at least 4 px away
            const c = Geo.toDesign(Geo.zoomOf('centre'), x, y);
            if (c[1] >= C.BRACKET.top && c[1] <= C.BRACKET.bottom) assert.ok((Geo.bracketOuterX(c[1]) - c[0]) * C.ZOOM.k >= 4, 'clear of the bracket at ' + a);
            // the wing's bottom edge no more than touched
            const w = Geo.toDesign(Geo.zoomOf('left'), x, y);
            assert.ok(Geo.wingDistance(w[0], w[1]) > -1.5, 'clear of the wing at ' + a);
        }
        // no dial, no shift light and none of the strings in it (the bottom row's figures start under it)
        V.EFFECTS.forEach((e) => { if (e.of !== 'bg' && e.name !== 'revL') assert.ok(!overlap(e.place, box), e.name + ' covers the sign'); });
        V.TEXTS.forEach((t) => {
            const k = t.place.w / t.rect.w, top = t.place.y + (t.baseline - t.cap - t.rect.y) * k;
            assert.ok(!overlap({ x: t.place.x, y: top, w: t.place.w, h: t.cap * k }, box), t.name + ' covers the sign');
        });
        const b = C.CAR.belt;
        assert.ok(Math.hypot(Math.max(b[0] - sg.cx, 0), Math.max(b[1] - sg.cy, 0)) > sg.r, 'clear of the seat-belt light');
    },
    'view: LIM ASSIST\'s window is off by default; opened, the tyre block\'s car and cross make room'() {
        const lm = C.CAR.limWindow, v = build(T0);
        assert.strictEqual(v.uniforms.bg.u_fade[0] >= 2, false);
        assert.ok(v.uniforms.bg.u_lines[3] > 0, 'the cross as it was');
        const on = build(T0, { carLim: true }).uniforms.bg;
        assert.strictEqual(on.u_fade[0], 3, 'the sign and LIM ASSIST');
        assert.strictEqual(on.u_lines[3], 0, 'the cross gone');
        assert.strictEqual(build(T0, { carLim: true, carSign: false }).uniforms.bg.u_fade[0], 2);
        // with two readouts in place of the tyres there is no room for it: closed, or BMW's symbol would stand under their figures
        assert.strictEqual(build(T0, { carLim: true, leftBlock: 'engine' }).uniforms.bg.u_fade[0], 1);
        // the symbol as measured (x 307-361, y 365-412) wholly open
        assert.ok(lm.x + lm.fade <= 307 && lm.x + lm.w - lm.fade >= 361 && lm.y + lm.fade <= 365 && lm.y + lm.h - lm.fade >= 412);
        assert.ok(/u_fade\.x < 1\.5/.test(SH.background('left')), 'the car symbol is not drawn under the window');
        // the tyre figures stand clear of it (the columns move apart), a wide reading included
        const open = build(T0, { carLim: true }), z = Geo.zoomOf('left');
        ['pFL', 'tFL', 'pFR', 'tFR', 'pRL', 'tRL', 'pRR', 'tRR'].forEach((n) => {
            const t = V.TEXT[n], w = F.width(F.lbl, n[0] === 'p' ? '2.8' : '38', t.cap, 0) * z.k;
            const cx = Geo.toPanel(z, open.texts[n].x, 0)[0], base = Geo.toPanel(z, 0, t.baseline)[1];
            assert.ok(!overlap({ x: cx - w / 2, y: base - t.cap * z.k, w, h: t.cap * z.k }, { x: lm.x, y: lm.y, w: lm.w, h: lm.h }), n + ' clear of LIM ASSIST');
            assert.strictEqual(v.texts[n].x, t.x, n + ' at its place with the window closed');
        });
    },
    'the shift lights\' halo: whole inside their layer, clear of the car\'s badge, the two sides apart'() {
        const L = C.SHIFT, r = L.rect, g = L.glow.reach;
        for (let i = 0; i < L.perSide; i++) [-1, 1].forEach((side) => Geo.shiftSegment(i, side).forEach((p) => {
            assert.ok(p[0] - g >= r.x && p[0] + g <= r.x + r.w && p[1] - g >= r.y && p[1] + g <= r.y + r.h, i + ': ' + p);
            assert.ok((p[0] - C.PANEL.cx) * side >= g / 2, 'the halves\' halos fade out before they meet');
            if (Math.abs(p[0] - C.PANEL.cx) < 100) assert.ok(p[1] + g < C.CAR.badgeWindow.y, 'above the badge: ' + p[1]);
        }));
        assert.ok(L.glow.on > 0.24 && L.glow.on < 0.6);
    },
    'view: the active cruise control in the tyre block\'s place while it is on'() {
        const A = C.PANELS.acc, L = C.PANELS.lim, on = (more, set, input) => build(T0, set, Object.assign({ acc: Object.assign({ state: 2, car: true, bars: 1, sym: 2, assist: true, set: 90 }, more) }, input));
        const TYRES = ['tyreBar', 'tyreDeg', 'pFL', 'tFL', 'pFR', 'tFR', 'pRL', 'tRL', 'pRR', 'tRR'], texts = (v) => TYRES.map((n) => v.texts[n].text).join('');
        const off = build(T0), v = on();
        assert.deepStrictEqual([off.show.acc, on({ state: 0 }).show.acc, v.show.acc], [false, false, true]);
        assert.ok(texts(off).length > 20 && texts(on({ state: 0 })) === texts(off), 'the tyres while it is off');
        assert.strictEqual(texts(v), '', 'and none of their figures while it is on');
        assert.ok(off.uniforms.bg.u_lines[3] > 0 && v.uniforms.bg.u_lines[3] === 0, 'nor their car and cross');
        const eng = on({}, { leftBlock: 'engine' });
        assert.strictEqual(['l1Label', 'l1Value', 'l1Unit', 'l2Label', 'l2Value', 'l2Unit'].map((n) => eng.texts[n].text).join(''), '', 'the engine readouts make room as well');
        // green while it holds the speed, white while it does not; one bar for each step, none where the car says no step
        assert.deepStrictEqual(v.uniforms.acc.u_col, L.active.concat([1]));
        assert.deepStrictEqual(on({ state: 1, bars: 4 }).uniforms.acc.u_col, L.standby.concat([4]));
        // in motion: what its pace says; the light from below the last bar to past the surface's top edge, its glow weaker in white
        const pace = (o) => on({ bars: 3, pace: Object.assign({ grow: 1, car: 1, bars: 2.5, green: 0.5, run: null }, o) }).uniforms.acc;
        assert.deepStrictEqual([pace().u_col[3], pace({ car: 0.3 }).u_car, pace({ grow: 0.4 }).u_move[0], pace().u_move[1]], [2.5, [0.3], 0.4, -999]);
        assert.ok(pace().u_col.slice(0, 3).every((x, i) => Math.abs(x - (L.active[i] + L.standby[i]) / 2) < 0.002));
        assert.ok(pace({ run: 0 }).u_move[1] > 80 && pace({ run: 1 }).u_move[1] === -A.light.half && pace({ green: 0 }).u_move[2] < 0.5 && pace({ green: 1 }).u_move[2] === 1);
        assert.deepStrictEqual([v.uniforms.acc.u_car, on({ car: false }).uniforms.acc.u_car, on({ bars: 0 }).uniforms.acc.u_col[3]], [[1], [0], 0]);
        // its symbol and speed in LIM ASSIST's place, the limiter's own where that is on
        assert.deepStrictEqual([v.show.lim, v.uniforms.lim.u_row, v.uniforms.lim.u_part, v.texts.limSet.text, v.uniforms.lim.u_col.slice(0, 3)], [true, [1], [1], '90', L.active]);
        assert.deepStrictEqual([on({ sym: 1 }).uniforms.lim.u_col.slice(0, 3), on({ sym: 0 }).show.lim, on({ sym: 0 }).texts.limSet.text], [L.standby, false, '']);
        const both = on({ sym: 0 }, {}, { lim: { state: 2, assist: true, set: 50, off: false } });
        assert.deepStrictEqual([both.show.lim, both.uniforms.lim.u_row, both.texts.limSet.text, both.show.acc], [true, [0], '50', true]);
        assert.deepStrictEqual(on({}, {}, { lim: { state: 0, assist: false, set: 0, off: false } }).uniforms.lim.u_row, [1]);
        assert.strictEqual(on({}, { carLim: true }).uniforms.bg.u_fade[0], 1, 'BMW\'s window in the tyre block closed');
        // all of it inside its layer, inside the wing, clear of the symbol, the sign and the bracket
        const B = A.bars, n = B.max, len = B.lead + B.tail - B.gap + n * (B.h + B.gap) + B.grow * n * (n - 1) / 2, foot = A.half + A.slope * len, r = A.rect;
        const past = A.glow.reach[1];
        assert.ok(A.cx - foot - past >= r.x - 1 && A.cx + foot + past <= r.x + r.w + 1 && A.top + len + past <= r.y + r.h, 'four steps and their glow: ' + foot + ' x ' + len);
        const art = require('../apps/markwwd_mtrack/mt_art_car');
        assert.ok(A.car[0] >= r.x && A.car[1] >= r.y && A.car[0] + art.w <= r.x + r.w && Math.abs(A.car[0] + art.w / 2 - A.cx) < 1 && A.car[1] + art.h > A.top, 'the car in the middle, on its surface');
        assert.strictEqual(art.pixels().length, art.w * art.h * 4);
        const z = Geo.zoomOf('left'), wing = (x, y) => { const p = Geo.toDesign(z, x, y); return -Geo.wingDistance(p[0], p[1]); };
        [[A.cx - A.half, A.top], [A.cx - foot, A.top + len]].forEach((p) => assert.ok(wing(p[0], p[1]) > 6, p + ': ' + wing(p[0], p[1]).toFixed(1) + ' px inside the wing'));
        assert.ok(A.top + len < C.PANELS.limit.cy - C.PANELS.limit.r - 20, 'above the speed limit');
        const half = F.width(F.lbl, '130', L.set.cap, 0.5) / 2;
        assert.ok(L.cx + half < A.cx - A.half - A.slope * (L.set.baseline - A.top) - 8 && L.cx + L.size[0] / 2 < A.cx - A.half - A.slope * (L.cy + L.size[1] / 2 - A.top) - 8, 'beside the symbol and its speed');
    },
    'view: M Track\'s own LIM ASSIST left of the tyre pressures, white in standby, green when active'() {
        const L = C.PANELS.lim, r = S.limRect(), e = V.EFFECTS.filter((x) => x.name === 'lim')[0];
        assert.deepStrictEqual(e.place, r, 'a panel place, not zoomed');
        const on = (state, more, set) => build(T0, set, { lim: Object.assign({ state, assist: true, off: false }, more) });
        assert.strictEqual(build(T0).show.lim, false, 'not known: not drawn');
        assert.strictEqual(on(0).show.lim, false, 'off');
        assert.deepStrictEqual([on(1).show.lim, on(1).uniforms.lim.u_col.slice(0, 3)], [true, L.standby]);
        assert.deepStrictEqual([on(2).show.lim, on(2).uniforms.lim.u_col.slice(0, 3)], [true, L.active]);
        assert.strictEqual(on(2, { off: true }).show.lim, false, 'the dark part of the limiter\'s warning flash');
        // the speed it is set to under it, in its colour, with it or not at all
        const speed = (state, more) => on(state, more).texts.limSet;
        assert.deepStrictEqual([speed(1, { set: 80 }).text, speed(1, { set: 80 }).color.slice(0, 3)], ['80', L.standby]);
        assert.deepStrictEqual([speed(2, { set: 130 }).text, speed(2, { set: 130 }).color.slice(0, 3)], ['130', L.active]);
        assert.deepStrictEqual([speed(1), speed(1, { set: 0 }), speed(0, { set: 80 }), speed(2, { set: 80, off: true }), build(T0).texts.limSet].map((x) => x.text), ['', '', '', '', '']);
        const LT = V.TEXT.limSet, half = F.width(F.lbl, '130', LT.cap, 0.5) / 2, foot = L.cy + L.size[1] / 2;
        assert.ok(LT.baseline - LT.cap > foot + 6 && LT.baseline - LT.cap < foot + 16, 'close under the symbol');
        [LT.baseline - LT.cap, LT.baseline].forEach((y) => { const p = Geo.toDesign(Geo.zoomOf('left'), L.cx - half, y); assert.ok(Geo.wingDistance(p[0], p[1]) < -8, 'inside the wing'); });
        assert.ok(L.cx + half < Geo.toPanel(Geo.zoomOf('left'), C.PANELS.tyres.cols[0] - F.width(F.lbl, '2.5', C.PANELS.tyres.cap, 0) / 2, 0)[0] - 12, 'clear of the tyre values');
        // without Speed Limit Assist only LIM: the cut runs between the two words
        assert.deepStrictEqual([on(1).uniforms.lim.u_part, on(1, { assist: false }).uniforms.lim.u_part], [[1], [0]]);
        const sh = S.limSheet().sheet, cut = on(1).uniforms.lim.u_col[3] * r.h, row = (y) => { let n = 0; for (let x = 0; x < sh.w; x++) n += sh.data[y * sh.w + x]; return n; };
        assert.ok(row(Math.round(cut)) < 300 && row(Math.round(cut) - 5) > 1000 && row(Math.round(cut) + 6) > 1000, 'the cut at ' + cut);
        assert.deepStrictEqual([sh.w, sh.h], [r.w, 2 * r.h], 'the cruise control\'s symbol in its lower half');
        assert.ok(row(r.h - 1) === 0 && row(r.h) === 0, 'with nothing where the two meet');
        // BMW's window in the tyre block stays closed while M Track knows the state, open (when set) while it does not
        [0, 1, 2].forEach((state) => assert.strictEqual(on(state, {}, { carLim: true }).uniforms.bg.u_fade[0], 1));
        assert.strictEqual(build(T0, { carLim: true }).uniforms.bg.u_fade[0], 3);
        // inside the wing and clear of every other text and layer, whatever the left block shows
        const ink = { x: L.cx - L.size[0] / 2, y: L.cy - L.size[1] / 2, w: L.size[0], h: L.size[1] }, z = Geo.zoomOf('left');
        [[0, 0], [1, 0], [0, 1], [1, 1]].forEach((c) => {
            const p = Geo.toDesign(z, ink.x + ink.w * c[0], ink.y + ink.h * c[1]);
            assert.ok(Geo.wingDistance(p[0], p[1]) < -8, 'corner ' + c + ' ' + (-Geo.wingDistance(p[0], p[1])).toFixed(1) + ' px inside the wing');
        });
        [undefined, 'engine'].forEach((block) => {
            const v = on(1, { set: 130 }, { leftBlock: block });
            V.TEXTS.forEach((t) => {
                const x = v.texts[t.name];
                if (!x || !x.text) return;
                const zt = Geo.zoomOf(t.zoom) || { k: 1 }, k = zt.k, w = F.width(F[t.face], x.text, t.cap, t.spacing) * k;
                const at = Geo.toPanel(Geo.zoomOf(t.zoom), typeof x.x === 'number' ? x.x : t.x, t.baseline);
                const box = { x: t.align === 'center' ? at[0] - w / 2 : t.align === 'right' ? at[0] - w : at[0], y: at[1] - t.cap * k, w, h: t.cap * k };
                assert.ok(!overlap({ x: ink.x - 10, y: ink.y - 6, w: ink.w + 20, h: ink.h + 12 }, box), t.name + ' (' + x.text + ') beside LIM ASSIST');
            });
        });
        // level with the tyre block's cross, midway between the wing's edge and the figures
        assert.ok(Math.abs(Geo.toPanel(z, 0, C.PANELS.tyres.divider[2])[1] - L.cy) < 4, 'level with the cross');
        const figures = Geo.toPanel(z, V.TEXT.pFL.x, 0)[0] - F.width(F.lbl, '2.6', V.TEXT.pFL.cap, 0) * z.k / 2;
        let edge = 0;
        for (let x = 60; x < 300; x++) { const p = Geo.toDesign(z, x, L.cy); if (Geo.wingDistance(p[0], p[1]) < 0) { edge = x; break; } }
        assert.ok(Math.abs((edge + figures) / 2 - L.cx) < 6, 'midway between ' + edge + ' and ' + figures.toFixed(0));
    },
    'overview: a long name is drawn smaller so every line ends inside the wing'() {
        const M = require(A + 'mt_modes'), SU = C.PANELS.setup, OVERVIEW = { page: 'setup', index: 0, count: 5 };
        let seen = 0;
        Object.keys(M.LABEL).forEach((mode) => ['P', 'R', 'N', 'D'].forEach((stage) => {
            const v = build(Object.assign({}, T0, { mode, stage }), {}, { mode, bc: OVERVIEW });
            V.TEXTS.filter((t) => /^setup\d$/.test(t.name)).forEach((t) => {
                const x = v.texts[t.name];
                if (!x.text) return;
                seen++;
                const w = F.width(F.lbl, x.text, t.cap, t.spacing) * x.scale;
                for (let y = t.baseline - t.cap * x.scale; y <= t.baseline; y += 2) {
                    assert.ok(Geo.wingDistance(t.x + w, y) <= -SU.inside + 1.5, x.text + ' ends ' + (-Geo.wingDistance(t.x + w, y)).toFixed(1) + ' px inside (' + t.name + ')');
                }
                assert.ok(x.scale === 1 || x.text.length > 12, x.text + ' at full size');
                assert.ok(x.scale >= 0.75, x.text + ' not too small (' + x.scale + ')');
            });
        }));
        assert.ok(seen >= 6 * 4 * 4, 'every line of every mode and gear checked (' + seen + ')');
        assert.ok(build(Object.assign({}, T0, { mode: 'sportind' }), {}, { mode: 'sportind', bc: OVERVIEW }).texts.setup0.scale < 1, 'SPORT INDIVIDUAL is the one made smaller');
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
        assert.ok(n.texts.r1Value.color[0] < d.texts.r1Value.color[0]);
    },
    'layout: layers inside the panel, under the hood line, clear of BMW gear window and seat-belt light'() {
        // where the layers land on the panel (C.ZOOM), not their design rects
        const gw = C.CAR.gearWindow, belt = { x: C.CAR.belt[0], y: C.CAR.belt[1], w: C.CAR.belt[2] - C.CAR.belt[0], h: C.CAR.belt[3] - C.CAR.belt[1] };
        V.EFFECTS.forEach((e) => {
            assert.ok(inside(e.place), e.name + ' ' + JSON.stringify(e.place));
            if (e.of !== 'bg') assert.ok(!overlap(e.place, gw), e.name + ' covers BMW\'s gear letter');
        });
        V.TEXTS.forEach((t) => {
            assert.ok(inside(t.place), t.name + ' ' + JSON.stringify(t.place));
            assert.ok(!overlap(t.place, gw), t.name + ' covers BMW\'s gear letter');
            // the glyphs themselves (cap height above the baseline) under the hood line, on the panel
            const z = Geo.zoomOf(t.zoom), k = z ? z.k : 1, glyphTop = Geo.toPanel(z, 0, t.baseline)[1] - t.cap * k - 4;
            [t.place.x, t.place.x + t.place.w].forEach((x) => assert.ok(glyphTop >= Geo.hoodY(Math.max(0, Math.min(1920, x))), t.name + ' under the hood at x ' + x));
        });
        ['clock', 'temp', 'range'].forEach((n) => {
            const t = V.TEXT[n], w = F.width(F[t.face], n === 'clock' ? '00:00' : n === 'range' ? '1000' : '+12.5', t.cap, t.spacing);
            assert.ok(!overlap({ x: t.x, y: t.baseline - t.cap, w, h: t.cap }, belt), n + ' under the seat-belt light');
            assert.ok(!overlap({ x: t.x, y: t.baseline - t.cap, w: w + 50, h: t.cap }, gw), n + ' over BMW\'s gear letter');
        });
    },
    'geometry: the bracket traced from the photos; its scale fit in the shader within half a pixel'() {
        // the outer contour at the photo's measured points (panel px, docs/DESIGN.md)
        [[123, 672], [198, 621], [273, 569], [360, 540], [423, 556], [513, 588], [597, 620]].forEach((m) => {
            assert.ok(Math.abs(Geo.bracketOuterX(m[0]) - m[1]) < 6, 'outer contour at y ' + m[0] + ': ' + Geo.bracketOuterX(m[0]).toFixed(1));
        });
        assert.ok(Math.abs(Geo.bracketWidth(360) - 70) < 0.01 && Math.abs(Geo.bracketWidth(117) - 40) < 0.01);
        assert.ok(Geo.bracketFit.maxErr * Geo.bracketLen < 0.5, 'fit error ' + (Geo.bracketFit.maxErr * Geo.bracketLen).toFixed(2) + ' px');
        for (let s = 0; s <= 1.0001; s += 0.1) assert.ok(Math.abs(Geo.bracketS(Geo.bracketY(s)) - s) < 1e-3, 'inverse at ' + s);
        assert.strictEqual(Geo.bracketY(0), C.BRACKET.bottom);
        assert.strictEqual(Geo.bracketY(1), C.BRACKET.top);
        assert.deepStrictEqual(Geo.scaleMarks(6000).filter((m) => m.label).map((m) => m.label), ['0', '1', '2', '3', '4', '5', '6']);
        assert.deepStrictEqual(Geo.scaleMarks(8000).filter((m) => m.label).map((m) => m.label), ['0', '2', '4', '6', '8']);
    },
    'layout: the brackets, numerals, dials and shift lights stay visible and clear of each other'() {
        for (let y = C.BRACKET.top; y <= C.BRACKET.bottom; y += 6) {
            [-1, 1].forEach((side) => {
                const xo = Geo.mirrorX(Geo.bracketOuterX(y), side);
                assert.ok(y > Geo.hoodY(xo) + 10, 'bracket at y ' + y);
            });
        }
        [6000, 8000].forEach((max) => Geo.scaleMarks(max).forEach((m) => {
            if (!m.label) return;
            [-1, 1].forEach((side) => {
                const n = S.numeralPos(m.s, side);
                assert.ok(n.baseline - C.BRACKET.numeral.cap > Geo.hoodY(n.x), 'numeral ' + m.label + ' under the hood');
                const w = F.width(F.track, m.label, C.BRACKET.numeral.cap, 0), r = S.bracketRect(side);
                const x0 = n.align === 'left' ? n.x : n.x - w;
                assert.ok(x0 >= r.x + 2 && x0 + w <= r.x + r.w - 2, 'numeral ' + m.label + ' inside its layer');
            });
        }));
        for (let i = 0; i < C.SHIFT.perSide; i++) [-1, 1].forEach((side) => Geo.shiftSegment(i, side).forEach((p) => assert.ok(p[1] > Geo.hoodY(p[0]), 'shift light ' + i)));
        for (let s = 0; s <= 1.0001; s += 0.1) [-1, 1].forEach((side) => {
            const p = Geo.gaugePoint(s, side), r = S.gaugeRect(side);
            assert.ok(p[0] > r.x + 4 && p[0] < r.x + r.w - 4 && p[1] > r.y + 4 && p[1] < C.CAR.stripY - 4, 'dial arc inside its layer, above the bottom row');
        });
        // the centre column's texts clear of each other and of the brackets' inner contours
        const box = (n) => { const t = V.TEXT[n]; return { x: t.rect.x, y: t.baseline - t.cap, w: t.rect.w, h: t.cap }; };
        assert.ok(!overlap(box('unit'), box('unit2')) && !overlap(box('speed2'), box('unit')));
        ['unit', 'unit2', 'speed2'].forEach((n) => {
            const b = box(n);
            assert.ok(b.x + b.w < 1920 - Geo.bracketInnerX(b.y + b.h) - 4, n + ' clear of the right bracket');
        });
    },
    'dials: the pointer follows the measured scale and mirrors at every reading'() {
        const samples = [[246.4, 632.6], [194.2, 619.1], [156.3, 572.1], [127.8, 507.9], [147.8, 460.0]];
        samples.forEach((p, i) => assert.deepStrictEqual(Geo.gaugePoint(i / 4, -1), p));
        // the fill's edge runs just inside the line, evenly (BMW's dial: a hair of dark between the scale and the fill)
        const L = S.gaugeLine('fuel'), line = L.white[0].concat(L.white[1], L.low);
        const toLine = (p) => Math.min.apply(null, line.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
        for (let s = 0; s <= 1.0001; s += 0.0625) {
            const d = toLine(Geo.gaugePoint(s, -1));
            assert.ok(d > 8.8 && d < 11.8, 'the line ' + d.toFixed(1) + ' px outside the fill at ' + s);
        }
        // the sheet: the edge line at full level along the track, the body under it kept below (the shader tells them apart)
        const g = S.gaugeSheet('fuel'), sh = g.sheet, r0 = g.rect;
        const at = (x, y) => sh.data[(r0.h + Math.round(y - 0.5) - r0.y) * r0.w + Math.round(x - 0.5) - r0.x] / 255;
        [0.2, 0.4, 0.6, 0.8].forEach((s) => {
            const q = Geo.gaugePoint(s, -1), dir = Geo.gaugeDir(s, -1);
            assert.ok(at(q[0] + dir[0] * 1.3, q[1] + dir[1] * 1.3) > 0.9, 'the edge line at ' + s);
            assert.ok(at(q[0] + dir[0] * 12, q[1] + dir[1] * 12) <= C.GAUGE.body + 0.01, 'the body under the line\'s level at ' + s);
            assert.ok(at(q[0] - dir[0] * 4, q[1] - dir[1] * 4) < 0.05, 'the channel dark at ' + s);
        });
        let last = Infinity;
        for (let i = 0; i <= 256; i++) {
            const s = i / 256, p = Geo.gaugePoint(s, -1), d = Geo.gaugeDir(s, -1);
            assert.deepStrictEqual(Geo.gaugePoint(s, 1), [C.PANEL.w - p[0], p[1]]);
            assert.deepStrictEqual(Geo.gaugeDir(s, 1), [-d[0], d[1]]);
            const v = p[1] + p[0] / 2;
            assert.ok(v < last, 'each diagonal must intersect the sweep once');
            last = v;
            // (the needle fades to nothing at its length: its last tenth has under a tenth of its light)
            const tip = Geo.gaugeNeedle(s).upper[2], x = p[0] + (tip[0] - p[0]) * 0.9, y = p[1] + (tip[1] - p[1]) * 0.9;
            const r = S.gaugeRect(-1);
            assert.ok(x < r.x + r.w - 5 && y > r.y + 5 && y < C.CAR.stripY - 5);
        }
    },
    'dials: the needle is a folded bar in the dial\'s perspective, as measured on BMW\'s'() {
        const deg = (a, b) => -Math.atan2(b[1] - a[1], b[0] - a[0]) / Geo.RAD, len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
        // its upper edge on BMW's dial (photos): [reading, degrees from the foot to the fold, from the fold to the tip, tolerance]
        [[0, 30.8, 17.9, 4], [0.16, 30.6, 17.7, 4], [0.375, 18.8, 13.5, 3], [0.47, 13.5, 11.5, 3], [1, 5.1, 6.9, 3]].forEach((m) => {
            const u = Geo.gaugeNeedle(m[0]).upper;
            assert.ok(Math.abs(deg(u[0], u[1]) - m[1]) < m[3], 'to the fold at ' + m[0] + ': ' + deg(u[0], u[1]).toFixed(1) + ' for ' + m[1]);
            assert.ok(Math.abs(deg(u[1], u[2]) - m[2]) < m[3], 'to the tip at ' + m[0] + ': ' + deg(u[1], u[2]).toFixed(1) + ' for ' + m[2]);
        });
        let last = null;
        for (let i = 0; i <= 100; i++) {
            const s = i / 100, n = Geo.gaugeNeedle(s), p = Geo.gaugePoint(s, -1), t = Geo.gaugePoint(Math.min(1, s + 0.01), -1), q = Geo.gaugePoint(Math.max(0, s - 0.01), -1);
            // its foot lies along the scale, the upper corner toward full, its middle on the needle's path
            const foot = [n.upper[0][0] - n.lower[0][0], n.upper[0][1] - n.lower[0][1]], path = [t[0] - q[0], t[1] - q[1]];
            assert.ok((foot[0] * path[0] + foot[1] * path[1]) / Math.hypot(foot[0], foot[1]) / Math.hypot(path[0], path[1]) > 0.999, 'the foot along the scale at ' + s);
            assert.ok(len([(n.upper[0][0] + n.lower[0][0]) / 2, (n.upper[0][1] + n.lower[0][1]) / 2], p) < 0.01);
            // widest at the fold, narrower at the tip; the shader's edges run through the same corners
            assert.ok(len(n.upper[1], n.lower[1]) > 7 && len(n.upper[2], n.lower[2]) < len(n.upper[1], n.lower[1]) * 0.75);
            const at = (c) => [(c[0] - n.at[0]) * n.dir[0] + (c[1] - n.at[1]) * n.dir[1], (c[0] - n.at[0]) * n.norm[0] + (c[1] - n.at[1]) * n.norm[1]];
            const up = (a) => (a < 0 ? n.edge[0] * -a : n.edge[3] * a) - n.edge[2], low = (a) => n.edge[2] + (a < 0 ? n.edge[1] * -a : -n.edge[3] * a);
            n.upper.forEach((c, j) => { const l = at(c); assert.ok(Math.abs(up(l[0]) - l[1]) < 0.01, 'upper corner ' + j + ' at ' + s); });
            n.lower.forEach((c, j) => { const l = at(c); assert.ok(Math.abs(low(l[0]) - l[1]) < 0.01, 'lower corner ' + j + ' at ' + s); });
            [n.upper[0], n.lower[0]].forEach((c) => assert.ok(Math.abs((c[0] - n.at[0]) * n.foot[0] + (c[1] - n.at[1]) * n.foot[1] + n.foot[2]) < 0.01, 'the foot\'s line at ' + s));
            assert.ok(n.edge.concat(n.foot, n.span).every(isFinite) && n.foot[3] >= 0);
            // it moves smoothly: no corner jumps from one reading to the next
            if (last) n.upper.concat(n.lower).forEach((c, j) => assert.ok(len(c, last[j]) < 6, 'corner ' + j + ' jumps ' + len(c, last[j]).toFixed(1) + ' at ' + s));
            last = n.upper.concat(n.lower);
        }
        // the shader gets it, and a missing value none
        const u = build(Object.assign({}, T0, { fuelL: 59 * 0.375 })).uniforms.fuel, n = Geo.gaugeNeedle(0.375);
        [[u.u_ptr, n.at.concat(n.dir)], [u.u_edge, n.edge], [u.u_foot, n.foot], [u.u_span, n.span]].forEach((x) => x[0].forEach((v, j) => assert.ok(Math.abs(v - x[1][j]) < 1e-3)));
        assert.strictEqual(build(Object.assign({}, T0, { fuelL: null })).uniforms.fuel.u_ptr[0], -1000);
    },
    'dials: tank calibration, reserve and engine oil stay separate from coolant'() {
        const input = (fuelL, oil) => build(Object.assign({}, T0, { fuelL, oil, coolant: 87 }), { tankLitres: 52 }).uniforms;
        [0, 0.25, 0.5, 0.75, 1].forEach((s) => {
            const u = input(52 * s, C.GAUGE.oil.min + (C.GAUGE.oil.max - C.GAUGE.oil.min) * s);
            assert.deepStrictEqual(u.oil.u_value, [s]);
            assert.deepStrictEqual(u.fuel.u_value, [s]);
            assert.deepStrictEqual(u.fuel.u_ptr, u.oil.u_ptr);
        });
        assert.strictEqual(input(4, 105).fuel.u_zone[3], 1);
        assert.strictEqual(input(26, 105).fuel.u_zone[3], 0);
        assert.strictEqual(input(null, 92).fuel.u_value[0], -1);
        assert.strictEqual(input(26, null).oil.u_value[0], -1);
        assert.strictEqual(input(26, 30).oil.u_value[0], 0);
        assert.strictEqual(input(26, 160).oil.u_value[0], 1);
        // where the white line meets its coloured ends the needle reads the zones they stand for: cold and hot
        const G0 = C.GAUGE, S0 = S.gaugeLine('oil');
        const near = (p) => { let best = 0, d = 1e9; for (let k = 0; k <= 400; k++) { const q = Geo.gaugePoint(k / 400, -1), e = Math.hypot(q[0] - p[0], q[1] - p[1]); if (e < d) { d = e; best = k / 400; } } return G0.oil.min + (G0.oil.max - G0.oil.min) * best; };
        assert.ok(Math.abs(near(S0.low[0]) - G0.oil.cold) < 6, 'blue ends at ' + near(S0.low[0]).toFixed(0) + ' C');
        assert.ok(Math.abs(near(S0.high[S0.high.length - 1]) - G0.oil.hot) < 6, 'red starts at ' + near(S0.high[S0.high.length - 1]).toFixed(0) + ' C');
    },
    'dials: both textures contain mirrored fill below the print without leaking into the range row'() {
        const left = S.gaugeSheet('fuel'), right = S.gaugeSheet('oil');
        const w = left.rect.w, h = left.rect.h, size = w * h;
        // the dials end above BMW's bottom row (drawn larger, C.ZOOM, they still do); the range's pump is the
        // background's, a panel place beside the range figures
        const strip = Math.min(h, Math.ceil(Geo.toDesign(Geo.zoomOf('left'), 0, C.CAR.stripY)[1] - left.rect.y)) * w;
        [left, right].forEach((dial) => {
            assert.strictEqual(dial.sheet.h, 2 * h);
            assert.ok(dial.sheet.data.slice(size, size + strip).some((v) => v > 200));
            assert.ok(!dial.sheet.data.slice(size + strip).some(Boolean));
            assert.ok(!dial.sheet.data.slice(strip, size).some(Boolean), 'no print in the bottom row');
        });
        const pump = [C.PANELS.strip.rangeX - 28, C.PANELS.strip.baseline - 23];
        assert.ok(SH.background('left').indexOf('vec2(' + pump[0].toFixed(5) + ', ' + pump[1].toFixed(5) + ')') > 0, 'the background draws the range\'s pump');
        let second = 0;
        for (let y = size; y < 2 * size; y += w) for (let x = 0; x < w; x++) {
            const a = left.sheet.data[y + x], b = right.sheet.data[y + w - 1 - x];
            if (a === b) continue;
            // the one difference: the fuel dial's second dark line (at a quarter), which the oil dial does not have
            const q = Geo.gaugePoint(0.25, -1), d = Geo.gaugeDir(0.25, -1), off = (y / w - h + left.rect.y + 0.5 - q[1]) * d[0] - (x + left.rect.x + 0.5 - q[0]) * d[1];
            assert.ok(b > a && Math.abs(off) < 1.5, 'the same fill but for that line: ' + off.toFixed(1) + ' px from it');
            second++;
        }
        assert.ok(second > 60, 'the oil dial is without it: ' + second);
    },
    'sheets: drawn inside their rects, nothing cut at the edges'() {
        [6000, 8000].forEach((max) => [-1, 1].forEach((side) => {
            const b = S.bracketSheet(side, R.resolveScale(get({ rpmMax: max }), max > 6000 ? 'petrol' : 'diesel'), {});
            const sh = b.sheet;
            let sum = 0, edge = 0;
            for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) {
                const v = sh.data[y * sh.w + x];
                sum += v;
                if (x === 0 || y === 0 || x === sh.w - 1 || y === sh.h - 1) edge += v;
            }
            assert.ok(sum > 50000, 'something drawn');
            assert.strictEqual(edge, 0, 'bracket sheet ' + side + ' max ' + max + ' cut at its edge');
        }));
        ['fuel', 'oil'].forEach((k) => {
            const sh = S.gaugeSheet(k).sheet;
            let edge = 0;
            for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) if (x === 0 || y === 0 || x === sh.w - 1 || y === sh.h - 1) edge += sh.data[y * sh.w + x];
            assert.strictEqual(edge, 0, k + ' sheet cut at its edge');
        });
        const lim = S.limSheet().sheet;
        let ink = 0;
        for (let y = 0; y < lim.h; y++) for (let x = 0; x < lim.w; x++) {
            const v = lim.data[y * lim.w + x];
            ink += v > 128 ? 1 : 0;
            if (x === 0 || y === 0 || x === lim.w - 1 || y === lim.h - 1) assert.strictEqual(v, 0, 'LIM ASSIST cut at its edge');
        }
        assert.ok(ink > 700, 'LIM ASSIST drawn (' + ink + ')');
    },
    'fonts cover every string the theme can show'() {
        const B = require(A + 'mt_bc'), RO = require(A + 'mt_readouts').READOUTS;
        const strings = ['SPORT+', 'SPORT INDIVIDUAL', 'ECO PRO', 'COMFORT', 'COMFORT+', 'COMFORT PLUS', 'ADAPTIVE', 'DEMO', 'km/h', 'mph', 'km', 'OFF', 'TOTAL', 'bar', '\u00b0C', 'l/100 km'];
        Object.keys(B.PAGES).forEach((k) => strings.push(B.PAGES[k].title, B.PAGES[k].sub));
        Object.keys(RO).forEach((k) => strings.push(RO[k].label, RO[k].short, RO[k].unit));
        strings.forEach((s) => assert.ok(F.covers(F.lbl, s), s));
        ['0123456789', '--', '-:--', '5.9', '1:05', 'PRNDSM', '1/2', '+12.5', '-4', '12:59'].forEach((s) => assert.ok(F.covers(F.num, s), s));
    },
    'shaders stay inside what KOMBIs were seen to take'() {
        const all = { bgL: SH.background('left'), bgC: SH.background('centre'), bgR: SH.background('right'), bracket: SH.bracket(), centre: SH.centre(), shift: SH.shift(), gauge: SH.gauge(), symbol: SH.symbol(), testPattern: SH.testPattern() };
        Object.keys(all).forEach((n) => {
            const src = all[n].replace(/\/\/.*$/gm, '');
            const tokens = (src.match(/[A-Za-z_]\w*|\d+\.?\d*|[-+*/<>=!&|]=?|[(){}[\];,.?:]/g) || []).length;
            const reads = (src.match(/texture2D\s*\(/g) || []).length;
            let vectors = 0;
            src.replace(/uniform\s+(float|vec2|vec3|vec4|mat4|sampler2D)\s+\w+(\[(\d+)\])?/g, (m, t, a, len) => { if (t !== 'sampler2D') vectors += (t === 'mat4' ? 4 : 1) * (len ? Number(len) : 1); return m; });
            const loops = src.match(/for\s*\([^)]*\)/g) || [];
            assert.ok(tokens < 4000, n + ': ' + tokens + ' tokens');
            assert.ok(reads <= 2, n + ': ' + reads + ' texture reads');
            assert.ok(vectors <= 22, n + ': ' + vectors + ' uniform vectors');
            // every loop a constant count of at most 8 (GLSL ES 1.00: int i = a; i < b; i++)
            loops.forEach((l) => {
                const m = /^for\s*\(int (\w+) = (\d+); \1 < (\d+); \1\+\+\)$/.exec(l);
                assert.ok(m, n + ': a loop of another form: ' + l);
                assert.ok(Number(m[3]) - Number(m[2]) <= 8, n + ': loop ' + l);
            });
            assert.ok(/GL_FRAGMENT_PRECISION_HIGH/.test(src), n + ': precision');
            assert.ok(/u_alive/.test(src), n + ': watchdog alpha');
            assert.ok(src.length < 65536, n + ': size');
        });
    },
};
