'use strict';
/*
 * The engine's decisions with a stand-in for the cluster output and a clock of its own: fast, no sockets.
 * Node 8 compatible.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const EventEmitter = require('events');
const A = '../apps/markwwd_mtrack/';
const { Engine } = require(A + 'mt_engine');
const C = require(A + 'mt_config');
const V = require(A + 'mt_view');
const Slots = require(A + 'mt_slots');
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'markwwd_mtrack', 'app.json'), 'utf8'));

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS', FES = 'de.bmw.infotainment.drivingexcitement.FES';
const VI = 'de.bmw.infrastructure.VehicleInformation', CCM = 'de.bmw.infotainment.checkcontrol.CheckControlMaster';
const KI2 = 'de.bmw.infotainment.KombiInterface_2', DOORS = 'de.bmw.body.DoorsWindowsRoofMirrors';
/** The door switches as the car sends them: all closed but those given ({ DRD: ..., PSD, DRDR, PSDR }). */
const door = (open) => { const v = {}; ['DRD', 'PSD', 'DRDR', 'PSDR'].forEach((k) => { v['statusDoorSwitch' + k] = open[k] !== undefined ? open[k] : 'TUERKONTAKT_GESCHLOSSEN'; }); return v; };

class FakeOut extends EventEmitter {
    constructor() { super(); this.shown = false; this.test = false; this.wd = []; this.stopped = false; this.throwNext = false; }
    start() {}
    stop() { this.stopped = true; }
    // the panel: taken from M Track (`taken`: until it has let go), else its own
    state() { const on = this.shown || this.test; if (!on) this.taken = false; return { link: 'ready', target: this.taken ? 'waiting' : on ? 'shown' : 'idle', layerError: '', quarantine: '' }; }
    // what the cluster shows: `content`, the slot lines; the service answers at once, when the test has made it one that does
    askSlots() {
        this.asked = (this.asked || 0) + 1;
        if (!this.clock || this.mute) return;
        this.slots = { at: this.clock(), table: Slots.parse('target panel: slot 0x203 scene 0x10004f8 1920x720: idle\n' + this.content.join('\n')) };
        this.emit('slots');
    }
    sheets() {}
    setPreload() {}
    apply(view) { this.view = view; if (this.throwNext) { this.throwNext = false; throw new Error('a view the renderer could not take'); } return 0; }
    move(U) { this.moves = (this.moves || 0) + 1; this.moved = U; return 0; }
    batch(fn) { fn(); }
    busy() { return !!this.behind; }
    testPattern(on) { this.test = !!on; }
    setShown(on) { this.shown = !!on; if (!on) this.wd.push(false); }
    watchdog(on) { this.wd.push(!!on); }
}

function rig(over, dataDir) {
    const v = {};
    app.settings.forEach((s) => { v[s.key] = s.default; });
    Object.assign(v, over || {});
    const fns = [];
    const st = { get: (k) => v[k], set: (k, x) => { v[k] = x; fns.forEach((f) => f(k, x)); }, onChange: (f) => fns.push(f) };
    let t = 1e9;
    const eng = new Engine({ log: quiet, settings: st, signals: null, dataDir: dataDir || os.tmpdir(), Out: FakeOut, now: () => t });
    eng.started = t;
    st.onChange((k) => eng._setting(k));
    const r = {
        eng, st,
        now: () => t,
        go(ms) { t += ms; eng._tick(); },
        feed(iface, field, value) { eng._signal(iface, field, value); },
        /** ms of driving at kmh (the car's values fresh every 100 ms), a tick after each. */
        run(ms, kmh, stage) { for (let i = 0; i < ms; i += 100) { r.drive(kmh, stage); r.go(100); } },
        drive(kmh, stage) {
            r.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: kmh === null ? 65535 : Math.round(kmh / 0.015625) });
            r.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 1800 * 4 });
            if (stage) r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: stage, statusActualGearDrive: stage === 'D' ? 'G3' : 'N_OR_P' });
        },
        /** Driving in SPORT with the Check Control list read: shown after the hold. */
        show(kmh, stage) {
            r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 1 });
            r.feed(CCM, 'basicList', []);
            r.drive(kmh === undefined ? 52 : kmh, stage || 'D');
            r.go(10);                                       // the first tick connects the output
            r.run(C.TIMING.showHoldMs + 100, kmh === undefined ? 52 : kmh, stage || 'D');
            return r.eng.decision;
        },
    };
    return r;
}

const FREE = ['slot 0x202 status 1: 0x1000351 class 512 map 0', 'slot 0x203 status 1: 0x10004f8 class 0 map 0'];
const LIST = ['slot 0x202 status 2: 0x1000351 class 512 map 1', 'slot 0x203 status 1: 0x10004f8 class 0 map 0'];
/**
 * The real subscriptions over a stand-in for the car: set.up[iface] = false takes a provider away (its getters fail then),
 * set.val[field] is what a getter answers (a function: its promise), set.asked counts the reads of each field.
 */
async function carRig(over) {
    const { Signals } = require(A + 'mt_signals'), r = rig(over), e = r.eng, subs = {}, set = { val: {}, asked: {} };
    const source = { watch: (iface, inst, h) => {
        subs[iface] = { available: true, h, error: null, shutdown() {}, proxy: { getValue: (f) => {
            set.asked[f] = (set.asked[f] || 0) + 1;
            const v = set.val[f];
            return typeof v === 'function' ? v() : v === undefined || !subs[iface].available ? Promise.reject(new Error('not available')) : Promise.resolve(v);
        } } };
        return Promise.resolve(subs[iface]);
    } };
    e.sig = new Signals({ source, log: quiet, guard: e.guard.guard, now: r.now, onSignal: (i, f, v, p) => e._signal(i, f, v, p) });
    await e.sig.start();
    const drive = async (ms, kmh, step) => { for (let i = 0; i < ms; i += step || 100) { r.drive(kmh); r.go(step || 100); await 0; await 0; await 0; } await sleep(2); };
    const text = (name) => e._view(r.now(), e._scale(), e._state(r.now())).texts[name].text;
    return Object.assign(r, { subs, set, driveAsync: drive, text });
}
const TPMS = 'de.bmw.infotainment.vehicle.TPMS';
const tyres = (field, n) => { const v = {}; ['FL', 'FR', 'RL', 'RR'].forEach((c, i) => { v[field + c + 'H'] = Array.isArray(n) ? n[i] : n; }); return v; };

/** M Track showing, with a service that says what the cluster shows; take(lines): BMW takes the panel. */
function slotRig() {
    const r = rig();
    r.show();
    const out = r.out = r.eng.out;
    out.clock = r.now; out.content = ['slot 0x202 status 1: 0x1000351 class 512 map 0', 'slot 0x203 status 2: 0x10004f8 class 0 map 1'];
    r.run(3000, 52, 'D');
    r.take = (lines) => { out.content = lines; out.taken = true; r.run(300, 52, 'D'); };
    return r;
}

