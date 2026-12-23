'use strict';
/**
 * mt_sign.js - the speed limit and the limiter's state BMW's display shows, for M Track to draw itself. Pure (every
 * time is passed in), Node 8.
 *
 * Two of the car's signals say it (members and value names from the G21's own interface list, docs/RESEARCH.md):
 *   display       TrafficSignDisplayControl.displaySpeedLimitAndNoPassingRestriction, what BMW's display is told to show
 *   recognition   TrafficSignRecognition.TrafficSignRecognition, the recognized limit as a class (class x 5 = km/h)
 *
 * Only a plain limit in km/h is drawn: not one with a supplementary sign (rain, time, trailer, ...), an uncertain or
 * foreign sign, a no-overtaking sign beside it, or anything marked invalid. BMW's own sign then shows, as without this.
 *
 *   const s = new Sign({ scale });
 *   s.feed('display' | 'recognition', value, now)       a value came
 *   s.gone('display' | 'recognition')                    its provider went away: only a new value counts after that
 *   s.read(now, { display: up, recognition: up })       -> { limit, warn, why }; limit 0: none to draw, why says so;
 *                                                          up: the signal's provider is there now; warn: 0, 1 or 2
 *   s.scale                                             'kmh' | 'class' | null: how displaySpeedLimit counts (below)
 *
 * The limiter (LIM, and LIM ASSIST with Speed Limit Assist) comes from one of two signals:
 *   the cluster's display data, DisplayDataServer.functionalLibraryData, on the G21: the symbol BMW's own display shows
 *     (ldmSym), its colour (ldmSymColor) and the set speed (cruiseCtrlSpeedHUD). Its values were seen on a drive with the
 *     limiter switched on and off four times (docs/RESEARCH.md); its standby was not
 *   the first signal's neighbour, TrafficSignDisplayControl.displayDriverAssistanceLongitudinal: dispSLD.dispSLDStatus off,
 *     standby or active, and StatusSLA not off for ASSIST. The G21 has no such signal: its names say what each means
 *
 * The active cruise control comes from the same display data: activeCruiseControl { symbolACC: the car ahead, barsColorACC: the
 * distance's colour, accBarsHUD } with ldmSym and the set speed. Its values' names are from the G21's own interface list; only
 * those with it off were seen (docs/RESEARCH.md).
 *
 *   const c = new Cruise(); c.feed(value, now); c.gone();
 *   c.read(now, up, moving) -> { known, state: 0 off | 1 on, not holding the speed | 2 active, car, bars: 1..4 or 0, sym: 0 | 1 | 2,
 *                      assist, set, critical, why }
 *
 *   const l = new Limiter(); l.feed(value, now); l.gone();
 *   l.read(now, up, moving) -> { known, state: 0 off | 1 standby | 2 active, assist, warn, set, why }; set: the speed it is set
 *                      to, in the car's own unit, 0 when there is none to show
 */

const SET = { min: 10, max: 300 };
const CYCLE = { times: 5, minGapMs: 50, maxGapMs: 2000, staleMs: 3000, movingMs: 5000 };       // staleMs: also the longest wait between two messages that come steadily

const num = (v) => typeof v === 'number' && isFinite(v);
/** An enum's value, which comes as its name or its number. */
const is = (v, name, n) => v === name || v === n || v === String(n);
/** The object in a value that has a member of this name (an event's outputs may sit one level down). */
function holder(v, member, depth) {
    if (!v || typeof v !== 'object') return null;
    if (Object.prototype.hasOwnProperty.call(v, member)) return v;
    if ((depth || 0) > 2) return null;
    const keys = Object.keys(v);
    for (let i = 0; i < keys.length; i++) { const h = holder(v[keys[i]], member, (depth || 0) + 1); if (h) return h; }
    return null;
}
const no = (why, none) => ({ raw: 0, warn: 0, why, none: none === true });
/** No sign at all: no limit (254 or 255; 0 is a sign, the end of all limits) and neither of the signs that go with one. */
const nothing = (limit, more, passing) => (limit === 254 || limit === 255) && (is(more, 'KEIN_ZUSATZZEICHEN', 0) || more === 15)
    && (is(passing, 'KEIN_UEBERHOLVERBOT_ERKANNT', 0) || passing === 15);

