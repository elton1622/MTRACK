'use strict';
/*
 * The emulator page: draws what the stand-in cluster-render holds for the `panel` target, the way the service
 * draws it, in WebGL 1 (GLSL ES 1.00, as the KOMBI):
 *   - effect layers: the app's own fragment shaders over a quad at the layer's rect, v_uv 0,0 at its top-left,
 *     uniforms (arrays too), samplers bound to the app's assets, uniforms linked to shared values
 *   - text layers: laid out from the font's glyph table (advances, kerning, spacing, alignment, whole pixels),
 *     each glyph a quad sampling the distance-field atlas
 *   - order: class (ambient, content, overlay, alert), then z, then the newer on top; only while the panel is
 *     shown or lingering
 * Under it, a stand-in for BMW's own cluster (not BMW's artwork): gauges, the car's badge (a grey box), the right-hand BC card in slot 0x200
 * (the KOMBI takes it off screen while the panel shows), the bottom strip with the gear letter. Over it, the
 * telltales (the panel is under them on the car) and the hood line (the car view).
 * ?only=1 shows just the 1920 x 720 stage (screenshots); ?car=0 starts without the car view.
 */
(function () {
    const Q = new URLSearchParams(location.search);
    if (Q.get('only') === '1') document.body.classList.add('only');
    if (Q.get('car') === '0') document.getElementById('carview').checked = false;
    if (Q.get('backdrop') === '0') document.getElementById('showBackdrop').checked = false;
    if (Q.get('tell') === '0') document.getElementById('telltales').checked = false;

    const W = 1920, H = 720;
    const HOOD = [[0, 273], [100, 138], [200, 85], [300, 57], [400, 36], [500, 21], [600, 18], [700, 12], [800, 3], [900, 2],
        [1000, 1], [1100, 2], [1200, 5], [1300, 10], [1400, 19], [1500, 37], [1600, 67], [1700, 84], [1800, 128], [1900, 196], [1920, 240]];
    const glc = document.getElementById('gl');
    const gl = glc.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    const deriv = gl.getExtension('OES_standard_derivatives');
    const bctx = document.getElementById('backdrop').getContext('2d');
    const octx = document.getElementById('over').getContext('2d');
    let scene = null, car = null, app = null;
    window.__emu = { frames: 0, errors: [], ready: false };

    /* ---------------- GL helpers ---------------- */
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    const VS = 'attribute vec2 a_position; uniform vec4 e_rect; varying vec2 v_uv;\n' +
        'void main() { v_uv = a_position; vec2 p = e_rect.xy + a_position * e_rect.zw; gl_Position = vec4(p.x / 960.0 - 1.0, 1.0 - p.y / 360.0, 0.0, 1.0); }';
    function compile(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const e = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(e); }
        return s;
    }
    function program(vs, fs) {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
        gl.bindAttribLocation(p, 0, 'a_position');
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
        const info = {};
        const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
        for (let i = 0; i < n; i++) {
            const u = gl.getActiveUniform(p, i);
            const name = u.name.replace(/\[0\]$/, '');
            info[name] = { loc: gl.getUniformLocation(p, u.name), type: u.type, size: u.size };
        }
        return { p, u: info };
    }
    const TEXT_FS = (deriv ? '#extension GL_OES_standard_derivatives : enable\n' : '') +
        'precision mediump float; varying vec2 v_t; uniform sampler2D u_atlas; uniform vec4 u_color; uniform float u_sdf; uniform float u_aa;\n' +
        'void main() { float v = texture2D(u_atlas, v_t).r; float a;\n' +
        ' if (u_sdf > 0.0) { float w = ' + (deriv ? 'max(fwidth(v) * 0.75, 0.002)' : 'u_aa') + '; a = smoothstep(0.5 - w, 0.5 + w, v); } else a = v;\n' +
        ' gl_FragColor = u_color * a; }';   // u_color premultiplied, as the service's text shader takes it
    const TEXT_VS = 'attribute vec2 a_position; attribute vec2 a_t; varying vec2 v_t; void main() { v_t = a_t; gl_Position = vec4(a_position.x / 960.0 - 1.0, 1.0 - a_position.y / 360.0, 0.0, 1.0); }';
    let textProg = null;
    function textProgram() {
        if (textProg) return textProg;
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, TEXT_VS)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, TEXT_FS));
        gl.bindAttribLocation(p, 0, 'a_position'); gl.bindAttribLocation(p, 1, 'a_t');
        gl.linkProgram(p);
        textProg = { p, atlas: gl.getUniformLocation(p, 'u_atlas'), color: gl.getUniformLocation(p, 'u_color'), sdf: gl.getUniformLocation(p, 'u_sdf'), aa: gl.getUniformLocation(p, 'u_aa'), buf: gl.createBuffer() };
        return textProg;
    }

    const programs = {};     // client:ref:hash -> program | { error }
    const textures = {};     // client:ref -> { tex, version, loading }
    function texture(cid, a) {
        const key = cid + ':' + a.ref;
        let t = textures[key];
        if (!t) { t = textures[key] = { tex: gl.createTexture(), version: -1, loading: false, ready: false }; }
        if (t.version !== a.version && !t.loading && a.have) {
            t.loading = true;
            const want = a.version;
            fetch('/asset?c=' + cid + '&r=' + a.ref).then((r) => r.arrayBuffer()).then((buf) => {
                const px = new Uint8Array(buf);
                gl.bindTexture(gl.TEXTURE_2D, t.tex);
                gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
                const fmt = a.format === 'r8' ? gl.LUMINANCE : gl.RGBA;
                gl.texImage2D(gl.TEXTURE_2D, 0, fmt, a.w, a.h, 0, fmt, gl.UNSIGNED_BYTE, px);
                const f = a.sampling === 'bilinear' ? gl.LINEAR : gl.NEAREST;
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
                gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
                t.version = want; t.loading = false; t.ready = true;
            }).catch(() => { t.loading = false; });
        }
        return t.ready ? t.tex : null;
    }
    function effectProgram(cid, l) {
        const key = cid + ':' + l.ref + ':' + l.fsHash;
        if (programs[key]) return programs[key];
        programs[key] = { pending: true };
        fetch('/shader?c=' + cid + '&r=' + l.ref).then((r) => r.text()).then((fs) => {
            try { programs[key] = program(VS, fs); } catch (e) {
                programs[key] = { error: String(e.message || e) };
                window.__emu.errors.push('layer ' + l.ref + ': ' + e.message);
                fetch('/shader-error', { method: 'POST', body: JSON.stringify({ c: cid, r: l.ref, reason: String(e.message || e) }) });
            }
        }).catch((e) => { programs[key] = { error: 'the shader could not be fetched: ' + e }; });
        return programs[key];
    }
    /** As the service refuses them: a bind to a sampler the shader lacks, a link to a uniform it lacks (once a layer). */
    const checked = {};
    function checkNames(cid, l, pr) {
        const key = cid + ':' + l.ref + ':' + l.fsHash + ':' + Object.keys(l.binds).join(',') + ':' + Object.keys(l.links).join(',');
        if (checked[key]) return;
        checked[key] = true;
        const refuse = (op, reason) => {
            window.__emu.errors.push('layer ' + l.ref + ': ' + reason);
            fetch('/refusal', { method: 'POST', body: JSON.stringify({ c: cid, r: l.ref, op, reason }) });
        };
        Object.keys(l.binds).forEach((s) => { if (!pr.u[s] || pr.u[s].type !== gl.SAMPLER_2D) refuse('bind', 'the shader has no sampler ' + s); });
        Object.keys(l.links).forEach((n) => { if (!pr.u[n]) refuse('link', 'the shader has no uniform ' + n); });
    }
    function setUniform(u, v) {
        const T = gl;
        switch (u.type) {
            case T.FLOAT: gl.uniform1fv(u.loc, v); break;
            case T.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
            case T.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
            case T.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
            case T.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
            default: break;
        }
    }
    const width = { 5126: 1, 35664: 2, 35665: 3, 35666: 4, 35676: 16 };

    function drawEffect(cid, client, l) {
        const pr = effectProgram(cid, l);
        if (!pr || !pr.p) return;
        checkNames(cid, l, pr);
        gl.useProgram(pr.p);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.uniform4f(gl.getUniformLocation(pr.p, 'e_rect'), l.x, l.y, l.w, l.h);
        Object.keys(pr.u).forEach((name) => {
            const u = pr.u[name];
            if (u.type === gl.SAMPLER_2D) return;
            let v = l.uniforms[name] ? l.uniforms[name].v : null;
            if (l.links[name] !== undefined) v = l.links[name];
            if (!v) return;
            const need = (width[u.type] || 1) * u.size;
            const arr = new Float32Array(need);
            for (let i = 0; i < need && i < v.length; i++) arr[i] = v[i];
            setUniform(u, arr);
        });
        let unit = 0, ok = true;
        Object.keys(l.binds).forEach((sampler) => {
            const a = client.assets.find((x) => x.ref === l.binds[sampler]);
            const tex = a && texture(cid, a);
            if (!tex) { ok = false; return; }
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(gl.TEXTURE_2D, tex);
            if (pr.u[sampler]) gl.uniform1i(pr.u[sampler].loc, unit);
            unit++;
        });
        if (!ok) return;
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    function codes(s) { const out = []; for (const ch of String(s)) out.push(ch.codePointAt(0)); return out; }
    function drawText(cid, client, l) {
        const f = client.fonts.find((x) => x.ref === l.font);
        if (!f || !l.text) return;
        const a = client.assets.find((x) => x.ref === f.asset);
        const tex = a && texture(cid, a);
        if (!tex) return;
        const size = l.size || l.h, k = size / f.line, cs = codes(l.text), space = f.glyphs['32'];
        // the service's layout: advances, kerning and spacing between characters, whole-pixel glyph corners
        const items = [];
        let pen = 0, n = 0;
        for (let i = 0; i < cs.length && n < l.max; i++) {
            const g = f.glyphs[String(cs[i])];
            if (g && g[2] && g[3]) { items.push({ g, x: pen }); n++; }
            pen += (g ? g[6] : space ? space[6] : 0) * k;
            if (i + 1 < cs.length) pen += (f.kerning[cs[i] + ',' + cs[i + 1]] || 0) * k + (l.spacing || 0);
        }
        const wText = pen;
        const x0 = l.align === 'center' ? Math.round(l.x + (l.w - wText) / 2) : l.align === 'right' ? Math.round(l.x + l.w - wText) : l.x;
        const v = [];
        items.forEach((it) => {
            const g = it.g;
            const gx = Math.round(x0 + it.x + g[4] * k), gy = Math.round(l.y + g[5] * k), gw = g[2] * k, gh = g[3] * k;
            // cut at the rect
            const cx0 = Math.max(gx, l.x), cy0 = Math.max(gy, l.y), cx1 = Math.min(gx + gw, l.x + l.w), cy1 = Math.min(gy + gh, l.y + l.h);
            if (cx1 <= cx0 || cy1 <= cy0) return;
            const u0 = (g[0] + (cx0 - gx) / k) / a.w, v0 = (g[1] + (cy0 - gy) / k) / a.h, u1 = (g[0] + (cx1 - gx) / k) / a.w, v1 = (g[1] + (cy1 - gy) / k) / a.h;
            v.push(cx0, cy0, u0, v0, cx1, cy0, u1, v0, cx0, cy1, u0, v1, cx0, cy1, u0, v1, cx1, cy0, u1, v0, cx1, cy1, u1, v1);
        });
        if (!v.length) return;
        // the layer's own scale, about its pivot (the rect's centre by default)
        const sx = l.sx === undefined ? 1 : l.sx, sy = l.sy === undefined ? 1 : l.sy;
        if (sx !== 1 || sy !== 1) {
            const ox = l.x + (l.px === undefined ? l.w / 2 : l.px), oy = l.y + (l.py === undefined ? l.h / 2 : l.py);
            for (let i = 0; i < v.length; i += 4) { v[i] = ox + (v[i] - ox) * sx; v[i + 1] = oy + (v[i + 1] - oy) * sy; }
        }
        const tp = textProgram();
        gl.useProgram(tp.p);
        gl.bindBuffer(gl.ARRAY_BUFFER, tp.buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STREAM_DRAW);
        gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
        gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(tp.atlas, 0);
        const c = l.color || [1, 1, 1, 1];
        gl.uniform4f(tp.color, c[0], c[1], c[2], c[3]);
        gl.uniform1f(tp.sdf, f.sdf || 0);
        gl.uniform1f(tp.aa, Math.min(0.25, 0.5 / ((f.sdf || 1) * 2 * k)));
        gl.drawArrays(gl.TRIANGLES, 0, v.length / 4);
        gl.disableVertexAttribArray(1);
    }

    const CLASS = { ambient: 0, content: 1, overlay: 2, alert: 3 };
    function drawPanel() {
        gl.viewport(0, 0, W, H);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!scene) return;
        const st = scene.panel.state;
        if (st !== 'shown' && st !== 'lingering') return;
        gl.enable(gl.BLEND);
        const all = [];
        // a layer in error is not drawn (a refused shader, a text whose glyphs the renderer refused)
        scene.clients.forEach((c) => c.layers.forEach((l) => { if (l.target === 'panel' && l.visible && !l.error && l.state !== 'error') all.push({ c, l }); }));
        all.sort((a, b) => (CLASS[a.l.klass] - CLASS[b.l.klass]) || (a.l.z - b.l.z) || (a.c.id - b.c.id) || (a.l.order - b.l.order));
        all.forEach((it) => {
            if (it.l.kind === 'effect') {
                gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                drawEffect(it.c.id, it.c, it.l);
            } else {
                gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
                drawText(it.c.id, it.c, it.l);
            }
        });
    }

    /* ---------------- BMW's cluster, a stand-in (not BMW's artwork) ---------------- */
    function arcGauge(x, y, r, v, max, label, unit, ticks) {
        const ctx = bctx, a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
        ctx.lineWidth = 3; ctx.strokeStyle = '#3a3f4a';
        ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke();
        ctx.lineWidth = 2;
        for (let i = 0; i <= ticks; i++) {
            const a = a0 + (a1 - a0) * i / ticks;
            ctx.strokeStyle = '#6d7480';
            ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * (r - 14), y + Math.sin(a) * (r - 14)); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.stroke();
            ctx.fillStyle = '#8b929d'; ctx.font = '22px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(String(Math.round(max * i / ticks / (label === 'rpm' ? 1000 : 1))), x + Math.cos(a) * (r - 40), y + Math.sin(a) * (r - 40) + 8);
        }
        const a = a0 + (a1 - a0) * Math.min(1, Math.max(0, v / max));
        ctx.strokeStyle = '#ff6a3a'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * (r * 0.25), y + Math.sin(a) * (r * 0.25)); ctx.lineTo(x + Math.cos(a) * (r - 6), y + Math.sin(a) * (r - 6)); ctx.stroke();
        ctx.fillStyle = '#e8eaee'; ctx.font = '600 54px sans-serif';
        ctx.fillText(label === 'rpm' ? '' : String(Math.round(v)), x, y + 18);
        ctx.fillStyle = '#7c838f'; ctx.font = '20px sans-serif'; ctx.fillText(unit, x, y + 48);
    }
    function drawBackdrop() {
        const ctx = bctx;
        ctx.clearRect(0, 0, W, H);
        if (!document.getElementById('showBackdrop').checked) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#0d1424'); g.addColorStop(1, '#05070c');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        const d = car ? car.sim : { speed: 0, rpm: 0, gear: 0, stage: 'P' };
        arcGauge(330, 360, 250, d.speed, 260, 'km/h', 'km/h', 13);
        arcGauge(1590, 360, 250, d.rpm, 6000, 'rpm', '1/min x1000', 6);
        // the car's own badge (a G21 with the M Sport cluster draws its M mark here): a neutral stand-in, not BMW's art
        // (at the place measured on the G21: x 912-1005, y 85-119)
        ctx.fillStyle = '#000'; ctx.fillRect(840, 50, 250, 110);      // black around it, as on the car
        ctx.fillStyle = '#3a3f48'; ctx.fillRect(912, 85, 93, 34);
        ctx.fillStyle = '#d6dae0'; ctx.font = '600 15px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('CAR BADGE', 958, 108);
        // BMW's Auto Hold indicator (green AUTO H over a (P)) at the top right, on black, as on the G21
        // (at the places measured on the G21: AUTO H x 1777-1874, y 175-202; the (P) x 1840-1906, y 214-258; between
        // them BMW's rev-counter rim, x 1764-1819, y 205-269, which the windows must keep covered)
        ctx.fillStyle = '#000'; ctx.fillRect(1740, 130, 180, 160);
        ctx.fillStyle = '#3ddc4a'; ctx.font = '700 30px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('AUTO H', 1825, 202);
        ctx.strokeStyle = '#3ddc4a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(1873, 236, 20, 0, Math.PI * 2); ctx.stroke();
        ctx.font = '700 26px sans-serif'; ctx.fillText('P', 1873, 246);
        ctx.strokeStyle = '#d8dce4'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(1768, 207); ctx.lineTo(1815, 268); ctx.stroke();
        // BMW's lane symbol at the top left, on black (x 66-112, y 150-207 on the G21), and its speedometer rim beside it,
        // which the window must keep covered. A plain stand-in: two lines and a box, not BMW's art
        ctx.fillStyle = '#000'; ctx.fillRect(20, 130, 180, 150);
        ctx.strokeStyle = '#d8dce4'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(132, 250); ctx.lineTo(160, 218); ctx.lineTo(200, 178); ctx.stroke();
        if (car && car.lane) {
            ctx.strokeStyle = ctx.fillStyle = '#3ddc4a'; ctx.lineWidth = 6;
            ctx.beginPath(); ctx.moveTo(69, 158); ctx.lineTo(69, 207); ctx.moveTo(109, 150); ctx.lineTo(109, 207); ctx.stroke();
            ctx.save(); ctx.translate(89, 182); ctx.rotate(0.3); ctx.fillRect(-9, -20, 18, 40); ctx.restore();
        }
        // BMW's speedometer face with its LIM ASSIST symbol (x 307-361, y 365-412 on the G21), its bottom line (y about
        // 645, to a hook at x 751) and the recognized speed-limit sign over that line (ring x 489-582, y 575-665)
        ctx.fillStyle = '#35302f'; ctx.fillRect(230, 300, 230, 170);
        if (!car || car.lim !== 0) {
            ctx.fillStyle = ctx.strokeStyle = car && car.lim === 2 ? '#3ddc4a' : '#c9ccd2'; ctx.font = '700 17px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('LIM', 343, 386);
            if (!car || car.limAssist !== false) ctx.fillText('ASSIST', 334, 408);
            ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(322, 378, 11, Math.PI * 0.75, Math.PI * 1.9); ctx.stroke();
        }
        // the map area (slot 0x100), drawn by BMW
        ctx.fillStyle = '#0c1a2c'; ctx.fillRect(700, 170, 520, 432);
        ctx.fillStyle = '#284a6e'; ctx.font = '22px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('BMW map / assist view', 960, 360);
        // the HMI's right-hand widget, slot 0x200: off screen while the panel shows (cluster-render README)
        const panelOn = scene && (scene.panel.state === 'shown' || scene.panel.state === 'lingering');
        if (!panelOn) {
            ctx.fillStyle = 'rgba(20,32,52,0.95)'; ctx.fillRect(1260, 420, 330, 150);
            ctx.strokeStyle = '#2f4b72'; ctx.strokeRect(1260, 420, 330, 150);
            ctx.fillStyle = '#8fb4ff'; ctx.font = '600 18px sans-serif'; ctx.textAlign = 'left'; ctx.fillText('BC (slot 0x200)', 1280, 450);
            ctx.fillStyle = '#e8eaee'; ctx.font = '30px sans-serif'; ctx.fillText('5.9 l/100 km', 1280, 500);
            ctx.fillStyle = '#9aa1ac'; ctx.font = '22px sans-serif'; ctx.fillText('47 km/h avg', 1280, 540);
        }
        // the bottom strip, with BMW's gear letter at about x 1380-1460
        ctx.fillStyle = '#05070b'; ctx.fillRect(0, 660, W, 60);
        ctx.fillStyle = '#c9ced6'; ctx.font = '26px sans-serif'; ctx.textAlign = 'left';
        ctx.fillText('12:00', 210, 700); ctx.fillText('+4.5°C', 380, 700);
        ctx.textAlign = 'right'; ctx.fillText('640 km', 1340, 700);
        ctx.textAlign = 'center'; ctx.font = '700 30px sans-serif';
        ctx.fillStyle = '#fff'; ctx.fillText(d.stage === 'P' ? 'P' : d.stage === 'D' && d.gear ? ((car && car.program) || 'D') + d.gear : d.stage || 'P', 1420, 702);
        // BMW's bottom line and, over it and the strip's top, the recognized speed-limit sign
        ctx.strokeStyle = '#e6e8ec'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(245, 645); ctx.lineTo(725, 645); ctx.lineTo(751, 617); ctx.stroke();
        if (!car || car.sign !== false) {
            ctx.fillStyle = '#e0242a'; ctx.beginPath(); ctx.arc(536, 620, 45, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#f4f4f4'; ctx.beginPath(); ctx.arc(536, 620, 34, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#16181c'; ctx.font = '500 34px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String((car && car.limit) || 90), 536, 632);
        }
        // BMW's own door picture while a door is open, drawn by the KOMBI under the panel (a stand-in, not BMW's art; at
        // the places fitted on photos of the G21): the car in 3D with the open door red (x 743-1155, y 293-502) and the
        // message bar "Door open." with its small car (x 700-1222, y 602-692) and the warning triangle (1258, 613). BMW
        // takes them away again, the car (doorGone 1) and the bar (2) each at its own time; the odometer is where the bar was, or
        // its seat-belt overview as a bar of its own, 13 px higher (3)
        const bmwDoor = car && car.door && !car.doorGone, bmwCold = car && !car.door && !!car.coldBar, bmwBar = bmwCold || (car && car.door && !(car.doorGone > 1)), belts = car && car.door && car.doorGone === 3;
        if (!bmwBar && !belts) { ctx.fillStyle = '#f2f3f5'; ctx.font = '600 32px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Total 23810 km', 945, 692); }
        if (bmwDoor) {
            ctx.fillStyle = '#04060b'; ctx.fillRect(700, 170, 520, 432);
            const poly = (pts, fill) => { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.fill(); };
            poly([[748, 392], [800, 352], [905, 318], [1040, 302], [1120, 340], [1152, 400], [1150, 452], [1100, 486], [900, 498], [790, 470], [750, 430]], '#74777d');
            poly([[820, 356], [905, 326], [1035, 312], [1100, 345], [1020, 362], [900, 372]], '#9a9da3');
            poly([[842, 372], [900, 376], [1016, 366], [1084, 352], [1096, 392], [1010, 408], [850, 414]], '#23262c');
            poly([[1104, 356], [1146, 404], [1144, 440], [1098, 398]], '#15171b');
            [[838, 474, 30], [1060, 488, 30]].forEach((w) => { ctx.fillStyle = '#17191d'; ctx.beginPath(); ctx.arc(w[0], w[1], w[2], 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = '#b9bcc2'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(w[0], w[1], w[2] - 9, 0, Math.PI * 2); ctx.stroke(); });
            poly([[772, 372], [806, 352], [816, 440], [800, 470], [776, 484], [766, 430]], '#e0242a');       // the open door
            poly([[1108, 446], [1148, 436], [1146, 452], [1110, 462]], '#e0242a');                             // a tail light
            ctx.fillStyle = '#5d6470'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('(stand-in for BMW\'s own door picture)', 955, 536);
        }
        if (bmwBar) {
            // a soft grey plate under a bright lip whose ends slope down
            const bar = ctx.createLinearGradient(0, 606, 0, 694);
            bar.addColorStop(0, '#4a4850'); bar.addColorStop(0.7, '#2b2a30'); bar.addColorStop(1, 'rgba(12,12,16,0)');
            const lip = () => { ctx.moveTo(701, 624); ctx.bezierCurveTo(724, 611, 734, 605, 752, 605); ctx.lineTo(1170, 605); ctx.bezierCurveTo(1188, 605, 1198, 611, 1221, 624); };
            ctx.fillStyle = '#04060b'; ctx.fillRect(694, 624, 534, 96);
            ctx.fillStyle = bar; ctx.beginPath(); lip(); ctx.lineTo(1221, 696); ctx.lineTo(701, 696); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#f4f1ea'; ctx.lineWidth = 6; ctx.beginPath(); lip(); ctx.stroke();
            if (bmwCold) {       // the warning at 3 °C or colder: its place is the door message's, its look a guess
                ctx.strokeStyle = '#ffb819'; ctx.lineWidth = 3;
                for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ctx.beginPath(); ctx.moveTo(744, 660); ctx.lineTo(744 + Math.sin(a) * 17, 660 - Math.cos(a) * 17); ctx.stroke(); }
                ctx.fillStyle = '#f7f5f0'; ctx.font = '700 31px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('+' + car.outside + ' \u00b0C (stand-in)', 969, 671);
            } else {
            // the small car from above, its open doors swung out
            ctx.fillStyle = '#f2f3f5'; ctx.beginPath(); ctx.moveTo(735, 637); ctx.quadraticCurveTo(744, 632, 753, 637); ctx.lineTo(756, 646); ctx.lineTo(756, 680); ctx.quadraticCurveTo(744, 690, 732, 680); ctx.lineTo(732, 646); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#2b2a30'; ctx.fillRect(736, 650, 16, 4); ctx.fillRect(736, 675, 16, 4); ctx.fillRect(735, 657, 2, 14); ctx.fillRect(751, 657, 2, 14);
            ctx.strokeStyle = '#f2f3f5'; ctx.lineWidth = 4;
            [['FL', 730, 653, -1], ['FR', 758, 653, 1], ['RL', 730, 667, -1], ['RR', 758, 667, 1]].forEach((d) => { if (String(car.door).split(' ').indexOf(d[0]) >= 0) { ctx.beginPath(); ctx.moveTo(d[1], d[2]); ctx.lineTo(d[1] + 9 * d[3], d[2] + 6); ctx.stroke(); } });
            ctx.fillStyle = '#f7f5f0'; ctx.font = '700 31px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Door open.', 969, 671);
            ctx.strokeStyle = '#e9ebee'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(1258, 592); ctx.lineTo(1281, 632); ctx.lineTo(1235, 632); ctx.closePath(); ctx.stroke();
            ctx.fillStyle = '#e9ebee'; ctx.font = '700 24px sans-serif'; ctx.fillText('!', 1258, 628);
            }
        }
        if (belts) {
            // measured on a photo: the lip's upper edge at y 589 between x 750 and 1170, a dark line under it, then the plate
            const bar = ctx.createLinearGradient(0, 594, 0, 710);
            bar.addColorStop(0, '#4a4850'); bar.addColorStop(0.7, '#24232a'); bar.addColorStop(1, '#0b0b0e');
            const lip = () => { ctx.moveTo(694, 613); ctx.bezierCurveTo(714, 598, 728, 591.5, 752, 591.5); ctx.lineTo(1168, 591.5); ctx.bezierCurveTo(1192, 591.5, 1206, 598, 1226, 613); };
            ctx.fillStyle = '#04060b'; ctx.fillRect(694, 600, 534, 120);
            ctx.fillStyle = bar; ctx.beginPath(); lip(); ctx.lineTo(1226, 720); ctx.lineTo(694, 720); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = '#f4f1ea'; ctx.lineWidth = 5.4; ctx.beginPath(); lip(); ctx.stroke();
            // a belted figure, and the car from above with its rear seats red (simple shapes, not BMW's art)
            ctx.fillStyle = '#f2f3f5'; ctx.beginPath(); ctx.arc(840, 618, 11, 0, Math.PI * 2); ctx.fill();
            ctx.fillRect(821, 633, 38, 42); ctx.fillRect(824, 678, 13, 30); ctx.fillRect(843, 678, 13, 30);
            ctx.strokeStyle = '#24232a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(818, 670); ctx.lineTo(862, 634); ctx.stroke();
            ctx.fillStyle = '#6b6c72'; ctx.beginPath(); ctx.moveTo(930, 618); ctx.quadraticCurveTo(912, 654, 930, 692); ctx.lineTo(1104, 696); ctx.quadraticCurveTo(1120, 654, 1104, 613); ctx.closePath(); ctx.fill();
            ctx.fillStyle = '#1b1c21'; ctx.fillRect(968, 624, 26, 60);
            ctx.strokeStyle = '#d5d6da'; ctx.lineWidth = 3; ctx.strokeRect(1002, 631, 18, 17); ctx.strokeRect(1002, 662, 18, 17);
            ctx.fillStyle = '#e0242a'; [628, 648, 667].forEach((y) => ctx.fillRect(1038, y, 26, 16));
        }
        // BMW's list (the steering wheel's roller) in slot 0x202: it has the panel's place (a stand-in, not BMW's art)
        if (scene && scene.faults.list) {
            ctx.fillStyle = 'rgba(14,20,34,0.97)'; ctx.fillRect(640, 200, 640, 330);
            ctx.textAlign = 'left'; ctx.font = '30px sans-serif';
            for (let i = 0; i < 5; i++) {
                if (i === 2) { ctx.fillStyle = '#2f5f9e'; ctx.fillRect(640, 220 + i * 60, 640, 54); }
                ctx.fillStyle = i === 2 ? '#ffffff' : '#9aa6b8'; ctx.fillText('Station ' + (i + 1), 680, 258 + i * 60);
            }
        }
        // a Check Control pop-up: drawn by the KOMBI UNDER the panel (cluster-render 0.8.19 notes)
        if (scene && car && car.ccShown) {
            ctx.fillStyle = 'rgba(40,40,46,0.97)'; ctx.fillRect(660, 230, 600, 200);
            ctx.strokeStyle = '#ffb547'; ctx.lineWidth = 3; ctx.strokeRect(660, 230, 600, 200);
            ctx.fillStyle = '#ffb547'; ctx.font = '700 34px sans-serif'; ctx.fillText('Check Control', 960, 300);
            ctx.fillStyle = '#e8eaee'; ctx.font = '26px sans-serif'; ctx.fillText('Emulated message (under the panel)', 960, 360);
        }
    }
    function hoodY(x) { for (let i = 1; i < HOOD.length; i++) if (x <= HOOD[i][0]) { const a = HOOD[i - 1], b = HOOD[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); } return 240; }
    function drawOver() {
        const ctx = octx;
        ctx.clearRect(0, 0, W, H);
        if (document.getElementById('telltales').checked) {
            // telltales are drawn by the KOMBI OVER the panel (cluster-render.conf, verified on the car)
            ctx.fillStyle = '#e0242a';
            ctx.beginPath(); ctx.arc(606, 672, 7, 0, Math.PI * 2); ctx.fill();
            ctx.fillRect(600, 680, 12, 16);
            ctx.strokeStyle = '#e0242a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(594, 684); ctx.lineTo(620, 696); ctx.stroke();
        }
        if (document.getElementById('carview').checked) {
            ctx.fillStyle = 'rgba(0,0,0,0.88)';
            ctx.beginPath(); ctx.moveTo(0, 0);
            for (let x = 0; x <= W; x += 10) ctx.lineTo(x, hoodY(x));
            ctx.lineTo(W, 0); ctx.closePath(); ctx.fill();
            ctx.strokeStyle = 'rgba(255,170,60,0.35)'; ctx.lineWidth = 1.5;
            ctx.beginPath(); for (let x = 0; x <= W; x += 10) ctx[x ? 'lineTo' : 'moveTo'](x, hoodY(x)); ctx.stroke();
        }
    }

    /* ---------------- the stream, the chips, the controls ---------------- */
    function chips() {
        const el = document.getElementById('chips');
        if (!scene) { el.innerHTML = '<span class="chip bad">no data</span>'; return; }
        const st = scene.panel.state, ours = scene.clients.find((c) => c.app === 'markwwd_mtrack');
        const layers = ours ? ours.layers : [];
        const shown = layers.filter((l) => l.state === 'shown').length, err = layers.filter((l) => l.state === 'error').length;
        const items = [
            ['panel ' + st + (scene.panel.holder ? ' (' + scene.panel.holder + ')' : ''), st === 'shown' ? 'ok' : st === 'lingering' ? 'warn' : ''],
            [(ours ? layers.length : 0) + ' layers, ' + shown + ' shown' + (err ? ', ' + err + ' error' : ''), err ? 'bad' : ''],
            [scene.pixelKB + ' KB pixel memory', ''],
            [Math.round(scene.bytesPerSec / 1024 * 10) / 10 + ' KB/s', ''],
            [app ? 'app: ' + app.text : 'app: not connected', app && app.showing ? 'ok' : 'warn'],
        ];
        el.innerHTML = items.map((i) => '<span class="chip ' + i[1] + '">' + i[0] + '</span>').join('');
        const why = document.getElementById('why');
        why.textContent = app ? 'M Track: ' + app.text + (app.bc ? '  |  BC: ' + (app.bc.mode || '') + ' ' + (app.bc.page || '') + ' (' + app.bc.clicks + ' clicks)' : '') +
            (app.renderer && app.renderer.layerError ? '  |  ' + app.renderer.layerError : '') : '';
    }
    let logText = '';
    const es = new EventSource('/events');
    es.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.t !== 'scene') return;
        scene = m.scene; car = m.car; app = m.app;
        if (m.logs) { const t = m.logs.join('\n'); if (t !== logText) { logText = t; const el = document.getElementById('log'); el.textContent = t; el.scrollTop = 1e9; } }
        if (m.centre && !document.querySelector('#centre iframe') && Q.get('only') !== '1') {
            document.getElementById('centre').innerHTML = '<a href="' + m.centre + '" target="_blank">Centre screen (MGU App Kit emulator)</a><iframe src="' + m.centre + '"></iframe>';
        }
        document.querySelectorAll('[data-f]').forEach((b) => b.classList.toggle('on', !!scene.faults[b.dataset.f]));
        document.querySelectorAll('[data-l]').forEach((b) => b.classList.toggle('on', !!(car.lost && car.lost[b.dataset.l])));
        // the toggles follow the emulator's state (a reload or a scripted run changes it too)
        const state = { night: car.dayNight === 'NACHT', cold: !!car.cold, tyreLow: !!car.tyreLow, kill: !!car.kill, noSign: car.sign === false, door: !!car.door };
        document.querySelectorAll('[data-t]').forEach((b) => { toggles[b.dataset.t] = !!state[b.dataset.t]; b.classList.toggle('on', toggles[b.dataset.t]); });
        if (car.anims !== undefined) document.getElementById('anims').checked = !!car.anims;
        window.__emu.scene = scene; window.__emu.app = app; window.__emu.car = car; window.__emu.ready = true;
    };
    function frame() {
        drawBackdrop();
        drawPanel();
        drawOver();
        chips();
        window.__emu.frames++;
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    const post = (m) => fetch('/control', { method: 'POST', body: JSON.stringify(m) });
    window.__emu.post = post;
    document.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => post(JSON.parse(b.dataset.c))));
    const toggles = {};
    document.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => {
        const k = b.dataset.t; toggles[k] = !toggles[k]; b.classList.toggle('on', toggles[k]);
        post({ action: k, value: toggles[k], on: toggles[k] });
    }));
    document.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => post({ action: 'fault', value: b.dataset.f, on: !(scene && scene.faults[b.dataset.f]) })));
    document.querySelectorAll('[data-l]').forEach((b) => b.addEventListener('click', () => post({ action: 'lose', value: b.dataset.l, on: !(car && car.lost && car.lost[b.dataset.l]) })));
    document.getElementById('anims').addEventListener('change', (e) => post({ action: 'anims', on: e.target.checked }));
    document.querySelectorAll('.manual input').forEach((inp) => {
        const out = inp.parentElement.querySelector('output');
        const upd = () => {
            out.textContent = inp.value;
            const m = {};
            document.querySelectorAll('.manual input').forEach((i) => { m[i.id.slice(2)] = Number(i.value); });
            m.stage = m.gear > 0 ? 'D' : 'P';
            m.coolant = 90; m.range = Math.round(m.fuelL * 100 / 5.9);
            post({ action: 'manual', value: m });
        };
        inp.addEventListener('input', upd);
        out.textContent = inp.value;
    });
})();
