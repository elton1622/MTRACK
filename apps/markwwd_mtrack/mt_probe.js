'use strict';
/**
 * mt_probe.js - which of this car's signals could carry the recognized speed limit and the limiter's state. Node 8.
 *
 * BMW's own cluster draws the speed-limit sign and LIM ASSIST where its own layout has them; M Track can only leave
 * windows there. To draw them at its own places (the sign at the foot of the left wing, LIM ASSIST beside the tyre
 * pressures), M Track needs the values from the car: this finds and reads the signals that may carry them, for
 * Diagnostics > Car signals, and hands the ones that say what BMW's display shows to mt_sign.js.
 *
 * Read-only. find() reads one file. Live subscribes (in the background, a while after the app's start) to the signals
 * the build found on this head unit (mt_probe_targets.js): getters and notifications, never a setter or a method.
 *
 *   find(file) -> { ok, error, interfaces, hits: [{ iface, name, kind, access, strong, instances, via }] }   (strong
 *                 first; via: found by what is in its type, not by its name: the member that says it)
 *   grouped(res, width) -> lines: each interface's full name, then its members
 *   survey(width, loadConfig, file) -> all of that for the pages, from one reading of the file (it is big: megabytes)
 *   new Live({ signals, targets, log }): start() / stop() / lines(width) -> each signal's latest value as it came,
 *                 limit(now) -> the limit M Track may draw, limiter(now) -> the limiter's state, cruise(now) -> the cruise control's, providers(width) -> which of them this car has,
 *                 limiterLines(width), limiterNames(res, width) -> all that may say the limiter's state: values, changes; names
 */
const fs = require('fs');
const { Sign, Limiter, Cruise, bare } = require('./mt_sign');
const { about, aboutPath, holding, membersAbout, flat, Changes, KEEP } = require('./mt_members');
const { mono } = require('./mt_clock');

const CATALOG = process.env.MTRACK_SOMEIP_CATALOG || '/etc/oap/someip/someip-interfaces.json';
/** Names that say it outright, then names that may. */
const STRONG = /speed.?limit|limit.?info|traffic.?sign|road.?sign|sign.?recogni|limiter|limit.?assist|limit.?speed|tempo.?limit|verkehrs.?zeichen|geschwindigkeits.?(begrenz|limit)/i;
const STRONG_ABBR = /(^|[a-z_])SL[IA]([A-Z_]|$)/;                      // SLI, SLA as a word of a camelCase name
const WEAK = /limit|cruise|(^|[^fF])set.?speed/i;
const WEAK_WORD = /(^|[a-z_])(Sign(?!al)|DCC|ACC)([A-Z_s]|$)|^sign(?!al)/;   // "Sign", not "Design" or "Signal"
const strongName = (n) => STRONG.test(n) || STRONG_ABBR.test(n);
const MAX = 400, MAX_ABOUT = 40;

/** Whether a getter is there to use: the list also has getters without an id (or id 0), which BMW's generator refuses. */
const usable = (x) => !!x && (typeof x !== 'object' || !!x.id);
function namesOf(x) {
    if (!x) return [];
    if (Array.isArray(x)) return x.map((e) => (e && typeof e === 'object' ? e.name : e)).filter((n) => typeof n === 'string');
    return typeof x === 'object' ? Object.keys(x) : [];
}

/**
 * Where a type says a speed limit, by its members' names (typedefs, arrays and extended structs followed): the path to
 * the first that does, or ''. `memo`: each type once.
 */
function saysLimit(ref, datatypes, memo, depth) {
    if (typeof ref !== 'string' || depth > 8) return '';
    if (memo[ref] !== undefined) return memo[ref];
    memo[ref] = '';                                          // (a type that holds itself)
    const d = Object.prototype.hasOwnProperty.call(datatypes, ref) ? datatypes[ref] : null;
    if (!d || typeof d !== 'object') return '';
    let out = '';
    (Array.isArray(d.members) ? d.members : []).forEach((m) => {
        if (out || !m || typeof m.name !== 'string') return;
        const below = strongName(m.name) ? '' : saysLimit(m.dataRef, datatypes, memo, depth + 1);
        if (strongName(m.name) || below) out = m.name + (below ? '.' + below : '');
    });
    [d.extends, d.dataRef, d.elementDataRef, d.valueDataRef].forEach((r) => { if (!out) out = saysLimit(r, datatypes, memo, depth + 1); });
    memo[ref] = out;
    return out;
}

