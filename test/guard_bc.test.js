'use strict';
const assert = require('assert');
const A = '../apps/markwwd_mtrack/';
const G = require(A + 'mt_guard');
const { BcButton, BcPages, Peek } = require(A + 'mt_bc');

/** A state where everything allows showing, at time now. */
const ok = (now, o) => Object.assign({
    enabled: true, killed: false, tripped: false, link: 'ready', quarantined: false, layerError: false, restore: false,
    ccActive: false, ccWaiting: false, target: 'shown', heldUntil: null, speedAt: now - 100, rpmAt: now - 100,
    speedStaleMs: 1000, lastErrorAt: null, demo: false, moving: false, bcPeek: false, theme: 'mtrack', themeWhy: 'mode',
}, o || {});

module.exports = {
    'nothing blocks: shows'() { assert.strictEqual(G.blocker(ok(10000), 10000), ''); },
    'each guard blocks with its reason'() {
        const now = 100000;
        const cases = [
            [{ enabled: false }, 'off'], [{ killed: true }, 'kill'], [{ tripped: true }, 'tripped'],
            [{ link: 'connecting' }, 'starting'], [{ link: 'down' }, 'renderer'], [{ link: 'unsupported' }, 'renderer'],
            [{ quarantined: true }, 'quarantine'], [{ layerError: true }, 'layerError'], [{ restore: true }, 'restore'],
            [{ ccActive: true }, 'cc'], [{ warnAhead: true }, 'ahead'], [{ ccWaiting: true }, 'ccSignal'], [{ target: 'unavailable' }, 'locked'],
            [{ target: 'waiting' }, 'held'], [{ target: 'parked' }, 'held'], [{ heldUntil: now + 5000 }, 'held'],
            [{ speedAt: null }, 'nospeed'], [{ speedAt: now - 1500 }, 'nospeed'], [{ speedAt: now + 5000 }, 'nospeed'],
            [{ rpmAt: now - 2000 }, 'norpm'], [{ lastErrorAt: now - 500 }, 'error'], [{ bcPeek: true }, 'bcpeek'],
            [{ theme: 'factory' }, 'mode'], [{ theme: 'factory', themeWhy: 'fallback' }, 'fallback'],
            [{ demo: true, moving: true }, 'demoMoving'],
        ];
        cases.forEach((c) => assert.strictEqual(G.blocker(ok(now, c[0]), now), c[1], JSON.stringify(c[0])));
    },
    'priority: a safety reason wins over the mode'() {
        const now = 5000;
        assert.strictEqual(G.blocker(ok(now, { ccActive: true, theme: 'factory', speedAt: null }), now), 'cc');
        assert.strictEqual(G.blocker(ok(now, { enabled: false, killed: true }), now), 'off');
    },
    'speed timeout is held to its bounds whatever is saved'() {
        const now = 100000;
        // a saved 60 s timeout is not taken: the default 1 s applies
        assert.strictEqual(G.blocker(ok(now, { speedStaleMs: 60000, speedAt: now - 1500 }), now), 'nospeed');
        assert.strictEqual(G.blocker(ok(now, { speedStaleMs: 3000, speedAt: now - 1500 }), now), '');
        // the app itself stood still: a moment for the car's answer, never more, and none for a speed marked invalid
        assert.strictEqual(G.blocker(ok(now, { speedAt: now - 1500, lateUntil: now + 100 }), now), '');
        assert.strictEqual(G.blocker(ok(now, { speedAt: now - 1500, lateUntil: now }), now), 'nospeed');
        assert.strictEqual(G.blocker(ok(now, { speedAt: now - 1500, lateUntil: now + 60000 }), now), 'nospeed');
        assert.strictEqual(G.blocker(ok(now, { speedAt: null, lateUntil: now + 100 }), now), 'nospeed');
    },
    'demo while parked ignores telemetry and the mode, never a safety guard'() {
        const now = 100000;
        assert.strictEqual(G.blocker(ok(now, { demo: true, speedAt: null, rpmAt: null, theme: 'factory' }), now), '');
        assert.strictEqual(G.blocker(ok(now, { demo: true, ccActive: true }), now), 'cc');
        assert.strictEqual(G.blocker(ok(now, { demo: true, warnAhead: true }), now), 'ahead');
        assert.strictEqual(G.blocker(ok(now, { demo: true, target: 'waiting' }), now), 'held');
    },
    'supervisor: shows after the hold, drops at once'() {
        const sv = new G.Supervisor(1000);
        let now = 0;
        assert.deepStrictEqual(sv.decide(ok(now), now), { show: false, reason: 'hold', close: false });
        now = 999; assert.strictEqual(sv.decide(ok(now), now).show, false);
        now = 1000; assert.strictEqual(sv.decide(ok(now), now).show, true);
        now = 1033; const r = sv.decide(ok(now, { ccActive: true }), now);
        assert.deepStrictEqual(r, { show: false, reason: 'cc', close: false });
        now = 1066; assert.strictEqual(sv.decide(ok(now), now).reason, 'hold');    // the hold starts again
        assert.strictEqual(sv.decide(ok(now, { enabled: false }), now).close, true);
    },
    'error guard: catches, counts, trips'() {
        let t = 0; const logged = [];
        const g = G.createErrorGuard({ log: { error: (m) => logged.push(m) }, now: () => t, limit: 3, windowMs: 1000 });
        let tripped = 0; g.onTrip(() => tripped++);
        const bad = g.guard('bad', () => { throw new Error('boom'); });
        assert.strictEqual(bad(), undefined);
        t = 100; bad(); assert.strictEqual(g.tripped(), false);
        t = 200; bad(); assert.strictEqual(g.tripped(), true);
        assert.strictEqual(tripped, 1);
        assert.strictEqual(logged.length, 2);       // one per name per 10 s, plus the stop line
        assert.strictEqual(g.guard('fine', (x) => x * 2)(21), 42);
        g.reset(); assert.strictEqual(g.tripped(), false);
    },
    'error guard: rejected promises are counted, not thrown'() {
        const g = G.createErrorGuard({ log: { error() {} }, now: () => 0 });
        return g.guard('async', () => Promise.reject(new Error('x')))().then(() => assert.strictEqual(g.count(), 1));
    },
    'BC button: a short stalk press is a click, a long hold (trip reset) is not'() {
        const b = new BcButton();
        assert.strictEqual(b.feedStalk(0, 0), false);           // first report: the baseline
        assert.strictEqual(b.feedStalk(0x40, 1000), false);
        assert.strictEqual(b.feedStalk(0, 1200), true);
        assert.strictEqual(b.feedStalk(0x40, 3000), false);
        assert.strictEqual(b.feedStalk(0, 5000), false);         // 2 s: trip reset
        assert.strictEqual(b.clicks, 1);
    },
    'BC button: other stalk bits never count'() {
        const b = new BcButton();
        b.feedStalk(0, 0);
        [0x01, 0x02, 0x04, 0x08, 0x05, 0].forEach((v, i) => assert.strictEqual(b.feedStalk(v, 100 + i * 100), false));
        assert.strictEqual(b.feedStalk(0x41, 1000), false);      // BC while indicating
        assert.strictEqual(b.feedStalk(0x01, 1300), true);
    },
    'BC button: selection changes count, deduplicated with the stalk'() {
        const b = new BcButton();
        b.feedStalk(0, 0); b.feedSelection(5, 0);
        assert.strictEqual(b.feedSelection(5, 100), false);
        b.feedStalk(0x40, 1000);
        assert.strictEqual(b.feedStalk(0, 1100), true);
        assert.strictEqual(b.feedSelection(6, 1300), false);     // the same press, seen twice
        assert.strictEqual(b.feedSelection(7, 3000), true);
        assert.strictEqual(b.clicks, 2);
        assert.strictEqual(b.feedSelection(null, 4000), false);
    },
    'BC pages cycle over the enabled ones'() {
        const p = new BcPages();
        p.set(['range', 'temps']);
        assert.strictEqual(p.current(), 'range');
        assert.strictEqual(p.next(), 'temps');
        assert.strictEqual(p.next(), 'range');
        p.set(['temps', 'trip']); assert.strictEqual(p.current(), 'trip');
        p.set([]); assert.strictEqual(p.current(), null); assert.strictEqual(p.next(), null);
    },
    'BC peek runs for its time'() {
        const k = new Peek();
        assert.strictEqual(k.active(0), false);
        k.press(1000, 10000);
        assert.ok(k.active(5000) && !k.active(11000));
        assert.strictEqual(k.left(6000), 5000);
    },
};
