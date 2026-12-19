#!/usr/bin/env python3
"""Draw Track+'s app icon: apps/prowebio_track_plus/icon.png (140 x 140, transparent corners).

Original artwork: a graphite tile, the theme's two mirrored segmented RPM blades (white, amber, red at the top)
and a plus between them. Drawn 4x larger and scaled down for clean edges. Needs Pillow.
"""
import math, os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'apps', 'prowebio_track_plus', 'icon.png')
S = 4
N = 140 * S


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def main():
    img = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    # the tile: a vertical graphite gradient in a rounded square
    tile = Image.new('RGBA', (N, N), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    for y in range(N):
        c = lerp((34, 36, 42, 255), (10, 11, 14, 255), y / N)
        td.line([(0, y), (N, y)], fill=c)
    mask = Image.new('L', (N, N), 0)
    ImageDraw.Draw(mask).rounded_rectangle([2 * S, 2 * S, N - 2 * S, N - 2 * S], radius=30 * S, fill=255)
    img.paste(tile, (0, 0), mask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([2 * S, 2 * S, N - 2 * S, N - 2 * S], radius=30 * S, outline=(86, 90, 100, 255), width=int(1.5 * S))
    # two blades: arcs of circles centred beyond the middle, segmented, lit up to the red top
    cx, cy, r = N / 2, N * 0.56, N * 0.37
    segs = 11
    for side in (-1, 1):
        ccx = cx - side * N * 0.13
        for i in range(segs):
            s0, s1 = i / segs + 0.012, (i + 1) / segs - 0.012
            a0, a1 = math.radians(36 - 76 * s0), math.radians(36 - 76 * s1)
            w0, w1 = 4.5 * S + 7 * S * s0, 4.5 * S + 7 * S * s1
            def pt(a, rr):
                return (ccx + side * rr * math.cos(a), cy + rr * math.sin(a))
            poly = [pt(a0, r), pt(a1, r), pt(a1, r + w1), pt(a0, r + w0)]
            t = (i + 0.5) / segs
            col = (236, 238, 242, 255) if t < 0.62 else (255, 164, 31, 255) if t < 0.82 else (255, 46, 40, 255)
            d.polygon(poly, fill=col)
    # the plus
    pw, pl = 7 * S, 30 * S
    px, py = cx, N * 0.53
    d.rounded_rectangle([px - pl / 2, py - pw / 2, px + pl / 2, py + pw / 2], radius=2 * S, fill=(255, 164, 31, 255))
    d.rounded_rectangle([px - pw / 2, py - pl / 2, px + pw / 2, py + pl / 2], radius=2 * S, fill=(255, 164, 31, 255))
    img = img.resize((140, 140), Image.LANCZOS)
    img.save(OUT, optimize=True)
    print('icon:', os.path.relpath(OUT, os.path.dirname(HERE)), os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    main()
