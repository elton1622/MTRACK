'use strict';
/**
 * mt_engine.js - M Track's core: the car's signals in, the supervisor's decision, the theme out. Node 8.
 *
 *   const eng = new Engine({ log, settings, signals, dataDir, now });
 *   eng.start(); eng.stop();
 *   eng.status()                         what the centre screen shows (why M Track is or is not showing, ...)
 *   eng.startDemo() / stopDemo()         parked only; marked DEMO on the cluster
 *   eng.restore() / resume()             BMW's display now, until resume or the next drive-mode change
 *   eng.testPattern(on)                  parked only: the calibration pattern
 *   eng.on('status', fn)                 when the decision, the link or a mode changes, and once a second
 *
 * Every callback runs inside the error guard: on the car an uncaught exception would end the app, and the
 * platform wipes an app's data after a crash and uninstalls it after a second one.
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const C = require('./mt_config');
const D = require('./mt_decode');
const R = require('./mt_rpm');
const M = require('./mt_modes');
const V = require('./mt_view');
const Gd = require('./mt_guard');
const Slots = require('./mt_slots');
const { BcButton, BcPages, Peek, PAGE_ORDER } = require('./mt_bc');
const { Telemetry } = require('./mt_telemetry');
const { Glide, Lead, Pace, SignPop } = require('./mt_smooth');
const { Frost } = require('./mt_frost');
const { DieselSim } = require('./mt_sim');
const Sg = require('./mt_signals');
const Probe = require('./mt_probe');
const { flashOff } = require('./mt_sign');
const { mono } = require('./mt_clock');
let Targets = [];
try { Targets = require('./mt_probe_targets'); if (!Array.isArray(Targets)) Targets = []; } catch (e) { Targets = []; }
const { Signals } = Sg;
const { ClusterOut } = require('./mt_cluster');

const num = (v) => typeof v === 'number' && isFinite(v);
const T = C.TIMING;

/** How often something happened over the last 5 s. */
const RATE_MS = 5000;
class Rate {
    constructor() { this.w = []; }
    clear() { this.w = []; }
    _drop(now) { const w = this.w; let i = 0; while (i < w.length && (now - w[i][0] > RATE_MS || now < w[i][0])) i++; if (i) w.splice(0, i); }
    add(n, now) { this.w.push([now, n]); this._drop(now); }
    per(now) { this._drop(now); return this.w.reduce((a, m) => a + m[1], 0) / (RATE_MS / 1000); }
    /** The longest time between two of them, ms. */
    gap(now) { this._drop(now); let g = 0; for (let i = 1; i < this.w.length; i++) g = Math.max(g, this.w[i][0] - this.w[i - 1][0]); return g; }
}

class Engine extends EventEmitter {
    constructor(o) {
        super();
        this.log = o.log;
        this.settings = o.settings;
        this.dataDir = o.dataDir || process.cwd();
        this.now = o.now || mono;       // every age and hold; Date only for the times shown
        this.mono = o.mono || mono;
        this.source = o.signals;
        this.OutClass = o.Out || ClusterOut;
        this.socketPath = o.socket || null;
        this.get = (k) => this.settings.get(k);
        this.tele = new Telemetry(this.now);
        this.bc = new BcButton();
        this.pages = new BcPages();
        this.peek = new Peek();
        this.lights = new R.ShiftLights(C.SHIFT.perSide);
        this.glide = new Glide(this.get('revFeel'));
        this.glideAt = 0;
        this.lead = new Lead();
        this.sup = new Gd.Supervisor(T.showHoldMs);
        this.guard = Gd.createErrorGuard({ log: this.log, now: this.now });
        this.guard.onTrip(() => { if (this.stopped) return; this.log.error('M Track stopped after repeated errors'); this._tick(); });
        // any error: the theme goes at once (the 'error' hold keeps BMW's display for a moment after)
        this.guard.onError((name) => { this._noteSlots('an error in ' + name); if (this.out) { try { this.out.setShown(false); this.out.testPattern(false); } catch (e) { /* hiding anyway */ } } });
        this.loopGuarded = this.guard.guard('tick', () => this._loop());
        this.out = null;
        this.sig = null;
        this.timer = null;
        this.after = null;         // the tick that waits for what came during a hold-up (_schedule)
        this.lateUntil = null;     // after one: until when the car may still answer with its speed (_stoodStill)
        this.killed = false;
        this.restoreOn = false;
        this.demo = null;          // { start, sim } while a demo plays
        this.test = false;
        this.ccNewAt = null;
        this.ccPrev = null;
        this.ccSeen = false;
        this.ccIds = null;         // ccmId -> the order it became active in, while active (null until the first list)
        this.ccSeq = 0;
        this.ccEnded = {};         // ccmId -> true once the car reported an active one over
        this.ccMsgKey = null;      // the last newCCMessage as it came: the same one read again is no new message
        this.kiUp = false;         // the messages' provider (KombiInterface_2) has been there, and when it was last seen gone
        this.kiUpAt = null;        // when it was first there: what it then has is its last message, not a new one
        this.kiGoneAt = null;
        this.heardAt = {};         // iface -> when it last sent something, and { at, dropped } while its provider is gone
        this.goneProv = {};
        this.tyreRead = {};        // the tyre values that came by reading them: they are over when the reads stop
        this.ccName = null;        // id -> { name, color }: the messages' names as the cluster has them
        this.ccLast = null;        // { id, seq }: newCCMessage's newest message and when it came, in ccSeq's order
        this.doorState = null;     // { FL, FR, RL, RR } once the door switches came
        this.doorOpenAt = null;    // when a door was last seen to open
        this.heldUntil = null;
        this.away = null;          // while BMW has the panel: { at, from: its latest taking, list: its list there or null, open, goneAt }
        this.lastAway = null;      // the last time it had: { at (clock), ms, list }
        this.table = null;         // the cluster's slots as last reported, and what changed in them ({ at (clock), text })
        this.tableLog = [];
        this.doorNames = ''; this.doorMoveAt = null;
        this.coldAt = null;        // when BMW's display last began to warn of 3 °C or colder
        this.hid = null;           // while hidden after having shown: { at, reason }
        this.still = { n: 0, max: 0, last: null };     // the app late with a frame while M Track shows: how often, the longest (ms)
        this.loopAt = null;
        this.nightNow = null; this.nightNext = null;   // the car's day or night as M Track follows it, and a new one with since when
        this.tableQuiet = null;    // the contents that were there while M Track showed, and ...
        this.tableRest = {};       // ... those reported for longer than a list stays open: no reason to wait
        this.slotAskAt = -1e12; this.slotWatch = -1e12; this.slotQuietAt = null;
        this.lastMode = undefined;
        this.shownAt = null;       // since when M Track shows
        this.modeRaw = null;       // the drive mode as the car last said it
        this.progRaw = null;       // the gearbox programme likewise, and the gear in the cluster's display data (a number)
        this.dataGear = null;
        this.started = 0;
        this.tickAt = null;        // the last whole tick, and when the next frame is due (monotonic ms)
        this.due = null;
        this.lastArm = 0;
        this.warnAt = null;       // when BMW last warned about the car ahead
        this.pace = new Pace();   // the cruise control's picture in motion
        this.pop = new SignPop(); // M Track's speed-limit sign in motion
        this.frost = new Frost(); // BMW's warning at 3 °C or colder, and whether its bar may be there now
        this.frostNow = false;
        this.decision = { show: false, reason: 'starting', close: false };
        this.ticks = 0;
        this.rate = { msgs: new Rate(), frames: new Rate(), sent: new Rate(), read: new Rate() };
        this.statusKey = '';
        this.stopped = false;
    }