/** (about: the signals whose name, or a member in whose type, is about the limiter or the cruise control: mt_members.js) */
function find(file) {
    const out = { ok: false, error: '', interfaces: 0, hits: [], about: [] };
    let db;
    try { db = JSON.parse(fs.readFileSync(file || CATALOG, 'utf8')); } catch (e) { out.error = 'the interface list cannot be read (' + (e.code || e.message) + ')'; return out; }
    const have = db && db.interfaces;
    if (!have || typeof have !== 'object') { out.error = 'the interface list has another shape'; return out; }
    out.ok = true;
    out.datatypes = db.datatypes && typeof db.datatypes === 'object' ? db.datatypes : {};
    const memo = {}, held = holding(out.datatypes);
    const inside = (f) => (!f || typeof f !== 'object' ? '' : typeof f.dataRef === 'string' ? saysLimit(f.dataRef, out.datatypes, memo, 0)
        : (Array.isArray(f.outputs) ? f.outputs : []).reduce((a, m) => a || (m && strongName(String(m.name)) ? m.name : m && saysLimit(m.dataRef, out.datatypes, memo, 0)) || '', ''));
    const ids = db.instanceIDs && typeof db.instanceIDs === 'object' ? db.instanceIDs : {};
    const says = (iface, name, kind, f) => {
        if (!f || typeof f !== 'object' || /^setting/.test(name)) return;
        const refs = typeof f.dataRef === 'string' ? [{ path: '', ref: f.dataRef }] : (Array.isArray(f.outputs) ? f.outputs : []).filter((m) => m && m.name).map((m) => ({ path: String(m.name), ref: m.dataRef }));
        const named = about(name) || about(iface.split('.').pop()), members = named ? refs : [];
        if (!named) refs.forEach((x) => { if (x.path && about(x.path)) members.push(x); else membersAbout(x.ref, out.datatypes, 0, held).forEach((m) => members.push({ path: (x.path ? x.path + '.' : '') + m.path, ref: m.ref })); });
        if (members.length) out.about.push({ iface, name, kind, named, members, access: (usable(f.getter) ? 'r' : '') + (f.notifier || f.event ? 's' : '') });
    };
    Object.keys(have).sort().forEach((iface) => {
        out.interfaces++;
        const unit = have[iface] || {}, whole = strongName(iface.split('.').pop());
        [['fields', 'field'], ['events', 'event'], ['methods', 'method']].forEach((part) => {
            namesOf(unit[part[0]]).forEach((name) => {
                const strong = whole || strongName(name), all = unit[part[0]];
                const f = all && !Array.isArray(all) ? all[name] : (all || []).filter((e) => e && e.name === name)[0] || null;
                if (part[1] !== 'method') says(iface, name, part[1], f);
                const byName = strong || WEAK.test(name) || WEAK_WORD.test(name), via = byName || part[1] === 'method' ? '' : inside(f);
                if (!byName && !via) return;
                const access = f && typeof f === 'object' ? (usable(f.getter) ? 'r' : '') + (f.notifier || f.event ? 's' : '') + (f.setter ? 'w' : '') : '';
                const instances = ids[iface] && typeof ids[iface] === 'object' ? Object.keys(ids[iface]) : [];
                if (out.hits.length < MAX) out.hits.push({ iface, name, kind: part[1], access, strong, via, instances, def: f && typeof f === 'object' ? f : null });
            });
        });
    });
    const order = (h) => (h.strong ? 0 : h.via ? 1 : 2);
    out.hits = out.hits.map((h, i) => ({ h, i })).sort((a, b) => order(a.h) - order(b.h) || a.i - b.i).map((x) => x.h);
    return out;
}

/** One line a hit: the interface's last two names, the field, how it can be read. */
function lines(res) {
    return res.hits.map((h) => (h.strong ? '> ' : '  ') + h.iface.split('.').slice(-2).join('.') + '  ' + h.name +
        (h.kind === 'field' ? (h.access ? '  (' + h.access + ')' : '') : '  [' + h.kind + ']'));
}

/** Text cut into lines of at most width characters, after a space where there is one near the end; the later ones indented. */
function wrap(text, width, indent) {
    const out = [];
    let rest = String(text), first = true;
    while (rest.length) {
        const room = width - (first ? 0 : indent.length), space = rest.length > room ? rest.lastIndexOf(' ', room) : -1;
        const at = space > room * 0.6 ? space + 1 : room;
        out.push((first ? '' : indent) + rest.slice(0, at).replace(/ $/, ''));
        rest = rest.slice(at);
        first = false;
    }
    return out;
}

/** The hits by interface: its full name and instances on one line (marked > where a name says it outright), its members under it. */
function grouped(res, width) {
    const by = {}, order = [];
    res.hits.forEach((h) => { if (!by[h.iface]) { by[h.iface] = []; order.push(h.iface); } by[h.iface].push(h); });
    const out = [];
    order.forEach((iface) => {
        const hs = by[iface], inst = hs[0].instances || [];
        out.push((hs.some((h) => h.strong) ? '> ' : '  ') + iface + (inst.length ? '   [' + inst.slice(0, 4).join(', ') + ']' : ''));
        const members = hs.map((h) => (h.via ? '~' : '') + h.name + (h.kind === 'field' ? (h.access ? '(' + h.access + ')' : '') : '[' + h.kind + ']')).join('   ');
        wrap(members, width - 6, '').forEach((l) => out.push('      ' + l));
    });
    return out;
}

/**
 * A type of an interface definition as text: a struct's members with their types, an enum's names with their values,
 * arrays, maps and unions (the definitions' own form: { t: 'Struct', e: [{ n, t, ... }] }, { t: 'Enum', e: { NAME: 0 } },
 * { t: 'ArrayD', e }, { t: 'Map', k, v }, { t: 'UInt8' } ...). Anything in another form is given as it is, cut.
 */