/** BMW's speed warning, by its name or its number: 0 none, 1 or 2. */
const warning = (w) => (is(w, 'SLI_WARNUNG_ANGEFORDERT', 1) ? 1 : is(w, 'SLI_WARNUNG_STUFE_2', 2) ? 2 : 0);

/** displaySpeedLimitAndNoPassingRestriction -> { raw: displaySpeedLimit as it came, 0 when none to draw, warn, why, none: no sign at all }. */
function display(value) {
    const v = holder(value, 'displaySpeedLimit');
    if (!v) return no('a value of another form');
    if (v.invalidFlag !== 0) return Object.assign(no('marked invalid (invalidFlag ' + v.invalidFlag + ')'), { invalid: true });
    if (nothing(v.displaySpeedLimit, v.displaySpeedLimitSupplemental, v.displayNoPassingRestriction)) return no('no limit (' + v.displaySpeedLimit + ')', true);
    if (!is(v.displaySymbolStyle, 'ECE', 0)) return no('sign style ' + v.displaySymbolStyle);
    if (!is(v.displaySpeedLimitUnit, 'KM_H', 0)) return no('unit ' + v.displaySpeedLimitUnit);
    if (!is(v.displaySpeedLimitSupplemental, 'KEIN_ZUSATZZEICHEN', 0)) return no('with a supplementary sign (' + v.displaySpeedLimitSupplemental + ')');
    if (!is(v.displayNoPassingRestriction, 'KEIN_UEBERHOLVERBOT_ERKANNT', 0)) return no('with a no-overtaking sign (' + v.displayNoPassingRestriction + ')');
    const raw = v.displaySpeedLimit;
    if (!num(raw) || raw <= 0 || raw > 160) return no('no limit (' + raw + ')');
    return { raw, warn: warning(v.displaySpeedLimitWarning), why: '', none: false };
}

/** A limit's class in km/h: 1..28 (5..140); 0 is the end of all limits, 254 and 255 none. */
const ofClass = (c) => (num(c) && c >= 1 && c <= 28 && c % 1 === 0 ? c * 5 : 0);

/** TrafficSignRecognition -> { raw: km/h, 0 when none to draw, warn, why, none: no sign at all }. */
function recognition(value) {
    const v = holder(value, 'presentClassLimitSpeed');
    if (!v) return no('a value of another form');
    if (nothing(v.presentClassLimitSpeed, v.displaySupplementalSign, v.recognitionNoPassing)) return no('no limit (class ' + v.presentClassLimitSpeed + ')', true);
    if (!is(v.presentWithdrawalLimitSpeed, 'BESCHRAENKUNG', 1)) return no('no limit in force (' + v.presentWithdrawalLimitSpeed + ')');
    if (!is(v.countryCodingTrafficSign, 'ECE_WEISS', 0)) return no('sign style ' + v.countryCodingTrafficSign);
    if (!is(v.unitOfMeasurementSpeedLimit, 'KM_S_H', 0)) return no('unit ' + v.unitOfMeasurementSpeedLimit);
    if (!is(v.displaySupplementalSign, 'KEIN_ZUSATZZEICHEN', 0)) return no('with a supplementary sign (' + v.displaySupplementalSign + ')');
    if (!is(v.recognitionNoPassing, 'KEIN_UEBERHOLVERBOT_ERKANNT', 0)) return no('with a no-overtaking sign (' + v.recognitionNoPassing + ')');
    const kmh = ofClass(v.presentClassLimitSpeed);
    if (!kmh) return no('no limit (class ' + v.presentClassLimitSpeed + ')');
    return { raw: kmh, warn: warning(v.controlSLIWarning), why: '', none: false };
}