    start() {
        this.stopped = false;
        this.started = this.now();
        this.ccSubAt = undefined;
        this.pages.set(this._pageList());
        this.sig = new Signals({ source: this.source, log: this.log, guard: this.guard.guard, now: this.now, onSignal: (i, f, v, polled) => this._signal(i, f, v, polled) });
        this.sig.start().catch((e) => this.log.error('signals: ' + e));
        this._probeSetup();
        if (this.settings.onChange) this.settings.onChange(this.guard.guard('settings', (k) => this._setting(k)));
        this.killPath = path.join(this.dataDir, C.FILES.kill);
        this.killTimer = setInterval(this.guard.guard('kill file', () => this._checkKill()), T.killPollMs);
        this.log.info('M Track engine started (data ' + this.dataDir + ')');
        this._schedule(0);
    }

    /** The kill file. Only "no such file" counts as absent: a check that fails any other way counts as found. */
    _checkKill() {
        let k;
        try { fs.statSync(this.killPath); k = true; } catch (e) { k = !(e && e.code === 'ENOENT'); }
        if (k !== this.killed) {
            this.killed = k;
            this.log.warn(k ? 'kill file found (or the data folder cannot be read): M Track off' : 'kill file gone');
            if (!this.stopped) this._tick();
        }
    }

    /** crashed: the app is ending on an error (main.js), not because it was asked to. */
    stop(crashed) {
        this.stopped = true;
        if (this.timer) clearTimeout(this.timer);
        if (this.killTimer) clearInterval(this.killTimer);
        if (this.after) clearImmediate(this.after);
        this.timer = this.killTimer = this.after = null;
        if (this.sig) this.sig.stop();
        if (this.probeTimer) clearTimeout(this.probeTimer);
        this.probeTimer = null;
        if (this.probe) this.probe.stop();
        // ended in good order while the speed-limit signals were being subscribed: nothing went wrong with them
        if (!crashed) this._probeUnmark();
        else if (this.probeMarked) this._probeWrite('error');
        if (this.out) this.out.stop();
        this.out = null;
    }

    /* ---------------- the car's speed-limit signals (read and recorded, for Diagnostics > Car signals) ---------------- */
    /**
     * The signals the build added on this head unit are read in the background, once M Track shows (probeShownMs) or a while
     * after the start (probeDelayMs), the speed limit's first, and their changes recorded (mt_probe.Live). M Track's own
     * speed-limit sign is read from two of them (mt_sign.js).
     * A mark is left in the data folder while subscribing. What a start that finds one does:
     *   'error'      the app crashed while subscribing: the signals are left alone until Car signals is opened
     *   'cut 1'      the app was cut off (the head unit switched off, most likely; or it hung): left alone this time
     *   'rested 1'   that start has been: they are subscribed again
     *   'cut 2'      cut off again: left alone until Car signals is opened
     */
    _probeSetup() {
        const targets = this.probeTargets || Targets;
        this.probe = new Probe.Live({ signals: this.source, targets, now: this.now, log: this.log, file: path.join(this.dataDir, C.FILES.history), speed: () => this.tele.get('speed'), gear: (n) => this._dataGear(n) });
        this.probeMark = path.join(this.dataDir, C.FILES.probeMark);
        this.probeOff = '';
        this.probeMarked = false;
        this.probeCuts = 0;
        if (!targets.length || !this.source || typeof this.source.watch !== 'function') return;
        let mark = '';
        try { mark = fs.readFileSync(this.probeMark, 'utf8').trim(); } catch (e) { mark = e && e.code === 'ENOENT' ? '' : 'error'; }
        if (mark) {
            const m = /^(cut|rested) (\d+)$/.exec(mark) || (/^\d+$/.test(mark) ? [mark, 'cut', '1'] : null);     // (a number: before 0.4.1)
            this.probeCuts = m ? Number(m[2]) : 2;
            const again = this.probeCuts < 2;
            if (!again || m[1] === 'cut') {
                this.probeOff = 'Not read since the start: the app ended last time while these were being subscribed. ' + (again ? 'The next start reads them again; opening' : 'Opening') + ' this list reads them.';
                this.log.warn('car signals: not subscribed at this start (the last one ended while subscribing them: ' + mark + ')');
                if (again) this._probeWrite('rested ' + this.probeCuts);
                return;
            }
        }
        this.probeTimer = setTimeout(this.guard.guard('car signals', () => { this.probeTimer = null; this.startProbe(); }), T.probeDelayMs);
        if (this.probeTimer.unref) this.probeTimer.unref();
    }
    /** Subscribes them now (also from Diagnostics > Car signals). */
    startProbe() {
        if (!this.probe || this.probe.running || this.stopped || !this.probe.targets.length) return;
        if (this.probeTimer) { clearTimeout(this.probeTimer); this.probeTimer = null; }
        this.probeMarked = true;
        this._probeWrite('cut ' + (this.probeCuts + 1));
        this.probeOff = '';
        const done = () => {
            if (this.stopped) return;
            this.probeTimer = setTimeout(() => { this.probeTimer = null; this._probeUnmark(); }, T.probeSettleMs);
            if (this.probeTimer.unref) this.probeTimer.unref();
        };
        this.probe.start().then(done, (e) => { this.log.warn('car signals: ' + e); done(); });
    }
    /** Takes away the mark this start left (never one it found). */
    _probeWrite(text) { try { fs.writeFileSync(this.probeMark, text); } catch (e) { /* no mark: read anyway */ } }
    _probeUnmark() {
        if (!this.probeMarked) return;
        this.probeMarked = false;
        this.probeCuts = 0;
        try { fs.unlinkSync(this.probeMark); } catch (e) { /* gone */ }
    }