module.exports = {
    'BMW\'s list: left alone for as long as it is open, and M Track is back as soon as it has closed'() {
        const r = slotRig();
        assert.ok(r.out.asked >= 1, 'asked once while M Track shows');
        const n = r.out.asked;
        r.run(5000, 52, 'D');
        assert.strictEqual(r.out.asked, n, 'and then no more');
        r.take(LIST);
        assert.deepStrictEqual([r.eng.decision.reason, r.out.shown], ['held', false], 'gives way at once');
        r.run(25000, 52, 'D');
        assert.deepStrictEqual([r.eng.decision.reason, r.out.shown], ['held', false], 'still open after 25 s: not asked for');
        assert.ok(/list is open/.test(r.eng.status().reasonText));
        r.out.content = FREE;
        let ms = 0;
        while (!r.out.shown && ms < 5000) { r.run(100, 52, 'D'); ms += 100; }
        assert.ok(ms <= 800, 'back after ' + ms + ' ms');
        r.run(300, 52, 'D');
        const l = r.eng.slotLines();
        assert.ok(/^# BMW last took the display at \d\d:\d\d:\d\d for 2[5-6]\.?\d* s: BMW's list, 0x1000351 in slot 0x202$/.test(l[0]), l[0]);
        assert.ok(l.some((x) => /M Track is back after/.test(x)) && l.some((x) => /0x202: in use/.test(x)));
        // the next list the same way
        r.run(3000, 52, 'D');
        r.take(LIST);
        r.run(3000, 52, 'D');
        assert.strictEqual(r.out.shown, false);
        r.out.content = FREE; r.run(800, 52, 'D');
        assert.strictEqual(r.out.shown, true);
    },
    'the list opening again while M Track comes back: it waits again, no asking in between'() {
        const r = slotRig();
        r.take(LIST); r.run(2000, 52, 'D');
        r.out.content = FREE;
        while (!r.out.shown) r.run(100, 52, 'D');
        const times = r.out.wd.length;
        r.take(LIST); r.run(5000, 52, 'D');
        assert.deepStrictEqual([r.eng.decision.reason, r.out.shown], ['held', false]);
        assert.strictEqual(r.out.wd.filter((x, i) => i >= times && x === true).length, 0, 'never shown over it');
    },
    'anything else that takes the panel, and a service that says nothing: the fixed 10 s, as before'() {
        [(r) => r.take(FREE), (r) => { r.out.mute = true; r.take(LIST); }, (r) => r.take(['slot 0x202 status 0: 0x1000351 class 512 map 1', 'slot 0x203 status 0: 0x10004f8 class 0 map 0'])].forEach((take, i) => {
            const r = slotRig();
            take(r);
            r.run(C.TIMING.heldBackoffMs - 600, 52, 'D');
            assert.deepStrictEqual([r.eng.decision.reason, r.out.shown], ['held', false], 'case ' + i);
            r.run(600 + C.TIMING.showHoldMs + 200, 52, 'D');
            assert.strictEqual(r.out.shown, true, 'case ' + i);
        });
    },
    'a content that never goes away is not waited for twice; one that was there before is none at all'() {
        const r = slotRig(), stays = ['slot 0x201 status 2: 0x1000340 class 0 map 1'].concat(FREE);
        r.take(stays);
        r.run(C.TIMING.listMaxMs - 1000, 52, 'D');
        assert.strictEqual(r.out.shown, false);
        r.run(C.TIMING.heldBackoffMs + 3000, 52, 'D');
        assert.strictEqual(r.out.shown, true, 'after a minute it is not taken for a list any more');
        r.take(stays);
        r.run(C.TIMING.heldBackoffMs + C.TIMING.showHoldMs + 300, 52, 'D');
        assert.strictEqual(r.out.shown, true, 'and the next time only the fixed time');
        const q = slotRig();
        q.out.content = q.out.content.concat('slot 0x201 status 2: 0x1000341 class 0 map 1');
        q.eng.slotLines(); q.run(1500, 52, 'D');
        q.take(['slot 0x201 status 2: 0x1000341 class 0 map 1'].concat(FREE));
        q.run(20000, 52, 'D');
        assert.strictEqual(q.out.shown, false, 'one that came only later is not known: waited for');
    },
    'M Track off for another reason while the list is open: that reason counts, and nothing is asked for after it'() {
        const r = slotRig();
        r.take(LIST);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 4 });
        r.out.content = FREE; r.run(2000, 52, 'D');
        assert.deepStrictEqual([r.eng.decision.reason, r.out.shown], ['mode', false]);
        r.run(1000, 52, 'D');
        const n = r.out.asked;
        r.run(5000, 52, 'D');
        assert.strictEqual(r.out.asked, n);
        assert.ok(/^# BMW last took/.test(r.eng.slotLines()[0]));
    },
    'what the cluster shows is written down around an open door'() {
        const r = slotRig(), n = r.out.asked;
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 'TUERKONTAKT_OFFEN' }));
        r.run(3000, 0, 'P');
        assert.ok(r.out.asked >= n + 2 && r.out.asked <= n + 4, 'once a second');
        r.out.content = r.out.content.concat('slot 0x110 status 2: 0x1000777 class 0 map 1');
        r.run(1500, 0, 'P');
        const l = r.eng.slotLines();
        assert.ok(l.some((x) => /doors: \S+$/.test(x)) && l.some((x) => /0x110: in use . 0x1000777 shown/.test(x)), l.join('\n'));
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.run(C.TIMING.slotDoorMs + 4000, 0, 'P');
        const m = r.out.asked;
        r.run(5000, 0, 'P');
        assert.strictEqual(r.out.asked, m, 'and not for ever');
        // and when it gets 3 degrees or colder: BMW's own warning is on its display then
        r.feed('de.bmw.infrastructure.EnvironmentalInformation', 'ExteriorTemperature', { temperatureExterior: 85 });
        r.run(3000, 0, 'P');
        assert.ok(r.out.asked >= m + 2 && r.out.asked <= m + 4, 'once a second again');
        r.run(C.TIMING.slotColdMs + 1000, 0, 'P');
        const k = r.out.asked;
        r.run(5000, 0, 'P');
        assert.strictEqual(r.out.asked, k);
    },
    'shows after the hold in SPORT (the stand-in works)'() {
        const r = rig();
        assert.strictEqual(r.show().show, true);
        assert.strictEqual(r.eng.out.shown, true);
    },
    'a speed the car marks invalid releases at once, not after the timeout'() {
        const r = rig();
        r.show();
        r.drive(null);
        r.go(10);
        assert.strictEqual(r.eng.decision.show, false);
        assert.strictEqual(r.eng.decision.reason, 'nospeed');
        assert.strictEqual(r.eng.out.shown, false);
    },
    async 'a tick that throws: the theme goes at once and the loop goes on'() {
        const r = rig();
        r.show();
        assert.strictEqual(r.eng.out.shown, true);
        r.eng.out.throwNext = true;
        const real = r.eng._tick.bind(r.eng);
        let ticks = 0;
        r.eng._tick = () => { ticks++; real(); };
        r.eng._schedule(0);
        await sleep(150);
        r.eng.stop();
        assert.ok(ticks >= 2, 'the loop went on after the throw (' + ticks + ' ticks)');
        assert.strictEqual(r.eng.guard.count(), 1);
        assert.strictEqual(r.eng.decision.reason, 'error');
    },
    'while shown: 30 frames a second, each a whole tick; 60 (a setting), every other one a whole tick; without drift'() {
        // the loop on a clock of its own: each frame's work takes 0-3 ms and its timer comes 0-2 ms late
        const r = rig({ frameRate: '60' }), e = r.eng;
        let t = 5000, k = 0;
        const odd = (n) => (k = (k * 7 + 3) % 101) % (n + 1);
        e.mono = () => t;
        const ticks = [], frames = [];
        e._tick = () => { ticks.push(t); frames.push(t); t += odd(3); };
        e._motion = () => { frames.push(t); t += odd(3); };
        const run = (ms) => { ticks.length = frames.length = 0; const end = t + ms; while (t < end) { e._loop(); t += e._nextMs() + odd(2); } };
        const longest = (a) => a.slice(1).reduce((m, x, i) => Math.max(m, x - a[i]), 0);
        e.decision = { show: false, reason: 'mode' };
        run(2000);
        assert.ok(frames.length === 8 && ticks.length === 8, 'hidden: 4 whole ticks a second');
        e.decision = { show: true, reason: '' };
        run(10000);
        assert.ok(Math.abs(frames.length - 600) <= 2, frames.length + ' frames in 10 s');
        assert.ok(Math.abs(ticks.length - 300) <= 2, ticks.length + ' whole ticks in 10 s');
        assert.ok(longest(ticks) <= 40 && longest(frames) <= 22, longest(ticks) + ', ' + longest(frames));
        // held up for 150 ms: the first thing after it is a whole tick, and no frames in a burst
        t += 150; ticks.length = frames.length = 0;
        const t0 = t;
        for (let i = 0; i < 4; i++) { e._loop(); t += e._nextMs() + odd(2); }
        assert.strictEqual(ticks[0], t0);
        assert.ok(frames[3] - frames[0] >= 45, 'no catching up: ' + (frames[3] - frames[0]) + ' ms for three frames');
        r.st.set('frameRate', undefined);
        run(10000);
        assert.ok(Math.abs(frames.length - 300) <= 2 && ticks.length === frames.length, 'the default: 30, each a whole tick');
    },
    async 'after a hold-up the values that came meanwhile are read before the tick looks at their age'() {
        const r = rig(), e = r.eng, order = [];
        const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };
        const busy = (ms) => { const end = mono() + ms; while (mono() < end) { /* the head unit busy */ } };
        e.mono = mono;
        e.decision = { show: true, reason: '' };
        e._tick = e._motion = () => { order.push('tick'); };
        e._schedule(0);
        await new Promise((done) => setTimeout(done, 150));
        assert.ok(order.length >= 2, 'the loop runs');
        // the app stands still in the middle of something it received, and a value comes meanwhile
        const stat = require('fs').stat;
        const held = (onValue) => new Promise((done) => stat(__filename, () => {
            order.length = 0;
            stat(__filename, () => { onValue(); setTimeout(done, 100); });
            busy(C.TIMING.stallMs + 60);
        }));
        await held(() => order.push('value'));
        assert.deepStrictEqual(order.slice(0, 2), ['value', 'tick']);
        assert.ok(order.length >= 3, 'and the loop goes on');
        // ended while such a tick waits: it does not come any more
        await held(() => { order.push(e.after ? 'a tick waits' : 'none waits'); e.stop(); });
        assert.deepStrictEqual(order, ['a tick waits']);
        assert.strictEqual(e.after, null);
    },
    'after a hold-up at a steady speed the car has a moment to answer; a speed it had stopped sending is gone at once'() {
        const T = C.TIMING, fresh = () => { const r = rig(); r.show(); r.eng.mono = r.now; r.eng.loopAt = r.now(); return r; };
        /** The loop's next frame `ms` after the last one. */
        const late = (r, ms) => { const tick = r.eng._tick; r.eng._tick = () => {}; r.go(ms); r.eng._tick = tick; r.eng._loop(); return r.eng.decision.reason; };
        let r = fresh();
        assert.strictEqual(late(r, 1100), '', 'it stays');
        assert.strictEqual(late(r, 100), '');
        r.drive(52); assert.strictEqual(late(r, 150), '', 'answered: it goes on');
        assert.strictEqual(late(r, T.speedStaleMs - 200), '');
        r = fresh();
        late(r, 1100);
        assert.strictEqual(late(r, T.lateMs), 'nospeed', 'no answer: BMW\'s display');
        // not one moment after the other without a speed in between
        r = fresh();
        late(r, 600);
        assert.strictEqual(late(r, 600), 'nospeed');
        // the car had stopped sending it before the hold-up
        r = fresh();
        for (let k = 0; k < 20; k++) late(r, 33);
        assert.strictEqual(r.eng.decision.reason, '');
        assert.strictEqual(late(r, 500), 'nospeed');
        // marked invalid, or held up for so long that the theme fades: at once
        r = fresh(); r.drive(null); assert.strictEqual(late(r, 500), 'nospeed');
        r = fresh(); assert.strictEqual(late(r, T.watchdogHoldMs), 'nospeed');
    },
    async 'the running loop moves the pointers between its ticks, and counts them for Diagnostics'() {
        const r = rig({ frameRate: '60' }), e = r.eng, t0 = Date.now();
        e.now = e.tele.now = Date.now;
        r.show();
        let n = 0;
        const feed = setInterval(() => {
            r.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 3200 });
            r.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: (1800 + (n += 25) % 1000) * 4 });
        }, 50);
        e._schedule(0);
        while (!(e.out && e.out.moves > 10) && Date.now() - t0 < 8000) await sleep(20);
        clearInterval(feed);
        const out = e.out, motion = e.status().motion;
        e.stop();
        assert.ok(out.moves > 10, 'moves: ' + out.moves);
        assert.deepStrictEqual(Object.keys(out.moved), ['revL', 'revR']);
        assert.ok(motion.fps > 0 && motion.gap > 0, JSON.stringify(motion));
        assert.ok(motion.sent > 0 && motion.read === 0, 'new values the car sent: ' + JSON.stringify(motion));
    },
    'the frames between two ticks: only while shown, only the pointers, left out when the service is behind'() {
        const r = rig(), e = r.eng;
        e._motion();
        r.drive(50, 'D'); r.go(100);
        const out = e.out;
        e._motion();
        assert.strictEqual(out.moves, undefined, 'nothing while hidden');
        r.show();
        e._motion();
        assert.strictEqual(out.moves, 1);
        out.behind = true; e._motion();
        assert.strictEqual(out.moves, 1, 'left out');
        out.behind = false;
        e.tele.set('rpm', null); e._motion();
        assert.strictEqual(out.moves, 1, 'no rpm: the next tick decides');
        assert.strictEqual(r.eng.settings.get('frameRate'), '30', 'the default: 60 was slower on the G21');
        assert.strictEqual(Math.round(e._frameMs()), 33);
        r.st.set('frameRate', '60');
        assert.strictEqual(Math.round(e._frameMs()), 17);
    },
    'the test pattern gives way like the theme (a Check Control message, BMW display now)'() {
        const r = rig();
        r.show(0, 'P');
        assert.strictEqual(r.eng.testPattern(true), '');
        r.run(C.TIMING.showHoldMs + 200, 0, 'P');
        assert.strictEqual(r.eng.out.test, true);
        assert.strictEqual(r.eng.out.shown, false, 'the theme itself is hidden under the pattern');
        r.feed(KI2, 'newCCMessage', { ccId: 30 });       // the car's last message, read back at start
        r.go(10);
        assert.strictEqual(r.eng.out.test, true);
        r.feed(KI2, 'newCCMessage', { ccId: 31 });
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
        assert.strictEqual(r.eng.out.test, false);
        r.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 0, 'P');
        assert.strictEqual(r.eng.out.test, true);
        r.eng.restore();
        assert.strictEqual(r.eng.out.test, false);
    },
    'Check Control: an id that becomes active is new; "active" blocks until INAKTIV'() {
        const r = rig();
        r.feed(CCM, 'basicList', [{ ccmId: 7, activeState: 'AKTIV' }]);    // the first list is the baseline
        r.show();
        assert.strictEqual(r.eng.decision.show, true, 'a message active at start is not new');
        r.feed(CCM, 'basicList', [{ ccmId: 9, activeState: 'AKTIV' }]);
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
        r.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 52);
        assert.strictEqual(r.eng.decision.show, true);
        r.feed(CCM, 'basicList', [{ ccmId: 9, activeState: 'INAKTIV' }, { ccmId: 9, activeState: 'AKTIV' }]);   // off and on again
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc', 'a re-activation is new');
        const a = rig({ ccGuard: 'active' });
        a.show();
        a.feed(CCM, 'basicList', [{ ccmId: 4, activeState: 'AKTIV' }]);
        a.run(C.TIMING.ccHoldMs + 200, 52);
        assert.strictEqual(a.eng.decision.reason, 'cc', 'still active');
        a.feed(CCM, 'basicList', [{ ccmId: 4, activeState: 'INAKTIV' }]);
        a.run(C.TIMING.showHoldMs + 200, 52);
        assert.strictEqual(a.eng.decision.show, true, 'an inactive entry does not block');
    },
    'newCCMessage: the one read back at start, however often, is no new message; every later one is, the same again too'() {
        const r = rig();
        r.show();
        r.feed(KI2, 'newCCMessage', { ccId: 31 });           // the kit reads the field when it subscribes
        r.go(10);
        assert.strictEqual(r.eng.decision.show, true, 'the last message read back at start is not new');
        r.feed(KI2, 'newCCMessage', { ccId: 31 });           // ... and again: the kit reads it twice, the binding sends it too
        r.feed(KI2, 'newCCMessage', { ccId: 31 });
        r.go(10);
        assert.strictEqual(r.eng.decision.show, true, 'nor is the same one read again');
        r.run(C.TIMING.ccBaseMs, 52);
        r.feed(KI2, 'newCCMessage', { ccId: 31 });           // later: the same message sent again (a door opened once more)
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
        r.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 52);
        assert.strictEqual(r.eng.decision.show, true);
        r.feed(KI2, 'newCCMessage', { ccId: 32 });
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
        // nothing read back at start: after TIMING.ccBaseMs the first one is new
        const late = rig();
        late.show();
        late.run(C.TIMING.ccBaseMs, 52);
        late.feed(KI2, 'newCCMessage', { ccId: 5 });
        late.go(10);
        assert.strictEqual(late.eng.decision.reason, 'cc');
        // another message soon after the start is new at once
        const early = rig();
        early.show();
        early.feed(KI2, 'newCCMessage', { ccId: 5 });
        early.feed(KI2, 'newCCMessage', { ccId: 6 });
        early.go(10);
        assert.strictEqual(early.eng.decision.reason, 'cc');
        // the provider away and back: the same message read again is not new, another one is; later the same one is too
        const back = rig();
        let up = true;
        back.eng.sig = { subs: {}, up: () => up, since: () => 0, tells: () => true, status: () => ({}), poll() {} };
        back.show();
        back.feed(KI2, 'newCCMessage', { ccId: 5 });
        back.run(C.TIMING.ccBaseMs, 52);
        up = false; back.run(500, 52); up = true;
        back.feed(KI2, 'newCCMessage', { ccId: 5 });
        back.run(300, 52);
        assert.strictEqual(back.eng.decision.show, true, 'read again after the provider came back');
        back.run(C.TIMING.ccRereadMs, 52);
        back.feed(KI2, 'newCCMessage', { ccId: 5 });
        back.go(10);
        assert.strictEqual(back.eng.decision.reason, 'cc');
    },
    async 'over the kit\'s own signals.js: the car\'s last message, read several times at start and when its provider returns, is not new'() {
        // the native binding's stand-in: every provider is there, a field answers its getter and is notified once on subscribing
        const Module = require('module'), { SUBSCRIPTIONS } = require(A + 'mt_signals');
        const last = { cCIdentifer: 31, cCShortName: 'Washer fluid', cCColor: 'YELLOW' }, avail = {};
        const value = (f) => (f === 'newCCMessage' ? last : f === 'basicList' ? [{ ccmId: 31, activeState: 'AKTIV' }] : null);
        const someip = { buildProxy: (cfg) => Promise.resolve({ init: () => Promise.resolve(), shutdown() {}, isAvailable: () => true,
            subscribeToAvailability: (fn) => { avail[cfg.iface] = fn; fn(true); },
            getValue: (f) => (value(f) ? Promise.resolve(value(f)) : Promise.reject(new Error('none'))),
            subscribe: (o) => { if (value(o.name)) setImmediate(() => o.onReceive(value(o.name))); } }) };
        const kit = require.resolve('../kit/runtime/signals.js'), load = Module._load, read = fs.readFileSync, had = require.cache[kit];
        Module._load = function (name) { return name === 'someip' ? someip : load.apply(this, arguments); };
        fs.readFileSync = function (f) {
            const m = /someip(?:Interfaces|defs)[\\/](.*)\.json$/.exec(String(f));
            const s = m && SUBSCRIPTIONS.filter((x) => x[0].replace(/\./g, '_') === m[1])[0];
            if (!s) return read.apply(this, arguments);
            const fields = {};
            s[2].forEach((k) => { fields[k] = { getter: { id: 1 } }; });
            return JSON.stringify({ iface: s[0], fields });
        };
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-kit-'));
        let eng = null, came = 0;
        try {
            delete require.cache[kit];
            const v = {};
            app.settings.forEach((s) => { v[s.key] = s.default; });
            eng = new Engine({ log: quiet, settings: { get: (k) => v[k], onChange() {} }, signals: require(kit), dataDir: dir, Out: FakeOut });
            const real = eng._signal.bind(eng);
            eng._signal = (i, f, x, p) => { if (f === 'newCCMessage') came++; real(i, f, x, p); };
            eng.start();
            for (let i = 0; i < 40 && came < 3; i++) await sleep(25);
            assert.ok(came >= 2, 'read more than once (' + came + ')');
            assert.strictEqual(eng.ccNewAt, null, 'at start');
            for (let i = 0; i < 40 && !eng.kiUp; i++) await sleep(25);
            eng.started -= C.TIMING.ccBaseMs;                   // long after the start
            avail[KI2](false);
            for (let i = 0; i < 40 && eng.kiGoneAt === null; i++) await sleep(25);
            const before = came;
            avail[KI2](true);
            for (let i = 0; i < 40 && came === before; i++) await sleep(25);
            assert.ok(came > before, 'read again');
            assert.strictEqual(eng.ccNewAt, null, 'after the provider came back');
        } finally {
            Module._load = load; fs.readFileSync = read;
            if (had) require.cache[kit] = had; else delete require.cache[kit];
            if (eng) eng.stop();
            fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f))); fs.rmdirSync(dir);
        }
    },
    'Check Control messages: the bar names the newest, whatever the list\'s order; red while any red one is active'() {
        const msg = (id, name, color) => ({ cCIdentifer: id, cCShortName: name, cCColor: color });
        const on = (id) => [{ ccmId: id, activeState: 'AKTIV' }], off = (id) => [{ ccmId: id, activeState: 'INAKTIV' }];
        const start = () => { const r = rig(); r.show(); r.run(C.TIMING.ccBaseMs, 52); return r; };
        const says = (r) => { const m = r.eng._message(r.now()); return [m.text, m.triangle]; };
        // the list ends with an older message
        let r = start();
        r.feed(CCM, 'basicList', on(7).concat(on(41)));
        r.feed(KI2, 'newCCMessage', msg(41, 'Tyre pressure', 'YELLOW'));
        r.feed(KI2, 'ccList', { list: [msg(41, 'Tyre pressure', 'YELLOW'), msg(7, 'Washer fluid', 'YELLOW')] });
        assert.deepStrictEqual(says(r), ['Tyre pressure', 2]);
        assert.strictEqual(r.eng.tele.get('ccText'), 'Tyre pressure');
        // the new message came without its name: the list has it
        r = start();
        r.feed(CCM, 'basicList', on(7).concat(on(41)));
        r.feed(KI2, 'newCCMessage', { cCIdentifer: 41 });
        r.feed(KI2, 'ccList', { list: [msg(41, 'Tyre pressure', 'YELLOW'), msg(7, 'Washer fluid', 'YELLOW')] });
        assert.deepStrictEqual(says(r), ['Tyre pressure', 2]);
        // a new one announced only by the list of active messages: its name, not the one before
        r = start();
        r.feed(CCM, 'basicList', on(7)); r.feed(KI2, 'newCCMessage', msg(7, 'Washer fluid', 'YELLOW'));
        r.feed(CCM, 'basicList', on(41)); r.feed(KI2, 'ccList', { list: [msg(41, 'Tyre pressure', 'YELLOW'), msg(7, 'Washer fluid', 'YELLOW')] });
        assert.deepStrictEqual(says(r), ['Tyre pressure', 2]);
        // a new one whose name the car did not send: no other message's name in its place
        r = start();
        r.feed(CCM, 'basicList', on(7)); r.feed(KI2, 'newCCMessage', msg(7, 'Washer fluid', 'YELLOW'));
        r.feed(CCM, 'basicList', on(9)); r.feed(KI2, 'newCCMessage', { cCIdentifer: 9 });
        assert.deepStrictEqual(says(r), ['Check Control message', 2]);
        // a red one still active behind a newer amber one: red; over: amber
        r = start();
        r.feed(CCM, 'basicList', on(1)); r.feed(KI2, 'newCCMessage', msg(1, 'Oil pressure', 'RED'));
        r.feed(CCM, 'basicList', on(2)); r.feed(KI2, 'newCCMessage', msg(2, 'Washer fluid', 'YELLOW'));
        assert.deepStrictEqual(says(r), ['Washer fluid', 3]);
        r.feed(CCM, 'basicList', off(1));
        assert.deepStrictEqual(says(r), ['Washer fluid', 2]);
        // the newest one over: the one still active is named, not the one that ended; and again when it comes back
        r = start();
        r.feed(CCM, 'basicList', on(2)); r.feed(KI2, 'newCCMessage', msg(2, 'Washer fluid', 'YELLOW'));
        r.feed(CCM, 'basicList', on(1)); r.feed(KI2, 'newCCMessage', msg(1, 'Oil pressure', 'RED'));
        assert.deepStrictEqual(says(r), ['Oil pressure', 3]);
        r.feed(CCM, 'basicList', off(1));
        assert.deepStrictEqual(says(r), ['Washer fluid', 2]);
        r.feed(CCM, 'basicList', on(1));
        assert.deepStrictEqual(says(r), ['Oil pressure', 3]);
        r.feed(CCM, 'basicList', []);
        assert.deepStrictEqual(says(r), ['', 0]);
    },
    'an open door, M Track\'s own bar (setting): the message with the car and its door; above walking pace BMW\'s display'() {
        const r = rig({ doorView: 'bar' });
        r.show(0, 'D');
        assert.deepStrictEqual(r.eng._message(r.now()), { text: '', doors: 0, triangle: 0, view: 'bar' });
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 'TUERKONTAKT_OFFEN', PSDR: 1 }));
        r.run(300, 0, 'D');
        assert.strictEqual(r.eng.decision.show, true, 'standing with a door open: M Track stays, with the bar');
        assert.deepStrictEqual(r.eng._message(r.now()), { text: 'Door open', doors: 1 + 8, triangle: 1, view: 'bar' });
        const pv = r.eng.previewModel().view;
        assert.deepStrictEqual([pv.texts.msg.text, pv.uniforms.bg.u_msg], ['Door open', [1, 9, 1, 0]], 'the view is given the message');
        assert.strictEqual(r.eng.status().telemetry.filter((row) => row[0] === 'doors')[0][2], 'FL RR');
        r.run(300, C.TIMING.doorMovingKmh + 3, 'D');
        assert.strictEqual(r.eng.decision.show, false);
        assert.strictEqual(r.eng.decision.reason, 'door');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.run(C.TIMING.showHoldMs + 300, 30, 'D');
        assert.strictEqual(r.eng.decision.show, true, 'closed again: back');
        assert.strictEqual(r.eng._message(r.now()).text, '');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', { other: 1 });         // a value of another shape changes nothing
        assert.strictEqual(r.eng._message(r.now()).doors, 0);
    },
    'an open door, by default: BMW\'s own picture and bar; after doorSec M Track\'s gear and speed over BMW\'s bar, which stays until everything is closed'() {
        const r = rig();
        assert.strictEqual(r.eng.settings.get('doorView'), 'window', 'the default is BMW\'s own look');
        r.show(0, 'P');
        const put = (o) => r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door(o));
        const at = () => r.eng.previewModel().view;
        put({});
        r.run(200, 0, 'P');
        const closed = at();
        put({ DRD: 1 });
        r.run(7500, 0, 'P');
        assert.deepStrictEqual([at().uniforms.bg.u_msg, at().show.centre], [[2, 0, 0, 0], false], 'BMW\'s car and bar, nothing of M Track\'s own');
        r.run(700, 0, 'P');
        const v = at();
        assert.deepStrictEqual(v.uniforms.bg.u_msg, [5, 0, 1, 0], '8 s: the car\'s window closed, BMW\'s bar open; no car of M Track\'s own');
        const seen = (x) => [x.show.centre, x.texts.speed && x.texts.speed.text, x.texts.unit.text, x.texts.doorSpeed.text, x.texts.doorUnit.text];
        assert.deepStrictEqual(seen(v), seen(closed), 'the middle as when driving');
        assert.deepStrictEqual([v.texts.msg.text, v.texts.mode.text], ['', ''], 'nothing of M Track\'s own over BMW\'s bar');
        r.run(60000, 0, 'P');
        assert.deepStrictEqual([r.eng.decision.show, at().uniforms.bg.u_msg], [true, [5, 0, 1, 0]]);
        put({ DRD: 1, PSDR: 1 });
        r.run(1000, 0, 'P');
        assert.strictEqual(at().uniforms.bg.u_msg[0], 2, 'another door: BMW shows its picture anew');
        r.run(7500, 0, 'P');
        // a Check Control message meanwhile: the triangle's colour, no text over BMW's bar
        r.feed(CCM, 'basicList', [{ ccmId: 41, activeState: 'AKTIV' }]);
        r.feed(KI2, 'newCCMessage', { cCIdentifer: 41, cCShortName: 'Reifendruck', cCColor: 'YELLOW' });
        r.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 0, 'P');
        assert.deepStrictEqual([at().uniforms.bg.u_msg, at().texts.msg.text], [[5, 0, 2, 0], '']);
        put({});
        r.run(200, 0, 'P');
        assert.deepStrictEqual(r.eng._message(r.now()), { text: 'Reifendruck', doors: 0, triangle: 2, view: 'bar' });
        // open already when the switches come first: nobody knows since when, so not BMW's car; its bar if it is there
        const o = rig();
        o.show(0, 'P');
        o.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 1 }));
        o.run(100, 0, 'P');
        assert.deepStrictEqual(o.eng._message(o.now()), { text: 'Door open', doors: 1, triangle: 1, view: 'bmwbar' });
        // above walking pace BMW's whole display, as ever
        o.run(300, C.TIMING.doorMovingKmh + 1, 'D');
        assert.deepStrictEqual([o.eng.decision.show, o.eng.decision.reason], [false, 'door']);
    },
    'an open door with M Track\'s bar (setting): BMW\'s own picture for doorSec, then M Track\'s gear and speed; the notice until everything is closed'() {
        const r = rig({ doorView: 'notice' });
        r.show(0, 'P');
        const put = (o) => r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door(o));
        // [the bar's style, the doors, BMW's picture has the middle]
        const msg = () => { const v = r.eng.previewModel().view; return [v.uniforms.bg.u_msg[0], v.uniforms.bg.u_msg[1], v.show.centre === false]; };
        put({});
        r.run(200, 0, 'P');
        assert.deepStrictEqual(msg(), [0, 0, false]);
        put({ DRD: 1 });
        r.run(7500, 0, 'P');
        assert.deepStrictEqual(msg(), [3, 1, true], 'BMW\'s car');
        r.run(700, 0, 'P');
        assert.deepStrictEqual(msg(), [4, 1, false], '8 s: no window any more, the notice stays');
        r.run(60000, 0, 'P');
        assert.deepStrictEqual([r.eng.decision.show].concat(msg()), [true, 4, 1, false]);
        put({ DRD: 1, PSDR: 1 });
        r.run(1000, 0, 'P');
        assert.deepStrictEqual(msg(), [3, 9, true], 'another door: BMW shows its picture anew');
        put({ PSDR: 1 });
        r.run(1000, 0, 'P');
        assert.deepStrictEqual(msg(), [3, 8, true], 'one closed: its time runs on');
        r.run(6500, 0, 'P');
        assert.deepStrictEqual(msg(), [4, 8, false]);
        put({});
        r.run(200, 0, 'P');
        assert.deepStrictEqual(msg(), [0, 0, false], 'everything closed');
        // its time is a setting
        const s = rig({ doorView: 'notice', doorSec: 3 });
        s.show(0, 'P');
        s.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        s.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ PSD: 1 }));
        s.run(2500, 0, 'P'); assert.strictEqual(s.eng._message(s.now()).view, 'notice');
        s.run(700, 0, 'P'); assert.strictEqual(s.eng._message(s.now()).view, 'after');
        const o = rig({ doorView: 'notice' });
        o.show(0, 'P');
        o.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 1 }));
        o.run(100, 0, 'P');
        assert.strictEqual(o.eng._message(o.now()).view, 'after');
    },
    'an open door with BMW\'s own bar; "BMW\'s whole display" (setting) gives way instead'() {
        const r = rig({ doorView: 'window' });
        r.show(0, 'D');
        let v = r.eng.previewModel().view;
        assert.deepStrictEqual([v.uniforms.bg.u_msg[0], v.show.centre, v.texts.doorSpeed.text], [0, true, '']);
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 1 }));
        r.run(300, 0, 'D');
        assert.strictEqual(r.eng.decision.show, true, 'M Track stays');
        assert.strictEqual(r.eng._message(r.now()).view, 'window');
        v = r.eng.previewModel().view;
        assert.deepStrictEqual(v.uniforms.bg.u_msg, [2, 0, 0, 0], 'the windows open; no bar, no triangle of M Track\'s own');
        assert.deepStrictEqual([v.show.centre, v.texts.doorSpeed.text, v.texts.doorUnit.text, v.texts.msg.text, v.texts.mode.text, v.texts.unit.text], [false, '0', 'km/h', '', '', '']);
        r.run(300, C.TIMING.doorMovingKmh + 3, 'D');
        assert.strictEqual(r.eng.decision.reason, 'door', 'moving: BMW\'s whole display');
        // the demo keeps its own middle: M Track's bar
        const d = rig();
        d.show(0, 'P');
        d.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 1 }));
        assert.strictEqual(d.eng.startDemo(), '');
        assert.strictEqual(d.eng._message(d.now()).view, 'bar');
        // "BMW's whole display": the theme goes while a door is open, standing too
        const b = rig({ doorView: 'bmw' });
        b.show(0, 'D');
        b.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ PSDR: 1 }));
        b.run(300, 0, 'D');
        assert.deepStrictEqual([b.eng.decision.show, b.eng.decision.reason], [false, 'door']);
        b.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        b.run(C.TIMING.showHoldMs + 300, 0, 'D');
        assert.strictEqual(b.eng.decision.show, true);
    },
    'BMW car with M Track notice tracks every open switch and releases above walking pace'() {
        const r = rig({ doorView: 'notice' });
        r.show(0, 'P');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        for (let mask = 1; mask <= 15; mask++) {
            const switches = {};
            ['DRD', 'PSD', 'DRDR', 'PSDR'].forEach((key, i) => { if (mask & (1 << i)) switches[key] = 1; });
            r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door(switches));
            r.run(100, 0, 'P');
            const v = r.eng.previewModel().view;
            assert.ok(r.eng.decision.show);
            assert.deepStrictEqual(v.uniforms.bg.u_msg, [3, mask, 1, 0]);
            assert.strictEqual(v.show.centre, false);
        }
        r.run(300, C.TIMING.doorMovingKmh + 1, 'D');
        assert.strictEqual(r.eng.decision.reason, 'door');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.run(C.TIMING.showHoldMs + 300, 0, 'P');
        const closed = r.eng.previewModel().view;
        assert.deepStrictEqual([closed.uniforms.bg.u_msg[0], closed.show.centre, closed.texts.doorSpeed.text], [0, true, '']);
    },
    'a Check Control message: its own name in the bar once M Track is back, the triangle while it is active'() {
        const r = rig();
        r.show();
        r.run(C.TIMING.ccBaseMs, 52);
        r.feed(CCM, 'basicList', [{ ccmId: 41, activeState: 'AKTIV' }]);
        r.feed(KI2, 'ccList', { list: [{ cCIdentifer: 41, cCShortName: 'Reifendruck pr\u00fcfen', cCColor: 'YELLOW' }] });
        r.feed(KI2, 'newCCMessage', { cCIdentifer: 41, cCShortName: 'Reifendruck pr\u00fcfen', cCColor: 'YELLOW' });
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc', 'BMW\'s display first');
        r.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 52);
        assert.strictEqual(r.eng.decision.show, true);
        assert.deepStrictEqual(r.eng._message(r.now()), { text: 'Reifendruck pr\u00fcfen', doors: 0, triangle: 2, view: 'bar' });
        r.run(C.TIMING.msgShowMs, 52);
        assert.deepStrictEqual(r.eng._message(r.now()), { text: '', doors: 0, triangle: 2, view: 'bar' }, 'the name goes, the amber triangle stays');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ PSD: 1 }));
        assert.deepStrictEqual(r.eng._message(r.now()), { text: 'Door open', doors: 2, triangle: 2, view: 'window' }, 'a door too: its text, the message\'s triangle');
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({}));
        r.feed(CCM, 'basicList', [{ ccmId: 41, activeState: 'INAKTIV' }]);
        r.go(10);
        assert.strictEqual(r.eng._message(r.now()).triangle, 0);
        // a red one; a message whose name the car did not send
        const red = rig();
        red.show();
        red.run(C.TIMING.ccBaseMs, 52);
        red.feed(CCM, 'basicList', [{ ccmId: 7, activeState: 'AKTIV' }]);
        red.feed(KI2, 'newCCMessage', { cCIdentifier: 7, cCName: 'Engine oil pressure', cCColor: 'RED' });
        red.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 200, 52);
        assert.deepStrictEqual(red.eng._message(red.now()), { text: 'Engine oil pressure', doors: 0, triangle: 3, view: 'bar' });
        const bare = rig();
        bare.show();
        bare.feed(CCM, 'basicList', [{ ccmId: 9, activeState: 'AKTIV' }]);
        bare.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 300, 52);
        assert.deepStrictEqual(bare.eng._message(bare.now()), { text: 'Check Control message', doors: 0, triangle: 2, view: 'bar' });
    },
    async 'M Track\'s own sign from the car\'s signal: plain limits only, BMW\'s window closed only while it shows, gone with its provider'() {
        const { Live } = require(A + 'mt_probe');
        const TSD = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', FIELD = 'displaySpeedLimitAndNoPassingRestriction';
        const r = rig({ carLim: true });
        r.show(0, 'P');
        const sub = { available: true, shutdown() {} };
        let notify = null;
        const live = r.eng.probe = new Live({ now: r.now, log: null, targets: [{ iface: TSD, instance: '1', fields: { [FIELD]: 's' }, events: [] }],
            signals: { watch: (i, n, h) => { notify = h[FIELD]; return Promise.resolve(sub); } } });
        // the value as the G21's interface list has it
        const send = (limit, more) => notify(Object.assign({ invalidFlag: 0, displaySymbolStyle: 'ECE', displayNoPassingRestriction: 'KEIN_UEBERHOLVERBOT_ERKANNT', displayRemainingDistanceNoPassingRestriction: 0,
            displaySpeedLimitSupplemental: 'KEIN_ZUSATZZEICHEN', displaySpeedLimitUnit: 'KM_H', displaySpeedLimit: limit, displaySpeedLimitWarning: 'SLI_WARNUNG_NICHT_ANGEFORDERT' }, more || {}));
        // [the figure, the sign, BMW's window (2: only LIM ASSIST's is open, 3: the sign's too)]
        const shows = () => { const v = r.eng.previewModel().view; return [v.texts.limit.text, v.uniforms.bg.u_msg[3], v.uniforms.bg.u_fade[0]]; };
        const BMW = ['', 0, 3], own = (n) => [String(n), 1, 2];
        assert.deepStrictEqual(shows(), BMW, 'not read yet');
        await live.start();
        try {
            assert.deepStrictEqual(shows(), ['', 0, 2], 'nothing sent yet: no sign at all for a moment');
            send(10); assert.deepStrictEqual(shows(), BMW, '10 is 10 or 50 km/h: not known yet');
            send(18); assert.deepStrictEqual(shows(), own(90), '18 is the class of 90');
            send(10); assert.deepStrictEqual(shows(), own(50), 'and so 10 the class of 50');
            r.run(20000, 50, 'D');
            assert.deepStrictEqual(shows(), own(50), 'sent only when it changes: it holds while its provider is there');
            send(18, { displaySpeedLimitSupplemental: 'REGEN' }); assert.deepStrictEqual(shows(), BMW);
            send(18, { displayNoPassingRestriction: 'UEBERHOLVERBOT_PKW' }); assert.deepStrictEqual(shows(), BMW);
            send(18, { invalidFlag: 1 }); assert.deepStrictEqual(shows(), BMW);
            send(0); assert.deepStrictEqual(shows(), BMW);
            send(26); assert.deepStrictEqual(shows(), own(130));
            r.st.set('carSign', false); assert.deepStrictEqual(shows(), ['', 0, 2]);
            r.st.set('carSign', true); assert.deepStrictEqual(shows(), own(130));
            live._look();                                         // (every 2 s: this binding says who is there)
            sub.available = false; assert.deepStrictEqual(shows(), BMW, 'its provider went away');
            sub.available = true; assert.deepStrictEqual(shows(), BMW, 'back: only a new value counts');
            send(26); assert.deepStrictEqual(shows(), own(130));
            // BMW's speed warning flashes its sign: M Track's flashes too, BMW's window closed all the while
            send(26, { displaySpeedLimitWarning: 'SLI_WARNUNG_ANGEFORDERT' });
            const seen = {};
            for (let k = 0; k < 20; k++) { r.go(100); seen[shows().join()] = true; }
            assert.deepStrictEqual(Object.keys(seen).sort(), [['', 0, 2].join(), own(130).join()].sort());
        } finally { live.stop(); }
        assert.deepStrictEqual(shows(), BMW, 'stopped');
    },
    'a new speed limit: the cluster gets the sign in motion, the centre screen\'s picture the sign as it is'() {
        const r = rig(), at = () => { const v = r.eng.out.view; return [v.texts.limit.text, v.uniforms.bg.u_sign[0]]; };
        let limit = 50;
        r.eng._limit = () => (limit === null ? null : { limit, off: false });
        r.show(50, 'D');
        const step = (n) => { const o = []; for (let i = 0; i < n; i++) { r.drive(50, 'D'); r.go(33); o.push(at()); } return o; };
        step(30);
        assert.deepStrictEqual(at(), ['50', 1]);
        limit = 90;
        const s = step(40);
        assert.deepStrictEqual([s[0][0], s[0][1] < 1], ['50', true], 'the old one goes first');
        assert.strictEqual(r.eng.previewModel().view.texts.limit.text, '90');
        assert.ok(s.some((x) => x[0] === '90' && x[1] < 0.5) && s.some((x) => x[1] > 1));
        assert.deepStrictEqual(s[39], ['90', 1]);
        limit = null;
        assert.deepStrictEqual(step(1), [['', 0]], 'BMW\'s own sign shows: M Track\'s is gone at once');
    },
    'the rev pointers\' motion follows its setting at once'() {
        const { FEEL } = require(A + 'mt_smooth'), r = rig({ revFeel: 'quick' });
        assert.strictEqual(r.eng.glide.look, FEEL.quick);
        r.st.set('revFeel', 'calm');
        assert.strictEqual(r.eng.glide.look, FEEL.calm);
        assert.strictEqual(rig().eng.glide.look, FEEL.calm, 'the default');
    },
    'the warning at 3 degrees or colder: BMW\'s own bar through its window for a while, nothing drawn; a door first, never in the demo'() {
        const ENV = require(A + 'mt_signals').SUBSCRIPTIONS.filter((s) => s[2].indexOf('ExteriorTemperature') >= 0)[0][0];
        const out = (r, c) => r.feed(ENV, 'ExteriorTemperature', { temperatureExterior: Math.round((c + 40) / 0.5) });
        const style = (r) => r.eng.out.view.uniforms.bg.u_msg[0], BMW = 5;
        const r = rig();
        out(r, 4.5); r.show(50, 'D');
        r.run(2000, 50, 'D'); assert.strictEqual(style(r), 0);
        const texts = Object.keys(r.eng.out.view.texts).filter((k) => r.eng.out.view.texts[k].text).length;
        out(r, 3); r.run(500, 50, 'D'); assert.strictEqual(style(r), BMW);
        assert.strictEqual(r.eng.previewModel().view.uniforms.bg.u_msg[0], BMW);
        assert.strictEqual(Object.keys(r.eng.out.view.texts).filter((k) => r.eng.out.view.texts[k].text).length, texts - 1, 'the driving mode makes room, M Track writes nothing of its own');
        r.run(19000, 50, 'D'); assert.strictEqual(style(r), BMW, '20 s');
        r.run(1000, 50, 'D'); assert.strictEqual(style(r), 0, 'its time is over');
        assert.deepStrictEqual(r.eng.tableLog.map((x) => x.text).filter((x) => /warn/.test(x)), ['3 \u00b0C outside: BMW\'s cold warning now, its bar is seen through M Track', 'the window onto BMW\'s cold warning closes'], 'noted for the Display list');
        // how long: a setting
        const b = rig({ coldSec: 5 });
        out(b, 5); b.show(50, 'D'); out(b, 1); b.run(4500, 50, 'D'); assert.strictEqual(style(b), BMW);
        b.run(1000, 50, 'D'); assert.strictEqual(style(b), 0);
        // it counts from the temperature on, also while BMW's display shows it by itself
        const f = rig({ coldSec: 5 });
        f.drive(50, 'D'); out(f, 1); f.run(6000, 50, 'D'); f.show(50, 'D'); f.run(200, 50, 'D');
        assert.strictEqual(f.eng.decision.show, true); assert.strictEqual(style(f), 0);
        // an open door has its own view; closed again, BMW's bar is still seen for the rest of the time
        const d = rig({ doorView: 'notice' });
        out(d, -1); d.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ DRD: 'TUERKONTAKT_OFFEN' })); d.show(0, 'P');
        d.run(3000, 0, 'P'); assert.strictEqual(d.eng._message(d.now()).text, 'Door open'); assert.strictEqual(style(d), 4);
        d.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({})); d.run(1000, 0, 'P');
        assert.strictEqual(style(d), BMW);
        // the demo's temperatures are not the car's
        const e = rig();
        out(e, 2); e.show(0, 'P'); e.eng.startDemo(); e.run(5000, 0, 'P');
        assert.strictEqual(style(e), 0);
        // before the name of a Check Control message, which M Track would write over it; its triangle stays
        const c = rig();
        c.show(50, 'D'); c.feed(CCM, 'basicList', [{ ccmId: 7, activeState: 'AKTIV' }]); c.run(C.TIMING.ccHoldMs + C.TIMING.showHoldMs + 1000, 50, 'D');
        assert.strictEqual(c.eng.decision.show, true); assert.strictEqual(style(c), 1);
        out(c, 2); c.run(300, 50, 'D');
        assert.deepStrictEqual([style(c), c.eng.out.view.texts.msg.text, c.eng.out.view.uniforms.bg.u_msg[2]], [BMW, '', 2]);
        assert.ok(c.eng.tableLog.some((x) => /^Check Control 7: active$/.test(x.text)), JSON.stringify(c.eng.tableLog));
    },
    async 'M Track\'s own LIM ASSIST from the car\'s limiter signal: BMW\'s window only while the car does not say it'() {
        const { Live } = require(A + 'mt_probe');
        const TSD = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', FIELD = 'displayDriverAssistanceLongitudinal';
        const r = rig({ carLim: true });
        r.show(0, 'P');
        const sub = { available: true, shutdown() {} };
        let notify = null, early = null;
        const live = r.eng.probe = new Live({ now: r.now, log: null, clock: () => 't', lookMs: 0, targets: [{ iface: TSD, instance: '1', fields: { [FIELD]: 's' }, events: [] }],
            signals: { watch: (i, n, h) => { notify = h[FIELD]; if (early) notify(early); return Promise.resolve(sub); } } });
        let count = 0;
        const value = (state, sla, more) => Object.assign({ counter: ++count % 15, cRC: count * 7919, invalidFlag: 0, dispSLD: { dispLIMStatus: 'LIM_WARNING_OFF', dispSLDStatus: state }, StatusSLA: sla || 'SLA_AKTIV_MANUELL', valueRequestedSpeed: 80 }, more || {});
        // [the symbol shows, ASSIST under it, BMW's own window is open]
        const shows = () => { const v = r.eng.previewModel().view; return [v.show.lim, v.uniforms.lim.u_part[0], v.uniforms.bg.u_fade[0] >= 2]; };
        const BMW = [false, 0, true];
        assert.deepStrictEqual(shows(), BMW, 'not read yet');
        // a state sent while the subscription is still being made is kept
        early = value('SLD_STANDBY');
        const started = live.start();
        await Promise.resolve(); await Promise.resolve();
        shows();
        await started;
        early = null;
        try {
            assert.deepStrictEqual(shows(), [true, 1, false], 'standby, sent while subscribing');
            notify(value('SLD_ACTIVE')); assert.deepStrictEqual(shows(), [true, 1, false]);
            assert.deepStrictEqual(r.eng.previewModel().view.uniforms.lim.u_col.slice(0, 3), C.PANELS.lim.active);
            assert.deepStrictEqual(r.eng.status().lim, { state: 2, assist: true, set: 80, off: false });
            const speed = () => r.eng.previewModel().view.texts.limSet.text;
            assert.strictEqual(speed(), '80');
            notify(value('SLD_ACTIVE', undefined, { valueRequestedSpeed: 120 })); assert.strictEqual(speed(), '120', 'follows a change');
            notify(value('SLD_ACTIVE', undefined, { valueRequestedSpeed: 1200 })); assert.deepStrictEqual([speed()].concat(shows()), ['', true, 1, false], 'the symbol alone');
            notify(value('SLD_OFF')); assert.strictEqual(speed(), '');
            notify(value('SLD_ACTIVE', 'SLA_NICHT_AKTIV')); assert.deepStrictEqual(shows(), [true, 0, false], 'the plain limiter: LIM alone');
            notify(value('SLD_OFF', 'SLA_NICHT_AKTIV')); assert.deepStrictEqual(shows(), [false, 0, false], 'off: neither');
            notify(value('SLD_STANDBY', undefined, { invalidFlag: 1 })); assert.deepStrictEqual(shows(), BMW, 'invalid: not known');
            notify(value('SLD_STANDBY'));
            r.st.set('limSymbol', false); assert.deepStrictEqual(shows(), BMW, 'the setting leaves it to BMW');
            r.st.set('limSymbol', true); assert.deepStrictEqual(shows(), [true, 1, false]);
            // the limiter's warning flashes it, BMW's window closed all the while
            notify(value('SLD_ACTIVE', undefined, { dispSLD: { dispLIMStatus: 'LIM_WARNING', dispSLDStatus: 'SLD_ACTIVE' } }));
            const seen = {};
            for (let k = 0; k < 20; k++) { r.go(100); seen[shows().join()] = true; }
            assert.deepStrictEqual(Object.keys(seen).sort(), ['false,1,false', 'true,1,false']);
            // the history keeps its changes, not every message's counter
            const kept = () => live.rows[0].hist.length;
            notify(value('SLD_STANDBY')); const n = kept();
            for (let k = 0; k < 5; k++) notify(value('SLD_STANDBY'));
            assert.strictEqual(kept(), n);
            assert.ok(!/counter|cRC/.test(live.rows[0].hist[n - 1].text) && /SLD_STANDBY/.test(live.rows[0].hist[n - 1].text));
            live._look();
            sub.available = false; assert.deepStrictEqual(shows(), BMW, 'its provider went away');
            sub.available = true; assert.deepStrictEqual(shows(), BMW, 'back: only a new value counts');
            notify(value('SLD_STANDBY')); assert.deepStrictEqual(shows(), [true, 1, false]);
        } finally { live.stop(); }
        assert.deepStrictEqual(shows(), BMW, 'stopped');
        // the demo has samples of both colours
        r.run(300, 0, 'P');
        assert.strictEqual(r.eng.startDemo(), '');
        assert.deepStrictEqual(shows(), [true, 1, false]);
        r.eng.stopDemo();
    },
    async 'LIM ASSIST on the G21: from the cluster\'s display data to the symbol and its speed on the panel'() {
        const { Live } = require(A + 'mt_probe');
        const DDS = 'de.bmw.infotainment.displaydataserver.DisplayDataServer', r = rig();
        r.show(0, 'P');
        let notify = null;
        const live = r.eng.probe = new Live({ now: r.now, log: null, clock: () => 't', lookMs: 0, targets: [{ iface: DDS, instance: '1', fields: { functionalLibraryData: 'rs' }, events: [] }],
            signals: { watch: (i, n, h) => { notify = h.functionalLibraryData; return Promise.resolve({ available: true, shutdown() {} }); } } });
        const panel = () => { const v = r.eng.previewModel().view; return [v.show.lim, v.uniforms.lim.u_part[0], v.texts.limSet.text]; };
        const col = () => r.eng.previewModel().view.uniforms.lim.u_col.slice(0, 3);
        const say = (sym, color, kmh) => notify({ speed: { kmH: 0 }, rpm: 780, currentGear: 1, ldmSym: sym, ldmSymColor: color, statusLimiter: 'STATUS_ACTIVE', cruiseCtrlSpeedHUD: kmh });
        await live.start();
        try {
            assert.deepStrictEqual(panel(), [false, 0, '']);
            say('LDM_SYM_NONE', 'LDM_OFF', 65535); assert.deepStrictEqual(panel(), [false, 0, '']);
            say('LDM_SYM_SLD_ASSIST', 'LDM_ACTIVE', 46); assert.deepStrictEqual(panel(), [true, 1, '46']);
            assert.deepStrictEqual(col(), C.PANELS.lim.active);
            say('LDM_SYM_SLD_ASSIST', 'LDM_ACTIVE', 50); assert.deepStrictEqual(panel(), [true, 1, '50']);
            say('LDM_SYM_SLD_ASSIST', 'LDM_STANDBY', 50); assert.deepStrictEqual([panel(), col()], [[true, 1, '50'], C.PANELS.lim.standby]);
            say('LDM_SYM_NONE', 'LDM_OFF', 65535); assert.deepStrictEqual(panel(), [false, 0, '']);
        } finally { live.stop(); }
    },
    async 'the cruise control on the G21: from the cluster\'s display data to the picture in the tyre block\'s place, and its warning'() {
        const { Live } = require(A + 'mt_probe');
        const DDS = 'de.bmw.infotainment.displaydataserver.DisplayDataServer', r = rig(), logged = [];
        r.show(80, 'D');
        let notify = null;
        const live = r.eng.probe = new Live({ now: r.now, log: { info: (x) => logged.push(x), warn() {} }, clock: () => 't', lookMs: 0, speed: () => 80, targets: [{ iface: DDS, instance: '1', fields: { functionalLibraryData: 'rs' }, events: [] }],
            signals: { watch: (i, n, h) => { notify = h.functionalLibraryData; return Promise.resolve({ available: true, shutdown() {} }); } } });
        const panel = () => { const v = r.eng.previewModel().view, U = v.uniforms; return [v.show.acc, U.acc.u_car[0], U.acc.u_col[3], v.show.lim && U.lim.u_row[0] === 1, v.texts.limSet.text]; };
        const say = (car, color, bars, more) => notify(Object.assign({ speed: { kmH: 80 }, rpm: 1800, currentGear: 103, activeCruiseControl: { symbolACC: car, barsColorACC: color, accBarsHUD: bars },
            ldmSym: color === 'LDM_OFF' ? 'LDM_SYM_NONE' : 'LDM_SYM_ACC_ASSIST', ldmSymColor: color, statusLimiter: 'STATUS_INACTIVE', cruiseCtrlSpeedHUD: color === 'LDM_OFF' ? 65535 : 90 }, more));
        await live.start();
        try {
            const OFF = [false, 0, 0, false, ''];
            assert.deepStrictEqual(panel(), OFF);
            say('LDM_CAR_OFF', 'LDM_OFF', 0); assert.deepStrictEqual(panel(), OFF);
            say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2); assert.deepStrictEqual(panel(), [true, 1, 2, true, '90']);
            say('LDM_CAR_OFF', 'LDM_ACTIVE', 3); assert.deepStrictEqual(panel(), [true, 0, 3, true, '90'], 'no car ahead');
            say('LDM_CAR_OFF', 'LDM_STANDBY', 3); assert.deepStrictEqual(r.eng.previewModel().view.uniforms.acc.u_col.slice(0, 3), C.PANELS.lim.standby);
            assert.strictEqual(r.eng.status().acc.state, 1);
            r.run(500, 80, 'D'); assert.strictEqual(r.eng.decision.show, true);
            // what it said while on, each new set of values once, for Diagnostics
            say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2); say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2, { cruiseCtrlSpeedHUD: 95 });
            assert.strictEqual(logged.filter((x) => /cruise control: symbolACC LDM_CAR_NORMAL, barsColorACC LDM_ACTIVE, accBarsHUD 2/.test(x)).length, 1);
            // the setting leaves the picture out, never the warning
            r.st.set('accLook', 'off'); assert.deepStrictEqual(panel(), OFF);
            say('LDM_CAR_CRITICAL', 'LDM_CRITICAL', 1); r.run(100, 80, 'D');
            assert.deepStrictEqual([r.eng.decision.show, r.eng.decision.reason], [false, 'ahead'], 'BMW\'s display at once');
            say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1); r.run(C.TIMING.accWarnMs - 200, 80, 'D');
            assert.strictEqual(r.eng.decision.reason, 'ahead', 'and for a moment after it');
            r.run(300 + C.TIMING.showHoldMs + 100, 80, 'D'); assert.strictEqual(r.eng.decision.show, true);
            assert.ok(r.eng.slotLines().some((l) => /M Track hides: BMW warns about the car ahead/.test(l)));
            r.st.set('accLook', undefined); assert.strictEqual(panel()[0], true);
            say('LDM_CAR_OFF', 'LDM_OFF', 0); assert.deepStrictEqual(panel(), OFF, 'off: the tyres are back');
        } finally { live.stop(); }
        assert.strictEqual(r.eng._acc(r.now()), null);
        // the picture in motion, and still (the setting): how many messages a second that is for the cluster
        await live.start(); say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2);
        const moves = (ms) => { let n = 0, was = null; for (let k = 0; k < ms / 33; k++) { r.go(33); say('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2); r.drive(80, 'D'); const u = JSON.stringify(r.eng.out.view.uniforms.acc); if (was !== null && u !== was) n++; was = u; } return n / (ms / 1000); };
        moves(1500);
        const moving = moves(9000);
        assert.ok(moving > 8 && moving < 16, moving.toFixed(1) + ' a second');
        r.st.set('accLook', 'still'); moves(500);
        assert.strictEqual(moves(6000), 0);
        assert.deepStrictEqual(r.eng.out.view.uniforms.acc.u_move, [1, -999, 1]);
        r.st.set('accLook', undefined); live.stop();
        // the demo shows it as well: with a car ahead and without one
        r.run(300, 0, 'P');
        assert.strictEqual(r.eng.startDemo(), '');
        const seen = {};
        for (let k = 0; k < 24; k++) { r.run(1000, 0, 'P'); const p = panel(); seen[p[0] + ',' + p[1]] = true; }
        r.eng.stopDemo();
        assert.deepStrictEqual(Object.keys(seen).sort(), ['false,0', 'true,0', 'true,1']);
    },
    'a flicker leaves a trace: standstills, hiding and why, the panel lost, all in Car signals > Display'() {
        const r = rig(), e = r.eng, T = C.TIMING;
        r.show();
        let t = 1000;
        e.mono = () => t;
        const tick = e._tick; e._tick = () => {};
        const late = (ms) => { t += ms; e._loop(); };
        assert.ok(/^# M Track has not stood still since the start/.test(e.slotLines()[1]));
        for (let k = 0; k < 50; k++) late(k % 2 ? 33 : 90);
        assert.strictEqual(e.still.n, 0);
        late(640);
        assert.ok(/^# M Track stood still once since the start, for 0\.6 s \(from 1\.2 s on it fades\)\.$/.test(e.slotLines()[1]), e.slotLines()[1]);
        late(33); late(410); late(33); late(900);
        const lines = () => e.slotLines().filter((l) => /^\d\d:/.test(l)).map((l) => l.slice(10));
        assert.ok(/^M Track stood still 3 times since \d\d:\d\d:\d\d, for 0\.9 s at most$/.test(lines()[0]), lines()[0]);
        assert.ok(!/stood still/.test(lines()[1]), 'one line for them all');
        e._tick = tick;
        e.out.emit('note', 'the panel is no longer shown: acquiring');
        assert.strictEqual(lines()[0], 'the panel is no longer shown: acquiring');
        // hidden and back: why, and for how long; while hidden no frame is late
        r.drive(null, 'D'); r.go(100);
        assert.strictEqual(lines()[0], 'M Track hides: No current vehicle speed: BMW\'s speedometer stays');
        late(5000); assert.strictEqual(e.still.n, 3);
        r.run(T.showHoldMs + 200, 52, 'D');
        assert.ok(/^M Track shows again after \d\.\d s$/.test(lines()[0]), lines()[0]);
        // an error too
        e.guard.record('a test', new Error('x')); r.go(100);
        assert.ok(lines().slice(0, 2).some((l) => l === 'an error in a test'), lines().slice(0, 2).join(' / '));
    },
    'a reading marked invalid for a moment: the readouts keep it for half a second; speed and rpm never'() {
        const r = rig(), e = r.eng, hold = C.TIMING.gapHoldMs;
        r.show();
        const snap = () => e.previewModel().t, box = (s, g) => r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: s, statusActualGearDrive: g });
        box('D', 'G3'); r.go(33);
        assert.deepStrictEqual([snap().stage, snap().gear], ['D', 3]);
        box('INVALID', 'INVALID');
        r.go(hold - 100); assert.deepStrictEqual([snap().stage, snap().gear], ['D', 3]);
        assert.strictEqual(e.tele.get('gear'), null, 'Diagnostics says what the car says');
        r.go(200); assert.deepStrictEqual([snap().stage, snap().gear], [null, null]);
        box('D', 'G4'); box('INVALID', 'INVALID'); box('R', 'R1'); assert.strictEqual(snap().stage, 'R', 'a new value at once');
        // the drive mode: no fall back to BMW's display for one odd message
        r.run(1200, 52, 'D'); assert.strictEqual(e.decision.show, true);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 255 }); r.run(200, 52, 'D');
        assert.strictEqual(e.decision.show, true);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 1 }); r.run(hold + 200, 52, 'D');
        assert.strictEqual(e.decision.show, true);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 255 }); r.run(hold + 200, 52, 'D');
        assert.deepStrictEqual([e.decision.show, e.decision.reason], [false, 'fallback']);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 1 }); r.run(1300, 52, 'D');
        assert.strictEqual(e.decision.show, true);
        r.drive(null, 'D'); r.go(33); assert.strictEqual(e.decision.reason, 'nospeed', 'the speed: BMW\'s display at once');
    },
    'day and night: followed once the car has said it for two seconds, not under a bridge'() {
        const r = rig(), e = r.eng, V1 = 'Vehicle', say = (x) => r.feed(V1, 'statusDayNightChangeOver', { dayNightChangeOver: x });
        const views = []; const view = e._view.bind(e); e._view = (n, sc, s) => { const v = view(n, sc, s); views.push(v.bright); return v; };
        say('TAG'); r.show(); assert.strictEqual(views[views.length - 1], 1);
        views.length = 0;
        say('NACHT'); r.run(1500, 52, 'D'); say('TAG'); r.run(1500, 52, 'D'); say('NACHT'); r.run(1500, 52, 'D');
        assert.ok(views.length > 20 && views.every((b) => b === 1), 'no change in ' + views.length + ' frames');
        r.run(700, 52, 'D'); assert.ok(views[views.length - 1] < 0.6);
        assert.ok(e.slotLines().some((l) => /the car says night/.test(l)));
        // at the start whatever it says holds at once
        const q = rig(); q.feed(V1, 'statusDayNightChangeOver', { dayNightChangeOver: 'NACHT' }); q.show();
        assert.strictEqual(q.eng._dayNight('night', q.now()), 'night');
    },
    async 'the gearbox programme: S beside the gear while the lever is in S, however long ago the car said so; what it said in Diagnostics'() {
        const { Live } = require(A + 'mt_probe');
        const MD = 'de.bmw.infotainment.misc.MDrive', DDS = 'de.bmw.infotainment.displaydataserver.DisplayDataServer', r = rig();
        const glyphs = () => V.gearGlyphs(r.eng.previewModel().t), row = () => r.eng.status().telemetry.filter((x) => x[0] === 'gearProg')[0].slice(1, 3);
        r.show(0, 'D');
        assert.deepStrictEqual([glyphs(), row()], [{ big: '3', small: 'D' }, ['missing', null]]);
        r.feed(MD, 'dataDisplayGearbox', { displayProgramGearbox: 'S_MINUS_PROGRAMM' });
        assert.deepStrictEqual([glyphs(), row()], [{ big: '3', small: 'S' }, ['present', 'S_MINUS_PROGRAMM']]);
        r.run(30000, 0, 'D');                                    // (sent once, when the lever moves)
        assert.deepStrictEqual(glyphs(), { big: '3', small: 'S' });
        r.feed(MD, 'dataDisplayGearbox', { displayProgramGearbox: 'M_MINUS_PROGRAMM' });
        assert.strictEqual(glyphs().small, 'M');
        r.feed(MD, 'dataDisplayGearbox', { displayProgramGearbox: 0 });
        assert.deepStrictEqual([glyphs().small, row()[1]], ['D', '0']);
        // the display data's number for the gear beside it: shown, never taken for S or M
        let notify = null;
        r.eng._probeSetup();
        assert.strictEqual(typeof r.eng.probe.onGear, 'function');
        const live = r.eng.probe = new Live({ now: r.now, log: null, clock: () => 't', lookMs: 0, gear: r.eng.probe.onGear, targets: [{ iface: DDS, instance: '1', fields: { functionalLibraryData: 'rs' }, events: [] }],
            signals: { watch: (i, n, h) => { notify = h.functionalLibraryData; return Promise.resolve({ available: true, shutdown() {} }); } } });
        await live.start();
        try {
            notify({ rpm: 780, currentGear: 4 }); notify({ rpm: 790, currentGear: 5 }); notify({ rpm: 800 }); notify(null);
            assert.deepStrictEqual([glyphs().small, row()[1]], ['D', '0, 5']);
        } finally { live.stop(); }
    },
    'sample limits stay in the demo when the car sends none'() {
        const r = rig();
        r.show(0, 'P');
        assert.strictEqual(r.eng._limit(r.now()), null);
        let v = r.eng.previewModel().view;
        assert.deepStrictEqual([v.uniforms.bg.u_msg[3], v.uniforms.bg.u_fade[0], v.texts.limit.text], [0, 1, ''], 'driving: BMW\'s own sign through its window');
        assert.strictEqual(r.eng.startDemo(), '');
        v = r.eng.previewModel().view;
        assert.deepStrictEqual([v.uniforms.bg.u_msg[3], v.uniforms.bg.u_fade[0], v.texts.limit.text], [1, 0, '50'], 'the demo: M Track\'s sign, BMW\'s window closed');
        r.run(6100, 0, 'P');
        assert.strictEqual(r.eng.previewModel().view.texts.limit.text, '90');
        r.eng.stopDemo();
        assert.strictEqual(r.eng.previewModel().view.uniforms.bg.u_msg[3], 0);
    },
    async 'the car\'s speed-limit signals are read in the background, after the theme; a start that crashed subscribing them leaves them alone, one cut off is tried again once'() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-pr-'));
        const mark = path.join(dir, C.FILES.probeMark);
        const handlers = {};
        const source = {
            watch: (iface, inst, h) => { handlers[iface] = h; return Promise.resolve({ available: true, proxy: { iface }, shutdown: () => Promise.resolve() }); },
            on: (p, name, fn) => { handlers[p.iface + '#' + name] = fn; return Promise.resolve(); },
        };
        const targets = [{ iface: 'de.x.TrafficSignDisplayControl', instance: '1', fields: { displaySpeedLimit: 'rs' }, events: ['signChanged'] }];
        const make = () => {
            const v = {};
            app.settings.forEach((s) => { v[s.key] = s.default; });
            const eng = new Engine({ log: quiet, settings: { get: (k) => v[k], set() {}, onChange() {} }, signals: source, dataDir: dir, Out: FakeOut });
            eng.probeTargets = targets;
            return eng;
        };
        const saved = [C.TIMING.probeDelayMs, C.TIMING.probeSettleMs];
        C.TIMING.probeDelayMs = 30; C.TIMING.probeSettleMs = 30;
        try {
            const a = make();
            a.start();
            assert.strictEqual(a.probe.running, false, 'not at once: the theme\'s own signals first');
            await sleep(60);
            assert.strictEqual(a.probe.running, true);
            assert.ok(fs.existsSync(mark), 'marked while they are subscribed');
            handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ limit: 10 });
            handlers['de.x.TrafficSignDisplayControl#signChanged']({ sign: 'A' });
            await sleep(80);
            assert.ok(!fs.existsSync(mark), 'the app went on running: the mark is gone');
            a.stop();
            const kept = JSON.parse(fs.readFileSync(path.join(dir, C.FILES.history), 'utf8'));
            assert.deepStrictEqual(Object.keys(kept.rows).sort(), ['de.x.TrafficSignDisplayControl.displaySpeedLimit', 'de.x.TrafficSignDisplayControl.signChanged']);
            // a start that finds the mark of a crash (the last one ended on an error while subscribing): left alone until
            // the list is opened
            fs.writeFileSync(mark, 'error');
            const b = make();
            b.start();
            await sleep(80);
            assert.strictEqual(b.probe.running, false);
            assert.ok(/ended last time/.test(b.probeOff));
            assert.strictEqual(b.probe.history(120).length, 4, 'what was recorded before is still listed (two signals, a change each)');
            b.stop();
            assert.ok(fs.existsSync(mark), 'a mark that was found is not taken away by a start that left the signals alone');
            const c = make();
            c.start();
            c.startProbe(); c.stop(true);
            assert.strictEqual(fs.readFileSync(mark, 'utf8'), 'error', 'ended on an error while subscribing: the mark stays, and says so');
            fs.unlinkSync(mark);
            // cut off while subscribing, with no word (the head unit switched off): one start's rest, then again; cut off
            // twice in a row: left alone until the list is opened
            const cutOff = (e) => { clearTimeout(e.probeTimer); e.probeTimer = null; e.probeMarked = false; e.stop(); };   // (as a process killed: nothing tidied)
            const start = async (settles) => { const e = make(); e.start(); await sleep(settles ? 90 : 45); return e; };
            C.TIMING.probeSettleMs = 60;
            let e = await start(); assert.strictEqual(e.probe.running, true); cutOff(e);
            assert.ok(fs.existsSync(mark));
            e = await start(); assert.strictEqual(e.probe.running, false); assert.ok(/The next start reads them again/.test(e.probeOff)); cutOff(e);
            e = await start(true); assert.strictEqual(e.probe.running, true, 'the start after reads them again'); await sleep(60);
            assert.ok(!fs.existsSync(mark), 'and went on running: all forgotten'); e.stop();
            fs.writeFileSync(mark, '1797919217557');              // the mark as it was before 0.4.1
            e = await start(); assert.strictEqual(e.probe.running, false); cutOff(e);
            e = await start(); assert.strictEqual(e.probe.running, true); cutOff(e);
            for (let k = 0; k < 3; k++) { e = await start(); assert.strictEqual(e.probe.running, false, 'cut off twice: start ' + k); assert.ok(!/next start/.test(e.probeOff)); cutOff(e); }
            fs.unlinkSync(mark);
            C.TIMING.probeSettleMs = 30;
            const d = make();
            d.start();
            d.startProbe();
            assert.ok(fs.existsSync(mark));
            d.stop();
            assert.ok(!fs.existsSync(mark), 'ended in good order while subscribing (the car switched off): no mark');
            fs.writeFileSync(mark, 'cut 2');
            b.start();
            b.startProbe();                                   // Diagnostics > Car signals opened
            assert.strictEqual(b.probe.running, true);
            assert.strictEqual(b.probeOff, '');
            await sleep(80);
            assert.ok(!fs.existsSync(mark));
            b.stop();
        } finally {
            C.TIMING.probeDelayMs = saved[0]; C.TIMING.probeSettleMs = saved[1];
            fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f))); fs.rmdirSync(dir);
        }
    },
    async 'after the start: no sign until the car has said its limit, BMW\'s own only where it never says one'() {
        const TSD = 'de.x.TrafficSignDisplayControl', FIELD = 'displaySpeedLimitAndNoPassingRestriction', order = [];
        const value = (n, more) => Object.assign({ invalidFlag: 0, displaySymbolStyle: 'ECE', displayNoPassingRestriction: 'KEIN_UEBERHOLVERBOT_ERKANNT', displaySpeedLimitSupplemental: 'KEIN_ZUSATZZEICHEN', displaySpeedLimitUnit: 'KM_H', displaySpeedLimitWarning: 0, displaySpeedLimit: n }, more);
        const targets = [{ iface: 'de.x.Other', instance: '1', fields: { a: 'rs' }, events: [] }, { iface: 'de.x.DisplayDataServer', instance: '1', fields: { functionalLibraryData: 'rs' }, events: [] },
            { iface: TSD, instance: '1', fields: { [FIELD]: 'rs' }, events: [] }];
        const make = (list, up, error) => {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-en-')), handlers = {};
            if (up) fs.writeFileSync(path.join(dir, C.FILES.history), JSON.stringify({ v: 1, rows: {}, up: { [TSD]: '08:00:00' }, scale: 'kmh' }));
            const r = rig({}, dir);
            r.eng.source = { watch: (iface, inst, h) => { order.push(iface); handlers[iface] = h; return Promise.resolve({ available: true, error: error || null, proxy: {}, shutdown: () => Promise.resolve() }); } };
            r.eng.probeTargets = list;
            r.eng._probeSetup();
            r.handlers = handlers;
            r.done = () => { r.eng.stop(); fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f))); fs.rmdirSync(dir); };
            return r;
        };
        const none = { limit: 0, none: true }, settle = () => sleep(20);
        // a car known to say it: nothing from the first picture on, though its provider comes late
        let r = make(targets, true);
        assert.strictEqual(r.show().show, true);
        assert.strictEqual(r.eng.probe.running, false);
        assert.deepStrictEqual(r.eng._limit(r.now()), none, 'M Track shows, the signals are not asked for yet');
        r.run(C.TIMING.probeShownMs, 52, 'D');
        assert.strictEqual(r.eng.probe.running, true, 'asked for soon after M Track shows, not 20 s after the start');
        await settle();
        assert.deepStrictEqual(order.slice(0, 2), [TSD, 'de.x.DisplayDataServer'], 'the sign\'s first, then the limiter\'s');
        await sleep(150);
        assert.strictEqual(order[2], 'de.x.Other');
        r.run(20000, 52, 'D');
        assert.deepStrictEqual(r.eng._limit(r.now()), none, 'still waited for');
        r.handlers[TSD][FIELD](value(255, { invalidFlag: 1 }));
        assert.deepStrictEqual(r.eng._limit(r.now()), none, 'a value marked invalid is no answer yet');
        r.handlers[TSD][FIELD](value(50));
        assert.deepStrictEqual(r.eng._limit(r.now()), { limit: 50, off: false }, 'M Track\'s own sign');
        r.handlers[TSD][FIELD](value(50, { displaySpeedLimitSupplemental: 'REGEN' }));
        assert.strictEqual(r.eng._limit(r.now()), null, 'one with a supplementary sign: BMW\'s own');
        r.done();
        // it stays silent: BMW's own after a minute
        r = make(targets, true); r.show(); r.run(2000, 52, 'D'); await settle();
        r.run(58000, 52, 'D'); assert.deepStrictEqual(r.eng._limit(r.now()), none);
        r.run(4000, 52, 'D'); assert.strictEqual(r.eng._limit(r.now()), null);
        r.done();
        // a car that never had the signal: after 6 s; one whose signal is refused, or that has none at all: at once
        r = make(targets, false); r.show(); r.run(2000, 52, 'D'); await settle();
        assert.deepStrictEqual(r.eng._limit(r.now()), none);
        r.run(7000, 52, 'D'); assert.strictEqual(r.eng._limit(r.now()), null);
        r.done();
        r = make(targets, true, 'refused'); r.show(); r.run(2000, 52, 'D'); await settle();
        assert.strictEqual(r.eng._limit(r.now()), null);
        r.done();
        r = make(targets.slice(0, 2), true); r.show();
        assert.strictEqual(r.eng._limit(r.now()), null);
        r.done();
        r = make([], false); r.show();
        assert.strictEqual(r.eng._limit(r.now()), null);
        r.done();
    },
    'Comfort+: M Track as its own setting says, with its own name; a mode the car alone knows is shown as it came'() {
        const FESM = 'statusFESVehicleDynamicSwitchHMI', mode = (r, v) => { r.feed(FES, FESM, { actualValueModeDrivingExperience: v }); r.run(1500, 52, 'D'); return r.eng.status(); };
        const r = rig({ modeComfort: 'factory', modeComfortPlus: 'mtrack' });
        r.show();
        assert.strictEqual(mode(r, 4).showing, false);
        const s = mode(r, 5);
        assert.deepStrictEqual([s.showing, s.mode, s.modeRaw], [true, 'comfortplus', '5']);
        assert.strictEqual(r.eng._view(r.now(), r.eng._scale(), r.eng._state(r.now())).texts.mode.text, 'COMFORT+');
        const u = mode(r, 40);
        assert.deepStrictEqual([u.mode, u.modeRaw, u.reason], [null, '40', 'fallback']);
    },
    'the kill file: a data folder that cannot be checked counts as found'() {
        const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-en-')), 'not-a-folder');
        fs.writeFileSync(file, '');
        const r = rig({}, file);                       // <file>/DISABLE: ENOTDIR, not ENOENT
        r.eng.killPath = path.join(file, C.FILES.kill);
        r.eng._checkKill();
        assert.strictEqual(r.eng.killed, true);
        const ok = rig({}, path.dirname(file));
        ok.eng.killPath = path.join(path.dirname(file), C.FILES.kill);
        ok.eng._checkKill();
        assert.strictEqual(ok.eng.killed, false);
        fs.writeFileSync(ok.eng.killPath, '');
        ok.eng._checkKill();
        assert.strictEqual(ok.eng.killed, true);
        fs.unlinkSync(ok.eng.killPath); fs.unlinkSync(file); fs.rmdirSync(path.dirname(file));
    },
    'the watchdog switched off while shown: the armed fade is stopped'() {
        const r = rig();
        r.show();
        assert.ok(r.eng.out.wd.indexOf(true) >= 0);
        r.eng.out.wd = [];
        r.st.set('watchdog', false);
        assert.deepStrictEqual(r.eng.out.wd, [false]);
        r.run(500, 52);
        assert.strictEqual(r.eng.out.wd.indexOf(true), -1);
    },
    'BMW display now holds through a mode missing for a moment; a new mode ends it'() {
        const r = rig();
        r.show();
        r.eng.restore();
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 0 });   // none for a moment
        r.go(10);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 1 });   // SPORT again
        r.go(10);
        assert.strictEqual(r.eng.restoreOn, true);
        r.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: 2 });   // SPORT+
        r.go(10);
        assert.strictEqual(r.eng.restoreOn, false);
    },
    'gear: an invalid statusGearboxDrive stage hands over to DataPowerTrain2 (no old letter stays)'() {
        const r = rig();
        r.feed(VI, 'DataPowerTrain2', { statusGearSelectionDrive: 3 });                 // P
        r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: 'D', statusActualGearDrive: 'G1' });
        assert.strictEqual(r.eng.tele.get('stage'), 'D');
        r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: 'SIGNAL_UNGUELTIG', statusActualGearDrive: 'SIGNAL_UNGUELTIG' });
        assert.strictEqual(r.eng.tele.get('stage'), 'P');
        r.feed(VI, 'DataPowerTrain2', { statusGearSelectionDrive: 2 });                 // R
        assert.strictEqual(r.eng.tele.get('stage'), 'R');
    },
    'demo and test pattern need P or N: no gear known is not parked'() {
        const r = rig();
        r.drive(0);
        r.go(10);
        assert.notStrictEqual(r.eng.startDemo(), '');
        r.drive(0, 'P');
        r.go(10);
        assert.strictEqual(r.eng.startDemo(), '');
    },
    'the clock runs on from the cluster\'s last time; night stays through "no change"'() {
        const r = rig();
        r.feed('de.bmw.infotainment.KombiIF', 'statusShowTimeDate', { displayHour: 7, displayMinute: 59, displaySecond: 30, statusDisplayClockTimeDate: 1 });
        r.go(45000);
        assert.deepStrictEqual(r.eng._snap(r.now()).clock, { h: 8, m: 0 });
        r.feed('de.bmw.infotainment.vehicle.Vehicle', 'statusDayNightChangeOver', { dayNightChangeOver: 'NACHT' });
        r.feed('de.bmw.infotainment.vehicle.Vehicle', 'statusDayNightChangeOver', { dayNightChangeOver: 'KEINE_AENDERUNG' });
        assert.strictEqual(r.eng.tele.get('dayNight'), 'night');
    },
    'tyres: the unit from an inflated tyre holds, so a flat one reads (and temperatures follow psi)'() {
        const r = rig();
        const P = 'de.bmw.infotainment.vehicle.TPMS';
        r.feed(P, 'statusTyrePressure', { actualValuePressureTyreFLH: 25, actualValuePressureTyreFRH: 25, actualValuePressureTyreRLH: 26, actualValuePressureTyreRRH: 26 });
        r.feed(P, 'statusTyrePressure', { actualValuePressureTyreFLH: 25, actualValuePressureTyreFRH: 3, actualValuePressureTyreRLH: 26, actualValuePressureTyreRRH: 26 });
        assert.strictEqual(r.eng.tele.get('tyreP').FR, 0.3);
        const p = rig();
        p.feed(P, 'statusTyrePressure', { actualValuePressureTyreFLH: 360 });           // 36 psi
        p.feed(P, 'statusTyreTemperature', { actualValueTemperatureTyreFLH: 120 });      // 80 F
        assert.ok(Math.abs(p.eng.tele.get('tyreT').FL - 26.67) < 0.01);
    },
    'every age is counted on a clock nobody sets: no module of the app takes the time of day for it'() {
        const dir = path.join(__dirname, '..', 'apps', 'markwwd_mtrack');
        fs.readdirSync(dir).filter((f) => /^(mt_|main).*\.js$/.test(f) && f !== 'mt_emufeed.js').forEach((f) => {
            const code = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/new Date\(Date\.now\(\) - [^)]*\)\)/g, '');
            assert.ok(!/Date\.now/.test(code), f);
        });
        // the head unit sets its time while M Track shows: nothing it does changes
        const real = Date.now, { mono } = require(A + 'mt_clock'), Gd = require(A + 'mt_guard');
        const eng = new Engine({ log: quiet, settings: { get: () => undefined }, signals: null, dataDir: os.tmpdir(), Out: FakeOut });
        try {
            eng._signal(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: 3200 });
            eng._signal(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 7200 });
            [-3600e3, -20, 1500, 3600e3].forEach((step) => {
                Date.now = () => real() + step;
                const s = { enabled: true, link: 'ready', target: 'shown', theme: 'mtrack', speedAt: eng.tele.validAt('speed'), rpmAt: eng.tele.validAt('rpm') };
                assert.strictEqual(Gd.blocker(s, eng.now()), '', 'the clock moved by ' + step + ' ms');
            });
            const a = mono();
            assert.ok(mono() >= a);
        } finally { Date.now = real; }
    },
    async 'what a provider said last is dropped once it has gone: dashes, not an old gear, tyre pressure or temperature'() {
        const r = await carRig({ leftBlock: 'tyres' }), e = r.eng;
        r.set.val = { statusTyrePressure: tyres('actualValuePressureTyre', 24), statusTargetTyrePressure: tyres('targetPressureTyre', 24), statusTyreTemperature: tyres('actualValueTemperatureTyre', 65) };
        r.show(52, 'D');
        r.feed(V2, 'statusVehiclePartType', { statusEngineType: 1 });
        r.feed(CDS, 'statusEngineTemperature', { actualValueTemperatureEngineCoolant: 140, actualValueTemperatureEngineOil: 140 });
        const engine = e.tele.get('engine');
        await r.driveAsync(15000, 52);
        assert.deepStrictEqual([r.text('pFL'), e.tele.get('stage')], ['2.4', 'D']);
        // TPMS answers no more, though it is there: gone after two and a half reads
        r.set.val = {};
        await r.driveAsync(C.TIMING.tyreStaleMs - 11000, 52);
        assert.strictEqual(r.text('pFL'), '2.4', 'one read missed is no reason');
        await r.driveAsync(12000, 52);
        assert.strictEqual(r.text('pFL'), '--');
        // the gearbox's provider away for a moment: as before; for longer: no letter
        r.subs[VI].available = false;
        await r.driveAsync(1000, 52);
        assert.strictEqual(e.tele.get('stage'), 'D');
        r.subs[VI].available = true; await r.driveAsync(300, 52); r.subs[VI].available = false;
        await r.driveAsync(C.TIMING.goneMs + 300, 52);
        assert.deepStrictEqual([e.tele.get('stage'), e.tele.get('gear'), e.decision.show], [null, null, true]);
        r.subs[VI].available = true; r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: 'D', statusActualGearDrive: 'G5' });
        assert.strictEqual(e.tele.get('stage'), 'D', 'and back with its next word');
        // a door that was open: unknown once its switches' provider is gone; a warning that was active stays one
        r.feed(DOORS, 'CentralLockingSystemAndPanelStatus', door({ PSD: 'TUERKONTAKT_OFFEN' }));
        r.feed(CCM, 'basicList', [{ ccmId: 5, activeState: 'AKTIV' }]);
        assert.ok(e._message(r.now()).doors > 0);
        r.subs[DOORS].available = r.subs[CCM].available = r.subs[V2].available = false;
        await r.driveAsync(C.TIMING.goneMs + 300, 52);
        assert.deepStrictEqual([e._message(r.now()).doors, e.tele.get('ccCount')], [0, 1]);
        assert.strictEqual(e.tele.get('engine'), engine, 'which engine it has does not change');
        // a binding that says "gone" while values keep coming is not believed
        r.subs[VI].available = false;
        await r.driveAsync(500, 52);
        for (let i = 0; i < 60; i++) { r.feed(VI, 'statusGearboxDrive', { statusActualStageDrive: 'D', statusActualGearDrive: 'G5' }); await r.driveAsync(100, 52); }
        assert.strictEqual(e.tele.get('stage'), 'D');
    },
    async 'a failed subscription is tried again; a read the car never answers does not end the reading'() {
        const { Signals } = require(A + 'mt_signals'), saved = C.TIMING.resubMs, tries = {}, st = { speed: [] };
        C.TIMING.resubMs = 30;
        try {
            let n = 0, late = null;
            const closed = [];
            const source = { watch: (i, inst, h) => {
                tries[i] = (tries[i] || 0) + 1;
                if (i === CCM && tries[i] < 3) return Promise.resolve({ available: false, error: 'busy', shutdown() { closed.push(i); } });
                if (i === V2 && tries[i] < 2) return Promise.reject(new Error('timeout'));
                return Promise.resolve({ available: true, error: null, h, shutdown() {}, proxy: { getValue: () => { n++; return n === 1 ? new Promise((ok) => { late = ok; }) : Promise.resolve({ v: n }); } } });
            } };
            const sig = new Signals({ source, log: quiet, onSignal: (i, f, v) => st.speed.push(v.v) });
            await sig.start();
            assert.ok(/^error/.test(sig.status()[CCM]) && /^error/.test(sig.status()[V2]) && sig.since(CCM) !== null);
            for (let i = 0; i < 40 && sig.status()[CCM] !== 'available'; i++) await sleep(20);
            assert.deepStrictEqual([sig.status()[CCM], sig.status()[V2], tries[CCM], tries[V2], tries[CDS]], ['available', 'available', 3, 2, 1]);
            assert.deepStrictEqual(closed, [CCM, CCM], 'what a failed one left is closed');
            sig.poll('speed', 1000); sig.poll('speed', 1100);
            assert.strictEqual(n, 1, 'one at a time');
            sig.poll('speed', 1000 + C.TIMING.readMs); await sleep(1);
            assert.deepStrictEqual([n, st.speed], [2, [2]]);
            late({ v: 'old' }); await sleep(1);
            assert.deepStrictEqual(st.speed, [2], 'an answer after that is too old to be shown');
            sig.stop();
            // stopped while one is waiting to be tried again: no more of it
            const s2 = new Signals({ source: { watch: () => Promise.reject(new Error('no')) }, log: quiet, onSignal() {} });
            await s2.start(); s2.stop();
            const k = tries[CCM]; await sleep(60); assert.strictEqual(tries[CCM], k);
        } finally { C.TIMING.resubMs = saved; }
    },
    async 'a message that is there when its provider comes up late is an old one; a new one, and one after an empty value, is new'() {
        const r = await carRig(), msg = (id) => ({ cCIdentifer: id, cCShortName: 'Tyre pressure', cCColor: 'YELLOW' });
        r.subs[KI2].available = false;
        r.show();
        await r.driveAsync(40000, 52);
        r.subs[KI2].available = true;
        r.feed(KI2, 'newCCMessage', msg(77)); r.feed(KI2, 'newCCMessage', msg(77));
        await r.driveAsync(300, 52);
        assert.strictEqual(r.eng.decision.show, true, 'read back when the provider came, 40 s after the start');
        await r.driveAsync(C.TIMING.ccBaseMs, 52);
        // a message taken back is none
        [{}, null, [], { cCIdentifer: 0, cCShortName: '', cCColor: 0 }, { newMessage: {} }].forEach((v) => r.feed(KI2, 'newCCMessage', v));
        await r.driveAsync(300, 52);
        assert.strictEqual(r.eng.decision.show, true, 'an empty value is no message');
        r.feed(KI2, 'newCCMessage', msg(77)); r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc', 'the same one again after it is');
        // one of a form not known: never taken for nothing
        const D = require(A + 'mt_decode');
        assert.deepStrictEqual([{ text: 'x' }, { ccId: 5 }, [{ a: 1 }]].map(D.ccEmpty), [false, false, false]);
        // nothing read at first, the provider there all along: the first one is new, and hides
        const n = await carRig(); n.show(); await n.driveAsync(C.TIMING.ccBaseMs, 52);
        n.feed(KI2, 'newCCMessage', msg(5)); n.go(10);
        assert.strictEqual(n.eng.decision.reason, 'cc');
    },
    'the demo\'s needles are the demo\'s: the car\'s own revs do not pull at them, and are back at once after it'() {
        [800, 0].forEach((idle) => {
            const r = rig(), rpm = () => r.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: idle * 4 });
            r.show(0, 'P'); r.eng.startDemo();
            let worst = 0;
            for (let i = 0; i < 1200; i++) {
                r.drive(0, 'P'); rpm(); r.go(33);
                if (i > 60) worst = Math.max(worst, Math.abs(r.eng.glide.x - r.eng.demo.sim.at((r.now() - r.eng.demo.start) / 1000).rpm));
            }
            assert.ok(worst < 560, 'engine at ' + idle + ': ' + Math.round(worst) + ' off at most');
            r.eng.stopDemo(''); rpm(); r.go(33);
            assert.strictEqual(r.eng.glide.x, idle);
        });
    },
    'the demo and the test pattern show also after "BMW display now", which counts again after them; pressed during them it ends them'() {
        const r = rig(), hold = C.TIMING.showHoldMs + 200;
        r.show(0, 'P'); r.eng.restore(); r.run(hold, 0, 'P');
        assert.strictEqual(r.eng.decision.reason, 'restore');
        assert.strictEqual(r.eng.startDemo(), ''); r.run(hold, 0, 'P');
        assert.strictEqual(r.eng.decision.show, true, 'the demo asked for is seen');
        r.eng.stopDemo(''); r.run(100, 0, 'P');
        assert.strictEqual(r.eng.decision.reason, 'restore', 'then BMW\'s display again');
        r.eng.testPattern(true); r.run(hold, 0, 'P');
        assert.strictEqual(r.eng.out.test, true);
        r.eng.restore();
        assert.deepStrictEqual([r.eng.out.test, r.eng.decision.reason], [false, 'restore']);
        r.eng.startDemo(); r.run(hold, 0, 'P'); r.eng.restore();
        assert.deepStrictEqual([!!r.eng.demo, r.eng.decision.reason], [false, 'restore']);
    },
    'the test pattern waits for BMW\'s list as the theme does'() {
        const r = rig();
        r.show(0, 'P'); r.eng.testPattern(true); r.run(C.TIMING.showHoldMs + 200, 0, 'P');
        const out = r.eng.out;
        out.clock = r.now; out.content = ['slot 0x202 status 1: 0x1000351 class 512 map 0', 'slot 0x203 status 2: 0x10004f8 class 0 map 1'];
        r.run(3000, 0, 'P');
        assert.strictEqual(out.test, true);
        out.content = LIST; out.taken = true;
        let on = 0;
        for (let i = 0; i < 80; i++) { r.run(100, 0, 'P'); if (out.test) on++; }
        assert.deepStrictEqual([on, r.eng.decision.reason], [0, 'held'], 'not over the open list');
        out.content = FREE; r.run(1500, 0, 'P');
        assert.strictEqual(out.test, true, 'back once it has closed');
    },
    'tyres: the driver changes the unit: read in the new one at once, and a flat tyre is still no change'() {
        [[350, 24], [24, 350], [24, 2400], [2400, 24]].forEach((x) => {
            const r = rig(); r.show();
            r.feed(TPMS, 'statusTyrePressure', tyres('actualValuePressureTyre', x[0]));
            r.feed(TPMS, 'statusTyrePressure', tyres('actualValuePressureTyre', x[1]));
            assert.ok(['FL', 'FR', 'RL', 'RR'].every((c) => Math.abs(r.eng.tele.get('tyreP')[c] - 2.4) < 0.05), x.join(' -> ') + ': ' + JSON.stringify(r.eng.tele.get('tyreP')));
        });
        const f = rig(); f.show();
        f.feed(TPMS, 'statusTyrePressure', tyres('actualValuePressureTyre', 360));
        f.feed(TPMS, 'statusTyrePressure', tyres('actualValuePressureTyre', [40, 360, 65535, 360]));      // 4 psi in one, no sensor on another
        assert.ok(Math.abs(f.eng.tele.get('tyreP').FL - 0.276) < 0.01 && f.eng.tyreUnit === 'psi');
        f.feed(TPMS, 'statusTyrePressure', tyres('actualValuePressureTyre', [24, 65535, 65535, 65535]));
        assert.strictEqual(f.eng.tyreUnit, 'psi', 'one tyre alone does not change it');
    },
    async 'a car with the recognized sign alone (the G21): no BMW sign first, at the rev bracket, before M Track\'s own'() {
        const TSR = 'de.x.TrafficSignRecognition';
        const sign = (c, more) => Object.assign({ presentWithdrawalLimitSpeed: 1, recognitionNoPassing: 0, presentClassLimitSpeed: c, countryCodingTrafficSign: 0, unitOfMeasurementSpeedLimit: 0, displaySupplementalSign: 0, controlSLIWarning: 0 }, more);
        for (const period of [1000, 500, 200]) {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-en-')), h = {};
            fs.writeFileSync(path.join(dir, C.FILES.history), JSON.stringify({ v: 1, rows: {}, up: { [TSR]: '08:00:00' } }));
            const r = rig({}, dir);
            r.eng.source = { watch: () => Promise.resolve({ available: true, error: null, proxy: {}, shutdown: () => Promise.resolve() }), on: (p, name, fn) => { h[name] = fn; return Promise.resolve(); } };
            r.eng.probeTargets = [{ iface: TSR, instance: '1', fields: {}, events: ['TrafficSignRecognition'] }];
            r.eng._probeSetup(); r.show(); r.run(1300, 52, 'D'); await sleep(20);
            const seen = [], look = () => { const l = r.eng._limit(r.now()), s = l === null ? 'BMW' : l.limit || 'none'; if (s !== seen[seen.length - 1]) seen.push(s); };
            for (let k = 0; k < 100; k++) { if (k >= 20 && (k - 20) % (period / 100) === 0) h.TrafficSignRecognition(sign(10)); r.run(100, 52, 'D'); look(); }
            assert.deepStrictEqual(seen, ['none', 50], 'every ' + period + ' ms: ' + seen);
            // it stops: BMW's own after 3 s; back again: M Track's with the first message
            r.run(4000, 52, 'D'); look(); h.TrafficSignRecognition(sign(10)); look();
            assert.deepStrictEqual(seen, ['none', 50, 'BMW', 50]);
            r.eng.stop(); fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f))); fs.rmdirSync(dir);
        }
    },
    'status() shows the scale the settings give now, also while M Track is off'() {
        const r = rig({ enabled: false });
        r.go(10);
        r.st.set('redline', 4000);
        assert.strictEqual(r.eng.status().scale.redline, 4000);
    },
    async 'signals: a value that comes by itself ends the getter\'s back-off (no stale speed after a provider returns)'() {
        const { Signals } = require(A + 'mt_signals');
        const handlers = {};
        let fail = true, asked = 0;
        const source = { watch: (iface, inst, h) => {
            handlers[iface] = h;
            return Promise.resolve({ available: true, proxy: { getValue: () => { asked++; return fail ? Promise.reject(new Error('gone')) : Promise.resolve({ speedVehicleCentreOfGravity: 0 }); } }, shutdown: () => Promise.resolve() });
        } };
        const got = [];
        const sig = new Signals({ source, log: quiet, onSignal: (i, f, v, polled) => got.push(polled ? 'poll' : 'note') });
        await sig.start();
        for (let i = 0; i < 3; i++) { sig.poll('speed', 1000 + i); await sleep(5); }     // three failures: backing off 2 s
        fail = false;
        const before = asked;
        sig.poll('speed', 1100); await sleep(5);
        assert.strictEqual(asked, before, 'backing off');
        handlers[V2].statusCarSpeed2({ speedVehicleCentreOfGravity: 0 });                 // the provider is back
        sig.poll('speed', 1200); await sleep(5);
        assert.strictEqual(asked, before + 1, 'asked again at once');
        assert.deepStrictEqual(got.slice(-2), ['note', 'poll']);
        sig.stop();
    },
    async 'signals: a field this build\'s interface configs lack is not subscribed (the build left it out for this unit)'() {
        const { Signals, SUBSCRIPTIONS } = require(A + 'mt_signals');
        const asked = {};
        // as a unit where the build's trial took neither the names' list nor the doors
        const source = {
            loadConfig: (iface) => {
                if (iface === DOORS) throw new Error('no SOME/IP config for ' + iface);
                const fields = {};
                SUBSCRIPTIONS.filter((x) => x[0] === iface)[0][2].forEach((f) => { if (f !== 'ccList') fields[f] = { getter: 1 }; });
                return iface === CCM ? { fields: {} } : { fields };
            },
            watch: (iface, inst, h) => {
                asked[iface] = Object.keys(h);
                return Promise.resolve(iface === DOORS ? { error: 'no SOME/IP config', shutdown: () => Promise.resolve() } : { available: true, proxy: {}, shutdown: () => Promise.resolve() });
            },
        };
        const sig = new Signals({ source, log: quiet, onSignal: () => {} });
        await sig.start();
        assert.deepStrictEqual(asked[KI2], ['newCCMessage']);
        assert.deepStrictEqual(asked[V2], ['statusCarSpeed2', 'statusVehiclePartType']);
        assert.strictEqual(asked[CCM], undefined, 'an interface with none of its fields: not watched');
        assert.strictEqual(sig.status()[CCM], 'not in this build');
        assert.ok(/^error: no SOME\/IP config/.test(sig.status()[DOORS]), 'no config at all: the watch says why');
        sig.stop();
        // a source that cannot tell (the emulator's feed): everything, as before
        const all = {};
        const plain = new Signals({ source: { watch: (iface, inst, h) => { all[iface] = Object.keys(h); return Promise.resolve({ available: true }); } }, log: quiet, onSignal: () => {} });
        await plain.start();
        assert.deepStrictEqual(all[KI2], ['newCCMessage', 'ccList']);
        plain.stop();
    },
    'the clock going back does not stretch a BC peek'() {
        const { Peek } = require(A + 'mt_bc');
        const p = new Peek();
        p.press(1e9, 10000);
        assert.strictEqual(p.active(1e9 + 5000), true);
        assert.strictEqual(p.active(1e9 - 3600000), false);
        assert.strictEqual(p.left(1e9 - 3600000), 0);
    },
};
