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
        r.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { ccId: 31 });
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
    'newCCMessage: the same message read again (the provider came back) is not new'() {
        const r = rig();
        r.show();
        r.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { ccId: 31 });
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
        r.run(C.TIMING.ccHoldMs, 52);
        r.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { ccId: 31 });
        r.run(C.TIMING.showHoldMs + 200, 52);
        assert.strictEqual(r.eng.decision.show, true);
        r.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { ccId: 32 });
        r.go(10);
        assert.strictEqual(r.eng.decision.reason, 'cc');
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
    'the clock going back does not stretch a BC peek'() {
        const { Peek } = require(A + 'mt_bc');
        const p = new Peek();
        p.press(1e9, 10000);
        assert.strictEqual(p.active(1e9 + 5000), true);
        assert.strictEqual(p.active(1e9 - 3600000), false);
        assert.strictEqual(p.left(1e9 - 3600000), 0);
    },
};
