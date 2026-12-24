'use strict';
/**
 * mt_cluster.js - M Track on the cluster through cluster-render (target `panel`, 1920 x 720). Node 8.
 *
 *   const out = new ClusterOut({ log, now });
 *   out.start()                 connect; assets, fonts and every layer are made hidden at once (the client
 *                               sends them when the socket opens, text once the service says it takes text)
 *   out.apply(view)             send what changed since the last view (uniforms, strings, colours, places)
 *   out.move(uniforms)          the same for a few uniforms alone (the frames between two views)
 *   out.batch(fn)               what fn sends, in one write: the service reads it whole and passes it on as one frame
 *   out.busy()                  the service is behind with reading: a frame may be left out
 *   out.setShown(on)            every layer visible or hidden in one go (cluster-render flushes a target's
 *                               changes together, so the theme appears and goes whole)
 *   out.setPreload(on)          keep the scene loaded while hidden (instant return; iDrive 7)
 *   out.sheets(scale, opts)     redraw the static art for a scale (numerals, ticks)
 *   out.watchdog(on)            re-arm the fade the KOMBI plays if the app stops (no effect if it plays none)
 *   out.testPattern(on)         the calibration pattern alone
 *   out.askSlots()              ask the service what the cluster shows: out.slots = { at, table } (mt_slots), then 'slots'
 *   out.stop()                  close: the service drops every layer and asset at once
 *   out.state()                 { link, target, holder, quarantine, layerError, errors, features, budget, layers }
 *
 * Events: 'change' whenever the state above changes, 'slots' when the service has answered, 'note' (text) for what may be
 * seen as a flicker: the panel or the connection lost, a smaller budget (Diagnostics > Car signals > Display lists them).
 */
const EventEmitter = require('events');
const C = require('./mt_config');
const F = require('./mt_fonts');
const SH = require('./mt_shaders');
const S = require('./mt_sheets');
const carArt = require('./mt_art_car');
const V = require('./mt_view');
const G = require('./mt_geom');
const Slots = require('./mt_slots');
const { mono } = require('./mt_clock');

let ClusterRender = null;
try { ClusterRender = require('./cluster_render_client').ClusterRender; } catch (e) { /* tested without it */ }

const EPS = 1e-4;
const sameNums = (a, b) => {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > EPS) return false;
    return true;
};
/**
 * Layers whose errors do not stop the theme: the text layers (a refused glyph write hides one label until its
 * string changes) and the parked test pattern (it is not the theme).
 */
const MINOR = { test: true };
V.TEXTS.forEach((t) => { MINOR[t.name] = true; });

/** The uniforms a shader declares: { name: true }. */
const declared = (src) => { const o = {}; src.replace(/^uniform\s+\w+\s+(\w+)/gm, (m, name) => { o[name] = true; return m; }); return o; };
/** Uniform type for an array uniform (u_dst, u_src, u_lines: vec4 arrays). */
const ARRAY_TYPE = { u_dst: 'vec4', u_src: 'vec4', u_lines: 'vec4' };
/** Layers that take the uniforms of another name (the background's three parts): name -> layer names. */
const PARTS = {};
V.EFFECTS.forEach((e) => { if (e.of) (PARTS[e.of] = PARTS[e.of] || []).push(e.name); });
/** The background's windows onto BMW's drawing: the test pattern outlines them where they are. */
const WINDOWS = ['u_gearWin', 'u_badgeWin', 'u_holdWin', 'u_parkWin'];

