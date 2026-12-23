'use strict';
/**
 * mt_members.js - looks into the car's big signals member by member. Pure (every time comes in as an argument), Node 8.
 *
 * TrafficSignDisplayControl, which says the limiter's state on other G-series cars, is not on every G21. Another signal
 * may say it, as one member among a hundred that change all the time (the cluster's display data holds the gear, the
 * speed and the revs). These find it: which names are about the limiter or the cruise control, and which members
 * change seldom, with the time of each change.
 *
 *   about(name)                  whether a name is about the limiter or the cruise control
 *   membersAbout(ref, datatypes, max, held) -> the paths in a type of the head unit's interface list whose names are
 *   holding(datatypes)           -> held: the types in which such a name stands at all (the others need no look inside)
 *   flat(value)                  -> [[path, text]] of a value, without counters and checksums
 *   const c = new Changes(hist, often); c.feed(value, at, sp)   hist: [{ at, sp, text, p }], the seldom ones only;
 *                                often: { path: true } of the measurements found so far, kept from drive to drive
 */
const ABOUT = /limiter|cruise|tempomat|limit.?assist|(request|target|desired|wunsch|soll|(^|[^f])set)(ed)?_?(speed|geschwindigkeit)|speed_?(target|setpoint|request)|longitudinal(?!.*(accel|beschl))|laengs(?!.*beschl)/i;
/** The assistants' short names as a word of a camelCase name: "dispSLDStatus", not "GRAPH", "LIMIT" or "ACCompressor". */
const ABOUT_WORD = /(^|[a-z0-9_])(SLD|SLA|LIM|FGR|GRA|XCC|ACC|DCC|HDC)(?=[A-Z][a-z]|[_\d]|$)|^(sld|sla|lim|fgr|xcc|acc|dcc|hdc)(?=[A-Z_\d]|$)/;
const NOT = /NavGraph|Ncap|Tpeg|Gantry|Charging|SmartAccess|Account|Accel/i;
const about = (name) => (ABOUT.test(name) || ABOUT_WORD.test(name)) && !NOT.test(name);
const aboutPath = (path) => String(path).split('.').some(about);

/**
 * The types in which a name about the limiter stands, at any depth: found from those names up, each type once. A walk down
 * from every signal goes through the same few hundred types again and again (seconds on the head unit, whose list has
 * thousands of signals).
 */
function holding(datatypes) {
    const users = Object.create(null), held = Object.create(null), queue = [], seen = Object.create(null);
    const says = (name) => (seen[name] === undefined ? (seen[name] = about(name)) : seen[name]);
    const hold = (t) => { if (!held[t]) { held[t] = true; queue.push(t); } };
    const uses = (r, t) => { if (typeof r === 'string') (users[r] || (users[r] = [])).push(t); };
    Object.keys(datatypes).forEach((t) => {
        const d = datatypes[t];
        if (!d || typeof d !== 'object') return;
        (Array.isArray(d.members) ? d.members : []).forEach((m) => {
            if (!m || typeof m.name !== 'string') return;
            if (says(m.name)) hold(t); else uses(m.dataRef, t);
        });
        [d.extends, d.dataRef, d.elementDataRef, d.valueDataRef].forEach((r) => uses(r, t));
    });
    while (queue.length) (users[queue.pop()] || []).forEach(hold);
    return held;
}

/** What a type says about the limiter: [{ path, ref }], the paths of the members with such a name (their own members left out). */
function membersAbout(ref, datatypes, max, held) {
    const out = [], top = max || 6;
    let steps = 0;
    const walk = (r, path, above) => {
        if (typeof r !== 'string' || out.length >= top || above.length > 8 || above.indexOf(r) >= 0 || (held && !held[r]) || ++steps > 4000) return;
        const d = Object.prototype.hasOwnProperty.call(datatypes, r) ? datatypes[r] : null;
        if (!d || typeof d !== 'object') return;
        const next = above.concat([r]);
        (Array.isArray(d.members) ? d.members : []).forEach((m) => {
            if (!m || typeof m.name !== 'string' || out.length >= top) return;
            const p = path ? path + '.' + m.name : m.name;
            if (about(m.name)) out.push({ path: p, ref: m.dataRef }); else walk(m.dataRef, p, next);
        });
        [d.extends, d.dataRef, d.elementDataRef, d.valueDataRef].forEach((x) => walk(x, path, next));
    };
    walk(ref, '', []);
    return out;
}

