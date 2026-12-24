'use strict';
/**
 * mt_decode.js - the car's raw SOME/IP values to engineering units. Pure, Node 8. Every decoder returns null
 * for a value the car marks invalid, or one it does not send in a shape we know: M Track never invents a
 * number. Field names, scalings and enums: docs/RESEARCH.md (each with its source).
 */

const num = (v) => typeof v === 'number' && isFinite(v);
/** A plain object's member, or the value itself when the car sent the member alone. */
function member(v, key) {
    if (v && typeof v === 'object') return v[key];
    return v;
}
/** An enum that may come as its number or its name: a number stays, a numeric string becomes a number. */
function enumOf(x) {
    if (typeof x === 'string') {
        const t = x.trim();
        if (/^\d+$/.test(t)) return Number(t);
        return t.toUpperCase();
    }
    return x;
}

/** CDS.statusEngineSpeed2.actualValueRPMEngineCrankshaft: x0.25 rpm, 65535 invalid. */
function rpm(v) {
    const r = member(v, 'actualValueRPMEngineCrankshaft');
    if (!num(r) || r < 0 || r >= 65535) return null;
    return r * 0.25;
}

/** Vehicle2.statusCarSpeed2.speedVehicleCentreOfGravity: x0.015625 km/h, 65535 invalid. */
function speed(v) {
    const r = member(v, 'speedVehicleCentreOfGravity');
    if (!num(r) || r < 0 || r >= 65535) return null;
    return r * 0.015625;
}

/** CDS.statusEngineTemperature: x1 - 48 degC, 255 invalid. */
function temp48(r) { return num(r) && r >= 0 && r < 255 ? r - 48 : null; }
function engineTemps(v) {
    if (!v || typeof v !== 'object') return { coolant: null, oil: null };
    return { coolant: temp48(v.temperatureEngineDrive), oil: temp48(v.temperatureEngineOilDrive) };
}

const GEARS = { G1: 1, G2: 2, G3: 3, G4: 4, G5: 5, G6: 6, G7: 7, G8: 8, G9: 9, G10: 10, R: -1, N_OR_P: 0 };
const STAGES = { P: 'P', R: 'R', N: 'N', D: 'D', 1: 'P', 2: 'R', 3: 'N', 4: 'D' };

/** VehicleInformation.statusGearboxDrive: { stage 'P'|'R'|'N'|'D'|null, gear -1 (R), 0 (N/P), 1..10, null }. */
function gearbox(v) {
    if (!v || typeof v !== 'object') return { stage: null, gear: null };
    let g = enumOf(v.statusActualGearDrive), gear = null;
    if (num(g)) gear = g >= 3 && g <= 12 ? g - 2 : g === 1 ? -1 : g === 2 ? 0 : null;
    else if (typeof g === 'string' && Object.prototype.hasOwnProperty.call(GEARS, g)) gear = GEARS[g];
    const st = enumOf(v.statusActualStageDrive);
    const stage = Object.prototype.hasOwnProperty.call(STAGES, st) ? STAGES[st] : null;
    return { stage, gear };
}

/** VehicleInformation.DataPowerTrain2.statusGearSelectionDrive: 1 N, 2 R, 3 P, 5..13 D1..D9 (names N R P, _1.._9). */
function gearSelection(v) {
    let n = enumOf(member(v, 'statusGearSelectionDrive'));
    if (typeof n === 'string') n = /^_[1-9]$/.test(n) ? 4 + Number(n.charAt(1)) : { N: 1, R: 2, P: 3, NP: 4 }[n];
    if (n === 1) return { stage: 'N', gear: 0 };
    if (n === 2) return { stage: 'R', gear: -1 };
    if (n === 3) return { stage: 'P', gear: 0 };
    if (num(n) && n >= 5 && n <= 13) return { stage: 'D', gear: n - 4 };
    return null;
}

/** A member as the car says it, for Diagnostics: its name or its number, or null. */
function rawOf(v, key) { const raw = member(v, key); return raw === undefined || raw === null ? null : typeof raw === 'object' ? JSON.stringify(raw).slice(0, 40) : String(raw); }

/**
 * MDrive.dataDisplayGearbox.displayProgramGearbox: the shifter programme, 'S' or 'M' (else null: plain D). 1 and 2, or by
 * name: S_MINUS_PROGRAMM, M_MINUS_PROGRAMM; another name counts by its first word (S or DS, M).
 */