function typeText(s, depth, maxNames) {
    const d = depth || 0, max = maxNames || 48;
    if (s === null || s === undefined) return '?';
    if (typeof s !== 'object') return String(s);
    if (d > 7) return '...';
    const t = typeof s.t === 'string' ? s.t : '', e = s.e;          // (d: the app's own config's word for `none`)
    const named = (m) => memberText(m, d + 1, max);
    if (t === 'Struct' && Array.isArray(e)) return '{ ' + e.map(named).join(', ') + ' }';
    if (t === 'Union' && Array.isArray(e)) return 'one of { ' + e.map(named).join(' | ') + ' }';
    if (t === 'Enum' && e && typeof e === 'object') {
        const names = Object.keys(e);
        return 'Enum{' + names.slice(0, max).map((k) => k + '=' + e[k]).join(', ') + (names.length > max ? ', ... ' + names.length + ' in all' : '') + '}';
    }
    if (/^Array/.test(t) && e && typeof e === 'object') return '[' + typeText(e, d + 1, max) + ']';
    if (t === 'Map') return 'Map<' + typeText(s.k, d + 1, max) + ', ' + typeText(s.v, d + 1, max) + '>';
    if (t && Object.keys(s).every((k) => k === 't' || k === 'n' || k === 'name' || k === 'none' || k === 'd')) return t;
    let raw;
    try { raw = JSON.stringify(s.raw || s); } catch (x) { raw = String(s); }
    return (s.raw ? t + ' ' : '') + (raw.length > 400 ? raw.slice(0, 400) + ' ...' : raw);
}
/** A struct's member: its name and type, and what it reads while it says nothing (the list's default). */
function memberText(m, depth, max) {
    if (!m || typeof m !== 'object') return String(m);
    const none = m.none !== undefined ? m.none : m.d;
    return (m.n || m.name || '?') + ': ' + typeText(m, depth, max) + (none !== undefined ? ' (none: ' + (typeof none === 'object' ? JSON.stringify(none) : none) + ')' : '');
}
/**
 * A type of the head unit's interface list in the same form (the kit's sigdoc.py reads the list so): `ref` names a
 * basic type or an entry of the list's `datatypes`, { type: 'struct', members: [{ name, dataRef }], extends },
 * { type: 'enum', items: { NAME: 0 } }, { type: 'typedef', dataRef | baseType }, { type: 'array', elementDataRef }.
 */
function listType(ref, datatypes, above) {
    const d = datatypes && typeof ref === 'string' && Object.prototype.hasOwnProperty.call(datatypes, ref) ? datatypes[ref] : null;
    const last = String(ref).split('.').pop(), up = above || [];
    if (!d || typeof d !== 'object') return { t: last };
    if (up.indexOf(ref) >= 0 || up.length > 9) return { t: last + ' ...' };      // a type that holds itself
    const next = up.concat([ref]), sub = (r) => listType(r, datatypes, next);
    if (d.type === 'struct' || d.type === 'union') {
        let members = [], x = d;
        for (let n = 0; x && n < 10; n++) { members = (x.members || []).concat(members); x = x.extends ? datatypes[x.extends] : null; }
        return { t: d.type === 'union' ? 'Union' : 'Struct', e: members.map((m) => outputType(m, datatypes, next)) };
    }
    if (d.type === 'enum' && d.items && typeof d.items === 'object') return { t: 'Enum', e: d.items };
    if (d.type === 'typedef') return sub(d.dataRef !== undefined ? d.dataRef : d.baseType);
    if (d.type === 'array') return { t: 'ArrayD', e: sub(d.elementDataRef) };
    if (d.type === 'map') return { t: 'Map', k: sub(d.keyDataRef), v: sub(d.valueDataRef) };
    return { t: last, raw: d };
}
/** A struct's member, or one of an event's outputs: its name, its type, and the value it has while there is none. */
function outputType(m, datatypes, above) {
    const o = Object.assign({ n: m && m.name }, listType(m && m.dataRef, datatypes, above));
    if (m && m.defaultValue !== undefined) o.none = m.defaultValue;
    return o;
}
/**
 * The type in a member's definition: its schema (the app's own interface config), its reference or an event's
 * outputs (the head unit's list), else the definition less its ids.
 */
function schemaOf(def, datatypes) {
    if (!def || typeof def !== 'object') return null;
    if (def.schema && typeof def.schema === 'object') return def.schema;
    if (typeof def.t === 'string') return def;
    if (typeof def.dataRef === 'string') return listType(def.dataRef, datatypes);
    if (Array.isArray(def.outputs)) return { t: 'Struct', e: def.outputs.map((m) => outputType(m, datatypes)) };
    const rest = {};
    Object.keys(def).forEach((k) => { if (!/^(getter|setter|notifier|event|id|groups|name)$/.test(k)) rest[k] = def[k]; });
    return Object.keys(rest).length ? rest : null;
}
// The signals most likely to say what BMW's display shows, first; what only shares a word (settings, map data, charging).
const RANK = ['displaySpeedLimitAndNoPassingRestriction', 'displayDriverAssistanceLongitudinal', 'TrafficSignDisplayControl', 'FASuS', 'CCP', 'TrafficSignRecognition', 'SignRecognitionFrontCamera', 'SignRecognitionFrontCameraLegacy'];
const ASIDE = /^setting|NavGraph|Ncap|Tpeg|resourceHandle|Gantry|Charging|SmartAccess|signboard/i;
const rankOf = (iface, name) => { const k = RANK.indexOf(name), i = RANK.indexOf(iface.split('.').pop()); return k >= 0 ? k : i >= 0 ? i : RANK.length; };
/**
 * How the car says each related signal: every hit's type (the names of its members and of its enums' values), the
 * likeliest first, a struct's members a line each. From the app's own interface config where this build reads the
 * signal (`loadConfig`, the kit's), else from the head unit's interface list. A photo of it tells how a speed limit
 * is given, without a drive.
 */
