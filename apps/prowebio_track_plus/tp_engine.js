'use strict';
/**
 * tp_engine.js - M Track's core: the car's signals in, the supervisor's decision, the theme out. Node 8.
 *
 *   const eng = new Engine({ log, settings, signals, dataDir, now });
 *   eng.start(); eng.stop();
 *   eng.status()                         what the centre screen shows (why M Track is or is not showing, ...)
 *   eng.startDemo() / stopDemo()         parked only; marked DEMO on the cluster
 *   eng.restore() / resume()             BMW's display now, until resume or the next drive-mode change
 *   eng.testPattern(on)                  parked only: the calibration pattern
 *   eng.on('status', fn)                 when status() changes (at most 4 times a second)
 *
 * Every callback runs inside the error guard: on the car an uncaught exception would end the app, and the
 * platform wipes an app's data after a crash and uninstalls it after a second one.
 */
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const C = require('./tp_config');
const D = require('./tp_decode');
const R = require('./tp_rpm');
const M = require('./tp_modes');
const V = require('./tp_view');
const Gd = require('./tp_guard');
const { BcButton, BcPages, Peek, PAGE_ORDER } = require('./tp_bc');
const { Telemetry } = require('./tp_telemetry');
const { Spring, Lead } = require('./tp_smooth');
const { DieselSim } = require('./tp_sim');
const { Signals } = require('./tp_signals');
const { ClusterOut } = require('./tp_cluster');

const num = (v) => typeof v === 'number' && isFinite(v);
const T = C.TIMING;

class Engine extends EventEmitter {
    constructor(o) {
        super();
        this.log = o.log;
        this.settings = o.settings;
        this.dataDir = o.dataDir || process.cwd();
        this.now = o.now || Date.now;
        this.source = o.signals;
        this.OutClass = o.Out || ClusterOut;
        this.socketPath = o.socket || null;
        this.get = (k) => this.settings.get(k);
        this.tele = new Telemetry(this.now);
        this.bc = new BcButton();
        this.pages = new BcPages();
        this.peek = new Peek();
        this.lights = new R.ShiftLights(C.SHIFT.perSide);
        this.spring = new Spring(30);
        this.lead = new Lead();
        this.sup = new Gd.Supervisor(T.showHoldMs);
        this.guard = Gd.createErrorGuard({ log: this.log, now: this.now });
        this.guard.onTrip(() => { this.log.error('M Track stopped after repeated errors'); this._tick(); });
        this.out = null;
        this.sig = null;
        this.timer = null;
        this.killed = false;
        this.restoreOn = false;
        this.demo = null;          // { start, sim } while a demo plays
        this.test = false;
        this.ccNewAt = null;
        this.ccPrev = null;
        this.ccSeen = false;
        this.heldUntil = null;
        this.lastMode = undefined;
        this.started = 0;
        this.lastTick = 0;
        this.lastArm = 0;
        this.decision = { show: false, reason: 'starting', close: false };
        this.msgs = 0; this.msgWindow = []; this.ticks = 0;
        this.statusKey = '';
    }

    start() {
        this.started = this.now();
        this.pages.set(this._pageList());
        this.sig = new Signals({ source: this.source, log: this.log, guard: this.guard.guard, onSignal: (i, f, v, polled) => this._signal(i, f, v, polled) });
        this.sig.start().catch((e) => this.log.error('signals: ' + e));
        if (this.settings.onChange) this.settings.onChange(this.guard.guard('settings', (k) => this._setting(k)));
        this.killPath = path.join(this.dataDir, C.FILES.kill);
        this.killTimer = setInterval(this.guard.guard('kill file', () => {
            let k;
            try { k = fs.existsSync(this.killPath); } catch (e) { k = true; }   // a failed check counts as found: the safe side
            if (k !== this.killed) { this.killed = k; this.log.warn(k ? 'kill file found: M Track off' : 'kill file gone'); }
        }), T.killPollMs);
        this.log.info('M Track engine started (data ' + this.dataDir + ')');
        this._schedule(0);
    }