class ClusterOut extends EventEmitter {
    constructor(o) {
        super();
        this.log = o.log;
        this.now = o.now || mono;
        this.socket = o.socket || C.RENDERER.socket;
        this.Client = o.Client || ClusterRender;
        this.cr = null;
        this.reset();
    }
    reset() {
        this.link = 'off';
        this.target = 'idle'; this.holder = ''; this.targetReason = '';
        this.quarantine = '';
        this.layerError = '';
        this.effectErrors = {};  // effect layer name -> the service's reason, while it is in error
        this.refusal = '';       // an op the service refused for an effect layer, an asset or a font (until reconnect)
        this.errors = [];
        this.features = {};
        this.budget = null;
        this.layerStates = {};
        this.takes = {};         // a part of the background -> { uniform its shader declares: true }
        this.refs = {};          // name -> ref
        this.names = {};         // ref -> name
        this.bg = null;          // the background's uniforms as last given (the test pattern outlines its windows)
        this.sent = {};          // name -> { uniform: numbers } / { text, color, x }
        this.shown = false;
        this.preload = false;
        this.test = false;
        this.enabled = {};       // layer name -> allowed (shift lights off, strip, ...)
        this.aliveAnim = 0;
        this.connectAt = 0;
        this.sheetKey = '';      // the scale the bracket sheets hold (a new connection's sheets are empty)
        this.gaugeWord = null;      // the word on the fuel dial's sheet once the dials are sent
        this.textAnims = {};     // text layer -> its fade while the watchdog is armed, and when that was last armed
        this.textArmAt = {};
        this.lostAt = null;      // since when the panel is lost while M Track means to show
        this.slots = null;       // { at, table }: what the cluster showed when last asked
    }

    start() {
        if (this.cr) return;
        if (!this.Client) { this.link = 'unsupported'; this.emit('change'); return; }
        this.reset();
        const cr = this.cr = new this.Client(C.RENDERER.app, this.socket);
        this.link = 'connecting';
        this.connectAt = this.now();
        cr.on('ready', () => {
            this.link = 'ready';
            this.downLogged = false;
            this.features = { text: !!cr.texts, values: !!cr.values, preload: !!cr.preload, cutout: !!cr.cuts, backend: cr.backend, targets: cr.targets };
            if (!cr.texts) {
                // without text layers the panels and labels would be missing: never show half a theme
                this._err('hello', 'this cluster-render has no text layers: update cluster-render to 0.9.0 or newer');
                this.link = 'unsupported';
            }
            this.log.info('cluster-render ready: ' + JSON.stringify(this.features));
            this.emit('change');
        });
        cr.on('disconnected', () => {
            if (this.link === 'ready') this.emit('note', 'the connection to cluster-render was lost');
            this.link = 'connecting'; this.target = 'idle'; this.connectAt = this.now(); this.lostAt = null;
            // the client makes every layer again: their errors and refusals are judged afresh
            this.effectErrors = {}; this.refusal = ''; this._layerError();
            this.log.warn('cluster-render connection lost: reconnecting');
            this.emit('change');
        });
        cr.on('layer', (ref, state, reason) => {
            const name = this.names[ref] || String(ref);
            const was = this.layerStates[name];
            this.layerStates[name] = { state, reason: reason || '' };
            if (state === 'error') {
                if (!was || was.state !== 'error' || was.reason !== (reason || '')) this._err('layer ' + name, reason || 'refused by the renderer');
                // a text layer in error is hidden by the service until its string or style changes (a refused glyph
                // write): a missing label, never a reason to give up the theme. An effect layer in error is.
                if (!MINOR[name]) this.effectErrors[name] = reason || 'error';
            } else if (this.effectErrors[name]) {
                delete this.effectErrors[name];
                this.log.info('cluster-render: layer ' + name + ' recovered (' + state + ')');
            }
            this._layerError();
            this.emit('change');
        });
        cr.on('target', (name, state, holder, reason) => {
            if (name !== C.PANEL.target) return;
            // the panel lost and back while M Track means to show: what a flicker of the whole theme would be
            if ((this.shown || this.test) && this.target === 'shown' && state !== 'shown') { this.lostAt = this.now(); this.emit('note', 'the panel is no longer shown: ' + state + (reason ? ' (' + reason + ')' : '')); }
            else if (state === 'shown' && this.lostAt !== null) { this.emit('note', 'the panel is shown again after ' + Math.round((this.now() - this.lostAt) / 10) / 100 + ' s'); this.lostAt = null; }
            this.target = state; this.holder = holder || ''; this.targetReason = reason || '';
            this.emit('change');
        });
        cr.on('quarantine', (reason) => { this.quarantine = reason || ''; this.emit('change'); });
        cr.on('status', (text) => {
            const table = Slots.parse(text);
            if (table) { this.slots = { at: this.now(), table }; this.emit('slots'); }
        });
        cr.on('budget', (cap, max, reason) => {
            if (this.budget && this.budget.cap !== cap) this.emit('note', 'cluster-render may send ' + cap + ' of ' + max + ' kB a second' + (reason ? ' (' + reason + ')' : ''));
            this.budget = { cap, max, reason };
        });
        cr.on('refused', (op, ref, reason) => {
            const name = this.names[ref] || '';
            this._err(op + (name ? ' ' + name : ''), reason);
            if (/not supported on this car/.test(reason || '')) this.link = 'unsupported';
            // an effect layer, its sheet or a font the service would not make: the theme would be incomplete
            if ((op === 'layer' || op === 'bind' || op === 'asset' || op === 'uniform' || op === 'font') && name && !MINOR[name]) {
                this.refusal = name + ': ' + (reason || op + ' refused');
                this._layerError();
            }
            this.emit('change');
        });
        this._build();
        cr.connect();
    }

