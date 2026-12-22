'use strict';
/**
 * mt_probe.js - which of this car's signals could carry the recognized speed limit and the limiter's state. Node 8.
 *
 * BMW's own cluster draws the speed-limit sign and LIM ASSIST where its own layout has them; M Track can only leave
 * windows there. To draw them where the M cluster has them (at the foot of the left wing), M Track needs the values
 * from the car. Diagnostics lists all candidates. Only a current display field with an explicit unit and validity
 * state can supply a limit. The head unit's own interface definition determines the enum values.
 *
 * Read-only. find() reads one file. Live subscribes (in the background, a while after the app's start) to the signals the build found on
 * this head unit (mt_probe_targets.js): getters and notifications, never a setter or a method.
 *
 *   find(file) -> { ok, error, interfaces, hits: [{ iface, name, kind, access, strong, instances }] }   (strong first)
 *   grouped(res, width) -> lines: each interface's full name, then its members
 *   new Live({ signals, targets, log }): start() / stop() / lines(width) -> each signal's latest value as it came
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

/** Whether a getter is there to use: the list also has getters without an id (or id 0), which BMW's generator refuses. */
const usable = (x) => !!x && (typeof x !== 'object' || !!x.id);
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
    out.datatypes = db.datatypes && typeof db.datatypes === 'object' ? db.datatypes : {};
    const ids = db.instanceIDs && typeof db.instanceIDs === 'object' ? db.instanceIDs : {};
    Object.keys(have).sort().forEach((iface) => {
        out.interfaces++;
        const unit = have[iface] || {}, whole = strongName(iface.split('.').pop());
        [['fields', 'field'], ['events', 'event'], ['methods', 'method']].forEach((part) => {
            namesOf(unit[part[0]]).forEach((name) => {
                const strong = whole || strongName(name);
                if (!strong && !WEAK.test(name) && !WEAK_WORD.test(name)) return;
                const all = unit[part[0]];
                const f = all && !Array.isArray(all) ? all[name] : (all || []).filter((e) => e && e.name === name)[0] || null;
                const access = f && typeof f === 'object' ? (usable(f.getter) ? 'r' : '') + (f.notifier || f.event ? 's' : '') + (f.setter ? 'w' : '') : '';
                const instances = ids[iface] && typeof ids[iface] === 'object' ? Object.keys(ids[iface]) : [];
                if (out.hits.length < MAX) out.hits.push({ iface, name, kind: part[1], access, strong, instances, def: f && typeof f === 'object' ? f : null });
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
        const members = hs.map((h) => h.name + (h.kind === 'field' ? (h.access ? '(' + h.access + ')' : '') : '[' + h.kind + ']')).join('   ');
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
    const t = typeof s.t === 'string' ? s.t : '', e = s.e;
    const named = (m) => memberText(m, d + 1, max);
    if (t === 'Struct' && Array.isArray(e)) return '{ ' + e.map(named).join(', ') + ' }';
    if (t === 'Union' && Array.isArray(e)) return 'one of { ' + e.map(named).join(' | ') + ' }';
    if (t === 'Enum' && e && typeof e === 'object') {
        const names = Object.keys(e);
        return 'Enum{' + names.slice(0, max).map((k) => k + '=' + e[k]).join(', ') + (names.length > max ? ', ... ' + names.length + ' in all' : '') + '}';
    }
    if (/^Array/.test(t) && e && typeof e === 'object') return '[' + typeText(e, d + 1, max) + ']';
    if (t === 'Map') return 'Map<' + typeText(s.k, d + 1, max) + ', ' + typeText(s.v, d + 1, max) + '>';
    if (t && Object.keys(s).every((k) => k === 't' || k === 'n' || k === 'name' || k === 'none')) return t;
    let raw;
    try { raw = JSON.stringify(s.raw || s); } catch (x) { raw = String(s); }
    return (s.raw ? t + ' ' : '') + (raw.length > 400 ? raw.slice(0, 400) + ' ...' : raw);
}
/** A struct's member: its name and type, and what it reads while it says nothing (the list's default). */
function memberText(m, depth, max) {
    if (!m || typeof m !== 'object') return String(m);
    return (m.n || m.name || '?') + ': ' + typeText(m, depth, max) + (m.none !== undefined ? ' (none: ' + (typeof m.none === 'object' ? JSON.stringify(m.none) : m.none) + ')' : '');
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
const RANK = ['displaySpeedLimitAndNoPassingRestriction', 'TrafficSignDisplayControl', 'FASuS', 'CCP', 'TrafficSignRecognition', 'SignRecognitionFrontCamera', 'SignRecognitionFrontCameraLegacy'];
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
        const h = x.h, key = x.r <= 1;                       // BMW's own display of the sign: every name of its values
        if (h.iface !== iface) { iface = h.iface; out.push((h.strong ? '> ' : '  ') + iface); }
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

// Accept only a plain current sign. Extra members may qualify a limit (rain, time, trailer, etc.).
// Never use a set speed, a navigation prediction, a future sign or a saved history entry.
function signDecoder(schema) {
    if (!schema || schema.t !== 'Struct' || !Array.isArray(schema.e) || schema.e.length !== 3) return null;
    const field = (name) => schema.e.find((m) => m && (m.n || m.name) === name);
    const limit = field('speedLimit'), unit = field('unit'), state = field('state');
    const code = (f, name) => {
        if (!f || f.t !== 'Enum' || !f.e || !Number.isInteger(f.e[name])) return null;
        return Object.keys(f.e).some((k) => k !== name && f.e[k] === f.e[name]) ? null : f.e[name];
    };
    const valid = code(state, 'VALID'), kmh = code(unit, 'KMH');
    if (!limit || !/^UInt(8|16|32)$/.test(limit.t) || valid === null || kmh === null) return null;
    return (v) => {
        if (!v || typeof v !== 'object' || Object.keys(v).length !== 3 ||
            (v.state !== 'VALID' && v.state !== valid) || (v.unit !== 'KMH' && v.unit !== kmh)) return null;
        const n = v.speedLimit;
        return Number.isInteger(n) && n >= 5 && n <= 160 && n % 5 === 0 ? n : null;
    };
}

function displayField(signals, targets) {
    const matches = targets.filter((t) => /\.TrafficSignDisplayControl$/.test(t.iface) && t.fields && t.fields.displaySpeedLimit);
    if (matches.length !== 1) return null;
    const t = matches[0], name = 'displaySpeedLimit';
    let schema;
    try {
        const cfg = signals.loadConfig(t.iface);
        schema = schemaOf(cfg.fields[name]);
    } catch (e) { /* the head unit's catalog may have the definition instead */ }
    if (!schema) {
        const res = find(), h = res.hits.find((x) => x.iface === t.iface && x.name === name && x.kind === 'field');
        schema = h && schemaOf(h.def, res.datatypes);
    }
    const decode = signDecoder(schema);
    // Without a getter a limit that holds still cannot be read again: it would be two seconds old at once, and the
    // sign would jump to the left panel and back at each change. BMW's sign then stays where it is.
    return decode && t.fields[name].indexOf('r') >= 0 ? { iface: t.iface, name, decode } : null;
}

/** A value as it came, short enough to read on a photo. */
function show(v) {
    if (v === undefined) return '(nothing yet)';
    let s;
    try { s = JSON.stringify(v, (k, x) => (Array.isArray(x) && x.length > 8 ? x.slice(0, 8).concat(['... ' + x.length + ' in all']) : x)); } catch (e) { s = String(v); }
    return s === undefined ? String(v) : s;
}

/**
 * The values of the signals the build found, read only (getters and notifications, as the kit's watch does it; never
 * a setter or a method). Subscribed between start() and stop(), one interface after another, as the native binding
 * wants. A handler keeps the newest value and counts; a value that differs from the one before is also kept as a
 * change, with the time and the car's speed then (the last `keep` per signal, saved to `file`), so that after a drive
 * the list tells how the car says a speed limit: History, in Diagnostics > Car signals.
 *   new Live({ signals, targets, log, file, speed: () => km/h or null, clock: () => 'hh:mm:ss', keep, lookMs })
 */
class Live {
    constructor(o) {
        this.now = o.now || Date.now;
        this.signals = o.signals; this.log = o.log; this.targets = o.targets || [];
        this.file = o.file || null; this.speed = o.speed || (() => null); this.keep = o.keep || 8;
        this.lookMs = o.lookMs === undefined ? 250 : o.lookMs;
        this.clock = o.clock || (() => { const d = new Date(), p = (n) => (n < 10 ? '0' : '') + n; return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()); });
        this.rows = []; this.subs = []; this.running = false; this.ready = 0; this.gen = 0;
        this.saved = {}; this.dirty = false; this.saveTimer = null;
        this.saving = 0; this.saveId = 0;          // saves under way; the newest one
        if (this.file) {
            try {
                const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
                if (d && d.v === 1 && d.rows && typeof d.rows === 'object') this.saved = d.rows;
            } catch (e) { /* none yet */ }
        }
        this.targets.forEach((t) => {
            Object.keys(t.fields || {}).forEach((name) => this.rows.push(this._row(t.iface, name, 'field')));
            (t.events || []).forEach((name) => this.rows.push(this._row(t.iface, name, 'event')));
        });
    }
    _row(iface, name, kind) {
        const old = this.saved[iface + '.' + name];
        const hist = Array.isArray(old) ? old.filter((h) => h && typeof h.text === 'string').slice(-this.keep) : [];
        return { iface, name, kind, n: 0, value: undefined, error: '', hist, last: hist.length ? hist[hist.length - 1].text : null, seen: 0, pending: false };
    }
    /** A value came. A signal that comes many times a second is looked at four times a second at most (the rest only counted). */
    _got(r, v) {
        r.n++; r.value = v;
        if (this.sign && r === this.sign.row) this.sign.at = this.now();
        const t = Date.now();
        if (t - r.seen < this.lookMs && t >= r.seen) { r.pending = true; return; }
        r.seen = t; r.pending = false;
        this._note(r, v);
    }
    _settle() { this.rows.forEach((r) => { if (r.pending) { r.pending = false; this._note(r, r.value); } }); }
    _note(r, v) {
        const text = show(v).slice(0, 700);
        if (text === r.last) return;
        r.last = text;
        const sp = this.speed();
        r.hist.push({ at: this.clock(), sp: typeof sp === 'number' && isFinite(sp) ? Math.round(sp) : null, text });
        while (r.hist.length > this.keep) r.hist.shift();
        this.dirty = true;
        if (this.file && !this.saveTimer) {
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
        const text = JSON.stringify({ v: 1, rows }), tmp = this.file + (later ? '.new' : '.last');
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
    clear() { this.rows.forEach((r) => { r.hist = []; r.last = null; }); this.dirty = true; this.save(); }
    // Some providers notify only on change. Refresh just the recognized sign, at most once a second.
    // Ignore a late getter after a newer notification, a restart or a loss of availability. One read that fails or
    // comes late does not take a sign away: it is asked again soon, and the reading runs out at two seconds.
    limit(now) {
        const s = this.sign;
        if (!this.running || !s || !s.sub || !s.sub.available || s.sub.error) {
            if (s) { s.at = null; s.next = undefined; }
            return null;
        }
        const proxy = s.sub.proxy, row = s.row;
        if (proxy && typeof proxy.getValue === 'function' &&
            (s.at === null || now < s.at || now - s.at >= 1000) &&
            (s.next === undefined || now >= s.next || s.next - now > 1000)) {
            const n = row.n;
            s.request = now;
            s.next = now + 1000;
            const finish = (v) => {
                if (this.sign !== s || row.n !== n || s.request !== now || !s.sub.available) return;
                const at = this.now(), age = at - now;
                if (v === null || v === undefined || age < 0 || age > 750) {
                    if (s.at !== null && at - s.at < 2000) s.next = Math.max(at, now + 200);      // a sign shows: ask again before it runs out
                    return;
                }
                this._got(row, v);
            };
            try { Promise.resolve(proxy.getValue(s.name, 500)).then(finish, () => finish(null)); }
            catch (e) { finish(null); }
        }
        return s.at !== null && now >= s.at && now - s.at < 2000 ? s.decode(row.value) : null;
    }
    start() {
        if (this.running) return this.started || Promise.resolve();
        this.running = true; this.ready = 0;
        const gen = ++this.gen;
        this.rows.forEach((r) => { r.n = 0; r.value = undefined; r.error = ''; });
        const row = (iface, name) => this.rows.filter((r) => r.iface === iface && r.name === name)[0];
        try { this.sign = displayField(this.signals, this.targets); } catch (e) { this.sign = null; }
        if (this.sign) {
            this.sign.row = row(this.sign.iface, this.sign.name);
            this.sign.at = null;
        }
        const got = (r) => (v) => { if (this.running && this.gen === gen) this._got(r, v); };
        const one = (t) => {
            const handlers = {};
            Object.keys(t.fields || {}).forEach((name) => { handlers[name] = got(row(t.iface, name)); });
            const fail = (e) => { this.rows.forEach((r) => { if (r.iface === t.iface && !r.n) r.error = String(e && e.message || e).slice(0, 60); }); };
            return Promise.resolve().then(() => this.signals.watch(t.iface, t.instance, handlers, this.log)).then((sub) => {
                if (gen !== this.gen || !this.running) { if (sub && sub.shutdown) sub.shutdown(); return null; }
                this.subs.push(sub);
                if (this.sign && this.sign.iface === t.iface) this.sign.sub = sub;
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
        this.targets.forEach((t) => { chain = chain.then(() => (gen === this.gen && this.running ? one(t) : null)); });
        this.started = chain;
        return chain;
    }
    stop() {
        this.running = false; this.gen++; this.sign = null;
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
            wrap(head + (r.error ? '(' + r.error + ')' : show(r.value)), width, '      ').slice(0, r.name === RANK[0] ? 8 : 3).forEach((l) => out.push(l));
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
                wrap('  ' + h.at + '  ' + (h.sp === null ? '  -' : (h.sp < 10 ? '  ' : h.sp < 100 ? ' ' : '') + h.sp) + ' km/h  ' + h.text, width, '                      ').slice(0, r.name === RANK[0] ? 6 : 2).forEach((l) => out.push(l));
            });
        });
        return out;
    }
}

module.exports = { find, lines, grouped, types, typeText, wrap, show, Live, CATALOG };
