'use strict';
/**
 * M Track emulator: the instrument cluster on your Mac (or any computer with Node 18+ and Python 3).
 *
 *   node emulator/server.js                    cluster at http://localhost:8090, centre screen at http://localhost:8077
 *   node emulator/server.js --no-centre        cluster only: the app runs in the kit's stub head unit (emulator/run_app.js)
 *   node emulator/server.js --node /path/to/node-v8.16.2/bin/node --no-centre     the app on the car's Node 8
 *
 * Four parts, nothing talks to a car:
 *   - a stand-in cluster-render (fake_cluster_render.js) on a Unix socket: the app's real messages, limits and states
 *   - simulated vehicle signals (the app's own diesel model, tp_sim.js, or manual values) sent as the car's raw
 *     SOME/IP fields through the emulator-only feed (apps/prowebio_track_plus/tp_emufeed.js)
 *   - the centre screen: the MGU App Kit's own emulator (kit/tools/emu.js) running the built app
 *   - the page (emulator/page): draws the panel with the app's real GLSL shaders and text layers in WebGL over a
 *     stand-in of BMW's own cluster, with the hood line, telltales and controls for every scenario
 *
 * The emulator proves the app's logic, its message stream and its shaders; only the car proves the KOMBI
 * (see docs/VERIFICATION.md).
 */
const fs = require('fs');
const os = require('os');
const net = require('net');
const http = require('http');
const path = require('path');
const { spawn, fork } = require('child_process');
const { FakeClusterRender } = require('./fake_cluster_render');

const ROOT = path.resolve(__dirname, '..');
const APP_ID = 'prowebio_track_plus';
const APP = path.join(ROOT, 'apps', APP_ID);
const { DieselSim } = require(path.join(APP, 'tp_sim'));

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const flag = (k) => args.indexOf(k) >= 0;
const PORT = Number(opt('--port', process.env.EMU_PORT || 8090));
const CENTRE_PORT = Number(opt('--centre-port', 8077));
const NO_CENTRE = flag('--no-centre');
const NODE = opt('--node', process.execPath);
const DATA = path.join(ROOT, 'emulator', '.data', APP_ID);
const CR_SOCK = path.join(os.tmpdir(), 'tp-cr-' + process.pid + '.sock');
const FEED_SOCK = path.join(os.tmpdir(), 'tp-feed-' + process.pid + '.sock');

const logs = [];
function log(s, level) {
    const line = new Date().toISOString().slice(11, 23) + ' ' + (level === 'error' ? '! ' : '') + s;
    logs.push(line);
    if (logs.length > 400) logs.shift();
    if (!flag('--quiet') || level === 'error') console.log(line);
}

/* ---------------- the stand-in cluster-render ---------------- */
const cr = new FakeClusterRender(CR_SOCK, { log: (s) => log('cluster-render: ' + s) }).listen();
cr.playAnims = true;

/* ---------------- simulated vehicle ---------------- */
const IF = {
    CDS: 'de.bmw.infotainment.vehicle.CDS', V2: 'de.bmw.infotainment.vehicle.Vehicle2', VI: 'de.bmw.infrastructure.VehicleInformation',
    FES: 'de.bmw.infotainment.drivingexcitement.FES', KIF: 'de.bmw.infotainment.KombiIF', ENV: 'de.bmw.infrastructure.EnvironmentalInformation',
    LIGHT: 'de.bmw.body.Light', CCM: 'de.bmw.infotainment.checkcontrol.CheckControlMaster', KI2: 'de.bmw.infotainment.KombiInterface_2',
    VEH: 'de.bmw.infotainment.vehicle.Vehicle', MD: 'de.bmw.infotainment.misc.MDrive', TPMS: 'de.bmw.infotainment.vehicle.TPMS',
};
const Car = {
    scenario: 'drive',       // drive (the diesel model loops) | parked | manual
    t0: Date.now(), at: null, // at: a fixed time into the drive (screenshots), else live
    sim: new DieselSim({ oilStart: 92, coolantStart: 88 }),
    manual: { rpm: 800, speed: 0, gear: 0, stage: 'P', oil: 95, coolant: 90, fuelL: 38, range: 640 },
    mode: 1,                 // FES wire value: 1 Sport, 2 Sport+, 3 Sport Individual, 4 Comfort, 7 Eco Pro, 10 Adaptive
    dayNight: 'TAG',
    ccList: [],
    bcSel: 1001,
    lost: {},                // signal name -> true: not sent (and the provider reported unavailable)
    engineType: 'DIESEL_B47',
    cold: false,
};
function simNow() { return Car.at !== null ? Car.at : (Date.now() - Car.t0) / 1000; }

