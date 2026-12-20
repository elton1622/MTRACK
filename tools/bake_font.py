#!/usr/bin/env python3
"""Bake M Track's signed-distance-field glyph atlases.

    python3 tools/bake_font.py            # writes apps/prowebio_track_plus/tp_font_num.js and tp_font_lbl.js

The car never rasterises fonts. Here, at build time on the developer's machine, each glyph is drawn large,
turned into a signed distance field (0.5 on the outline, `sdf` atlas px either side) and packed into one R8
atlas per face. The table uses cluster-render's font format (PROTOCOL.md "Text"):
`code -> [x, y, w, h, left, top, advance]` in atlas px, `line` the line height. Text layers and M Track's own
digit shader both read it.

Source faces: Saira (variable, at weight 700 / width 125) and Saira Semi Condensed Regular, SIL Open Font
License 1.1 (tools/fonts-src/). The
atlases are renderings for this app only: the font files themselves are not modified or redistributed under
the reserved name.

Needs Pillow, numpy and scipy (pip install pillow numpy scipy).
"""
import base64, json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'fonts-src')
OUT = os.path.join(ROOT, 'apps', 'prowebio_track_plus')

FACES = {
    # big readouts: gear, speed, scale numerals, panel values. Saira at weight 700, width 125: wide and square,
    # the closest open face to an M cluster's numerals. 128 px em, 12 px field: sharp from about 20 to 320 px.
    'num': {'file': 'Saira-Variable.ttf', 'axes': [700, 125], 'size': 128, 'sdf': 12, 'atlas': (2048, 512),
            'chars': '0123456789.,:-+%/ PRNDSMEFLHC°–'},
    # labels and units: printable ASCII and a few symbols. 52 px em, 7 px field.
    'lbl': {'file': 'SairaSemiCondensed-Regular.ttf', 'size': 52, 'sdf': 7, 'atlas': (1024, 512),
            'chars': ''.join(chr(c) for c in range(32, 127)) + '°·×–…’'},
}
SS = 4   # supersampling of the source raster before the distance transform


def load(path, size, axes):
    f = ImageFont.truetype(path, size)
    if axes:
        f.set_variation_by_axes(axes)
    return f


def glyph_field(font, ch, size, spread):
    """The glyph's SDF tile (uint8) and its box relative to the pen at the baseline, in base px."""
    big = load(font.path, size * SS, font.axes)
    l, t, r, b = big.getbbox(ch, anchor='ls')     # left, top (negative: above baseline), right, bottom
    if r <= l or b <= t:
        return None, None
    pad = spread * SS
    w, h = r - l + 2 * pad, b - t + 2 * pad
    img = Image.new('L', (w, h), 0)
    ImageDraw.Draw(img).text((pad - l, pad - t), ch, font=big, fill=255, anchor='ls')
    a = np.asarray(img).astype(np.float32) / 255.0
    inside = a > 0.5
    # distance to the other side, in supersampled px; the sub-pixel coverage refines the edge
    d_out = ndimage.distance_transform_edt(~inside)
    d_in = ndimage.distance_transform_edt(inside)
    sd = (d_out - d_in) - (a - 0.5) * 0.9          # >0 outside
    sd = sd / SS                                     # base px
    val = np.clip(0.5 - sd / (2.0 * spread), 0.0, 1.0)
    # downsample by SS with a box filter (the field is smooth, so this is a good resample)
    hh, ww = (h // SS) * SS, (w // SS) * SS
    val = val[:hh, :ww].reshape(hh // SS, SS, ww // SS, SS).mean(axis=(1, 3))
    tile = (val * 255.0 + 0.5).astype(np.uint8)
    box = {'left': l / SS - spread, 'top': t / SS - spread}
    return tile, box


def bake(name, cfg):
    path = os.path.join(SRC, cfg['file'])
    font = load(path, cfg['size'], cfg.get('axes'))
    font.path = path
    font.axes = cfg.get('axes')
    size, spread = cfg['size'], cfg['sdf']
    ascent, descent = font.getmetrics()
    line = ascent + descent
    W, H = cfg['atlas']
    atlas = np.zeros((H, W), np.uint8)
    glyphs = {}
    x = y = 1
    row_h = 0
    for ch in cfg['chars']:
        adv = font.getlength(ch)
        tile, box = glyph_field(font, ch, size, spread)
        code = str(ord(ch))
        if tile is None:              # a space: advance only
            glyphs[code] = [0, 0, 0, 0, 0, 0, round(adv, 2)]
            continue
        th, tw = tile.shape
        if x + tw + 1 > W:
            x, y, row_h = 1, y + row_h + 1, 0
        if y + th + 1 > H:
            raise SystemExit('%s: atlas %dx%d too small' % (name, W, H))
        atlas[y:y + th, x:x + tw] = tile
        # cluster-render: offset from the pen (left) and from the line's top (top), in atlas px
        top = ascent + box['top']
        glyphs[code] = [x, y, tw, th, round(box['left'], 2), round(top, 2), round(adv, 2)]
        x += tw + 1
        row_h = max(row_h, th)
    used_h = y + row_h + 1
    # trim the atlas height to a multiple of 4 that holds every glyph
    H2 = min(H, ((used_h + 3) // 4) * 4)
    atlas = atlas[:H2]
    # kerning from the shaping engine: advance of the pair minus both advances
    kerning = {}
    letters = [c for c in cfg['chars'] if c.strip()]
    for a in letters:
        for b in letters:
            k = font.getlength(a + b) - font.getlength(a) - font.getlength(b)
            if abs(k) >= 0.5:
                kerning['%d,%d' % (ord(a), ord(b))] = round(k, 1)
    cap = font.getbbox('H', anchor='ls')
    xh = font.getbbox('x', anchor='ls')
    data = {
        'name': name,
        'face': os.path.splitext(cfg['file'])[0] + (' wght %d wdth %d' % tuple(cfg['axes']) if cfg.get('axes') else ''),
        'size': size, 'line': line, 'ascent': ascent, 'descent': descent,
        'capHeight': -cap[1], 'xHeight': -xh[1],
        'sdf': spread, 'w': W, 'h': H2,
        'glyphs': glyphs, 'kerning': kerning,
        'data': base64.b64encode(atlas.tobytes()).decode('ascii'),
    }
    js = ("'use strict';\n"
          "/* Generated by tools/bake_font.py - do not edit. Signed-distance-field atlas rendered from\n"
          " * %s (SIL Open Font License 1.1, see NOTICE). R8, %dx%d, field %d px. */\n"
          "module.exports = %s;\n") % (data['face'], W, H2, spread, json.dumps(data, separators=(',', ':')))
    out = os.path.join(OUT, 'tp_font_%s.js' % name)
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(js)
    Image.fromarray(atlas).save(os.path.join(HERE, 'fonts-src', 'preview_%s.png' % name))
    print('%s: %d glyphs, %d kerning pairs, atlas %dx%d (%d KB), line %d, cap %d -> %s'
          % (name, len(glyphs), len(kerning), W, H2, W * H2 // 1024, line, data['capHeight'], os.path.relpath(out, ROOT)))


if __name__ == '__main__':
    for n in (sys.argv[1:] or FACES.keys()):
        bake(n, FACES[n])
