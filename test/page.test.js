'use strict';
/*
 * The centre-screen pages (mt_page.js) and the entry (main.js), on the kit's own display: its controller and its touch
 * decide what is pressed, only the head unit's HMI and the renderer are stand-ins. Node 8 compatible.
 */
process.env.MGU_RENDERER = 'software';                  // the kit looks for no renderer: the tests hand it one
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const EventEmitter = require('events');
const APP = path.join(__dirname, '..', 'apps', 'markwwd_mtrack'), KIT = path.join(__dirname, '..', 'kit', 'runtime');
const spec = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));

// the kit is beside the app only in a build: ./kit/x is kit/runtime/x here, and main.js gets a kit that hands over what it is given
const resolve = Module._resolveFilename;
let mainImpl = null;
const FAKE_MGU = path.join(KIT, 'mgu-of-the-test.js');
require.cache[FAKE_MGU] = { id: FAKE_MGU, filename: FAKE_MGU, loaded: true, exports: { run(impl) { mainImpl = impl; } } };
Module._resolveFilename = function (name, parent) {
    if (/^\.\/kit\//.test(name) && parent && path.dirname(String(parent.filename)) === APP) {
        if (name === './kit/mgu') return FAKE_MGU;
        return resolve.call(this, path.join(KIT, name.slice(6)), parent);
    }
    return resolve.apply(this, arguments);
};
const { Display } = require(path.join(KIT, 'display'));
const themes = require(path.join(KIT, 'themes'));
const { Recorder } = require(path.join(KIT, 'record'));
const { Page, TABS } = require(path.join(APP, 'mt_page'));
const { Engine } = require(path.join(APP, 'mt_engine'));

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Out extends EventEmitter {
    start() {}
    stop() {}
    state() { return { link: 'ready', target: 'shown', layerError: '', quarantine: '' }; }
    sheets() {}
    setPreload() {}
    show() {}
    hide() {}
    frame() {}
    status() { return { link: 'ready', target: 'shown', layers: {}, errors: [], features: { text: true } }; }
    askSlots() {}
}

function settings(over) {
    const v = {}, ls = [];
    spec.settings.forEach((s) => { v[s.key] = s.default; });
    Object.assign(v, over || {});
    const item = (k) => spec.settings.filter((s) => s.key === k)[0];
    return { values: v, get: (k) => v[k], set(k, x) { v[k] = x; ls.forEach((fn) => fn(k, x)); }, onChange(fn) { ls.push(fn); }, item,
        display(k) { const s = item(k), o = s.options && s.options.filter((x) => x[0] === v[k])[0]; return o ? o[1] : (s.labels && s.labels[String(v[k])]) || String(v[k]) + (s.unit ? ' ' + s.unit : ''); } };
}

