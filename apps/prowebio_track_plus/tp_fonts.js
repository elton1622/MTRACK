'use strict';
/**
 * tp_fonts.js - M Track's two distance-field faces (tools/bake_font.py): measuring, layout, and the glyph table
 * in cluster-render's font format. Node 8.
 *
 *   const F = require('./tp_fonts');
 *   F.num, F.lbl                 { name, size, line, ascent, capHeight, sdf, w, h, glyphs, kerning, pixels() }
 *   F.width(face, str, capPx, spacing)        the string's width in px when its capitals are capPx tall
 *   F.textBox(face, capPx, baseline)          { size, top }: a text layer's size (line height) and rect top
 *   F.glyphTable(face) / F.kerningTable(face) the strings for cluster-render's `font` op
 */
const num = require('./tp_font_num');
const lbl = require('./tp_font_lbl');

function prepare(f) {
    let px = null;
    f.pixels = () => {
        if (px) return px;
        px = Buffer.from(f.data, 'base64');
        // Offset the label contours by just under one atlas pixel for the heavier panel lettering.
        if (f === lbl) for (let i = 0; i < px.length; i++) if (px[i]) px[i] = Math.min(255, px[i] + 21);
        return px;
    };
    // cluster-render takes whole atlas pixels only (`code:x,y,w,h,left,top,advance`, `first,second:amount`, all
    // integers: anything else refuses the font, and with it every text layer). Round the baked metrics once, here, so
    // the service and M Track's own layout (widths, glyph cells, sheets) measure the same: under half an atlas pixel a
    // glyph, a fraction of a screen pixel at the sizes the theme draws.
    Object.keys(f.glyphs).forEach((c) => { f.glyphs[c] = f.glyphs[c].map((v) => Math.round(v)); });
    f.kern = Object.create(null);
    Object.keys(f.kerning || {}).forEach((k) => { const v = Math.round(f.kerning[k]); if (v) f.kern[k] = v; });
    return f;
}
prepare(num);
prepare(lbl);

/** Code points of a string (Node 8 has for..of over strings). */
function codes(str) {
    const out = [];
    for (const ch of String(str)) out.push(ch.codePointAt(0));
    return out;
}

/** Width in atlas px at the face's own size (advances, kerning, spacing in atlas px between characters). */
function rawWidth(face, str, spacingAtlas) {
    const cs = codes(str);
    let w = 0;
    for (let i = 0; i < cs.length; i++) {
        const g = face.glyphs[cs[i]] || face.glyphs[32];
        w += g ? g[6] : 0;
        if (i + 1 < cs.length) {
            w += face.kern[cs[i] + ',' + cs[i + 1]] || 0;
            w += spacingAtlas || 0;
        }
    }
    return w;
}

/** Width in screen px with capitals capPx tall, spacing px between characters. */
function width(face, str, capPx, spacing) {
    const k = capPx / face.capHeight;
    const n = codes(str).length;
    return rawWidth(face, str, 0) * k + (spacing || 0) * Math.max(0, n - 1);
}

/** A text layer for capitals capPx tall on baseline: its size (line height in px) and its rect's top. */
function textBox(face, capPx, baseline) {
    const k = capPx / face.capHeight;
    return { size: face.line * k, top: baseline - face.ascent * k, scale: k };
}

/** The glyph table in cluster-render's format: `code:x,y,w,h,left,top,advance`, whole numbers, space-separated. */
function glyphTable(face) {
    return Object.keys(face.glyphs).map((c) => c + ':' + face.glyphs[c].slice(0, 7).map((v) => Math.round(v)).join(',')).join(' ');
}
/** The kerning table: `first,second:amount`, whole numbers. */
function kerningTable(face) {
    return Object.keys(face.kern).map((k) => k + ':' + Math.round(face.kern[k])).join(' ');
}
/** Whether every character of str is in the face (a text layer advances past a missing one). */
function covers(face, str) { return codes(str).every((c) => !!face.glyphs[c]); }