const SKIP = /^(counter|crc|length|dataID)$/i;               // they change in every message and say nothing
const MAX_PATHS = 500, MAX_LIST = 12;
const cut = (s) => (s.length > 60 ? s.slice(0, 57) + '...' : s);

/** A value's members as [[path, text]]: structs followed, short lists too; a long list as one text. */
function flat(value) {
    const out = [];
    const walk = (v, path, depth) => {
        if (out.length >= MAX_PATHS) return;
        const kind = v && typeof v === 'object' ? (Array.isArray(v) ? 'list' : 'struct') : '';
        if (!kind || depth > 6 || (kind === 'list' && v.length > MAX_LIST)) {
            let s;
            try { s = kind ? JSON.stringify(v) : typeof v === 'number' && v % 1 ? String(Math.round(v * 1000) / 1000) : String(v); } catch (e) { s = String(v); }
            out.push([path || 'value', cut(String(s))]);
            return;
        }
        Object.keys(v).forEach((k) => { if (!SKIP.test(k) || (v[k] && typeof v[k] === 'object')) walk(v[k], kind === 'list' ? path + '[' + k + ']' : path ? path + '.' + k : k, depth + 1); });
    };
    walk(value, '', 0);
    return out;
}

/** So many changes of one member and it is a measurement (speed, revs, a clock), no state: its changes are left out. */
const OFTEN = 24;
/** So many changes kept of one signal, over all its members. */
const KEEP = 40;

/**
 * The changes of a big signal's members, kept in `hist` ([{ at, sp, text, p }], oldest first; p: the member). A member that
 * changes often is left out, its changes before too; when there are too many, the oldest of the member with the most goes.
 * Which ones those are is kept (`often`): else each start would learn it anew, and what they push out of the list meanwhile
 * is what it is kept for. One about the limiter or the cruise control is never written off for good.
 */
class Changes {
    constructor(hist, often) { this.hist = hist; this.often = often || {}; this.last = null; this.n = {}; }
    /** -> whether anything was kept or left out (the list is another one now). */
    feed(value, at, sp) {
        const now = {}, was = this.last;
        let changed = false;
        flat(value).forEach((x) => { now[x[0]] = x[1]; });
        this.last = Object.assign({}, was, now);
        if (!was) return false;
        Object.keys(now).forEach((p) => {
            if (was[p] === now[p] || this.n[p] > OFTEN || this.often[p]) return;
            this.n[p] = (this.n[p] || 0) + 1;
            changed = true;
            if (this.n[p] > OFTEN) { if (!aboutPath(p)) this.often[p] = true; this._drop((h) => h.p === p); return; }
            this.hist.push({ at, sp, text: p + ': ' + (was[p] === undefined ? '-' : was[p]) + ' -> ' + now[p], p });
            if (this.hist.length > KEEP) this._thin();
        });
        return changed;
    }
    _drop(test) { for (let i = this.hist.length - 1; i >= 0; i--) if (test(this.hist[i])) this.hist.splice(i, 1); }
    _thin() {
        const n = {};
        this.hist.forEach((h) => { n[h.p || ''] = (n[h.p || ''] || 0) + 1; });
        const most = Object.keys(n).reduce((a, p) => (n[p] > n[a] ? p : a));
        this.hist.splice(this.hist.findIndex((h) => (h.p || '') === most), 1);
    }
}

module.exports = { about, aboutPath, holding, membersAbout, flat, Changes, OFTEN, KEEP };