/**
 * How displaySpeedLimit counts, when a value can say it: the list gives it as a plain number, not whether that is km/h
 * or the class the other signals use. A sign's figure is a multiple of 5 and a class at most 30, so 18 can only be the
 * class of 90, and 90 only 90 km/h; 10 (10 or the class of 50) says nothing.
 */
function scaleOf(raw) {
    if (raw > 30) return raw % 5 === 0 ? 'kmh' : null;
    return raw % 5 !== 0 ? 'class' : null;
}

/** A value as text without what changes in every message (a counter, a checksum): the same text, the same message. */
function bare(value) {
    let s;
    try { s = JSON.stringify(value, (k, x) => (/^(counter|crc|length|dataID)$/i.test(k) && typeof x !== 'object' ? undefined : x)); } catch (e) { s = String(value); }
    return s === undefined ? String(value) : s;
}

/** A number a limiter can be set to, else 0 (65535 on the G21: none). */
const settable = (n) => (num(n) && n >= SET.min && n <= SET.max && n === Math.round(n) ? n : 0);

/**
 * The speed the limiter is set to: valueRequestedSpeed (UInt16, taken as whole km/h, or mph in a car set to miles), or 0:
 * while BMW's display shows no set speed (dispRequestedSpeedStatus), while it is the cruise control's or the hill
 * descent's (activeFuncLongitudinal), and for a number no limiter can be set to (then it counts some other way).
 */
function setSpeed(v) {
    const d = v.dispRequestedSpeed, st = d && typeof d === 'object' ? d.dispRequestedSpeedStatus : undefined, f = v.activeFuncLongitudinal;
    if (st !== undefined && !is(st, 'DISP_OF_REQUESTED_SPEED_STANDBY', 1) && !is(st, 'DISP_OF_REQUESTED_SPEED_ACTIVE', 2)) return 0;
    if (is(f, 'XCC_AKTIV', 1) || is(f, 'HDC_AKTIV', 2)) return 0;
    return settable(v.valueRequestedSpeed);
}

const unknown = (why) => ({ known: false, state: 0, assist: false, warn: false, set: 0, why });
/**
 * The display data's own words -> { known, state, assist, warn, set, why }. Seen on the G21: LDM_SYM_NONE with LDM_OFF and
 * no speed (65535), and LDM_SYM_SLD_ASSIST with LDM_ACTIVE and the set speed in km/h. The colours' other names are from the
 * unit's list: LDM_STANDBY, and LDM_PASSOVER and LDM_CRITICAL, in which the limiter is on but does not hold the speed:
 * white too. Another symbol there (the cruise control's) is not the limiter's: off.
 */
function symbol(v) {
    const s = v.ldmSym, c = v.ldmSymColor, n = v.cruiseCtrlSpeedHUD, why = 'ldmSym ' + s + ', ldmSymColor ' + c + ', cruiseCtrlSpeedHUD ' + n;
    if (typeof s !== 'string' || typeof c !== 'string') return unknown(why);
    if (!/_(SLD|LIM)(_|$)/.test(s) || c === 'LDM_OFF') return { known: true, state: 0, assist: false, warn: false, set: 0, why };
    const state = c === 'LDM_ACTIVE' ? 2 : c === 'LDM_STANDBY' || c === 'LDM_PASSOVER' || c === 'LDM_CRITICAL' ? 1 : 0;
    if (!state) return unknown(why);
    return { known: true, state, assist: /_ASSIST$/.test(s), warn: false, set: settable(n), why };
}