function types(res, width, loadConfig) {
    const out = [], own = {};
    const ownSchema = (h) => {
        if (own[h.iface] === undefined) { own[h.iface] = null; try { if (loadConfig) own[h.iface] = loadConfig(h.iface); } catch (e) { /* not read by this build */ } }
        const part = own[h.iface] && own[h.iface][h.kind === 'event' ? 'events' : 'fields'];
        return part && part[h.name] && typeof part[h.name] === 'object' ? schemaOf(part[h.name], res.datatypes) : null;
    };
    const hits = res.hits.filter((h) => h.kind !== 'method' && !ASIDE.test(h.name)).map((h, i) => ({ h, i, r: rankOf(h.iface, h.name) }));
    hits.sort((a, b) => a.r - b.r || a.i - b.i);
    let iface = null;
    hits.forEach((x) => {
        const h = x.h, key = x.r <= 2;                       // BMW's own display of the sign: every name of its values
        if (h.iface !== iface) { iface = h.iface; out.push((h.strong ? '> ' : '  ') + iface); }
        if (h.via) { out.push(('    ' + h.name + (h.kind === 'field' ? (h.access ? ' (' + h.access + ')' : '') : ' [event]') + ': has ' + h.via).slice(0, width)); return; }
        const sch = ownSchema(h) || schemaOf(h.def, res.datatypes), max = key ? 400 : 24;
        const head = '    ' + h.name + (h.kind === 'field' ? (h.access ? ' (' + h.access + ')' : '') : ' [event]') + ': ';
        const put = (text, indent) => wrap(text, width, indent).slice(0, key ? 30 : 6).forEach((l) => out.push(l));
        if (!sch) { out.push(head + '(no type in the list)'); return; }
        if (sch.t !== 'Struct' || !Array.isArray(sch.e) || !sch.e.length) { put(head + typeText(sch, 0, max), '        '); return; }
        out.push(head.slice(0, -1));
        sch.e.forEach((m) => put('        ' + memberText(m, 1, max), '            '));
    });
    return out;
}

/** The members of one of find()'s `about` and what they are, as text. */
const aboutText = (a, datatypes) => a.members.map((m) => (m.path ? m.path + ': ' : '') + typeText(listType(m.ref, datatypes), 1, 8)).join(',  ');

/**
 * All the pages list of the head unit's interface list, from one reading: { ok, error, interfaces, count, names: lines,
 * types: lines, about: [{ iface, name, kind, access, named, text }] }. The list itself is let go again: it is megabytes, and
 * the app keeps only what it shows.
 */
function survey(width, loadConfig, file) {
    const res = find(file);
    if (!res.ok) return { ok: false, error: res.error, interfaces: 0, count: 0, names: [], types: [], about: [] };
    return { ok: true, error: '', interfaces: res.interfaces, count: res.hits.length, names: grouped(res, width), types: types(res, width, loadConfig),
        about: res.about.map((a) => ({ iface: a.iface, name: a.name, kind: a.kind, access: a.access, named: a.named, text: aboutText(a, res.datatypes) })) };
}

/** A value as it came, short enough to read on a photo. */
function show(v) {
    if (v === undefined) return '(nothing yet)';
    let s;
    try { s = JSON.stringify(v, (k, x) => (Array.isArray(x) && x.length > 8 ? x.slice(0, 8).concat(['... ' + x.length + ' in all']) : x)); } catch (e) { s = String(v); }
    return s === undefined ? String(v) : s;
}

/** The signals M Track's own sign is read from (mt_sign.js): the interface's last name, the signal. */
const SIGN = { display: ['TrafficSignDisplayControl', 'displaySpeedLimitAndNoPassingRestriction'], recognition: ['TrafficSignRecognition', 'TrafficSignRecognition'] };
/** The signal M Track's LIM ASSIST is read from where a car has it; else (the G21) another that says the state (limiterPart). */
const LIMITER = ['TrafficSignDisplayControl', 'displayDriverAssistanceLongitudinal'];
/**
 * A signal's values a second above which its interface is closed again, unless it is one the sign may come from (RANK);
 * more for the cluster's display data (12 to 21 a second on the G21), which says the limiter's state, or one that may.
 */
const BUSY = 12, BUSY_ABOUT = 100;
const DISPLAY_DATA = /^DisplayDataServer/;
/** The gear in the display data: the signal and its member. */
const DISPLAY_GEAR = ['functionalLibraryData', 'currentGear'];
/** From so many characters a value is recorded member by member (mt_members.Changes): as a whole it would never be the same twice. */
const WIDE = 400;
const WIDE_LOOK_MS = 500;
/** How long after start() the car's first word on its speed limit is awaited: a car known to have such a signal, another. */
const SIGN_DUE = { known: 60000, other: 6000 };
/** Between two interfaces, after the first ones (the sign's, the limiter's): each takes the head unit some work. */
const GAP_MS = 80;

/** The part of another signal's value that says the limiter's state: the display data's symbol (`ldmSym`) or `dispSLD`; or null. */
function limiterPart(v, depth) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    if (typeof v.ldmSym === 'string' || (v.dispSLD && typeof v.dispSLD === 'object')) return v;
    if ((depth || 0) >= 3) return null;
    return Object.keys(v).reduce((a, k) => a || limiterPart(v[k], (depth || 0) + 1), null);
}

/**
 * The values of the signals the build found, read only (getters and notifications, as the kit's watch does it; never
 * a setter or a method). Subscribed between start() and stop(), one interface after another, as the native binding
 * wants. A handler keeps the newest value and counts; a value that differs from the one before is also kept as a
 * change, with the time and the car's speed then (the last `keep` per signal, saved to `file`), so that after a drive
 * the list tells how the car says a speed limit: History, in Diagnostics > Car signals.
 *   new Live({ signals, targets, log, file, speed: () => km/h or null, clock: () => 'hh:mm:ss', keep, lookMs })
 */
