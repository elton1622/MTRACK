'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const A = '../apps/markwwd_mtrack/';
const { ClusterOut } = require(A + 'mt_cluster');
const V = require(A + 'mt_view');
const R = require(A + 'mt_rpm');
const SH = require(A + 'mt_shaders');

/** A stand-in for the cluster-render client: records what is sent, emits what the test says. */
class MockClient extends EventEmitter {
    constructor() { super(); this.sent = []; this.n = 1; MockClient.last = this; }
    connect() {} close() { this.closed = true; }
    _ref(kind, o) { const r = this.n++; this.sent.push([kind, r, o]); return r; }
    asset(o) { return this._ref('asset', o); } effect(o) { return this._ref('effect', o); } text(o) { return this._ref('text', o); }
    font(a, o) { return this._ref('font', o); } value(o) { return this._ref('value', o); }
    pixels(r, rects, px) { this.sent.push(['pixels', r, px.length]); return true; }
    uniform(r, name, v) { this.sent.push(['uniform', r, name, v]); } bind() {} link(r, name, v) { this.sent.push(['link', r, name, v]); }
    set(r, o) { this.sent.push(['set', r, o]); } setText(r, t) { this.sent.push(['setText', r, t]); return true; }
    textStyle(r, o) { this.sent.push(['textStyle', r, o]); return true; }
    animate(r, o) { this.sent.push(['animate', r, o]); return 7; } stop(r, a) { this.sent.push(['stop', r, a]); }
}
const quiet = { info() {}, warn() {}, error() {} };

