'use strict';
/*
 * The engine, the renderer transport and the real cluster-render client against the emulator's stand-in
 * cluster-render over a Unix socket, with simulated signals. Real time (about 25 s). Node 8 compatible.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const A = '../apps/markwwd_mtrack/';
const { Engine } = require(A + 'mt_engine');
const V = require(A + 'mt_view');
const LAYERS = V.EFFECTS.length + V.TEXTS.length, SHOWN = LAYERS - 2;     // (LIM ASSIST's and the cruise control's stay hidden: no state from this car)
const { FakeClusterRender } = require('../emulator/fake_cluster_render');
const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'markwwd_mtrack', 'app.json'), 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (fn()) return Date.now() - t0; await sleep(25); }
    throw new Error('timed out (' + ms + ' ms): ' + what);
}
function settings(over) {
    const v = {};
    app.settings.forEach((s) => { v[s.key] = s.default; });
    Object.assign(v, over || {});
    const fns = [];
    return { get: (k) => v[k], set: (k, x) => { v[k] = x; fns.forEach((f) => f(k, x)); }, onChange: (f) => fns.push(f), item: () => null, values: v };
}
function feedSource() {
    const subs = {};
    return {
        watch: (iface, inst, h) => { (subs[iface] = subs[iface] || []).push(h); return Promise.resolve({ available: true, proxy: null, shutdown: () => Promise.resolve() }); },
        feed: (iface, field, value) => (subs[iface] || []).forEach((h) => { if (h[field]) h[field](value); }),
    };
}
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const V2 = 'de.bmw.infotainment.vehicle.Vehicle2', CDS = 'de.bmw.infotainment.vehicle.CDS', FES = 'de.bmw.infotainment.drivingexcitement.FES';

function rig(over) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-it-'));
    const sock = path.join(dir, 'cr.sock');
    const cr = new FakeClusterRender(sock, {}).listen();
    const src = feedSource();
    const st = settings(over);
    const eng = new Engine({ log: quiet, settings: st, signals: src, dataDir: dir, socket: sock });
    let speed = true;
    const car = { mode: 1 };
    const timer = setInterval(() => {
        if (speed) src.feed(V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(52 / 0.015625) });
        src.feed(CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: 2100 * 4 });
        src.feed(FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: car.mode });
    }, 80);
    const ours = () => { let c = null; cr.clients.forEach((x) => { if (x.app === 'markwwd_mtrack') c = x; }); return c; };
    return {
        dir, cr, src, st, eng, ours, car,
        stopSpeed: () => { speed = false; }, startSpeed: () => { speed = true; },
        visible: () => { const c = ours(); let n = 0; if (c) c.layers.forEach((l) => { if (l.visible) n++; }); return n; },
        layers: () => { const c = ours(); return c ? c.layers.size : 0; },
        done: () => {
            clearInterval(timer); eng.stop(); cr.close();
            try { fs.readdirSync(dir).forEach((f) => fs.unlinkSync(path.join(dir, f))); fs.rmdirSync(dir); } catch (e) { /* left for the OS */ }
        },
    };
}

