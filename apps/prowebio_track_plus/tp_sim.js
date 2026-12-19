'use strict';
/**
 * tp_sim.js - simulated diesel telemetry for the parked demo and the emulator. Deterministic: the same time
 * gives the same values, so screenshots repeat. Node 8.
 *
 * A G21 320d-like driveline, from public figures: 8-speed automatic (ratios 5.25 3.36 2.172 1.72 1.316 1.0
 * 0.822 0.64), final drive 2.81, 0.32 m tyre radius, idle about 800 rpm. The script: engine start, idle in P,
 * D, a calm pull to 55 km/h with early diesel upshifts, cruise, a kickdown and a full pull through 3rd to 5th
 * with upshifts at 4450 rpm (the shift lights flash), coast, braking to a stop, auto start-stop (engine off:
 * rpm 0, a valid value) and a restart. After the first 6 s it loops over 6..60 s.
 *
 * The demo is clearly marked DEMO on the cluster and plays only while the car is parked (tp_engine.js).
 *
 *   const sim = new DieselSim({ oilStart: 45 });
 *   sim.at(t)      -> engineering values at t seconds
 *   sim.raw(t)     -> the same as the car's raw SOME/IP fields (for the emulator's feed)
 */

const RATIOS = [5.25, 3.36, 2.172, 1.72, 1.316, 1.0, 0.822, 0.64];
const FD = 2.81, K = 60 / (2 * Math.PI * 0.32);          // rpm per (m/s) per unit of ratio
const DT = 0.01, LOOP_FROM = 6, LOOP_TO = 60, IDLE = 800;
const rpmOf = (v, g) => v * K * RATIOS[g - 1] * FD;

function build() {
    const n = Math.round(LOOP_TO / DT) + 1;
    const rpm = new Float32Array(n), spd = new Float32Array(n), gear = new Int8Array(n), stage = new Uint8Array(n), load = new Float32Array(n);
    let v = 0, g = 1, rpmNow = 0, shiftUntil = -1;
    const up = (limit) => { if (g < 8 && rpmOf(v, g) >= limit) { g++; shiftUntil = t + 0.25; } };
    const down = (limit) => { while (g > 1 && rpmOf(v, g) < limit) g--; };
    let t = 0;
    for (let i = 0; i < n; i++, t = i * DT) {
        let st = 'D', target = IDLE, a = 0, l = 0.1;
        if (t < 6) {
            st = 'P'; g = 1;
            if (t < 0.8) target = 0;
            else if (t < 1.4) target = 220;
            else if (t < 1.9) target = 1150;
            else target = IDLE + 25 * Math.sin(t * 3.1);
        } else if (t < 6.5) {
            target = 760;
        } else if (t < 17.4) {
            a = 1.4; l = 0.35; up(1900);
        } else if (t < 24) {
            a = 0; l = 0.18; up(1400); down(1150);
        } else if (t < 24.6) {
            a = 0.5; l = 0.9; if (g > 3) { g = 3; shiftUntil = t + 0.3; }
        } else if (t < 34.4) {
            a = [3.6, 3.6, 3.6, 2.8, 2.1, 1.6, 1.2, 1.0][g - 1]; l = 1.0;
            up(4450);
        } else if (t < 36) {
            a = -0.2; l = 0; up(2300);
        } else if (t < 46) {
            a = -4.0; l = 0; down(1150);
        } else if (t < 48) {
            v = 0; g = 1; target = IDLE;
        } else if (t < 54) {
            v = 0; g = 1; target = 0; l = 0;                   // auto start-stop: the engine is off
        } else if (t < 54.6) {
            target = 1050;
        } else {
            target = IDLE + 20 * Math.sin(t * 2.7);
        }
        v = Math.max(0, v + a * DT);
        if (t >= 46 && t < 48) v = 0;
        if (st === 'D' && v > 0.3) {
            target = Math.max(IDLE * 0.95, rpmOf(v, g));
            if (t < shiftUntil) target *= 1.0;               // the shift itself: the follower below eases it
        }
        // the engine follows its target with a little inertia (faster when dropping on an upshift)
        const k = target < rpmNow ? 14 : 10;
        rpmNow += (target - rpmNow) * Math.min(1, k * DT);
        if (target === 0 && rpmNow < 30) rpmNow = 0;          // a stopped engine reads exactly 0
        rpm[i] = Math.max(0, rpmNow + (st === 'D' && v > 0.3 ? 6 * Math.sin(t * 37) : 0));
        spd[i] = v * 3.6;
        gear[i] = st === 'P' ? 0 : g;
        stage[i] = st === 'P' ? 0 : 3;
        load[i] = l;
    }
    return { rpm, spd, gear, stage, load, n };
}

