'use strict';
/**
 * mt_probe.js - which of this car's signals could carry the recognized speed limit and the limiter's state. Node 8.
 *
 * BMW's own cluster draws the speed-limit sign and LIM ASSIST where its own layout has them; M Track can only leave
 * windows there. To draw them where the M cluster has them (at the foot of the left wing), M Track needs the values
 * from the car, and no signal for them is known yet. This reads the head unit's own list of interfaces (the file its
 * installer checks every app against) and picks the names that look related, for Diagnostics > Car signals: a photo
 * of that list says which signal a later version can read.
 *
 * Read-only: one file is read. Nothing is subscribed and nothing is sent to the car.
 *
 *   find(file) -> { ok, error, interfaces, hits: [{ iface, name, kind, access, strong }] }   (strong ones first)
 */
const fs = require('fs');

const CATALOG = process.env.MTRACK_SOMEIP_CATALOG || '/etc/oap/someip/someip-interfaces.json';
/** Names that say it outright, then names that may. */
const STRONG = /speed.?limit|limit.?info|traffic.?sign|road.?sign|sign.?recogni|limiter|limit.?assist/i;
const STRONG_ABBR = /(^|[a-z_])SL[IA]([A-Z_]|$)/;                      // SLI, SLA as a word of a camelCase name
const WEAK = /limit|cruise|set.?speed/i;
const WEAK_WORD = /(^|[a-z_])(Sign(?!al)|DCC|ACC)([A-Z_s]|$)|^sign(?!al)/;   // "Sign", not "Design" or "Signal"
const strongName = (n) => STRONG.test(n) || STRONG_ABBR.test(n);
const MAX = 400;

function namesOf(x) {
    if (!x) return [];
    if (Array.isArray(x)) return x.map((e) => (e && typeof e === 'object' ? e.name : e)).filter((n) => typeof n === 'string');
    return typeof x === 'object' ? Object.keys(x) : [];
}

function find(file) {
    const out = { ok: false, error: '', interfaces: 0, hits: [] };
    let db;
    try { db = JSON.parse(fs.readFileSync(file || CATALOG, 'utf8')); } catch (e) { out.error = 'the interface list cannot be read (' + (e.code || e.message) + ')'; return out; }
    const have = db && db.interfaces;
    if (!have || typeof have !== 'object') { out.error = 'the interface list has another shape'; return out; }
    out.ok = true;
    Object.keys(have).sort().forEach((iface) => {
        out.interfaces++;
        const unit = have[iface] || {}, whole = strongName(iface.split('.').pop());
        [['fields', 'field'], ['events', 'event'], ['methods', 'method']].forEach((part) => {
            namesOf(unit[part[0]]).forEach((name) => {
                const strong = whole || strongName(name);
                if (!strong && !WEAK.test(name) && !WEAK_WORD.test(name)) return;
                const f = unit[part[0]] && !Array.isArray(unit[part[0]]) ? unit[part[0]][name] : null;
                const access = f && typeof f === 'object' ? (f.getter ? 'r' : '') + (f.notifier ? 's' : '') + (f.setter ? 'w' : '') : '';
                if (out.hits.length < MAX) out.hits.push({ iface, name, kind: part[1], access, strong });
            });
        });
    });
    out.hits.sort((a, b) => (b.strong ? 1 : 0) - (a.strong ? 1 : 0));
    return out;
}

/** One line a hit: the interface's last two names, the field, how it can be read. */
function lines(res) {
    return res.hits.map((h) => (h.strong ? '> ' : '  ') + h.iface.split('.').slice(-2).join('.') + '  ' + h.name +
        (h.kind === 'field' ? (h.access ? '  (' + h.access + ')' : '') : '  [' + h.kind + ']'));
}

module.exports = { find, lines, CATALOG };