    stop() {
        if (this.cr) { try { this.cr.close(); } catch (e) { /* closing anyway */ } }
        this.cr = null;
        const errs = this.errors;
        this.reset();
        this.errors = errs;
        this.emit('change');
    }

    askSlots() { if (this.cr && this.link === 'ready') this.cr.status(); }

    /** The first effect layer in error, or a refusal: the guard's layerError (cleared when the layer recovers). */
    _layerError() {
        const k = Object.keys(this.effectErrors);
        this.layerError = this.refusal || (k.length ? k[0] + ': ' + this.effectErrors[k[0]] : '');
    }

    _err(what, reason) {
        const e = { at: this.now(), what, reason: String(reason || '') };
        this.errors.push(e);
        if (this.errors.length > 20) this.errors.shift();
        this.log.warn('cluster-render: ' + what + ': ' + e.reason);
    }

    /** Assets, fonts, the watchdog value and every layer, all hidden. */
    _build() {
        const cr = this.cr, target = C.PANEL.target;
        const add = (name, ref) => { this.refs[name] = ref; this.names[ref] = name; return ref; };
        // fonts: the two distance-field atlases (bilinear: a field must be filtered)
        const atlas = (face) => {
            const a = add('atlas:' + face.name, cr.asset({ target, format: 'r8', w: face.w, h: face.h, sampling: 'bilinear' }));
            cr.pixels(a, null, face.pixels());
            const f = add('font:' + face.name, cr.font(a, { line: face.line, glyphs: F.glyphTable(face), kerning: F.kerningTable(face), sdf: face.sdf }));
            return { asset: a, font: f };
        };
        const fn = atlas(F.num), fl = atlas(F.lbl);
        this.fontRef = { num: fn.font, lbl: fl.font };
        const panel = S.panelSheet();
        const art = add('panel', cr.asset({ target, format: 'r8', w: panel.w, h: panel.h, sampling: 'bilinear' }));
        cr.pixels(art, null, panel.data);
        // sheets (filled by sheets())
        V.EFFECTS.forEach((e) => {
            if (e.sheet) add('sheet:' + e.sheet, cr.asset({ target, format: 'r8', w: e.rect.w, h: e.rect.h * (e.shader === 'gauge' ? 2 : e.rows || 1), sampling: 'bilinear' }));
        });
        // the car ahead: a picture in colour (RGBA, straight alpha as the shaders give theirs)
        const car = add('art:car', cr.asset({ target, format: 'rgba8', w: carArt.w, h: carArt.h, sampling: 'bilinear' }));
        cr.pixels(car, null, carArt.pixels());
        // the watchdog: one shared value every layer's u_alive follows; its own value 1
        this.alive = add('value:alive', cr.value({ target, type: 'float', v: 1 }));
        const shaders = {}, source = (e) => { const k = e.shader + (e.part || ''); return shaders[k] || (shaders[k] = SH[e.shader](e.part)); };
        V.EFFECTS.forEach((e) => {
            // placed on the panel at e.place (the zoom); the shader keeps working in its design rect (u_rect)
            const r = e.rect, pl = e.place;
            const ref = add(e.name, cr.effect({ target, klass: 'content', z: e.z, x: pl.x, y: pl.y, w: pl.w, h: pl.h, visible: false, fs: source(e) }));
            cr.uniform(ref, 'u_rect', [r.x, r.y, r.w, r.h].map((v) => Math.round(v * 100) / 100));
            cr.uniform(ref, 'u_alive', [1]);
            cr.uniform(ref, 'u_bright', [1]);
            if (e.sheet) cr.bind(ref, 'u_sheet', this.refs['sheet:' + e.sheet]);
            if (e.art) cr.bind(ref, 'u_sheet', this.refs['art:' + e.art]);
            if (e.shader === 'background') cr.bind(ref, 'u_panel', art);
            if (e.of) this.takes[e.name] = declared(source(e));
            if (e.atlas) cr.bind(ref, 'u_atlas', fn.asset);
            if (this.alive) cr.link(ref, 'u_alive', this.alive);
            this.enabled[e.name] = true;
        });
        V.TEXTS.forEach((t) => {
            const r = t.place;
            const ref = add(t.name, cr.text({ target, klass: 'content', z: 30, x: r.x, y: r.y, w: r.w, h: r.h, visible: false,
                font: this.fontRef[t.face], max: t.max, align: t.align, spacing: Math.round(t.spacing * (t.place.w / t.rect.w) * 100) / 100, size: Math.round(t.psize * 100) / 100, color: [1, 1, 1, 1], text: '' }));
            if (!ref) this._err('text ' + t.name, 'the client refused the text layer');
            this.enabled[t.name] = true;
        });
    }

