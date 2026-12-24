'use strict';
/**
 * mt_signals.js - M Track's read-only subscriptions to the car (SOME/IP, through the MGU App Kit's signals.js).
 * Node 8.
 *
 * Nothing here writes to the car: every interface is subscribed (notifications) or read (getters). The BC
 * button is only watched; the factory button keeps working as it always does.
 *
 *   const sig = new Signals({ source, log, guard, onSignal, now });
 *   sig.start()        subscribes, one interface after another (the native binding wants that); one that fails is tried
 *                      again every TIMING.resubMs
 *   sig.poll(key)      asks the car for a value now (speed, rpm: when no notification came lately; the tyres)
 *   sig.stop()
 *   sig.status()       { iface: 'available' | 'waiting' | 'error: ...' }
 *   sig.up(iface)      its provider is there; sig.since(iface): when it was subscribed, null before; sig.tells(): the
 *                      binding says who is there
 *
 * source: the kit's signals module ({ watch(iface, instance, handlers, log) }), or the emulator's feed
 * (mt_emufeed.js) when MTRACK_EMU_FEED is set - never on a car.
 */

const C = require('./mt_config');
const { mono } = require('./mt_clock');

const CC_IFACE = 'de.bmw.infotainment.checkcontrol.CheckControlMaster', KI_IFACE = 'de.bmw.infotainment.KombiInterface_2';

/**
 * [interface, instance, [fields]]: must match app.json "signals" and "signalsToTry" (test/app_manifest.test.js checks
 * it). What "signalsToTry" names is in the app's interface configs only where the build's trial on the head unit took
 * it (tools/build_app.py): a field the configs lack is not subscribed.
 */
const SUBSCRIPTIONS = [
    ['de.bmw.infotainment.vehicle.Vehicle2', '1', ['statusCarSpeed2', 'statusVehiclePartType']],
    ['de.bmw.infotainment.vehicle.CDS', '1', ['statusEngineSpeed2', 'statusEngineTemperature']],
    ['de.bmw.infrastructure.VehicleInformation', '1', ['statusGearboxDrive', 'DataPowerTrain2']],
    ['de.bmw.infotainment.drivingexcitement.FES', '1', ['statusFESVehicleDynamicSwitchHMI', 'statusActualValueTorque2']],
    [CC_IFACE, '1', ['basicList']],
    [KI_IFACE, '1', ['newCCMessage', 'ccList']],
    ['de.bmw.infotainment.KombiIF', '1', ['statusRangeTankStatus', 'statusBordcomputerAverage', 'statusBordcomputerTravelData', 'statusShowTimeDate', 'statusKombiSelection']],
    ['de.bmw.infrastructure.EnvironmentalInformation', '1', ['ExteriorTemperature']],
    ['de.bmw.body.Light', '1', ['IndicatorSteeringColumn']],
    ['de.bmw.infotainment.vehicle.Vehicle', '1', ['statusDayNightChangeOver']],
    ['de.bmw.infotainment.misc.MDrive', '1', ['dataDisplayGearbox']],
    ['de.bmw.infotainment.vehicle.TPMS', '1', ['statusTyrePressure', 'statusTyreTemperature', 'statusTargetTyrePressure']],
    ['de.bmw.body.DoorsWindowsRoofMirrors', '1', ['CentralLockingSystemAndPanelStatus']],
];
/**
 * Fields polled through their getter: speed and rpm when no notification came for a while; the tyres every
 * TIMING.tyrePollMs (the car is not known to notify them: BMW's own screens read them).
 */
const POLL = {
    speed: ['de.bmw.infotainment.vehicle.Vehicle2', 'statusCarSpeed2'],
    rpm: ['de.bmw.infotainment.vehicle.CDS', 'statusEngineSpeed2'],
    tyreP: ['de.bmw.infotainment.vehicle.TPMS', 'statusTyrePressure'],
    tyreT: ['de.bmw.infotainment.vehicle.TPMS', 'statusTyreTemperature'],
    tyreTarget: ['de.bmw.infotainment.vehicle.TPMS', 'statusTargetTyrePressure'],
};

