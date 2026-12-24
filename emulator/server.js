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
 *   - simulated vehicle signals (the app's own diesel model, mt_sim.js, or manual values) sent as the car's raw
 *     SOME/IP fields through the emulator-only feed (apps/markwwd_mtrack/mt_emufeed.js)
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
const APP_ID = 'markwwd_mtrack';
const APP = path.join(ROOT, 'apps', APP_ID);
const { DieselSim } = require(path.join(APP, 'mt_sim'));

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args[i + 1]; };
const flag = (k) => args.indexOf(k) >= 0;
const PORT = Number(opt('--port', process.env.EMU_PORT || 8090));
const CENTRE_PORT = Number(opt('--centre-port', 8077));
const NO_CENTRE = flag('--no-centre');
const NODE = opt('--node', process.execPath);
const DATA = path.join(ROOT, 'emulator', '.data', APP_ID);
const CR_SOCK = path.join(os.tmpdir(), 'mt-cr-' + process.pid + '.sock');
const FEED_SOCK = path.join(os.tmpdir(), 'mt-feed-' + process.pid + '.sock');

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
    DOORS: 'de.bmw.body.DoorsWindowsRoofMirrors', SIGN: 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl',
    DDS: 'de.bmw.infotainment.displaydataserver.DisplayDataServer',
};
const Car = {
    scenario: 'drive',       // drive (the diesel model loops) | parked | manual
    t0: Date.now(), at: null, // at: a fixed time into the drive (screenshots), else live
    sim: new DieselSim({ oilStart: 92, coolantStart: 88 }),
    manual: { rpm: 800, speed: 0, gear: 0, stage: 'P', oil: 95, coolant: 90, fuelL: 38, range: 640 },
    mode: 1,                 // FES wire value: 1 Sport, 2 Sport+, 3 Sport Individual, 4 Comfort, 5 Comfort+, 7 Eco Pro, 10 Adaptive
    dayNight: 'TAG',
    ccList: [],
    bcSel: 1001,
    lost: {},                // signal name -> true: not sent (and the provider reported unavailable)
    engineType: 'DIESEL_B47',
    cold: false,
    outside: 4.5,            // degC; at 3 or colder BMW's display warns in its bar for a while (coldUntil)
    coldUntil: 0,
    limit: 90,               // the recognized limit the car sends (km/h); 0: no provider for it
    lim: 1, limAssist: true, // the limiter: 0 off, 1 standby, 2 active, null not said; with Speed Limit Assist
    limSet: 80,              // the speed it is set to, km/h (0: BMW's display shows none)
    acc: 0,                  // the active cruise control: 0 off, 1 standby, 2 active; 3: BMW warns about the car ahead
    accCar: true, accBars: 1, accSet: 90,    // a car ahead of it, the distance set (1 to 4), the set speed
    program: '',             // the gearbox programme, by the lever: '' D, 'S' or 'M'
    lane: false,             // BMW's lane symbol on its display (under M Track)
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
    lastFast = {}; lastDoor = undefined;          // a new app hears speed, rpm and the doors at once
    programme(Car.program);
    if (Car.limit) speedLimit(Car.limit, Car.limitMore);      // ... and the recognized limit, sent only when it changes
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
// speed and rpm as the car sends them: only when they change (the app's getter answers in between)
let lastFast = {};
function sendFast() {
    const d = raw();
    const r = Math.round(d.rpm / 0.25), v = Math.round(d.speed / 0.015625);
    if (!Car.lost.rpm && r !== lastFast.rpm) { lastFast.rpm = r; feed(IF.CDS, 'statusEngineSpeed2', { actualValueRPMEngineCrankshaft: r }); }
    if (!Car.lost.speed && v !== lastFast.speed) { lastFast.speed = v; feed(IF.V2, 'statusCarSpeed2', { speedVehicleCentreOfGravity: v }); }
    feed(IF.DDS, 'functionalLibraryData', displayData(d));       // 20 a second, one big value
}
/**
 * The cluster's display data as the G21 sends it (its members and values as photographed in the car, docs/RESEARCH.md): the
 * limiter's symbol, its colour and set speed among them. Car.lim null: a car that does not say them.
 */
function displayData(d) {
    const acc = Car.acc > 0, on = Car.lim > 0 && !acc;       // (the cruise control and the limiter: one of them at a time)
    const v = { speed: { kmH: Math.round(d.speed), mlsH: Math.round(d.speed / 1.609344) },
        // (off as seen in the car; on by the names in its own list)
        activeCruiseControl: { symbolACC: !acc || !Car.accCar ? 'LDM_CAR_OFF' : Car.acc === 3 ? 'LDM_CAR_CRITICAL' : 'LDM_CAR_NORMAL',
            barsColorACC: ['LDM_OFF', 'LDM_STANDBY', 'LDM_ACTIVE', 'LDM_CRITICAL'][Car.acc], accBarsHUD: acc ? Car.accBars : 0 },
        trafficJamAssist: { steeringWheel: 'LDM_STW_OFF', laneMarkingLeft: 'LDM_LINE_OFF', laneMarkingRight: 'LDM_LINE_OFF', arrowRight: 'LDM_SWA_ARROW_OFF', arrowLeft: 'LDM_SWA_ARROW_OFF',
            ldmHandsSymbol: 'LDM_HANDS_OFF', staESA: 'LDM_ESA_WARNING_OFF', usingHUD: 'NO_HUD' },
        xSpeedLimitAssist: { vSLISymbol: 'LDM_VZA_VSLI_NO_SYMBOL', statusVZA: 'STATUS_INACTIVE', countryCode: 'LDM_CCODE_ECE', ldmAdditionalSign: 'NO_TAKEOVER_OFFER', statusCascade: 'STATUS_INACTIVE',
            vSLISpeedValue: 0, vSLIAdditionalSign: 'LDM_VSLI_NO_SYMBOL', vSLIDistanceValues: 'LDM_VSLI_DIST_OFF' },
        warnBrakeCoordinator: { modeWBK: 'LDM_WBK_MODE_OFF', symbolWBK: 'LDM_WBK_OFF' }, system: { modeHUD: 'PSM_INDIVIDUAL', statusHUD: 'HUDSTATUS_OFF' },
        rpm: Math.round(d.rpm), currentGear: { P: 1, R: 2, N: 3 }[d.stage] || 4, brakeAssist: 'M_IBRAKE_GAP_DISP_OFF', hilDescentControlEnable: 0,
        pia: { piaSliNpi: 8, piaHUDSliNpi: 0, piaPreselect: 2 } };
    if (acc) return Object.assign(v, { ldmSym: 'LDM_SYM_ACC_ASSIST', ldmSymColor: Car.acc === 1 ? 'LDM_STANDBY' : 'LDM_ACTIVE', statusLimiter: 'STATUS_INACTIVE', cruiseCtrlSpeedHUD: Car.accSet });
    return Car.lim === null ? v : Object.assign(v, { ldmSym: on ? 'LDM_SYM_SLD' + (Car.limAssist ? '_ASSIST' : '') : 'LDM_SYM_NONE', ldmSymColor: ['LDM_OFF', 'LDM_STANDBY', 'LDM_ACTIVE'][Car.lim],
        statusLimiter: Car.lim === 2 ? 'STATUS_ACTIVE' : 'STATUS_INACTIVE', cruiseCtrlSpeedHUD: on && Car.limSet ? Car.limSet : 65535 });
}
/** A value the app reads through its getter only (no notification): the car is not known to notify TPMS. */
function setOnly(iface, field, value) {
    const line = JSON.stringify({ iface, field, value, notify: false }) + '\n';
    feedClients.forEach((s) => { try { s.write(line); } catch (e) { /* gone */ } });
}
function sendSlow() {
    const d = raw(), t = Car.sim.at(simNow());
    if (!Car.lost.temps) feed(IF.CDS, 'statusEngineTemperature', { temperatureEngineDrive: Math.round(d.coolant + 48), temperatureEngineOilDrive: Math.round(d.oil + 48) });
    if (!Car.lost.gear) feed(IF.VI, 'statusGearboxDrive', { statusActualGearDrive: d.gear > 0 ? 'G' + d.gear : 'N_OR_P', statusActualStageDrive: d.stage });
    // DataPowerTrain2: the engaged gear, as the G21's gearbox reports it: N at a standstill in D. By name, as the
    // binding may give it (N, R, P, _1.._9: D1..D9); the decoder's numbers are covered by test/logic.test.js
    if (!Car.lost.gear) feed(IF.VI, 'DataPowerTrain2', { statusGearSelectionDrive: d.stage === 'R' ? 'R' : d.stage === 'P' ? 'P' : d.stage === 'D' && d.gear > 0 ? '_' + Math.min(9, d.gear) : 'N' });
    if (!Car.lost.mode) feed(IF.FES, 'statusFESVehicleDynamicSwitchHMI', { actualValueModeDrivingExperience: Car.mode });
    feed(IF.V2, 'statusVehiclePartType', { typeEngine: Car.engineType });
    if (!Car.lost.kombi) {
        feed(IF.KIF, 'statusRangeTankStatus', { fluidLevelFuelTank: Math.round(d.fuelL), range: Math.round(d.rangeKm), mileageKilometre: 23810 });
        feed(IF.KIF, 'statusBordcomputerAverage', { consumptionAverage1BC1: Math.round(t.consumption * 10), statusUnitOfMeasurementConsumptionBC: 1, speedAverage1BC1: Math.round(t.avgSpeed * 10), statusUnitOfMeasurementSpeedBC: 'KMH' });
        feed(IF.KIF, 'statusBordcomputerTravelData', { wayPassed: t.tripKm, rideDurationHours: Math.floor(t.tripMin / 60), rideDurationMinutes: t.tripMin % 60 });
        const now = new Date();
        // statusDisplayClockTimeDate odd: the cluster shows the time
        feed(IF.KIF, 'statusShowTimeDate', { displayHour: now.getHours(), displayMinute: now.getMinutes(), displaySecond: now.getSeconds(), statusDisplayClockTimeDate: 1 });
        feed(IF.KIF, 'statusKombiSelection', { statusActivationInstrumentPackBC: Car.bcSel, statusActivationInstrumentPackContent: 3 });
    }
    if (!Car.lost.outside) feed(IF.ENV, 'ExteriorTemperature', { temperatureExterior: Math.round((Car.outside + 40) / 0.5) });
    if (!Car.lost.tyres) {
        // TPMS (x0.1 bar, temperature + 40): the tyres warm from the 4.5 degC morning over the first minutes of the drive
        const warm = Math.min(1, (Car.at !== null ? Car.at : (Date.now() - Car.t0) / 1000) / 120);
        const T = (base) => Math.round(base + 40 + warm * 14);
        // read by the app's getter every 10 s, never notified
        setOnly(IF.TPMS, 'statusTyrePressure', { actualValuePressureTyreFLH: 25 + Math.round(warm), actualValuePressureTyreFRH: Car.tyreLow ? 19 : 25 + Math.round(warm),
            actualValuePressureTyreRLH: 27 + Math.round(warm), actualValuePressureTyreRRH: 27 + Math.round(warm) });
        setOnly(IF.TPMS, 'statusTyreTemperature', { actualValueTemperatureTyreFLH: T(6), actualValueTemperatureTyreFRH: T(5), actualValueTemperatureTyreRLH: T(5), actualValueTemperatureTyreRRH: T(5) });
        setOnly(IF.TPMS, 'statusTargetTyrePressure', { targetPressureTyreFLH: 25, targetPressureTyreFRH: 25, targetPressureTyreRLH: 27, targetPressureTyreRRH: 27 });
    }
    feed(IF.VEH, 'statusDayNightChangeOver', { dayNightChangeOver: Car.dayNight });
    feed(IF.CCM, 'basicList', Car.ccList);
    feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
    doors();
}
// the doors' switches, as the car sends them: only when one changes
let lastDoor;
function doors() {
    if (Car.door === lastDoor) return;
    lastDoor = Car.door;
    const on = String(Car.door || '').split(' '), st = (d) => (on.indexOf(d) >= 0 ? 'TUERKONTAKT_OFFEN' : 'TUERKONTAKT_GESCHLOSSEN');
    feed(IF.DOORS, 'CentralLockingSystemAndPanelStatus', { statusDoorSwitchDRD: st('FL'), statusDoorSwitchPSD: st('FR'), statusDoorSwitchDRDR: st('RL'), statusDoorSwitchPSDR: st('RR') });
}
// the recognized limit as the G21's interface list has it (displaySpeedLimit as a class: x 5 km/h), only when it changes;
// 0: no provider for it, as a car without that signal. more: members to send otherwise (a supplementary sign, a warning)
function speedLimit(kmh, more) {
    Car.limit = kmh || 0; Car.limitMore = more;
    if (!Car.limit) { feedClients.forEach((s) => { try { s.write(JSON.stringify({ iface: IF.SIGN, available: false }) + '\n'); } catch (e) { /* gone */ } }); return; }
    feed(IF.SIGN, 'displaySpeedLimitAndNoPassingRestriction', Object.assign({ invalidFlag: 0, displaySymbolStyle: 'ECE', displayNoPassingRestriction: 'KEIN_UEBERHOLVERBOT_ERKANNT',
        displayRemainingDistanceNoPassingRestriction: 0, displaySpeedLimitSupplemental: 'KEIN_ZUSATZZEICHEN', displaySpeedLimitUnit: 'KM_H', displaySpeedLimit: Car.limit / 5,
        displaySpeedLimitWarning: 'SLI_WARNUNG_NICHT_ANGEFORDERT' }, more || {}));
}
// the gearbox programme, only when it changes (its names for S and M from the kit's apps; what it is in D is not known: 0 here)
function programme(p) {
    Car.program = p === 'S' || p === 'M' ? p : '';
    feed(IF.MD, 'dataDisplayGearbox', { displayProgramGearbox: Car.program ? Car.program + '_MINUS_PROGRAMM' : 0 });
}
// the limiter: state 0 off, 1 standby, 2 active; null: not said (a car without it). The display data says it (displayData);
// BMW's own symbol follows it on the panel under M Track
function limiter(state, assist, set) { Car.lim = state; Car.limAssist = assist !== false; Car.limSet = set === undefined ? 80 : set; }
setInterval(sendFast, 50);
setInterval(sendSlow, 500);

function bcPress() {
    // as the car: the stalk's BC bit goes down and up (read-only for the app), then the cluster's BC page changes
    feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0x40 });
    setTimeout(() => {
        feed(IF.LIGHT, 'IndicatorSteeringColumn', { operationColumnStalks: 0 });
        Car.bcSel++;
        if (!Car.lost.kombi) feed(IF.KIF, 'statusKombiSelection', { statusActivationInstrumentPackBC: Car.bcSel });
    }, 220);
}
let ccNext = 100;
function ccMessage() {
    Car.ccPopupUntil = Date.now() + 10000;     // the KOMBI shows its pop-up for a while (under the panel)
    // basicList's entries as the car sends them: { ccmId, activeState }, AKTIV until INAKTIV
    const id = ccNext++;
    Car.ccList = Car.ccList.concat([{ ccmId: id, activeState: 'AKTIV' }]);
    // the cluster's own name of the message (KombiInterface_2), as the car sends it
    const named = { cCIdentifer: id, cCShortName: 'Tyre pressure: check', cCColor: 'YELLOW' };
    feed(IF.KI2, 'ccList', { list: [named] });
    feed(IF.KI2, 'newCCMessage', named);
    feed(IF.CCM, 'basicList', Car.ccList);
    setTimeout(() => {
        Car.ccList = Car.ccList.filter((e) => e.ccmId !== id);
        feed(IF.CCM, 'basicList', Car.ccList.concat([{ ccmId: id, activeState: 'INAKTIV' }]));
    }, 20000);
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
    // a sample of a head unit's interface list, for Diagnostics > Car signals: the list's own form (types by reference,
    // a getter without an id for a setting), the names as the G21 has them, every type's content made up for the emulator
    const catalog = path.join(DATA, 'sample-interfaces.json');
    const g = { id: 1 }, n = { id: 32769 }, dt = (x) => 'de.example.Types.' + x, field = (ref, rs) => Object.assign({ dataRef: ref }, rs.indexOf('r') >= 0 ? { getter: g } : {}, rs.indexOf('s') >= 0 ? { notifier: n } : {});
    fs.writeFileSync(catalog, JSON.stringify({ interfaces: {
        'de.bmw.infotainment.vehicle.Vehicle2': { fields: { statusCarSpeed2: field(dt('Speed'), 'rs'), statusVehiclePartType: field('UInt8', 'r') } },
        'de.example.settings.SettingsDriverAssistanceFunctions': { fields: { settingSpeedLimitAssist: { dataRef: dt('Activity'), getter: { id: 0 }, notifier: n, setter: {} }, displayStatusSpeedLimitAssist: field(dt('Country'), 's') } },
        'de.example.driverassistanceapplications.TrafficSignDisplayControl': { fields: { displayForesight: field(dt('Foresight'), 's'), displaySpeedLimitAndNoPassingRestriction: field(dt('SpeedLimitAndNoPassing'), 's') } },
        'de.example.fasus.FASuS': { fields: { statusNextSpeedLimitRecognition: field(dt('Next'), 'rs'), statusSLITextMessage: field('Utf8D', 'rs') } },
        'de.example.dass.TrafficSignRecognition': { events: [{ name: 'TrafficSignRecognition', eventId: 32769, eventgroups: [1], outputs: [{ name: 'presentClassLimitSpeed', dataRef: 'UInt8', defaultValue: 255 }, { name: 'recognitionNoPassing', dataRef: 'UInt8', defaultValue: 15 }] }] },
        'de.example.navigation.adasng.CCP': { events: [{ name: 'effectiveSpeedLimit', eventId: 32779, outputs: [{ name: 'speedLimit', dataRef: 'UInt32' }] }] },
        [IF.DDS]: { fields: { functionalLibraryData: field(dt('DisplayData'), 'rs') } },
        'de.example.driverassistance.CruiseControl': { fields: { statusLimiterActive: field('Bool', 's'), statusSetSpeed: field('UInt16', 'rs') } },
    }, datatypes: {
        [dt('Speed')]: { type: 'struct', members: [{ name: 'speedVehicleCentreOfGravity', dataRef: 'UInt16' }] },
        [dt('Activity')]: { type: 'struct', members: [{ name: 'activity', dataRef: dt('Country') }] },
        [dt('Country')]: { type: 'enum', items: { SAMPLE_NOT_AVAILABLE: 0, SAMPLE_AVAILABLE: 1 } },
        [dt('Foresight')]: { type: 'struct', members: [{ name: 'signs', dataRef: dt('SignList') }] },
        [dt('SignList')]: { type: 'array', elementDataRef: dt('Next') },
        [dt('Next')]: { type: 'struct', members: [{ name: 'limit', dataRef: 'UInt8', defaultValue: 255 }, { name: 'distance', dataRef: 'UInt16' }] },
        [dt('SpeedLimitAndNoPassing')]: { type: 'struct', members: [{ name: 'sampleLimit', dataRef: dt('LimitValue') }, { name: 'sampleUnit', dataRef: dt('Unit') }, { name: 'sampleNoPassing', dataRef: dt('Country') }] },
        [dt('LimitValue')]: { type: 'typedef', dataRef: 'UInt8' },
        [dt('DisplayData')]: { type: 'struct', members: [{ name: 'currentGear', dataRef: 'UInt8' }, { name: 'ldmSym', dataRef: dt('LdmSym') }, { name: 'ldmSymColor', dataRef: dt('LdmColor') }, { name: 'statusLimiter', dataRef: dt('Status') }, { name: 'cruiseCtrlSpeedHUD', dataRef: 'UInt16' }] },
        [dt('LdmSym')]: { type: 'enum', items: { LDM_SYM_NONE: 0, LDM_SYM_SLD_ASSIST: 1 } }, [dt('LdmColor')]: { type: 'enum', items: { LDM_OFF: 0, LDM_ACTIVE: 1, LDM_PASSOVER: 2, LDM_STANDBY: 3, LDM_CRITICAL: 4 } }, [dt('Status')]: { type: 'enum', items: { STATUS_INACTIVE: 0, STATUS_ACTIVE: 1 } },
        [dt('Unit')]: { type: 'enum', items: { SAMPLE_KMH: 0, SAMPLE_MPH: 1 } },
    }, instanceIDs: { 'de.example.driverassistanceapplications.TrafficSignDisplayControl': { 1: 1 }, 'de.example.fasus.FASuS': { 1: 1 }, 'de.example.navigation.adasng.CCP': { Main_Instance: 7 },
        'de.example.dass.TrafficSignRecognition': { 1: 1 }, 'de.example.driverassistance.CruiseControl': { 1: 1 }, 'de.example.settings.SettingsDriverAssistanceFunctions': { 1: 1 } } }));
    const env = Object.assign({}, process.env, { MTRACK_CR_SOCKET: CR_SOCK, MTRACK_EMU_FEED: FEED_SOCK, MTRACK_SOMEIP_CATALOG: catalog });
    if (NO_CENTRE) {
        const b = spawn('python3', [path.join(ROOT, 'kit', 'tools', 'build.py'), APP_ID], { cwd: ROOT });
        b.on('error', (e) => log('could not run python3 to build the app (it needs Python 3): ' + e.message, 'error'));
        let out = '';
        b.stdout.on('data', (d) => { out += d; }); b.stderr.on('data', (d) => { out += d; });
        b.on('exit', (code) => {
            if (code) { log('build failed:\n' + out, 'error'); return; }
            log('built: ' + out.trim().split('\n').pop());
            child = fork(path.join(__dirname, 'run_app.js'), [path.join(ROOT, 'dist', APP_ID), DATA], { cwd: DATA, env, execPath: NODE, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
            child.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log(l)));
            child.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log(l, 'error')));
            child.on('exit', (c, s) => log('app exited (' + (s || c) + ')', 'error'));
            child.on('error', (e) => log('could not start the app with ' + NODE + ': ' + e.message, 'error'));
        });
    } else {
        child = spawn(process.execPath, [path.join(ROOT, 'kit', 'tools', 'emu.js'), APP_ID, '--port', String(CENTRE_PORT)], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('centre: ' + l)));
        child.stderr.on('data', (d) => String(d).split('\n').filter(Boolean).forEach((l) => log('centre: ' + l, 'error')));
        child.on('exit', (c, s) => log('centre-screen emulator exited (' + (s || c) + ')', 'error'));
        child.on('error', (e) => log('could not start the centre-screen emulator: ' + e.message, 'error'));
    }
}

