'use strict';
/**
 * fake_cluster_render.js - a stand-in for cluster-render (robertnisipeanu/idrive-apps, PROTOCOL.md v1) on a Unix
 * socket, for the emulator. Not the real service: it keeps what clients send and tells a viewer (the browser
 * page) what to draw. It models what M Track depends on:
 *
 *   - framing (u32 length LE | u8 type | body), ops: hello, asset + F frames, font, layer (effect, text), set,
 *     uniform (arrays too), bind, value, link, animate, stop, drop, status, cutout
 *   - limits: 64 layers a client and 96 in all, 16 assets a client and 32 in all, 8 fonts a client, 16 MiB pixel
 *     memory (assets twice), 32 uniforms a layer, 16 animations a layer; the real service's field ranges and refs
 *   - frames checked as the service checks them (a malformed header, a rectangle outside the asset, the byte count)
 *   - the panel target: acquiring -> shown while a visible layer has content, lingering 3 s after the last one,
 *     then idle; 'preload' keeps it loaded
 *   - layer states: waiting / shown / hidden / error (a shader the page cannot compile is refused as on the car)
 *   - faults: BMW holding the panel (parked behind stock), BMW's list in the panel's place (slot 0x202: the panel is taken
 *     off, its slot is free again at once, and a client that asks for it then pushes the list away: `listPushed`), a warning
 *     lock, the service restarting, a quarantine
 *     (the client is parked: everything it sends is dropped until the fault ends, which closes it: an ignition cycle)
 *
 * Not modelled: a shader compiles only once the page draws it (the real service compiles when the layer is made),
 * so a broken shader shows up only with the page open and the panel shown.
 *
 *   const cr = new FakeClusterRender(socketPath, { log });
 *   cr.on('scene', fn)     a client's state changed (the page redraws)
 *   cr.snapshot()          everything a viewer needs; cr.assetPixels(cid, ref) the bytes of an asset
 *   cr.fault(name, on)     'stock' | 'list' | 'lock' | 'restart' | 'quarantine' | 'glyphs' (once: every text layer with a
 *                          string refuses its glyphs, as the KOMBI can: in error until its string or style changes)
 *   cr.shaderError(cid, ref, reason)   from the page's compiler
 */
const net = require('net');
const fs = require('fs');
const EventEmitter = require('events');

const JSON_T = 0x4a, FRAME_T = 0x46;
const LIMITS = { layersPerClient: 64, layers: 96, assetsPerClient: 16, assets: 32, fontsPerClient: 8, pixelMemory: 16 << 20,
    uniformsPerLayer: 32, floatsPerLayer: 4096, animsPerLayer: 16 };
const CLASSES = { ambient: true, content: true, overlay: true, alert: true };
/** The real service's ranges for a layer's settable fields (server.cpp layer_params). */
const RANGES = { z: [-1000, 1000], x: [-4096, 4096], y: [-4096, 4096], w: [1, 4096], h: [1, 4096], opacity: [0, 1], sx: [-1000, 1000], sy: [-1000, 1000], px: [-8192, 8192], py: [-8192, 8192] };
const TARGETS = { panel: [1920, 720], map: [1088, 480], hud: [800, 480] };
const LINGER_MS = 3000, ACQUIRE_MS = 350;
// only what this stand-in does: a client that asks for more (canvas, meshes, shared-memory frames) is told "no"
const HELLO = {
    ev: 'hello', proto: 1, backend: 'id7', targets: 'map:1088x480,panel:1920x720,hud:800x480',
    preload: 1, samplers: 1, values: 1, text: 1, cutout: 1,
};

let nextCid = 1;

/**
 * A font message checked as cluster-render's own parser checks it (src/text_layer.cpp parse_font, 0.10.0): whole
 * numbers only, the same limits and the same words. -> { glyphs, kerning } or { error }.
 */
