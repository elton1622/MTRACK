'use strict';
/**
 * mt_page.js - M Track's centre-screen app: Home, Preview, Appearance, RPM, Shift lights, BC widgets, Driving
 * modes, Diagnostics, About. Drawn on the MGU App Kit's canvas screen (1600 x 520 logical px). With the kit's
 * GPU renderer every element registered with cv.target() takes a tap on the touchscreen and the iDrive
 * controller's turn and press, in drawing order (the rail first, then the page). Without it the same picture
 * goes to the HMI as an image and the kit's own settings list (the bar's "All settings") does the rest.
 * What opens over a page (a setting's values, Diagnostics > Car signals) is a sheet of the kit, which has the controller
 * while it is open: pushed left it closes, and the page's own place is still the one the controller was on.
 * Node 8. Every handler runs inside the engine's error guard.
 */
const G = require('./kit/gauges');
const themes = require('./kit/themes');
const { Recorder } = require('./kit/record');
const C = require('./mt_config');
const M = require('./mt_modes');
const Gd = require('./mt_guard');
const Pv = require('./mt_preview');
const Probe = require('./mt_probe');
const { mono } = require('./mt_clock');
let Targets = [];
try { Targets = require('./mt_probe_targets'); if (!Array.isArray(Targets)) Targets = []; } catch (e) { Targets = []; }
const short = (name) => String(name).replace(/^de\.bmw\./, '');
/**
 * How the build on the head unit settled the car's signals (tools/build_app.py), for a photo: how its trial against
 * BMW's interface generator went and what it added (head), and each signal left out with the generator's own reason
 * (left: after the list, so the first photo shows what matters).
 */
function buildLines(t, width) {
    const out = ['# Build: ' + (t.trial || 'not built on a head unit, so nothing was tried or added')];
    const n = t.reduce((a, x) => a + Object.keys(x.fields || {}).length + (x.events || []).length, 0);
    const added = (Array.isArray(t.added) ? t.added.map(short) : []).concat(n ? [n + ' speed-limit signals in ' + t.length + ' interfaces'] : []);
    if (t.trial) out.push('# Added: ' + (added.length ? added.join(', ') : 'nothing'));
    const left = [];
    (Array.isArray(t.rejected) ? t.rejected : []).forEach((r) => {
        const why = String(r.why).replace(/^(Error: )?\w+::\w+\(\) Failed due to (Error: )?/, '');
        Probe.wrap('! left out: ' + short(r.what) + ' - ' + why, width, '      ').forEach((l) => left.push(l));
    });
    return { head: out, left };
}

const W = 1600, H = 520;
const COL = {
    bg: '#050507', top: '#0e0c0a', text: '#eef0f4', dim: '#8d929c', faint: '#5c616b', line: '#ffffff14',
    card0: '#14161b', card1: '#0c0d11', edge: '#23262e', accent: '#f0a024', accentHi: '#ffc56b', red: '#ff3b30', green: '#4cd38a',
    pill: '#1d2027', pillOn: '#3a2a10',
};
const RAIL = { x: 16, y: 52, w: 244, h: 44, gap: 4 };
const CX = 284, CR = 1584;
/** Characters a line of the Car signals lists has room for (14 px, in capitals too). */
const CH = 180;
const TABS = [
    ['home', 'Home'], ['preview', 'Theme preview'], ['look', 'Appearance'], ['rpm', 'RPM'], ['shift', 'Shift lights'],
    ['bc', 'BC widgets'], ['modes', 'Driving modes'], ['diag', 'Diagnostics'], ['about', 'About'],
];
const LOOK_KEYS = ['palette', 'brightness', 'nightDim', 'nightLevel', 'blackLevel', 'revFill', 'frameRate', 'revFeel', 'scaleLabels', 'modeTag', 'speed2', 'speedCal', 'strip', 'gearWindowX', 'carBadge', 'badgeWindowX', 'badgeWindowY', 'carHold', 'carSign', 'limSymbol', 'accLook', 'carLim', 'clock24', 'tankLitres'];
const RPM_KEYS = ['engineProfile', 'rpmMax', 'redline', 'warnBand', 'coldEngine', 'coldLimit', 'coldWarmC'];
const SHIFT_KEYS = ['shiftLights', 'shiftStart', 'shiftPoint', 'shiftFlash', 'gearFlash', 'shiftStyle', 'shiftLead'];
const BC_KEYS = ['bcMode', 'bcPeekSec', 'bcPage_setup', 'bcPage_trip', 'bcPage_range', 'bcPage_dist', 'bcPage_temps', 'leftBlock', 'leftTop', 'leftBottom', 'rightTop', 'rightBottom'];
const MODE_KEYS = ['followMode', 'modeEcoPro', 'modeComfort', 'modeComfortPlus', 'modeSport', 'modeSportInd', 'modeSportPlus', 'modeAdaptive', 'modeFallback', 'fixedTheme'];
const SAFETY_KEYS = ['enabled', 'autoStart', 'ccGuard', 'doorView', 'doorSec', 'coldBar', 'speedTimeout', 'watchdog', 'preload'];

// the kit's own chrome (header tabs, the settings list) in M Track's amber
Object.assign(themes.THEMES.m_tricolour, { sel: COL.accent, selText: '#ffffff', accent2: COL.accentHi, bg: COL.bg });