module.exports = {
    'builds every layer hidden, then shows them all in one go'() {
        let t = 0;
        const out = new ClusterOut({ log: quiet, now: () => t, Client: MockClient });
        out.start();
        const c = MockClient.last;
        const effects = c.sent.filter((x) => x[0] === 'effect'), texts = c.sent.filter((x) => x[0] === 'text');
        assert.strictEqual(effects.length, V.EFFECTS.length);
        assert.strictEqual(texts.length, V.TEXTS.length);
        effects.concat(texts).forEach((x) => assert.strictEqual(x[2].visible, false, 'made hidden'));
        effects.forEach((x) => assert.ok(/gl_FragColor/.test(x[2].fs) && x[2].z >= 0));
        c.emit('ready');
        c.sent = [];
        out.setShown(true);
        const sets = c.sent.filter((x) => x[0] === 'set' && x[2].visible === true);
        assert.strictEqual(sets.length, V.EFFECTS.length + V.TEXTS.length);
        c.sent = [];
        out.setShown(false);
        assert.strictEqual(c.sent.filter((x) => x[0] === 'set' && x[2].visible === false).length, V.EFFECTS.length + V.TEXTS.length);
    },
    'sends only what changed'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        const view = (rpm) => V.build({ t: { speed: 50, rpm, oil: 90, coolant: 90, stage: 'D', gear: 3, mode: 'sport' }, sc, cold: null, rpm,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get });
        const n1 = out.apply(view(2000));
        assert.ok(n1 > 50, 'the first view sends everything (' + n1 + ')');
        assert.strictEqual(out.apply(view(2000)), 0, 'the same view sends nothing');
        const n3 = out.apply(view(2100));
        assert.strictEqual(n3, 4, 'a new rpm is two uniforms on each bracket, its scale position and its pointer (' + n3 + ')');
    },
    'the background: its values go to each of its three layers that declares them, never the whole panel\'s place'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        const view = (more) => V.build(Object.assign({ t: { speed: 0, rpm: 800, oil: 90, coolant: 90, stage: 'P', mode: 'sport' }, sc, cold: null, rpm: 800,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get }, more));
        const to = () => { const o = {}; c.sent.filter((x) => x[0] === 'uniform').forEach((x) => { const n = out.names[x[1]]; if (/^bg/.test(n)) (o[n] = o[n] || []).push(x[2]); }); c.sent = []; return o; };
        const rects = c.sent.filter((x) => x[0] === 'uniform' && x[2] === 'u_rect' && /^bg/.test(out.names[x[1]])).map((x) => x[3]);
        assert.deepStrictEqual(rects, [[0, 0, 584, 720], [584, 0, 752, 720], [1336, 0, 584, 720]]);
        c.sent = [];
        out.apply(view());
        const first = to();
        Object.keys(first).forEach((n) => { const src = V.EFFECTS.filter((e) => e.name === n)[0]; first[n].forEach((u) => assert.ok(new RegExp('uniform \\w+ ' + u + '\\b').test(SH[src.shader](src.part)), n + ' has no ' + u)); assert.ok(first[n].indexOf('u_rect') < 0); });
        assert.deepStrictEqual(Object.keys(first), ['bgL', 'bgC', 'bgR']);
        assert.ok(first.bgL.indexOf('u_wheels') >= 0 && first.bgR.indexOf('u_parkWin') >= 0 && first.bgC.indexOf('u_msg') >= 0 && first.bgR.indexOf('u_msg') < 0);
        out.apply(view({ message: { text: 'Door open', doors: 1, triangle: 1, view: 'bar' } }));
        assert.deepStrictEqual(to(), { bgL: ['u_msg'], bgC: ['u_msg'] }, 'a message: what has it');
        out.setPreload(true);
        assert.deepStrictEqual(c.sent.filter((x) => x[0] === 'set').map((x) => [out.names[x[1]], x[2]]), [['bgC', { preload: true }]]);
    },
    'the frames between two views: the pointers alone, the same places as in the view, in one write'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        const view = (rpm) => V.build({ t: { speed: 50, rpm, oil: 90, coolant: 90, stage: 'D', gear: 3, mode: 'sport' }, sc, cold: null, rpm,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get });
        out.apply(view(2000));
        assert.strictEqual(out.move(V.motion(2000, sc)), 0, 'where the view had them');
        const log = [];
        c.sock = { cork: () => log.push('cork'), uncork: () => log.push('uncork') };
        const uniform = c.uniform.bind(c);
        c.uniform = (r, name, v) => { log.push(name); uniform(r, name, v); };
        out.batch(() => assert.strictEqual(out.move(V.motion(2100, sc)), 4));
        assert.deepStrictEqual(log, ['cork', 'u_rpm', 'u_ptr', 'u_rpm', 'u_ptr', 'uncork']);
        assert.strictEqual(out.apply(view(2100)), 0, 'the next view has nothing to add');
        [NaN, null, undefined, -50, 99999].forEach((x) => Object.keys(V.motion(x, sc).revL).forEach((k) => V.motion(x, sc).revL[k].forEach((n) => assert.ok(isFinite(n)))));
        // what is sent goes out even when the drawing throws
        log.length = 0;
        assert.throws(() => out.batch(() => { throw new Error('x'); }));
        assert.deepStrictEqual(log, ['cork', 'uncork']);
        assert.strictEqual(out.busy(), false);
        c.blocked = true;
        assert.strictEqual(out.busy(), true);
    },
    'BMW\'s door picture has the middle: the centre layer is hidden for it and comes back after'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        const view = (message) => V.build({ t: { speed: 0, rpm: 800, oil: 90, coolant: 90, stage: 'P', gear: 0, mode: 'sport' }, sc, cold: null, rpm: 800,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get, message });
        out.setShown(true);
        out.apply(view(null));
        const centre = c.sent.filter((x) => x[0] === 'effect')[V.EFFECTS.map((e) => e.name).indexOf('centre')][1];
        c.sent = [];
        out.apply(view({ text: 'Door open', doors: 1, triangle: 1, view: 'window' }));
        assert.deepStrictEqual(c.sent.filter((x) => x[0] === 'set' && x[2].visible !== undefined).map((x) => [x[1], x[2].visible]), [[centre, false]], 'only the centre layer goes');
        assert.ok(c.sent.some((x) => x[0] === 'uniform' && x[2] === 'u_msg' && x[3][0] === 2), 'the windows open');
        assert.ok(c.sent.some((x) => x[0] === 'setText' && x[2] === '0'), 'the small speed');
        c.sent = [];
        out.apply(view(null));
        assert.deepStrictEqual(c.sent.filter((x) => x[0] === 'set' && x[2].visible !== undefined).map((x) => [x[1], x[2].visible]), [[centre, true]]);
    },
    'a three-figure limit sits in the middle of its sign; a long line keeps its baseline'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        const view = (limit) => V.build({ t: { speed: 0, rpm: 800, stage: 'P', gear: 0, mode: 'sport' }, sc, cold: null, rpm: 800, shift: { lit: 0, flash: false, on: true },
            mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get, sign: { limit, off: false } });
        out.apply(view(50));
        const spec = V.TEXT.limit, L = require(A + 'mt_config').PANELS.limit;
        c.sent = [];
        const v = view(120);
        out.apply(v);
        const y = c.sent.filter((x) => x[0] === 'set' && x[2].y !== undefined).map((x) => x[2].y);
        assert.strictEqual(y.length, 1);
        // the layer's own offset from its top to the figures' middle, at the smaller size
        const middle = y[0] + (spec.baseline - spec.cap / 2 - spec.rect.y) * v.texts.limit.scale;
        assert.ok(Math.abs(middle - L.cy) <= 0.6, 'the middle at ' + middle + ', the sign\'s at ' + L.cy);
    },
    'the sign in motion: its figure grows about the sign\'s middle by the layer\'s own scale, with nothing written anew'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel'), L = require(A + 'mt_config').PANELS.limit, spec = V.TEXT.limit;
        const view = (limit, size) => V.build({ t: { speed: 0, rpm: 800, stage: 'P', gear: 0, mode: 'sport' }, sc, cold: null, rpm: 800, shift: { lit: 0, flash: false, on: true },
            mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get, sign: { limit, off: false, size, glow: 0 } });
        [50, 120].forEach((limit) => {
            out.apply(view(limit, 1));
            c.sent = [];
            out.apply(view(limit, 0.5));
            const set = c.sent.filter((x) => x[0] === 'set');
            assert.strictEqual(set.length, 1);
            assert.deepStrictEqual([set[0][2].sx, set[0][2].sy, set[0][2].px], [0.5, 0.5, spec.place.w / 2]);
            assert.ok(c.sent.every((x) => x[0] === 'set' || x[0] === 'uniform'), 'no text, no style');
            // the pivot on the panel is the sign's centre
            const top = spec.place.y + Math.round((1 - view(limit, 1).texts.limit.scale) * (spec.baseline - spec.cap / 2 - spec.rect.y));
            assert.ok(Math.abs(top + set[0][2].py - L.cy) <= 1, limit + ': about y ' + (top + set[0][2].py));
            assert.ok(Math.abs(spec.place.x + set[0][2].px - L.cx) <= 1);
            c.sent = [];
            out.apply(view(limit, 0.5));
            assert.deepStrictEqual(c.sent, [], 'nothing twice');
            out.apply(view(limit, 1));
            assert.strictEqual(c.sent.filter((x) => x[0] === 'set')[0][2].sx, 1);
        });
    },
    'no service for 10 s: reported down; a service without text layers: unsupported'() {
        let t = 1000;
        const out = new ClusterOut({ log: quiet, now: () => t, Client: MockClient });
        out.start();
        assert.strictEqual(out.state().link, 'connecting');
        t += 11000;
        assert.strictEqual(out.state().link, 'down');
        const out2 = new ClusterOut({ log: quiet, now: () => t, Client: MockClient });
        out2.start();
        const c = MockClient.last;
        c.texts = false; c.values = true;
        c.emit('ready');
        assert.strictEqual(out2.state().link, 'unsupported');
    },
    'the watchdog arms one animation of the shared value, and stops it when hidden'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.values = true; c.emit('ready');
        out.setShown(true);
        c.sent = [];
        out.watchdog(true); out.watchdog(true);
        const anims = c.sent.filter((x) => x[0] === 'animate');
        assert.strictEqual(anims.length, 2);
        assert.strictEqual(anims[1][2].anim, 7, 'the second arm replaces the first');
        assert.ok(/^0:1 \d+:1 \d+:0$/.test(anims[0][2].keys), anims[0][2].keys);
        out.setShown(false);
        assert.ok(c.sent.some((x) => x[0] === 'stop'), 'stopped when hidden: the value is its own 1 again');
    },
    'the watchdog fades text layers too: those that show something, with their colours, a few at a time, stopped when hidden'() {
        let t = 5000;
        const out = new ClusterOut({ log: quiet, now: () => t, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.values = true; c.emit('ready');
        const get = () => undefined, sc = R.resolveScale(get, 'diesel');
        out.apply(V.build({ t: { speed: 50, rpm: 2000, oil: 90, coolant: 90, stage: 'D', gear: 3, mode: 'sport', clock: { h: 7, m: 5 } }, sc, cold: null, rpm: 2000,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get }));
        out.setShown(true);
        c.sent = [];
        out.watchdog(true);
        const textAnims = c.sent.filter((x) => x[0] === 'animate' && x[2].property === 'uniform' && x[2].name === 'u_color');
        const up = V.TEXTS.filter((x) => out.sent[x.name].text), T = require(A + 'mt_config').TIMING;
        assert.ok(up.length > 15 && up.length < V.TEXTS.length && textAnims.length === up.length, 'the ' + up.length + ' texts there are, none for an empty one');
        // the text shader's u_color is premultiplied: the keys are, and the end is all zeros (alpha 0 alone would add)
        textAnims.forEach((a) => assert.ok(/^0:([\d.]+,[\d.]+,[\d.]+,[\d.]+) 3000:\1 3300:0,0,0,0$/.test(a[2].keys), a[2].keys));
        const dim = textAnims.map((a) => a[2].keys.split(' ')[0].slice(2).split(',').map(Number)).filter((c) => c[3] < 1);
        dim.forEach((c) => assert.ok(c[0] <= c[3] + 1e-9 && c[1] <= c[3] + 1e-9 && c[2] <= c[3] + 1e-9, 'premultiplied ' + c));
        c.sent = [];
        // from then on spread out: never all of them at once, each one again before its fade would begin
        const at = {}, most = [], late = []; let all = 0;
        textAnims.forEach((a) => { at[a[1]] = t; });
        for (let k = 0; k < 45; k++) {
            t += T.watchdogArmMs; c.sent = []; out.watchdog(true);
            const a = c.sent.filter((x) => x[0] === 'animate' && x[2].property === 'uniform');
            most.push(a.length); all += a.length;
            a.forEach((x) => { late.push(t - at[x[1]]); at[x[1]] = t; });
            Object.keys(at).forEach((k2) => assert.ok(t - at[k2] < T.textHoldMs - T.watchdogArmMs, 'again after ' + (t - at[k2])));
        }
        assert.ok(late.every((x) => x >= T.textArmMs) && late.slice(-20).every((x) => x <= T.textArmMs + 2 * T.watchdogArmMs), 'no sooner than need be');
        assert.ok(Math.max.apply(null, most) <= T.textsAtOnce, 'at most ' + Math.max.apply(null, most) + ' in one go');
        assert.ok(all / (45 * T.watchdogArmMs / 1000) < 25, Math.round(all / 9) + ' a second');
        // all armed at once again (a new colour for the night), and the app held up: spread out again by themselves
        [() => V.TEXTS.forEach((x) => { if (out._textUp(x.name)) out._armText(x.name); }), () => { t += 2 * T.textArmMs; out.watchdog(true); }].forEach((bulk, i) => {
            bulk();
            const n = [], seen = {};
            for (let k = 0; k < 30; k++) { t += T.watchdogArmMs; c.sent = []; out.watchdog(true); const a = c.sent.filter((x) => x[0] === 'animate' && x[2].property === 'uniform'); n.push(a.length); a.forEach((x) => { seen[x[1]] = true; }); }
            assert.ok(Math.max.apply(null, n) <= T.textsAtOnce && Object.keys(seen).length === up.length, (i ? 'held up: ' : 'recoloured: ') + n.join(' '));
        });
        // a text that goes: its fade goes with it; one that comes gets its own
        const name = up.filter((x) => /^p(FL|FR)$/.test(x.name))[0].name, ref = out.refs[name];
        const V2 = (acc) => V.build({ t: { speed: 50, rpm: 2000, oil: 90, coolant: 90, stage: 'D', gear: 3, mode: 'sport', clock: { h: 7, m: 5 } }, sc, cold: null, rpm: 2000,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get, acc });
        c.sent = []; out.apply(V2({ state: 2, car: true, bars: 1, sym: 2, assist: true, set: 90 }));
        assert.ok(c.sent.some((x) => x[0] === 'stop' && x[1] === ref) && c.sent.some((x) => x[0] === 'animate' && x[1] === out.refs.limSet));
        c.sent = []; out.apply(V2(null));
        assert.ok(c.sent.some((x) => x[0] === 'animate' && x[1] === ref) && c.sent.some((x) => x[0] === 'stop' && x[1] === out.refs.limSet));
        c.sent = [];
        out.setShown(false);
        assert.ok(c.sent.filter((x) => x[0] === 'stop').length > 15, 'hidden: every fade stopped');
    },
    'what a flicker of the whole theme could be is noted: the panel or the connection lost, a smaller budget'() {
        let t = 0;
        const notes = [], out = new ClusterOut({ log: quiet, now: () => t, Client: MockClient });
        out.on('note', (x) => notes.push(x));
        out.start();
        const c = MockClient.last, panel = (s, why) => c.emit('target', 'panel', s, '', why);
        c.texts = true; c.values = true; c.emit('ready');
        panel('acquiring'); panel('shown'); panel('lingering'); panel('idle');
        c.emit('budget', 2000, 2000, '');
        assert.deepStrictEqual(notes, [], 'nothing while M Track means to be hidden');
        out.setShown(true); panel('acquiring'); panel('shown');
        assert.deepStrictEqual(notes, []);
        panel('acquiring', 'scene removed'); t += 240; panel('acquiring'); panel('shown');
        c.emit('budget', 500, 2000, 'the display falls behind'); c.emit('budget', 500, 2000, 'the display falls behind');
        c.emit('disconnected'); c.emit('disconnected');
        assert.deepStrictEqual(notes, ['the panel is no longer shown: acquiring (scene removed)', 'the panel is shown again after 0.24 s',
            'cluster-render may send 500 of 2000 kB a second (the display falls behind)', 'the connection to cluster-render was lost']);
    },
    'a string made to fit: its size and spacing go with one text message, the layer lower so the baseline stays'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.values = true; c.emit('ready');
        const sc = R.resolveScale(() => undefined, 'diesel');
        const view = (mode) => V.build({ t: { speed: 0, rpm: 800, stage: 'P', gear: 0, mode, oil: 41, fuelL: 25 }, sc, cold: null, rpm: 800,
            shift: { lit: 0, flash: false, on: true }, mode, bc: { page: 'setup', index: 0, count: 5 }, demo: false, night: false, get: () => undefined });
        out.apply(view('sport'));
        const ref = out.refs.setup0, spec = V.TEXT.setup0;
        assert.strictEqual(c.sent.filter((x) => x[0] === 'textStyle' && x[1] === ref && x[2].size !== undefined).length, 0, 'SPORT at the size it was made');
        c.sent = [];
        const v = view('sportind');
        out.apply(v);
        const st = c.sent.filter((x) => x[0] === 'textStyle' && x[1] === ref && x[2].size !== undefined)[0];
        assert.ok(st && Math.abs(st[2].size - spec.psize * v.texts.setup0.scale) < 0.01 && st[2].spacing < spec.spacing * 1.1, JSON.stringify(st));
        const mv = c.sent.filter((x) => x[0] === 'set' && x[1] === ref && x[2].y !== undefined)[0];
        const k = spec.psize / spec.rect.size;
        assert.strictEqual(mv[2].y, spec.place.y + Math.round((1 - v.texts.setup0.scale) * (spec.baseline - spec.rect.y) * k));
        c.sent = [];
        out.apply(view('sport'));
        assert.ok(c.sent.some((x) => x[0] === 'set' && x[1] === ref && x[2].y === spec.place.y), 'back at its place at full size');
    },
    'a stopped output started again sends its sheets again (a new connection\'s sheets are empty)'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        const sc = R.resolveScale(() => undefined, 'diesel');
        out.start(); out.sheets(sc, {});
        out.stop(); out.start();
        const c = MockClient.last;
        out.sheets(sc, {});
        assert.strictEqual(c.sent.filter((x) => x[0] === 'pixels').length, 2 + 1 + 1 + 2 + 2 + 1, 'two font atlases, the panel art, the car ahead, both brackets, both dials and LIM ASSIST');
    },
    'the test pattern: an error of its own does not stop the theme; its boxes follow the windows'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.values = true; c.emit('ready');
        const get = (k) => ({ badgeWindowX: 906 })[k], sc = R.resolveScale(() => undefined, 'diesel');
        const view = V.build({ t: { speed: 0, rpm: 800, stage: 'P', gear: 0, mode: 'sport' }, sc, cold: null, rpm: 800,
            shift: { lit: 0, flash: false, on: true }, mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get });
        out.apply(view);
        out.testPattern(true);
        const ref = out.refs.test;
        const badge = c.sent.filter((x) => x[0] === 'uniform' && x[1] === ref && x[2] === 'u_badgeWin').pop();
        assert.deepStrictEqual(badge[3], view.uniforms.bg.u_badgeWin);
        assert.strictEqual(badge[3][0], 906);
        assert.ok(c.sent.some((x) => x[0] === 'link' && x[1] === ref && x[2] === 'u_alive' && x[3] === out.alive), 'it goes with the watchdog, like the theme');
        c.emit('layer', ref, 'error', 'effect did not compile');
        assert.strictEqual(out.state().layerError, '');
    },
    'both fonts pass cluster-render\'s own font parser (whole numbers: the first car test refused them)'() {
        const { parseFont } = require('../emulator/fake_cluster_render');
        const F = require(A + 'mt_fonts');
        [F.num, F.lbl].forEach((f) => {
            const glyphs = F.glyphTable(f), kerning = F.kerningTable(f);
            assert.ok(/^(\d+:-?\d+(,-?\d+){6})( \d+:-?\d+(,-?\d+){6})*$/.test(glyphs), f.name + ': glyphs are code:x,y,w,h,left,top,advance in integers');
            assert.ok(kerning === '' || /^(\d+,\d+:-?\d+)( \d+,\d+:-?\d+)*$/.test(kerning), f.name + ': kerning is first,second:amount in integers');
            const r = parseFont({ line: f.line, sdf: f.sdf, glyphs, kerning }, { w: f.w, h: f.h });
            assert.ok(!r.error, f.name + ': ' + r.error);
            assert.strictEqual(Object.keys(r.glyphs).length, Object.keys(f.glyphs).length);
            // M Track's own layout measures with the same whole-pixel advances the service uses
            Object.keys(f.glyphs).forEach((c) => assert.ok(Number.isInteger(f.glyphs[c][6]), f.name + ' ' + c + ' advance'));
        });
        // what the car refused, refused here too
        assert.strictEqual(parseFont({ line: 83, sdf: 7, glyphs: '32:0,0,0,0,0,0,11.03' }, { w: 1024, h: 248 }).error, "a font's glyphs are code:x,y,w,h,left,top,advance");
    },
    'a layer error on an effect layer is critical, on a text layer it is not'() {
        const out = new ClusterOut({ log: quiet, now: () => 0, Client: MockClient });
        out.start();
        const c = MockClient.last;
        c.texts = true; c.emit('ready');
        c.emit('layer', out.refs.mode, 'error', 'the renderer refused 3 glyphs');
        assert.strictEqual(out.state().layerError, '');
        // every text layer, whatever its name (the tyre block, mph, OFF, the odometer ...)
        V.TEXTS.forEach((t) => c.emit('layer', out.refs[t.name], 'error', 'the renderer refused 2 glyphs'));
        assert.strictEqual(out.state().layerError, '', 'a text layer in error is never critical');
        c.emit('refused', 'layer', out.refs.speed2, 'too many layers');
        assert.strictEqual(out.state().layerError, '', 'a refused text layer is a missing label');
        c.emit('layer', out.refs.revL, 'error', 'effect did not compile');
        assert.ok(/^revL: effect did not compile$/.test(out.state().layerError), out.state().layerError);
        c.emit('layer', out.refs.revL, 'shown');
        assert.strictEqual(out.state().layerError, '', 'cleared when the layer recovers');
        c.emit('refused', 'bind', out.refs.bgR, 'the shader has no sampler u_panel');
        assert.ok(/^bgR: the shader has no sampler/.test(out.state().layerError));
        c.emit('disconnected');
        assert.strictEqual(out.state().layerError, '', 'judged afresh after the client reconnects');
    },
};