function parseFont(m, asset) {
    const line = Number(m.line), sdf = Number(m.sdf || 0);
    if (!(line >= 1 && line <= 2048)) return { error: "a font's line is 1 to 2048 pixels" };
    if (!(sdf >= 0 && sdf <= 64)) return { error: "a font's sdf is 0 to 64 pixels" };
    const INT = '-?\\d+', glyphs = {}, kerning = {};
    const G = new RegExp('^(' + INT + '):(' + INT + '),(' + INT + '),(' + INT + '),(' + INT + '),(' + INT + '),(' + INT + '),(' + INT + ')$');
    const entries = String(m.glyphs || '').split(' ').filter(Boolean);
    for (let i = 0; i < entries.length; i++) {
        const g = G.exec(entries[i]);
        if (!g) return { error: "a font's glyphs are code:x,y,w,h,left,top,advance" };
        const code = Number(g[1]), v = g.slice(2).map(Number);
        if (code < 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return { error: 'glyph ' + code + ': not a Unicode scalar value' };
        if (glyphs[code]) return { error: 'glyph ' + code + ' comes twice' };
        if (Object.keys(glyphs).length >= 1024) return { error: 'a font has at most 1024 glyphs' };
        if (v[0] < 0 || v[1] < 0 || v[2] < 0 || v[3] < 0 || v[0] + v[2] > asset.w || v[1] + v[3] > asset.h) return { error: 'glyph ' + code + ': its box is outside the atlas' };
        if (Math.abs(v[4]) > 2048 || Math.abs(v[5]) > 2048 || v[6] < 0 || v[6] > 2048) return { error: 'glyph ' + code + ': left and top are -2048 to 2048, advance 0 to 2048' };
        glyphs[code] = v;
    }
    const K = new RegExp('^(\\d+),(\\d+):(' + INT + ')$');
    const pairs = String(m.kerning || '').split(' ').filter(Boolean);
    for (let i = 0; i < pairs.length; i++) {
        const k = K.exec(pairs[i]);
        if (!k) return { error: "a font's kerning is first,second:amount" };
        if (!glyphs[k[1]] || !glyphs[k[2]]) return { error: 'kerning ' + k[1] + ',' + k[2] + ': a glyph the font lacks' };
        if (Math.abs(Number(k[3])) > 2048) return { error: 'kerning is -2048 to 2048' };
        if (Object.keys(kerning).length >= 4096) return { error: 'a font has at most 4096 kerning pairs' };
        kerning[k[1] + ',' + k[2]] = Number(k[3]);
    }
    return { glyphs, kerning };
}

class FakeClusterRender extends EventEmitter {
    constructor(sockPath, o) {
        super();
        this.path = sockPath;
        this.log = (o && o.log) || (() => {});
        this.clients = new Map();
        this.faults = { stock: false, lock: false, quarantine: false, down: false };
        this.panel = { state: 'idle', holder: '', reason: '', since: Date.now(), lingerUntil: 0 };
        this.msgs = 0; this.bytes = 0; this.window = [];
        this.server = null;
        this.timer = setInterval(() => this._tick(), 50);
    }
    listen() {
        try { fs.unlinkSync(this.path); } catch (e) { /* none */ }
        this.server = net.createServer((s) => this._accept(s));
        this.server.listen(this.path);
        return this;
    }
    close() {
        clearInterval(this.timer);
        this.clients.forEach((c) => c.sock.destroy());
        if (this.server) this.server.close();
        try { fs.unlinkSync(this.path); } catch (e) { /* gone */ }
    }

    _accept(sock) {
        if (this.faults.down) { sock.destroy(); return; }
        const c = { id: nextCid++, sock, app: '', buf: Buffer.alloc(0), layers: new Map(), assets: new Map(), fonts: new Map(),
            values: new Map(), order: 0, hello: false, parked: false, errors: [], cutouts: {} };
        this.clients.set(c.id, c);
        sock.on('data', (d) => this._data(c, d));
        sock.on('error', () => {});
        sock.on('close', () => {
            this.clients.delete(c.id);
            this.log('client ' + c.id + ' (' + c.app + ') gone: its layers and assets dropped');
            this._scene();
        });
    }
    _send(c, obj) {
        const body = Buffer.from(JSON.stringify(obj), 'utf8');
        const m = Buffer.alloc(5 + body.length);
        m.writeUInt32LE(body.length + 1, 0); m[4] = JSON_T; body.copy(m, 5);
        try { c.sock.write(m); } catch (e) { /* closing */ }
    }
    _data(c, d) {
        c.buf = c.buf.length ? Buffer.concat([c.buf, d]) : d;
        let off = 0;
        while (c.buf.length - off >= 5) {
            const len = c.buf.readUInt32LE(off);
            if (len < 1 || len > 5529664 + 64) { this.log('client ' + c.id + ': message too long, closed'); c.sock.destroy(); return; }
            if (c.buf.length - off < 4 + len) break;
            const type = c.buf[off + 4], body = c.buf.slice(off + 5, off + 4 + len);
            off += 4 + len;
            this.msgs++; this.bytes += 4 + len; this.window.push([Date.now(), 4 + len]);
            if (c.parked) continue;            // quarantined: the service drops everything the client sends
            if (type === JSON_T) {
                let m;
                try { m = JSON.parse(body.toString('utf8')); } catch (e) { this._send(c, { ev: 'error', op: '?', reason: 'malformed' }); continue; }
                try { this._op(c, m); } catch (e) { this._send(c, { ev: 'error', op: m.op, ref: m.ref, reason: 'emulator: ' + e.message }); }
            } else if (type === FRAME_T) {
                try { this._frame(c, body); } catch (e) { this._send(c, { ev: 'error', op: 'frame', ref: 0, reason: 'malformed frame' }); }
            } else this._send(c, { ev: 'error', op: 'frame', reason: 'unknown message type ' + type });
        }
        c.buf = c.buf.slice(off);
    }
    _refuse(c, m, reason) {
        const e = { ev: 'error', op: m.op, ref: m.ref, reason };
        c.errors.push({ at: Date.now(), op: m.op, ref: m.ref, reason });
        if (c.errors.length > 30) c.errors.shift();
        this.log('refused ' + m.op + ' ' + (m.ref || '') + ' from ' + c.app + ': ' + reason);
        this._send(c, e);
    }
    _pixelUse() {
        let n = 0;
        this.clients.forEach((c) => c.assets.forEach((a) => { n += a.bytes * 2; }));
        return n;
    }
    _layerCount() { let n = 0; this.clients.forEach((c) => { n += c.layers.size; }); return n; }
    _assetCount() { let n = 0; this.clients.forEach((c) => { n += c.assets.size; }); return n; }
    /** Whether a ref is taken by anything of the client's (layers, assets, fonts and values share one space). */
    _refUsed(c, ref) { return c.layers.has(ref) || c.assets.has(ref) || c.fonts.has(ref) || c.values.has(ref); }
    /** The real service's checks of a layer's settable fields: '' or the reason. */
    _params(m) {
        if (m.class !== undefined && !CLASSES[m.class]) return 'class must be ambient, content, overlay or alert';
        const keys = Object.keys(RANGES);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (m[k] === undefined) continue;
            const v = Number(m[k]);
            if (m[k] === '' || !(v >= RANGES[k][0] && v <= RANGES[k][1])) return k + ' must be a number from ' + RANGES[k][0] + ' to ' + RANGES[k][1];
        }
        return '';
    }

    _op(c, m) {
        switch (m.op) {
            case 'hello':
                c.app = String(m.app || '');
                if (this.faults.quarantine) {
                    c.parked = true;
                    this._send(c, { ev: 'quarantine', reason: 'emulator: the loss guard quarantined this app' });
                    return;
                }
                c.hello = true;
                this._send(c, HELLO);
                this._send(c, { ev: 'target', target: 'panel', state: this.panel.state, holder: this.panel.holder, reason: this.panel.reason, rendering: 'none', guide_disabled: 0, disabled: 0 });
                break;
            case 'asset': {
                if (this._refUsed(c, m.ref)) return this._refuse(c, m, 'ref in use');
                if (c.assets.size >= LIMITS.assetsPerClient || this._assetCount() >= LIMITS.assets) return this._refuse(c, m, 'too many assets');
                const bpp = m.format === 'r8' ? 1 : m.format === 'rgba8' || !m.format ? 4 : 0;
                if (!bpp) return this._refuse(c, m, 'emulator: format ' + m.format + ' not drawn here');
                if (!(m.w >= 1 && m.w <= 2048 && m.h >= 1 && m.h <= 2048)) return this._refuse(c, m, 'w and h are 1-2048');
                const bytes = m.w * m.h * bpp;
                if (this._pixelUse() + bytes * 2 > LIMITS.pixelMemory) return this._refuse(c, m, "the service's pixel memory is full");
                c.assets.set(m.ref, { ref: m.ref, target: m.target, format: m.format || 'rgba8', w: m.w, h: m.h, bpp, bytes,
                    sampling: m.sampling || 'nearest', px: Buffer.alloc(bytes), have: false, version: 0 });
                break;
            }
            case 'font': {
                if (this._refUsed(c, m.ref)) return this._refuse(c, m, 'ref in use');
                if (c.fonts.size >= LIMITS.fontsPerClient) return this._refuse(c, m, 'at most ' + LIMITS.fontsPerClient + ' fonts a client');
                const a = c.assets.get(m.asset);
                if (!a || a.format !== 'r8') return this._refuse(c, m, "a font's atlas is an r8 asset");
                const f = parseFont(m, a);
                if (f.error) return this._refuse(c, m, f.error);
                c.fonts.set(m.ref, { ref: m.ref, asset: m.asset, line: Number(m.line), sdf: Number(m.sdf) || 0, glyphs: f.glyphs, kerning: f.kerning });
                break;
            }
            case 'layer': {
                if (this._refUsed(c, m.ref)) return this._refuse(c, m, 'ref in use');
                if (c.layers.size >= LIMITS.layersPerClient) return this._refuse(c, m, 'too many layers');
                if (this._layerCount() >= LIMITS.layers) return this._refuse(c, m, 'too many layers');
                if (!TARGETS[m.target]) return this._refuse(c, m, 'no such target ' + m.target);
                const bad = this._params(m);
                if (bad) return this._refuse(c, m, bad);
                if (m.kind !== 'effect' && m.kind !== 'text') return this._refuse(c, m, 'emulator: kind ' + m.kind + ' not drawn here');
                if (m.kind === 'effect' && (!m.fs || m.fs.length > 65536)) return this._refuse(c, m, 'a shader is at most 65536 bytes');
                if (m.kind === 'text' && !c.fonts.has(m.font)) return this._refuse(c, m, 'no such font');
                const l = { ref: m.ref, kind: m.kind, target: m.target, klass: m.class || 'content', z: m.z || 0, order: c.order++,
                    x: m.x || 0, y: m.y || 0, w: m.w || TARGETS[m.target][0], h: m.h || TARGETS[m.target][1],
                    visible: m.visible === undefined ? 1 : m.visible, preload: m.preload || 0, opacity: m.opacity === undefined ? 1 : m.opacity,
                    fs: m.fs, uniforms: {}, binds: {}, links: {}, anims: {}, state: 'hidden', reason: '', error: '',
                    font: m.font, max: m.max || 64, text: m.text || '', align: m.align || 'left', spacing: m.spacing || 0,
                    size: m.size || 0, color: m.color ? String(m.color).split(' ').map(Number) : [1, 1, 1, 1] };
                c.layers.set(m.ref, l);
                break;
            }
            case 'set': {
                const l = c.layers.get(m.ref);
                if (!l) return this._refuse(c, m, 'no such layer');
                const bad = this._params(m);
                if (bad) return this._refuse(c, m, bad);
                ['x', 'y', 'w', 'h', 'z', 'visible', 'preload', 'opacity', 'sx', 'sy', 'px', 'py'].forEach((k) => { if (m[k] !== undefined) l[k] = m[k]; });
                if (m.class) l.klass = m.class;
                break;
            }
            case 'uniform': {
                const l = c.layers.get(m.ref);
                if (!l) return this._refuse(c, m, 'no such layer');
                if (l.kind !== 'effect') return this._refuse(c, m, 'uniforms are for effect layers and mesh parts');
                const v = String(m.v).split(' ').filter(Boolean).map(Number);
                if (!v.length || !v.every((x) => isFinite(x))) return this._refuse(c, m, 'a uniform needs a name and 1 to 4 finite numbers in v');
                if (!l.uniforms[m.name] && Object.keys(l.uniforms).length >= LIMITS.uniformsPerLayer) return this._refuse(c, m, 'at most ' + LIMITS.uniformsPerLayer + ' uniforms a layer');
                let floats = v.length;
                Object.keys(l.uniforms).forEach((k) => { if (k !== m.name) floats += l.uniforms[k].v.length; });
                if (floats > LIMITS.floatsPerLayer) return this._refuse(c, m, 'at most ' + LIMITS.floatsPerLayer + ' values a quad or part');
                l.uniforms[m.name] = { v, type: m.type || null };
                break;
            }
            case 'bind': {
                const l = c.layers.get(m.ref), a = c.assets.get(m.asset);
                if (!l) return this._refuse(c, m, 'no such layer');
                if (!a) return this._refuse(c, m, 'no such asset');
                l.binds[m.sampler] = m.asset;
                break;
            }
            case 'value':
                if (c.values.has(m.ref) && m.target === undefined) { c.values.get(m.ref).v = String(m.v).split(' ').map(Number); break; }
                if (this._refUsed(c, m.ref)) return this._refuse(c, m, 'ref in use');
                c.values.set(m.ref, { ref: m.ref, target: m.target, type: m.type || 'float', v: String(m.v === undefined ? '0' : m.v).split(' ').map(Number), anim: null });
                break;
            case 'link': {
                const l = c.layers.get(m.ref);
                if (!l) return this._refuse(c, m, 'no such layer');
                if (m.value && !c.values.has(m.value)) return this._refuse(c, m, 'value is a value\'s ref, or 0 to unlink');
                if (m.value) l.links[m.name] = m.value; else delete l.links[m.name];
                break;
            }
            case 'animate': {
                const val = c.values.get(m.ref);
                const keys = String(m.keys).split(' ').filter(Boolean).map((k) => { const p = k.split(':'); return [Number(p[0]), p[1].split(',').map(Number)]; });
                if (val) { val.anim = { id: m.anim, keys, loop: !!m.loop, start: Date.now() }; break; }
                const l = c.layers.get(m.ref);
                if (!l) return this._refuse(c, m, 'no such layer');
                if (!l.anims[m.anim] && Object.keys(l.anims).length >= LIMITS.animsPerLayer) return this._refuse(c, m, 'at most ' + LIMITS.animsPerLayer + ' animations a layer');
                l.anims[m.anim] = { property: m.property, name: m.name, keys, loop: !!m.loop, start: Date.now() };
                break;
            }
            case 'stop': {
                const val = c.values.get(m.ref), l = c.layers.get(m.ref);
                if (val && val.anim && val.anim.id === m.anim) { val.anim = null; break; }
                if (l && l.anims[m.anim]) { delete l.anims[m.anim]; break; }
                if (!val && !l) return this._refuse(c, m, 'no such layer');
                return this._refuse(c, m, 'no such animation');
            }
            case 'text': {
                const l = c.layers.get(m.ref);
                if (!l) return this._refuse(c, m, 'no such layer');
                if (l.kind !== 'text') return this._refuse(c, m, 'only a text layer takes text');
                if (m.text !== undefined) {
                    if (Buffer.byteLength(String(m.text), 'utf8') > 1024) return this._refuse(c, m, 'text is at most 1024 bytes of UTF-8');
                    l.text = String(m.text);
                }
                delete l.glyphError;    // any text message writes the layer again (the service's set_style always runs)
                ['align', 'spacing', 'size'].forEach((k) => { if (m[k] !== undefined) l[k] = m[k]; });
                if (m.color !== undefined) l.color = String(m.color).split(' ').map(Number);
                break;
            }
            case 'drop':
                if (c.layers.delete(m.ref)) break;
                if (c.assets.has(m.ref)) {
                    let used = false;
                    c.layers.forEach((l) => Object.keys(l.binds).forEach((k) => { if (l.binds[k] === m.ref) used = true; }));
                    c.fonts.forEach((f) => { if (f.asset === m.ref) used = true; });
                    if (used) return this._refuse(c, m, 'asset in use');
                    c.assets.delete(m.ref); break;
                }
                if (c.fonts.has(m.ref)) {
                    let used = false;
                    c.layers.forEach((l) => { if (l.kind === 'text' && l.font === m.ref) used = true; });
                    if (used) return this._refuse(c, m, 'font in use');
                    c.fonts.delete(m.ref); break;
                }
                if (c.values.delete(m.ref)) break;
                return this._refuse(c, m, 'no such layer');
            case 'cutout':
                c.cutouts[m.id || 0] = m.w && m.h ? { x: m.x, y: m.y, w: m.w, h: m.h } : null;
                break;
            case 'status':
                this._send(c, { ev: 'status', text: 'emulated cluster-render: ' + this._layerCount() + ' layers, ' + Math.round(this._pixelUse() / 1024) + ' KB pixel memory\n' + this._slots() });
                break;
            default:
                this._refuse(c, m, 'unknown op');
        }
        this._scene();
    }

    _frame(c, b) {
        if (b.length < 14) return this._send(c, { ev: 'error', op: 'frame', ref: 0, reason: 'malformed frame' });
        const ref = b.readUInt32LE(0), n = b.readUInt16LE(12);
        if (b.length < 14 + n * 8) return this._send(c, { ev: 'error', op: 'frame', ref: 0, reason: 'malformed frame' });
        const a = c.assets.get(ref);
        if (!a) return this._send(c, { ev: 'error', op: 'frame', ref, reason: 'no such layer' });
        const off = 14 + n * 8;
        const px = b.slice(off);
        if (!n) {
            if (px.length !== a.bytes) return this._send(c, { ev: 'error', op: 'frame', ref, reason: 'a whole asset is ' + a.bytes + ' bytes' });
            px.copy(a.px);
        } else {
            // checked as the service checks them, before anything is written
            const rects = [];
            let need = 0;
            for (let i = 0; i < n; i++) {
                const x = b.readUInt16LE(14 + i * 8), y = b.readUInt16LE(16 + i * 8), w = b.readUInt16LE(18 + i * 8), h = b.readUInt16LE(20 + i * 8);
                if (!w || !h || x + w > a.w || y + h > a.h) return this._send(c, { ev: 'error', op: 'frame', ref, reason: 'rectangle outside the asset' });
                rects.push([x, y, w, h]);
                need += w * h * a.bpp;
            }
            if (px.length !== need) return this._send(c, { ev: 'error', op: 'frame', ref, reason: 'rectangles need ' + need + ' bytes' });
            let p = 0;
            rects.forEach((r) => {
                for (let row = 0; row < r[3]; row++) { px.copy(a.px, ((r[1] + row) * a.w + r[0]) * a.bpp, p, p + r[2] * a.bpp); p += r[2] * a.bpp; }
            });
        }
        a.have = true; a.version++;
        this._scene();
    }

    shaderError(cid, ref, reason) {
        const c = this.clients.get(cid), l = c && c.layers.get(ref);
        if (!l || l.error) return;
        l.error = String(reason).slice(0, 400);
        this._refuse(c, { op: 'layer', ref }, 'the shader did not compile: ' + l.error);
        this._scene();
    }

    /** A bind or link the page found the shader cannot take: refused, and the layer in error (it samples nothing). */
    pageRefusal(cid, ref, op, reason) {
        const c = this.clients.get(cid), l = c && c.layers.get(ref);
        if (!l || l.error) return;
        l.error = String(reason).slice(0, 400);
        this._refuse(c, { op, ref }, l.error);
        this._scene();
    }

    /** The slots as the service's status text has them: the target's line, then one for each slot the KOMBI reported. */
    _slots() {
        const p = this.panel.state, shown = p === 'shown' || p === 'lingering', list = !!this.faults.list, lock = !!this.faults.lock;
        const slot = (id, status, rows) => 'slot ' + id + ' status ' + (lock && id !== '0x100' ? 0 : status) + ': ' + rows;
        return ['target panel: slot 0x203 scene 0x10004f8 1920x720: ' + p, slot('0x100', 2, '0x1000200 class 0 map 1'),
            slot('0x200', shown || list ? 1 : 2, '0x1000300 class 0 map ' + (shown || list ? 0 : 1)),
            slot('0x202', list ? 2 : 1, '0x1000351 class 512 map ' + (list ? 1 : 0)),
            slot('0x203', shown || this.faults.stock ? 2 : 1, this.faults.stock ? '0x1000361 class 512 map 1' : '0x10004f8 class 0 map ' + (shown ? 1 : 0))].join('\n') + '\n';
    }

    fault(name, on) {
        if (name === 'list') { this.listAt = Date.now(); this.listFree = false; if (on) this.listPushed = false; }
        if (name === 'restart') {
            this.log('service restarting: every client closed, back in 2 s');
            this.faults.down = true;
            this.clients.forEach((c) => c.sock.destroy());
            this.panel = { state: 'idle', holder: '', reason: '', since: Date.now(), lingerUntil: 0 };
            setTimeout(() => { this.faults.down = false; this._scene(); }, 2000);
        } else if (name === 'glyphs') {
            if (on) this.clients.forEach((c) => c.layers.forEach((l) => {
                if (l.kind === 'text' && l.text) l.glyphError = 'the renderer refused ' + Array.from(l.text).length + ' glyphs';
            }));
        } else this.faults[name] = !!on;
        // on: every client reconnects and is parked at its hello. Off: as an ignition cycle, the parked ones are closed
        if (name === 'quarantine' && on) this.clients.forEach((c) => c.sock.destroy());
        if (name === 'quarantine' && !on) this.clients.forEach((c) => { if (c.parked) c.sock.destroy(); });
        this._scene();
    }

    /** The panel's state machine and the layers' states, every 50 ms. */
    _tick() {
        const now = Date.now();
        let wants = false, preload = false;
        this.clients.forEach((c) => c.layers.forEach((l) => {
            if (l.target !== 'panel') return;
            if (l.preload) preload = true;
            if (l.visible && !l.error && this._ready(c, l)) wants = true;
        }));
        const p = this.panel, prev = p.state + p.holder;
        // parked or waiting and nothing wants the panel: released, no linger (slots.cpp)
        if (!wants && (p.state === 'parked' || p.state === 'waiting')) { p.state = preload ? 'loaded' : 'idle'; p.holder = ''; p.reason = ''; p.since = now; }
        else if (this.faults.lock && wants && p.state !== 'waiting') { p.state = 'waiting'; p.holder = ''; p.reason = 'slot locked'; p.since = now; }
        else if (this.faults.stock && !this.faults.lock && wants && p.state !== 'parked') { p.state = 'parked'; p.holder = 'stock'; p.reason = 'parked behind stock'; }
        else if (this.faults.list && !this.listFree) {
            // BMW's list opens: the panel is off for it, and its slot locked for a moment
            if (now - this.listAt >= 300) this.listFree = true;
            if (wants) { if (p.state !== 'waiting') { p.state = 'waiting'; p.holder = ''; p.reason = 'slot locked'; p.since = now; } } else if (p.state !== 'idle' && p.state !== 'loaded') { p.state = 'idle'; p.since = now; }
        } else if (this.faults.list && wants) { this.faults.list = false; this.listPushed = true; this.log('the panel is asked for: BMW\'s list is pushed away'); }
        else if (!this.faults.stock && !this.faults.lock && (p.state === 'parked' || p.state === 'waiting')) { p.state = wants ? 'acquiring' : 'idle'; p.holder = ''; p.reason = ''; p.since = now; }
        else if (wants && (p.state === 'idle' || p.state === 'loaded')) { p.state = 'acquiring'; p.since = now; }
        else if (wants && p.state === 'acquiring' && now - p.since >= ACQUIRE_MS) { p.state = 'shown'; p.since = now; }
        else if (wants && p.state === 'lingering') { p.state = 'shown'; }
        else if (!wants && (p.state === 'shown' || p.state === 'acquiring')) { p.state = 'lingering'; p.lingerUntil = now + LINGER_MS; }
        else if (!wants && p.state === 'lingering' && now >= p.lingerUntil) { p.state = preload ? 'loaded' : 'idle'; }
        if (p.state + p.holder !== prev) {
            this.log('target panel: ' + p.state + (p.holder ? ' (' + p.holder + ')' : ''));
            this.clients.forEach((c) => { if (c.hello) this._send(c, { ev: 'target', target: 'panel', state: p.state, holder: p.holder, reason: p.reason, rendering: p.state === 'shown' ? 'verified' : 'none', guide_disabled: 0, disabled: 0 }); });
        }
        // layer states
        this.clients.forEach((c) => c.layers.forEach((l) => {
            let st, why = '';
            if (l.error) st = 'error';
            else if (l.glyphError) { st = 'error'; why = l.glyphError; }
            else if (!l.visible) st = 'hidden';
            else if (!this._ready(c, l)) st = 'stalled';
            else if (p.state === 'shown' || p.state === 'lingering') st = 'shown';
            else { st = 'waiting'; why = 'target ' + p.state + (p.reason ? ': ' + p.reason : ''); }
            if (st !== l.state || why !== l.reason) {
                l.state = st; l.reason = why;
                if (c.hello) this._send(c, { ev: 'layer', ref: l.ref, state: st, reason: why || (st === 'error' ? l.error : '') });
            }
        }));
        while (this.window.length && now - this.window[0][0] > 2000) this.window.shift();
        if (p.state + p.holder !== prev) this._scene();
    }
    _ready(c, l) {
        if (l.kind === 'text') { const f = c.fonts.get(l.font), a = f && c.assets.get(f.asset); return !!(a && a.have); }
        return Object.keys(l.binds).every((k) => { const a = c.assets.get(l.binds[k]); return a && a.have; });
    }
    _scene() { this.emit('scene'); }

    /** Everything the page draws (no pixels: those come from assetPixels). */
    snapshot() {
        const now = Date.now();
        const clients = [];
        this.clients.forEach((c) => {
            const values = {};
            c.values.forEach((v) => {
                let cur = v.v;
                if (v.anim && this.playAnims !== false) {
                    const t = now - v.anim.start, k = v.anim.keys, last = k[k.length - 1];
                    if (t >= last[0]) cur = last[1];
                    else for (let i = 1; i < k.length; i++) if (t < k[i][0]) { const f = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]); cur = k[i - 1][1].map((x, j) => x + (k[i][1][j] - x) * f); break; }
                }
                values[v.ref] = cur;
            });
            const layers = [];
            // a text layer's u_color as the service holds it: the text message's colour premultiplied; an animation's
            // keys as they come (so a fade to r,g,b,0 draws added on top, as on the car)
            const premul = (c) => [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]];
            const animColor = (l) => {
                if (l.kind !== 'text') return l.color;
                if (this.playAnims === false) return premul(l.color);
                let col = premul(l.color);
                Object.keys(l.anims).forEach((k) => {
                    const a = l.anims[k];
                    if (a.property !== 'uniform' || a.name !== 'u_color') return;
                    const t = now - a.start, ks = a.keys, last = ks[ks.length - 1];
                    if (t >= last[0]) { col = last[1]; return; }
                    for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) { const f = (t - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]); col = ks[i - 1][1].map((x, j) => x + (ks[i][1][j] - x) * f); break; }
                });
                return col;
            };
            c.layers.forEach((l) => layers.push({
                ref: l.ref, kind: l.kind, target: l.target, klass: l.klass, z: l.z, order: l.order, x: l.x, y: l.y, w: l.w, h: l.h,
                visible: l.visible, state: l.state, error: l.error || l.glyphError || '', uniforms: l.uniforms, binds: l.binds,
                links: Object.keys(l.links).reduce((o, k) => { o[k] = values[l.links[k]]; return o; }, {}),
                fsHash: l.fs ? hash(l.fs) : null, font: l.font, max: l.max, text: l.text, align: l.align, spacing: l.spacing, size: l.size, color: animColor(l), opacity: l.opacity,
                sx: l.sx, sy: l.sy, px: l.px, py: l.py,
            }));
            const assets = [];
            c.assets.forEach((a) => assets.push({ ref: a.ref, format: a.format, w: a.w, h: a.h, sampling: a.sampling, version: a.version, have: a.have }));
            const fonts = [];
            c.fonts.forEach((f) => fonts.push(f));
            clients.push({ id: c.id, app: c.app, layers, assets, fonts, errors: c.errors.slice(-8), cutouts: c.cutouts });
        });
        const rate = this.window.reduce((a, w) => a + w[1], 0) / 2;
        return { panel: Object.assign({}, this.panel), faults: Object.assign({}, this.faults), listPushed: !!this.listPushed, clients, pixelKB: Math.round(this._pixelUse() / 1024),
            layerCount: this._layerCount(), bytesPerSec: Math.round(rate), msgs: this.msgs };
    }
    shader(cid, ref) { const c = this.clients.get(cid), l = c && c.layers.get(ref); return l ? l.fs : null; }
    assetPixels(cid, ref) { const c = this.clients.get(cid), a = c && c.assets.get(ref); return a ? a.px : null; }
}

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return (h >>> 0).toString(16); }

module.exports = { FakeClusterRender, LIMITS, parseFont };
