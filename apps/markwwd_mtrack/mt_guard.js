'use strict';
/**
 * mt_guard.js - whether M Track may cover BMW's cluster right now. Pure decisions, Node 8; every time is passed in.
 *
 *   blocker(s, now)          the first reason M Track must not show ('' when nothing blocks), in priority order
 *   Supervisor               adds the show hold (every condition true for TIMING.showHoldMs) and remembers why
 *   createErrorGuard(o)      wraps callbacks: a throw is logged and counted, never rethrown (on the car an
 *                            uncaught exception exits the app, and the platform wipes or uninstalls it)
 *
 * Releasing is always immediate: one failing condition hides every layer in the same tick. Showing waits for
 * the hold. Severe reasons (off, kill file, error trip) close the renderer connection altogether.
 */
const C = require('./mt_config');
const { mono } = require('./mt_clock');

const num = (v) => typeof v === 'number' && isFinite(v);

const REASONS = {
    '': 'Showing',
    hold: 'Showing in a moment',
    off: 'M Track is switched off',
    kill: 'Off: the DISABLE file is in the app\'s data folder',
    tripped: 'Stopped after repeated errors: switch M Track off and on',
    starting: 'Connecting to the cluster renderer',
    renderer: 'cluster-render is not available: install it from robertnisipeanu/idrive-apps (0.9.0 or newer)',
    quarantine: 'The cluster renderer has paused M Track until the next drive',
    layerError: 'The cluster refused part of the theme',
    restore: 'BMW display restored (until you resume or change mode)',
    cc: 'A Check Control message: BMW\'s display has priority',
    door: 'A door is open: BMW\'s display',
    ahead: 'BMW warns about the car ahead: BMW\'s display',
    ccSignal: 'Waiting for the Check Control signal',
    locked: 'The cluster is showing a warning',
    held: 'BMW is using the cluster panel',
    nospeed: 'No current vehicle speed: BMW\'s speedometer stays',
    norpm: 'No current engine speed: BMW\'s display stays',
    error: 'An error: BMW\'s display for a moment',
    demoMoving: 'Demo stopped: the car is moving',
    bcpeek: 'BMW\'s BC card (BC peek)',
    mode: 'BMW display in this driving mode',
    fallback: 'No driving mode from the car: BMW display',
};
/** Reasons that close the connection (the service then drops every layer at once). */
const CLOSE = { off: true, kill: true, tripped: true };

/**
 * s = {
 *   enabled, killed, tripped,
 *   link: 'ready' | 'connecting' | 'down' | 'unsupported', quarantined, layerError,
 *   restore (user: BMW display now), ccActive (a new message in its hold, or any active with 'active'),
 *   doorMoving (a door open above TIMING.doorMovingKmh),
 *   warnAhead (the display data's warning about the car ahead, now or within TIMING.accWarnMs),
 *   ccWaiting (the CC signal has not settled and the guard requires it),
 *   target: the panel's last state ('idle' 'acquiring' 'shown' 'lingering' 'waiting' 'parked' 'unavailable' ...),
 *   heldUntil (ms: after BMW took the panel, wait before asking again),
 *   speedAt, rpmAt (ms of the last valid value), speedStaleMs,
 *   lateUntil (the app itself stood still for a moment: until then an old speed may still be answered),
 *   lastErrorAt, demo (a demo is playing), moving (speed over the parked limit, or unknown),
 *   bcPeek, theme ('mtrack' | 'factory'), themeWhy ('mode' | 'fallback' | 'fixed'),
 * }
 */