class Page {
    constructor(ctx, eng) {
        this.ctx = ctx; this.eng = eng;
        this.tab = 'home';
        this.box = null;           // the sheet open over the page
        this.overlay = null;       // { mode, page, title, lines }: what it lists (Diagnostics > Car signals)
        this.note = '';
        this.noteAt = 0;
        this.closedAt = -1e9;      // when a box closed last
        this.g = eng && eng.guard ? eng.guard.guard : (n, fn) => fn;
    }
    start() {
        const ctx = this.ctx;
        this.loop = ctx.loop('MAIN', 8, () => this.g('page draw', () => this.render())());
        if (this.eng) this.eng.on('status', () => this.kick());
        if (ctx.settings.onChange) ctx.settings.onChange(() => this.kick());
        if (ctx.onLayout) ctx.onLayout(() => this.kick());
    }
    /** The engine, started only now ("Start with the car" off: with the first look at the app, main.js). */
    attach(eng) {
        if (!eng || this.eng) return;
        this.eng = eng;
        if (eng.guard) this.g = eng.guard.guard;
        eng.on('status', () => this.kick());
        this.kick();
    }
    kick() { if (this.loop && this.loop.kick) this.loop.kick(); }
    goTab(id) { if (TABS.some((t) => t[0] === id)) { this.closeBox(); this.tab = id; this.kick(); } }
    get(k) { return this.ctx.settings.get(k); }
    set(k, v) { this.ctx.settings.set(k, v); this.kick(); }
    flash(msg) { this.note = msg; this.noteAt = mono(); this.kick(); }
    item(k) { return this.ctx.settings.item ? this.ctx.settings.item(k) : null; }
    display(k) { return this.ctx.settings.display ? this.ctx.settings.display(k) : String(this.get(k)); }
    /** The version in app.json (the kit hands the manifest over as ctx.spec). */
    version() { return (this.ctx.spec && this.ctx.spec.version) || ''; }

    /* ---------------- drawing ---------------- */
    render() {
        const ctx = this.ctx, d = ctx.display;
        // a sheet is over the page (ours or the kit's settings) and draws itself: no need for the page's own frames
        if (d && d.sheet && d.canSheet && d.canSheet()) return null;
        const cv = ctx.canvas(W, H), st = this.eng ? this.eng.status() : null;
        const badges = [];
        if (st && st.demo) badges.push({ text: 'DEMO', color: COL.accent });
        badges.push(st && st.showing ? { text: 'M TRACK ON THE CLUSTER', color: COL.green } : { text: 'BMW CLUSTER', color: COL.dim });
        this.draw(cv, st, badges);
        return ctx.ui.image('MAIN_GFX', cv);
    }
    /** The page: its header with the badges (a sheet has the kit's), the rail, the tab shown and a note. */
    draw(cv, st, badges) {
        const bottom = G.pageBottom(cv);
        cv.clear(COL.bg);
        cv.gradientRect(0, 0, W, bottom + 8, [[0, COL.top], [0.5, '#070708'], [1, COL.bg]]);
        if (badges) G.frame(cv, this.ctx.theme(), [], -1, badges);
        this.rail(cv, bottom, st);
        const body = this[this.tab + 'Tab'];
        if (body) body.call(this, cv, bottom, st);
        if (this.note && mono() - this.noteAt < 3500) {
            const w = cv.textWidth(this.note, 17, { literal: true }) + 48;
            cv.roundRect((W - w) / 2, bottom - 54, w, 40, 20, '#2a2418');
            cv.text(this.note, W / 2, bottom - 27, 17, COL.accentHi, { align: 'center', literal: true });
        }
    }
    /** Something to press on the page. The second tap of a double tap that chose a value in a box is not for what was under it. */
    target(cv, x, y, w, h, run, key, r) { cv.target(x, y, w, h, () => { if (mono() - this.closedAt >= 300) run(); }, key, r); }
    /** Text at `size` px where it has the room (w), else smaller, down to 12 px, and only then cut. */
    fit(cv, s, x, y, w, size, color, opts) {
        const o = Object.assign({ literal: true }, opts);
        let t = String(s), z = size;
        while (z > 12 && cv.textWidth(t, z, o) > w) z--;
        if (cv.textWidth(t, z, o) > w) {
            while (t.length > 1 && cv.textWidth(t + '...', z, o) > w) t = t.slice(0, -1);
            t += '...';
        }
        cv.text(t, x, y, z, color, o);
    }