class Signals {
    constructor(o) {
        this.source = o.source;
        this.log = o.log;
        this.guard = o.guard || ((n, fn) => fn);
        this.onSignal = o.onSignal;
        this.now = o.now || mono;
        this.subs = {};
        this.st = {};
        this.at = {};              // iface -> when it was subscribed
        this.again = null;         // the timer that tries the failed ones again
        this.inFlight = {};        // key -> { at } of the read under way
        this.fails = {};
        this.stopped = false;
    }
    async start() {
        await this._subscribe(SUBSCRIPTIONS);
        this.log.info('signals: ' + Object.keys(this.st).map((k) => k.split('.').pop() + ' ' + this.st[k]).join(', '));
    }
    /** Subscribes these, one after another; what fails (a busy head unit at the start) is tried again later. */
    async _subscribe(list) {
        const failed = [];
        for (let i = 0; i < list.length && !this.stopped; i++) {
            const s = list[i], iface = s[0];
            const handlers = {};
            const fields = this._inConfig(iface, s[2]);
            if (!fields.length) { this.st[iface] = 'not in this build'; continue; }
            fields.forEach((field) => {
                handlers[field] = this.guard('signal ' + field, (v) => { this._heard(iface, field); this.onSignal(iface, field, v); });
            });
            const was = this.st[iface];
            if (!was) this.st[iface] = 'waiting';
            let sub = null, error = '';
            try { sub = await this.source.watch(iface, s[1], handlers, was ? null : this.log); error = sub && sub.error ? String(sub.error) : ''; } catch (e) { error = String(e && e.message || e); }
            if (this.stopped) { this._close(sub); return; }
            this.at[iface] = this.now();
            if (error) { this._close(sub); failed.push(s); this.st[iface] = 'error: ' + error; continue; }
            this.subs[iface] = sub;
            this.st[iface] = 'subscribed';
            if (was) this.log.info('signals: ' + iface.split('.').pop() + ' subscribed after all');
        }
        // (without the native module, on a PC, nothing ever will)
        const again = failed.filter((s) => !/native module/.test(this.st[s[0]]));
        if (!again.length || this.stopped) return;
        this.again = setTimeout(this.guard('signals again', () => { this.again = null; return this._subscribe(again); }), C.TIMING.resubMs);
        if (this.again.unref) this.again.unref();
    }
    _close(sub) { try { if (sub && sub.shutdown) sub.shutdown(); } catch (e) { /* closing */ } }
    /** The fields the app's own config of an interface has (the kit's loadConfig); all of them when that cannot be told. */
    _inConfig(iface, fields) {
        if (typeof this.source.loadConfig !== 'function') return fields;
        let known;
        try { known = this.source.loadConfig(iface).fields; } catch (e) { return fields; }        // no config: watch says why
        if (!known || typeof known !== 'object') return fields;
        return fields.filter((f) => known[f]);
    }
    /**
     * A value came by itself: the provider answers again, so a back-off its getter's failures started ends now (else a
     * value that then holds still, such as speed while stopped, would go stale while the getter waits).
     */
    _heard(iface, field) {
        Object.keys(POLL).forEach((k) => { if (POLL[k][0] === iface && POLL[k][1] === field) this.fails[k] = null; });
    }
    /** Ask the car for speed or rpm through the getter; at most one request at a time, backing off on failure. */
    poll(key, now) {
        const p = POLL[key];
        const sub = p && this.subs[p[0]];
        if (!sub || !sub.proxy || typeof sub.proxy.getValue !== 'function') return;
        // (one the car never answers must not end the reading: given up after readMs, and an answer after that is too old)
        if (this.inFlight[key] && now - this.inFlight[key].at < C.TIMING.readMs) return;
        const f = this.fails[key];
        if (f && f.n >= 3 && now - f.at < C.TIMING.pollBackoffMs && now >= f.at) return;
        const me = this.inFlight[key] = { at: now };
        const mine = () => { const yes = this.inFlight[key] === me; if (yes) this.inFlight[key] = null; return yes; };
        let pr;
        try { pr = sub.proxy.getValue(p[1], 500); } catch (e) { mine(); return; }
        Promise.resolve(pr).then(this.guard('poll ' + key, (v) => {
            if (!mine()) return;
            this.fails[key] = null;
            this.onSignal(p[0], p[1], v, true);
        }), () => {
            if (!mine()) return;
            const g = this.fails[key] || { n: 0, at: 0 };
            this.fails[key] = { n: g.n + 1, at: now };
        });
    }
    stop() {
        this.stopped = true;
        if (this.again) clearTimeout(this.again);
        this.again = null;
        Object.keys(this.subs).forEach((k) => this._close(this.subs[k]));
        this.subs = {};
    }
    /** Whether an interface's provider answers right now. */
    up(iface) { const s = this.subs[iface]; return !!(s && s.available); }
    since(iface) { return this.at[iface] === undefined ? null : this.at[iface]; }
    tells() { return Object.keys(this.subs).some((k) => this.up(k)); }
    status() {
        const out = {};
        Object.keys(this.st).forEach((k) => {
            const sub = this.subs[k];
            out[k] = sub && sub.available ? 'available' : this.st[k];
        });
        return out;
    }
}

module.exports = { Signals, SUBSCRIPTIONS, POLL, CC_IFACE, KI_IFACE };