/** The pages on the screen: o.settings, o.eng, o.extra (room below the page: the kit has none under its bar), o.signals. */
function screen(o) {
    o = o || {};
    const s = settings(o.settings), vis = [], logs = [];
    const log = { info() {}, debug() {}, warn(m) { logs.push(String(m)); }, error(m, e) { logs.push('error ' + m + ' ' + (e && e.stack || '')); } };
    const ui = { shown: true, closed: 0, onVisible(fn) { vis.push(fn); }, onFocus() {}, isVisible(n) { return n === 'MAIN' && ui.shown; }, hasFocus: () => true,
        close() { ui.closed++; return Promise.resolve(); }, rhmi: { getByName: () => null } };
    const d = new Display(ui, log, spec, s, () => themes.theme('m_tricolour'));
    d.gpu = { ready: true, native: true, touch: true, visible: true, info: { controller: true }, screen: { w: 1920, h: 720 }, place() {}, claim() {}, show() {}, frame() {}, grab() {}, controller() {}, close() {}, slots() {} };
    d._place();
    if (o.extra !== undefined) d.place.extra = o.extra;
    let run = null;
    const ctx = { spec, settings: s, log, display: d, signals: o.signals || {}, theme: () => themes.theme('m_tricolour'), canvas: (w, h) => d.canvas(w, h), sheet: (x) => d.openSheet(x),
        ui: Object.assign(ui, { image: (n, cv) => { ctx.last = cv; return d.present('MAIN', cv, () => Promise.resolve()); } }),
        loop: (n, fps, fn) => { run = fn; return { kick() {} }; }, onLayout() {} };
    const page = new Page(ctx, o.eng || null);
    page.start();
    const S = { ctx, page, d, ui, s, logs, vis, draw() { run(); return ctx.last; }, k: 0,
        // the controller: turned n clicks, pressed, pushed (N, E, S, W); the page's next frame follows
        turn(n) { for (let i = 0; i < Math.abs(n); i++) { S.k += n > 0 ? 1 : -1; S.ccu(0, 0); } S.draw(); },
        press() { S.page.closedAt = -1e9; S.ccu(1, 0); S.ccu(0, 0); return sleep(1).then(() => { S.draw(); }); },
        push(dir) { S.ccu(0, S.tilt(dir)); S.ccu(0, 0); return sleep(1).then(() => { S.draw(); }); },
        ccu(pb, df) { d._ccu({ frontRotaryEncoderOperation: (S.k + 65536) % 65536, frontRotaryEncoderPushButton: pb, frontRotaryEncoderDeflection: df }); },
        tilt(dir) { const src = fs.readFileSync(path.join(KIT, 'display.js'), 'utf8'), m = new RegExp('TILT = [^;]*?(\\d+): \'' + dir + '\'').exec(src); return Number(m[1]); },
        tap(x, y) { d._touch(1, x, y); d._touch(3, x, y); },
        target: (key) => (d.pageTargets || []).filter((t) => t.key === key)[0],
        tapOn(key) { const t = S.target(key); assert.ok(t, key + ' is on the page'); S.tap(t.x + t.w / 2, t.y + t.h / 2); },
        stop() { if (d.sheet) d.closeSheet(); if (d.sheetTimer) clearInterval(d.sheetTimer); } };
    S.ccu(0, 0);
    S.draw();
    return S;
}
/** Every text a page draws: [{ s, x, w, y, size }]. */
function texts(S, fn) {
    const out = [], P = Recorder.prototype, was = P.text;
    P.text = function (str, x, y, size, c, o) {
        const w = this.textWidth(String(str), size, o || {}), a = o && o.align;
        out.push({ s: String(str), x: a === 'right' ? x - w : a === 'center' ? x - w / 2 : x, w, y, size });
        return was.apply(this, arguments);
    };
    try { fn(); } finally { P.text = was; }
    return out;
}
function engine(S) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-page-'));
    return new Engine({ log: quiet, settings: S || settings(), signals: { watch: () => ({ available: Promise.resolve(false), shutdown() {} }) }, dataDir: dir, Out });
}
function on(S, key) { return S.d.focusKey === 'tgt:' + key; }
/** The controller onto a target of the page. */
function go(S, key) {
    const ring = S.d._ring().map((p) => p.k), at = Math.max(0, ring.indexOf(S.d.focusKey)), to = ring.indexOf('tgt:' + key);
    assert.ok(to >= 0, key);
    if (S.d.focusKey === null || ring.indexOf(S.d.focusKey) < 0) { S.turn(1); return go(S, key); }
    if (to !== at) S.turn(to - at);
    assert.ok(on(S, key), key + ': ' + S.d.focusKey);
    return undefined;
}

