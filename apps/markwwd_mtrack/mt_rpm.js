'use strict';
/**
 * mt_rpm.js - the rev scale, the cold-engine limit and the shift lights. Pure, Node 8.
 *
 *   resolveScale(get, profile)    the scale in use: { max, redline, warn, shiftStart, shiftPoint, profile }
 *                                 from the settings (0 / 'auto' = the engine profile's default), made consistent
 *   coldLimit(oilC, sc, cfg)      the rpm the engine should stay under while cold, or null (warm, off, or no
 *                                 reliable oil temperature: M Track shows no limit it cannot back with data)
 *   ShiftLights                   lit level (0..perSide, fractional) and the flash, with hysteresis
 */
const C = require('./mt_config');

const num = (v) => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = (v, step) => Math.round(v / step) * step;

/** 'diesel' or 'petrol': the setting, else the car's engine type, else diesel (this app's target car). */
function profileOf(setting, detected) {
    if (setting === 'diesel' || setting === 'petrol') return setting;
    if (detected === 'diesel' || detected === 'petrol') return detected;
    return 'diesel';
}

/**
 * The scale from the settings. get(key) reads a setting; 0 or 'auto' means the profile's value.
 * Always returns warn < redline <= max and shiftStart < shiftPoint <= redline.
 */
function resolveScale(get, profile) {
    const P = C.PROFILES[profile] || C.PROFILES.diesel;
    const pick = (key, dflt, lo, hi) => {
        const v = get(key);
        return num(v) && v > 0 ? clamp(v, lo, hi) : dflt;
    };
    const max = pick('rpmMax', P.max, 4000, 10000);
    let redline = pick('redline', Math.min(P.redline, max), 2500, max);
    redline = Math.min(redline, max);
    const band = pick('warnBand', P.redline - P.warn, 200, 2500);
    const warn = clamp(redline - band, 1000, redline - 100);
    let shiftPoint = pick('shiftPoint', Math.min(P.shiftPoint, redline - 200), 1500, redline);
    shiftPoint = Math.min(shiftPoint, redline);
    let shiftStart = pick('shiftStart', Math.min(P.shiftStart, shiftPoint - 600), 1000, shiftPoint - 200);
    shiftStart = Math.min(shiftStart, shiftPoint - 200);
    return { profile, max, redline, warn, shiftStart, shiftPoint };
}

/**
 * The cold-engine limit (rpm), or null. Below coldC the limit is the profile's cold limit (or the setting);
 * it rises linearly to the redline at fullC. oilC null (no valid oil temperature) gives null.
 */
function coldLimit(oilC, sc, opts) {
    if (!opts || opts.enabled === false || !num(oilC)) return null;
    const P = (C.PROFILES[sc.profile] || C.PROFILES.diesel).cold;
    const fullC = num(opts.fullC) && opts.fullC > 0 ? opts.fullC : P.fullC;
    const coldC = Math.min(P.coldC, fullC - 10);
    const low = num(opts.limit) && opts.limit > 0 ? Math.min(opts.limit, sc.redline) : Math.min(P.limit, sc.redline);
    if (oilC >= fullC) return null;
    const f = clamp((oilC - coldC) / (fullC - coldC), 0, 1);
    return round(low + (sc.redline - low) * f, 50);
}

/** The shift point in use: the scale's, lowered to the cold limit (minus a margin) while cold. */
function effectiveShiftPoint(sc, cold) {
    if (!num(cold)) return sc.shiftPoint;
    return Math.max(1500, Math.min(sc.shiftPoint, cold - 200));
}

/**
 * Shift lights with the flash the app switches itself (the KOMBI may not play renderer animations).
 * update(rpm, sc, cold, now) -> { lit, flash, on } where lit is 0..perSide (fractional: the leading segment
 * fades in), flash is true at and past the shift point, and on is the flash's current half (true: lit).
 */
class ShiftLights {
    constructor(perSide, opts) {
        this.n = perSide || C.SHIFT.perSide;
        this.hyst = (opts && opts.hysteresis) || 60;
        this.flashMs = (opts && opts.flashMs) || C.TIMING.flashMs;
        this.flashing = false;
        this.flashSince = 0;
    }
    update(rpm, sc, cold, now, enabledFlash) {
        if (!num(rpm)) { this.flashing = false; return { lit: 0, flash: false, on: false, point: sc.shiftPoint }; }
        const point = effectiveShiftPoint(sc, cold);
        // while cold the window shrinks with the point: the lights still count up over the same share
        const start = point < sc.shiftPoint ? point - (sc.shiftPoint - sc.shiftStart) * 0.6 : sc.shiftStart;
        const f = clamp((rpm - start) / (point - start), 0, 1);
        if (!this.flashing && rpm >= point) { this.flashing = true; this.flashSince = now; }
        else if (this.flashing && rpm < point - this.hyst) this.flashing = false;
        const flash = this.flashing && enabledFlash !== false;
        // the first half of each period is lit, so the flash shows red at once; with the flash off: solid red
        const on = !flash || Math.floor((now - this.flashSince) / this.flashMs) % 2 === 0;
        return { lit: this.flashing ? this.n : f * this.n, atPoint: this.flashing, flash, on, point };
    }
}

module.exports = { profileOf, resolveScale, coldLimit, effectiveShiftPoint, ShiftLights };
