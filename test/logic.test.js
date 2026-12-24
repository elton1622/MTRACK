'use strict';
const assert = require('assert');
const A = '../apps/markwwd_mtrack/';
const D = require(A + 'mt_decode');
const R = require(A + 'mt_rpm');
const M = require(A + 'mt_modes');
const F = require(A + 'mt_format');
const { Glide, GLIDE, FEEL, Lead, SignPop, POP } = require(A + 'mt_smooth');
const { Frost, FROST } = require(A + 'mt_frost');
const { DieselSim } = require(A + 'mt_sim');
const C = require(A + 'mt_config');

const settings = (o) => (k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

module.exports = {
    'rpm and speed scale, invalid is null'() {
        assert.strictEqual(D.rpm({ actualValueRPMEngineCrankshaft: 3200 }), 800);
        assert.strictEqual(D.rpm({ actualValueRPMEngineCrankshaft: 0 }), 0);           // engine off: valid 0
        assert.strictEqual(D.rpm({ actualValueRPMEngineCrankshaft: 65535 }), null);
        assert.strictEqual(D.rpm({}), null);
        assert.strictEqual(D.rpm(null), null);
        assert.strictEqual(D.speed({ speedVehicleCentreOfGravity: 6400 }), 100);
        assert.strictEqual(D.speed({ speedVehicleCentreOfGravity: 65535 }), null);
        assert.strictEqual(D.speed({ speedVehicleCentreOfGravity: -1 }), null);
    },
    'temperatures: x1 - 48, 255 invalid'() {
        assert.deepStrictEqual(D.engineTemps({ temperatureEngineDrive: 138, temperatureEngineOilDrive: 255 }), { coolant: 90, oil: null });
        assert.deepStrictEqual(D.engineTemps(undefined), { coolant: null, oil: null });
        assert.strictEqual(D.ambient({ temperatureExterior: 89 }), 4.5);
        assert.strictEqual(D.ambient({ temperatureExterior: 255 }), null);
    },
    'gearbox: names and numbers'() {
        assert.deepStrictEqual(D.gearbox({ statusActualGearDrive: 'G4', statusActualStageDrive: 'D' }), { stage: 'D', gear: 4 });
        assert.deepStrictEqual(D.gearbox({ statusActualGearDrive: 6, statusActualStageDrive: 4 }), { stage: 'D', gear: 4 });
        assert.deepStrictEqual(D.gearbox({ statusActualGearDrive: 'R', statusActualStageDrive: 'R' }), { stage: 'R', gear: -1 });
        assert.deepStrictEqual(D.gearbox({ statusActualGearDrive: 'N_OR_P', statusActualStageDrive: 1 }), { stage: 'P', gear: 0 });
        assert.deepStrictEqual(D.gearbox({ statusActualGearDrive: 'SIGNAL_UNGUELTIG' }), { stage: null, gear: null });
        assert.deepStrictEqual(D.gearSelection({ statusGearSelectionDrive: 7 }), { stage: 'D', gear: 3 });
        assert.strictEqual(D.gearSelection({ statusGearSelectionDrive: 0 }), null);
        assert.deepStrictEqual(D.gearSelection({ statusGearSelectionDrive: '_4' }), { stage: 'D', gear: 4 });   // D4 by name
        assert.deepStrictEqual(D.gearSelection({ statusGearSelectionDrive: 'P' }), { stage: 'P', gear: 0 });
    },
    'drive modes to slots'() {
        const m = (v) => D.driveMode({ actualValueModeDrivingExperience: v });
        assert.strictEqual(m(1), 'sport');
        assert.strictEqual(m(2), 'sportplus');
        assert.strictEqual(m(3), 'sportind');
        assert.strictEqual(m(4), 'comfort');
        assert.strictEqual(m(5), 'comfortplus');
        assert.strictEqual(m('COMFORT_PLUS'), 'comfortplus');
        assert.strictEqual(m('5'), 'comfortplus');
        assert.strictEqual(m(6), 'comfort');
        assert.strictEqual(m('PHEV_HYBRID_COMFORT'), 'comfort');
        assert.strictEqual(m(7), 'ecopro');
        assert.strictEqual(m(9), 'ecopro');
        assert.strictEqual(m(10), 'adaptive');
        assert.strictEqual(m('SPORT_EXPERT'), 'sportplus');
        assert.strictEqual(m('ECO_PRO_EFFICIENT'), 'ecopro');
        assert.strictEqual(m('PHEV_SPORT_PLUS'), 'sportplus');
        assert.strictEqual(m('8'), 'ecopro');
        assert.strictEqual(m(0), null);
        assert.strictEqual(m(63), null);
        assert.strictEqual(m(undefined), null);
        const raw = (v) => D.driveModeRaw({ actualValueModeDrivingExperience: v });
        // the gearbox programme: by number or name, nothing else taken for S or M
        const pg = (v) => D.program({ displayProgramGearbox: v });
        assert.deepStrictEqual(['S_MINUS_PROGRAMM', 1, '1', 'DS_PROGRAMM', 's', 'M_MINUS_PROGRAMM', 2, 'M'].map(pg), ['S', 'S', 'S', 'S', 'S', 'M', 'M', 'M']);
        assert.deepStrictEqual([0, 3, 15, 'D_PROGRAMM', 'D', 'SIGNAL_UNGUELTIG', 'MAX', 'KEINE_ANZEIGE', null, undefined, { a: 1 }].map(pg), new Array(11).fill(null));
        assert.deepStrictEqual([D.program(null), D.programRaw({ displayProgramGearbox: 'S_MINUS_PROGRAMM' }), D.programRaw({ displayProgramGearbox: 0 }), D.programRaw(null)], [null, 'S_MINUS_PROGRAMM', '0', null]);
        assert.deepStrictEqual([raw(5), raw('COMFORT_PLUS'), raw(null), D.driveModeRaw(null), raw({ value: 12 })], ['5', 'COMFORT_PLUS', null, null, '{"value":12}']);
    },
    'engine type, tank, BC'() {
        assert.strictEqual(D.engineType({ typeEngine: 'DIESEL_B47' }), 'diesel');
        assert.strictEqual(D.engineType({ typeEngine: 6 }), 'diesel');
        assert.strictEqual(D.engineType({ typeEngine: 4 }), 'petrol');
        assert.strictEqual(D.engineType({ typeEngine: 'OTTO_B48' }), 'petrol');
        assert.strictEqual(D.engineType({ typeEngine: 'HYBRIDMOTOR' }), 'petrol');
        assert.strictEqual(D.engineType({ typeEngine: 2 }), null);     // not a known type: the profile stays
        assert.strictEqual(D.engineType({ typeEngine: 15 }), null);    // invalid
        assert.strictEqual(D.engineType({ typeEngine: 0 }), null);     // no information
        assert.strictEqual(D.engineType({}), null);
        assert.deepStrictEqual(D.tank({ fluidLevelFuelTank: 38, range: 4095 }), { fuelL: 38, rangeKm: null, odoKm: null });
        assert.strictEqual(D.tank({ fluidLevelFuelTank: 38, range: 600, mileageKilometre: 58577 }).odoKm, 58577);
        assert.strictEqual(D.tank({ mileageKilometre: 16777215 }).odoKm, null);
        // TPMS: x0.1 in the car's unit (an inflated tyre says which: bar, psi or kPa), temperatures + 40, invalid -> null
        const tp = D.tyrePressures({ actualValuePressureTyreFLH: 26, actualValuePressureTyreFRH: 12, actualValuePressureTyreRLH: 65535, actualValuePressureTyreRRH: 2500 }, 'actualValuePressureTyre');
        assert.deepStrictEqual([tp.FL, tp.FR, tp.RL, tp.RR, tp.psi, tp.unit], [2.6, 1.2, null, null, false, 'bar']);
        const ps = D.tyrePressures({ actualValuePressureTyreFLH: 330 }, 'actualValuePressureTyre');
        assert.ok(ps.psi && ps.unit === 'psi' && Math.abs(ps.FL - 2.275) < 0.01 && ps.FR === null);
        const kp = D.tyrePressures({ actualValuePressureTyreFLH: 2500, actualValuePressureTyreFRH: 500 }, 'actualValuePressureTyre');
        assert.deepStrictEqual([kp.FL, kp.FR, kp.unit], [2.5, 0.5, 'kpa']);      // a low tyre reads once the unit is known
        // a low value alone does not say its unit: nothing until one does, then the unit holds (a flat tyre reads as one)
        assert.strictEqual(D.tyrePressures({ actualValuePressureTyreFLH: 8 }, 'actualValuePressureTyre').FL, null);
        assert.strictEqual(D.tyrePressures({ actualValuePressureTyreFLH: 8 }, 'actualValuePressureTyre', 'bar').FL, 0.8);
        assert.ok(Math.abs(D.tyrePressures({ actualValuePressureTyreFLH: 80 }, 'actualValuePressureTyre', 'psi').FL - 0.552) < 0.01);
        assert.deepStrictEqual(D.tyreTemps({ actualValueTemperatureTyreFLH: 67, actualValueTemperatureTyreFRH: 65535 }, false), { FL: 27, FR: null, RL: null, RR: null });
        assert.ok(Math.abs(D.tyreTemps({ actualValueTemperatureTyreFLH: 120 }, true).FL - 26.67) < 0.01);   // 80 F
        assert.strictEqual(D.anyCorner(D.tyreTemps({}, false)), false);
        const bc = D.bcAverage({ consumptionAverage1BC1: 59, statusUnitOfMeasurementConsumptionBC: 1, speedAverage1BC1: 470 });
        assert.ok(Math.abs(bc.consumption - 5.9) < 1e-9 && Math.abs(bc.avgSpeed - 47) < 1e-9);
        assert.strictEqual(D.bcAverage({ consumptionAverage1BC1: 59, statusUnitOfMeasurementConsumptionBC: 7 }).consumption, null);
        assert.strictEqual(D.bcAverage({ consumptionAverage1BC1: 4095, consumptionAverage2BC2: 62, statusUnitOfMeasurementConsumptionBC: 1 }).consumption, null, 'no other trip\'s average for a missing one');
        assert.ok(Math.abs(D.toL100(40, 3) - 5.88) < 0.01);                                  // 40 mpg US
        assert.ok(Math.abs(D.bcAverage({ speedAverage1BC1: 300, statusUnitOfMeasurementSpeedBC: 2 }).avgSpeed - 48.28) < 0.01);       // mph by number
        assert.ok(Math.abs(D.bcAverage({ speedAverage1BC1: 300, statusUnitOfMeasurementSpeedBC: 'MPH__MLS' }).avgSpeed - 48.28) < 0.01);
        assert.deepStrictEqual(D.bcTravel({ wayPassed: 23, rideDurationHours: 1, rideDurationMinutes: 5 }), { tripKm: 23, tripMin: 65 });
        assert.deepStrictEqual(D.clock({ displayHour: 7, displayMinute: 5 }), { h: 7, m: 5, s: 0 });
        assert.deepStrictEqual(D.clock({ displayHour: 7, displayMinute: 5, displaySecond: 30, statusDisplayClockTimeDate: 1 }), { h: 7, m: 5, s: 30 });
        assert.strictEqual(D.clock({ displayHour: 7, displayMinute: 5, statusDisplayClockTimeDate: 2 }), null);   // the cluster shows --:--
        assert.strictEqual(D.clock({ displayHour: 7, displayMinute: 5, statusDisplayClockTimeDate: 15 }), null);
        assert.strictEqual(D.clock({ displayHour: 25, displayMinute: 5 }), null);
    },
    'Check Control list counts, day / night'() {
        assert.strictEqual(D.ccCount([]), 0);
        assert.strictEqual(D.ccCount([{ id: 1 }, { id: 2 }]), 2);
        assert.strictEqual(D.ccCount({ list: [{ id: 3 }] }), 1);
        assert.strictEqual(D.ccCount('x'), null);
        // entries as BMW's apps read them: { ccmId, activeState }, wherever they sit
        assert.deepStrictEqual(D.ccEntries([{ ccmId: 7, activeState: 'AKTIV' }, { ccmId: 9, activeState: 'INAKTIV' }]), [{ id: '7', active: true }, { id: '9', active: false }]);
        assert.deepStrictEqual(D.ccEntries({ list: [{ ccmId: 3, activeState: 0 }] }), [{ id: '3', active: true }]);
        assert.deepStrictEqual(D.ccEntries([]), []);
        assert.deepStrictEqual(D.ccEntries({ list: [] }), []);
        assert.strictEqual(D.ccEntries([{ id: 1 }]), null);           // another shape: counted by ccCount
        assert.strictEqual(D.dayNight({ dayNightChangeOver: 'NACHT' }), 'night');
        assert.strictEqual(D.dayNight({ dayNightChangeOver: 'TAG' }), 'day');
        assert.strictEqual(D.dayNight({ dayNightChangeOver: 2 }), 'night');
        assert.strictEqual(D.dayNight({ dayNightChangeOver: 1 }), 'day');
        assert.strictEqual(D.dayNight({ dayNightChangeOver: 'KEINE_AENDERUNG' }), null);   // no change: kept by the engine
        assert.strictEqual(D.dayNight({}), null);
    },
    'doors and the Check Control messages\' names as the car sends them'() {
        const closed = { statusDoorSwitchDRD: 'TUERKONTAKT_GESCHLOSSEN', statusDoorSwitchPSD: 0, statusDoorSwitchDRDR: 'TUERKONTAKT_GESCHLOSSEN', statusDoorSwitchPSDR: 0 };
        const none = { FL: false, FR: false, RL: false, RR: false };
        assert.deepStrictEqual(D.doors(closed), none);
        assert.strictEqual(D.doorMask(D.doors(closed)), 0);
        const open = D.doors(Object.assign({}, closed, { statusDoorSwitchDRD: 'TUERKONTAKT_OFFEN', statusDoorSwitchPSDR: 1 }));
        assert.deepStrictEqual(open, Object.assign({}, none, { FL: true, RR: true }));
        assert.strictEqual(D.doorMask(open), 1 + 8);
        assert.strictEqual(D.doorMask(D.doors({ statusDoorSwitchPSD: 'OFFEN', statusDoorSwitchDRDR: 'OPEN' })), 2 + 4);
        assert.strictEqual(D.doors({ somethingElse: 1 }), null);          // no switch in it: nothing known, nothing shown
        assert.strictEqual(D.doors(null), null);
        assert.strictEqual(D.doorMask(null), 0);
        assert.deepStrictEqual([D.ccId({ cCIdentifer: 41, cCShortName: 'x' }), D.ccId({ msg: { cCIdentifier: 7 } }), D.ccId({ ccmId: 3 }), D.ccId({ a: 1 }), D.ccId(null)], ['41', '7', '3', null, null]);
        // KombiInterface_2: the names sit under cCIdentifer (sic) or cCIdentifier, cCShortName or cCName, wherever
        assert.deepStrictEqual(D.ccNames({ list: [{ cCIdentifer: 41, cCShortName: ' Tyre pressure ', cCColor: 'YELLOW' }, { cCIdentifier: 7, cCName: 'Oil', cCColor: 1 }] }),
            [{ id: '41', name: 'Tyre pressure', color: 'YELLOW' }, { id: '7', name: 'Oil', color: 1 }]);
        assert.deepStrictEqual(D.ccNames({ cCIdentifer: 3, cCShortName: 'x' }), [{ id: '3', name: 'x', color: undefined }]);
        assert.deepStrictEqual(D.ccNames({ cCIdentifer: 3, cCShortName: '  ' }), []);
        assert.deepStrictEqual(D.ccNames([]), []);
        assert.deepStrictEqual(D.ccNames('x'), []);
        assert.ok(D.ccRed('RED') && D.ccRed(1) && D.ccRed('CC_ROT') && !D.ccRed('YELLOW') && !D.ccRed(undefined) && !D.ccRed(2));
    },
    'the car-signal finder: speed-limit and limiter names from the unit\'s interface list, nothing else'() {
        const P = require(A + 'mt_probe'), fs = require('fs'), os = require('os'), path = require('path');
        const f = path.join(os.tmpdir(), 'mt-cat-' + process.pid + '.json');
        fs.writeFileSync(f, JSON.stringify({ interfaces: {
            'de.bmw.infotainment.vehicle.Vehicle2': { fields: { statusCarSpeed2: { getter: 1, notifier: 1 }, statusSpeedLimitInfo: { getter: 1, notifier: 1 }, statusSLIDisplay: { notifier: 1 }, statusSlip: { getter: 1 } } },
            'de.bmw.infotainment.driverassistance.SpeedLimitAssist': { fields: { statusActive: { notifier: 1 } }, methods: [{ name: 'setSomething' }] },
            'de.bmw.x.Other': { fields: { statusSignalQuality: { getter: 1 }, statusCruiseControl: { getter: 1, notifier: 1 }, statusDesignTheme: { getter: 1 }, statusTrafficSigns: { getter: 1 }, statusACCState: { notifier: 1 }, statusAccess: { getter: 1 } } },
        }, instanceIDs: {} }));
        const r = P.find(f);
        fs.unlinkSync(f);
        assert.strictEqual(r.ok, true);
        assert.strictEqual(r.interfaces, 3);
        const names = r.hits.map((h) => h.name);
        assert.deepStrictEqual(names.slice().sort(), ['setSomething', 'statusACCState', 'statusActive', 'statusCruiseControl', 'statusSLIDisplay', 'statusSpeedLimitInfo', 'statusTrafficSigns']);
        assert.ok(r.hits.slice(0, 5).every((h) => h.strong) && !r.hits[5].strong, 'the outright names first');
        assert.strictEqual(r.hits.filter((h) => h.name === 'statusSpeedLimitInfo')[0].access, 'rs');
        assert.ok(P.lines(r)[0].indexOf('SpeedLimitAssist') > 0);
        // no list (a PC, or a unit that keeps it elsewhere): said so, nothing thrown
        const none = P.find(path.join(os.tmpdir(), 'no-such-list.json'));
        assert.strictEqual(none.ok, false);
        assert.ok(/cannot be read/.test(none.error) && none.hits.length === 0);
    },
    async 'the car\'s speed-limit signals: which providers this car has, kept across restarts; one that floods is closed'() {
        const P = require(A + 'mt_probe'), fs = require('fs');
        const file = require('path').join(require('os').tmpdir(), 'mt-prov-' + process.pid + '.json');
        const subs = {}, targets = [
            { iface: 'de.x.TrafficSignDisplayControl', instance: '1', others: [], fields: { displaySpeedLimitAndNoPassingRestriction: 's' }, events: [] },
            { iface: 'de.x.FASuS', instance: '1', others: ['2'], fields: { statusSLITextMessage: 'rs' }, events: [] },
            { iface: 'de.x.SpeedAcceleration', instance: '1', others: [], fields: { LateralAcceleration: 's' }, events: [] }];
        const signals = { watch: (iface, i, h) => { subs[iface] = { available: iface !== 'de.x.FASuS', h, closed: false, shutdown() { this.over = true; } }; return Promise.resolve(subs[iface]); } };
        let now = 1e6;
        let live = new P.Live({ signals, targets, log: null, file, clock: () => '17:02:11', now: () => now });
        assert.ok(live.lines(150).every((l) => /\(not asked yet\)$/.test(l)));
        await live.start();
        const send = (n) => { for (let i = 0; i < n; i++) { subs['de.x.SpeedAcceleration'].h.LateralAcceleration({ a: i }); subs['de.x.TrafficSignDisplayControl'].h.displaySpeedLimitAndNoPassingRestriction({ n: i }); } };
        now += 2000; send(45); live._look();
        assert.ok(!subs['de.x.SpeedAcceleration'].over, 'once is not enough');
        now += 40; send(9); live._look();                     // the timer late, the next one right behind it
        now += 1960; send(36); live._look();
        assert.strictEqual(subs['de.x.SpeedAcceleration'].over, true, 'closed: it sends 22 a second, twice running, and is no source of the sign');
        assert.ok(!subs['de.x.TrafficSignDisplayControl'].over, 'one the sign may come from stays');
        subs['de.x.SpeedAcceleration'].h.LateralAcceleration({ a: 'late' });
        const lines = live.lines(150);
        assert.ok(/^SpeedAcceleration\.LateralAcceleration {2}x90 {2}\(closed: 2\d a second\)$/.test(lines[2]), lines[2]);
        assert.ok(/^FASuS\.statusSLITextMessage {2}x0 {2}\(not on this car so far\)$/.test(lines[1]), lines[1]);
        assert.deepStrictEqual(live.providers(150), ['# On this car now: TrafficSignDisplayControl, SpeedAcceleration', '# Never seen on this car: FASuS (instance 1; also 2)']);
        subs['de.x.TrafficSignDisplayControl'].available = false;
        assert.deepStrictEqual(live.providers(150)[1], '# Seen before: TrafficSignDisplayControl 17:02:11');
        live.scale = live.sign.scale = 'class';
        live.dirty = true;
        live.stop();
        live = new P.Live({ signals, targets, log: null, file });
        assert.deepStrictEqual([live.up['de.x.TrafficSignDisplayControl'], live.up['de.x.FASuS'], live.sign.scale], ['17:02:11', undefined, 'class'], 'kept across a restart');
        fs.unlinkSync(file);
    },
    'the speed limit of BMW\'s display: read as the G21\'s list defines it, plain limits only, its scale settled by a sign that can only mean one'() {
        const { Sign, display, recognition, scaleOf, flashOff } = require(A + 'mt_sign');
        const D8 = (n, more) => Object.assign({ invalidFlag: 0, displaySymbolStyle: 'ECE', displayNoPassingRestriction: 'KEIN_UEBERHOLVERBOT_ERKANNT', displayRemainingDistanceNoPassingRestriction: 0,
            displaySpeedLimitSupplemental: 'KEIN_ZUSATZZEICHEN', displaySpeedLimitUnit: 'KM_H', displaySpeedLimit: n, displaySpeedLimitWarning: 'SLI_WARNUNG_NICHT_ANGEFORDERT' }, more || {});
        const byNumber = { invalidFlag: 0, displaySymbolStyle: 0, displayNoPassingRestriction: 0, displaySpeedLimitSupplemental: 0, displaySpeedLimitUnit: 0, displaySpeedLimit: 18, displaySpeedLimitWarning: 2 };
        assert.deepStrictEqual([display(D8(18)).raw, display(byNumber).raw, display(byNumber).warn, display({ value: D8(18) }).raw], [18, 18, 2, 18], 'enums by name or number');
        [{ invalidFlag: 1 }, { invalidFlag: undefined }, { displaySymbolStyle: 'ECE_UNSURE' }, { displaySymbolStyle: 'US' }, { displaySpeedLimitUnit: 'MPH' }, { displaySpeedLimitUnit: 'NICHT_VERFUEGBAR' }, { displaySpeedLimitSupplemental: 'REGEN' },
            { displaySpeedLimitSupplemental: 'ANHAENGER' }, { displayNoPassingRestriction: 'UEBERHOLVERBOT_PKW' }, { displaySpeedLimit: 0 }, { displaySpeedLimit: 255 }, { displaySpeedLimit: '50' }]
            .forEach((m) => { const x = display(D8(18, m)); assert.ok(x.raw === 0 && x.why, JSON.stringify(m)); });
        [null, 5, 'x', {}, { other: 1 }].forEach((x) => assert.strictEqual(display(x).raw, 0));
        // a class: x 5 km/h, as FASuS names them (_50 = 10, _90 = 18)
        const T = (c, more) => Object.assign({ presentWithdrawalLimitSpeed: 1, recognitionNoPassing: 0, nextClassLimitSpeed: 255, presentClassLimitSpeed: c, countryCodingTrafficSign: 0, unitOfMeasurementSpeedLimit: 0, displaySupplementalSign: 0, controlSLIWarning: 0 }, more || {});
        assert.deepStrictEqual([10, 18, 26].map((c) => recognition(T(c)).raw), [50, 90, 130]);
        // no sign at all, said outright: M Track may close BMW's window; not for a sign it cannot draw
        assert.strictEqual(recognition(T(255)).none, true);
        assert.strictEqual(recognition(T(255, { recognitionNoPassing: 15, displaySupplementalSign: 15, presentWithdrawalLimitSpeed: 3 })).none, true);
        [T(0), T(255, { recognitionNoPassing: 1 }), T(255, { displaySupplementalSign: 2 }), T(18, { displaySupplementalSign: 2 }), {}].forEach((v) => assert.strictEqual(recognition(v).none, false, JSON.stringify(v)));
        [{ presentClassLimitSpeed: 0 }, { presentClassLimitSpeed: 255 }, { presentClassLimitSpeed: 254 }, { presentClassLimitSpeed: 29 }, { presentWithdrawalLimitSpeed: 2 }, { presentWithdrawalLimitSpeed: 3 }, { unitOfMeasurementSpeedLimit: 1 },
            { countryCodingTrafficSign: 15 }, { displaySupplementalSign: 15 }, { displaySupplementalSign: 2 }, { recognitionNoPassing: 1 }].forEach((m) => assert.strictEqual(recognition(T(18, m)).raw, 0, JSON.stringify(m)));
        assert.deepStrictEqual([255, 254, 0, 18].map((n) => display(D8(n)).none), [true, true, false, false]);
        [{ invalidFlag: 1 }, { displaySpeedLimitSupplemental: 'REGEN' }, { displayNoPassingRestriction: 'UEBERHOLVERBOT_PKW' }].forEach((m) => assert.strictEqual(display(D8(255, m)).none, false, JSON.stringify(m)));
        // which figure settles how displaySpeedLimit counts
        assert.deepStrictEqual([5, 10, 25, 30, 8, 18, 26, 50, 90, 130, 33].map(scaleOf), [null, null, null, null, 'class', 'class', 'class', 'kmh', 'kmh', 'kmh', null]);
        const up = { display: true, recognition: true };
        let s = new Sign({}), t = 1e6;
        const say = (n, more) => { t += 30000; s.feed('display', D8(n, more), t); return s.read(t + 100, up).limit; };
        assert.deepStrictEqual([say(10), say(20), say(18), say(10), say(20)], [0, 0, 90, 50, 100]);
        assert.strictEqual(s.scale, 'class');
        assert.deepStrictEqual([say(90), say(18)], [0, 0], 'a value that says otherwise: nothing drawn from it any more');
        s = new Sign({});
        assert.deepStrictEqual([say(30), say(50), say(30)], [0, 50, 30]);
        // "no sign" is passed on while it holds, and not against a sign the camera reports
        s = new Sign({}); say(255);
        assert.deepStrictEqual([s.read(t + 100, up).none, s.read(t + 100, { display: false }).none], [true, undefined]);
        for (let i = 0; i < 8; i++) { t += 1000; s.feed('recognition', T(18, { displaySupplementalSign: 2 }), t); }
        assert.strictEqual(s.read(t + 10, up).none, undefined);
        for (let i = 0; i < 8; i++) { t += 1000; s.feed('recognition', T(255), t); }
        assert.deepStrictEqual([s.read(t + 10, up).none, s.read(t + 10, { recognition: true }).none], [true, true]);
        s = new Sign({ scale: 'class' });
        assert.strictEqual(say(10), 50, 'known from an earlier drive');
        assert.strictEqual(s.read(t + 3600000, up).limit, 50, 'sent only when it changes: holds while the provider is there');
        assert.strictEqual(s.read(t + 100, { display: false }).limit, 0);
        s.gone('display');
        assert.strictEqual(s.read(t + 100, up).limit, 0, 'a provider that went away: a new value first');
        // a burst of changes is no repeating sender; one that repeats the same value and then stops is over after 3 s
        for (let i = 0; i < 12; i++) { t += 200; s.feed('display', D8(18, { displayRemainingDistanceNoPassingRestriction: i }), t); }
        assert.strictEqual(s.read(t + 60000, up).limit, 90);
        for (let i = 0; i < 12; i++) { t += 500; s.feed('display', D8(18), t); }
        assert.deepStrictEqual([s.read(t + 2500, up).limit, s.read(t + 3500, up).limit], [90, 0]);
        // read and notified at the same moment: one message
        s = new Sign({ scale: 'class' }); t += 1e5;
        for (let i = 0; i < 9; i++) s.feed('display', D8(18), t + i);
        assert.strictEqual(s.read(t + 60000, up).limit, 90);
        // the recognition is an event: used while it keeps coming; it settles the scale, and must agree
        s = new Sign({}); t += 1e6;
        s.feed('recognition', T(10), t); assert.strictEqual(s.read(t + 10, up).limit, 0, 'one alone is not enough');
        for (let i = 0; i < 6; i++) { t += 1000; s.feed('recognition', T(10), t); }
        assert.strictEqual(s.read(t + 10, up).limit, 50);
        s.feed('display', D8(10), t); assert.deepStrictEqual([s.read(t + 10, up).limit, s.scale], [50, 'class']);
        s.feed('display', D8(18), t + 20); assert.ok(s.read(t + 30, up).limit === 0 && /differ/.test(s.read(t + 30, up).why));
        assert.strictEqual(s.read(t - 5, up).limit, 0, 'a clock that went back');
        assert.deepStrictEqual([0, 1, 2].map((w) => [100, 350, 800].map((x) => flashOff(w, x))), [[false, false, false], [false, false, true], [false, true, true]]);
    },
    'the limiter\'s state: off, standby and active as the G21\'s list names them, never guessed, over when it stops'() {
        const { Limiter, limiter, bare } = require(A + 'mt_sign');
        const val = (more, sld) => Object.assign({ length: 12, counter: 3, dataID: 7, cRC: 99, invalidFlag: 0, activeFuncLongitudinal: 'KEINE_LAENGSDYNAMIKFUNKTION_AKTIV',
            dispSLD: Object.assign({ dispLIMStatus: 'LIM_WARNING_OFF', dispSLDStatus: 'SLD_STANDBY' }, sld || {}), valueRequestedSpeed: 80, StatusSLA: 'SLA_AKTIV_MANUELL' }, more || {});
        const says = (v) => { const r = limiter(v); return [r.known, r.state, r.assist, r.warn]; };
        assert.deepStrictEqual(says(val()), [true, 1, true, false]);
        assert.deepStrictEqual(says(val({}, { dispSLDStatus: 'SLD_ACTIVE', dispLIMStatus: 'LIM_WARNING' })), [true, 2, true, true]);
        assert.deepStrictEqual(says(val({ StatusSLA: 'SLA_NICHT_AKTIV' }, { dispSLDStatus: 'SLD_OFF' })), [true, 0, false, false]);
        // numbers as well as names, and one level down (an event's outputs)
        assert.deepStrictEqual(says({ out: val({ StatusSLA: 2 }, { dispSLDStatus: 2, dispLIMStatus: 0 }) }), [true, 2, true, false]);
        // anything else is not known, and says why
        [val({ invalidFlag: 1 }), val({}, { dispSLDStatus: 'SLD_NEW' }), val({}, { dispSLDStatus: 3 }), { dispSLD: null }, null, 5, 'x', {}].forEach((v) => {
            assert.deepStrictEqual(says(v), [false, 0, false, false]);
            assert.ok(limiter(v).why);
        });
        // the speed it is set to: only what BMW's display shows as one, only the limiter's, only a number it can be set to
        const DR = (s) => ({ dispRequestedSpeed: { dispRequestedSpeedStatus: s, triggerVariableDisplayOfRequestedSpeed: false, unitOfRequestedSpeedValue: false } });
        const set = (more) => limiter(val(more)).set;
        assert.deepStrictEqual([set(), set(DR('DISP_OF_REQUESTED_SPEED_STANDBY')), set(DR('DISP_OF_REQUESTED_SPEED_ACTIVE')), set(DR(1)), set(DR(2))], [80, 80, 80, 80, 80]);
        assert.deepStrictEqual([set(DR('NO_DISP_OF_REQUESTED_SPEED')), set(DR(0)), set(DR('OTHER'))], [0, 0, 0]);
        assert.deepStrictEqual([set({ activeFuncLongitudinal: 'SLD_AKTIV' }), set({ activeFuncLongitudinal: 'XCC_AKTIV' }), set({ activeFuncLongitudinal: 1 }), set({ activeFuncLongitudinal: 'HDC_AKTIV' })], [80, 0, 0, 0]);
        [0, 9, 301, 800, 65535, 80.5, -80, '80', null, undefined, NaN].forEach((x) => assert.strictEqual(set({ valueRequestedSpeed: x }), 0, String(x)));
        assert.strictEqual(limiter(val({ invalidFlag: 1 })).set, 0);
        assert.ok(/valueRequestedSpeed 800 \(DISP_OF_REQUESTED_SPEED_ACTIVE\)/.test(limiter(val(Object.assign({ valueRequestedSpeed: 800 }, DR('DISP_OF_REQUESTED_SPEED_ACTIVE')))).why), 'Diagnostics shows the number as sent');
        // held while its provider is there, when it is sent only on a change
        let l = new Limiter();
        assert.strictEqual(l.read(0, true).known, false, 'nothing sent yet');
        l.feed(val(), 1000);
        assert.strictEqual(l.read(1000 + 3600e3, true).state, 1);
        assert.strictEqual(l.read(1001, false).known, false, 'its provider away');
        assert.strictEqual(l.read(999, true).known, false, 'a clock that jumped back');
        // sent again and again (only the counter and checksum differ): over 3 s after that stops
        l = new Limiter();
        for (let k = 0; k <= 10; k++) l.feed(val({ counter: k, cRC: 1000 - k }), k * 200);
        assert.strictEqual(l.read(2000 + 2900, true).known, true);
        assert.strictEqual(l.read(2000 + 3100, true).known, false);
        l.feed(val(), 9000); assert.strictEqual(l.read(9001, true).known, true, 'and there again');
        l.gone(); assert.strictEqual(l.read(9002, true).known, false);
        assert.strictEqual(bare(val({ counter: 1, cRC: 5 })), bare(val({ counter: 2, cRC: 6 })));
        assert.notStrictEqual(bare(val()), bare(val({ valueRequestedSpeed: 90 })));
        assert.strictEqual(bare(undefined), 'undefined');
    },
    'the car-signal types: resolved from the unit\'s list as it is (by reference), BMW\'s sign first, settings left out'() {
        const P = require(A + 'mt_probe'), fs = require('fs'), os = require('os'), path = require('path');
        // the app's own interface config's form
        const limit = { t: 'Struct', e: [{ n: 'speedLimit', t: 'UInt8' }, { n: 'unit', t: 'Enum', e: { KMH: 0, MPH: 1 } }, { n: 'next', t: 'ArrayD', e: { t: 'Struct', e: [{ n: 'value', t: 'UInt16' }] } }] };
        assert.strictEqual(P.typeText(limit), '{ speedLimit: UInt8, unit: Enum{KMH=0, MPH=1}, next: [{ value: UInt16 }] }');
        assert.strictEqual(P.typeText({ t: 'Map', k: { t: 'UInt32' }, v: { t: 'Union', e: [{ n: 'a', t: 'Bool' }, { n: 'b', t: 'Utf8D' }] } }), 'Map<UInt32, one of { a: Bool | b: Utf8D }>');
        const many = {};
        for (let i = 0; i < 60; i++) many['SIGN_' + i * 5] = i;
        assert.ok(/SIGN_235=47, \.\.\. 60 in all\}$/.test(P.typeText({ t: 'Enum', e: many })));
        assert.strictEqual(P.typeText({ kind: 'weird', of: [1, 2] }), '{"kind":"weird","of":[1,2]}', 'another form: as it is');
        // the unit's list, as photographed on the G21 (names; the types' contents are made up)
        const T = 'de.bmw.dass.driverassistanceapplications.driverassistanceapplicationstypes.DriverAssistanceApplicationsTypes.';
        const TSD = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', SET = 'de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions';
        const f = path.join(os.tmpdir(), 'mt-types-' + process.pid + '.json');
        fs.writeFileSync(f, JSON.stringify({ interfaces: {
            [SET]: { fields: { settingDCC: { dataRef: T + 'Act', getter: { reliable: true }, notifier: { id: 2 }, setter: {} }, displayStatusSpeedLimitAssist: { dataRef: T + 'Unit', notifier: { id: 3 } } } },
            [TSD]: { fields: { displayColorLabel: { dataRef: T + 'Missing', notifier: { id: 4 } }, displayForesight: { dataRef: T + 'List', notifier: { id: 5 } },
                displaySpeedLimitAndNoPassingRestriction: { dataRef: T + 'Sign', notifier: { id: 6 } } }, methods: [{ name: 'setSomething' }] },
            'de.bmw.dass.TrafficSignRecognition': { events: [{ name: 'TrafficSignRecognition', eventId: 32769, eventgroups: [1], outputs: [{ dataRef: 'UInt8', defaultValue: 255, name: 'presentClassLimitSpeed' }] }] },
            'de.bmw.infotainment.navigation.ADAS': { fields: { speedLimitProfileNavGraph2: { dataRef: 'UInt8', getter: { id: 1 }, setter: {} } } },
            'de.bmw.infotainment.Kombi9': { fields: { statusAnzeige: { dataRef: T + 'Wrap', notifier: { id: 1 } }, statusColour: { dataRef: T + 'Unit', getter: { id: 2 } } } },
        }, datatypes: {
            [T + 'Wrap']: { type: 'struct', members: [{ name: 'inner', dataRef: T + 'Tempo' }] }, [T + 'Tempo']: { type: 'struct', members: [{ name: 'wrap', dataRef: T + 'Wrap' }, { name: 'tempoLimit', dataRef: 'UInt8' }] },
            [T + 'Base']: { type: 'struct', members: [{ name: 'qualifier', dataRef: T + 'Unit' }] },
            [T + 'Sign']: { type: 'struct', extends: T + 'Base', members: [{ name: 'limit', dataRef: T + 'Value', defaultValue: 255 }, { name: 'names', dataRef: T + 'Many' }, { name: 'self', dataRef: T + 'Sign' }] },
            [T + 'Value']: { type: 'typedef', dataRef: T + 'Value2' }, [T + 'Value2']: { type: 'typedef', baseType: 'UInt8' },
            [T + 'Unit']: { type: 'enum', items: { KMH: 0, MPH: 1 } }, [T + 'Many']: { type: 'enum', items: many },
            [T + 'List']: { type: 'array', elementDataRef: T + 'Base' }, [T + 'Act']: { type: 'struct', members: [] },
        }, instanceIDs: {} }));
        const res = P.find(f);
        fs.unlinkSync(f);
        assert.deepStrictEqual(res.hits.filter((h) => h.name === 'settingDCC').map((h) => h.access), ['sw'], 'a getter without an id is none');
        const lines = P.types(res, 150, null);
        assert.deepStrictEqual(lines.slice(0, 4), ['> ' + TSD, '    displaySpeedLimitAndNoPassingRestriction (s):', '        qualifier: Enum{KMH=0, MPH=1}', '        limit: UInt8 (none: 255)']);
        assert.ok(/^ {8}names: Enum\{SIGN_0=0/.test(lines[4]) && lines.some((l) => /SIGN_295=59\}$/.test(l)), 'every value of BMW\'s sign named, however many');
        assert.deepStrictEqual(lines.slice(lines.indexOf('        self: Sign ...')), ['        self: Sign ...', '    displayColorLabel (s): Missing', '    displayForesight (s): [{ qualifier: Enum{KMH=0, MPH=1} }]',
            '> de.bmw.dass.TrafficSignRecognition', '    TrafficSignRecognition [event]:', '        presentClassLimitSpeed: UInt8 (none: 255)', '> ' + SET, '    displayStatusSpeedLimitAssist (s): Enum{KMH=0, MPH=1}',
            '  de.bmw.infotainment.Kombi9', '    statusAnzeige (s): has inner.tempoLimit'], 'found by what is in its type too');
        assert.ok(P.grouped(res, 150).some((l) => /^ {6}~statusAnzeige\(s\)$/.test(l)));
        // the app's own config first, where this build reads the signal
        const own = (iface) => { if (iface !== TSD) throw new Error('no config'); return { fields: { displaySpeedLimitAndNoPassingRestriction: { schema: limit }, displayColorLabel: { schema: { t: 'Bool' } } }, events: {} }; };
        assert.deepStrictEqual(P.types(res, 150, own).slice(1, 6), ['    displaySpeedLimitAndNoPassingRestriction (s):', '        speedLimit: UInt8', '        unit: Enum{KMH=0, MPH=1}', '        next: [{ value: UInt16 }]', '    displayColorLabel (s): Bool']);
        assert.ok(P.types(res, 60, null).every((l) => l.length <= 60 || l[0] === '>'), 'made to the page\'s width (an interface\'s name whole)');
        // lines break between words
        assert.deepStrictEqual(P.wrap('one two three four', 10, '  '), ['one two', '  three', '  four']);
    },
    async 'the car\'s speed-limit signals: the newest value, each change kept with time and speed, an interface that fails said so'() {
        const P = require(A + 'mt_probe');
        const subs = [], handlers = {};
        const signals = {
            watch: (iface, inst, h) => {
                if (/Broken/.test(iface)) return Promise.resolve({ error: 'no such instance', shutdown: () => Promise.resolve() });
                handlers[iface] = h;
                const sub = { proxy: { iface }, closed: false, shutdown: () => { sub.closed = true; return Promise.resolve(); } };
                subs.push(sub);
                return Promise.resolve(sub);
            },
            on: (p, name, fn) => { handlers[p.iface + '#' + name] = fn; return Promise.resolve(); },
        };
        const targets = [
            { iface: 'de.x.TrafficSignDisplayControl', instance: '1', fields: { displaySpeedLimit: 'rs' }, events: [] },
            { iface: 'de.x.CCP', instance: 'Main_Instance', fields: {}, events: ['effectiveSpeedLimit'] },
            { iface: 'de.x.Broken', instance: '1', fields: { statusSpeedLimitX: 'r' }, events: [] },
        ];
        const file = require('path').join(require('os').tmpdir(), 'mt-hist-' + process.pid + '.json');
        let tick = 0;
        const live = new P.Live({ signals, targets, log: null, file, speed: () => 47.2, clock: () => '12:00:0' + (++tick), lookMs: 0 });
        await live.start();
        assert.strictEqual(live.ready, 3);
        handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: 50, unit: 'KMH' });
        handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: 90, unit: 'KMH' });
        handlers['de.x.CCP#effectiveSpeedLimit']({ value: 90, list: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] });
        const lines = live.lines(150);
        assert.ok(/^TrafficSignDisplayControl\.displaySpeedLimit {2}x2 {2}\{"speedLimit":90,"unit":"KMH"\}$/.test(lines[0]), lines[0]);
        assert.ok(/CCP\.effectiveSpeedLimit \[event\] {2}x1/.test(lines[1]) && /11 in all/.test(lines[1]), lines[1]);
        assert.ok(/Broken\.statusSpeedLimitX {2}x0 {2}\(no such instance\)/.test(lines[2]), lines[2]);
        // each change is kept with the time and the car's speed (the same value again is no change)
        handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: 90, unit: 'KMH' });
        const hist = live.history(150);
        assert.deepStrictEqual(hist.slice(0, 3), ['> TrafficSignDisplayControl.displaySpeedLimit', '  12:00:01   47 km/h  {"speedLimit":50,"unit":"KMH"}', '  12:00:02   47 km/h  {"speedLimit":90,"unit":"KMH"}']);
        assert.ok(/^> CCP\.effectiveSpeedLimit \[event\]$/.test(hist[3]) && hist.length <= 6, hist.join('|'));
        for (let i = 0; i < 20; i++) handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: i });
        assert.strictEqual(live.rows[0].hist.length, 8, 'the last 8 changes of a signal');
        live.stop();
        assert.ok(subs.every((s) => s.closed), 'every subscription closed with the list');
        // a signal that comes many times a second is looked at a few times a second: the first, then the newest
        const busy = new P.Live({ signals, targets: targets.slice(0, 1), log: null, clock: () => 't' });
        await busy.start();
        for (let i = 1; i <= 50; i++) handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ n: i });
        assert.deepStrictEqual([busy.rows[0].n, busy.rows[0].hist.length], [50, 1]);
        assert.deepStrictEqual(busy.history(150).slice(1).map((l) => l.replace(/^.*km\/h {2}/, '')), ['{"n":1}', '{"n":50}']);
        busy.stop();
        // stopping while the minute's save is still under way: the file holds the newest changes, whole
        const fs = require('fs'), slow = new P.Live({ signals, targets, log: null, file, clock: () => 't', lookMs: 0 });
        await slow.start();
        handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: 1, note: 'x'.repeat(150) });
        slow.save(true);
        handlers['de.x.TrafficSignDisplayControl'].displaySpeedLimit({ speedLimit: 19 });
        slow.stop();
        const newest = () => JSON.parse(fs.readFileSync(file, 'utf8')).rows['de.x.TrafficSignDisplayControl.displaySpeedLimit'].slice(-1)[0].text;
        assert.strictEqual(newest(), '{"speedLimit":19}');
        for (let i = 0; i < 500 && slow.saving; i++) await new Promise((ok) => setTimeout(ok, 10));
        assert.strictEqual(slow.saving, 0, 'the older save has ended');
        assert.strictEqual(newest(), '{"speedLimit":19}', 'the older save does not replace it');
        assert.ok(!fs.existsSync(file + '.new') && !fs.existsSync(file + '.last'), 'nothing left beside it');
        // kept across a restart
        const again = new P.Live({ signals, targets, log: null, file });
        assert.strictEqual(again.rows[0].hist.length, 8);
        assert.strictEqual(again.rows[0].hist[7].text, '{"speedLimit":19}');
        again.clear();
        assert.strictEqual(new P.Live({ signals, targets, log: null, file }).history(150).length, 0);
        require('fs').unlinkSync(file);
        // a long value wraps, three lines at most
        assert.ok(P.wrap('x'.repeat(400), 150, '      ').length === 3 && P.show(undefined) === '(nothing yet)');
    },
    async 'a car without BMW\'s limiter signal: the display data stays open, its changes are recorded, the Limiter list shows them'() {
        const P = require(A + 'mt_probe'), fs = require('fs'), os = require('os'), path = require('path');
        const file = path.join(os.tmpdir(), 'mt-lim-' + process.pid + '.json'), subs = {}, DDS = 'de.x.DisplayDataServer', TSD = 'de.x.TrafficSignDisplayControl';
        const targets = [{ iface: TSD, instance: '1', others: [], fields: { displayDriverAssistanceLongitudinal: 's' }, events: [] },
            { iface: DDS, instance: '1', others: [], fields: { functionalLibraryData: 'rs' }, events: [] },
            { iface: 'de.x.Pedal', instance: '1', others: [], about: true, fields: { statusCruise: 's' }, events: [] }];
        const signals = { watch: (iface, i, h) => { subs[iface] = { available: iface !== TSD, h, shutdown() { this.over = true; } }; return Promise.resolve(subs[iface]); } };
        const data = (i, more) => Object.assign({ currentGear: 104, speed: { kmH: 50 + i / 10 }, rpm: 1500 + i, assist: { speedLimiterState: 1 }, coding: 'x'.repeat(50) }, new Array(40).fill(0).reduce((a, x, k) => { a['member' + k] = k; return a; }, {}), more);
        let t = 0;
        const make = () => new P.Live({ signals, targets, log: null, file, lookMs: 0, speed: () => 50, clock: () => 't' + t });
        let live = make();
        await live.start();
        live.lookAt = Date.now() - 2000;
        for (let i = 0; i < 60; i++) { t = i; subs[DDS].h.functionalLibraryData(data(i, { assist: { speedLimiterState: i < 30 ? 1 : 2 } })); }
        live._look();
        assert.ok(!subs[DDS].over && !live.rows[1].error, 'the display data is not closed at 30 a second');
        const seen = live.limiterLines(150);
        assert.deepStrictEqual([seen[0], seen[1]], ['DisplayDataServer.functionalLibraryData  x60  assist.speedLimiterState=2', '> DisplayDataServer.functionalLibraryData, all of it (x60)']);
        assert.ok(seen.some((l) => /currentGear=104  speed\.kmH=55\.9  rpm=1559/.test(l)) && seen.some((l) => /member39=39/.test(l)), 'whole');
        assert.deepStrictEqual(seen.slice(-2), ['> What changed in DisplayDataServer.functionalLibraryData', '  t30   50 km/h  assist.speedLimiterState: 1 -> 2']);
        assert.ok(seen.every((l) => l.length <= 156));
        assert.ok(!live.limiter(live.now()).known, 'a name alone is not taken for the state');
        // kept across a restart, and the first value after it is no change
        live.stop();
        live = make();
        await live.start();
        subs[DDS].h.functionalLibraryData(data(0));
        assert.deepStrictEqual(live.history(150), ['> DisplayDataServer.functionalLibraryData', '  t30   50 km/h  assist.speedLimiterState: 1 -> 2']);
        // the limiter's own structure in another signal is read as BMW's own
        const says = (st) => ({ part: { invalidFlag: 0, dispSLD: { dispSLDStatus: st }, StatusSLA: 'SLA_AKTIV_MANUELL', valueRequestedSpeed: 80 } });
        subs[DDS].h.functionalLibraryData(data(1, says('SLD_ACTIVE')));
        let l = live.limiter(live.now());
        assert.deepStrictEqual([l.known, l.state, l.assist, l.set], [true, 2, true, 80]);
        subs[DDS].h.functionalLibraryData(data(2, says('SLD_STANDBY')));
        assert.strictEqual(live.limiter(live.now()).state, 1);
        subs[DDS].h.functionalLibraryData(data(3));
        assert.strictEqual(live.limiter(live.now()).known, false, 'gone from it: not known');
        subs[DDS].h.functionalLibraryData(data(4, says('SLD_ACTIVE')));
        assert.strictEqual(live.limiter(live.now()).state, 2);
        subs[TSD].available = true;
        subs[TSD].h.displayDriverAssistanceLongitudinal(says('SLD_STANDBY').part);
        assert.strictEqual(live.limiter(live.now()).state, 1, 'BMW\'s own signal, there after all, is taken instead');
        // where BMW's own signal is there, nothing else is taken
        live.stop();
        live = make();
        await live.start();
        subs[TSD].available = true;
        subs[TSD].h.displayDriverAssistanceLongitudinal(says('SLD_OFF').part);
        subs[DDS].h.functionalLibraryData(data(1, says('SLD_ACTIVE')));
        l = live.limiter(live.now());
        assert.deepStrictEqual([l.known, l.state], [true, 0]);
        live.stop();
        fs.unlinkSync(file);
        // the names in the head unit's list, the ones this car sends first
        fs.writeFileSync(file, JSON.stringify({ interfaces: { 'de.x.A': { fields: { statusCruise: { dataRef: 'State', notifier: { id: 1 } }, settingDCC: { dataRef: 'State', setter: {} }, statusColor: { dataRef: 'State' } } },
            [DDS]: { fields: { functionalLibraryData: { dataRef: 'Data', getter: { id: 1 }, notifier: { id: 2 } } } } }, datatypes: { Data: { type: 'struct', members: [{ name: 'limiterState', dataRef: 'State' }] }, State: { type: 'enum', items: { OFF: 0, ON: 1 } } } }));
        assert.deepStrictEqual(live.limiterNames(P.find(file), 150), ['> Every name about the limiter or the cruise control in this head unit\'s list (2 signals)',
            '  de.x.DisplayDataServer.functionalLibraryData (rs)  - on this car  limiterState: Enum{OFF=0, ON=1}', '  de.x.A.statusCruise (s)  Enum{OFF=0, ON=1}']);
        fs.unlinkSync(file);
        assert.ok(/^! /.test(live.limiterNames(P.find(file), 150)[0]));
    },
    'the build finds the car\'s speed-limit signals on the head unit: read-only, optional, never the bulk or the setters'() {
        const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
        if (cp.spawnSync('python3', ['--version']).error) return;       // no Python here (the car's test run): the PC covers it
        const f = path.join(os.tmpdir(), 'mt-unit-' + process.pid + '.json');
        const db = { interfaces: {
            'de.bmw.infotainment.vehicle.Vehicle2': { fields: { statusCarSpeed2: { getter: 1, notifier: 1 } } },
            'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl': { fields: { displaySpeedLimit: { getter: 1, notifier: 1 }, displayColor: { getter: 1 }, controlIt: { setter: 1 } } },
            'de.bmw.infotainment.fasus.FASuS': { fields: { statusNextSpeedLimitRecognition: { getter: 1, notifier: 1 }, statusSLITextMessage: { notifier: 1 }, statusParkAssist: { getter: 1 }, statusDCCLimiter: { getter: 1 }, statusLIM: { getter: 1 } } },
            'de.bmw.infotainment.navigation.adasng.CCP': { events: [{ name: 'effectiveSpeedLimit' }, { name: 'curvature' }] },
            'de.bmw.infotainment.navigation.ADAS': { fields: { speedLimitProfileNavGraph2: { getter: 1, setter: 1 } } },
            'de.bmw.infotainment.x.NoInstance': { fields: { statusSpeedLimitX: { getter: 1 } } },
            'de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions': { fields: { settingSpeedLimitAssist: { getter: { reliable: true }, notifier: { id: 5 }, setter: {} }, displayStatusSpeedLimitAssist: { getter: { id: 0 }, notifier: { id: 6 } } } },
            // what 0.3.8 took for ACC on the G21, and a signal whose name says nothing but its type does
            'de.bmw.x.SpeedAcceleration': { fields: { LateralAccelerationCenterOfGravity: { notifier: { id: 1 } }, isVisibleMenuUserAccounts: { getter: { id: 2 } }, statusActualValuePowerACCompressor: { notifier: { id: 3 } }, wlanAccessPointSettings: { notifier: { id: 4 } } } },
            // what may say the limiter's state on a car without BMW's own signal for it: by name, by type, never a setting
            'de.bmw.x.PedalModule': { fields: { statusTempomat: { getter: { id: 1 }, notifier: { id: 2 } }, settingCruise: { getter: { id: 3 } }, statusBrake: { getter: { id: 4 } } }, events: [{ name: 'wheelKeys', outputs: [{ name: 'keyLIM', dataRef: 'UInt8' }] }] },
            'de.bmw.x.Pedal2': { fields: { statusAll: { dataRef: 'T.All', notifier: { id: 1 } } } },
            'de.bmw.x.Kombi9': { fields: { statusAnzeige: { dataRef: 'T.Wrap', notifier: { id: 1 } }, statusFarbe: { dataRef: 'UInt8', notifier: { id: 2 } } } },
        }, datatypes: { 'T.All': { type: 'struct', members: [{ name: 'dispSLDStatus', dataRef: 'UInt8' }] }, 'T.Wrap': { type: 'struct', members: [{ name: 'inner', dataRef: 'T.Tempo' }] }, 'T.Tempo': { type: 'typedef', dataRef: 'T.Tempo2' }, 'T.Tempo2': { type: 'struct', members: [{ name: 'tempoLimit', dataRef: 'UInt8' }] } }, instanceIDs: { 'de.bmw.x.PedalModule': { 1: 1 }, 'de.bmw.x.Pedal2': { 1: 1 }, 'de.bmw.x.SpeedAcceleration': { 1: 1 }, 'de.bmw.x.Kombi9': { 1: 1, 2: 2 }, 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl': { 1: 1 }, 'de.bmw.infotainment.fasus.FASuS': { 1: 1 },
            'de.bmw.infotainment.navigation.adasng.CCP': { Main_Instance: 7 }, 'de.bmw.infotainment.navigation.ADAS': { 1: 1 },
            'de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions': { 1: 1 } } };
        const pick = () => {
            fs.writeFileSync(f, JSON.stringify(db));
            const r = cp.spawnSync('python3', [path.join(__dirname, '..', 'tools', 'build_app.py'), '--pick', f], { encoding: 'utf8' });
            fs.unlinkSync(f);
            assert.strictEqual(r.status, 0, r.stderr);
            return JSON.parse(r.stdout);
        };
        const out = pick();
        assert.deepStrictEqual(out.targets.map((t) => t.iface.split('.').pop()), ['TrafficSignDisplayControl', 'FASuS', 'CCP', 'SettingsDriverAssistanceFunctions', 'Kombi9', 'PedalModule', 'Pedal2']);
        assert.deepStrictEqual(out.targets.slice(5).map((t) => [t.about, t.fields, t.events]), [[true, { statusTempomat: 'rs' }, ['wheelKeys']], [true, { statusAll: 's' }, []]]);
        assert.deepStrictEqual([out.targets[4].fields, out.targets[4].others], [{ statusAnzeige: 's' }, ['2']], 'by what is in its type');
        assert.deepStrictEqual(out.targets[3].fields, { displayStatusSpeedLimitAssist: 's' }, 'no setting; a getter without an id is never asked for');
        assert.deepStrictEqual(out.targets[0].fields, { displayColor: 'r', displaySpeedLimit: 'rs' });       // the setter-only field left out
        assert.deepStrictEqual(out.targets[1].fields, { statusDCCLimiter: 'r', statusLIM: 'r', statusNextSpeedLimitRecognition: 'rs', statusSLITextMessage: 's' }, 'one more about the limiter in an interface already read');
        assert.deepStrictEqual([out.targets[2].instance, out.targets[2].events], ['Main_Instance', ['effectiveSpeedLimit']]);
        Object.keys(out.signals).forEach((i) => {
            const e = out.signals[i];
            assert.ok(e._optional && e._instances, i + ' optional, with its instance');
            Object.keys(e).forEach((k) => { if (k[0] !== '_') assert.ok(/^(r|s|rs)$/.test(e[k]), i + '.' + k + ' read-only'); });
            assert.ok(!e._methods, 'no methods');
        });
        // the G21: the display data has BMW's own symbol for the limiter. Then no interface is added for it, and what M Track draws from comes first
        const last = (o) => o.targets.map((t) => t.iface.split('.').pop()), D = 'de.bmw.infotainment.displaydataserver.DisplayDataServer';
        db.interfaces[D] = { fields: { functionalLibraryData: { dataRef: 'T.Lib', getter: { id: 1 }, notifier: { id: 2 } } } };
        db.instanceIDs[D] = { 1: 1 };
        db.datatypes['T.Lib'] = { type: 'struct', members: [{ name: 'xSpeedLimitAssist', dataRef: 'UInt8' }] };
        assert.deepStrictEqual(last(pick()), ['TrafficSignDisplayControl', 'DisplayDataServer', 'FASuS', 'CCP', 'SettingsDriverAssistanceFunctions', 'Kombi9', 'PedalModule', 'Pedal2'], 'display data without it');
        db.datatypes['T.Lib'].members.push({ name: 'ldmSym', dataRef: 'UInt8' });
        const g21 = pick();
        assert.deepStrictEqual(last(g21), ['TrafficSignDisplayControl', 'DisplayDataServer', 'FASuS', 'CCP', 'SettingsDriverAssistanceFunctions', 'Kombi9']);
        assert.deepStrictEqual([g21.targets[1].fields, g21.targets[2].fields.statusLIM], [{ functionalLibraryData: 'rs' }, 'r']);
    },
    'the build adds a signal only when BMW\'s interface generator took it in a trial that can be trusted; else only for what a car installed with'() {
        const cp = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
        if (cp.spawnSync('python3', ['--version']).error) return;       // no Python here (the car's test run): the PC covers it
        const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'apps', 'markwwd_mtrack', 'app.json'), 'utf8'));
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mt-prep-'));
        // two signals as if no car had installed with them yet
        app.signalsToTry = { 'de.bmw.infotainment.KombiInterface_2': { ccList: 'rs' }, 'de.bmw.body.DoorsWindowsRoofMirrors': app.signals['de.bmw.body.DoorsWindowsRoofMirrors'] };
        delete app.signals['de.bmw.infotainment.KombiInterface_2'].ccList;
        delete app.signals['de.bmw.body.DoorsWindowsRoofMirrors'];
        // the unit's interface list: everything the app names, and the car's speed-limit interfaces
        const db = { interfaces: {}, instanceIDs: {} };
        [app.signals, app.signalsToTry].forEach((part) => Object.keys(part).forEach((i) => {
            db.interfaces[i] = db.interfaces[i] || { fields: {} };
            Object.keys(part[i]).filter((f) => f[0] !== '_').forEach((f) => { db.interfaces[i].fields[f] = { getter: 1, notifier: 1 }; });
            db.instanceIDs[i] = { 1: 1 };
        }));
        const TSD = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', FAS = 'de.bmw.infotainment.fasus.FASuS', CCP = 'de.bmw.infotainment.navigation.adasng.CCP';
        db.interfaces[TSD] = { fields: { displaySpeedLimit: { getter: 1, notifier: 1 } } };
        db.interfaces[FAS] = { fields: { statusNextSpeedLimitRecognition: { getter: 1, notifier: 1 }, statusSLITextMessage: { notifier: 1 } } };
        db.interfaces[CCP] = { events: [{ name: 'effectiveSpeedLimit' }] };
        db.instanceIDs[TSD] = { 1: 1 }; db.instanceIDs[FAS] = { 1: 1 }; db.instanceIDs[CCP] = { Main_Instance: 7 };
        const cat = path.join(dir, 'catalog.json'), gen = path.join(dir, 'gen.js');
        fs.writeFileSync(cat, JSON.stringify(db));
        // a stand-in for BMW's generator: refuses a manifest that names what FAKE_REFUSE matches; FAKE_DOWN: cannot run
        fs.writeFileSync(gen, 'const fs = require("fs"); const a = process.argv.slice(2);\n'
            + 'if (process.env.FAKE_DOWN) { console.error("Error: IFConfigGenerator not found"); process.exit(1); }\n'
            + 'if (process.env.FAKE_REFUSE && new RegExp(process.env.FAKE_REFUSE).test(fs.readFileSync(a[1], "utf8"))) { console.error("TypeError: Cannot read property \'id\' of undefined\\n    at generate"); process.exit(1); }\n'
            + 'fs.mkdirSync(a[3]); console.log("generated");\n');
        const DOORS = 'de.bmw.body.DoorsWindowsRoofMirrors', KI2 = 'de.bmw.infotainment.KombiInterface_2';
        // `limits`: the script's own times, set shorter; `again`: the folder of an earlier run, built in once more
        const run = (env, limits, again) => {
            const adir = again || fs.mkdtempSync(path.join(dir, 'app-'));
            if (!again) fs.writeFileSync(path.join(adir, 'app.json'), JSON.stringify(app, null, 2));
            const py = 'import sys; sys.dont_write_bytecode = True; sys.path.insert(0, sys.argv[1]); import build_app as b\n' + (limits || '') + '\nsys.exit(b.main(["--prepare", sys.argv[2]]))';
            const r = cp.spawnSync('python3', ['-c', py, path.join(__dirname, '..', 'tools'), adir],
                { encoding: 'utf8', env: Object.assign({}, process.env, { MTRACK_PROBE_CATALOG: cat, MTRACK_DRYRUN: gen }, env) });
            assert.strictEqual(r.status, 0, r.stderr);
            const mod = path.join(adir, 'mt_probe_targets.js');
            delete require.cache[require.resolve(mod)];
            const text = fs.readFileSync(path.join(adir, 'app.json'), 'utf8');
            return { adir, text, out: JSON.parse(r.stdout), signals: JSON.parse(text).signals, targets: require(mod) };
        };
        const runs = (x) => +/(\d+) runs/.exec(x.targets.trial)[1];
        const readOnly = (signals) => Object.keys(signals).filter((i) => !app.signals[i]).forEach((i) => {
            assert.ok(signals[i]._optional, i + ' optional');
            Object.keys(signals[i]).forEach((k) => { if (k[0] !== '_') assert.ok(/^(r|s|rs)$/.test(signals[i][k]), i + '.' + k); });
            assert.ok(!signals[i]._methods && !('_unproven' in signals[i]));
        });
        try {
            // BMW's generator refuses one of the car's interfaces (as the app manager refused 0.3.2): that one is left out and named
            const b = run({ FAKE_REFUSE: 'adasng\\.CCP' });
            assert.deepStrictEqual(Object.keys(b.signals).filter((i) => !app.signals[i]).sort(), [DOORS, TSD, FAS].sort());
            assert.strictEqual(b.signals[KI2].ccList, 'rs');
            assert.deepStrictEqual(b.signals[DOORS], { CentralLockingSystemAndPanelStatus: 's', _optional: 'an open door in the message bar' });
            readOnly(b.signals);
            assert.deepStrictEqual(b.targets.map((t) => t.iface), [TSD, FAS]);
            assert.deepStrictEqual(b.targets.added, [KI2 + '.ccList', DOORS]);
            assert.deepStrictEqual(b.targets.rejected.map((x) => x.what), [CCP]);
            assert.ok(/Cannot read property/.test(b.targets.rejected[0].why) && /^tried on this unit: \d+ runs/.test(b.targets.trial));
            // one member of an interface, and the doors, refused: the rest of that interface stays
            const c = run({ FAKE_REFUSE: 'statusSLITextMessage|DoorsWindowsRoofMirrors' });
            assert.deepStrictEqual(c.signals[FAS], { statusNextSpeedLimitRecognition: 'rs', _instances: '1', _optional: c.signals[FAS]._optional });
            assert.ok(!c.signals[DOORS] && c.signals[KI2].ccList === 'rs' && c.signals[CCP]._broadcasts[0] === 'effectiveSpeedLimit');
            assert.deepStrictEqual(c.targets.rejected.map((x) => x.what).sort(), [DOORS, FAS + '.statusSLITextMessage'].sort());
            // a trial that takes everything the app manager refused cannot be trusted; one that cannot run tells nothing:
            // the app then asks for exactly what 0.3.1 installed with
            [run({}), run({ FAKE_DOWN: '1' })].forEach((a, i) => {
                assert.deepStrictEqual(a.signals, app.signals, 'signals untouched (' + i + ')');
                assert.deepStrictEqual([a.targets.length, a.targets.added, a.out.added], [0, [], 0]);
                assert.ok((i ? /^no trial on this unit/ : /not trusted, nothing added/).test(a.targets.trial), a.targets.trial);
                assert.strictEqual(a.targets.rejected.length, 5, 'each candidate named as not tried');
            });
            // the G21 (0.3.7's photos): its settings list getters without an id, and BMW's generator refuses an app that asks
            // to read one. 0.3.2 did; the trial refuses that as it should, and everything asked for now is taken
            const SET = 'de.bmw.dass.settingsdriverassistancefunctions.SettingsDriverAssistanceFunctions';
            db.interfaces[SET] = { fields: { settingSpeedLimitAssist: { getter: { reliable: true }, notifier: { id: 7 }, setter: {} }, settingDCC: { getter: { id: 0 }, notifier: { id: 8 }, setter: {} }, displayStatusSpeedLimitAssist: { notifier: { id: 9 } } } };
            db.instanceIDs[SET] = { 1: 1 };
            fs.writeFileSync(cat, JSON.stringify(db));
            fs.writeFileSync(gen, 'const fs = require("fs"); const a = process.argv.slice(2), db = JSON.parse(fs.readFileSync(a[0], "utf8")), m = JSON.parse(fs.readFileSync(a[1], "utf8"));\n'
                + 'Object.keys(m.proxies).filter((i) => db.interfaces[i]).forEach((i) => { const at = m.proxies[i].attributes || {}, f = (db.interfaces[i] || {}).fields || {}; Object.keys(at).forEach((k) => { const g = (f[k] || {}).getter;\n'
                + ' if (/r/.test(at[k]) && !(g && (typeof g !== "object" || g.id))) { console.error("Error: IFConfigGenerator::generate() Failed due to Error: Requested read for " + k + " but no getter available"); process.exit(1); } }); });\n'
                + 'fs.mkdirSync(a[3]); console.log("generated");\n');
            const g21 = run({});
            assert.deepStrictEqual(g21.targets.rejected, [], g21.targets.trial + ': ' + JSON.stringify(g21.targets.rejected));
            assert.deepStrictEqual(g21.targets.map((t) => t.iface), [TSD, FAS, CCP, SET]);
            assert.strictEqual(g21.signals[SET].displayStatusSpeedLimitAssist, 's');
            assert.ok(Object.keys(g21.signals[SET]).every((k) => !/^setting/.test(k)));
            // each run takes the car some 3 s: everything at once, and 0.3.2's list, which must be refused
            assert.strictEqual(runs(g21), 2, g21.targets.trial);
            // a second build in the same folder (after an install that failed) comes to the same, not to nothing added
            const twice = run({}, '', g21.adir);
            assert.deepStrictEqual([twice.text, twice.targets, twice.targets.added, twice.out.added], [g21.text, g21.targets, g21.targets.added, g21.out.added]);
            // and one where the unit then takes nothing more puts the app.json back as it was
            fs.writeFileSync(gen + '.down.js', 'process.exit(1);\n');
            assert.strictEqual(run({ MTRACK_DRYRUN: gen + '.down.js' }, '', g21.adir).text, JSON.stringify(app, null, 2));
            // an edited app.json is taken as it is, whatever an earlier build left beside it
            const edited = Object.assign({}, app, { title: 'Another' });
            run({}, '', g21.adir);
            fs.writeFileSync(path.join(g21.adir, 'app.json'), JSON.stringify(edited, null, 2));
            assert.strictEqual(JSON.parse(run({}, '', g21.adir).text).title, 'Another');
            // no answer is no refusal: a run that hangs on what 0.3.2 asked for does not make the trial one to be trusted
            const slow = (when) => { fs.writeFileSync(gen + '.slow.js', 'const fs = require("fs"), a = process.argv.slice(2), m = fs.readFileSync(a[1], "utf8");\n'
                + 'if (' + when + ') setTimeout(() => {}, 60000); else fs.mkdirSync(a[3]);\n'); return { MTRACK_DRYRUN: gen + '.slow.js' }; };
            const hung = run(slow('/"settingSpeedLimitAssist"/.test(m)'), 'b.TRIAL_S = 1');
            assert.deepStrictEqual([hung.signals, hung.targets.length], [app.signals, 0]);
            assert.ok(/gave no answer/.test(hung.targets.trial), hung.targets.trial);
            // the time runs out while the refused one is looked for: what was taken by then stays, the rest is named
            fs.writeFileSync(gen + '.late.js', 'const fs = require("fs"), a = process.argv.slice(2), m = fs.readFileSync(a[1], "utf8"), c = __filename + ".n", n = fs.existsSync(c) ? +fs.readFileSync(c, "utf8") : 0;\n'
                + 'fs.writeFileSync(c, String(n + 1)); if (/"settingSpeedLimitAssist"|effectiveSpeedLimit/.test(m)) { console.error("Error: refused"); process.exit(1); }\n'
                + 'if (n > 3) setTimeout(() => {}, 60000); else fs.mkdirSync(a[3]);\n');
            const late = run({ MTRACK_DRYRUN: gen + '.late.js' }, 'b.BUDGET_S, b.TRIAL_S, b.SPARE_S = 4, 2, 2');
            assert.ok(late.targets.added.length >= 1 && Object.keys(late.signals).length > Object.keys(app.signals).length, 'kept: ' + JSON.stringify(late.targets.added));
            assert.ok(late.targets.rejected.some((x) => /no time left/.test(x.why)) && !late.signals[CCP], JSON.stringify(late.targets.rejected));
            // without the unit's interface list (a PC): nothing is touched
            const pc = cp.spawnSync('python3', [path.join(__dirname, '..', 'tools', 'build_app.py'), '--prepare', dir],
                { encoding: 'utf8', env: Object.assign({}, process.env, { MTRACK_PROBE_CATALOG: path.join(dir, 'none.json') }) });
            assert.strictEqual(pc.stdout.trim(), 'null');
        } finally {
            const rm = (d) => { fs.readdirSync(d).forEach((f) => { const x = path.join(d, f); if (fs.statSync(x).isDirectory()) rm(x); else fs.unlinkSync(x); }); fs.rmdirSync(d); };
            rm(dir);
        }
    },
    'scale: diesel defaults are consistent'() {
        const sc = R.resolveScale(settings({}), 'diesel');
        assert.deepStrictEqual(sc, { profile: 'diesel', max: 6000, redline: 5000, warn: 4200, shiftStart: 3000, shiftPoint: 4400 });
        const p = R.resolveScale(settings({}), 'petrol');
        assert.strictEqual(p.max, 8000);
        assert.ok(p.warn < p.redline && p.shiftStart < p.shiftPoint && p.shiftPoint <= p.redline);
    },
    'scale: settings override and are clamped into order'() {
        const sc = R.resolveScale(settings({ rpmMax: 5000, redline: 7000, shiftPoint: 6800, shiftStart: 6900, warnBand: 600 }), 'diesel');
        assert.strictEqual(sc.max, 5000);
        assert.strictEqual(sc.redline, 5000);           // never past max
        assert.ok(sc.shiftPoint <= sc.redline);
        assert.ok(sc.shiftStart <= sc.shiftPoint - 200);
        assert.strictEqual(sc.warn, 4400);
        const g = R.resolveScale(settings({ rpmMax: 'garbage', redline: -5 }), 'diesel');
        assert.strictEqual(g.max, 6000);
        assert.strictEqual(g.redline, 5000);
    },
    'profile: setting, then the car, then diesel'() {
        assert.strictEqual(R.profileOf('petrol', 'diesel'), 'petrol');
        assert.strictEqual(R.profileOf('auto', 'petrol'), 'petrol');
        assert.strictEqual(R.profileOf('auto', null), 'diesel');
    },
    'cold limit rises with oil and needs data'() {
        const sc = R.resolveScale(settings({}), 'diesel');
        assert.strictEqual(R.coldLimit(null, sc, { enabled: true }), null);           // no oil value: no limit
        assert.strictEqual(R.coldLimit(20, sc, { enabled: false }), null);
        assert.strictEqual(R.coldLimit(20, sc, { enabled: true }), 3000);
        const mid = R.coldLimit(55, sc, { enabled: true });
        assert.ok(mid > 3000 && mid < 5000, mid);
        assert.strictEqual(R.coldLimit(80, sc, { enabled: true }), null);             // warm
        assert.strictEqual(R.coldLimit(20, sc, { enabled: true, limit: 2500 }), 2500);
    },
    'shift lights: progressive, flash with hysteresis, app-switched phase'() {
        const sc = R.resolveScale(settings({}), 'diesel');
        const sl = new R.ShiftLights(10);
        assert.strictEqual(sl.update(2000, sc, null, 0).lit, 0);
        const half = sl.update(3700, sc, null, 0);
        assert.ok(Math.abs(half.lit - 5) < 1e-9 && !half.flash);
        const at = sl.update(4400, sc, null, 1000);
        assert.ok(at.flash && at.on && at.lit === 10);
        assert.strictEqual(sl.update(4400, sc, null, 1000 + 130).on, false);          // second half: dark
        assert.strictEqual(sl.update(4400, sc, null, 1000 + 260).on, true);
        assert.ok(sl.update(4360, sc, null, 1300).flash);                              // within hysteresis
        assert.ok(!sl.update(4300, sc, null, 1400).flash);
        // cold: the shift point drops under the cold limit
        const cold = sl.update(2900, sc, 3000, 2000);
        assert.ok(cold.point <= 2800 && cold.flash, JSON.stringify(cold));
        // no rpm: nothing lit
        assert.strictEqual(sl.update(null, sc, null, 3000).lit, 0);
    },
    'modes: defaults as specified, follow off, fallback'() {
        const g = settings({});
        assert.strictEqual(M.themeFor('ecopro', g).theme, 'factory');
        assert.strictEqual(M.themeFor('comfort', g).theme, 'factory');
        assert.strictEqual(M.themeFor('sport', g).theme, 'mtrack');
        assert.strictEqual(M.themeFor('sportplus', g).theme, 'mtrack');
        assert.strictEqual(M.themeFor('sportind', g).theme, 'mtrack');
        assert.strictEqual(M.themeFor(null, g).theme, 'factory');
        assert.strictEqual(M.themeFor(null, g).why, 'fallback');
        assert.strictEqual(M.themeFor('comfort', settings({ modeComfort: 'mtrack' })).theme, 'mtrack');
        assert.strictEqual(M.themeFor('comfort', settings({ followMode: false, fixedTheme: 'mtrack' })).theme, 'mtrack');
        assert.strictEqual(M.themeFor('sport', settings({ modeSport: 'nonsense' })).theme, 'mtrack');
        // Comfort+: a setting of its own; until it is made, whatever Comfort has
        const plus = (o) => M.themeFor('comfortplus', settings(o)).theme;
        assert.deepStrictEqual([plus({}), plus({ modeComfort: 'mtrack' }), plus({ modeComfortPlus: 'comfort', modeComfort: 'mtrack' }), plus({ modeComfortPlus: 'mtrack' }), plus({ modeComfortPlus: 'factory', modeComfort: 'mtrack' })],
            ['factory', 'mtrack', 'mtrack', 'mtrack', 'factory']);
        assert.strictEqual(M.LABEL.comfortplus, 'COMFORT+');
        M.SLOTS.forEach((s) => assert.ok(M.KEY[s] && M.LABEL[s] && M.DEFAULT[s], s));
    },
    'format: dashes for missing values'() {
        assert.strictEqual(F.speed(null), '--');
        assert.strictEqual(F.speed(99.6), '100');
        assert.strictEqual(F.speed(100, 3), '103');
        assert.strictEqual(F.outside(4.5), '+4.5');
        assert.strictEqual(F.outside(-0.2), '0');
        assert.strictEqual(F.outside(-3), '-3');
        assert.strictEqual(F.clock({ h: 7, m: 5 }), '07:05');
        assert.strictEqual(F.clock(null), '--:--');
        assert.strictEqual(F.duration(65), '1:05');
        assert.strictEqual(F.dec1(5.94), '5.9');
    },
    'the rev glide: an even sweep between the car\'s messages, little lag, back to the car\'s value at rest'() {
        // the engine pulls at 1,800 rpm/s, the car sends the rpm every 100 ms, drawn 60 times a second
        const g = new Glide(), rpm = (t) => 1000 + 1.8 * Math.min(t, 1500), out = [];
        let sent = -1;
        for (let k = 0; k * 1000 / 60 < 4500; k++) {
            const t = k * 1000 / 60;
            if (Math.floor(t / 100) > sent && t < 1600) { sent = Math.floor(t / 100); g.feed(Math.round(rpm(sent * 100)), t); }
            out.push([t, g.at(t, 1 / 60)]);
        }
        const steps = out.slice(1).map((p, i) => [p[0], p[1] - out[i][1]]).filter((p) => p[0] > 600 && p[0] < 1450).map((p) => p[1]);
        const min = Math.min.apply(null, steps), max = Math.max.apply(null, steps);
        assert.ok(min > 20 && max < 40, 'about 30 rpm each frame (1,800 / 60), never a stop: ' + min.toFixed(1) + ' to ' + max.toFixed(1));
        const mid = out.filter((p) => p[0] >= 1000)[0];
        assert.ok(rpm(mid[0]) - mid[1] < 0.1 * 1800 && rpm(mid[0]) - mid[1] > 0, 'under a message behind the engine: ' + (rpm(mid[0]) - mid[1]).toFixed(0) + ' rpm');
        assert.ok(Math.max.apply(null, out.map((p) => p[1])) <= 3700 + GLIDE.cap, 'never further past than the cap');
        assert.strictEqual(out[out.length - 1][1], 3700, 'at rest on the car\'s value');
    },
    'the rev glide: the same value read again is no news, a gap or a clock set back gives no slope'() {
        const g = new Glide();
        assert.strictEqual(g.at(0, 0.016), null, 'nothing before the first value');
        g.feed(2000, 0);
        assert.strictEqual(g.at(0, 0.016), 2000, 'stands at the first value');
        g.feed(2100, 100);
        const m = g.m;
        g.feed(2100, 140);
        assert.strictEqual(g.m, m); assert.strictEqual(g.at0, 100);
        g.feed(2000, 200);
        assert.ok(g.m < 0, 'a turn drops the old slope at once');
        g.feed(3000, 200 + GLIDE.gapMs);
        assert.strictEqual(g.m, 0);
        g.feed(3100, 700); g.feed(3150, 500);
        assert.strictEqual(g.m, 0); assert.strictEqual(g.at0, 500);
        g.feed(NaN, 520); g.feed(null, 530);
        assert.strictEqual(g.s, 3150);
        // a hard rev in neutral, 10,000 rpm/s with a value every 150 ms, then held: the cap holds against its own swing too
        const hard = new Glide();
        let v = 800, top = 0;
        for (let k = 0; k < 120; k++) {
            const t = k * 1000 / 60;
            if (k % 9 === 0 && k <= 27) { v = 800 + 1500 * k / 9; hard.feed(v, t); }
            top = Math.max(top, hard.at(t, 1 / 60) - v);
        }
        assert.ok(top <= GLIDE.cap, 'past the last value by ' + top.toFixed(0));
        // the engine stops: down to 0 and never below
        g.feed(700, 1000); g.feed(0, 1100);
        for (let t = 1100; t < 4500; t += 17) assert.ok(g.at(t, 0.017) >= 0);
        assert.strictEqual(g.at(4517, 0.017), 0);
        g.reset(0);
        assert.strictEqual(g.at(4000, 0.016), 0);
    },
    'the rev glide, calm: the wandering of a steady cruise hardly moves it, a gear change is followed at once and hardly swung past'() {
        // 1,500 rpm with the wandering of a real engine: some 30 rpm up and down, twice a second and slower, 12 values a second
        const engine = (t) => 1500 + 26 * Math.sin(t / 80) + 18 * Math.sin(t / 230 + 1), dt = 1000 / 30;
        const run = (feel) => {
            const g = new Glide(feel);
            let path = 0, turns = 0, last = null, way = 0, next = 0;
            for (let t = 0; t < 12000; t += dt) {
                if (t >= next) { g.feed(engine(t), t); next += 83; }
                const x = g.at(t, dt / 1000);
                if (t > 2000) { const d = x - last; path += Math.abs(d); if (Math.abs(d) > 0.2) { if (way && Math.sign(d) !== way) turns++; way = Math.sign(d); } }
                last = x;
            }
            return { path: path / 10, turns: turns / 10 };
        };
        let car = 0;
        for (let t = 2000; t < 12000; t += 83) car += Math.abs(engine(t + 83) - engine(t)) / 10;
        const calm = run('calm'), quick = run('quick');
        assert.ok(calm.path < 0.25 * car, 'calm goes ' + calm.path.toFixed(0) + ' rpm a second, the engine ' + car.toFixed(0));
        assert.ok(calm.path < 0.6 * quick.path, 'and quick ' + quick.path.toFixed(0));
        // an upshift, 3,000 to 1,900 rpm in 0.15 s: nearly there 0.35 s after its start, and under it by no more than the last trend's run-on
        Object.keys(FEEL).forEach((feel) => {
            const g = new Glide(feel), rpm = (t) => (t < 1000 ? 3000 : Math.max(1900, 3000 - (t - 1000) / 150 * 1100));
            let next = 0, low = 1e9, at = null;
            for (let t = 0; t < 3000; t += dt) {
                if (t >= next) { g.feed(rpm(t), t); next += 60; }
                const x = g.at(t, dt / 1000);
                low = Math.min(low, x);
                if (at === null && x < 2150) at = t - 1000;
            }
            assert.ok(at !== null && at <= 360, feel + ': most of the way after ' + at + ' ms');
            assert.ok(low >= 1900 - (feel === 'calm' ? 75 : GLIDE.cap), feel + ': down to ' + low.toFixed(0));
        });
        // an unknown word (an old setting): calm
        assert.strictEqual(new Glide('x').look, FEEL.calm);
        // changed on the way: no jump
        const g = new Glide('calm');
        g.feed(2000, 0); g.at(0, 0); g.feed(2600, 100); g.at(133, 0.033);
        const x = g.x; g.feel('quick');
        assert.strictEqual(g.x, x);
        assert.strictEqual(g.look, FEEL.quick);
    },
    'the speed-limit sign in motion: the old one goes, the new one opens a little past its size and settles, its glow fades'() {
        const p = new SignPop(), dt = 33;
        let t = 0;
        const go = (limit, ms) => { const out = []; for (const end = t + ms; t < end;) { t += dt; out.push(p.at(limit, t)); } return out; };
        assert.deepStrictEqual(p.at(50, t), { limit: 50, size: 1, glow: 0 }, 'there already when M Track shows: as it is');
        assert.ok(go(50, 1000).every((s) => s.limit === 50 && s.size === 1 && s.glow === 0));
        const s = go(90, 2000), k = s.findIndex((x) => x.limit === 90);
        assert.ok(k * dt <= POP.outMs + dt, 'the old one is gone after ' + k * dt + ' ms');
        for (let i = 1; i < k; i++) assert.ok(s[i].size < s[i - 1].size && s[i].limit === 50 && s[i].glow === 0);
        assert.strictEqual(s[k].size, 0); assert.strictEqual(s[k].glow, 1);
        const top = Math.max.apply(null, s.map((x) => x.size));
        assert.ok(top > 1.04 && top <= 1.1, 'a little past its size: ' + top);
        for (let i = k + 1; i < s.length; i++) assert.ok(s[i].glow <= s[i - 1].glow && s[i].limit === 90);
        assert.deepStrictEqual(s[s.length - 1], { limit: 90, size: 1, glow: 0 });
        assert.strictEqual(s[k + Math.ceil(POP.inMs / dt)].size, 1, 'at its size when the opening is over');
        // back to the limit it was just leaving: from the size it has, no jump and no glow
        const half = go(50, 66), back = go(90, 400);
        assert.ok(half[1].size > 0 && half[1].size < 0.7);
        assert.ok(back[0].size > half[1].size && back[0].size < 1 && back.every((x) => x.limit === 90 && x.glow === 0) && back[back.length - 1].size === 1);
        // no limit any more: it goes the same way; BMW's own sign in its place: gone at once
        const off = go(0, 400);
        assert.ok(off[1].limit === 90 && off[1].size < 1 && off[off.length - 1].limit === 0 && off[off.length - 1].size === 0);
        assert.strictEqual(go(70, 66)[0].limit, 70, 'the first one after none: it opens');
        go(70, 1500);
        assert.deepStrictEqual(go(null, 33), [{ limit: 0, size: 0, glow: 0 }]);
        // hidden or held up meanwhile, or a clock set back: the sign as it is
        go(70, 1500); t += 5000;
        assert.deepStrictEqual(go(120, 33), [{ limit: 120, size: 1, glow: 0 }]);
        t -= 3000;
        assert.deepStrictEqual(go(80, 33), [{ limit: 80, size: 1, glow: 0 }]);
    },
    'the warning at 3 degrees: once a drive and once each time it gets that cold, when the bar is free'() {
        const D3 = (outside, more) => Object.assign({ outside, running: true, parked: false }, more || {});
        const start = () => { const f = new Frost(); f.t = 1000; f.go = (car, ms, free, taken) => { let on = 0, last = null; for (let i = 0; i < ms; i += 100) { f.t += 100; last = f.at(car, f.t, free !== false, taken); if (last !== null) on += 100; } f.last = last; return on; }; return f; };
        let f = start();
        assert.strictEqual(f.go(D3(3.5), 5000), 0);
        assert.strictEqual(f.go(D3(3), 60000), FROST.showMs, 'for its time, once');
        assert.strictEqual(f.go(D3(-4), 60000), 0);
        assert.strictEqual(f.go(D3(4.5), 5000) + f.go(D3(2.5), 5000), 0, 'not clearly warmer in between');
        assert.strictEqual(f.go(D3(6), 1000) + f.go(D3(2.5), 60000), FROST.showMs, 'and again after it was');
        f = start();
        assert.strictEqual(f.go(D3(2), 3000) + f.go(D3(3.5), 1000), 4000, 'half a degree more does not end it,');
        assert.strictEqual(f.go(D3(7), 1000), 0, 'clearly warmer does');
        // a drive that starts that cold: not before the engine runs
        f = start();
        assert.strictEqual(f.go(D3(-2, { running: false, parked: true }), 30000), 0);
        assert.strictEqual(f.go(D3(-2), 1000), 1000); assert.strictEqual(f.last, -2);
        // the bar is not free yet: it waits, but not for ever; M Track gives way to BMW's own display: that has shown it
        f = start();
        assert.strictEqual(f.go(D3(1), 20000, false), 0);
        assert.strictEqual(f.go(D3(1), 30000), FROST.showMs);
        f = start();
        assert.strictEqual(f.go(D3(1), FROST.waitMs + 1000, false) + f.go(D3(1), 5000), 0);
        f = start();
        assert.strictEqual(f.go(D3(1), 500, false, true) + f.go(D3(1), 5000), 0);
        // the engine stopped at a red light is no new drive; parked for a while, it is
        f = start(); f.go(D3(0), 20000);
        assert.strictEqual(f.go(D3(0, { running: false }), 90000) + f.go(D3(0), 5000), 0);
        assert.strictEqual(f.go(D3(0, { running: false, parked: true }), 30000) + f.go(D3(0), 5000), 0, 'parked for a moment');
        f.go(D3(0, { running: false, parked: true }), FROST.parkedMs + 1000);
        assert.strictEqual(f.go(D3(0), 30000), FROST.showMs);
        // the car says no temperature: nothing, and no error
        f = start();
        [null, undefined, NaN].forEach((x) => assert.strictEqual(f.go(D3(x), 1000), 0));
    },
    'lead only while revving fast, capped'() {
        const l = new Lead();
        assert.strictEqual(l.feed(2000, 0, 60), 2000);
        const v = l.feed(2400, 100, 60, 300);       // 4000 rpm/s
        assert.ok(v > 2400 && v <= 2700, v);
        const l2 = new Lead();
        l2.feed(2000, 0, 60); assert.strictEqual(l2.feed(2050, 100, 60), 2050);   // 500 rpm/s: none
    },
    'simulator: realistic diesel, deterministic, loops'() {
        const s = new DieselSim();
        assert.deepStrictEqual(s.at(27.5), s.at(27.5));
        let max = 0;
        for (let t = 0; t < 60; t += 0.05) max = Math.max(max, s.at(t).rpm);
        assert.ok(max > 4300 && max < C.PROFILES.diesel.redline, max);
        assert.strictEqual(s.at(50).rpm, 0);               // auto start-stop
        assert.strictEqual(Math.round(s.at(66).rpm), Math.round(s.at(12).rpm));   // looped
        const raw = s.raw(27);
        assert.strictEqual(D.rpm(raw['de.bmw.infotainment.vehicle.CDS.statusEngineSpeed2']), Math.round(s.at(27).rpm / 0.25) * 0.25);
        assert.ok(D.speed(raw['de.bmw.infotainment.vehicle.Vehicle2.statusCarSpeed2']) > 80);
    },
};
