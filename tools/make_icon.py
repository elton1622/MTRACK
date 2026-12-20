#!/usr/bin/env python3
"""Draw M Track's app icon: apps/prowebio_track_plus/icon.png (140 x 140, transparent).

Original artwork in the manner of iDrive 7's own app icons (bright silver-white line art, no tile): the theme's two
mirrored rev brackets, traced with the same contour as the cluster's (tp_config BRACKET: a band whose outer edge
bends outward at mid-scale and tapers to both ends), a chrome outer edge, a graphite band with level ticks, the red
pointer bars high on the scale, and the centre rule between them. No BMW logo or M stripes. Drawn 4x larger and scaled
down for clean edges. Needs Pillow.
"""
import math, os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'apps', 'prowebio_track_plus', 'icon.png')
S = 4                     # supersampling
N = 140 * S

# the cluster's bracket (tp_config.BRACKET), left one, in panel px
BEND_X, BEND_Y, TOP, BOT = 540.0, 360.0, 117.0, 603.0
UP, DN = (40.0, 0.70, 40.0, 1.5), (22.0, 0.44, 40.0, 1.3)     # a, b, end width, taper power
W_BEND = 70.0


def outer_x(y):
    a, b = (UP if y < BEND_Y else DN)[:2]
    dy = y - BEND_Y
    return BEND_X + math.sqrt(a * a + b * b * dy * dy) - a


def width(y):
    h = UP if y < BEND_Y else DN
    u = min(1.0, abs(y - BEND_Y) / ((BEND_Y - TOP) if y < BEND_Y else (BOT - BEND_Y)))
    return (W_BEND - (W_BEND - h[2]) * u ** h[3]) * 1.45      # bolder than the cluster's, to read at list size


# panel px -> icon px (the left bracket; the right one mirrors about the icon's centre)
SC = 118.0 / (BOT - TOP)          # the bracket 118 px tall
X0 = 7.0                          # its outer edge at the bend, px from the icon's left


def P(x, y):
    return ((X0 + (x - BEND_X) * SC) * S, (11.0 + (y - TOP) * SC) * S)


def mirror(pts):
    return [(N - x, y) for (x, y) in pts]


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(len(a)))


def main():
    ys = [TOP + (BOT - TOP) * i / 120.0 for i in range(121)]
    outer = [P(outer_x(y), y) for y in ys]
    inner = [P(outer_x(y) + width(y), y) for y in ys]
    band = outer + inner[::-1]

    img = Image.new('RGBA', (N, N), (0, 0, 0, 0))

    # a soft shadow under the whole glyph, as BMW's icons sit on the dark HMI
    shadow = Image.new('L', (N, N), 0)
    sd = ImageDraw.Draw(shadow)
    for side in (band, mirror(band)):
        sd.polygon(side, fill=150)
    shadow = shadow.filter(ImageFilter.GaussianBlur(5 * S))
    img.paste(Image.new('RGBA', (N, N), (0, 0, 0, 255)), (0, 2 * S), shadow)

    # the bands: graphite, lighter toward the outer edge
    fill = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    grad = Image.new('RGBA', (N, N))
    gd = ImageDraw.Draw(grad)
    for y in range(N):
        gd.line([(0, y), (N, y)], fill=lerp((150, 158, 172, 255), (64, 70, 82, 255), y / N))
    mask = Image.new('L', (N, N), 0)
    md = ImageDraw.Draw(mask)
    for side in (band, mirror(band)):
        md.polygon(side, fill=235)
    fill.paste(grad, (0, 0), mask)
    img = Image.alpha_composite(img, fill)

    # the red zone near the top, along the outer edge, and the pointer bars at about 3/4 of the scale
    zone = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    zd = ImageDraw.Draw(zone)
    zy = [TOP + (BOT - TOP) * i / 40.0 for i in range(0, 9)]           # the top fifth
    for side_pts in (lambda p: p, mirror):
        o = [P(outer_x(y), y) for y in zy]
        m = [P(outer_x(y) + width(y) * 0.45, y) for y in zy]
        zd.polygon(side_pts(o + m[::-1]), fill=(226, 38, 44, 230))
    img = Image.alpha_composite(img, zone)

    d = ImageDraw.Draw(img)
    # level ticks inward from the outer edge, every eighth of the scale
    for i in range(1, 8):
        y = BOT - (BOT - TOP) * i / 8.0
        x0, w = outer_x(y), width(y)
        a, b = P(x0 + 3, y), P(x0 + w * (0.5 if i % 2 == 0 else 0.32), y)
        col = (255, 255, 255, 235) if i < 7 else (255, 170, 160, 235)
        d.line([a, b], fill=col, width=int(1.6 * S))
        d.line(mirror([a, b]), fill=col, width=int(1.6 * S))

    # the pointer: a red bar across each band, with a glow
    py = BOT - (BOT - TOP) * 0.72
    glow = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    gl = ImageDraw.Draw(glow)
    for side in (lambda p: p, mirror):
        a, b = P(outer_x(py) - 4, py), P(outer_x(py) + width(py) + 4, py)
        gl.line(side([a, b]), fill=(255, 40, 40, 200), width=int(7 * S))
    glow = glow.filter(ImageFilter.GaussianBlur(3 * S))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    for side in (lambda p: p, mirror):
        a, b = P(outer_x(py) - 2, py), P(outer_x(py) + width(py) + 2, py)
        d.line(side([a, b]), fill=(250, 52, 48, 255), width=int(4.2 * S))
        d.line(side([a, b]), fill=(255, 196, 186, 255), width=int(1.4 * S))

    # the chrome outer edge: white at the top to silver at the bottom, and a faint inner edge
    for i in range(len(outer) - 1):
        t = i / (len(outer) - 1)
        col = lerp((255, 255, 255, 255), (176, 184, 196, 255), t)
        for side in (lambda p: p, mirror):
            seg = side([outer[i], outer[i + 1]])
            d.line(seg, fill=col, width=int(3.8 * S))
            iseg = side([inner[i], inner[i + 1]])
            d.line(iseg, fill=(210, 216, 226, 120), width=int(1.2 * S))
    # round caps at the ends of the edge
    for p in (outer[0], outer[-1]):
        for q in (p, mirror([p])[0]):
            r = 1.5 * S
            d.ellipse([q[0] - r, q[1] - r, q[0] + r, q[1] + r], fill=(235, 238, 244, 255))

    # the centre rule with brighter ends, as under the cluster's gear
    cy = P(0, BEND_Y + 10)[1]
    x1, x2 = 50 * S, N - 50 * S
    d.line([(x1, cy), (x2, cy)], fill=(214, 220, 230, 230), width=int(2.4 * S))
    for xa, xb in ((x1, x1 + 10 * S), (x2 - 10 * S, x2)):
        d.line([(xa, cy), (xb, cy)], fill=(255, 255, 255, 255), width=int(4.0 * S))

    img = img.resize((140, 140), Image.LANCZOS)
    img.save(OUT)
    print('icon:', OUT)


if __name__ == '__main__':
    main()
