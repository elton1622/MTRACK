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
 * Read-only. find() reads one file. Live subscribes, only while its list is open, to the signals the build found on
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
    const ids = db.instanceIDs && typeof db.instanceIDs === 'object' ? db.instanceIDs : {};
    Object.keys(have).sort().forEach((iface) => {
        out.interfaces++;
        const unit = have[iface] || {}, whole = strongName(iface.split('.').pop());
        [['fields', 'field'], ['events', 'event'], ['methods', 'method']].forEach((part) => {
            namesOf(unit[part[0]]).forEach((name) => {
                const strong = whole || strongName(name);
                if (!strong && !WEAK.test(name) && !WEAK_WORD.test(name)) return;
                const f = unit[part[0]] && !Array.isArray(unit[part[0]]) ? unit[part[0]][name] : null;
                const access = f && typeof f === 'object' ? (f.getter ? 'r' : '') + (f.notifier ? 's' : '') + (f.setter ? 'w' : '') : '';
                const instances = ids[iface] && typeof ids[iface] === 'object' ? Object.keys(ids[iface]) : [];
                if (out.hits.length < MAX) out.hits.push({ iface, name, kind: part[1], access, strong, instances });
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

/** Text cut into lines of at most width characters, the later ones indented. */
function wrap(text, width, indent) {
    const out = [];
    let rest = String(text), first = true;
    while (rest.length) {
        const room = width - (first ? 0 : indent.length);
        out.push((first ? '' : indent) + rest.slice(0, room));
        rest = rest.slice(room);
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

/** A value as it came, short enough to read on a photo. */
function show(v) {
    if (v === undefined) return '(nothing yet)';
    let s;
    try { s = JSON.stringify(v, (k, x) => (Array.isArray(x) && x.length > 8 ? x.slice(0, 8).concat(['... ' + x.length + ' in all']) : x)); } catch (e) { s = String(v); }
    return s === undefined ? String(v) : s;
}

/**
 * The live values of the signals the build found. Subscribed only between start() and stop() (the list open), one
 * interface after another, as the native binding wants; a handler only keeps the newest value and counts.
 */
class Live {
    constructor(o) {
        this.signals = o.signals; this.log = o.log; this.targets = o.targets || [];
        this.rows = []; this.subs = []; this.running = false; this.ready = 0; this.gen = 0;
    }
    start() {
        if (this.running) return Promise.resolve();
        this.running = true; this.ready = 0;
        const gen = ++this.gen;
        this.rows = [];
        this.targets.forEach((t) => {
            Object.keys(t.fields || {}).forEach((name) => this.rows.push({ iface: t.iface, name, kind: 'field', n: 0, value: undefined, error: '' }));
            (t.events || []).forEach((name) => this.rows.push({ iface: t.iface, name, kind: 'event', n: 0, value: undefined, error: '' }));
        });
        const row = (iface, name) => this.rows.filter((r) => r.iface === iface && r.name === name)[0];
        const got = (r) => (v) => { r.n++; r.value = v; };
        const one = (t) => {
            const handlers = {};
            Object.keys(t.fields || {}).forEach((name) => { handlers[name] = got(row(t.iface, name)); });
            const fail = (e) => { this.rows.forEach((r) => { if (r.iface === t.iface && !r.n) r.error = String(e && e.message || e).slice(0, 60); }); };
            return Promise.resolve().then(() => this.signals.watch(t.iface, t.instance, handlers, this.log)).then((sub) => {
                if (gen !== this.gen || !this.running) { if (sub && sub.shutdown) sub.shutdown(); return null; }
                this.subs.push(sub);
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
        return chain;
    }
    stop() {
        this.running = false; this.gen++;
        this.subs.forEach((s) => { try { if (s && s.shutdown) s.shutdown(); } catch (e) { /* closing */ } });
        this.subs = [];
    }
    /** One signal a line (two where its value is long): interface.member, how many came, the newest value. */
    lines(width) {
        const out = [];
        this.rows.forEach((r) => {
            const head = r.iface.split('.').slice(-1)[0] + '.' + r.name + (r.kind === 'event' ? ' [event]' : '') + '  x' + r.n + '  ';
            wrap(head + (r.error ? '(' + r.error + ')' : show(r.value)), width, '      ').slice(0, 3).forEach((l) => out.push(l));
        });
        return out;
    }
}

module.exports = { find, lines, grouped, wrap, show, Live, CATALOG };
