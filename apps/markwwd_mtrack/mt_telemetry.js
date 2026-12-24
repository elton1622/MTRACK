'use strict';
/**
 * mt_telemetry.js - the latest valid value of each signal, with when it came. Node 8.
 *
 *   const t = new Telemetry(now);
 *   t.set('speed', 42.5);          a valid value (null: the car said invalid - kept as invalid, time not moved)
 *   t.status('speed', 1000)        'present' | 'stale' | 'missing'
 *   t.held('mode', 500)            the value; one marked invalid a moment ago (under 500 ms): the last valid one still
 *   t.drop(iface)                  its provider is gone: the values it sent (t.from while they were set) are null; -> their keys
 *   t.snapshot(500)                { speed, rpm, ... } of the values (null where none), the ones in STEADY held like that
 */

const { mono } = require('./mt_clock');

const KEYS = ['speed', 'rpm', 'coolant', 'oil', 'stage', 'gear', 'program', 'mode', 'engine', 'fuelL', 'rangeKm', 'outside',
    'consumption', 'avgSpeed', 'tripKm', 'tripMin', 'clock', 'dayNight', 'ccCount', 'bcSel', 'stalk', 'odoKm', 'tyreP', 'tyreT', 'tyreTarget', 'gearBox', 'gearSel', 'gearProg', 'doors', 'ccText', 'torque', 'boost'];

/** The readouts that keep their last value over a short gap. Never speed or rpm: M Track leaves at once without them. */
const STEADY = ['coolant', 'oil', 'stage', 'gear', 'mode', 'fuelL', 'rangeKm', 'outside', 'consumption', 'avgSpeed', 'tripKm', 'tripMin', 'clock', 'tyreP', 'tyreT', 'tyreTarget', 'torque', 'boost'];

class Telemetry {
    constructor(now) {
        this.now = now || mono;
        this.v = Object.create(null);
        this.at = Object.create(null);      // ms of the last valid value
        this.seen = Object.create(null);    // ms of the last message at all (valid or not)
        this.count = Object.create(null);
        this.from = null;                   // the interface whose values are being set
        this.src = Object.create(null);     // key -> the interface its last value came from
        this.gone = Object.create(null);    // key -> { v, at }: the last valid value, and when the car took it back
        KEYS.forEach((k) => { this.v[k] = null; });
    }
    set(key, value) {
        const t = this.now();
        this.seen[key] = t;
        this.src[key] = this.from;
        this.count[key] = (this.count[key] || 0) + 1;
        if (value === null || value === undefined || (typeof value === 'number' && !isFinite(value))) {
            if (this.v[key] !== null && this.v[key] !== undefined) this.gone[key] = { v: this.v[key], at: t };
            this.v[key] = null;
            return;
        }
        this.v[key] = value;
        this.at[key] = t;
    }
    get(key) { return this.v[key]; }
    drop(iface, but) {
        const keys = KEYS.filter((k) => this.src[k] === iface && this.v[k] !== null && (but || []).indexOf(k) < 0);
        keys.forEach((k) => { this.v[k] = null; delete this.gone[k]; });
        return keys;
    }
    held(key, ms) {
        const v = this.v[key], g = this.gone[key];
        if (v !== null || !g) return v;
        const age = this.now() - g.at;
        return age >= 0 && age < ms ? g.v : null;
    }
    validAt(key) { return this.at[key] === undefined ? null : this.at[key]; }
    status(key, staleMs) {
        const a = this.at[key];
        if (a === undefined) return this.seen[key] === undefined ? 'missing' : 'invalid';
        const t = this.now();
        if (this.v[key] === null) return 'invalid';
        return t - a > staleMs || t < a ? 'stale' : 'present';
    }
    snapshot(holdMs) {
        const o = {};
        KEYS.forEach((k) => { o[k] = this.v[k]; });
        if (holdMs) STEADY.forEach((k) => { o[k] = this.held(k, holdMs); });
        return o;
    }
    /** For Diagnostics: [key, status, value, messages]. */
    table(staleMs) { return KEYS.map((k) => [k, this.status(k, staleMs[k] || 5000), this.v[k], this.count[k] || 0]); }
}

module.exports = { Telemetry, KEYS };