const feedClients = new Set();
let appStatus = null;
function feed(iface, field, value) {
    const line = JSON.stringify({ iface, field, value }) + '\n';
    feedClients.forEach((s) => { try { s.write(line); } catch (e) { /* gone */ } });
}
const feedServer = net.createServer((s) => {
    feedClients.add(s);
    log('emulator feed: app connected');
    s.setEncoding('utf8');
    let buf = '';
    s.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const l = buf.slice(0, i); buf = buf.slice(i + 1);
            try { const m = JSON.parse(l); if (m.status) appStatus = m.status; if (m.log) log('app: ' + m.log, m.level); } catch (e) { /* ignore */ }
        }
    });
    s.on('error', () => {});
    s.on('close', () => feedClients.delete(s));
    sendSlow();
});
try { fs.unlinkSync(FEED_SOCK); } catch (e) { /* none */ }
feedServer.listen(FEED_SOCK);

function raw() {
    let d;
    if (Car.scenario === 'manual') {
        const m = Car.manual;
        d = { rpm: m.rpm, speed: m.speed, gear: m.gear, stage: m.stage, oil: m.oil, coolant: m.coolant, fuelL: m.fuelL, rangeKm: m.range };
    } else if (Car.scenario === 'parked') {
        d = Object.assign({}, Car.sim.at(3), { speed: 0, stage: 'P', gear: 0 });
        d.rpm = 790 + 12 * Math.sin(Date.now() / 300);
    } else d = Car.sim.at(simNow());
    if (Car.cold) { d.oil = Math.min(d.oil, 32); d.coolant = Math.min(d.coolant, 45); }
    return d;
}
function sendFast() {
    const d = raw();
    if (!Car.lost.rpm) feed(IF.CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: Math.round(d.rpm / 0.25) });
    if (!Car.lost.speed) feed(IF.V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: Math.round(d.speed / 0.015625) });
}
function sendSlow() {
    const d = raw(), t = Car.sim.at(simNow());
    if (!Car.lost.temps) feed(IF.CDS, 'statusEngineTemperature', { temperatureEngineDrive: Math.round(d.coolant + 48), temperatureEngineOilDrive: Math.round(d.oil + 48) });
    if (!Car.lost.gear) feed(IF.VI, 'statusGearboxDrive', { statusActualGearDrive: d.gear > 0 ? 'G' + d.gear : 'N_OR_P', statusActualStageDrive: d.stage });
    // DataPowerTrain2: the engaged gear, as the G21's gearbox reports it: N at a standstill in D (1 N, 2 R, 3 P, 5.. D1..)
    if (!Car.lost.gear) feed(IF.VI, 'DataPowerTrain2', { statusGearSelectionDrive: d.stage === 'R' ? 2 : d.stage === 'P' ? 3 : d.stage === 'D' && d.gear > 0 ? 4 + d.gear : 1 });
    if (!Car.lost.mode) feed(IF.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: Car.mode });
    feed(IF.V2, 'statusVehiclePartType', { typeEngine: Car.engineType });
    if (!Car.lost.kombi) {
        feed(IF.KIF, 'statusRangeTankStatus', { fluidLevelFuelTank: Math.round(d.fuelL), range: Math.round(d.rangeKm), mileageKilometre: 23810 });
        feed(IF.KIF, 'statusBordcomputerAverage', { consumptionAverage1BC1: Math.round(t.consumption * 10), statusUnitOfMeasurementConsumptionBC: 1, speedAverage1BC1: Math.round(t.avgSpeed * 10), statusUnitOfMeasurementSpeedBC: 'KMH' });
        feed(IF.KIF, 'statusBordcomputerTravelData', { wayPassed: t.tripKm, rideDurationHours: Math.floor(t.tripMin / 60), rideDurationMinutes: t.tripMin % 60 });
        const now = new Date();
        feed(IF.KIF, 'statusShowTimeDate', { displayHour: now.getHours(), displayMinute: now.getMinutes(), displaySecond: now.getSeconds(), statusDisplayClockTimeDate: 0 });
        feed(IF.KIF, 'statusKombiSelection', { statusActivationInstrumentPackBC: Car.bcSel, statusActivationInstrumentPackContent: 3 });
    }
    if (!Car.lost.outside) feed(IF.ENV, 'ExteriorTemperature', { temperatureExterior: Math.round((4.5 + 40) / 0.5) });
    if (!Car.lost.tyres) {
        // TPMS (x0.1 bar, temperature + 40): the tyres warm from the 4.5 degC morning over the first minutes of the drive
        const warm = Math.min(1, (Car.at !== null ? Car.at : (Date.now() - Car.t0) / 1000) / 120);
        const T = (base) => Math.round(base + 40 + warm * 14);
        feed(IF.TPMS, 'statusTyrePressure', { actualValuePressureTyreFLH: 25 + Math.round(warm), actualValuePressureTyreFRH: Car.tyreLow ? 19 : 25 + Math.round(warm),
            actualValuePressureTyreRLH: 27 + Math.round(warm), actualValuePressureTyreRRH: 27 + Math.round(warm) });
        feed(IF.TPMS, 'statusTyreTemperature', { actualValueTemperatureTyreFLH: T(6), actualValueTemperatureTyreFRH: T(5), actualValueTemperatureTyreRLH: T(5), actualValueTemperatureTyreRRH: T(5) });
        feed(IF.TPMS, 'statusTargetTyrePressure', { targetPressureTyreFLH: 25, targetPressureTyreFRH: 25, targetPressureTyreRLH: 27, targetPressureTyreRRH: 27 });
    }
    feed(IF.VEH, 'statusDayNightChangeOver', { dayNightChangeOver: Car.dayNight });
    feed(IF.CCM, 'basicList', Car.ccList);
    feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
}
setInterval(sendFast, 50);
setInterval(sendSlow, 500);

