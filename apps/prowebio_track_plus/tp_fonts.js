'use strict';
/**
 * tp_fonts.js - Track+'s two distance-field faces (tools/bake_font.py): measuring, layout, and the glyph table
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
    f.pixels = () => { if (!px) px = Buffer.from(f.data, 'base64'); return px; };
    f.kern = Object.create(null);
    Object.keys(f.kerning || {}).forEach((k) => { f.kern[k] = f.kerning[k]; });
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

function glyphTable(face) {
    return Object.keys(face.glyphs).map((c) => c + ':' + face.glyphs[c].map((v) => Math.round(v * 100) / 100).join(',')).join(' ');
}
function kerningTable(face) {
    return Object.keys(face.kern).map((k) => k + ':' + face.kern[k]).join(' ');
}
/** Whether every character of str is in the face (a text layer advances past a missing one). */
function covers(face, str) { return codes(str).every((c) => !!face.glyphs[c]); }

module.exports = { num, lbl, codes, rawWidth, width, textBox, glyphTable, kerningTable, covers };