    /** Draws and sends the static art for a scale. */
    sheets(scale, opts) {
        if (!this.cr) return;
        const key = JSON.stringify([scale.max, scale.redline, opts && opts.numerals, scale.profile]);
        if (key === this.sheetKey) return;
        const t0 = mono();
        const l = S.bracketSheet(-1, scale, opts), r = S.bracketSheet(1, scale, opts);
        this.cr.pixels(this.refs['sheet:revL'], null, l.sheet.data);
        this.cr.pixels(this.refs['sheet:revR'], null, r.sheet.data);
        // BMW prints the fuel under the pump; M Track knows it as the engine profile (the car's, or the setting)
        const word = scale.profile === 'diesel' ? 'DIESEL' : '';
        if (this.gaugeWord !== word) {
            this.cr.pixels(this.refs['sheet:fuel'], null, S.gaugeSheet('fuel', { word }).sheet.data);
            if (this.gaugeWord === null) {
                this.cr.pixels(this.refs['sheet:oil'], null, S.gaugeSheet('oil').sheet.data);
                this.cr.pixels(this.refs['sheet:lim'], null, S.limSheet().sheet.data);
            }
            this.gaugeWord = word;
        }
        this.sheetKey = key;     // only once sent: a draw that throws is tried again next time
        this.log.info('static art drawn in ' + Math.round(mono() - t0) + ' ms (max ' + scale.max + ', numerals ' + ((opts && opts.numerals) || 'both') + ')');
    }