function bcPress() {
    // as the car: the stalk's BC bit goes down and up (read-only for the app), then the cluster's BC page changes
    feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0x40 });
    setTimeout(() => { feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0 }); Car.bcSel++; feed(IF.KIF, 'statusKombiSelection', { statusActivationInstrumentPackBC: Car.bcSel }); }, 220);
}
function ccMessage() {
    Car.ccPopupUntil = Date.now() + 10000;     // the KOMBI shows its pop-up for a while (under the panel)
    Car.ccList = Car.ccList.concat([{ id: 100 + Car.ccList.length, text: 'Emulated Check Control message' }]);
    feed(IF.KI2, 'newCCMessage', { id: Car.ccList[Car.ccList.length - 1].id });
    feed(IF.CCM, 'basicList', Car.ccList);
    setTimeout(() => { Car.ccList = Car.ccList.slice(1); feed(IF.CCM, 'basicList', Car.ccList); }, 20000);
}

/* ---------------- the app ---------------- */
let child = null;
function ensureSdk() {
    const sdk = path.join(ROOT, 'oap-sdk');
    if (fs.existsSync(path.join(sdk, 'index.js'))) return;
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(path.join(sdk, 'index.js'), '// EMULATOR / LOCAL BUILD PLACEHOLDER - never shipped (the head unit supplies its own oap-sdk)\nmodule.exports = {};\n');
    fs.writeFileSync(path.join(sdk, 'package.json'), '{"name": "oap-sdk", "version": "0.0.0-placeholder", "main": "index.js"}\n');
}
function startApp() {
    ensureSdk();
    fs.mkdirSync(DATA, { recursive: true });
    const env = Object.assign({}, process.env, { TRACKPLUS_CR_SOCKET: CR_SOCK, TRACKPLUS_EMU_FEED: FEED_SOCK });
    if (NO_CENTRE) {
        const b = spawn('python3', [path.join(ROOT, 'kit', 'tools', 'build.py'), APP_ID], { cwd: ROOT });
        let out = '';
        b.stdout.on('data', (d) => { out += d; }); b.stderr.on('data', (d) => { out += d; });
        b.on('exit', (code) => {
            if (code) { log('build failed:\n' + out, 'error'); return; }
            log('built: ' + out.trim().split('\n').pop());
            child = fork(path.join(__dirname, 'run_app.js'), [path.join(ROOT, 'dist', APP_ID), DATA], { cwd: DATA, env, execPath: NODE, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
            child.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log(l)));
            child.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log(l, 'error')));
            child.on('exit', (c, s) => log('app exited (' + (s || c) + ')', 'error'));
        });
    } else {
        child = spawn(process.execPath, [path.join(ROOT, 'kit', 'tools', 'emu.js'), APP_ID, '--port', String(CENTRE_PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('centre: ' + l)));
        child.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('centre: ' + l, 'error')));
        child.on('exit', (c, s) => log('centre-screen emulator exited (' + (s || c) + ')', 'error'));
    }
}

/* ---------------- the page ---------------- */
const PAGE = path.join(__dirname, 'page');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
function body(req) { return new Promise((resolve) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } }); }); }