const tests = {
    'every setting of app.json has its place on a page, with and without room below it'() {
        [0, 49].forEach((extra) => {
            const S = screen({ extra }), eng = engine(S.s), have = {}, bottom = 512 + extra;
            S.page.eng = eng;
            TABS.forEach((t) => {
                S.page.goTab(t[0]);
                S.draw();
                const list = S.d.pageTargets;
                list.forEach((q, i) => {
                    if (/^set:/.test(q.key)) have[q.key.slice(4)] = t[0];
                    assert.ok(q.y >= 38 && q.y + q.h <= bottom && q.x >= 0 && q.x + q.w <= 1600, t[0] + ': ' + q.key + ' is on the screen');
                    list.slice(i + 1).forEach((r) => assert.ok(q.x + q.w <= r.x || r.x + r.w <= q.x || q.y + q.h <= r.y || r.y + r.h <= q.y, t[0] + ': ' + q.key + ' and ' + r.key + ' overlap (room ' + extra + ')'));
                });
            });
            const without = spec.settings.map((s) => s.key).filter((k) => !have[k]);
            assert.deepStrictEqual(without, ['enabled'], 'only the main switch has a button of its own (Home)');
            assert.deepStrictEqual(S.logs, []);
            S.stop();
        });
    },
    async 'a setting\'s values with the controller: it starts on the one that is set, left closes them and not the app, the row keeps the controller'() {
        const S = screen({ settings: { shiftPoint: 4200 } });
        S.page.goTab('shift');
        S.draw();
        go(S, 'set:shiftPoint');
        await S.press();
        const steps = spec.settings.filter((s) => s.key === 'shiftPoint')[0].steps;
        assert.ok(S.d.sheet, 'the list is open');
        assert.strictEqual(steps[S.d.sheet.at], 4200, 'on the value that is set');
        await S.push('W');
        assert.ok(!S.d.sheet && S.ui.closed === 0, 'left closes the list only');
        assert.ok(on(S, 'set:shiftPoint'), 'the controller is on the row again');
        await S.press();
        S.turn(1);
        await S.press();
        assert.strictEqual(S.s.get('shiftPoint'), steps[steps.indexOf(4200) + 1]);
        assert.ok(!S.d.sheet && on(S, 'set:shiftPoint'));
        S.turn(1);
        assert.ok(on(S, 'set:shiftFlash'), 'and goes on from there: ' + S.d.focusKey);
        // a list opened with a finger: the first turn shows where the controller is
        S.d.focusKey = null;
        S.page.closedAt = -1e9;
        S.tapOn('set:shiftPoint');
        assert.ok(S.d.sheet && !S.d.sheet.controller);
        const at = S.d.sheet.at;
        S.turn(1);
        assert.ok(S.d.sheet.controller && S.d.sheet.at === at);
        await S.push('W');
        assert.ok(!S.d.sheet && S.ui.closed === 0);
        S.stop();
    },
    async 'a double tap on a value chooses it, once, and presses nothing under it; a tap beside the list closes it, one on its edge does nothing'() {
        const S = screen(), sets = [];
        S.s.onChange((k, v) => sets.push([k, v]));
        S.page.goTab('shift');
        S.draw();
        S.tapOn('set:shiftStart');
        // a value that has a switch of the page right under it
        const under = S.target('set:shiftFlash'), over = (q) => q.x + 20 < under.x + under.w && q.y + 14 > under.y && q.y + 14 < under.y + under.h;
        const o = S.d.sheetTargets.filter((q, i) => i < S.d.sheetTargets.length - 2 && over(q))[0];
        assert.ok(o, 'one of them is over the switch');
        S.tap(o.x + 20, o.y + 14);
        await sleep(30);
        S.draw();
        S.tap(o.x + 20, o.y + 14);
        await sleep(5);
        assert.deepStrictEqual(sets.map((x) => x[0]), ['shiftStart'], 'the second tap is not for the switch');
        S.page.closedAt = -1e9;
        S.tap(o.x + 20, o.y + 14);
        assert.deepStrictEqual(sets.map((x) => x[0]), ['shiftStart', 'shiftFlash'], 'later it is');
        S.tapOn('set:shiftStyle');
        const box = S.d.sheetTargets[S.d.sheetTargets.length - 2];
        S.tap(box.x + 4, box.y + 4);
        await sleep(1);
        assert.ok(S.d.sheet, 'the list\'s own edge');
        S.tap(box.x - 40, box.y + 4);
        await sleep(1);
        assert.ok(!S.d.sheet, 'beside it');
        assert.deepStrictEqual(S.logs, []);
        S.stop();
    },
    async 'one button switches to BMW\'s display and back: the controller stays on it'() {
        const S = screen(), eng = engine(S.s);
        S.page.attach(eng);
        S.draw();
        go(S, 'btn:display');
        await S.press();
        assert.ok(eng.status().restore, 'BMW\'s display');
        assert.ok(on(S, 'btn:display') && S.target('btn:display'));
        const says = (re) => texts(S, () => S.draw()).some((t) => re.test(t.s));
        assert.ok(says(/^BMW display restored until/) && !says(/comes back after this/));
        // the demo asked for after it shows first: the page does not say that BMW's display is there
        const st = eng.status, base = eng.status();
        eng.status = () => Object.assign({}, base, { demo: true, showing: true });
        assert.ok(!says(/^BMW display restored until/) && says(/^BMW's display comes back after this$/));
        eng.status = st;
        S.draw();
        await S.press();
        assert.ok(!eng.status().restore, 'and M Track again');
        S.stop();
    },
    async 'Car signals: the interface list is read once, left closes the list, the page behind is drawn once'() {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-names-')), 'list.json');
        const T = 'de.bmw.x.State';
        fs.writeFileSync(file, JSON.stringify({ interfaces: { 'de.bmw.x.SpeedLimiter': { fields: { statusSpeedLimiter: { dataRef: T, getter: { id: 1 } } } } },
            datatypes: { [T]: { type: 'struct', members: [{ name: 'limiterState', dataRef: 'UInt8' }] } }, instanceIDs: {} }));
        const Probe = require(path.join(APP, 'mt_probe')), survey = Probe.survey;
        let reads = 0;
        Probe.survey = (w, load) => { reads++; return survey(w, load, file); };
        const S = screen(), eng = engine(S.s);
        try {
            S.page.attach(eng);
            S.page.goTab('diag');
            S.draw();
            go(S, 'btn:dsig');
            let pages = 0;
            const draw = S.page.draw;
            S.page.draw = function () { pages++; return draw.apply(this, arguments); };
            await S.press();
            const modes = ['live', 'history', 'limiter', 'display', 'types', 'names'];
            for (const i of [2, 4, 5, 2, 4, 5, 3, 1, 0]) {
                S.turn(i - S.d.sheet.at);
                await S.press();
                assert.strictEqual(S.page.overlay.mode, modes[i]);
                const seen = texts(S, () => { S.page.box.draw(new Recorder(1600, 520, {})); }).map((t) => t.s).join('\n');
                if (i === 4) assert.ok(/limiterState: UInt8/.test(seen), seen);
                if (i === 5) assert.ok(/1 in 1 interfaces/.test(seen) && /SpeedLimiter/.test(seen), seen);
                if (i === 2 && eng.probe && eng.probe.targets.length) assert.ok(/statusSpeedLimiter/.test(seen), seen);
            }
            assert.strictEqual(reads, 1);
            pages = 0;
            for (let i = 0; i < 10; i++) S.d._paintSheet();
            S.draw();
            assert.ok(pages <= 1, 'behind an open list the page is not drawn again: ' + pages);
            await S.push('W');
            assert.ok(!S.d.sheet && !S.page.overlay && S.ui.closed === 0 && on(S, 'btn:dsig'));
            assert.deepStrictEqual(S.logs, []);
        } finally { Probe.survey = survey; S.stop(); }
    },
    'long lines on the pages get smaller before they are cut'() {
        const S = screen(), eng = engine(S.s);
        const st = eng.status();
        const long = 'BMW\'s cluster shows its own page over the theme, and M Track waits until the list is closed again (slot 0x203)';
        eng.status = () => Object.assign({}, st, { showing: false, reasonText: long });
        S.page.attach(eng);
        S.page.goTab('diag');
        const line = texts(S, () => S.draw()).filter((t) => /^not showing - /.test(t.s))[0];
        assert.ok(line.s.length > 100 && !/\.\.\.$/.test(line.s) && line.size < 15, JSON.stringify(line));
        // nothing on any page runs over the next column or the screen's edge
        TABS.forEach((t) => {
            S.page.goTab(t[0]);
            const all = texts(S, () => S.draw()).filter((x) => x.s && x.y > 40 && x.y < 512);
            all.forEach((a, i) => {
                assert.ok(a.x >= 0 && a.x + a.w <= 1600, t[0] + ' over the edge: ' + a.s);
                all.slice(i + 1).forEach((b) => {
                    if (a.s === b.s || Math.abs(a.y - b.y) > 6 || a.x >= b.x + b.w || b.x >= a.x + a.w) return;
                    if (t[0] === 'preview' || (t[0] === 'home' && a.x > 900)) return;       // the miniature cluster's own figures
                    assert.fail(t[0] + ': "' + a.s + '" and "' + b.s + '" run into each other');
                });
            });
        });
        S.stop();
    },
    'the pages without an engine: they draw, and say so'() {
        const S = screen();
        TABS.forEach((t) => { S.page.goTab(t[0]); S.draw(); });
        S.page.goTab('home');
        assert.ok(texts(S, () => S.draw()).some((t) => /did not start/.test(t.s)));
        assert.deepStrictEqual(S.logs, []);
        S.stop();
    },
    'main.js: with "Start with the car" off nothing starts until the app is looked at; on, it starts with the car'() {
        const started = [], start = Engine.prototype.start, stop = Engine.prototype.stop;
        Engine.prototype.start = function () { started.push(this); };
        Engine.prototype.stop = function () {};
        const listeners = process.listeners('exit').slice();
        try {
            require(path.join(APP, 'main.js'));
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-main-'));
            const make = (auto) => { const S = screen({ settings: { autoStart: auto } }); S.ui.shown = false; return Object.assign(S, { bg: { log: S.ctx.log, settings: S.s, signals: {}, dataDir: dir } }); };
            const off = make(false);
            assert.strictEqual(mainImpl.background(off.bg), null);
            const ctx = Object.assign(off.ctx, { dataDir: dir, background: null });
            mainImpl.start(ctx);                             // the platform makes the screens at the car's start too
            assert.strictEqual(started.length, 0, 'the car started, the app was not opened');
            off.vis.forEach((fn) => fn('SETTINGS', false));
            assert.strictEqual(started.length, 0);
            off.ui.shown = true;
            off.vis.forEach((fn) => fn('MAIN', true));
            assert.strictEqual(started.length, 1, 'opened');
            off.draw();
            off.vis.forEach((fn) => { fn('MAIN', false); fn('MAIN', true); });
            assert.strictEqual(started.length, 1, 'once');
            off.stop();
            const with_ = make(true), eng = mainImpl.background(with_.bg);
            assert.ok(eng && started.length === 2);
            mainImpl.start(Object.assign(with_.ctx, { dataDir: dir, background: eng }));
            assert.strictEqual(started.length, 2, 'the pages are over the same engine');
            with_.stop();
        } finally {
            Engine.prototype.start = start; Engine.prototype.stop = stop;
            process.listeners('exit').filter((fn) => listeners.indexOf(fn) < 0).forEach((fn) => process.removeListener('exit', fn));
        }
    },
};

module.exports = tests;
