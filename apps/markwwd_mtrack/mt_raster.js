'use strict';
/**
 * mt_raster.js - a small anti-aliased rasteriser for one-channel (R8) coverage sheets: the static art the
 * shaders colour (numerals, ticks, labels, icons). Runs once per configuration on the head unit, in well
 * under 100 ms. Node 8, no dependencies.
 *
 *   const s = new Sheet(w, h, ox, oy);    a sheet covering panel px (ox, oy) .. (ox + w, oy + h)
 *   s.text(face, str, x, baseline, capPx, { align, spacing, expand, fit })     panel coordinates; fit: this wide
 *   s.line(x0, y0, x1, y1, width), s.disc(cx, cy, r), s.ring(cx, cy, r, width), s.poly(points, width)
 *   s.data                                 Buffer of w * h coverage bytes (0..255)
 */
const F = require('./mt_fonts');

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

class Sheet {
    constructor(w, h, ox, oy) {
        this.w = w; this.h = h; this.ox = ox || 0; this.oy = oy || 0;
        this.data = Buffer.alloc(w * h);
    }
    /** Coverage c (0..1) at sheet pixel (x, y): kept as the larger of what is there and c. */
    plot(x, y, c) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h || c <= 0) return;
        const i = y * this.w + x, v = Math.round(clamp01(c) * 255);
        if (v > this.data[i]) this.data[i] = v;
    }
    /** A box of panel px to scan (clipped to the sheet). */
    _box(x0, y0, x1, y1) {
        return [Math.max(0, Math.floor(x0 - this.ox)), Math.max(0, Math.floor(y0 - this.oy)),
            Math.min(this.w - 1, Math.ceil(x1 - this.ox)), Math.min(this.h - 1, Math.ceil(y1 - this.oy))];
    }
    /** A segment of the given width (round caps), anti-aliased by its distance field. */
    line(xa, ya, xb, yb, width) {
        const hw = width / 2, b = this._box(Math.min(xa, xb) - hw - 1, Math.min(ya, yb) - hw - 1, Math.max(xa, xb) + hw + 1, Math.max(ya, yb) + hw + 1);
        const dx = xb - xa, dy = yb - ya, L2 = dx * dx + dy * dy || 1e-9;
        for (let y = b[1]; y <= b[3]; y++) {
            for (let x = b[0]; x <= b[2]; x++) {
                const px = x + 0.5 + this.ox, py = y + 0.5 + this.oy;
                const t = clamp01(((px - xa) * dx + (py - ya) * dy) / L2);
                const ex = px - (xa + t * dx), ey = py - (ya + t * dy);
                this.plot(x, y, hw + 0.5 - Math.sqrt(ex * ex + ey * ey));
            }
        }
    }
    /**
     * A soft glow around what is drawn in the rows from y0 on, h of them: its blur (sigma in px) at `k` of its strength, under the
     * drawing itself, gone at the edges of those rows.
     */
    glow(y0, h, sigma, k) {
        const n = Math.ceil(sigma * 3), w = this.w, g = [], src = new Float32Array(w * h), mid = new Float32Array(w * h);
        let sum = 0;
        for (let i = -n; i <= n; i++) { const v = Math.exp(-i * i / (2 * sigma * sigma)); g.push(v); sum += v; }
        for (let i = 0; i < w * h; i++) src[i] = this.data[y0 * w + i] / 255;
        const pass = (from, to, dx, dy) => {
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
                let v = 0;
                for (let i = -n; i <= n; i++) { const a = x + i * dx, b = y + i * dy; if (a >= 0 && b >= 0 && a < w && b < h) v += from[b * w + a] * g[i + n]; }
                to[y * w + x] = v / sum;
            }
        };
        pass(src, mid, 1, 0); pass(mid, src, 0, 1);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) this.plot(x, y0 + y, k * src[y * w + x] * clamp01(Math.min(x, y, w - 1 - x, h - 1 - y) / 3));
    }
    poly(pts, width) { for (let i = 1; i < pts.length; i++) this.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], width); }
    disc(cx, cy, r) {
        const b = this._box(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1);
        for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) {
            const ex = x + 0.5 + this.ox - cx, ey = y + 0.5 + this.oy - cy;
            this.plot(x, y, r + 0.5 - Math.sqrt(ex * ex + ey * ey));
        }
    }
    ring(cx, cy, r, width) {
        const b = this._box(cx - r - width, cy - r - width, cx + r + width, cy + r + width);
        for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) {
            const ex = x + 0.5 + this.ox - cx, ey = y + 0.5 + this.oy - cy;
            this.plot(x, y, width / 2 + 0.5 - Math.abs(Math.sqrt(ex * ex + ey * ey) - r));
        }
    }
    /** A filled convex polygon (points in order), anti-aliased by the distance to its nearest edge. */
    fill(pts) {
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        pts.forEach((p) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
        const b = this._box(x0 - 1, y0 - 1, x1 + 1, y1 + 1);
        // signed distance to an edge's line; the sign that makes the centroid inside is "inside"
        const edge = (a, c, px, py) => {
            const ex = c[0] - a[0], ey = c[1] - a[1], L = Math.sqrt(ex * ex + ey * ey) || 1e-9;
            return (ex * (py - a[1]) - ey * (px - a[0])) / L;
        };
        let mx = 0, my = 0;
        pts.forEach((p) => { mx += p[0] / pts.length; my += p[1] / pts.length; });
        const sgn = edge(pts[0], pts[1], mx, my) >= 0 ? 1 : -1;
        for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) {
            const px = x + 0.5 + this.ox, py = y + 0.5 + this.oy;
            let d = 1e9;
            for (let i = 0; i < pts.length; i++) d = Math.min(d, sgn * edge(pts[i], pts[(i + 1) % pts.length], px, py));
            this.plot(x, y, d + 0.5);
        }
    }
    /** Text from a distance-field face, capitals capPx tall, on the baseline; returns its width. */
    text(face, str, x, baseline, capPx, opts) {
        opts = opts || {};
        const k = capPx / face.capHeight, natural = F.width(face, str, capPx, opts.spacing || 0);
        // fit: drawn narrower (or wider) to be that many px wide
        const sx = opts.fit ? opts.fit / natural : 1, kx = k * sx, sp = (opts.spacing || 0) * sx, w = natural * sx;
        let pen = opts.align === 'center' ? x - w / 2 : opts.align === 'right' ? x - w : x;
        const px = face.pixels(), AW = face.w, AH = face.h, top = baseline - face.ascent * k;
        const aa = 0.5 / (face.sdf * 2 * k) * 1.6;     // about one screen pixel of edge, in field units
        // Optional outline expansion in screen pixels, local to this run of type.
        const threshold = 0.5 - (opts.expand || 0) / (2 * face.sdf * k);
        const cs = F.codes(str);
        for (let n = 0; n < cs.length; n++) {
            const g = face.glyphs[cs[n]] || face.glyphs[32];
            if (!g) continue;
            const gx = g[0], gy = g[1], gw = g[2], gh = g[3];
            if (gw && gh) {
                const dx0 = pen + g[4] * kx, dy0 = top + g[5] * k, dw = gw * kx, dh = gh * k;
                const b = this._box(dx0, dy0, dx0 + dw, dy0 + dh);
                for (let y = b[1]; y <= b[3]; y++) for (let xx = b[0]; xx <= b[2]; xx++) {
                    // the pixel's centre in atlas px, sampled bilinear
                    const ux = gx + ((xx + 0.5 + this.ox) - dx0) / kx - 0.5, uy = gy + ((y + 0.5 + this.oy) - dy0) / k - 0.5;
                    if (ux < gx - 0.5 || uy < gy - 0.5 || ux > gx + gw - 0.5 || uy > gy + gh - 0.5) continue;
                    const ix = Math.max(0, Math.min(AW - 2, Math.floor(ux))), iy = Math.max(0, Math.min(AH - 2, Math.floor(uy)));
                    const fx = clamp01(ux - ix), fy = clamp01(uy - iy), i0 = iy * AW + ix;
                    const v = ((px[i0] * (1 - fx) + px[i0 + 1] * fx) * (1 - fy) + (px[i0 + AW] * (1 - fx) + px[i0 + AW + 1] * fx) * fy) / 255;
                    const t = clamp01((v - (threshold - aa)) / (2 * aa));
                    this.plot(xx, y, t * t * (3 - 2 * t));
                }
            }
            pen += g[6] * kx + sp + (n + 1 < cs.length ? (face.kern[cs[n] + ',' + cs[n + 1]] || 0) * kx : 0);
        }
        return w;
    }
}

module.exports = { Sheet };