let TABLE = null;

class DieselSim {
    constructor(o) {
        o = o || {};
        if (!TABLE) TABLE = build();
        this.oilStart = typeof o.oilStart === 'number' ? o.oilStart : 45;
        this.coolStart = typeof o.coolantStart === 'number' ? o.coolantStart : 60;
        this.fuelStart = typeof o.fuelL === 'number' ? o.fuelL : 38;
        this.clockStart = o.clock || { h: 7, m: 42 };
        this.outside = typeof o.outside === 'number' ? o.outside : 4.5;
    }
    _idx(t) {
        let u = Math.max(0, t);
        if (u >= LOOP_TO) u = LOOP_FROM + ((u - LOOP_FROM) % (LOOP_TO - LOOP_FROM));
        return Math.min(TABLE.n - 1, Math.round(u / DT));
    }
    at(t) {
        const i = this._idx(t), T = TABLE;
        const running = T.rpm[i] > 150;
        const oil = Math.min(104, this.oilStart + 0.6 * t);
        const coolant = Math.min(90, this.coolStart + 0.9 * t);
        const fuelL = Math.max(0, this.fuelStart - 0.002 * t);
        const mins = this.clockStart.h * 60 + this.clockStart.m + Math.floor(t / 60);
        return {
            rpm: T.rpm[i], speed: T.spd[i], gear: T.gear[i], stage: T.stage[i] === 0 ? 'P' : 'D',
            oil, coolant, fuelL, rangeKm: Math.round(fuelL * 100 / 5.9), outside: this.outside,
            consumption: 5.9, avgSpeed: 47, tripKm: Math.round(23 + t * 0.012), tripMin: 31 + Math.floor(t / 60),
            clock: { h: Math.floor(mins / 60) % 24, m: mins % 60 }, running, load: T.load[i],
        };
    }
    /** The car's raw fields for t, keyed 'interface.field'. */
    raw(t) {
        const d = this.at(t);
        return {
            'de.bmw.infotainment.vehicle.CDS.statusEngineSpeed2': { actualValueRPMEngineCrankshaft: Math.round(d.rpm / 0.25) },
            'de.bmw.infotainment.vehicle.Vehicle2.statusCarSpeed2': { speedVehicleCentreOfGravity: Math.round(d.speed / 0.015625) },
            'de.bmw.infotainment.vehicle.CDS.statusEngineTemperature': { temperatureEngineDrive: Math.round(d.coolant + 48), temperatureEngineOilDrive: Math.round(d.oil + 48) },
            'de.bmw.infrastructure.VehicleInformation.statusGearboxDrive': { statusActualGearDrive: d.gear > 0 ? 'G' + d.gear : 'N_OR_P', statusActualStageDrive: d.stage },
            'de.bmw.infotainment.KombiIF.statusRangeTankStatus': { fluidLevelFuelTank: Math.round(d.fuelL), range: d.rangeKm },
            'de.bmw.infrastructure.EnvironmentalInformation.ExteriorTemperature': { temperatureExterior: Math.round((d.outside + 40) / 0.5) },
            'de.bmw.infotainment.KombiIF.statusBordcomputerAverage': { consumptionAverage1BC1: Math.round(d.consumption * 10), statusUnitOfMeasurementConsumptionBC: 1,
                speedAverage1BC1: d.avgSpeed * 10, statusUnitOfMeasurementSpeedBC: 'KMH' },
            'de.bmw.infotainment.KombiIF.statusBordcomputerTravelData': { wayPassed: d.tripKm, rideDurationHours: Math.floor(d.tripMin / 60), rideDurationMinutes: d.tripMin % 60 },
            'de.bmw.infotainment.KombiIF.statusShowTimeDate': { displayHour: d.clock.h, displayMinute: d.clock.m, displaySecond: 0, statusDisplayClockTimeDate: 0 },
        };
    }
}
DieselSim.LOOP = [LOOP_FROM, LOOP_TO];
DieselSim.RATIOS = RATIOS;

module.exports = { DieselSim };