    stop() {
        if (this.timer) clearTimeout(this.timer);
        if (this.killTimer) clearInterval(this.killTimer);
        this.timer = this.killTimer = null;
        if (this.sig) this.sig.stop();
        if (this.out) this.out.stop();
        this.out = null;
    }

    _schedule(ms) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(this.guard.guard('tick', () => { this.timer = null; this._tick(); this._schedule(this._nextMs()); }), ms);
    }
    /** 30 a second while the theme shows or is about to; 4 a second otherwise. */
    _nextMs() { return this.decision.show || this.decision.reason === 'hold' || this.demo || this.test ? T.tickMs : T.idleMs; }

    /* ---------------- the car's signals ---------------- */
    _signal(iface, field, v, polled) {
        const t = this.tele, now = this.now();
        switch (field) {
            case 'statusCarSpeed2': t.set('speed', D.speed(v)); break;
            case 'statusEngineSpeed2': {
                const r = D.rpm(v);
                t.set('rpm', r);
                if (num(r)) this.lead.feed(r, now, 0);
                break;
            }
            case 'statusEngineTemperature': { const x = D.engineTemps(v); t.set('coolant', x.coolant); t.set('oil', x.oil); break; }
            // The selector letter BMW shows (P R N D) is statusGearboxDrive's stage. DataPowerTrain2 is the engaged gear:
            // at a standstill in D (Auto Hold, the gearbox's neutral at a stop) it reads N, and it used to overwrite D
            // (first drive on the G21). It now fills in only what statusGearboxDrive does not send: the letter on cars
            // that never send that, the gear number when that has none. Both readings show in Diagnostics.
            case 'statusGearboxDrive': {
                const g = D.gearbox(v);
                t.set('gearBox', (g.stage || '-') + '/' + (g.gear === null ? '-' : g.gear));
                if (g.stage !== null) { this.boxStage = true; t.set('stage', g.stage); }
                if (g.gear !== null) { this.boxGear = true; t.set('gear', g.gear); }
                break;
            }
            case 'DataPowerTrain2': {
                const g = D.gearSelection(v);
                t.set('gearSel', g ? g.stage + '/' + g.gear : null);
                if (g && !this.boxStage) t.set('stage', g.stage);
                if (g && !this.boxGear) t.set('gear', g.gear);
                break;
            }
            case 'dataDisplayGearbox': t.set('program', D.program(v)); break;
            case 'statusFESVehicleDynamicSwitchHMI': t.set('mode', D.driveMode(v)); break;
            case 'statusVehiclePartType': { const e = D.engineType(v); if (e) t.set('engine', e); break; }
            case 'statusRangeTankStatus': { const x = D.tank(v); t.set('fuelL', x.fuelL); t.set('rangeKm', x.rangeKm); if (x.odoKm !== null) t.set('odoKm', x.odoKm); break; }
            case 'statusTyrePressure': { const x = D.tyrePressures(v, 'actualValuePressureTyre'); if (x.psi) this.tyrePsi = true; t.set('tyreP', D.anyCorner(x) ? x : null); break; }
            case 'statusTargetTyrePressure': { const x = D.tyrePressures(v, 'targetPressureTyre'); t.set('tyreTarget', D.anyCorner(x) ? x : null); break; }
            case 'statusTyreTemperature': { const x = D.tyreTemps(v, !!this.tyrePsi); t.set('tyreT', D.anyCorner(x) ? x : null); break; }
            case 'ExteriorTemperature': t.set('outside', D.ambient(v)); break;
            case 'statusBordcomputerAverage': { const x = D.bcAverage(v); t.set('consumption', x.consumption); t.set('avgSpeed', x.avgSpeed); break; }
            case 'statusBordcomputerTravelData': { const x = D.bcTravel(v); t.set('tripKm', x.tripKm); t.set('tripMin', x.tripMin); break; }
            case 'statusShowTimeDate': t.set('clock', D.clock(v)); break;
            case 'statusDayNightChangeOver': t.set('dayNight', D.dayNight(v)); break;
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
            case 'basicList': {
                const n = D.ccCount(v);
                this.ccSeen = true;
                t.set('ccCount', n);
                if (num(n) && num(this.ccPrev) && n > this.ccPrev) this.ccNewAt = now;
                if (num(n)) this.ccPrev = n;
                break;
            }
            case 'newCCMessage': this.ccSeen = true; this.ccNewAt = now; this.log.info('new Check Control message: M Track gives way'); break;
            default: break;
        }
        // a new rpm or speed while showing: draw it in the next tick (already at 30 a second)
        void polled;
    }

    _bcClick() {
        const mode = this.get('bcMode') || 'trackplus', now = this.now();
        this.lastBc = now;
        if (mode === 'peek') {
            this.peek.press(now, Math.max(3, Math.min(60, Number(this.get('bcPeekSec')) || 10)) * 1000);
            this.log.info('BC button: BMW display for ' + Math.round(this.peek.left(now) / 1000) + ' s');
        } else if (mode === 'trackplus') {
            this.log.info('BC button: page ' + this.pages.next());
        }
    }

    _pageList() { return PAGE_ORDER.filter((p) => this.get('bcPage_' + p) !== false); }

    _setting(key) {
        if (/^bcPage_/.test(key)) this.pages.set(this._pageList());
        if (key === 'bcMode') this.peek.cancel();
        if (key === 'enabled' && this.get('enabled') !== false) { this.guard.reset(); }
        this._tick();
    }

    /* ---------------- decisions ---------------- */
    _parked() {
        const sp = this.tele.get('speed'), stage = this.tele.get('stage');
        const fresh = this.tele.status('speed', 1500) === 'present';
        return fresh && num(sp) && sp <= T.parkedKmh && (stage === null || stage === 'P' || stage === 'N');
    }

    _state(now) {
        const t = this.tele, get = this.get;
        const mode = t.get('mode');
        if (mode !== this.lastMode) {
            if (this.lastMode !== undefined && this.restoreOn) { this.restoreOn = false; this.log.info('drive mode changed: BMW display restore ends'); }
            this.lastMode = mode;
        }
        const th = M.themeFor(mode, get);
        const ccRule = get('ccGuard') === 'active' ? 'active' : 'new';
        const ccRecent = num(this.ccNewAt) && now - this.ccNewAt >= 0 && now - this.ccNewAt < T.ccHoldMs;
        const ccActive = ccRecent || (ccRule === 'active' && num(t.get('ccCount')) && t.get('ccCount') > 0);
        const o = this.out ? this.out.state() : { link: 'off', target: 'idle' };
        if ((o.target === 'waiting' || o.target === 'parked') && this.out && this.out.shown) this.heldUntil = now + T.heldBackoffMs;
        const parked = this._parked();
        if (this.demo && (!parked || now - this.demo.start > T.demoMaxMs)) this.stopDemo(parked ? 'finished' : 'the car moved');
        if (this.test && !parked) { this.testPattern(false); this.log.warn('test pattern stopped: the car moved'); }
        return {
            enabled: get('enabled') !== false,
            killed: this.killed,
            tripped: this.guard.tripped(),
            link: o.link === 'off' ? 'connecting' : o.link,
            quarantined: !!o.quarantine,
            layerError: !!o.layerError,
            restore: this.restoreOn,
            ccActive,
            ccWaiting: !this.ccSeen && now - this.started < 3000,
            target: o.target,
            heldUntil: this.heldUntil,
            speedAt: t.validAt('speed'),
            rpmAt: t.validAt('rpm'),
            speedStaleMs: get('speedTimeout'),
            lastErrorAt: this.guard.lastErrorAt(),
            demo: !!(this.demo || this.test),
            moving: !parked,
            bcPeek: (get('bcMode') === 'peek') && this.peek.active(now),
            theme: th.theme,
            themeWhy: th.why,
            mode,
        };
    }

    _scale() {
        const prof = R.profileOf(this.get('engineProfile'), this.tele.get('engine'));
        return R.resolveScale(this.get, prof);
    }

    _tick() {
        const now = this.now();
        const dt = this.lastTick ? (now - this.lastTick) / 1000 : 0.033;
        this.lastTick = now;
        this.ticks++;
        // keep speed and rpm fresh: the car notifies only on change
        if (this.sig) {
            ['speed', 'rpm'].forEach((k) => { const a = this.tele.validAt(k); if (a === null || now - a > T.pollAfterMs) this.sig.poll(k, now); });
            // the tyres, while the tyre block is chosen (the car is not known to notify them)
            if ((this.get('leftBlock') || 'tyres') === 'tyres' && now - (this.tyrePollAt || -1e12) >= T.tyrePollMs) {
                this.tyrePollAt = now;
                ['tyreP', 'tyreT', 'tyreTarget'].forEach((k) => this.sig.poll(k, now));
            }
        }
        const s = this._state(now);
        const d = this.decision = this.sup.decide(s, now);
        // the connection: closed for off / kill / error trip, else kept (hidden layers stay loaded)
        if (d.close) {
            if (this.out) { this.out.stop(); this.out = null; this.log.info('renderer connection closed: ' + d.reason); }
        } else if (!this.out) {
            this.out = new this.OutClass({ log: this.log, now: this.now, socket: this.socketPath || undefined });
            this.out.on('change', () => {});
            this.out.start();
        }
        if (this.out) {
            const sc = this._scale();
            this.out.sheets(sc, { numerals: this.get('scaleLabels') || 'both' });
            this.out.setPreload(this.get('preload') !== false);
            const willShow = d.show || d.reason === 'hold';
            if (willShow || this.ticks % 8 === 0) {
                const view = this._view(now, dt, sc, s);
                this._count(this.out.apply(view), now);
            }
            if (this.test) this.out.testPattern(true);
            else if (this.out.test) this.out.testPattern(false);
            this.out.setShown(d.show && !this.test);
            const paused = this.wdPauseUntil && now < this.wdPauseUntil;
            if (d.show && !paused && this.get('watchdog') !== false && now - this.lastArm >= T.watchdogArmMs) { this.out.watchdog(true); this.lastArm = now; this._count(1, now); }
        }
        this._status(now, s);
    }

    _view(now, dt, sc, s) {
        let t;
        if (this.demo) t = this._demoSnap(now);
        else t = this.tele.snapshot();
        const rpmIn = num(t.rpm) ? t.rpm : null;
        const leadMs = Number(this.get('shiftLead')) || 0;
        const rpmLead = this.demo ? rpmIn : (num(rpmIn) ? this.lead.feed(rpmIn, now, leadMs, 300) : null);
        const rpmShown = num(rpmIn) ? this.spring.step(rpmIn, dt) : null;
        const cold = R.coldLimit(t.oil, sc, { enabled: this.get('coldEngine') !== false, limit: this.get('coldLimit'), fullC: this.get('coldWarmC') });
        const shift = this.lights.update(rpmLead, sc, cold, now, this.get('shiftFlash') !== false);
        const dn = this.get('nightDim') || 'auto';
        const night = dn === 'on' || (dn === 'auto' && t.dayNight === 'night');
        this.lastShift = shift; this.lastCold = cold; this.lastScale = sc;
        return V.build({
            t, sc, cold, rpm: rpmShown, shift, mode: this.demo ? (t.mode || 'sport') : s.mode,
            bc: { page: this.pages.current(), index: this.pages.index(), count: this.pages.count() },
            demo: !!this.demo, night, get: this.get,
        });
    }

    _count(n, now) {
        this.msgs += n;
        this.msgWindow.push([now, n]);
        while (this.msgWindow.length && now - this.msgWindow[0][0] > 5000) this.msgWindow.shift();
    }

    /* ---------------- demo, restore, test ---------------- */
    startDemo() {
        if (!this._parked()) return 'The demo plays only while the car is parked';
        this.demo = { start: this.now(), sim: new DieselSim({ oilStart: 45, fuelL: num(this.tele.get('fuelL')) ? this.tele.get('fuelL') : 38 }) };
        this.spring.reset(0);
        this.log.info('demo started (parked)');
        this._tick();
        return '';
    }
    stopDemo(why) {
        if (!this.demo) return;
        this.demo = null;
        this.log.info('demo stopped' + (why ? ': ' + why : ''));
    }
    _demoSnap(now) {
        const d = this.demo.sim.at((now - this.demo.start) / 1000);
        const live = this.tele.snapshot();
        return {
            speed: d.speed, rpm: d.rpm, coolant: d.coolant, oil: d.oil, stage: d.stage, gear: d.gear, program: null,
            mode: live.mode, engine: 'diesel', fuelL: d.fuelL, rangeKm: d.rangeKm, outside: num(live.outside) ? live.outside : d.outside,
            consumption: d.consumption, avgSpeed: d.avgSpeed, tripKm: d.tripKm, tripMin: d.tripMin,
            clock: live.clock || d.clock, dayNight: live.dayNight,
        };
    }
    restore() { this.restoreOn = true; this.log.info('BMW display restored by the user'); this._tick(); }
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
     * fades the gear, speed and blades out about half a second later and the panels within about 3.5 s, and shows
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
        const t = this.demo ? this._demoSnap(now) : this.tele.snapshot();
        const sc = this._scale();
        const cold = R.coldLimit(t.oil, sc, { enabled: this.get('coldEngine') !== false, limit: this.get('coldLimit'), fullC: this.get('coldWarmC') });
        if (!this.prevLights) this.prevLights = new R.ShiftLights(C.SHIFT.perSide);
        const shift = this.prevLights.update(t.rpm, sc, cold, now, this.get('shiftFlash') !== false);
        const mode = this.demo ? (t.mode || 'sport') : t.mode;
        const view = V.build({ t, sc, cold, rpm: t.rpm, shift, mode, bc: { page: this.pages.current(), index: this.pages.index(), count: this.pages.count() },
            demo: !!this.demo, night: false, get: this.get });
        return { view, t, sc, cold, rpm: t.rpm, shift, mode, get: this.get, speedText: require('./tp_format').speed(t.speed, this.get('speedCal')) };
    }

    /* ---------------- status ---------------- */
    status() {
        const now = this.now(), d = this.decision, o = this.out ? this.out.state() : null;
        const rate = this.msgWindow.reduce((a, m) => a + m[1], 0) / 5;
        const sigs = this.sig ? this.sig.status() : {};
        return {
            showing: d.show, reason: d.reason, reasonText: Gd.REASONS[d.reason] || d.reason,
            reasonDetail: d.reason === 'layerError' && o ? o.layerError : '',
            mode: this.tele.get('mode'), theme: M.themeFor(this.tele.get('mode'), this.get).theme,
            demo: !!this.demo, test: this.test, restore: this.restoreOn, parked: this._parked(),
            renderer: o, signals: sigs,
            telemetry: this.tele.table({ speed: 1000, rpm: 1500 }),
            scale: this.lastScale || this._scale(), cold: this.lastCold, shift: this.lastShift,
            bc: { mode: this.get('bcMode'), page: this.pages.current(), clicks: this.bc.clicks, source: this.bc.lastSource,
                available: this.bc.available(), lastAt: this.lastBc || null, peekLeft: this.peek.left(now) },
            errors: this.guard.count(), tripped: this.guard.tripped(), killed: this.killed, killPath: this.killPath,
            msgRate: Math.round(rate), engine: this.tele.get('engine'),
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