/**
 * Wide TRACK numerals for the rev scale, gear and speed. Pack their distance
 * fields into the unused end of the numeric atlas, with no extra GL texture.
 * Keep the original text face and metrics for the smaller BC values.
 */
function trackFace() {
    const cap = 48, pad = 6, stride = 73, startX = 1290, startY = 138;
    const px = num.pixels(), glyphs = {};
    if (startX + stride * 10 > num.w || startY + cap + pad * 2 > num.h) throw new Error('TRACK atlas bounds');
    Object.keys(num.glyphs).forEach((key) => {
        const g = num.glyphs[key];
        if (g[0] + g[2] > startX && g[1] + g[3] > startY) throw new Error('TRACK atlas overlap');
    });
    const min = Math.min, max = Math.max, abs = Math.abs;
    function box(x, y, w, h, r) {
        const dx = abs(x) - w + r, dy = abs(y) - h + r;
        return min(max(dx, dy), 0) + Math.sqrt(max(dx, 0) * max(dx, 0) + max(dy, 0) * max(dy, 0)) - r;
    }
    function distance(n, x, y) {
        if (n === 1) return min(box(x - 11, y, 10, 28, 1), box(x, y + 23 - max(0, -x) * 0.057, 21, 5, 1));
        if (n === 4) {
            const diag = max(abs(x + 0.99 * y + 11) * 0.71 - 6, -28 - y, y - 10, -35 - x);
            return min(diag, box(x - 17, y, 8, 28, 1), box(x, y - 11, 35, 5, 1), box(x - 14, y + 23, 8, 5, 1));
        }
        if (n === 7) return min(box(x, y + 23, 33, 5, 1), max(abs(x + 0.58 * y - 11) - 8, -24 - y, y - 28, x - 33));
        const bow = 1.5 * (x / 33) * (x / 33);
        const outer = box(x, y, 33, 28 - bow, 4.2);
        if (n === 0) return max(outer, -box(x, y, 18, 18 - 0.3 * bow, 1.2));
        if (n === 8) return max(outer, -box(x, abs(y) - 11.6, 18, 7.0, 1.2), -box(abs(x) - 33, y, 4, 1.8, 1.4));
        if (n === 6 || n === 9) {
            if (n === 9) { x = -x; y = -y; }
            return max(outer, -box(x, y - 10, 18, 8.3, 1.4), -box(x - 13, y + 13, 31, 5.3, 1.1));
        }
        if (n === 3) {
            const bars = min(abs(abs(y) - 23) - 5, max(abs(y) - 4.5, -x - 11));
            return max(outer, min(bars, 18 - x));
        }
        if (n === 5) x = -x;
        return max(outer, -box(x + 12, y + 11.5, 30, 7, 1), -box(x - 12, y - 11.5, 30, 7, 1));
    }
    for (let n = 0; n < 10; n++) {
        const x0 = startX + n * stride, w = (n === 1 ? 36 : 60) + pad * 2;
        for (let y = 0; y < cap + pad * 2; y++) for (let x = 0; x < w; x++) {
            const d = distance(n, (x + 0.5 - w / 2) * 56 / cap, (y + 0.5 - cap / 2 - pad) * 56 / cap) * cap / 56;
            px[(y + startY) * num.w + x + x0] = max(0, min(255, Math.round(127.5 - d * 127.5 / pad)));
        }
        glyphs[48 + n] = [x0, startY, w, cap + pad * 2, 3 - pad, 0, w - pad * 2 + 6];
    }
    return { capHeight: cap, ascent: cap + pad, sdf: pad, glyphs, kern: {}, w: num.w, h: num.h, pixels: num.pixels };
}
const track = trackFace();

module.exports = { num, lbl, track, codes, rawWidth, width, textBox, glyphTable, kerningTable, covers };