function program(v) {
    const p = enumOf(member(v, 'displayProgramGearbox'));
    if (p === 1 || /^D?S(_|$)/.test(p)) return 'S';
    if (p === 2 || /^M(_|$)/.test(p)) return 'M';
    return null;
}
function programRaw(v) { return rawOf(v, 'displayProgramGearbox'); }

/**
 * FES.statusFESVehicleDynamicSwitchHMI.actualValueModeDrivingExperience -> one of M Track's mode slots:
 * 'ecopro', 'comfort', 'comfortplus', 'sport', 'sportind', 'sportplus', 'adaptive', or null (none / unknown).
 * Wire numbers: 1 Sport, 2 Sport+, 3 Sport Individual, 4 Comfort, 5 Comfort+, 6 Comfort Individual,
 * 7 Eco Pro, 8 Eco Pro+, 9 Eco Pro Individual, 10 Adaptive; plug-in hybrids 15..23 (bimmer-lab hud.js,
 * from the kit's live_data). Names come with or without PHEV_.
 */
const MODE_NAMES = {
    1: 'SPORT_DYNAMIC', 2: 'SPORT_EXPERT', 3: 'SPORT_INDIVIDUAL', 4: 'COMFORT', 5: 'COMFORT_PLUS', 6: 'COMFORT_INDIVIDUAL',
    7: 'ECO_PRO_EFFICIENT', 8: 'ECO_PRO_PLUS', 9: 'ECO_PRO_INDIVIDUAL', 10: 'ADAPTIVE',
    15: 'PHEV_SPORT_STANDARD', 16: 'PHEV_SPORT_INDIVIDUAL', 17: 'PHEV_HYBRID_STANDARD', 18: 'PHEV_HYBRID_ECO',
    19: 'PHEV_HYBRID_COMFORT', 20: 'PHEV_ELECTRIC_STANDARD', 21: 'PHEV_ELECTRIC_INDIVIDUAL', 22: 'PHEV_BATTERYCONTROL',
    23: 'PHEV_SPORT_PLUS',
};
function driveModeRaw(v) { return rawOf(v, 'actualValueModeDrivingExperience'); }
function driveMode(v) {
    const raw = enumOf(member(v, 'actualValueModeDrivingExperience'));
    let name = num(raw) ? MODE_NAMES[raw] : typeof raw === 'string' ? raw : null;
    if (!name) return null;
    name = name.replace(/^PHEV_/, '');
    if (/^SPORT_(EXPERT|PLUS)/.test(name)) return 'sportplus';
    if (/^SPORT_INDIVID/.test(name)) return 'sportind';
    if (/^SPORT/.test(name)) return 'sport';
    if (/^ECO|HYBRID_ECO/.test(name)) return 'ecopro';
    if (/^ADAPTIVE/.test(name)) return 'adaptive';
    if (/^COMFORT_PLUS/.test(name)) return 'comfortplus';
    if (/^COMFORT|^HYBRID|^ELECTRIC|^BATTERY/.test(name)) return 'comfort';
    return null;
}

/**
 * Vehicle2.statusVehiclePartType.typeEngine (VehicleTypes.TypeEngine, as the kit's engine.js reads it): 'diesel'
 * (6, 7, DIESEL_*), 'petrol' (4, 5, 8, 9, BENZIN_* / OTTO_*, ELEKTROMOTOR, HYBRIDMOTOR: the petrol scale), else null
 * (0 no information, 15 invalid, any other number: unknown, so the profile stays as it was).
 */
function engineType(v) {
    const t = enumOf(member(v, 'typeEngine'));
    if (t === 6 || t === 7 || (typeof t === 'string' && t.indexOf('DIESEL') === 0)) return 'diesel';
    if (t === 4 || t === 5 || t === 8 || t === 9) return 'petrol';
    if (typeof t === 'string' && /^(OTTO|PETROL|BENZIN|GASOLINE|ELEKTROMOTOR|HYBRIDMOTOR)/.test(t)) return 'petrol';
    return null;
}

/** KombiIF.statusRangeTankStatus: fuel litres (255 none), range km (4095 none), odometer km (16777215 none). */
function tank(v) {
    if (!v || typeof v !== 'object') return { fuelL: null, rangeKm: null, odoKm: null };
    const f = v.fluidLevelFuelTank, r = v.range, m = v.mileageKilometre;
    return { fuelL: num(f) && f >= 0 && f < 255 ? f : null, rangeKm: num(r) && r >= 0 && r < 4095 ? r : null,
        odoKm: num(m) && m >= 0 && m < 16777215 ? Math.floor(m) : null };
}

