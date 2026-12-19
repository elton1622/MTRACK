'use strict';
/**
 * tp_format.js - how values read on the cluster. European units (km/h, degC, l/100 km, bar). Pure, Node 8.
 * A missing value always reads as dashes, never as a number.
 */

const num = (v) => typeof v === 'number' && isFinite(v);
const DASH = '--';

function speed(kmh, calPct) {
    if (!num(kmh)) return DASH;
    const v = kmh * (1 + (num(calPct) ? calPct : 0) / 100);
    return String(Math.max(0, Math.round(v)));
}
function temp(c, signed) {
    if (!num(c)) return DASH;
    const r = Math.round(c);
    return (signed && r > 0 ? '+' : '') + String(r);
}
/** Outside temperature to 0.5 degC, as BMW shows it. */
function outside(c) {
    if (!num(c)) return DASH;
    const r = Math.round(c * 2) / 2;
    return (r > 0 ? '+' : '') + (Math.abs(r % 1) > 0 ? r.toFixed(1) : String(r));
}
function int(v) { return num(v) ? String(Math.round(v)) : DASH; }
/** A tyre pressure in bar, to 0.1 as BMW shows it. */
function bar(v) { return num(v) ? (Math.round(v * 10) / 10).toFixed(1) : DASH; }
function dec1(v) { return num(v) ? (Math.round(v * 10) / 10).toFixed(1) : DASH; }
function clock(c, h24) {
    if (!c || !num(c.h) || !num(c.m)) return '--:--';
    const mm = (c.m < 10 ? '0' : '') + c.m;
    if (h24 !== false) return (c.h < 10 ? '0' : '') + c.h + ':' + mm;
    const h = c.h % 12 === 0 ? 12 : c.h % 12;
    return h + ':' + mm;
}
function duration(min) {
    if (!num(min) || min < 0) return '-:--';
    const h = Math.floor(min / 60), m = Math.round(min % 60);
    return h + ':' + (m < 10 ? '0' : '') + m;
}

module.exports = { DASH, speed, temp, outside, int, bar, dec1, clock, duration };