/** A limiter's state from either signal's value -> { known, state, assist, warn, set, why }. */
function limiter(value) {
    const d = holder(value, 'ldmSym');
    if (d) return symbol(d);
    const v = holder(value, 'dispSLD');
    if (!v || !v.dispSLD || typeof v.dispSLD !== 'object') return unknown('a value of another form');
    if (v.invalidFlag !== undefined && v.invalidFlag !== 0) return unknown('marked invalid (invalidFlag ' + v.invalidFlag + ')');
    const s = v.dispSLD.dispSLDStatus, sla = v.StatusSLA;
    const state = is(s, 'SLD_OFF', 0) ? 0 : is(s, 'SLD_STANDBY', 1) ? 1 : is(s, 'SLD_ACTIVE', 2) ? 2 : -1;
    if (state < 0) return unknown('dispSLDStatus ' + s);
    return { known: true, state, assist: is(sla, 'SLA_AKTIV_MANUELL', 1) || is(sla, 'SLA_AKTIV_AUTOMATISCH', 2),
        warn: is(v.dispSLD.dispLIMStatus, 'LIM_WARNING', 1), set: setSpeed(v),
        why: 'dispSLDStatus ' + s + ', StatusSLA ' + sla + ', valueRequestedSpeed ' + v.valueRequestedSpeed
            + (v.dispRequestedSpeed ? ' (' + v.dispRequestedSpeed.dispRequestedSpeedStatus + ')' : '') };
}

/**
 * The limiter's last state, for as long as it holds: a field is sent when it changes and holds while its provider is
 * there; where the car repeats it unchanged (its counter aside), it is over when that stops for 3 s. The display data
 * also holds the speed and the revs, so it comes all the time while the car moves: over 5 s after it stops then; at a
 * standstill, with the engine stopped, nothing in it changes, and it holds.
 */
class Limiter {
    constructor() { this.gone(); }
    gone() { this.at = null; this.v = null; this.text = ''; this.same = 0; this.repeats = false; this.shown = false; }
    feed(value, now) {
        const d = holder(value, 'ldmSym');
        this.shown = !!d;
        if (d) { this.at = now; this.v = symbol(d); return; }
        const text = bare(value), gap = this.at === null ? -1 : now - this.at;
        if (!(gap >= 0 && gap < CYCLE.minGapMs)) this.same = gap >= 0 && gap <= CYCLE.maxGapMs && text === this.text ? this.same + 1 : 0;
        if (this.same >= CYCLE.times) this.repeats = true;
        this.at = now; this.text = text; this.v = limiter(value);
    }
    read(now, up, moving) {
        if (up !== true) return unknown('no source for it on this car so far');
        if (this.at === null) return unknown('the car has sent no state yet');
        const age = now - this.at;
        if (age < 0 || (this.shown ? moving === true && age > CYCLE.movingMs : this.repeats && age > CYCLE.staleMs)) return unknown('the last state is too old');
        return this.v;
    }
}

/** The names of the cruise control's values, each at its number (the G21's interface list). */
const ACC_CAR = ['LDM_CAR_OFF', 'LDM_CAR_NORMAL', 'LDM_CAR_CRITICAL', 'LDM_CAR_ANIMATION', 'LDM_CAR_FLASH_OFF'];
const LDM_COLOR = ['LDM_OFF', 'LDM_ACTIVE', 'LDM_PASSOVER', 'LDM_STANDBY', 'LDM_CRITICAL'];
const named = (v, list) => (num(v) ? list[v] || '' : list.indexOf(v) >= 0 ? v : '');
const noCruise = (known, why) => ({ known, state: 0, car: false, bars: 0, sym: 0, assist: false, set: 0, critical: false, why });
/**
 * The active cruise control as the display data has it. On: its distance has a colour, or the symbol beside the speed is named
 * as its own (ACC) and has one. Active (green) only by LDM_ACTIVE; on standby, overridden by the accelerator or critical it does
 * not hold the speed: white, as the limiter's. The car ahead: only by the names that say one. accBarsHUD is taken for the steps
 * of the distance (1 to 4); any other number shows none. `sym`: the symbol's own colour (0: the limiter's is there instead).
 * `critical`: BMW warns about the car ahead, whether or not the cruise control is on.
 */