module.exports = {
    async 'the gear letter is the selector\'s: D at a standstill though the engaged gear reads N (G21, Auto Hold)'() {
        const r = rig();
        try {
            r.eng.start();
            await sleep(150);
            const VI = 'de.bmw.infrastructure.VehicleInformation';
            const both = (stage, gear, sel) => { r.src.feed(VI, 'statusGearboxDrive', { statusActualGearDrive: gear, statusActualStageDrive: stage }); r.src.feed(VI, 'DataPowerTrain2', { statusGearSelectionDrive: sel }); };
            const shown = () => { const m = r.eng.previewModel(); return require(A + 'mt_view').gearGlyphs(m.t); };
            both('D', 'N_OR_P', 1);                                   // in D, held: the gearbox disengaged (N)
            await sleep(60);
            assert.deepStrictEqual(shown(), { big: 'D', small: '' });
            r.src.feed(VI, 'DataPowerTrain2', { statusGearSelectionDrive: 1 });   // DataPowerTrain2 again, last
            await sleep(60);
            assert.deepStrictEqual(shown(), { big: 'D', small: '' }, 'N from the engaged gear never replaces D');
            both('D', 'G2', 6);                                       // driving in 2nd
            await sleep(60);
            assert.deepStrictEqual(shown(), { big: '2', small: 'D' });
            both('N', 'N_OR_P', 1);                                   // really in N
            await sleep(60);
            assert.deepStrictEqual(shown(), { big: 'N', small: '' });
            const st = r.eng.status().telemetry.filter((row) => row[0] === 'gearBox' || row[0] === 'gearSel').map((row) => row[2]);
            assert.deepStrictEqual(st, ['N/0', 'N/0'], 'both readings in Diagnostics');
        } finally { r.done(); }
    },
    async 'a car without statusGearboxDrive takes the letter from DataPowerTrain2'() {
        const r = rig();
        try {
            r.eng.start();
            await sleep(150);
            r.src.feed('de.bmw.infrastructure.VehicleInformation', 'DataPowerTrain2', { statusGearSelectionDrive: 7 });
            await sleep(60);
            assert.deepStrictEqual(require(A + 'mt_view').gearGlyphs(r.eng.previewModel().t), { big: '3', small: 'D' });
        } finally { r.done(); }
    },
    async 'shows after the hold, gives way to each guard, comes back'() {
        const r = rig();
        try {
            r.eng.start();
            await sleep(300);
            r.src.feed('de.bmw.infotainment.checkcontrol.CheckControlMaster', 'basicList', []);
            await until(() => r.eng.status().showing, 6000, 'M Track shows in SPORT');
            await until(() => r.cr.panel.state === 'shown', 2000, 'the panel is shown');
            assert.strictEqual(r.layers(), LAYERS, 'every layer made');
            assert.strictEqual(r.visible(), SHOWN, 'every layer visible');
            const st = r.eng.status();
            assert.strictEqual(st.renderer.link, 'ready');
            assert.ok(st.renderer.features.text && st.renderer.features.values);

            // a new Check Control message (the first is the car's last one read back at start): hidden at once
            r.src.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { id: 0 });
            await sleep(120);
            assert.strictEqual(r.eng.status().showing, true, 'the message read back at start is not new');
            r.src.feed('de.bmw.infotainment.KombiInterface_2', 'newCCMessage', { id: 1 });
            const ccMs = await until(() => !r.eng.status().showing, 1000, 'gives way to Check Control');
            assert.strictEqual(r.eng.status().reason, 'cc');
            await until(() => r.visible() === 0, 500, 'layers hidden');
            assert.ok(ccMs < 400, 'within one tick or two (' + ccMs + ' ms)');
            r.eng.ccNewAt = null;            // (the 15 s hold, shortened for the test)
            await until(() => r.eng.status().showing, 3000, 'back after the message');

            // the BC button (read-only stalk bit 0x40): the panel pages on
            assert.strictEqual(r.eng.status().bc.page, 'setup');
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0x40 });
            await sleep(150);
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
            await until(() => r.eng.status().bc.page === 'trip', 1000, 'BC page trip');
            await sleep(1100);
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0x40 });
            await sleep(150);
            r.src.feed('de.bmw.body.Light', 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
            await until(() => r.eng.status().bc.page === 'range', 1000, 'BC page range');
            await sleep(400);
            const c = r.ours();
            let title = null;
            c.layers.forEach((l) => { if (l.text === 'RANGE') title = l; });
            assert.ok(title, 'the cluster shows the RANGE page');

            // COMFORT: BMW cluster
            r.car.mode = 4;
            await until(() => !r.eng.status().showing, 1000, 'COMFORT gives the BMW cluster');
            assert.strictEqual(r.eng.status().reason, 'mode');
            r.car.mode = 2;
            await until(() => r.eng.status().showing, 3000, 'SPORT+ shows again');

            // the speed signal stops: released within the timeout
            r.stopSpeed();
            const lossMs = await until(() => !r.eng.status().showing, 2500, 'released when the speed is lost');
            assert.strictEqual(r.eng.status().reason, 'nospeed');
            assert.ok(lossMs <= 1500, 'within the 1 s timeout plus a tick (' + lossMs + ' ms)');
            r.startSpeed();
            await until(() => r.eng.status().showing, 3000, 'back with the speed');

            // the kill file: the connection closes, every layer goes
            fs.writeFileSync(path.join(r.dir, 'DISABLE'), '');
            await until(() => r.eng.status().reason === 'kill', 2500, 'kill file');
            await until(() => r.ours() === null, 1500, 'connection closed');
            fs.unlinkSync(path.join(r.dir, 'DISABLE'));
            await until(() => r.eng.status().showing, 5000, 'back without the kill file');
        } finally { r.done(); }
    },
    async 'BMW\'s list in the panel\'s place: never pushed away, and M Track is back when it closes'() {
        const r = rig();
        try {
            r.eng.start();
            await until(() => r.eng.status().showing && r.cr.panel.state === 'shown', 6000, 'shows');
            await until(() => r.eng.tableQuiet, 4000, 'the service said what the cluster shows');
            r.cr.fault('list', true);
            await until(() => !r.eng.status().showing && r.visible() === 0, 1000, 'gives way');
            await until(() => /list is open/.test(r.eng.status().reasonText), 1000, 'and knows why');
            await sleep(2500);
            assert.deepStrictEqual([r.cr.faults.list, r.cr.listPushed, r.eng.status().showing], [true, false, false], 'the list is still there');
            r.cr.fault('list', false);
            const ms = await until(() => r.eng.status().showing, 3000, 'back');
            assert.ok(ms < 1100, 'back after ' + ms + ' ms');
            assert.strictEqual(r.eng.status().reason, '');
        } finally { r.done(); }
    },
    async 'recovers from a renderer restart and drops on a refused shader'() {
        const r = rig();
        try {
            r.eng.start();
            await until(() => r.eng.status().showing, 6000, 'shows');
            r.cr.fault('restart');
            await until(() => r.eng.status().renderer.link !== 'ready', 1500, 'the client sees the restart');
            await until(() => r.eng.status().showing && r.visible() === SHOWN, 9000, 'shows again, every layer rebuilt');
            // the KOMBI refusing a shader: M Track gives way (layerError)
            const c = r.ours();
            let blade = null;
            const R0 = V.EFFECTS.filter((e) => e.name === 'revL')[0].place;
            c.layers.forEach((l) => { if (l.kind === 'effect' && l.w === R0.w && l.x === R0.x) blade = l.ref; });
            r.cr.shaderError(c.id, blade, 'emulated compile failure');
            await until(() => r.eng.status().reason === 'layerError', 1500, 'a refused layer releases the theme');
        } finally { r.done(); }
    },
    async 'switched off: closed at once; demo and test pattern only parked'() {
        const r = rig();
        try {
            r.car.mode = 4;
            r.eng.start();
            await until(() => r.eng.status().reason === 'mode', 4000, 'BMW cluster in COMFORT');
            assert.ok(/parked/.test(r.eng.startDemo()), 'no demo while moving at 52 km/h');
            assert.ok(/parked/.test(r.eng.testPattern(true)), 'no test pattern while moving');
            r.st.set('enabled', false);
            await until(() => r.eng.status().reason === 'off' && r.ours() === null, 1500, 'off closes the connection');
        } finally { r.done(); }
    },
};