const when = (h) => '  ' + h.at + '  ' + (h.sp === null ? '  -' : (h.sp < 10 ? '  ' : h.sp < 100 ? ' ' : '') + h.sp) + ' km/h  ';
class Live {
    constructor(o) {
        this.now = o.now || mono;
        this.signals = o.signals; this.log = o.log; this.targets = o.targets || [];
        this.file = o.file || null; this.speed = o.speed || (() => null); this.onGear = o.gear || null; this.gearNo = null; this.gearSeen = {}; this.keep = o.keep || 8;
        this.lookMs = o.lookMs === undefined ? 250 : o.lookMs;
        this.clock = o.clock || (() => { const d = new Date(), p = (n) => (n < 10 ? '0' : '') + n; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); });
        this.rows = []; this.subs = []; this.running = false; this.ready = 0; this.gen = 0;
        this.saved = {}; this.oftens = {}; this.dirty = false; this.saveTimer = null; this.lookTimer = null; this.lookAt = 0;
        this.up = {};                              // iface -> when its provider was first seen there
        this.scale = null;                         // how displaySpeedLimit counts, once a sign told (mt_sign.js)
        this.byIface = {}; this.signSub = {}; this.lim = new Limiter();
        this.acc = new Cruise(); this.accRow = null; this.accSeen = {}; this.accLast = '';   // the cruise control; what it said while on
        this.startAt = null; this.signSaid = false; // start()'s time; whether a valid value of the sign's came since
        this.gapMs = o.gapMs === undefined ? GAP_MS : o.gapMs;
        this.saving = 0; this.saveId = 0;          // saves under way; the newest one
        if (this.file) {
            try {
                const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
                if (d && d.v === 1 && d.rows && typeof d.rows === 'object') this.saved = d.rows;
                if (d && d.up && typeof d.up === 'object') this.up = d.up;
                if (d && d.often && typeof d.often === 'object') Object.keys(d.often).forEach((k) => { if (Array.isArray(d.often[k])) { this.oftens[k] = {}; d.often[k].forEach((p) => { this.oftens[k][p] = true; }); } });
                if (d && (d.scale === 'kmh' || d.scale === 'class')) this.scale = d.scale;
            } catch (e) { /* none yet */ }
        }
        this.sign = new Sign({ scale: this.scale });
        this.targets.forEach((t) => {
            Object.keys(SIGN).forEach((k) => { if (t.iface.split('.').pop() === SIGN[k][0]) this.signSub[k] = t.iface; });
            Object.keys(t.fields || {}).forEach((name) => this.rows.push(this._row(t.iface, name, 'field')));
            (t.events || []).forEach((name) => this.rows.push(this._row(t.iface, name, 'event')));
        });
        this.limOwn = this.limRow = this.rows.filter((r) => r.iface.split('.').pop() === LIMITER[0] && r.name === LIMITER[1])[0] || null;
    }
    _row(iface, name, kind) {
        const old = this.saved[iface + '.' + name];
        const all = Array.isArray(old) ? old.filter((h) => h && typeof h.text === 'string') : [], wide = all.some((h) => typeof h.p === 'string');
        const hist = all.slice(wide ? -KEEP : -this.keep);
        return { iface, name, kind, n: 0, value: undefined, error: '', hist, last: hist.length && !wide ? hist[hist.length - 1].text : null, seen: -1e12, pending: null, changes: wide ? this._changes(iface + '.' + name, hist) : null };
    }
    /** The changes of a big signal, with the measurements in it known from before. */
    _changes(key, hist) { return new Changes(hist, this.oftens[key] || (this.oftens[key] = {})); }
    /** A value came. A signal that comes many times a second is looked at four times a second at most (the rest only counted). */
    _got(r, v) {
        r.n++; r.value = v;
        Object.keys(SIGN).forEach((k) => { if (r.name === SIGN[k][1] && r.iface === this.signSub[k]) { this.sign.feed(k, v, this.now()); if (!this.sign.src[k].v.invalid) this.signSaid = true; } });
        this._limiterFrom(r, v);
        if (r.name === DISPLAY_GEAR[0] && this.acc.feed(v, this.now())) { this.accRow = r; this._accNote(this.acc.v); }
        // the gear as the cluster's display data numbers it: told on when it changes, logged once each
        if (this.onGear && r.name === DISPLAY_GEAR[0] && v && typeof v[DISPLAY_GEAR[1]] === 'number' && v[DISPLAY_GEAR[1]] !== this.gearNo) {
            const n = this.gearNo = v[DISPLAY_GEAR[1]];
            if (!this.gearSeen[n]) { this.gearSeen[n] = true; if (this.log) this.log.info('car signals: ' + DISPLAY_GEAR[1] + ' ' + n); }
            this.onGear(n);
        }
        const t = this.now();
        if (t - r.seen < (r.changes && this.lookMs ? WIDE_LOOK_MS : this.lookMs)) { r.pending = { v, at: this.clock(), kmh: this._kmh() }; return; }
        this._settle(r);
        r.seen = t;
        this._note(r, v, this.clock(), this._kmh());
    }
    _kmh() { const sp = this.speed(); return typeof sp === 'number' && isFinite(sp) ? Math.round(sp) : null; }
    /** The limiter's state: from its own signal, or, while that says nothing, from another one that does (the display data). */
    _limiterFrom(r, v) {
        if (r === this.limOwn && r !== this.limRow) { this.limRow = r; this.lim = new Limiter(); }       // BMW's own, there after all
        if (r === this.limRow) { this.lim.feed(r.name === LIMITER[1] ? v : limiterPart(v) || v, this.now()); return; }
        if (r.none || (this.limRow && this._there(this.limRow.iface) && this.lim.at !== null)) return;
        const part = limiterPart(v);
        if (!part) { r.none = r.n >= 5; return; }              // (its structure does not change: not looked at again)
        this.limRow = r;
        this.lim = new Limiter();
        this.lim.feed(part, this.now());
        if (this.log) this.log.info('car signals: the limiter\'s state is in ' + r.iface + '.' + r.name);
    }
    /** What the cruise control's values were while it was on or warned: the last ones for Diagnostics, each new set logged once. */
    _accNote(c) {
        if (!(c.state || c.critical) || c.why === this.accLast) return;
        this.accLast = c.why;
        const key = c.why.replace(/, cruiseCtrlSpeedHUD.*/, '');
        if (this.accSeen[key] || Object.keys(this.accSeen).length >= 40) return;
        this.accSeen[key] = true;
        if (this.log) this.log.info('car signals: cruise control: ' + key);
    }
    /** Notes the value that came too soon after the last one looked at, with its own time and speed (of one row, or of all). */
    _settle(one) { (one ? [one] : this.rows).forEach((r) => { const p = r.pending; if (p) { r.pending = null; this._note(r, p.v, p.at, p.kmh); } }); }
    _note(r, v, at, kmh) {
        if (r.changes) { if (r.changes.feed(v, at, kmh)) { this.dirty = true; this._saveSoon(); } return; }
        // (without the counter and checksum some messages carry: those alone are no change)
        let text = bare(v);
        if (text.length > WIDE && v && typeof v === 'object') {
            r.changes = this._changes(r.iface + '.' + r.name, r.hist);
            r.changes.feed(v, at, kmh);
            return;
        }
        try { text = show(JSON.parse(text)); } catch (e) { /* as it is */ }
        text = text.slice(0, 700);
        if (text === r.last) return;
        r.last = text;
        r.hist.push({ at, sp: kmh, text });
        while (r.hist.length > this.keep) r.hist.shift();
        this.dirty = true;
        this._saveSoon();
    }
    _saveSoon() {
        if (this.file && this.running && !this.saveTimer) {
            this.saveTimer = setTimeout(() => { this.saveTimer = null; this.save(true); }, 60000);
            if (this.saveTimer.unref) this.saveTimer.unref();
        }
    }
    /**
     * Writes the changes kept so far: a whole file, replaced in one step. `later`: without holding the app up (the
     * minute's save while driving); else before returning (the app stopping).
     */
    save(later) {
        this._settle();
        // stopping while the minute's save is still under way: written again here, the app may end before that is done
        if (!this.file || !(this.dirty || (this.saving && !later))) return;
        this.dirty = false;
        const id = ++this.saveId;
        const rows = {};
        this.rows.forEach((r) => { if (r.hist.length) rows[r.iface + '.' + r.name] = r.hist; });
        const often = {};
        Object.keys(this.oftens).forEach((k) => { const l = Object.keys(this.oftens[k]); if (l.length) often[k] = l; });
        const text = JSON.stringify({ v: 1, rows, up: this.up, often, scale: this.scale || undefined }), tmp = this.file + (later ? '.new' : '.last');
        const failed = (e) => { if (e && this.log) this.log.warn('car signals: history not saved: ' + e.message); };
        if (later) {
            this.saving++;
            const done = (e) => { this.saving--; failed(e); };
            // an older text never replaces a newer one
            fs.writeFile(tmp, text, (e) => (e ? done(e) : id !== this.saveId ? fs.unlink(tmp, () => done()) : fs.rename(tmp, this.file, done)));
            return;
        }
        try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, this.file); } catch (e) { failed(e); }
    }
    /** Forgets the changes kept (a new drive to record). */
    clear() { this.oftens = {}; this.rows.forEach((r) => { r.hist = []; r.last = null; r.changes = null; r.pending = null; }); this.dirty = true; this.save(); }
    /** The interfaces M Track's own sign may be read from here. */
    signs() { return Object.keys(SIGN).map((k) => this.signSub[k]).filter(Boolean); }
    /**
     * Whether the car's first word on its speed limit is still to come: nothing valid since start(), and the wait not over.
     * A car that has had such a signal before gets longer: its provider can come up well after the head unit.
     */
    signDue(now) {
        const l = this.signs().filter((i) => !(this.byIface[i] && this.byIface[i].error));
        if (this.signSaid || !this.running || this.startAt === null || !l.length) return false;
        const t = now - this.startAt;
        return t >= 0 && t < (l.some((i) => this.up[i]) ? SIGN_DUE.known : SIGN_DUE.other);
    }
    /** The speed limit M Track may draw itself now: { limit, warn, why } (mt_sign.js); limit 0: none, why says so. */
    limit(now) {
        if (!this.running) return { limit: 0, warn: 0, why: 'the car\'s signals are not read yet' };
        const up = {};
        Object.keys(SIGN).forEach((k) => {
            up[k] = !!this.signSub[k] && this._there(this.signSub[k]);
            if (!up[k] && this.byIface[this.signSub[k]]) this.sign.gone(k);   // back again: only what it sends then counts
        });
        const r = this.sign.read(now, up);
        if (this.sign.scale !== this.scale) { this.scale = this.sign.scale; this.dirty = true; this._saveSoon(); if (this.log) this.log.info('displaySpeedLimit counts in ' + this.scale); }
        return r;
    }
    /** The limiter's state now: { known, state: 0 off | 1 standby | 2 active, assist, warn, set, why } (mt_sign.js). */
    limiter(now) {
        if (!this.running) return { known: false, state: 0, assist: false, warn: false, set: 0, why: 'the car\'s signals are not read yet' };
        const up = !!this.limRow && this._there(this.limRow.iface);
        if (!up && this.limRow && this.byIface[this.limRow.iface]) this.lim.gone();
        return this.lim.read(now, up, this.speed() > 5);
    }
    /** The active cruise control's state now (mt_sign.js Cruise). */
    cruise(now) {
        const up = this.running && !!this.accRow && this._there(this.accRow.iface);
        if (!up) this.acc.gone();
        return this.acc.read(now, up, this.speed() > 5);
    }
    /** Whether an interface's provider is there now (one that sends values is, whatever the binding says). */
    _there(iface) { const s = this.byIface[iface]; return !!(s && !s.error && (s.available || !s.told && this.rows.some((r) => r.iface === iface && r.n > 0))); }
    /**
     * Every 2 s: which providers are there (kept with the time, across restarts: a drive tells which this car has at
     * all), and which send so much, twice running, that listening to them costs more than they are worth here. Never one
     * the theme is drawn from: LIM ASSIST, the cruise control and BMW's warning about the car ahead come from it.
     */
    _look() {
        const t = this.now(), dt = t - this.lookAt;
        if (dt < 1000) return;                               // (held up: the next one just after it; no rate from that)
        this.lookAt = t;
        this._settle();
        this.targets.forEach((g) => {
            const s = this.byIface[g.iface];
            if (!s || s.closed) return;
            if (s.available) s.told = true;                  // this binding does say who is there
            if (this._there(g.iface) && !this.up[g.iface]) { this.up[g.iface] = this.clock(); this.dirty = true; this._saveSoon(); }
            const rows = this.rows.filter((r) => r.iface === g.iface), n = rows.reduce((a, r) => a + r.n, 0), rate = (n - (s.count || 0)) * 1000 / dt;
            s.count = n;
            const used = [this.limRow, this.accRow].some((r) => r && r.iface === g.iface);
            const much = !used && !(rate <= (g.about || DISPLAY_DATA.test(g.iface.split('.').pop()) ? BUSY_ABOUT : BUSY) || rankOf(g.iface, '') < RANK.length);
            s.busy = much ? (s.busy || 0) + 1 : 0;
            if (s.busy < 2) return;
            s.closed = true;
            rows.forEach((r) => { r.error = 'closed: ' + Math.round(rate) + ' a second'; });
            if (this.log) this.log.info('car signals: ' + g.iface + ' sends ' + Math.round(rate) + ' a second: closed');
            try { if (s.shutdown) s.shutdown(); } catch (e) { /* closing */ }
        });
    }
    /** Which of the signals' providers this car has: there now, seen before, never seen. For the top of the lists. */
    providers(width) {
        const name = (g) => g.iface.split('.').pop() + (g.others && g.others.length ? ' (instance ' + g.instance + '; also ' + g.others.join(', ') + ')' : '');
        const now = [], before = [], never = [];
        this.targets.forEach((g) => (this._there(g.iface) ? now.push(name(g)) : this.up[g.iface] ? before.push(name(g) + ' ' + this.up[g.iface]) : never.push(name(g))));
        const out = [], put = (head, list) => { if (list.length) wrap('# ' + head + ': ' + list.join(', '), width, '#     ').forEach((l) => out.push(l)); };
        put('On this car now', now); put('Seen before', before); put('Never seen on this car', never);
        return out;
    }
    start() {
        if (this.running) return this.started || Promise.resolve();
        this.running = true; this.ready = 0;
        this.startAt = this.now(); this.signSaid = false;
        const gen = ++this.gen;
        this.rows.forEach((r) => { r.n = 0; r.value = undefined; r.error = ''; r.none = false; r.seen = -1e12; r.pending = null; if (r.changes) r.changes = this._changes(r.iface + '.' + r.name, r.hist); });
        const row = (iface, name) => this.rows.filter((r) => r.iface === iface && r.name === name)[0];
        this.sign = new Sign({ scale: this.scale });
        this.lim = new Limiter();
        this.byIface = {};
        this.lookAt = this.now();
        this.lookTimer = setInterval(() => this._look(), 2000);
        if (this.lookTimer.unref) this.lookTimer.unref();
        const got = (r) => (v) => { const s = this.byIface[r.iface]; if (this.running && this.gen === gen && !(s && s.closed)) this._got(r, v); };
        const one = (t) => {
            const handlers = {};
            Object.keys(t.fields || {}).forEach((name) => { handlers[name] = got(row(t.iface, name)); });
            const fail = (e) => { this.rows.forEach((r) => { if (r.iface === t.iface && !r.n) r.error = String(e && e.message || e).slice(0, 60); }); };
            return Promise.resolve().then(() => this.signals.watch(t.iface, t.instance, handlers, this.log)).then((sub) => {
                if (gen !== this.gen || !this.running) { if (sub && sub.shutdown) sub.shutdown(); return null; }
                this.subs.push(sub);
                if (sub) this.byIface[t.iface] = sub;
                if (sub && sub.error) { fail(sub.error); return null; }
                let p = Promise.resolve();
                (t.events || []).forEach((name) => {
                    p = p.then(() => (sub && sub.proxy && this.signals.on ? this.signals.on(sub.proxy, name, got(row(t.iface, name)), this.log) : null))
                        .then(null, (e) => { const r = row(t.iface, name); if (r) r.error = String(e && e.message || e).slice(0, 60); });
                });
                return p;
            }).then(null, fail).then(() => { this.ready++; });
        };
        let chain = Promise.resolve();
        // the sign's and the limiter's first, the others with a pause between them
        const first = (t) => (this.signs().indexOf(t.iface) >= 0 ? 0 : (this.limOwn && this.limOwn.iface === t.iface) || DISPLAY_DATA.test(t.iface.split('.').pop()) ? 1 : 2);
        this.targets.map((t, i) => ({ t, i, k: first(t) })).sort((a, b) => a.k - b.k || a.i - b.i).forEach((x) => {
            if (x.k > 1 && this.gapMs > 0) chain = chain.then(() => (gen === this.gen && this.running ? new Promise((r) => setTimeout(r, this.gapMs)) : null));
            chain = chain.then(() => (gen === this.gen && this.running ? one(x.t) : null));
        });
        this.started = chain;
        return chain;
    }
    stop() {
        this.running = false; this.gen++;
        if (this.lookTimer) clearInterval(this.lookTimer);
        this.lookTimer = null;
        this.subs.forEach((s) => { try { if (s && s.shutdown) s.shutdown(); } catch (e) { /* closing */ } });
        this.subs = [];
        if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
        this.save();
    }
    /** The rows as the lists show them: the likeliest signals first (RANK). */
    _ranked() {
        return this.rows.map((r, i) => ({ r, i, k: rankOf(r.iface, r.name) })).sort((a, b) => a.k - b.k || a.i - b.i).map((x) => x.r);
    }
    /** One signal a line (more where its value is long): interface.member, how many came, the newest value. */
    lines(width) {
        const out = [];
        this._ranked().forEach((r) => {
            const head = r.iface.split('.').slice(-1)[0] + '.' + r.name + (r.kind === 'event' ? ' [event]' : '') + '  x' + r.n + '  ';
            const s = this.byIface[r.iface], none = !s ? '(not asked yet)' : this._there(r.iface) ? '(there, nothing sent yet)' : this.up[r.iface] ? '(its provider is away now)' : '(not on this car so far)';
            wrap(head + (r.error ? '(' + r.error + ')' : r.value === undefined ? none : show(r.value)), width, '      ').slice(0, r.name === RANK[0] || r.name === RANK[1] ? 8 : 3).forEach((l) => out.push(l));
        });
        return out;
    }
    /** Each signal's changes, oldest first: the time, the car's speed then, the value (two lines where it is long). */
    history(width) {
        this._settle();
        const out = [];
        this._ranked().forEach((r) => {
            if (!r.hist.length) return;
            out.push('> ' + r.iface.split('.').slice(-1)[0] + '.' + r.name + (r.kind === 'event' ? ' [event]' : ''));
            r.hist.forEach((h) => {
                wrap(when(h) + h.text, width, '                      ').slice(0, r.name === RANK[0] || r.name === RANK[1] ? 6 : 2).forEach((l) => out.push(l));
            });
        });
        return out;
    }
    /**
     * Everything that may say whether the limiter is on, for Diagnostics > Car signals > Limiter: the members with such
     * a name and the big signals whole, with their newest values, then what changed in them, and when. The cluster's
     * display data comes first: it holds what BMW's own display shows.
     */
    limiterLines(width) {
        this._settle();
        const out = [], last = (r) => r.iface.split('.').pop(), short = (r) => last(r) + '.' + r.name, shown = (r) => DISPLAY_DATA.test(last(r));
        const isAbout = (r) => aboutPath(last(r)) || aboutPath(r.name), first = (a, b) => (shown(a) ? 0 : 1) - (shown(b) ? 0 : 1);
        const put = (text, indent, max) => wrap(text, width, indent).slice(0, max).forEach((l) => out.push(l));
        const values = (r, all) => flat(r.value).filter((x) => all || aboutPath(x[0])).map((x) => x[0] + '=' + x[1]).join('  ');
        // (the order kept among equals: Node 8's sort does not)
        const all = this._ranked().map((r, i) => ({ r, i })).sort((a, b) => first(a.r, b.r) || a.i - b.i).map((x) => x.r), rows = all.filter((r) => r.value !== undefined);
        rows.filter((r) => isAbout(r) || values(r, false)).forEach((r) => put(short(r) + '  x' + r.n + '  ' + values(r, isAbout(r)), '      ', 4));
        if (!out.length) out.push('None of the values read so far has a name about the limiter.');
        rows.filter((r) => r.changes || shown(r)).forEach((r) => { out.push('> ' + short(r) + ', all of it (x' + r.n + ')'); put('  ' + values(r, true), '  ', shown(r) ? 40 : 8); });
        all.forEach((r) => {
            const hist = r.hist.filter((h) => isAbout(r) || (typeof h.p === 'string' && (shown(r) || aboutPath(h.p))));
            if (hist.length) out.push('> What changed in ' + short(r));
            hist.forEach((h) => put(when(h) + h.text, '                      ', 2));
        });
        return out;
    }
    /** Every name about the limiter or the cruise control in the head unit's interface list (`res`, of survey() or find()), with the names of its values. */
    limiterNames(res, width) {
        if (!res.ok) return ['! ' + res.error];
        const out = ['> Every name about the limiter or the cruise control in this head unit\'s list (' + res.about.length + ' signals)'], read = {};
        this.rows.forEach((r) => { read[r.iface + '.' + r.name] = this.up[r.iface] || this._there(r.iface) ? 'on this car' : 'not on this car so far'; });
        const order = (a) => (read[a.iface + '.' + a.name] === 'on this car' ? 0 : a.named ? 1 : 2);
        res.about.map((a, i) => ({ a, i })).sort((x, y) => order(x.a) - order(y.a) || x.i - y.i).slice(0, MAX_ABOUT).forEach((x) => {
            const a = x.a, state = read[a.iface + '.' + a.name], kind = a.kind === 'event' ? ' [event]' : a.access ? ' (' + a.access + ')' : '';
            const members = a.text !== undefined ? a.text : aboutText(a, res.datatypes);
            wrap('  ' + a.iface.replace(/^de\.bmw\./, '') + '.' + a.name + kind + (state ? '  - ' + state : '') + '  ' + members, width, '        ').slice(0, 3).forEach((l) => out.push(l));
        });
        if (res.about.length > MAX_ABOUT) out.push('  ... ' + (res.about.length - MAX_ABOUT) + ' more');
        return out;
    }
}

module.exports = { find, survey, lines, grouped, types, typeText, wrap, show, Live, CATALOG };