    /** Sends the uniforms of { layer: { name: [numbers] } } that changed. Returns the number of messages sent. */
    move(U) {
        if (!this.cr) return 0;
        let n = 0;
        Object.keys(U).forEach((of) => (PARTS[of] || [of]).forEach((layer) => {
            const ref = this.refs[layer], takes = this.takes[layer];
            if (!ref) return;
            const sent = this.sent[layer] || (this.sent[layer] = {});
            const u = U[of];
            Object.keys(u).forEach((name) => {
                // a part has its own place, and only the uniforms its shader declares
                if (takes && (name === 'u_rect' || !takes[name])) return;
                if (sameNums(sent[name], u[name])) return;
                sent[name] = u[name].slice();
                const type = ARRAY_TYPE[name];
                this.cr.uniform(ref, name, u[name], type ? { type } : undefined);
                n++;
            });
        }));
        return n;
    }
    /**
     * Runs fn and sends all it sends in one write. The service passes on what it has read as soon as it has read it:
     * written one by one, the two brackets of a frame could go to the KOMBI as two frames.
     */
    batch(fn) {
        const sock = this.cr && this.cr.sock;
        if (!sock || !sock.cork) { fn(); return; }
        sock.cork();
        try { fn(); } finally { sock.uncork(); }
    }
    busy() { return !!(this.cr && this.cr.blocked); }

    /** Sends what changed in view (mt_view.build()). Returns the number of messages sent. */
    apply(view) {
        if (!this.cr) return 0;
        const U = view.uniforms;
        let n = this.move(U), texts = false;
        // the test pattern's boxes follow the windows
        this.bg = U.bg;
        if (this.refs.test && U.bg) n += this._testWindows(U.bg);
        const T = view.texts;
        V.TEXTS.forEach((spec) => {
            const want = T[spec.name];
            const ref = this.refs[spec.name];
            if (!want || !ref) return;
            const sent = this.sent[spec.name] || (this.sent[spec.name] = {});
            const text = F.covers(F[spec.face], want.text) ? want.text : String(want.text).replace(/[^\x20-\x7e\u00b0\u00b7\u00d7]/g, '?');
            if (sent.text !== text) { if (!sent.text !== !text) texts = true; this.cr.setText(ref, text); sent.text = text; n++; }
            if (!sameNums(sent.color, want.color)) {
                this.cr.textStyle(ref, { color: want.color.map((c) => Math.round(c * 1000) / 1000) });
                sent.color = want.color.slice(); n++;
                if (this.textAnims[spec.name]) { this._armText(spec.name); n++; }   // the fade carries the colour
            }
            // a size factor (a long string made to fit): the size and spacing, and the layer lower so the baseline stays
            // (mid: so the middle of the figures stays, in a sign)
            const scale = typeof want.scale === 'number' ? want.scale : 1;
            if ((sent.scale === undefined ? 1 : sent.scale) !== scale) {
                const k = spec.psize / spec.rect.size;
                this.cr.textStyle(ref, { size: Math.round(spec.psize * scale * 100) / 100, spacing: Math.round(spec.spacing * k * scale * 100) / 100 });
                this.cr.set(ref, { y: spec.place.y + Math.round((1 - scale) * (spec.baseline - (want.mid ? spec.cap / 2 : 0) - spec.rect.y) * k) });
                sent.scale = scale; n += 2;
            }
            // in motion (the sign): about its figures' middle, by the layer's own scale: no glyph is written anew
            const grow = typeof want.grow === 'number' ? want.grow : 1;
            if ((sent.grow === undefined ? 1 : sent.grow) !== grow) {
                const k = spec.psize / spec.rect.size, y = Math.round((1 - scale) * (spec.baseline - spec.cap / 2 - spec.rect.y) * k);
                this.cr.set(ref, { sx: grow, sy: grow, px: spec.place.w / 2, py: Math.round((spec.baseline - spec.cap / 2 - spec.rect.y) * k) - y });
                sent.grow = grow; n++;
            }
            if (typeof want.x === 'number' && sent.x !== want.x) {
                // want.x is a design x: through the text's zoom onto the panel, against its placed width
                const w = spec.place.w, X = G.toPanel(G.zoomOf(spec.zoom), want.x, 0)[0];
                const x = spec.align === 'right' ? X - w : spec.align === 'center' ? X - w / 2 : X;
                this.cr.set(ref, { x: Math.round(x) });
                sent.x = want.x; n++;
            }
        });
        // which layers may show at all (shift lights off, BMW's strip)
        const en = Object.assign({}, this.enabled);
        en.shift = view.show.shift !== false;
        en.lim = view.show.lim === true;
        en.acc = view.show.acc === true;
        en.centre = view.show.centre !== false;          // BMW's door picture has the middle
        V.STRIP_TEXTS.forEach((k) => { en[k] = view.show.strip !== false; });
        let changed = false;
        Object.keys(en).forEach((k) => { if (this.enabled[k] !== en[k]) { this.enabled[k] = en[k]; changed = true; } });
        if (changed) this._visibility();
        if (changed || texts) this._armChanged();
        return n;
    }