/* ---------------- the page ---------------- */
const PAGE = path.join(__dirname, 'page');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
function body(req) { return new Promise((resolve) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } }); }); }

function killFile() { return path.join(NO_CENTRE ? DATA : path.join(ROOT, 'preview', 'emu', APP_ID), 'DISABLE'); }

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
    else if (a === 'outside') { const c = Number(m.value); if (c <= 3 && Car.outside > 3) Car.coldUntil = Date.now() + 20000; Car.outside = c; }
    else if (a === 'tyreLow') Car.tyreLow = !!m.value;
    else if (a === 'program') programme(m.value);
    else if (a === 'lane') Car.lane = !!m.value;        // BMW's lane symbol, at the top left under the panel
    else if (a === 'noSign') Car.sign = !m.value;       // BMW recognizes no speed limit: no sign under the panel
    else if (a === 'limit') speedLimit(m.value, m.more);
    else if (a === 'acc') { Car.acc = Number(m.value) || 0; Car.accCar = m.car !== false; Car.accBars = m.bars === undefined ? 1 : m.bars; Car.accSet = m.set === undefined ? 90 : m.set; }
    else if (a === 'lim') limiter(m.value === null ? null : Number(m.value), m.assist, m.set);
    // what stands open: true the driver's door, or 'FL RR'; gone: BMW has taken its picture of the car away again (true), or its bar too ('bar'), or has its seat-belt overview as the bar ('belts')
    else if (a === 'door') { Car.door = m.value === true ? 'FL' : m.value || ''; Car.doorGone = m.gone === 'belts' ? 3 : m.gone === 'bar' ? 2 : m.gone ? 1 : 0; doors(); }
    else if (a === 'lose') {
        Car.lost[m.value] = !!m.on;
        // the signal back: notified again at once (as a provider that returns), whether or not the value changed
        if (!m.on) delete lastFast[m.value];
        const lf = { rpm: [IF.CDS, 'statusEngineSpeed2'], speed: [IF.V2, 'statusCarSpeed2'], mode: [IF.FES, 'statusFESVehicleDynamicSwitchHMI'], kombi: [IF.KIF] }[m.value];
        if (lf && m.on) feedClients.forEach((s) => s.write(JSON.stringify({ iface: lf[0], field: lf[1], available: false }) + '\n'));
    } else if (a === 'engine') Car.engineType = m.value === 'petrol' ? 'OTTO_B48' : 'DIESEL_B47';
    else if (a === 'fault') cr.fault(m.value, !!m.on);
    else if (a === 'anims') cr.playAnims = !!m.on;
    else if (a === 'kill') {
        const f = killFile();
        if (m.on) fs.writeFileSync(f, 'emulator kill switch\n'); else { try { fs.unlinkSync(f); } catch (e) { /* none */ } }
    } else if (a === 'app') {
        // the app's own actions, as its centre-screen buttons would (demo, restore, test pattern, settings)
        if (m.value && m.value.do === 'stall') aliveLow = 1;
        feedClients.forEach((s) => s.write(JSON.stringify({ ui: m.value }) + '\n'));
    }
    log('control: ' + JSON.stringify(m));
}

