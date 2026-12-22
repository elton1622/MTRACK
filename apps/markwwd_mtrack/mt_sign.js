'use strict';
/**
 * mt_sign.js - the speed limit BMW's display shows, as a number M Track may draw itself. Pure (every time is passed
 * in), Node 8.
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
 */

const CYCLE = { times: 5, minGapMs: 50, maxGapMs: 2000, staleMs: 3000 };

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
const no = (why) => ({ raw: 0, warn: 0, why });

/** displaySpeedLimitAndNoPassingRestriction -> { raw: displaySpeedLimit as it came, 0 when none to draw, warn, why }. */
function display(value) {
    const v = holder(value, 'displaySpeedLimit');
    if (!v) return no('a value of another form');
    if (v.invalidFlag !== 0) return no('marked invalid (invalidFlag ' + v.invalidFlag + ')');
    if (!is(v.displaySymbolStyle, 'ECE', 0)) return no('sign style ' + v.displaySymbolStyle);
    if (!is(v.displaySpeedLimitUnit, 'KM_H', 0)) return no('unit ' + v.displaySpeedLimitUnit);
    if (!is(v.displaySpeedLimitSupplemental, 'KEIN_ZUSATZZEICHEN', 0)) return no('with a supplementary sign (' + v.displaySpeedLimitSupplemental + ')');
    if (!is(v.displayNoPassingRestriction, 'KEIN_UEBERHOLVERBOT_ERKANNT', 0)) return no('with a no-overtaking sign (' + v.displayNoPassingRestriction + ')');
    const raw = v.displaySpeedLimit, w = v.displaySpeedLimitWarning;
    if (!num(raw) || raw <= 0 || raw > 160) return no('no limit (' + raw + ')');
    return { raw, warn: is(w, 'SLI_WARNUNG_ANGEFORDERT', 1) ? 1 : is(w, 'SLI_WARNUNG_STUFE_2', 2) ? 2 : 0, why: '' };
}

/** A limit's class in km/h: 1..28 (5..140); 0 is the end of all limits, 254 and 255 none. */
const ofClass = (c) => (num(c) && c >= 1 && c <= 28 && c % 1 === 0 ? c * 5 : 0);

/** TrafficSignRecognition -> { raw: km/h, 0 when none to draw, warn, why }. */
function recognition(value) {
    const v = holder(value, 'presentClassLimitSpeed');
    if (!v) return no('a value of another form');
    if (!is(v.presentWithdrawalLimitSpeed, 'BESCHRAENKUNG', 1)) return no('no limit in force (' + v.presentWithdrawalLimitSpeed + ')');
    if (!is(v.countryCodingTrafficSign, 'ECE_WEISS', 0)) return no('sign style ' + v.countryCodingTrafficSign);
    if (!is(v.unitOfMeasurementSpeedLimit, 'KM_S_H', 0)) return no('unit ' + v.unitOfMeasurementSpeedLimit);
    if (!is(v.displaySupplementalSign, 'KEIN_ZUSATZZEICHEN', 0)) return no('with a supplementary sign (' + v.displaySupplementalSign + ')');
    if (!is(v.recognitionNoPassing, 'KEIN_UEBERHOLVERBOT_ERKANNT', 0)) return no('with a no-overtaking sign (' + v.recognitionNoPassing + ')');
    const kmh = ofClass(v.presentClassLimitSpeed);
    if (!kmh) return no('no limit (class ' + v.presentClassLimitSpeed + ')');
    return { raw: kmh, warn: v.controlSLIWarning === 1 || v.controlSLIWarning === 2 ? v.controlSLIWarning : 0, why: '' };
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

class Sign {
    constructor(o) {
        this.scale = o && (o.scale === 'kmh' || o.scale === 'class') ? o.scale : null;
        this.broken = false;               // two values said two different things: never drawn from displaySpeedLimit again
        // per signal: at (its last value's time), v (decoded), steady: how many times in a row it came within maxGapMs;
        // same: ... with the very same value; repeats: it is sent again and again also while nothing changes
        this.src = {};
        this.gone('display'); this.gone('recognition');
    }
    gone(kind) { this.src[kind] = { at: null, v: null, text: '', steady: 0, same: 0, repeats: false }; }
    feed(kind, value, now) {
        const s = this.src[kind], gap = s.at === null ? -1 : now - s.at, text = JSON.stringify(value);
        if (!(gap >= 0 && gap < CYCLE.minGapMs)) {            // (read and notified at once: one and the same message)
            const soon = gap >= 0 && gap <= CYCLE.maxGapMs;
            s.steady = soon ? s.steady + 1 : 0;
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
     * recognition is an event, with no such promise: used only while it keeps coming.
     */
    _holds(kind, now, up) {
        const s = this.src[kind];
        if (s.at === null || now < s.at) return false;
        const fresh = now - s.at <= CYCLE.staleMs;
        if (kind === 'display') return s.repeats ? fresh : up === true;
        return fresh && s.steady >= CYCLE.times;
    }
    read(now, up) {
        const u = up || {}, d = this.src.display, r = this.src.recognition;
        const dHolds = this._holds('display', now, u.display), rHolds = this._holds('recognition', now, u.recognition);
        const none = (why) => ({ limit: 0, warn: 0, why });
        if (dHolds) {
            if (!d.v.raw) return none(d.v.why);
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
        if (rHolds) return r.v.raw ? { limit: r.v.raw, warn: r.v.warn, why: 'from presentClassLimitSpeed' } : none(r.v.why);
        if (d.at === null && r.at === null) return none(u.display || u.recognition ? 'the car has sent no sign yet' : 'no source for it on this car so far');
        return none('the last sign is too old');
    }
}

/** While BMW asks for its speed warning its sign flashes: whether M Track's is in the dark part of that now. */
function flashOff(warn, now) { return warn === 2 ? now % 500 >= 300 : warn === 1 ? now % 1000 >= 700 : false; }

module.exports = { Sign, display, recognition, scaleOf, flashOff };