function control(m) {
    const a = m.action;
    if (a === 'scenario') { Car.scenario = m.value; if (m.value === 'drive') Car.t0 = Date.now(); }
    else if (a === 'at') Car.at = typeof m.value === 'number' ? m.value : null;
    else if (a === 'mode') Car.mode = Number(m.value);
    else if (a === 'manual') Object.assign(Car.manual, m.value || {});
    else if (a === 'bc') bcPress();
    else if (a === 'cc') ccMessage();
    else if (a === 'night') Car.dayNight = m.value ? 'NACHT' : 'TAG';
    else if (a === 'cold') Car.cold = !!m.value;
    else if (a === 'tyreLow') Car.tyreLow = !!m.value;
    else if (a === 'lose') {
        Car.lost[m.value] = !!m.on;
        const lf = { rpm: [IF.CDS, 'statusEngineSpeed2'], speed: [IF.V2, 'statusCarSpeed2'], mode: [IF.FES, 'statusFESVehicleDynamicSwitchHMI'], kombi: [IF.KIF] }[m.value];
        if (lf && m.on) feedClients.forEach((s) => s.write(JSON.stringify({ iface: lf[0], field: lf[1], available: false }) + '\n'));
    } else if (a === 'engine') Car.engineType = m.value === 'petrol' ? 'OTTO_B48' : 'DIESEL_B47';
    else if (a === 'fault') cr.fault(m.value, !!m.on);
    else if (a === 'anims') cr.playAnims = !!m.on;
    else if (a === 'kill') {
        const f = path.join(NO_CENTRE ? DATA : path.join(ROOT, 'preview', 'emu', APP_ID), 'DISABLE');
        if (m.on) fs.writeFileSync(f, 'emulator kill switch\n'); else { try { fs.unlinkSync(f); } catch (e) { /* none */ } }
    } else if (a === 'app') {
        // the app's own actions, as its centre-screen buttons would (demo, restore, test pattern, settings)
        feedClients.forEach((s) => s.write(JSON.stringify({ ui: m.value }) + '\n'));
    }
    log('control: ' + JSON.stringify(m));
}

const streams = new Set();
let lastPush = '';
setInterval(() => {
    if (!streams.size) return;
    const snap = cr.snapshot();
    const msg = JSON.stringify({ t: 'scene', scene: snap, car: { scenario: Car.scenario, mode: Car.mode, at: Car.at, dayNight: Car.dayNight, lost: Car.lost, cold: Car.cold, ccShown: Date.now() < (Car.ccPopupUntil || 0),
        sim: raw() }, app: appStatus, logs: logs.slice(-40), centre: NO_CENTRE ? null : 'http://localhost:' + CENTRE_PORT });
    if (msg === lastPush) return;
    lastPush = msg;
    streams.forEach((res) => { try { res.write('data: ' + msg + '\n\n'); } catch (e) { /* gone */ } });
}, 40);

const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && u.pathname === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        streams.add(res); lastPush = '';
        req.on('close', () => streams.delete(res));
        return;
    }
    if (req.method === 'GET' && u.pathname === '/asset') {
        const px = cr.assetPixels(Number(u.searchParams.get('c')), Number(u.searchParams.get('r')));
        if (!px) { res.writeHead(404); return res.end(); }
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
        return res.end(px);
    }
    if (req.method === 'GET' && u.pathname === '/shader') {
        const fs_ = cr.shader(Number(u.searchParams.get('c')), Number(u.searchParams.get('r')));
        res.writeHead(fs_ ? 200 : 404, { 'Content-Type': 'text/plain' });
        return res.end(fs_ || '');
    }
    if (req.method === 'POST' && u.pathname === '/shader-error') {
        const m = await body(req);
        cr.shaderError(Number(m.c), Number(m.r), m.reason);
        res.writeHead(204); return res.end();
    }
    if (req.method === 'POST' && u.pathname === '/control') {
        control(await body(req));
        res.writeHead(204); return res.end();
    }
    const f = u.pathname === '/' ? 'index.html' : u.pathname.slice(1);
    const p = path.join(PAGE, f);
    if (!p.startsWith(PAGE) || !fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(p).pipe(res);
});
server.listen(PORT, '127.0.0.1', () => {
    log('M Track emulator: cluster http://localhost:' + PORT + (NO_CENTRE ? '' : ', centre screen http://localhost:' + CENTRE_PORT));
    startApp();
});

function quit() { try { cr.close(); } catch (e) { /* closing */ } try { fs.unlinkSync(FEED_SOCK); } catch (e) { /* gone */ } if (child) child.kill(); process.exit(0); }
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