    /**
     * Opens a box over the page, as a sheet of the kit (kit/sheet.js): it has the taps and the controller until it closes.
     * draw(cv, bottom) draws it and returns { box: [x, y, w, h], places: [{ x, y, w, h, r, act }], at }: what can be pressed
     * (act() -> 'close' closes the box) and which of them the controller is on first. Turned, the controller goes through
     * them; pushed left, or with a tap beside it, the box closes. false: the kit does not run the screen now.
     */
    openBox(draw, onClose) {
        const page = this, d = this.ctx.display, g = this.g;
        if (!this.ctx.sheet) return false;
        const box = {
            at: null, places: [], behind: null, size: '',
            controller: !!(d && d.focusKey),               // it was used to open the box: show from the start where it is
            draw(cv) {
                const bottom = G.pageBottom(cv);
                // the page as it was when the box opened, drawn once: the kit draws a sheet 30 times a second
                const size = cv.textScale + ' ' + cv.extra;
                if (box.size !== size) {
                    box.size = size;
                    box.behind = new Recorder(W, H, { textScale: cv.textScale });
                    box.behind.extra = cv.extra;
                    page.draw(box.behind, page.eng ? page.eng.status() : null);
                }
                cv.append(box.behind);
                cv.fillRect(0, 36, W, bottom - 28, '#000000b8');
                const out = draw.call(page, cv, bottom), b = out.box;
                box.places = out.places;
                if (box.at === null) box.at = out.at || 0;
                box.at = Math.max(0, Math.min(box.places.length - 1, box.at));
                const p = box.controller ? box.places[box.at] : null;
                if (p) cv.strokeRoundRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6, (p.r || 8) + 3, 3, COL.accent);
                return box.places.map((q, i) => Object.assign({}, q, { act: () => { box.at = i; return q.act(); } }))
                    .concat([{ x: b[0], y: b[1], w: b[2], h: b[3], act: () => null }, { x: 0, y: 36, w: W, h: bottom, act: () => 'close' }]);
            },
            move(n) {
                if (!box.controller) { box.controller = true; return; }
                box.at = Math.max(0, Math.min(box.places.length - 1, (box.at || 0) + n));
            },
            press() { box.controller = true; const p = box.places[box.at || 0]; return p ? p.act() : null; },
            back() { return 'close'; },
            top() { return !box.at; },
            onClose() { page.closedAt = mono(); if (page.box === box) page.box = null; if (onClose) onClose(); page.kick(); },
        };
        ['draw', 'press'].forEach((k) => { const fn = box[k]; box[k] = g('page ' + k, fn); });
        if (!this.ctx.sheet(box)) return false;
        this.box = box;
        return true;
    }
    closeBox() {
        const d = this.ctx.display;
        if (this.box && d && d.sheet === this.box) d.closeSheet();
        this.box = null;
    }

    rail(cv, bottom, st) {
        cv.fillRect(RAIL.x + RAIL.w + 11, 52, 1, bottom - 58, COL.line);
        TABS.forEach((tb, i) => {
            const x = RAIL.x, y = RAIL.y + i * (RAIL.h + RAIL.gap), w = RAIL.w, h = RAIL.h, sel = tb[0] === this.tab;
            if (sel) {
                cv.card(x, y, w, h, 10, [[0, '#2a1f0e'], [1, '#15110b']]);
                cv.strokeRoundRect(x, y, w, h, 10, 1, '#f0a02455');
                cv.roundRect(x, y + 10, 4, h - 20, 2, COL.accent);
            }
            cv.text(tb[1], x + 20, y + 29, 19, sel ? '#ffffff' : COL.text, { font: sel ? 'bold' : 'label', literal: true });
            const v = this.railValue(tb[0], st);
            if (v) cv.text(v, x + w - 14, y + 28, 14, sel ? COL.accentHi : COL.faint, { align: 'right', literal: true });
            this.target(cv, x, y, w, h, () => { this.tab = tb[0]; this.kick(); }, 'tab:' + tb[0], 10);
        });
    }
    railValue(id, st) {
        if (!st) return '';
        if (id === 'home') return this.get('enabled') === false ? 'Off' : st.showing ? 'On' : 'Ready';
        if (id === 'rpm') return st.scale ? (st.scale.max / 1000) + 'k \u00b7 ' + (st.scale.profile === 'petrol' ? 'petrol' : 'diesel') : '';
        if (id === 'shift') return this.get('shiftLights') === false ? 'Off' : (st.scale ? st.scale.shiftPoint + '' : '');
        if (id === 'bc') return { mtrack: 'Panel', peek: 'Peek', off: 'Off' }[this.get('bcMode')] || '';
        if (id === 'modes') return st.mode ? M.LABEL[st.mode] : 'no signal';
        if (id === 'diag') return st.errors ? st.errors + ' err' : (st.renderer && st.renderer.link === 'ready' ? 'OK' : '');
        if (id === 'about') return this.version();
        return '';
    }

    card(cv, x, y, w, h) {
        cv.card(x, y, w, h, 12, [[0, COL.card0], [1, COL.card1]]);
        cv.strokeRoundRect(x, y, w, h, 12, 1, COL.edge);
    }
    title(cv, x, y, s) { cv.text(s.toUpperCase(), x, y, 14, COL.faint, { font: 'bold', spacing: 2, literal: true }); }

    button(cv, x, y, w, h, text, run, key, kind) {
        this.pill(cv, x, y, w, h, text, kind);
        this.target(cv, x, y, w, h, this.g('button ' + key, () => { run(); this.kick(); }), 'btn:' + key, h / 2);
    }
    pill(cv, x, y, w, h, text, kind) {
        const prim = kind === 'primary', warn = kind === 'warn';
        cv.roundRect(x, y, w, h, h / 2, prim ? COL.accent : warn ? '#3a1714' : COL.pill);
        if (!prim) cv.strokeRoundRect(x, y, w, h, h / 2, 1, warn ? '#ff3b3055' : COL.edge);
        cv.text(text, x + w / 2, y + h / 2 + 6, 17, prim ? '#1a1206' : warn ? '#ff8a80' : COL.text, { align: 'center', font: 'bold', literal: true });
    }

    /** One setting (h px tall): its label, and a toggle (bool) or its value with a chevron (opens the picker). */
    row(cv, x, y, w, key, h) {
        const it = this.item(key);
        if (!it) return;
        h = h || 48;
        const base = y + Math.round(h / 2) + 6;
        cv.roundRect(x, y, w, h, 10, '#ffffff06');
        cv.text(it.label, x + 18, base, 17, COL.text, { literal: true });
        if (it.type === 'bool') {
            const on = this.get(key) === true;
            const sx = x + w - 70, sy = y + Math.round((h - 24) / 2);
            cv.roundRect(sx, sy, 52, 24, 12, on ? COL.accent : '#2a2d35');
            cv.circle(on ? sx + 40 : sx + 12, sy + 12, 9, on ? '#1a1206' : '#9aa0aa');
            this.target(cv, x, y, w, h, this.g('toggle ' + key, () => this.set(key, !on)), 'set:' + key, 10);
        } else {
            const v = this.display(key);
            cv.text(v, x + w - 40, base, 16, COL.accentHi, { align: 'right', literal: true });
            cv.text('>', x + w - 22, base, 18, COL.dim, { align: 'center', literal: true });
            this.target(cv, x, y, w, h, this.g('pick ' + key, () => { this.pick(key); }), 'set:' + key, 10);
        }
    }
    /** Settings in columns; the rows close up (to 30 px) so that every one of them has its place, also with no room below the page. */
    rows(cv, keys, x, y, colW, cols, bottom) {
        const per = Math.ceil(keys.length / cols);
        const pitch = Math.max(34, Math.min(52, Math.floor((bottom - y + 4) / per))), h = pitch - 4;
        keys.forEach((k, i) => {
            const c = Math.floor(i / per), r = i % per;
            const yy = y + r * pitch;
            if (yy + h <= bottom) this.row(cv, x + c * (colW + 16), yy, colW, k, h);
        });
    }

    /** The values of a setting, to choose one. */
    pick(key) {
        const it = this.item(key);
        if (!it) return false;
        const opts = it.type === 'choice' ? it.options.map((o) => [o[0], o[1]])
            : (it.steps || []).map((s) => [s, (it.labels && it.labels[String(s)] !== undefined) ? it.labels[String(s)] : s + (it.unit ? ' ' + it.unit : '')]);
        const cols = opts.length > 7 ? 2 : 1, per = Math.ceil(opts.length / cols);
        const rowH = 42, w = cols * 360 + (cols - 1) * 12 + 40, h = per * rowH + 92;
        return this.openBox((cv, bottom) => {
            const x = (W - w) / 2, y = Math.max(44, (bottom - h) / 2 + 10);
            this.card(cv, x, y, w, h);
            cv.text(it.label, x + 22, y + 36, 19, '#ffffff', { font: 'bold', literal: true });
            const cur = this.get(key);
            const places = opts.map((o, i) => {
                const c = Math.floor(i / per), r = i % per;
                const ox = x + 20 + c * 372, oy = y + 56 + r * rowH, sel = o[0] === cur;
                cv.roundRect(ox, oy, 360, rowH - 6, 8, sel ? '#3a2a10' : '#ffffff08');
                cv.text(String(o[1]), ox + 16, oy + 25, 16, sel ? COL.accentHi : COL.text, { literal: true });
                if (sel) cv.circle(ox + 340, oy + 18, 6, COL.accent);
                return { x: ox, y: oy, w: 360, h: rowH - 6, r: 8, act: this.g('choose', () => { this.set(key, o[0]); return 'close'; }) };
            });
            return { box: [x, y, w, h], places, at: Math.max(0, opts.findIndex((o) => o[0] === cur)) };
        });
    }

    /**
     * Diagnostics > Car signals, over the page. Three lists, a page at a time, each made to be photographed:
     *   live      the newest value of each speed-limit and limiter signal the build found on this head unit
     *   history   each of those signals' changes since they were first read, with the time and the car's speed then
     *             (recorded in the background, mt_probe.Live: after a drive past a few signs it tells how the car
     *             says a limit)
     *   limiter   everything that may say whether the limiter is on, for a car on which LIM ASSIST is not shown: the values,
     *             what changed and when, and every such name in the head unit's interface list
     *   display   what BMW's cluster shows, slot by slot (cluster-render), what changed there and when, with the doors
     *   types     how the car says each of them: the members of every related signal and the names of its values,
     *             from the head unit's interface list (no drive needed)
     *   names     every related name in the head unit's own interface list, with its full interface name
     * All read only.
     */
    drawOverlay(cv, bottom) {
        const o = this.overlay, x = 40, y = 44, w = W - 80, h = bottom - 52, now = mono();
        const live = this.live();
        this.card(cv, x, y, w, h);
        let lines, title;
        const none = ['This build reads none of the car\'s speed-limit signals (see the Build lines above).', 'Photograph the Names list instead.'];
        const off = this.eng && this.eng.probeOff ? ['! ' + this.eng.probeOff] : [];
        // what M Track's own sign and LIM ASSIST say now and why, and which of the sources this car has at all
        const about = (assistants) => {
            const s = live.limit(live.now()), l = live.limiter(live.now()), a = live.cruise(live.now());
            return (assistants ? [] : ['# M Track\'s sign: ' + (s.limit ? s.limit + ' km/h, ' + s.why + (s.warn ? ', with BMW\'s speed warning' : '') : 'BMW\'s own instead - ' + s.why)]).concat([
                '# M Track\'s LIM ASSIST: ' + (l.known ? (l.assist ? 'LIM ASSIST ' : 'LIM ') + ['off', 'standby (white)', 'active (green)'][l.state] + (l.state ? l.set ? ', set to ' + l.set : ', no set speed' : '') + ', from ' : 'not shown - ') + l.why,
                '# M Track\'s cruise control: ' + (a.known ? ['off', 'on, not holding (white)', 'active (green)'][a.state] + (a.state ? (a.car ? ', a car ahead' : ', no car ahead') + (a.bars ? ', distance ' + a.bars : ', distance not known') : '')
                    + ', from ' : 'not shown - ') + a.why, live.accLast && !a.state ? '# ... while it was on last: ' + live.accLast : '']).filter(Boolean)
                .reduce((all, l) => all.concat(Probe.wrap(l, CH, '#     ')), []).concat(assistants ? [] : live.providers(CH));
        };
        // the lists of what comes from the car: made anew four times a second, not with each frame
        const fresh = (make) => { if (!o.lines || now - o.at >= 250) { o.at = now; o.lines = make(); } return o.lines; };
        if (o.mode === 'live') {
            const n = live.targets.length;
            title = 'Car signals, live values' + (live.running && live.ready < n ? ' (reading ' + live.ready + ' of ' + n + ' interfaces)' : '');
            lines = n ? fresh(() => off.concat(about(), live.lines(CH))) : none;
        } else if (o.mode === 'history') {
            title = 'Car signals, history (each change, with the time and the car\'s speed)';
            lines = !live.targets.length ? none : fresh(() => {
                const hl = live.history(CH);
                return off.concat(about(), hl.length ? hl : ['Nothing recorded yet. Drive past a few speed-limit signs, then photograph this list while parked.']);
            });
        } else if (o.mode === 'limiter') {
            // read again while its first page is open; the later pages stay as they were then, to be photographed one by one
            if (!o.lines || (o.page === 0 && now - o.at >= 1000)) {
                o.at = now;
                o.lines = off.concat(about(true), [live.limiter(live.now()).known ? '# If M Track\'s symbol differs from BMW\'s own, photograph every page of this list while parked.'
                    : '# Switch the limiter on, set a speed and switch it off again: what changes is kept below. Then, parked, photograph every page of this list.'], live.limiterLines(CH), live.limiterNames(this.names(), CH));
            }
            title = 'Car signals, what may say the limiter\'s state';
            lines = o.lines;
        } else if (o.mode === 'display') {
            // (its later pages stay as they were, as above)
            if (!o.lines || (o.page === 0 && now - o.at >= 500)) { o.at = now; o.lines = this.eng && this.eng.slotLines ? this.eng.slotLines() : ['The engine did not start.']; }
            title = 'What BMW\'s cluster shows (its slots)';
            lines = o.lines;
        } else {
            title = o.title;
            lines = o.lines;
        }
        const build = buildLines(Targets, CH);
        if (o.mode !== 'display') lines = build.head.concat(lines, build.left);
        const per = Math.max(4, Math.floor((h - 122) / 20)), pages = Math.max(1, Math.ceil(lines.length / per));
        if (o.page >= pages) o.page = 0;
        cv.text(title + '   \u00b7   page ' + (o.page + 1) + ' of ' + pages, x + 22, y + 32, 18, '#ffffff', { font: 'bold', literal: true });
        lines.slice(o.page * per, (o.page + 1) * per).forEach((l, i) => {
            this.fit(cv, l, x + 22, y + 60 + i * 20, w - 44, 14, l[0] === '>' ? COL.accentHi : l[0] === '#' ? COL.green : l[0] === '!' ? COL.accent : COL.text);
        });
        const by = y + h - 54, places = [];
        let bx = x + 22;
        const button = (px, pw, text, run, kind) => {
            this.pill(cv, px, by, pw, 42, text, kind);
            places.push({ x: px, y: by, w: pw, h: 42, r: 21, act: this.g('button ' + text, run) });
        };
        [['live', 'Live values', 150], ['history', 'History', 120], ['limiter', 'Limiter', 110], ['display', 'Display', 110], ['types', 'Types', 100], ['names', 'Names', 110]].forEach((m) => {
            button(bx, m[2], m[1], () => { this.carSignals(m[0]); return null; }, o.mode === m[0] ? 'primary' : '');
            bx += m[2] + 10;
        });
        button(bx, 140, 'Next page', () => { o.page = (o.page + 1) % pages; return null; }, '');
        button(bx + 150, 110, 'Close', () => 'close', '');
        cv.text('Photograph every page. Read only.', bx + 280, by + 27, 14, COL.faint, { literal: true });
        return { box: [x, y, w, h], places, at: 6 };
    }
    /** Shows a list: in the box that is open already, or in one of its own. */
    list(o) {
        this.overlay = o;
        if (!this.box && !this.openBox(this.drawOverlay, () => { this.overlay = null; })) this.overlay = null;
        this.kick();
    }
    /** What the head unit's interface list has about them: read at the first need and kept (it does not change while the app runs). */
    names() {
        if (this.found) return this.found;
        const sig = this.ctx.signals, log = this.ctx.log;
        const res = Probe.survey(CH, sig && typeof sig.loadConfig === 'function' ? sig.loadConfig : null);
        if (!res.ok) { if (log) log.warn('car signals: ' + res.error); return res; }
        if (log) {
            log.info('car signals: ' + res.count + ' in ' + res.interfaces + ' interfaces');
            res.names.forEach((l) => log.info('car signal ' + l));
            res.types.forEach((l) => log.info('car signal type ' + l));
            this.live().limiterNames(res, CH).forEach((l) => log.info('car signal ' + l));
        }
        return (this.found = res);
    }
    /** The engine's reader of the car's speed-limit signals (one of its own only if the engine did not start). */
    live() {
        if (this.eng && this.eng.probe) return this.eng.probe;
        if (!this.ownLive) this.ownLive = new Probe.Live({ signals: this.ctx.signals, targets: Targets, log: this.ctx.log });
        return this.ownLive;
    }
    /** Opens a list: 'live' (when the build found signals), 'history', 'limiter', 'display', 'types' or 'names'. */
    carSignals(mode) {
        const log = this.ctx.log, live = this.live();
        const m = mode || (live.targets.length ? 'live' : 'names');
        if (m === 'display') { this.list({ mode: m, page: 0 }); return; }
        if (m === 'live' || m === 'history' || m === 'limiter') {
            this.list({ mode: m, page: 0 });
            // read them now if they are not read yet (the background start is still ahead, or was left out)
            if (live.targets.length && !live.running) {
                if (this.eng && this.eng.startProbe) this.eng.startProbe();
                else live.start().then(null, (e) => { if (log) log.warn('car signals: ' + e); });
            }
            return;
        }
        const res = this.names(), none = ['None of this car\'s interface names look related.'];
        if (!res.ok) this.list({ mode: m, page: 0, title: 'Car signals', lines: [res.error, Probe.CATALOG] });
        else if (m === 'types') this.list({ mode: m, page: 0, title: 'Car signals, types (how the car says each: members and value names)', lines: res.types.length ? res.types : none });
        else this.list({ mode: 'names', page: 0, title: 'Car signals by name (' + res.count + ' in ' + res.interfaces + ' interfaces)', lines: res.names.length ? res.names : none });
    }

    /* ---------------- tabs ---------------- */
    homeTab(cv, bottom, st) {
        const eng = this.eng;
        this.card(cv, CX, 52, 610, 222);
        this.title(cv, CX + 24, 82, 'Instrument cluster');
        const on = st && st.showing;
        cv.text(on ? 'M Track is showing' : this.get('enabled') === false ? 'M Track is off' : 'BMW cluster', CX + 24, 130, 34, on ? '#ffffff' : COL.text, { font: 'bold', literal: true });
        this.fit(cv, st ? st.reasonText : 'The engine did not start: see Diagnostics', CX + 24, 166, 562, 17, on ? COL.green : COL.dim);
        // which layer and the service's own words, so a photo of this page says what to fix
        if (st && st.reasonDetail) this.fit(cv, st.reasonDetail, CX + 24, 186, 562, 13, COL.accentHi);
        const mode = st && st.mode ? M.LABEL[st.mode] : 'No driving mode from the car';
        const th = st ? (st.theme === 'mtrack' ? 'M Track' : 'BMW cluster') : '';
        cv.text(mode + (st && st.mode ? '  \u00b7  ' + th : ''), CX + 24, 204, 19, COL.accentHi, { font: 'bold', literal: true });
        // (asked for BMW's display, then for the demo or the test pattern: that shows first)
        if (st && st.restore) cv.text(st.demo || st.test ? 'BMW\'s display comes back after this' : 'BMW display restored until you resume or change the mode', CX + 24, 238, 15, COL.dim, { literal: true });
        else cv.text('Each driving mode chooses its display (Driving modes)', CX + 24, 238, 15, COL.faint, { literal: true });
        // the main actions
        const by = 296, bh = 52;
        const enabled = this.get('enabled') !== false;
        this.button(cv, CX, by, 196, bh, enabled ? 'M Track ON' : 'M Track OFF', () => this.set('enabled', !enabled), 'enabled', enabled ? 'primary' : '');
        if (st && st.restore) this.button(cv, CX + 208, by, 196, bh, 'Resume M Track', () => eng.resume(), 'display', 'primary');
        else this.button(cv, CX + 208, by, 196, bh, 'BMW display now', () => eng && eng.restore(), 'display', '');
        if (st && st.demo) this.button(cv, CX + 416, by, 194, bh, 'Stop demo', () => eng.stopDemo('stopped'), 'demo', 'warn');
        else this.button(cv, CX + 416, by, 194, bh, 'Play demo', () => { const r = eng && eng.startDemo(); if (r) this.flash(r); }, 'demo', '');
        cv.text(st && !st.parked ? 'The demo and the test pattern play only while parked' : 'Demo: about a minute of simulated diesel driving, marked DEMO', CX, by + 82, 15, COL.faint, { literal: true });
        const sc = st && st.scale;
        const auto = (this.get('engineProfile') || 'auto') === 'auto';
        if (sc) cv.text((sc.profile === 'petrol' ? 'Petrol' : 'Diesel') + (auto && st.engine ? ' (from the car)' : auto ? '' : ' (set)') + ' \u00b7 scale ' + sc.max + ' \u00b7 redline ' + sc.redline + ' \u00b7 shift ' + sc.shiftPoint + ' rpm' + (st.cold ? ' \u00b7 cold limit ' + st.cold : ''), CX, by + 112, 15, COL.dim, { literal: true });
        // live preview
        const k = 0.34, px = CR - 1920 * k, py = 66;
        if (eng) Pv.draw(cv, px, py, k, eng.previewModel());
        this.title(cv, px, 58 + 720 * k + 34, 'Live preview');
        cv.text('Values from the car' + (st && st.demo ? ' (demo)' : ''), px + 160, 58 + 720 * k + 34, 14, COL.faint, { literal: true });
        this.target(cv, px, py, 1920 * k, 720 * k, () => { this.tab = 'preview'; this.kick(); }, 'home:preview', 10);
    }

    previewTab(cv, bottom, st) {
        const eng = this.eng;
        const k = Math.min((CR - CX) / 1920, (bottom - 140) / 720), w = 1920 * k, x = CX + (CR - CX - w) / 2;
        if (eng) Pv.draw(cv, x, 62, k, eng.previewModel());
        const by = 62 + 720 * k + 26, bh = 48;
        if (st && st.demo) this.button(cv, CX, by, 190, bh, 'Stop demo', () => eng.stopDemo('stopped'), 'pdemo', 'warn');
        else this.button(cv, CX, by, 190, bh, 'Play demo', () => { const r = eng && eng.startDemo(); if (r) this.flash(r); }, 'pdemo', 'primary');
        if (st && st.test) this.button(cv, CX + 202, by, 210, bh, 'Test pattern off', () => eng.testPattern(false), 'ptest', 'warn');
        else this.button(cv, CX + 202, by, 210, bh, 'Test pattern', () => { const r = eng && eng.testPattern(true); if (r) this.flash(r); }, 'ptest', '');
        this.button(cv, CX + 424, by, 180, bh, 'BC page', () => eng && eng.simulateBc(), 'pbc', '');
        cv.text('A simplified preview: the cluster draws the full theme with its own shaders.', CR, by + 30, 15, COL.faint, { align: 'right', literal: true });
    }

    lookTab(cv, bottom) {
        this.title(cv, CX, 74, 'Appearance');
        this.rows(cv, LOOK_KEYS, CX, 88, (CR - CX - 16) / 2, 2, bottom);
    }
    rpmTab(cv, bottom, st) {
        this.title(cv, CX, 74, 'RPM scale');
        this.rows(cv, RPM_KEYS, CX, 88, 620, 1, bottom);
        // the scale as it is now: zones and the cold limit
        const sc = st && st.scale;
        if (!sc) return;
        const x = CX + 660, w = CR - x, y = 120;
        this.card(cv, x, 88, w, 300);
        this.title(cv, x + 22, 116, 'Scale in use');
        const bx = x + 28, bw = w - 56, by = 170;
        const px = (rpm) => bx + bw * rpm / sc.max;
        cv.fillRect(bx, by, bw, 18, '#262931');
        cv.fillRect(px(0), by, px(sc.warn) - px(0), 18, '#d9dce2');
        cv.fillRect(px(sc.warn), by, px(sc.redline) - px(sc.warn), 18, COL.accent);
        cv.fillRect(px(sc.redline), by, px(sc.max) - px(sc.redline), 18, COL.red);
        if (st.cold) {
            cv.fillRect(px(st.cold), by - 8, 3, 34, COL.accentHi);
            cv.text('cold limit ' + st.cold, px(st.cold), by - 14, 14, COL.accentHi, { align: 'center', literal: true });
        }
        for (let r = 0; r <= sc.max; r += 1000) cv.text(String(r / 1000), px(r), by + 44, 15, COL.dim, { align: 'center', literal: true });
        const lines = ['Engine: ' + (sc.profile === 'petrol' ? 'petrol' : 'diesel') + (st.engine ? ' (the car says ' + st.engine + ')' : ' (no engine type from the car yet)'),
            'Amber from ' + sc.warn + ' rpm, red from ' + sc.redline + ' rpm',
            st.cold ? 'Engine cold: keep under ' + st.cold + ' rpm (from the oil temperature)' : 'Cold-engine limit: ' + (this.get('coldEngine') === false ? 'off' : 'none now (warm, or no oil temperature)'),
            'Diesel defaults are typical B47 values: match them to your own tachometer.'];
        lines.forEach((l, i) => cv.text(l, x + 22, 260 + i * 28, 15, i === 3 ? COL.faint : COL.text, { literal: true }));
    }
    shiftTab(cv, bottom, st) {
        this.title(cv, CX, 74, 'Shift lights');
        this.rows(cv, SHIFT_KEYS, CX, 88, 620, 1, bottom);
        const sc = st && st.scale;
        if (!sc) return;
        const x = CX + 660, w = CR - x;
        this.card(cv, x, 88, w, 250);
        this.title(cv, x + 22, 116, 'In use');
        cv.text('First light ' + sc.shiftStart + ' rpm \u00b7 all red at ' + (st.shift ? st.shift.point : sc.shiftPoint) + ' rpm', x + 22, 152, 17, COL.text, { literal: true });
        if (st.cold) cv.text('Cold engine: the shift point follows the cold limit', x + 22, 180, 15, COL.accentHi, { literal: true });
        // a strip of the lights as they are now
        const n = C.SHIFT.perSide, lit = st.shift ? st.shift.lit : 0, sw = (w - 80) / (2 * n);
        const flash = !!(st.shift && st.shift.flash), mono = this.get('shiftStyle') === 'mono', off = this.get('shiftLights') === false;
        for (let side = 0; side < 2; side++) for (let i = 0; i < n; i++) {
            const idx = side ? n - 1 - i : i, on = !off && (flash ? st.shift.on : idx < lit);
            const t = idx / (n - 1);
            const col = !on ? '#2a2d35' : flash ? COL.red : mono ? '#f2f2f2' : (t < 0.5 ? COL.accent : t < 0.8 ? '#ff6a1a' : COL.red);
            const xx = x + 40 + (side * n + i) * sw + (side ? 12 : 0);
            cv.roundRect(xx, 220, sw - 6, 16, 3, col);
        }
        cv.text('Lights fill from the outside in; the flash is switched by the app (4 Hz).', x + 22, 290, 15, COL.faint, { literal: true });
    }
    bcTab(cv, bottom, st) {
        this.title(cv, CX, 74, 'BC widgets');
        this.rows(cv, BC_KEYS, CX, 88, (CR - CX - 16) / 2, 2, bottom - 70);
        const bc = st && st.bc;
        if (!bc) return;
        const ago = bc.ago !== null ? Math.round(bc.ago / 1000) + ' s ago' : 'not yet';
        const sig = bc.available ? 'BC button signal: seen (' + (bc.source || 'waiting for a press') + ')' : 'BC button signal: none from the car yet';
        cv.text(sig + ' \u00b7 ' + bc.clicks + ' presses \u00b7 last ' + ago + (bc.mode === 'mtrack' && bc.page ? ' \u00b7 page ' + bc.page : '') + (bc.peekLeft ? ' \u00b7 peek ' + Math.ceil(bc.peekLeft / 1000) + ' s' : ''), CX, bottom - 40, 15, COL.dim, { literal: true });
        cv.text('M Track only watches the BC button; BMW\'s own BC keeps working. BMW\'s BC card cannot show beside a full theme (docs/BC-MENU.md).', CX, bottom - 14, 14, COL.faint, { literal: true });
    }
    modesTab(cv, bottom, st) {
        this.title(cv, CX, 74, 'Driving modes');
        this.rows(cv, MODE_KEYS, CX, 88, (CR - CX - 16) / 2, 2, bottom - 40);
        cv.text('Now: ' + (st && st.mode ? M.LABEL[st.mode] : st && st.modeRaw !== null ? 'a mode M Track does not know' : 'no driving mode from the car') + (st && st.modeRaw !== null ? ' (the car says ' + st.modeRaw + ')' : '') + ' \u00b7 ' + (st ? (st.theme === 'mtrack' ? 'M Track' : 'BMW cluster') : ''), CX, bottom - 14, 16, COL.accentHi, { literal: true });
    }
    diagTab(cv, bottom, st) {
        const eng = this.eng;
        this.title(cv, CX, 74, 'Diagnostics');
        if (!st) { cv.text('The engine did not start. See the app log.', CX, 110, 17, COL.red, { literal: true }); return; }
        const r = st.renderer || {};
        const lines = [
            ['Decision', (st.showing ? 'showing' : 'not showing') + ' - ' + st.reasonText],
            ['Renderer', (r.link || 'off') + ' \u00b7 panel ' + (r.target || '-') + (r.holder ? ' (' + r.holder + ')' : '') + ' \u00b7 ' + Object.keys(r.layers || {}).map((k) => r.layers[k] + ' ' + k).join(', ')],
            ['Features', r.features ? Object.keys(r.features).filter((k) => r.features[k] === true).join(', ') : '-'],
            ['Messages', st.msgRate + ' per second to cluster-render'],
            ['Revs', this.motionInfo(st.motion)],
            ['Errors', st.errors + (st.tripped ? ' (stopped: switch M Track off and on)' : '') + (r.layerError ? ' \u00b7 ' + r.layerError : '')],
            ['Kill file', (st.killed ? 'FOUND' : 'absent') + ' \u00b7 ' + (st.killPath || '')],
            ['Centre screen', this.screenInfo()],
        ];
        lines.forEach((l, i) => {
            cv.text(l[0], CX, 108 + i * 26, 15, COL.faint, { font: 'bold', literal: true });
            this.fit(cv, l[1], CX + 120, 108 + i * 26, 700, 15, COL.text);
        });
        (r.errors || []).slice(-1).forEach((e) => this.fit(cv, '\u00b7 ' + e.what + ': ' + e.reason, CX, 312, 820, 14, COL.red));
        // signals
        const tx = CX + 840;
        this.title(cv, tx, 74, 'Signals');
        const fmt = (x) => {
            if (x === null || x === undefined) return '';
            if (typeof x === 'number') return String(Math.round(x * 10) / 10);
            if (typeof x === 'object' && 'FL' in x) return ['FL', 'FR', 'RL', 'RR'].map((c) => (typeof x[c] === 'number' ? String(Math.round(x[c] * 10) / 10) : '-')).join(' ');
            if (typeof x === 'object' && typeof x.h === 'number' && typeof x.m === 'number') return x.h + ':' + (x.m < 10 ? '0' : '') + x.m;
            return typeof x === 'object' ? JSON.stringify(x) : String(x);
        };
        const rowsT = st.telemetry || [], pitch = Math.min(15.5, (bottom - 106) / Math.max(1, rowsT.length));
        rowsT.forEach((row, i) => {
            const ok = row[1] === 'present', col = ok ? COL.green : row[1] === 'missing' ? COL.faint : COL.accent, y = 98 + i * pitch;
            cv.text(row[0], tx, y, 13, COL.dim, { literal: true });
            cv.text(row[1], tx + 110, y, 13, col, { literal: true });
            cv.text(fmt(row[2]).slice(0, 24), tx + 190, y, 13, COL.text, { literal: true });
        });
        // actions and safety settings
        const by = 326;
        if (st.test) this.button(cv, CX, by, 190, 44, 'Test pattern off', () => eng.testPattern(false), 'dtest', 'warn');
        else this.button(cv, CX, by, 190, 44, 'Test pattern', () => { const m = eng.testPattern(true); if (m) this.flash(m); }, 'dtest', '');
        this.button(cv, CX + 202, by, 200, 44, 'BMW display now', () => eng.restore(), 'drestore', '');
        this.button(cv, CX + 414, by, 190, 44, 'Watchdog test', () => { const m = eng.watchdogTest(); if (m) this.flash(m); }, 'dwd', '');
        this.button(cv, CX + 616, by, 170, 44, 'Car signals', () => this.carSignals(), 'dsig', '');
        this.rows(cv, SAFETY_KEYS.slice(1), CX, by + 52, 396, 2, bottom);
    }
    /** The rev pointers' motion: frames sent, the longest wait between two, and how often the car gives a new rpm. */
    motionInfo(m) {
        if (!m) return '-';
        return (m.fps ? m.fps + ' frames/s (longest wait ' + Math.round(m.gap) + ' ms)' : 'not showing') +
            ' \u00b7 new rpm from the car: ' + m.sent + '/s sent, ' + m.read + '/s read';
    }
    /** What the centre screen can do here: the kit's GPU renderer (touch on these pages) and the controller gate (the knob). */
    screenInfo() {
        const d = this.ctx.display, g = d && d.gpu;
        if (!g || !g.ready) return 'software picture: use the bar\'s All settings (no GPU renderer)';
        const touch = !!g.touch, knob = !!(g.info && g.info.controller);
        return 'GPU renderer \u00b7 touch ' + (touch ? 'on' : 'off') + ' \u00b7 iDrive knob on these pages: ' + (knob ? 'yes' : 'no (needs the Controller gate)');
    }
    aboutTab(cv, bottom) {
        this.title(cv, CX, 74, 'About');
        cv.text('M Track', CX, 124, 40, '#ffffff', { font: 'bold', literal: true });
        cv.text('by markwwd \u00b7 version ' + this.version(), CX + 150, 122, 18, COL.accentHi, { literal: true });
        const lines = [
            'A cluster theme for BMW iDrive 7 (MGU, KOMBI4) in the layout of the M cluster, drawn through cluster-render.',
            'Read-only: M Track never writes to the car, codes nothing and changes no firmware.',
            'BMW\'s warning lights stay above the theme; M Track steps aside for Check Control messages, warnings,',
            'missing speed or rpm, renderer errors, and whenever you choose the BMW display.',
            'Unofficial. Not made, approved or supported by BMW. Use at your own risk; set it up parked.',
            '',
            'Built on: MGU App Kit (MIT, cauliflowermossgrape/idrive7-apps) \u00b7 cluster-render client (MPL-2.0,',
            'robertnisipeanu/idrive-apps) \u00b7 Saira and Saira Semi Condensed typefaces (SIL OFL 1.1). Research credits: README.',
            'Remove: switch M Track off (BMW cluster at once), or remove the app in the MGU Store.',
        ];
        lines.forEach((l, i) => cv.text(l, CX, 166 + i * 28, 16, i === 4 ? COL.accentHi : COL.text, { literal: true }));
    }
}

module.exports = { Page, TABS };
void Gd;