function blocker(s, now) {
    const T = C.TIMING;
    if (s.enabled !== true) return 'off';
    if (s.killed) return 'kill';
    if (s.tripped) return 'tripped';
    if (s.quarantined) return 'quarantine';
    if (s.link === 'unsupported' || s.link === 'down') return 'renderer';
    if (s.link !== 'ready') return 'starting';
    if (s.layerError) return 'layerError';
    if (s.restore) return 'restore';
    if (s.demo && s.moving) return 'demoMoving';
    if (s.ccActive) return 'cc';
    if (s.warnAhead) return 'ahead';
    if (s.doorMoving) return 'door';
    if (s.ccWaiting) return 'ccSignal';
    if (s.target === 'unavailable') return 'locked';
    if (s.target === 'waiting' || s.target === 'parked') return 'held';
    if (num(s.heldUntil) && now < s.heldUntil && s.heldUntil - now <= T.heldBackoffMs) return 'held';
    if (!s.demo) {
        const staleMs = num(s.speedStaleMs) && s.speedStaleMs >= T.speedStaleMinMs && s.speedStaleMs <= T.speedStaleMaxMs
            ? s.speedStaleMs : T.speedStaleMs;
        const late = num(s.lateUntil) && now < s.lateUntil && s.lateUntil - now <= T.lateMs;
        if (!num(s.speedAt) || (now - s.speedAt > staleMs && !late) || now < s.speedAt) return 'nospeed';
        if (!num(s.rpmAt) || now - s.rpmAt > T.rpmStaleMs || now < s.rpmAt) return 'norpm';
    }
    if (num(s.lastErrorAt) && now - s.lastErrorAt >= 0 && now - s.lastErrorAt < T.errorHoldMs) return 'error';
    if (s.bcPeek) return 'bcpeek';
    if (!s.demo && s.theme !== 'mtrack') return s.themeWhy === 'fallback' ? 'fallback' : 'mode';
    return '';
}

class Supervisor {
    constructor(holdMs) { this.holdMs = num(holdMs) ? holdMs : C.TIMING.showHoldMs; this.since = null; this.reason = 'starting'; this.shown = false; }
    /** The conditions have held long enough already (BMW's list has just closed): shown at the next decision if nothing else stands against it. */
    ready(now) { this.since = now - this.holdMs; }
    /** -> { show, reason, close }. */
    decide(s, now) {
        const b = blocker(s, now);
        if (b) {
            this.since = null; this.shown = false; this.reason = b;
            return { show: false, reason: b, close: !!CLOSE[b] };
        }
        if (this.shown) { this.reason = ''; return { show: true, reason: '', close: false }; }
        if (this.since === null || now < this.since) this.since = now;
        if (now - this.since >= this.holdMs) { this.shown = true; this.reason = ''; return { show: true, reason: '', close: false }; }
        this.reason = 'hold';
        return { show: false, reason: 'hold', close: false };
    }
}

/**
 * The error guard. o = { log, now, limit, windowMs }. guard(name, fn) returns fn wrapped: a throw or a rejected
 * promise is logged (at most once per name every 10 s) and counted; `limit` errors within `windowMs` trip it.
 */
function createErrorGuard(o) {
    const log = o.log, now = o.now || mono;
    const limit = o.limit || C.TIMING.errorLimit, windowMs = o.windowMs || C.TIMING.errorWindowMs;
    let times = [], tripped = false, lastAt = null;
    const lastLog = Object.create(null), onTrip = [], onError = [];
    function record(name, e) {
        const t = now();
        try {
            if (!(lastLog[name] > t - 10000)) { lastLog[name] = t; log.error('error in ' + name + ': ' + (e && e.stack || e)); }
        } catch (x) { /* the log failed: still count */ }
        times = times.filter((x) => x > t - windowMs).concat([t]);
        lastAt = t;
        onError.forEach((fn) => { try { fn(name); } catch (x) { /* a handler must not throw */ } });
        if (!tripped && times.length >= limit) {
            tripped = true;
            try { log.error('stopped after ' + times.length + ' errors in ' + windowMs + ' ms'); } catch (x) { /* ignore */ }
            onTrip.forEach((fn) => { try { fn(); } catch (x) { /* ignore */ } });
        }
    }
    function guard(name, fn) {
        return function guarded() {
            try {
                const r = fn.apply(this, arguments);
                if (r && typeof r.then === 'function') return r.then(null, (e) => { record(name, e); });
                return r;
            } catch (e) {
                record(name, e);
                return undefined;
            }
        };
    }
    return {
        guard, record,
        tripped: () => tripped,
        lastErrorAt: () => lastAt,
        count: () => times.length,
        onTrip: (fn) => { onTrip.push(fn); },
        onError: (fn) => { onError.push(fn); },
        reset: () => { tripped = false; times = []; },
    };
}

module.exports = { REASONS, CLOSE, blocker, Supervisor, createErrorGuard };