const CORNERS = ['FL', 'FR', 'RL', 'RR'];
/**
 * TPMS pressures (statusTyrePressure.actualValuePressureTyre..H, statusTargetTyrePressure.targetPressureTyre..H):
 * x0.1 in the unit the car displays, 65532 and up invalid. An inflated tyre's value says the unit for sure (bar
 * 1..6.5, psi 14..65, kPa 100..600 do not overlap); a low one does not (0.8 is bar, or psi, or kPa). So:
 *   tyreUnit(raw)        'bar' | 'psi' | 'kpa' when the value says so for sure, else null
 *   tyreBar(raw, unit)   -> { bar, unit }: in the unit given (once known, a flat tyre reads as one), or, with
 *                        none known yet, only a value that says its unit for sure; else null
 */
function tyreUnit(raw) {
    if (!num(raw) || raw <= 0 || raw >= 65532) return null;
    const v = raw / 10;
    if (v >= 1 && v <= 6.5) return 'bar';
    if (v >= 14 && v <= 65) return 'psi';
    if (v >= 100 && v <= 600) return 'kpa';
    return null;
}
function tyreBar(raw, unit) {
    if (!num(raw) || raw <= 0 || raw >= 65532) return null;
    const u = unit || tyreUnit(raw), v = raw / 10;
    if (u === 'bar' && v <= 6.5) return { bar: v, unit: u };
    if (u === 'psi' && v <= 95) return { bar: v / 14.5038, unit: u };
    if (u === 'kpa' && v <= 650) return { bar: v / 100, unit: u };
    return null;
}
/**
 * { FL, FR, RL, RR } in bar (null each where invalid), unit: the unit (given, or the first corner that says it; another
 * one than given when every tyre with a value, two at least, says that one: the driver changed it), psi: that unit is psi;
 * prefix: the fields' stem.
 */
function tyrePressures(v, prefix, unit) {
    const raw = (c) => (v && typeof v === 'object' ? v[prefix + c + 'H'] : null);
    let u = unit || null;
    for (let i = 0; !u && i < CORNERS.length; i++) u = tyreUnit(raw(CORNERS[i]));
    const says = CORNERS.map(raw).filter((r) => num(r) && r > 0 && r < 65532).map(tyreUnit);
    if (says.length > 1 && says[0] && says.every((x) => x === says[0])) u = says[0];
    const out = { unit: u, psi: u === 'psi' };
    CORNERS.forEach((c) => { const x = u ? tyreBar(raw(c), u) : null; out[c] = x ? x.bar : null; });
    return out;
}
/** TPMS statusTyreTemperature.actualValueTemperatureTyre..H: raw - 40 in the car's degrees (F where it shows psi). */
function tyreTemps(v, fahrenheit) {
    const out = {};
    CORNERS.forEach((c) => {
        const r = v && typeof v === 'object' ? v['actualValueTemperatureTyre' + c + 'H'] : null;
        let t = num(r) && r >= 0 && r < 65532 ? r - 40 : null;
        if (t !== null && fahrenheit) t = (t - 32) * 5 / 9;
        out[c] = t !== null && t >= -45 && t <= 160 ? t : null;
    });
    return out;
}
/** Whether any corner holds a value. */
function anyCorner(o) { return !!o && CORNERS.some((c) => num(o[c])); }

/** EnvironmentalInformation.ExteriorTemperature.temperatureExterior: x0.5 - 40 degC, 255 invalid. */
function ambient(v) {
    const r = member(v, 'temperatureExterior');
    return num(r) && r >= 0 && r < 255 ? r * 0.5 - 40 : null;
}

/** The BC consumption unit as l/100 km from the car's enum (1 l/100 km, 2 mpg UK, 3 mpg US, 4 km/l, 7 invalid). */
function toL100(value, unit) {
    if (!num(value) || value <= 0 || value >= 6553) return null;
    const u = enumOf(unit);
    if (u === 7 || (typeof u === 'string' && /UNGUELTIG|UNBEFUELLT|INVALID/.test(u))) return null;
    if (u === 3 || (typeof u === 'string' && /MPG_?_?US/.test(u))) return 235.214583 / value;
    if (u === 2 || (typeof u === 'string' && /MPG_?_?UK/.test(u))) return 282.480936 / value;
    if (u === 4 || (typeof u === 'string' && /KM_?_?S?_?_?L/.test(u))) return 100 / value;
    return value;
}