    _visibility() {
        if (!this.cr) return;
        V.EFFECTS.concat(V.TEXTS).forEach((l) => {
            const ref = this.refs[l.name];
            if (!ref) return;
            const vis = this.shown && !this.test && this.enabled[l.name] !== false;
            const key = 'vis:' + l.name;
            if (this.sent[key] === vis) return;
            this.sent[key] = vis;
            this.cr.set(ref, { visible: vis });
        });
        if (this.refs.test) {
            const vis = this.test;
            if (this.sent['vis:test'] !== vis) { this.sent['vis:test'] = vis; this.cr.set(this.refs.test, { visible: vis }); }
        }
    }

    setShown(on) {
        if (!this.cr || this.shown === !!on) return;
        this.shown = !!on;
        this._visibility();
        if (!on) this.watchdog(false);
        this.log.info(on ? 'theme shown' : 'theme hidden');
    }

    setPreload(on) {
        if (!this.cr || this.preload === !!on || !this.refs.bgC) return;
        this.preload = !!on;
        this.cr.set(this.refs.bgC, { preload: this.preload });
    }

    /**
     * The watchdog: while shown, every TIMING.watchdogArmMs the app restarts an animation of the shared value
     * that holds 1 for watchdogHoldMs and then fades to 0. If the app hangs, a KOMBI that plays renderer
     * animations fades the theme out and BMW's cluster shows. A KOMBI that plays none keeps the own value 1
     * (seen on a G01): then only the connection closing (crash, exit) removes the theme, at once.
     * Text layers cannot follow the shared value: the colour of each one that shows something gets a fade of its own,
     * re-armed every textArmMs, a few at a time, the oldest first (the KOMBI makes every one of them anew): also after
     * all were armed at once (at the start, a new colour for the night, the app held up). One whose fade is near comes
     * at once, however many they are.
     */
    watchdog(arm) {
        if (!this.cr || !this.alive || !this.features.values) return;
        const T = C.TIMING;
        if (arm) {
            this.aliveAnim = this.cr.animate(this.alive, { property: 'value', anim: this.aliveAnim || undefined,
                keys: '0:1 ' + T.watchdogHoldMs + ':1 ' + (T.watchdogHoldMs + T.watchdogFadeMs) + ':0' });
            const now = this.now(), age = (t) => (this.textArmAt[t.name] === undefined ? Infinity : now - this.textArmAt[t.name]);
            const due = V.TEXTS.filter((t) => this._textUp(t.name) && !(age(t) < T.textArmMs)).map((t, i) => ({ t, i, age: age(t) }));
            due.sort((a, b) => (a.age === b.age ? a.i - b.i : b.age - a.age));
            due.forEach((x, n) => { if (n < T.textsAtOnce || x.age >= T.textHoldMs - 2 * T.watchdogArmMs) this._armText(x.t.name); });
        } else {
            if (this.aliveAnim) { this.cr.stop(this.alive, this.aliveAnim); this.aliveAnim = 0; }
            Object.keys(this.textAnims).forEach((name) => { if (this.textAnims[name]) this.cr.stop(this.refs[name], this.textAnims[name]); });
            this.textAnims = {};
            this.textArmAt = {};
        }
    }
    /** Whether a text layer shows anything. */
    _textUp(name) { return this.enabled[name] !== false && !!(this.sent[name] && this.sent[name].text); }
    /** Texts that came or went while the watchdog is armed: a fade for each new one, none left on one that is empty or hidden. */
    _armChanged() {
        if (!this.aliveAnim) return;
        V.TEXTS.forEach((t) => {
            const up = this._textUp(t.name), a = this.textAnims[t.name];
            if (up && !a) this._armText(t.name);
            else if (!up && a) { this.cr.stop(this.refs[t.name], a); delete this.textAnims[t.name]; delete this.textArmAt[t.name]; }
        });
    }
    /**
     * One text layer's fade: its colour held for textHoldMs, then to transparent (the KOMBI plays it, if it plays
     * any). The keys go into the text shader's u_color as they are, and that colour is premultiplied (the service
     * premultiplies only a text message's colour): so the keys are premultiplied, and transparent is 0,0,0,0 (a
     * colour with alpha 0 alone would be drawn added on top, at full strength).
     */
    _armText(name) {
        const ref = this.refs[name], sent = this.sent[name];
        if (!ref || !sent || !sent.color) return;
        const T = C.TIMING, a = sent.color[3];
        const on = [sent.color[0] * a, sent.color[1] * a, sent.color[2] * a, a].map((x) => Math.round(x * 1000) / 1000).join(',');
        const off = '0,0,0,0';
        this.textArmAt[name] = this.now();
        this.textAnims[name] = this.cr.animate(ref, { property: 'uniform', name: 'u_color', anim: this.textAnims[name] || undefined,
            keys: '0:' + on + ' ' + T.textHoldMs + ':' + on + ' ' + (T.textHoldMs + T.watchdogFadeMs) + ':' + off });
    }

