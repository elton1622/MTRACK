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
    state() { return { link: 'ready', target: this.shown ? 'shown' : 'idle', layerError: '', quarantine: '' }; }
    sheets() {}
    setPreload() {}
    apply() { if (this.throwNext) { this.throwNext = false; throw new Error('a view the renderer could not take'); } return 0; }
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

module.exports = {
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
        back.eng.sig = { up: () => up, status: () => ({}), poll() {} };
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
    'an open door, by default: BMW\'s own door picture through M Track\'s middle; "BMW\'s whole display" gives way instead'() {
        const r = rig();
        r.show(0, 'D');
        let v = r.eng.previewModel().view;
        assert.deepStrictEqual([v.uniforms.bg.u_msg[0], v.show.centre, v.texts.doorSpeed.text], [0, true, '']);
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
    async 'left-panel sign requires a current valid km/h display field and closes only the sign window'() {
        const { Live } = require(A + 'mt_probe');
        const r = rig({ carLim: true });
        r.show(0, 'P');
        const target = { iface: 'test.TrafficSignDisplayControl', fields: { displaySpeedLimit: 'rs' } };
        // Deliberately different enum numbers from the emulator. Only the local schema can define them.
        const schema = { t: 'Struct', e: [{ n: 'speedLimit', t: 'UInt8' },
            { n: 'unit', t: 'Enum', e: { KMH: 7, MPH: 8 } },
            { n: 'state', t: 'Enum', e: { VALID: 9, NO_SIGN: 1, CONDITIONAL: 2 } }] };
        let notify, resolve, polls = 0;
        const sub = { available: true, proxy: { getValue: (key) => {
            assert.strictEqual(key, 'displaySpeedLimit');
            polls++;
            return new Promise((ok) => { resolve = ok; });
        } } };
        const signals = {
            loadConfig: () => ({ fields: { displaySpeedLimit: { schema } } }),
            watch: (i, instance, handlers) => { notify = handlers.displaySpeedLimit; return sub; },
        };
        const live = r.eng.probe = new Live({ signals, targets: [target], now: r.now });
        const check = (text, window) => {
            const v = r.eng.previewModel().view;
            assert.deepStrictEqual([v.texts.limit.text, v.uniforms.bg.u_msg[3], v.uniforms.bg.u_fade[0]], [text, text ? 1 : 0, window]);
        };
        await live.start();
        const sign = { speedLimit: 40, state: 9, unit: 7 };
        notify(sign);
        check('40', 2);
        r.run(1100, 0, 'P');
        assert.strictEqual(polls, 1);
        notify({ speedLimit: 130, state: 'VALID', unit: 'KMH' });
        resolve(sign);
        await Promise.resolve();
        check('130', 2); // a late getter cannot undo a new notification
        for (const bad of [{ unit: 8 }, { unit: 'MPH' }, { state: 1 }, { state: 'CONDITIONAL' }, { state: undefined },
            { speedLimit: '40' }, { speedLimit: 0 }, { speedLimit: 41 }, { speedLimit: 255 }, { distance: 80 }]) {
            notify(Object.assign({}, sign, bad));
            check('', 3);
        }
        notify(sign);
        r.st.set('carSign', false);
        check('', 2);
        r.st.set('carSign', true);
        sub.available = false;
        check('', 3);
        sub.available = true;
        check('', 3);
        notify(sign);
        check('40', 2);
        r.run(2100, 0, 'P');
        check('', 3); // unrefreshed
        live.stop();
        notify(sign);
        check('', 3);
    },
    async 'one read of the limit that fails or hangs does not make the sign jump; a limit that cannot be read is never drawn'() {
        const { Live } = require(A + 'mt_probe');
        const schema = { t: 'Struct', e: [{ n: 'speedLimit', t: 'UInt8' }, { n: 'unit', t: 'Enum', e: { KMH: 0, MPH: 1 } }, { n: 'state', t: 'Enum', e: { VALID: 1, NO_SIGN: 0 } }] };
        const sign = { speedLimit: 50, unit: 0, state: 1 };
        const tick = () => new Promise((ok) => setImmediate(ok));
        const run = async (access, answer) => {
            let t = 1e6, notify, reads = 0;
            const sub = { available: true, proxy: { getValue: () => answer(++reads) } };
            const live = new Live({ now: () => t, targets: [{ iface: 'test.TrafficSignDisplayControl', instance: '1', fields: { displaySpeedLimit: access } }],
                signals: { loadConfig: () => ({ fields: { displaySpeedLimit: { schema } } }), watch: (i, n, h) => { notify = h.displaySpeedLimit; return sub; } } });
            await live.start();
            notify(sign);
            let shown = 0;
            for (let i = 0; i < 60; i++) { t += 100; if (live.limit(t) === 50) shown++; await tick(); }
            live.stop();
            return { shown, reads };
        };
        assert.strictEqual((await run('rs', () => Promise.resolve(sign))).shown, 60);
        assert.strictEqual((await run('rs', (n) => (n === 3 ? Promise.reject(new Error('timeout')) : Promise.resolve(sign)))).shown, 60, 'one failed read');
        assert.strictEqual((await run('rs', (n) => { if (n === 3) throw new Error('gone'); return Promise.resolve(sign); })).shown, 60, 'one that throws');
        const dead = await run('rs', () => Promise.reject(new Error('timeout')));
        assert.ok(dead.shown === 19 && dead.reads < 14, 'no answer any more: gone at two seconds, then asked once a second (' + JSON.stringify(dead) + ')');
        assert.deepStrictEqual(await run('s', () => Promise.resolve(sign)), { shown: 0, reads: 0 }, 'notified only: BMW\'s sign stays where it is');
    },
    async 'unsupported or ambiguous sign definitions leave BMW in charge'() {
        const { Live } = require(A + 'mt_probe');
        const target = { iface: 'test.TrafficSignDisplayControl', fields: { displaySpeedLimit: 's' } };
        const signals = {
            loadConfig: () => ({ fields: { displaySpeedLimit: { schema: { t: 'UInt8' } } } }),
            watch: (i, instance, handlers) => {
                handlers.displaySpeedLimit({ speedLimit: 40, unit: 'KMH', state: 'VALID' });
                return { available: true };
            },
        };
        for (const targets of [[target], [target, target], [Object.assign({}, target, { iface: 'test.CruiseControl' })]]) {
            const live = new Live({ signals, targets });
            await live.start();
            assert.strictEqual(live.limit(Date.now()), null);
            live.stop();
        }
    },
    'sample limits stay in the demo when no compatible live signal exists'() {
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
    async 'the car\'s speed-limit signals are read in the background, after the theme; a start that died subscribing them leaves them alone'() {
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
            // a start that finds the mark (the last one ended while subscribing): left alone until the list is opened
            fs.writeFileSync(mark, '1');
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
            assert.ok(fs.existsSync(mark), 'ended on an error while subscribing: the mark stays');
            fs.unlinkSync(mark);
            const d = make();
            d.start();
            d.startProbe();
            assert.ok(fs.existsSync(mark));
            d.stop();
            assert.ok(!fs.existsSync(mark), 'ended in good order while subscribing (the car switched off): no mark');
            fs.writeFileSync(mark, '1');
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