function cruise(v) {
    const a = v && typeof v.activeCruiseControl === 'object' ? v.activeCruiseControl : null;
    if (!a) return noCruise(false, 'a value of another form');
    const s = v.ldmSym, car = named(a.symbolACC, ACC_CAR), color = named(a.barsColorACC, LDM_COLOR), c = named(v.ldmSymColor, LDM_COLOR);
    const why = 'symbolACC ' + a.symbolACC + ', barsColorACC ' + a.barsColorACC + ', accBarsHUD ' + a.accBarsHUD + ', ldmSym ' + s
        + ', ldmSymColor ' + v.ldmSymColor + ', cruiseCtrlSpeedHUD ' + v.cruiseCtrlSpeedHUD;
    const critical = car === 'LDM_CAR_CRITICAL' || color === 'LDM_CRITICAL';
    if (!color) return Object.assign(noCruise(false, why), { critical });
    const named_ = typeof s === 'string' && /(^|_)ACC(_|$)/.test(s) && c !== '' && c !== 'LDM_OFF';
    if (color === 'LDM_OFF' && !named_) return Object.assign(noCruise(true, why), { critical });
    const state = (color === 'LDM_OFF' ? c : color) === 'LDM_ACTIVE' ? 2 : 1;
    const limiters = typeof s === 'string' && /_(SLD|LIM)(_|$)/.test(s) && c !== 'LDM_OFF';
    return { known: true, state, critical, why,
        car: car === 'LDM_CAR_NORMAL' || car === 'LDM_CAR_CRITICAL' || car === 'LDM_CAR_ANIMATION',
        bars: num(a.accBarsHUD) && a.accBarsHUD >= 1 && a.accBarsHUD <= 4 && a.accBarsHUD === Math.round(a.accBarsHUD) ? a.accBarsHUD : 0,
        sym: limiters ? 0 : c === '' || c === 'LDM_OFF' ? state : c === 'LDM_ACTIVE' ? 2 : 1,
        assist: typeof s === 'string' && /(^|_)(ASSIST|SLA|ISA)(_|$)/.test(s), set: settable(v.cruiseCtrlSpeedHUD) };
}
/** Its last state, for as long as the display data comes: over 5 s after it stops while the car moves (as the limiter's). */
class Cruise {
    constructor() { this.gone(); }
    gone() { this.at = null; this.v = null; }
    /** A value came -> whether it has the cruise control in it. */
    feed(value, now) {
        const d = holder(value, 'activeCruiseControl');
        if (!d) return false;
        this.at = now; this.v = cruise(d);
        return true;
    }
    read(now, up, moving) {
        if (up !== true) return noCruise(false, 'no source for it on this car so far');
        if (this.at === null) return noCruise(false, 'the car has sent no state yet');
        const age = now - this.at;
        return age < 0 || (moving === true && age > CYCLE.movingMs) ? noCruise(false, 'the last state is too old') : this.v;
    }
}