/** KombiIF.statusBordcomputerAverage: average consumption (l/100 km) and average speed (km/h), x0.1. */
function bcAverage(v) {
    const out = { consumption: null, avgSpeed: null };
    if (!v || typeof v !== 'object') return out;
    const c = v.consumptionAverage1BC1;             // (BC2's is another trip's: none rather than that one)
    if (num(c) && c > 0 && c < 4095) out.consumption = toL100(c * 0.1, v.statusUnitOfMeasurementConsumptionBC);
    const s = v.speedAverage1BC1;
    if (num(s) && s >= 0 && s < 4095) {
        const su = enumOf(v.statusUnitOfMeasurementSpeedBC);
        const mph = su === 2 || (typeof su === 'string' && /MPH/.test(su));
        out.avgSpeed = s * 0.1 * (mph ? 1.609344 : 1);
    }
    return out;
}

/** KombiIF.statusBordcomputerTravelData: distance (km) and time (minutes) of the trip. */
function bcTravel(v) {
    const out = { tripKm: null, tripMin: null };
    if (!v || typeof v !== 'object') return out;
    if (num(v.wayPassed) && v.wayPassed >= 0 && v.wayPassed < 65535) out.tripKm = v.wayPassed;
    const h = v.rideDurationHours, m = v.rideDurationMinutes;
    if (num(h) && h >= 0 && h < 4095 && num(m) && m >= 0 && m < 60) out.tripMin = h * 60 + m;
    return out;
}

/**
 * KombiIF.statusShowTimeDate: the time the cluster shows, { h, m, s } or null. statusDisplayClockTimeDate is odd
 * while the cluster shows the time, even while it shows --:--, 15 not filled in (the kit's carclock.js).
 */
function clock(v) {
    if (!v || typeof v !== 'object') return null;
    const st = v.statusDisplayClockTimeDate;
    if (num(st) && (st === 15 || st % 2 !== 1)) return null;
    const h = v.displayHour, m = v.displayMinute, s = v.displaySecond;
    if (!num(h) || !num(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
    return { h, m, s: num(s) && s >= 0 && s < 60 ? s : 0 };
}

/** body.Light.IndicatorSteeringColumn.operationColumnStalks: the raw bit field (0..254), or null. */
function stalk(v) {
    const r = member(v, 'operationColumnStalks');
    return num(r) && r >= 0 && r < 255 ? r : null;
}
const STALK_BC = 0x40;

/** KombiIF.statusKombiSelection: the BC page the cluster shows (an id that changes on each BC press), or null. */
function bcSelection(v) {
    if (!v || typeof v !== 'object') return null;
    const b = v.statusActivationInstrumentPackBC;
    return num(b) && b >= 0 && b < 2147483647 ? b : null;
}

/**
 * CheckControlMaster.basicList's entries, as BMW's own apps read them: [{ id: ccmId, active }] where active is
 * activeState AKTIV (or 0), wherever they sit in the value. [] for an empty list; null when no entry has a ccmId
 * (another shape: ccCount() then).
 */
function ccEntries(v) {
    if (Array.isArray(v) && !v.length) return [];
    const out = [];
    const walk = (o, depth) => {
        if (!o || typeof o !== 'object' || depth > 4) return;
        if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
        if (o.ccmId !== undefined && o.ccmId !== null) {
            const a = enumOf(o.activeState);
            out.push({ id: String(o.ccmId), active: a === 'AKTIV' || a === 0 });
            return;
        }
        Object.keys(o).forEach((k) => walk(o[k], depth + 1));
    };
    walk(v, 0);
    if (out.length) return out;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
        const keys = Object.keys(v);
        if (!keys.length || (keys.length === 1 && Array.isArray(v[keys[0]]) && !v[keys[0]].length)) return [];
    }
    return null;
}
/** How many entries a Check Control list of another shape holds (an array, or an object holding one), or null. */
function ccCount(v) {
    if (Array.isArray(v)) return v.length;
    if (v && typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) if (Array.isArray(v[keys[i]])) return v[keys[i]].length;
        if (num(v.count)) return v.count;
        return keys.length ? null : 0;
    }
    return null;
}

/**
 * body.DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus: each door's switch (open: 1 or a name ending
 * _OFFEN; the kit's ambient_config reads them so) -> { FL, FR, RL, RR } booleans, or null when none of the four
 * is in the value. The car is left-hand drive: the driver's door is front left.
 */