const streams = new Set();
let lastPush = '', aliveLow = 1;      // the lowest the theme's watchdog value was since the app was last told to stand still
setInterval(() => {
    if (!streams.size) return;
    const snap = cr.snapshot();
    snap.clients.forEach((c) => c.layers.forEach((l) => { if (l.visible && l.links.u_alive) aliveLow = Math.min(aliveLow, Number(l.links.u_alive[0])); }));
    const msg = JSON.stringify({ t: 'scene', scene: snap, car: { scenario: Car.scenario, mode: Car.mode, at: Car.at, dayNight: Car.dayNight, lost: Car.lost, cold: Car.cold,
        tyreLow: !!Car.tyreLow, outside: Car.outside, coldBar: Date.now() < Car.coldUntil, sign: Car.sign !== false, limit: Car.limit || 90, lim: Car.lim, limAssist: Car.limAssist, acc: Car.acc, program: Car.program, lane: Car.lane, door: Car.door || '', doorGone: Car.doorGone || 0, kill: fs.existsSync(killFile()), anims: cr.playAnims !== false, aliveLow, ccShown: Date.now() < (Car.ccPopupUntil || 0),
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
    if (req.method === 'POST' && u.pathname === '/refusal') {
        const m = await body(req);
        cr.pageRefusal(Number(m.c), Number(m.r), String(m.op || 'layer'), m.reason);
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