class Sign {
    constructor(o) {
        this.scale = o && (o.scale === 'kmh' || o.scale === 'class') ? o.scale : null;
        this.broken = false;               // two values said two different things: never drawn from displaySpeedLimit again
        // per signal: at (its last value's time), v (decoded), steady: it came again and again, each time before the last
        // one was too old (n: how many times in a row so far); same: how many times in a row within maxGapMs with the very
        // same value; repeats: it is sent again and again also while nothing changes; loose: it came and stopped before it
        // was steady (sent only now and then)
        this.src = {};
        this.gone('display'); this.gone('recognition');
    }
    gone(kind) { this.src[kind] = { at: null, v: null, text: '', n: 0, steady: false, same: 0, repeats: false, loose: false }; }
    feed(kind, value, now) {
        const s = this.src[kind], gap = s.at === null ? -1 : now - s.at, text = JSON.stringify(value);
        if (!(gap >= 0 && gap < CYCLE.minGapMs)) {            // (read and notified at once: one and the same message)
            const soon = gap >= 0 && gap <= CYCLE.maxGapMs;
            if (gap > CYCLE.staleMs && !s.steady) s.loose = true;
            s.n = gap >= 0 && gap <= CYCLE.staleMs ? s.n + 1 : 0;
            if (s.n >= CYCLE.times) s.steady = true;
            s.same = soon && text === s.text ? s.same + 1 : 0;
            if (s.same >= CYCLE.times) s.repeats = true;
        }
        s.at = now; s.text = text;
        s.v = kind === 'display' ? display(value) : recognition(value);
        if (kind !== 'display' || !s.v.raw) return;
        const says = scaleOf(s.v.raw);
        if (says && this.scale && says !== this.scale) this.broken = true;
        if (says && !this.scale) this.scale = says;
    }
    /**
     * Whether a source's last value still holds. The display signal is a field: sent only when it changes, it holds as
     * long as its provider is there; where the car repeats it also unchanged, it is over when that stops for 3 s. The
     * recognition is an event, with no such promise: used only once it is known to keep coming, and while it does.
     */
    _holds(kind, now, up) {
        const s = this.src[kind];
        if (s.at === null || now < s.at) return false;
        const fresh = now - s.at <= CYCLE.staleMs;
        if (kind === 'display') return s.repeats ? fresh : up === true;
        return fresh && s.steady;
    }
    read(now, up) {
        const u = up || {}, d = this.src.display, r = this.src.recognition;
        const dHolds = this._holds('display', now, u.display), rHolds = this._holds('recognition', now, u.recognition);
        const none = (why, nil) => { const o = { limit: 0, warn: 0, why }; if (nil) o.none = true; return o; };
        if (dHolds) {
            if (!d.v.raw) return none(d.v.why, d.v.none && !(rHolds && !r.v.none));
            const seen = rHolds && r.v.raw ? r.v.raw : 0;
            // the other signal can say how this one counts, where the figure alone cannot
            if (!this.scale && seen && d.v.raw <= 30 && (d.v.raw === seen) !== (d.v.raw * 5 === seen)) this.scale = d.v.raw === seen ? 'kmh' : 'class';
            if (this.broken) return none('displaySpeedLimit counts in two ways');
            if (!this.scale) return none('displaySpeedLimit ' + d.v.raw + ': ' + d.v.raw + ' or ' + d.v.raw * 5 + ' km/h, not known yet');
            const kmh = this.scale === 'class' ? ofClass(d.v.raw) : d.v.raw % 5 === 0 ? d.v.raw : 0;
            if (!kmh) return none('no limit (' + d.v.raw + ')');
            if (seen && seen !== kmh) return none('two signals differ (' + kmh + ', ' + seen + ')');
            return { limit: kmh, warn: d.v.warn, why: 'from displaySpeedLimit ' + d.v.raw };
        }
        if (rHolds) return r.v.raw ? { limit: r.v.raw, warn: r.v.warn, why: 'from presentClassLimitSpeed' } : none(r.v.why, r.v.none);
        // it has just begun to come: a sign M Track is about to draw itself is not shown by BMW first, at another place
        if (r.at !== null && !r.steady && !r.loose && now >= r.at && now - r.at <= CYCLE.staleMs) return r.v.raw || r.v.none ? none('the recognized sign has only just begun to come', true) : none(r.v.why);
        if (d.at === null && r.at === null) return none(u.display || u.recognition ? 'the car has sent no sign yet' : 'no source for it on this car so far');
        return none('the last sign is too old');
    }
}

/** While BMW asks for its speed warning its sign flashes: whether M Track's is in the dark part of that now. */
function flashOff(warn, now) { return warn === 2 ? now % 500 >= 300 : warn === 1 ? now % 1000 >= 700 : false; }

module.exports = { Sign, Limiter, Cruise, display, recognition, limiter, cruise, scaleOf, flashOff, bare };