    /** The calibration pattern on its own, over the whole panel (made on first use). */
    testPattern(on) {
        if (!this.cr) return;
        if (on && !this.refs.test) {
            const ref = this.cr.effect({ target: C.PANEL.target, klass: 'content', z: 900, x: 0, y: 0, w: C.PANEL.w, h: C.PANEL.h, visible: false, fs: SH.testPattern() });
            this.refs.test = ref; this.names[ref] = 'test';
            this.cr.uniform(ref, 'u_rect', [0, 0, C.PANEL.w, C.PANEL.h]);
            this.cr.uniform(ref, 'u_alive', [1]);
            if (this.alive) this.cr.link(ref, 'u_alive', this.alive);        // it goes with the watchdog like the theme
            this.cr.uniform(ref, 'u_bright', [1]);
            WINDOWS.forEach((w) => this.cr.uniform(ref, w, [0, 0, 0, 0]));
            this.sent.test = {};
            if (this.bg) this._testWindows(this.bg);
        }
        this.test = !!on;
        this._visibility();
    }
    /** The background's windows (as sent to it) onto the test pattern. */
    _testWindows(bg) {
        const ref = this.refs.test, sent = this.sent.test || (this.sent.test = {});
        let n = 0;
        WINDOWS.forEach((w) => {
            if (!bg[w] || sameNums(sent[w], bg[w])) return;
            sent[w] = bg[w].slice();
            this.cr.uniform(ref, w, bg[w]);
            n++;
        });
        return n;
    }

    state() {
        // no service after 10 s (cluster-render not installed, or not starting): say so rather than "connecting"
        if (this.link === 'connecting' && this.now() - this.connectAt > 10000) {
            if (!this.downLogged) { this.downLogged = true; this.log.warn('cluster-render does not answer on ' + this.socket + ': is it installed?'); }
            return Object.assign(this._state(), { link: 'down' });
        }
        return this._state();
    }
    _state() {
        const counts = {};
        Object.keys(this.layerStates).forEach((k) => { const s = this.layerStates[k].state; counts[s] = (counts[s] || 0) + 1; });
        return {
            link: this.link, target: this.target, holder: this.holder, targetReason: this.targetReason,
            quarantine: this.quarantine, layerError: this.layerError, errors: this.errors.slice(-6),
            features: this.features, budget: this.budget, layers: counts, shown: this.shown, preload: this.preload,
            refs: Object.keys(this.refs).length,
        };
    }
}

module.exports = { ClusterOut };