    /**
     * The loop. It always goes on: a tick that throws is counted by the guard and the next one runs.
     * After a hold-up (the head unit busy) the timer comes first and the car's values of that time wait behind it. They
     * are read before the tick looks at their age: else the speed seems lost, and M Track is gone for a moment.
     */
    _schedule(ms) {
        if (this.timer) clearTimeout(this.timer);
        if (this.after) clearImmediate(this.after);
        this.after = null;
        const run = () => {
            this.after = null;
            if (this.stopped) return;
            try { this.loopGuarded(); } finally { if (!this.stopped) this._schedule(this._nextMs()); }
        };
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.loopAt !== null && this.mono() - this.loopAt >= T.stallMs) this.after = setImmediate(run); else run();
        }, ms);
    }
    /**
     * The wait until the next frame: 30 a second (or 60, a setting) while the theme shows or is about to, 4 otherwise.
     * Counted from when the last one was due, so neither the work of a frame nor a late timer adds up; after a longer
     * hold-up from now on, without catching up.
     */
    _nextMs() {
        const t = this.mono();
        if (!(this.decision.show || this.decision.reason === 'hold' || this.demo || this.test)) { this.due = null; return T.idleMs; }
        const f = this._frameMs();
        this.due = this.due === null || t - this.due > f ? t + f : this.due + f;
        return Math.max(1, Math.round(this.due - t));
    }
    _frameMs() { return this.get('frameRate') === '60' ? T.frameMs : 2 * T.frameMs; }
    /** One frame: the whole tick (signals, safety, every readout) every T.tickMs, the rev pointers alone in between. */
    _loop() {
        const t = this.mono(), f = this._frameMs();
        if (this.loopAt !== null && this.decision.show && t - this.loopAt >= T.stallMs) this._stoodStill(t - this.loopAt);
        this.loopAt = t;
        if (this.due === null || this.tickAt === null || t - this.tickAt >= T.tickMs - f / 2) { this.tickAt = t; this._tick(); } else this._motion();
    }

    /**
     * The app came late with a frame (the head unit busy): the cluster stood still, and from watchdogHoldMs on it faded.
     * Kept for Diagnostics > Car signals > Display, several in a row as one line.
     * At a steady speed the car says it only when asked, and nobody asked meanwhile: this tick does, and the answer has
     * lateMs. Only after a speed that was fresh when it began, and while the theme has not begun to fade.
     */
    _stoodStill(ms) {
        const now = this.now(), a = this.tele.validAt('speed');
        this.lateUntil = ms < T.watchdogHoldMs && a !== null && now - a - ms <= T.stallMs ? now + T.lateMs : null;
        const s = this.still, at = this._clock(new Date()), sec = (x) => (x / 1000).toFixed(1) + ' s';
        s.n++; s.max = Math.max(s.max, ms);
        const l = this.tableLog[this.tableLog.length - 1];
        if (l && l === s.last) { l.n++; l.max = Math.max(l.max, ms); l.at = at; l.text = 'M Track stood still ' + l.n + ' times since ' + l.from + ', for ' + sec(l.max) + ' at most'; return; }
        this._noteSlots('M Track stood still for ' + sec(ms));
        s.last = Object.assign(this.tableLog[this.tableLog.length - 1], { n: 1, max: ms, from: at });
    }
    /** M Track gone or back: with the reason, and for how long. (BMW taking the display is noted by _giveWay.) */
    _noteShown(was, d, now) {
        if (was && !d.show) {
            this.hid = { at: now, reason: d.reason };
            const why = Gd.REASONS[d.reason] || d.reason, o = d.reason === 'layerError' && this.out ? this.out.state().layerError : '';
            if (d.reason !== 'held') this._noteSlots('M Track hides: ' + why + (o ? ' (' + o + ')' : ''));
        } else if (!was && d.show) {
            const h = this.hid;
            this.hid = null;
            if (!h || h.reason !== 'held') this._noteSlots(h ? 'M Track shows again after ' + ((now - h.at) / 1000).toFixed(1) + ' s' : 'M Track shows');
        }
    }

    /* ---------------- the car's signals ---------------- */
    _signal(iface, field, v, polled) {
        const t = this.tele, now = this.now();
        this.heardAt[iface] = now;
        t.from = iface;
        switch (field) {
            case 'statusCarSpeed2': t.set('speed', D.speed(v)); break;
            case 'statusEngineSpeed2': {
                const r = D.rpm(v);
                if (num(r) && r !== t.get('rpm')) this.rate[polled ? 'read' : 'sent'].add(1, now);
                t.set('rpm', r);
                if (num(r) && !this.demo) { this.lead.feed(r, now, 0); this.glide.feed(r, now); }
                if (t.get('torque') === null) t.set('boost', num(r) && r > 1050 ? Math.round(Math.min(1.95, ((r - 1050) / 3100) * 1.85) * 100) / 100 : 0);
                break;
            }
            case 'statusEngineTemperature': { const x = D.engineTemps(v); t.set('coolant', x.coolant); t.set('oil', x.oil); break; }
            // The selector letter BMW shows (P R N D) is statusGearboxDrive's stage. DataPowerTrain2 is the engaged gear:
            // at a standstill in D (Auto Hold, the gearbox's neutral at a stop) it reads N, and it used to overwrite D
            // (first drive on the G21). It now fills in only what statusGearboxDrive does not send: the letter on cars
            // that never send that, the gear number when that has none. Both readings show in Diagnostics.
            // When statusGearboxDrive marks its stage or gear invalid, DataPowerTrain2's reading (or nothing) takes over
            // until it is valid again: an old letter never stays.
            case 'statusGearboxDrive': {
                const g = D.gearbox(v);
                t.set('gearBox', (g.stage || D.rawOf(v, 'statusActualStageDrive') || '-') + '/' + (g.gear === null ? '-' : g.gear));
                this.boxStage = g.stage !== null;
                this.boxGear = g.gear !== null;
                t.set('stage', g.stage !== null ? g.stage : this.selStage);
                t.set('gear', g.gear !== null ? g.gear : this.selGear);
                break;
            }
            case 'DataPowerTrain2': {
                const g = D.gearSelection(v);
                t.set('gearSel', g ? g.stage + '/' + g.gear : null);
                this.selStage = g ? g.stage : null;
                this.selGear = g ? g.gear : null;
                if (!this.boxStage) t.set('stage', this.selStage);
                if (!this.boxGear) t.set('gear', this.selGear);
                break;
            }
            case 'dataDisplayGearbox': {
                const raw = D.programRaw(v);
                t.set('program', D.program(v));
                if (raw !== this.progRaw) { this.progRaw = raw; this.log.info('gearbox programme: ' + raw + ' -> ' + (D.program(v) || 'neither S nor M')); this._gearProg(); }
                break;
            }
            case 'statusActualValueTorque2': {
                const tq = D.torque(v);
                t.set('torque', tq);
                const r = t.get('rpm');
                if (num(tq) && num(r) && r > 950) {
                    const load = Math.max(0, Math.min(1, tq / 380));
                    const spool = Math.max(0, Math.min(1, (r - 950) / 1100));
                    t.set('boost', Math.round(load * spool * 1.95 * 100) / 100);
                } else t.set('boost', 0);
                break;
            }
            case 'statusFESVehicleDynamicSwitchHMI': {
                const raw = D.driveModeRaw(v);
                t.set('mode', D.driveMode(v));
                if (raw !== this.modeRaw) { this.modeRaw = raw; this.log.info('drive mode: ' + raw + ' -> ' + D.driveMode(v)); }
                break;
            }
            case 'statusVehiclePartType': { const e = D.engineType(v); if (e) t.set('engine', e); break; }
            case 'statusRangeTankStatus': { const x = D.tank(v); t.set('fuelL', x.fuelL); t.set('rangeKm', x.rangeKm); if (x.odoKm !== null) t.set('odoKm', x.odoKm); break; }
            // the pressure unit, once a value says it for sure, holds until every tyre says another: a flat tyre reads as one
            case 'statusTyrePressure':
            case 'statusTargetTyrePressure': {
                const x = D.tyrePressures(v, field === 'statusTyrePressure' ? 'actualValuePressureTyre' : 'targetPressureTyre', this.tyreUnit);
                if (x.unit && x.unit !== this.tyreUnit) { this.tyreUnit = x.unit; this.log.info('tyre pressures in ' + x.unit); }
                const k = field === 'statusTyrePressure' ? 'tyreP' : 'tyreTarget';
                if (polled) this.tyreRead[k] = true;
                t.set(k, D.anyCorner(x) ? x : null);
                break;
            }
            case 'statusTyreTemperature': { const x = D.tyreTemps(v, this.tyreUnit === 'psi'); if (polled) this.tyreRead.tyreT = true; t.set('tyreT', D.anyCorner(x) ? x : null); break; }
            case 'ExteriorTemperature': t.set('outside', D.ambient(v)); break;
            case 'statusBordcomputerAverage': { const x = D.bcAverage(v); t.set('consumption', x.consumption); t.set('avgSpeed', x.avgSpeed); break; }
            case 'statusBordcomputerTravelData': { const x = D.bcTravel(v); t.set('tripKm', x.tripKm); t.set('tripMin', x.tripMin); break; }
            // the cluster's time and when it came: the readout runs on from it (the car may not send every minute)
            case 'statusShowTimeDate': { const x = D.clock(v); t.set('clock', x ? { h: x.h, m: x.m, s: x.s, at: now } : null); break; }
            // "no change" and invalid keep the last day or night
            case 'statusDayNightChangeOver': { const x = D.dayNight(v); if (x) t.set('dayNight', x); break; }
            case 'IndicatorSteeringColumn': {
                const raw = D.stalk(v);
                t.set('stalk', raw);
                if (this.bc.feedStalk(raw, now)) this._bcClick();
                break;
            }
            case 'statusKombiSelection': {
                const id = D.bcSelection(v);
                t.set('bcSel', id);
                if (this.bc.feedSelection(id, now)) this._bcClick();
                break;
            }
            // The list's entries are { ccmId, activeState }: an id is active from AKTIV until INAKTIV (as BMW's own
            // apps keep it). The first list is the baseline; after it, an id that becomes active is a new message.
            case 'basicList': {
                this.ccSeen = true;
                const e = D.ccEntries(v);
                let n;
                if (e) {
                    const first = this.ccIds === null;
                    if (first) this.ccIds = {};
                    const over = (id) => { if (this.ccIds[id]) { delete this.ccIds[id]; this.ccEnded[id] = true; } };
                    if (!e.length) Object.keys(this.ccIds).forEach(over);
                    e.forEach((x) => {
                        if (!x.active) { over(x.id); return; }
                        if (this.ccIds[x.id]) return;
                        if (!first) this.ccNewAt = now;
                        this._noteSlots('Check Control ' + this._ccSay(x.id) + (first ? ': active since before' : ': active'));
                        this.ccIds[x.id] = ++this.ccSeq;
                        delete this.ccEnded[x.id];
                    });
                    n = Object.keys(this.ccIds).length;
                } else {
                    // a list of another shape: its length, a rise is a new message
                    n = D.ccCount(v);
                    if (num(n) && num(this.ccPrev) && n > this.ccPrev) this.ccNewAt = now;
                }
                t.set('ccCount', n);
                if (num(n)) this.ccPrev = n;
                break;
            }
            // The kit reads the field when it subscribes, and again when its provider comes back, more than once each
            // time (its getter twice, and the binding's first notification): soon after the provider first came the first
            // value and every repeat of it, and a repeat just after it was away, are the car's last message read back.
            // Any other one is new, the same message sent again too (a door opened a second time sends the same one).
            // A value without a message in it is none.
            case 'newCCMessage': {
                this.ccSeen = true;
                const key = JSON.stringify(v), same = key === this.ccMsgKey, from = this._kiSince(now);
                if (D.ccEmpty(v)) { this.ccMsgKey = key; break; }
                const starting = now - from >= 0 && now - from < T.ccBaseMs;
                const back = this.kiGoneAt !== null && now - this.kiGoneAt >= 0 && now - this.kiGoneAt < T.ccRereadMs;
                const read = starting ? this.ccMsgKey === null || same : same && back;
                this.ccMsgKey = key;
                this._ccNames(v, true);
                this._noteSlots('Check Control message ' + this._ccSay(this.ccLast && this.ccLast.id) + (read ? ': the last one, read back' : ': new'));
                if (!read) { this.ccNewAt = now; this.log.info('new Check Control message: M Track gives way'); }
                break;
            }
            case 'ccList': this._ccNames(v, false); break;
            // the doors' switches: an open door shows (_message); above walking pace BMW's display takes over
            case 'CentralLockingSystemAndPanelStatus': {
                const d = D.doors(v);
                if (d) {
                    // a door seen to open: BMW starts its picture anew. One that is open already when the switches come
                    // first: nobody knows since when, so its picture is not waited for
                    const was = this.doorState;
                    if (was && ['FL', 'FR', 'RL', 'RR'].some((c) => d[c] && !was[c])) this.doorOpenAt = now;
                    this.doorState = d;
                    const names = ['FL', 'FR', 'RL', 'RR'].filter((c) => d[c]).join(' ');
                    if (names !== this.doorNames) { this.doorNames = names; this.doorMoveAt = now; this._noteSlots('doors: ' + (names || 'closed')); }
                    t.set('doors', ['FL', 'FR', 'RL', 'RR'].filter((c) => d[c]).join(' ') || 'closed');
                }
                break;
            }
            default: break;
        }
    }

    /**
     * Since when the messages' provider (KombiInterface_2) can answer: when it was first there. It may come up well after
     * the app. Where the binding does not say who is there: since it was subscribed.
     */
    _kiSince(now) {
        if (this.kiUpAt !== null || !this.sig) return this.kiUpAt === null ? this.started : this.kiUpAt;
        const at = this.sig.since(Sg.KI_IFACE);
        if (at === null || this.sig.up(Sg.KI_IFACE) || this.sig.tells()) this.kiUpAt = now;
        return this.kiUpAt === null ? at : now;
    }
    /**
     * A provider that has gone sends no more: what it said last is dropped after goneMs, a dash instead of an old gear or
     * temperature. Not the Check Control's (a warning is over when the car says so) and not which engine the car has.
     */
    _providers(now) {
        Object.keys(this.sig.subs).forEach((i) => {
            const g = this.goneProv[i];
            if (this.sig.up(i)) { this.goneProv[i] = { at: null, dropped: false }; return; }
            if (!g || g.dropped) return;                 // never seen there (the binding may not say), or done
            if (g.at === null) g.at = now;
            if (now - g.at < T.goneMs || this.heardAt[i] > g.at + T.gapHoldMs || i === Sg.CC_IFACE || i === Sg.KI_IFACE) return;
            g.dropped = true;
            const keys = this.tele.drop(i, ['engine']);
            if (keys.some((k) => k === 'doors')) { this.doorState = null; this.doorNames = ''; }
            if (keys.some((k) => k === 'stage' || k === 'gear')) { this.boxStage = this.boxGear = false; this.selStage = this.selGear = null; }
            if (keys.length) this.log.warn('signals: ' + i.split('.').pop() + ' is gone: ' + keys.join(', ') + ' dropped');
        });
    }

    /**
     * The Check Control messages' names as the cluster has them (KombiInterface_2), kept by id. newCCMessage (`fresh`)
     * says which message is the newest; the list only names them: its order says nothing about which came last.
     */
    _ccNames(v, fresh) {
        const list = D.ccNames(v);
        this.ccName = this.ccName || {};
        list.forEach((x) => { this.ccName[x.id] = x; });
        if (fresh) { const id = D.ccId(v); this.ccLast = id === null ? null : { id, seq: ++this.ccSeq }; }
        const m = (this.ccLast && this.ccName[this.ccLast.id]) || (this.tele.get('ccText') === null ? list[list.length - 1] : null);
        if (m) this.tele.set('ccText', m.name.slice(0, 40));
    }
    /** A message for the Display list: its number, and its name where the cluster has said it. */
    _ccSay(id) { const m = this.ccName && this.ccName[id]; return (id === null || id === undefined ? 'without a number' : id) + (m && m.name ? ' "' + m.name.slice(0, 40) + '"' : ''); }
    /**
     * The active Check Control message to name: { m: { name, color } or null (its name is not known), red }. The one
     * that came last, by newCCMessage or by becoming active, whichever was later; one the car said is over is left
     * out. red: it, or any other active one, is a red one.
     */
    _ccActive() {
        const names = this.ccName || {}, ids = this.ccIds || {};
        const named = Object.keys(ids).filter((id) => names[id]).sort((a, b) => ids[b] - ids[a]);
        const last = this.ccLast && !this.ccEnded[this.ccLast.id] ? this.ccLast : null;
        const m = names[last && !(named.length && ids[named[0]] > last.seq) ? last.id : named[0]] || null;
        return { m, red: !!(m && D.ccRed(m.color)) || named.some((id) => D.ccRed(names[id].color)) };
    }
    /**
     * What the message bar says: an open door (while it is open), else a Check Control message's own name for
     * TIMING.msgShowMs after M Track came back from giving way to it. The triangle: 2 (amber) or 3 (red, while a red
     * one is among them) while any Check Control message is active, else 1 (white) with a door open. cold: BMW's
     * own warning that it is 3 °C or colder has the bar (_frost), through the window BMW's "Door open." has; a door is
     * before it, a message's name after it.
     */
    _message(now) {
        const mask = D.doorMask(this.doorState);
        const active = num(this.tele.get('ccCount')) && this.tele.get('ccCount') > 0;
        const cc = active ? this._ccActive() : null;
        // a door (setting doorView): BMW's own door picture through M Track's windows, or M Track's bar alone (the demo
        // keeps its own middle). BMW takes its picture away while the door is still open and nothing says when: the
        // window onto the car closes doorSec after the last door opened, before what is behind it shows. Then M
        // Track's gear and speed are back until everything is closed: over BMW's own bar, whose window stays open
        // ('bmwbar'), or over M Track's notice ('after') where that is the choice
        const choice = this.get('doorView') || 'window', since = num(this.doorOpenAt) ? now - this.doorOpenAt : -1;
        const fresh = since >= 0 && since < Math.max(1, Math.min(60, Number(this.get('doorSec')) || 8)) * 1000;
        const view = mask && !this.demo && (choice === 'window' || choice === 'notice') ? (fresh ? choice : choice === 'window' ? 'bmwbar' : 'after') : 'bar';
        let text = '';
        if (mask) text = 'Door open';
        else if (active && num(this.ccNewAt) && now - this.ccNewAt >= 0 && now - this.ccNewAt < T.ccHoldMs + T.msgShowMs) text = cc.m ? cc.m.name : 'Check Control message';
        const triangle = active ? (cc.red ? 3 : 2) : (mask ? 1 : 0);
        if (!mask && this.frostNow && !this.demo) return { text: '', doors: 0, triangle, view: 'bmwbar', cold: true };
        return { text, doors: mask, triangle, view };
    }
    /** BMW's warning that it is 3 °C or colder: its bar is seen through M Track for coldSec (mt_frost.js). */
    _frost(now) {
        const t = this.tele, rpm = t.get('rpm'), speed = t.get('speed'), stage = t.get('stage'), was = this.frostNow;
        const running = (num(rpm) && rpm > 0) || (num(speed) && speed > T.parkedKmh);
        const showMs = Math.max(1, Math.min(60, Number(this.get('coldSec')) || 20)) * 1000;
        this.frostNow = this.frost.at({ outside: t.get('outside'), running, parked: !running && (stage === 'P' || !stage) }, now, showMs);
        if (this.frostNow === was) return;
        if (this.frostNow) this.coldAt = now;
        this._noteSlots(this.frostNow ? t.get('outside') + ' \u00b0C outside: BMW\'s cold warning now, its bar is seen through M Track' : 'the window onto BMW\'s cold warning closes');
    }
    /**
     * The speed limit M Track draws itself: { limit: km/h, off: in the dark part of the flash of BMW's speed warning }, or
     * null: BMW's own sign shows through its window (none to draw, or not a plain one), or { limit: 0, none: true } when
     * the car says there is no sign at all: the window has nothing to show. The demo has samples of its own.
     */
    _limit(now) {
        if (this.get('carSign') === false) return null;
        if (this.demo) return { limit: [50, 90, 120][Math.floor(Math.max(0, now - this.demo.start) / 6000) % 3], off: false };
        const r = this.probe ? this.probe.limit(now) : null;
        // after the start, until the car has said its limit: no sign rather than BMW's by the rev bracket and then M Track's at its
        // own place
        if (r && !r.limit && !r.none && (this.probe.running ? this.probe.signDue(now) : this.probeTimer && this.probe.signs().length)) return { limit: 0, none: true };
        return r && r.limit ? { limit: r.limit, off: flashOff(r.warn, now) } : r && r.none ? { limit: 0, none: true } : null;
    }
    /** The same in motion while it changes: with its size and glow (mt_smooth.js SignPop). */
    _sign(now) {
        const s = this._limit(now), p = this.pop.at(s ? s.limit : null, now);
        return s ? Object.assign({}, s, p) : null;
    }
    /**
     * LIM ASSIST as M Track draws it itself: { state: 0 off | 1 standby | 2 active, assist, set: the speed it is set to
     * or 0, off: in the dark part of the limiter's warning flash }, or null when the car does not say (or the setting
     * leaves it out). The demo has samples.
     */
    _lim(now) {
        if (this.get('limSymbol') === false) return null;
        if (this.demo) {      // (standing by, active, then off for the cruise control's two samples: _acc)
            const n = Math.floor(Math.max(0, now - this.demo.start) / 6000) % 4;
            return { state: this.get('accLook') === 'off' ? 1 + n % 2 : n < 2 ? 1 + n : 0, assist: true, set: 80, off: false };
        }
        const r = this.probe ? this.probe.limiter(now) : null;
        return r && r.known ? { state: r.state, assist: r.assist, set: r.set, off: r.warn && flashOff(1, now) } : null;
    }

    /**
     * The active cruise control as M Track draws it in the tyre block's place while it is on: { state: 1 on, not holding the
     * speed | 2 active, car: one ahead, bars: the distance set (1..4, 0 not known), sym: its symbol's colour, assist, set },
     * or null: off, not known, or left out by the setting. The demo has samples.
     */
    _acc(now) {
        if (this.get('accLook') === 'off') return null;
        if (this.demo) {
            const n = Math.floor(Math.max(0, now - this.demo.start) / 6000) % 4;
            return n < 2 ? null : { state: 2, car: n === 3, bars: n === 3 ? 2 : 3, sym: 2, assist: true, set: 90 };
        }
        const r = this.probe ? this.probe.cruise(now) : null;
        return r && r.known && r.state ? { state: r.state, car: r.car, bars: r.bars, sym: r.sym, assist: r.assist, set: r.set } : null;
    }
    /** Whether BMW warns about the car ahead (LDM_CRITICAL), or did a moment ago: its own display then, whatever the settings say. */
    _warnAhead(now) {
        const r = this.probe ? this.probe.cruise(now) : null;
        if (r && r.critical) { if (this.warnAt === null) this.log.warn('BMW warns about the car ahead: ' + r.why); this.warnAt = now; }
        if (this.warnAt !== null && !(now - this.warnAt >= 0 && now - this.warnAt < T.accWarnMs)) this.warnAt = null;
        return this.warnAt !== null;
    }

    /**
     * The gearbox programme as the car says it, for Diagnostics > Signals: the programme's own signal, and the number the
     * cluster's display data has for the gear (on the G21 1 in P, 2 in R, 4 in D; what it is in S and M is not known yet).
     */
    _gearProg() { this.tele.set('gearProg', [this.progRaw, this.dataGear].filter((x) => x !== null).join(', ') || null); }
    _dataGear(n) { this.dataGear = n; this.tele.from = null; this._gearProg(); }

    _bcClick() {
        const mode = this.get('bcMode') || 'mtrack', now = this.now();
        this.lastBc = now;
        if (mode === 'peek') {
            this.peek.press(now, Math.max(3, Math.min(60, Number(this.get('bcPeekSec')) || 10)) * 1000);
            this.log.info('BC button: BMW display for ' + Math.round(this.peek.left(now) / 1000) + ' s');
        } else if (mode === 'mtrack') {
            this.log.info('BC button: page ' + this.pages.next());
        }
    }

    _pageList() { return PAGE_ORDER.filter((p) => this.get('bcPage_' + p) !== false); }

    _setting(key) {
        if (this.stopped) return;
        if (/^bcPage_/.test(key)) this.pages.set(this._pageList());
        if (key === 'bcMode') this.peek.cancel();
        if (key === 'revFeel') this.glide.feel(this.get('revFeel'));
        if (key === 'enabled' && this.get('enabled') !== false) { this.guard.reset(); }
        // the watchdog off: the fade already armed must not play out
        if (key === 'watchdog' && this.get('watchdog') === false && this.out) { this.out.watchdog(false); this.lastArm = 0; }
        this._tick();
    }

    /* ---------------- decisions ---------------- */
    _parked() {
        const sp = this.tele.get('speed'), stage = this.tele.get('stage');
        const fresh = this.tele.status('speed', 1500) === 'present';
        return fresh && num(sp) && sp <= T.parkedKmh && (stage === 'P' || stage === 'N');
    }

    _state(now) {
        const t = this.tele, get = this.get;
        const mode = t.held('mode', T.gapHoldMs);
        // "BMW display now" lasts until the driver picks another mode: a mode missing for a moment is no change
        if (mode !== null && mode !== this.lastMode) {
            if (this.lastMode !== undefined && this.restoreOn) { this.restoreOn = false; this.log.info('drive mode changed: BMW display restore ends'); }
            this.lastMode = mode;
        }
        const th = M.themeFor(mode, get);
        const ccRule = get('ccGuard') === 'active' ? 'active' : 'new';
        const ccRecent = num(this.ccNewAt) && now - this.ccNewAt >= 0 && now - this.ccNewAt < T.ccHoldMs;
        const ccActive = ccRecent || (ccRule === 'active' && num(t.get('ccCount')) && t.get('ccCount') > 0);
        const o = this.out ? this.out.state() : { link: 'off', target: 'idle' };
        this._giveWay(now, o);
        // the Check Control list is awaited until it comes, or a moment after its interface subscribed, or ccWaitMs
        if (this.ccSubAt === undefined && this.sig) {
            const st = this.sig.status()[Sg.CC_IFACE];
            if (st && st !== 'waiting') this.ccSubAt = now;
        }
        const ccWaiting = !this.ccSeen && now - this.started >= 0 && now - this.started < T.ccWaitMs
            && !(num(this.ccSubAt) && (now - this.ccSubAt > T.ccReadMs || now < this.ccSubAt));
        const sp = t.get('speed');
        // a door open above walking pace, or at any speed when the setting says so: BMW's whole display
        const doorMoving = D.doorMask(this.doorState) > 0 && ((num(sp) && sp > T.doorMovingKmh) || this.get('doorView') === 'bmw');
        const parked = this._parked();
        if (this.demo && (!parked || now - this.demo.start > T.demoMaxMs)) this.stopDemo(parked ? 'finished' : 'the car moved');
        if (this.test && !parked) { this.test = false; this.log.warn('test pattern stopped: the car moved'); }
        return {
            enabled: get('enabled') !== false,
            killed: this.killed,
            tripped: this.guard.tripped(),
            link: o.link === 'off' ? 'connecting' : o.link,
            quarantined: !!o.quarantine,
            layerError: !!o.layerError,
            restore: this.restoreOn && !this.demo && !this.test,       // (asked for after it: they show, then BMW's display again)
            ccActive,
            ccWaiting,
            warnAhead: this._warnAhead(now),
            doorMoving,
            target: o.target,
            heldUntil: this.heldUntil,
            // a value the car marks invalid releases at once (not after the staleness timeout)
            speedAt: t.get('speed') === null ? null : t.validAt('speed'),
            rpmAt: t.get('rpm') === null ? null : t.validAt('rpm'),
            speedStaleMs: get('speedTimeout'),
            lateUntil: this.lateUntil,
            lastErrorAt: this.guard.lastErrorAt(),
            demo: !!(this.demo || this.test),
            moving: !parked,
            bcPeek: (get('bcMode') === 'peek') && this.peek.active(now),
            theme: th.theme,
            themeWhy: th.why,
            mode,
        };
    }

    /* ---------------- BMW's list, and what else the cluster shows ---------------- */
    /**
     * The panel taken by BMW: M Track hides (the guard's 'held') and asks again after heldBackoffMs. For BMW's list
     * (the steering wheel's roller) that is the wrong time: asking while it is open pushes it away, and waiting on when it
     * has closed leaves BMW's gauges there for nothing. So the service is asked what the cluster shows, the list keeps the
     * display for as long as it is open, and M Track is back when it has closed. Anything else keeps the fixed time.
     */
    _giveWay(now, o) {
        const out = this.out;
        if (!out) return;
        const shown = out.shown || out.test;            // the test pattern has the panel as the theme does
        if ((o.target === 'waiting' || o.target === 'parked') && shown) {
            this.heldUntil = now + T.heldBackoffMs;
            this.slotAskAt = -1e12;
            if (!this.away) { this.away = { at: now, list: null }; this._noteSlots('BMW takes the display from M Track'); }
            Object.assign(this.away, { from: now, open: false, goneAt: null });
        }
        const a = this.away, off = a && now > a.from && ['', 'held', 'hold'].indexOf(this.decision.reason) < 0;
        if (a && (off || (shown && o.target === 'shown'))) {
            this.lastAway = { at: this._clock(new Date(Date.now() - (now - a.at))), ms: now - a.at, list: a.list };
            this.away = null;
            this._noteSlots(off ? 'M Track stays off: ' + this.decision.reason : 'M Track is back after ' + Math.round((now - a.at) / 100) / 10 + ' s' + (a.list ? ' (BMW\'s list ' + Slots.hex(a.list.id) + ' in ' + Slots.hex(a.list.slot) + ')' : ''));
        } else if (a && num(this.heldUntil) && now < this.heldUntil && out.slots && out.slots.at >= a.from) {
            const l = Slots.list(out.slots.table, Object.assign({}, this.tableQuiet, this.tableRest));
            if (l) {
                a.list = l; a.open = true; a.goneAt = null;
                if (now - a.from < T.listMaxMs) this.heldUntil = now + T.heldBackoffMs;
                else { this.tableRest[Slots.key(l.slot, l.id)] = true; a.open = false; }
            } else if (a.open) {
                if (a.goneAt === null) a.goneAt = now;
                else if (now - a.goneAt >= T.listGoneMs) { a.open = false; this.heldUntil = null; this.sup.ready(now); }
            }
        }
        if (!out.askSlots) return;
        // ask: while BMW has the display; once M Track has shown for a moment (what is there then takes nothing from it);
        // and for the list in Diagnostics
        if (!shown || o.target !== 'shown') this.slotQuietAt = null; else if (this.slotQuietAt === null) this.slotQuietAt = now + 2000;
        const held = this.away && num(this.heldUntil) && now < this.heldUntil;
        const watch = now - this.slotWatch < 3000 || (num(this.doorMoveAt) && now - this.doorMoveAt < T.slotDoorMs) || (num(this.coldAt) && now - this.coldAt < T.slotColdMs);
        const first = num(this.slotQuietAt) && now >= this.slotQuietAt;
        if (first) { this.slotQuietAt = Infinity; this.tableQuiet = null; }
        if (first || now - this.slotAskAt >= (held ? T.slotPollMs : watch ? T.slotWatchMs : Infinity) || now < this.slotAskAt) { this.slotAskAt = now; out.askSlots(); }
    }
    /** The service has answered. */
    _gotSlots() {
        const t = this.out && this.out.slots ? this.out.slots.table : null;
        if (!t) return;
        // (what is there from the start of M Track's showing: a list that opens later must not get in)
        if (!this.away && this.out.shown && this.out.state().target === 'shown') {
            const m = Slots.mapped(t), was = this.slotQuietAt === Infinity && this.tableQuiet;
            this.tableQuiet = {};
            Object.keys(m).forEach((k) => { if (!was || was[k]) this.tableQuiet[k] = true; });
        }
        const diff = Slots.changes(this.table, t), first = !this.table;
        this.table = t;
        if (!first) diff.forEach((d) => this._noteSlots(d));
    }
    _noteSlots(text) {
        this.tableLog.push({ at: this._clock(new Date()), text });
        if (this.tableLog.length > 120) this.tableLog.shift();
        this.log.info('cluster: ' + text);
    }
    _clock(d) { const p = (n) => (n < 10 ? '0' : '') + n; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); }
    /** Diagnostics > Car signals > Display: read again while it is open. */
    slotLines() {
        this.slotWatch = this.now();
        const s = this.still, a = this.away || this.lastAway, L = (l) => (l ? 'BMW\'s list, ' + Slots.hex(l.id) + ' in slot ' + Slots.hex(l.slot) : 'not its list');
        return [this.away ? '# BMW has the display now: ' + L(a.list) : a ? '# BMW last took the display at ' + a.at + ' for ' + Math.round(a.ms / 100) / 10 + ' s: ' + L(a.list) : '# BMW has not taken the display from M Track since the start.',
            s.n ? '# M Track stood still ' + (s.n === 1 ? 'once' : s.n + ' times') + ' since the start, for ' + (s.max / 1000).toFixed(1) + ' s' + (s.n === 1 ? '' : ' at most') + ' (from ' + (T.watchdogHoldMs / 1000).toFixed(1) + ' s on it fades).'
                : '# M Track has not stood still since the start (' + T.stallMs / 1000 + ' s or more).']
            .concat(this.table ? Slots.lines(this.table) : ['Nothing from cluster-render yet (it answers while M Track is on).'], ['> What changed, the newest first'],
                this.tableLog.length ? this.tableLog.slice().reverse().map((h) => h.at + '  ' + h.text) : ['Nothing yet.']);
    }

    _scale() {
        const prof = R.profileOf(this.get('engineProfile'), this.tele.get('engine'));
        return R.resolveScale(this.get, prof);
    }
    _coldOpts() { return { enabled: this.get('coldEngine') !== false, limit: this.get('coldLimit'), fullC: this.get('coldWarmC') }; }

    _tick() {
        const now = this.now();
        this.ticks++;
        // keep speed and rpm fresh: the car notifies only on change
        if (this.sig) {
            // the messages' provider gone for a moment: what it then sends again is no new message
            if (this.sig.up(Sg.KI_IFACE)) { this.kiUp = true; if (this.kiUpAt === null) this.kiUpAt = now; } else if (this.kiUp) this.kiGoneAt = now;
            this._providers(now);
            this._pollMoving(now);
            // the tyres, while the tyre block is chosen (the car is not known to notify them)
            if ((this.get('leftBlock') || 'tyres') === 'tyres' && now - (this.tyrePollAt || -1e12) >= T.tyrePollMs) {
                this.tyrePollAt = now;
                ['tyreP', 'tyreT', 'tyreTarget'].forEach((k) => this.sig.poll(k, now));
            }
        }
        const s = this._state(now);
        const was = this.decision.show, d = this.decision = this.sup.decide(s, now);
        this._noteShown(was, d, now);
        this._frost(now);
        // the connection: closed for off / kill / error trip, else kept (hidden layers stay loaded)
        if (d.close) {
            if (this.out) { this.out.stop(); this.out = null; this.log.info('renderer connection closed: ' + d.reason); }
        } else if (!this.out) {
            this.out = new this.OutClass({ log: this.log, now: this.now, socket: this.socketPath || undefined });
            this.away = null; this.table = null;
            if (this.out.on) {
                this.out.on('slots', this.guard.guard('slots', () => this._gotSlots()));
                this.out.on('note', (text) => this._noteSlots(text));
            }
            this.out.start();
        }
        if (this.out) {
            const sc = this._scale();
            this.out.sheets(sc, { numerals: this.get('scaleLabels') || 'both' });
            this.out.setPreload(this.get('preload') !== false);
            this.out.batch(() => this._draw(d, s, sc, now));
        }
        // the theme is up: now the car's speed limit, for M Track's own sign (startProbe, below)
        if (!d.show) this.shownAt = null; else if (this.shownAt === null) this.shownAt = now;
        if (d.show && this.probeTimer && !this.probe.running && now - this.shownAt >= T.probeShownMs) this.startProbe();
        this._status(now, s);
    }

    /** What a tick sends: the view, the test pattern, shown or not, the watchdog. */
    _draw(d, s, sc, now) {
        const willShow = d.show || d.reason === 'hold';
        if (!d.show) this.rate.frames.clear();       // the time hidden is no wait between two frames
        if (willShow || this.ticks % 8 === 0) {
            this._count(this.out.apply(this._view(now, sc, s)), now);
            if (d.show) this.rate.frames.add(1, now);
        }
        // the test pattern follows the same decision as the theme: every release reason takes it away too
        const test = this.test && d.show;
        if (test) this.out.testPattern(true);
        else if (this.out.test) this.out.testPattern(false);
        this.out.setShown(d.show && !this.test);
        const paused = this.wdPauseUntil && now < this.wdPauseUntil && this.wdPauseUntil - now <= 4000;
        if (d.show && !paused && this.get('watchdog') !== false && now - this.lastArm >= T.watchdogArmMs) { this.out.watchdog(true); this.lastArm = now; this._count(1, now); }
    }

    /** A frame between two ticks: the rev pointers alone, and only while the theme shows. Left out when the service is behind. */
    _motion() {
        const now = this.now();
        this._pollMoving(now);
        if (!this.out || !this.decision.show || this.test || this.out.busy()) return;
        const rpm = this.demo || num(this.tele.get('rpm')) ? this._glide(now) : null;
        if (rpm === null) return;
        this.out.batch(() => this._count(this.out.move(V.motion(rpm, this.lastScale)), now));
        this.rate.frames.add(1, now);
    }
    /** Keeps speed and rpm fresh: the car notifies only on change, and not at every change. */
    _pollMoving(now) {
        if (!this.sig) return;
        ['speed', 'rpm'].forEach((k) => { const a = this.tele.validAt(k); if (a === null || now - a >= T.pollAfterMs[k] || now < a) this.sig.poll(k, now); });
    }
    /** The rpm to draw now. */
    _glide(now) {
        const dt = (now - this.glideAt) / 1000;
        this.glideAt = now;
        return this.glide.at(now, dt);
    }

    /** The car's values now; the clock run on from when the cluster last sent it. */
    _snap(now) {
        const t = this.tele.snapshot(T.gapHoldMs), c = t.clock;
        if (c && num(c.at)) {
            const ms = ((c.h * 60 + c.m) * 60 + (c.s || 0)) * 1000 + Math.max(0, now - c.at);
            const min = Math.floor(ms / 60000) % 1440;
            t.clock = { h: Math.floor(min / 60), m: min % 60 };
        }
        // the tyres, where they are read: over when no read has brought them for a while
        Object.keys(this.tyreRead).forEach((k) => { if (now - this.tele.validAt(k) > T.tyreStaleMs) t[k] = null; });
        return t;
    }

    _view(now, sc, s) {
        let t;
        if (this.demo) t = this._demoSnap(now);
        else t = this._snap(now);
        const rpmIn = num(t.rpm) ? t.rpm : null;
        const leadMs = Number(this.get('shiftLead')) || 0;
        const rpmLead = this.demo ? rpmIn : (num(rpmIn) ? this.lead.feed(rpmIn, now, leadMs, 300) : null);
        if (num(rpmIn)) this.glide.feed(rpmIn, now);     // the demo's; the car's own are fed as they come
        const rpmShown = num(rpmIn) ? this._glide(now) : null;
        const cold = R.coldLimit(t.oil, sc, this._coldOpts());
        const shift = this.lights.update(rpmLead, sc, cold, now, this.get('shiftFlash') !== false);
        const dn = this.get('nightDim') || 'auto';
        const night = dn === 'on' || (dn === 'auto' && this._dayNight(t.dayNight, now) === 'night');
        this.lastShift = shift; this.lastCold = cold; this.lastScale = sc;
        const acc = this._acc(now), pace = this.pace.at(acc, now, this.get('accLook') !== 'still');
        return V.build({
            t, sc, cold, rpm: rpmShown, shift, mode: this.demo ? (t.mode || 'sport') : s.mode,
            bc: { page: this.pages.current(), index: this.pages.index(), count: this.pages.count() },
            demo: !!this.demo, night, get: this.get, message: this._message(now), sign: this._sign(now), lim: this._lim(now), acc: acc && Object.assign(acc, { pace }),
        });
    }

    /** The car's day or night, a new one once it has stayed dayNightMs: passing under a bridge does not dim the cluster and back. */
    _dayNight(x, now) {
        if (this.nightNow === null || x === this.nightNow || x === null) { if (x !== null) this.nightNow = x; this.nightNext = null; return this.nightNow; }
        if (!this.nightNext || this.nightNext.x !== x || now < this.nightNext.at) this.nightNext = { x, at: now };
        if (now - this.nightNext.at >= T.dayNightMs) { this.nightNow = x; this.nightNext = null; this._noteSlots('the car says ' + x); }
        return this.nightNow;
    }

    _count(n, now) { this.rate.msgs.add(n, now); }

    /* ---------------- demo, restore, test ---------------- */
    startDemo() {
        if (!this._parked()) return 'The demo plays only while the car is parked';
        this.demo = { start: this.now(), sim: new DieselSim({ oilStart: 45, fuelL: num(this.tele.get('fuelL')) ? this.tele.get('fuelL') : 38 }) };
        this.glide.reset(0);
        this.log.info('demo started (parked)');
        this._tick();
        return '';
    }
    stopDemo(why) {
        if (!this.demo) return;
        this.demo = null;
        this.glide.reset(null);          // the needles stand on the car's own revs at once, with nothing of the demo's in them
        this.lead = new Lead();
        this.log.info('demo stopped' + (why ? ': ' + why : ''));
    }
    _demoSnap(now) {
        const d = this.demo.sim.at((now - this.demo.start) / 1000);
        const live = this._snap(now);
        return {
            speed: d.speed, rpm: d.rpm, coolant: d.coolant, oil: d.oil, stage: d.stage, gear: d.gear, program: null,
            mode: live.mode, engine: 'diesel', fuelL: d.fuelL, rangeKm: d.rangeKm, outside: num(live.outside) ? live.outside : d.outside,
            consumption: d.consumption, avgSpeed: d.avgSpeed, tripKm: d.tripKm, tripMin: d.tripMin, boost: d.rpm > 1000 ? Math.min(1.95, Math.max(0, ((d.rpm - 900) / 3200) * 1.85)) : 0,
            clock: live.clock || d.clock, dayNight: live.dayNight,
        };
    }
    restore() { this.stopDemo('BMW display now'); this.test = false; this.restoreOn = true; this.log.info('BMW display restored by the user'); this._tick(); }
    resume() { this.restoreOn = false; this.log.info('M Track resumed by the user'); this._tick(); }
    testPattern(on) {
        if (on && !this._parked()) return 'The test pattern shows only while the car is parked';
        this.test = !!on;
        this._tick();
        return '';
    }
    simulateBc() { this._bcClick(); this._tick(); }
    /**
     * Parked check of the watchdog on this car: stops re-arming for 4 s. A KOMBI that plays renderer animations
     * fades the gear, speed and blades out about one and a half seconds later and the texts within about 3.5 s, and shows
     * them again when re-arming resumes; one that plays none keeps them drawn (then only a crash or exit removes a
     * hung app's theme).
     */
    watchdogTest() {
        if (!this._parked()) return 'The watchdog test runs only while the car is parked';
        if (!this.decision.show) return 'Show M Track first (SPORT, or Play demo)';
        if (this.get('watchdog') === false) return 'Turn the renderer watchdog on first';
        this.wdPauseUntil = this.now() + 4000;
        this.log.info('watchdog test: re-arming paused for 4 s');
        return 'Watch the cluster: a fade means this KOMBI plays the watchdog';
    }

    /** What the centre screen's live preview draws: the same view the cluster gets, built on demand. */
    previewModel() {
        const now = this.now();
        const t = this.demo ? this._demoSnap(now) : this._snap(now);
        const sc = this._scale();
        const cold = R.coldLimit(t.oil, sc, this._coldOpts());
        if (!this.prevLights) this.prevLights = new R.ShiftLights(C.SHIFT.perSide);
        const shift = this.prevLights.update(t.rpm, sc, cold, now, this.get('shiftFlash') !== false);
        const mode = this.demo ? (t.mode || 'sport') : t.mode;
        const view = V.build({ t, sc, cold, rpm: t.rpm, shift, mode, bc: { page: this.pages.current(), index: this.pages.index(), count: this.pages.count() },
            demo: !!this.demo, night: false, get: this.get, message: this._message(now), sign: this._limit(now), lim: this._lim(now), acc: this._acc(now) });
        return { view, t, sc, cold, rpm: t.rpm, shift, mode, get: this.get, speedText: require('./mt_format').speed(t.speed, this.get('speedCal')) };
    }

    /* ---------------- status ---------------- */
    status() {
        const now = this.now(), d = this.decision, o = this.out ? this.out.state() : null;
        // the scale and the cold limit as the settings and the car say now (also while no view is built: M Track off)
        const sc = this._scale();
        const cold = this.demo ? this.lastCold : R.coldLimit(this.tele.get('oil'), sc, this._coldOpts());
        const sigs = this.sig ? this.sig.status() : {};
        return {
            showing: d.show, reason: d.reason, reasonText: d.reason === 'held' && this.away && this.away.open ? 'BMW\'s list is open on the cluster' : Gd.REASONS[d.reason] || d.reason,
            reasonDetail: d.reason === 'layerError' && o ? o.layerError : '',
            mode: this.tele.get('mode'), modeRaw: this.modeRaw, theme: M.themeFor(this.tele.get('mode'), this.get).theme,
            demo: !!this.demo, test: this.test, restore: this.restoreOn, parked: this._parked(),
            renderer: o, signals: sigs,
            // fresh as each is meant to be: speed and rpm by their guard timeouts, the tyres by their 10 s reads
            telemetry: this.tele.table({ speed: 1000, rpm: 1500, tyreP: T.tyreStaleMs, tyreT: T.tyreStaleMs, tyreTarget: T.tyreStaleMs }),
            scale: sc, cold, shift: this.out ? this.lastShift : null,
            bc: { mode: this.get('bcMode'), page: this.pages.current(), clicks: this.bc.clicks, source: this.bc.lastSource,
                available: this.bc.available(), ago: this.lastBc ? now - this.lastBc : null, peekLeft: this.peek.left(now) },
            errors: this.guard.count(), tripped: this.guard.tripped(), killed: this.killed, killPath: this.killPath,
            msgRate: Math.round(this.rate.msgs.per(now)),
            // frames sent a second and the longest wait between two; new rpm values a second, as the car sent them and as read
            motion: { fps: Math.round(this.rate.frames.per(now)), gap: this.rate.frames.gap(now), sent: Math.round(this.rate.sent.per(now) * 10) / 10, read: Math.round(this.rate.read.per(now) * 10) / 10 },
            engine: this.tele.get('engine'), sign: this._limit(now), lim: this._lim(now), acc: this._acc(now),
        };
    }
    _status(now, s) {
        const key = [this.decision.reason, s.mode, !!this.demo, this.test, this.restoreOn, this.out && this.out.state().link,
            this.out && this.out.state().target, this.killed, this.guard.tripped()].join('|');
        if (key !== this.statusKey || now - (this.statusAt || 0) > 1000) {
            if (key !== this.statusKey) this.log.info('status: ' + key);
            this.statusKey = key; this.statusAt = now;
            this.emit('status');
        }
    }
}

module.exports = { Engine };