const DOOR_FIELDS = { FL: 'statusDoorSwitchDRD', FR: 'statusDoorSwitchPSD', RL: 'statusDoorSwitchDRDR', RR: 'statusDoorSwitchPSDR' };
function doors(v) {
    if (!v || typeof v !== 'object') return null;
    const out = {};
    let any = false;
    Object.keys(DOOR_FIELDS).forEach((c) => {
        const x = enumOf(v[DOOR_FIELDS[c]]);
        if (x !== undefined && x !== null) any = true;
        out[c] = x === 1 || (typeof x === 'string' && /_OFFEN$|^OFFEN$|^OPEN$/.test(x));
    });
    return any ? out : null;
}
/** The open doors as a bit field for the cluster (1 FL, 2 FR, 4 RL, 8 RR). */
function doorMask(d) { return d ? (d.FL ? 1 : 0) + (d.FR ? 2 : 0) + (d.RL ? 4 : 0) + (d.RR ? 8 : 0) : 0; }

/**
 * KombiInterface_2.ccList / newCCMessage: the Check Control messages' own names as the cluster has them, wherever
 * they sit in the value: [{ id, name, color }] (cCIdentifer (sic) or cCIdentifier, cCShortName or cCName, cCColor;
 * the kit's dtc_scanner reads them so). [] when the value holds none.
 */
function ccNames(v) {
    const out = [];
    const walk = (o, depth) => {
        if (!o || typeof o !== 'object' || depth > 5) return;
        if (Array.isArray(o)) { o.forEach((x) => walk(x, depth + 1)); return; }
        const id = o.cCIdentifer !== undefined ? o.cCIdentifer : o.cCIdentifier, nm = o.cCShortName || o.cCName;
        if (id !== undefined && id !== null && typeof nm === 'string' && nm.trim()) out.push({ id: String(id), name: nm.trim(), color: enumOf(o.cCColor) });
        Object.keys(o).forEach((k) => walk(o[k], depth + 1));
    };
    walk(v, 0);
    return out;
}
/** The id of the (last) message in a newCCMessage value, named or not, or null. */
function ccId(v) {
    let id = null;
    const walk = (o, depth) => {
        if (!o || typeof o !== 'object' || depth > 5) return;
        const x = o.cCIdentifer !== undefined ? o.cCIdentifer : o.cCIdentifier !== undefined ? o.cCIdentifier : o.ccmId;
        if (x !== undefined && x !== null && typeof x !== 'object') id = String(x);
        Object.keys(o).forEach((k) => walk(o[k], depth + 1));
    };
    walk(v, 0);
    return id;
}
/** Whether a newCCMessage value has no message in it: id 0 without a name, or nothing in it at all. One of another form is a message. */
function ccEmpty(v) {
    const id = ccId(v);
    if (id !== null) return id === '0' && !ccNames(v).length;
    const nothing = (x) => !x || (typeof x === 'object' && Object.keys(x).every((k) => nothing(x[k])));
    return nothing(v);
}
/** Whether a Check Control colour is the red one (1 or a name with RED / ROT), else amber. */
function ccRed(color) { return color === 1 || (typeof color === 'string' && /RED|ROT/.test(color)); }

/**
 * Vehicle.statusDayNightChangeOver.dayNightChangeOver: 'day' (TAG, 1), 'night' (NACHT, 2), null (0 KEINE_AENDERUNG
 * "no change", invalid: the caller keeps what it had).
 */
/** FES.statusActualValueTorque2.actualValueTorqueCrankshaft: x0.5 - 1023.5 Nm, 4095+ invalid. */
function torque(v) {
    const r = member(v, 'actualValueTorqueCrankshaft');
    if (!num(r) || r < 0 || r >= 4095) return null;
    return Math.max(0, r * 0.5 - 1023.5);
}

function dayNight(v) {
    const r = enumOf(member(v, 'dayNightChangeOver'));
    if (r === 'TAG' || r === 'DAY' || r === 1) return 'day';
    if (r === 'NACHT' || r === 'NIGHT' || r === 2) return 'night';
    return null;
}

module.exports = {
    rpm, speed, engineTemps, gearbox, gearSelection, program, programRaw, rawOf, driveMode, driveModeRaw, engineType, tank, ambient,
    CORNERS, tyreUnit, tyreBar, tyrePressures, tyreTemps, anyCorner,
    toL100, bcAverage, bcTravel, clock, stalk, STALK_BC, bcSelection, ccEntries, ccCount, dayNight, MODE_NAMES,
    doors, doorMask, ccNames, ccId, ccEmpty, ccRed, torque,
};
