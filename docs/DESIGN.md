# Design: BMW's M cluster layout, traced

Track+ follows the layout of BMW's own M cluster in its "large bracket" view (G80 M3, G82 M4 and other current M
cars on the iDrive 7 / KOMBI4 live cockpit). This page records where every element came from, the numbers used,
and what Track+ deliberately does differently.

## TRACK photo

The [2021 M3 Competition review](https://www.whichcar.com.au/reviews/2021-bmw-m3-competition-review) has a [straight-on TRACK photograph](https://media.whichcar.com.au/uploads/2025/02/c1b31f99-EDewar_210314-0387-scaled.jpg). The visible TRACK label distinguishes this view. The camera, binnacle and reflections affect the photo. The images here show the flat 1920 × 720 panel.

![TRACK photo comparison frame](../screenshots/TrackPlus-M3-Track.png)

The comparison frame uses `V.build(require('./test/track_reference')())` from the repository root. Values such as RPM and fuel are estimates for the photographed state. Only the fixture supplies the M setup channels. The app does not draw the factory DSC, seat-belt or other telltales.

The two blue wings frame the tyre cross and four-row drive overview. The M3 badge, wheel, car and system symbols share a 192 × 256 one-channel mask. The ten wide numerals are generated into spare space in the existing numeric distance-field texture. The gear and speed shader selects six fixed glyph cells to keep the first digit visible across graphics drivers.

## Earlier geometry source

Public product photos of the real cluster on a G-series KOMBI, from the vendor page
<https://mtriupgrade.com/products/bmw-m-track-instrument-cluster-activation> (photo `mtrack_1`, taken with the
car parked, ignition on, engine off, in P). The photos are not in this repository. BimmerPost threads with more
photos were not reachable (HTTP 403); BMW's own material describes the view but gives no measurements.

The photo was mapped to panel pixels (1920 × 720, x 960 on the axis) with
`X = 960 + (px - 381.5) × 2.65`, `Y = 360 + (py - 179) × 3.0` (photo px of the 768 × 355 image), checked on the
brackets' symmetry (left bend at x 540, right at x 1377: axis 958.5) and on the rule's length. The photo is taken
slightly from the left and below, so the right side reads a little low; Track+ keeps the layout symmetric.

## The rev brackets

Measured on the left bracket (photo rows, brightness profiles), outer contour then band width:

| y (panel) | 123 | 159 | 198 | 228 | 273 | 318 | 360 | 423 | 468 | 513 | 558 | 597 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| outer x | 672 | 646 | 621 | 598 | 569 | 545 | 540 | 556 | 572 | 588 | 604 | 620 |
| width | | 48 | 51 | 58 | 61 | 69 | 69 | 63 | 58 | 53 | | |

Fitted (`tp_config.BRACKET`, `tp_geom.js`):

- outer contour `x(y) = 540 + sqrt(a² + (b·(y − 360))²) − a`, with `a = 40, b = 0.70` above the bend and
  `a = 22, b = 0.44` below it; within 4 px of every measured point;
- band width `w(y) = 70 − 30·u^p` (u: 0 at the bend, 1 at the end; p = 1.5 above, 1.3 below): 70 at the bend,
  40 at both ends (y 117 and 603);
- horizontal cross-sections, as the photo's ticks are level; the scale runs along the outer contour's arc length
  (539.7 px), 0 at the bottom. The shader gets the scale position per cross-section from a cubic per half fitted to
  the exact arc length (largest error 0.4 px);
- ticks from the outer edge inward: 0.52 of the band width at a numeral, 0.33 between;
- numerals on the centre's side, 27 px figures, their near edge 12 px from the inner contour (photo: 27-30 px
  figures, 7 to 23 px from the inner contour); 0 2 4 6 8 on BMW's 8,000 scale, so Track+ uses every 2,000 rpm
  above a 6,000 scale and every 1,000 up to it (the 320d's diesel scale reads 0 to 6);
- the amber and red zones glow along the outer edge (the photo: an orange-to-red glow in the outer part of the
  band from about 6,600 rpm); the pointer is a red bar across the band with a hot core and a glow (the photo: at
  0, at the bottom end of both brackets); **OFF** on the inner side leaves room for the RPM unit.

## The centre

| | Photo (panel px) | Track+ |
|---|---|---|
| Gear | "P" 96 tall (with bloom), centred on the axis, bottom at 405 | 96 px figures, baseline 405, x 960 |
| Setup bars | 3 bars, x 1044-1089, y 369-408 | 3 bars of 9 px, 6 px apart, 45 px long, starting at x 1044 with at least 18 px clearance, bottom at 405 |
| Rule | y 429, x 752-1184, brighter ends | y 429, half length 216, 46 px ends |
| Speed (km/h) | 57 tall (with blur), bottom at 525 | 57 px figures, baseline 525 |
| "km/h" | x 1089, about 15 px | x 1089, 19 px label |
| Speed (mph) | 48 tall, bottom at 597 | 48 px figures, baseline 597 (switchable) |
| "mph" | x 1057 | x 1057 |
| Badge | "M3" at y 117-141 | M3 graphic at y 176–202 in the TRACK layout |

The photo's centre column sits about 8 px right of the brackets' axis; Track+ centres it on x 960.

## The side blocks

- **Tyres** use the wheel at (339, 255), columns at 331 and 437, pressure baselines at 337 and 421, and temperature baselines at 369 and 453. Each corner of the car icon follows the pressure comparison. Unknown comparisons stay grey.
- **Drive overview** uses four rows at y 268, 328, 388 and 448. On the G21 these show current driving mode, transmission, oil temperature and fuel remaining. The small bars show relative levels, with unreported values dimmed. A BC press cycles to the trip pages.
- **Odometer and BC** (right): label at x 1396 and the value after it on baseline 294, a hairline at y 312 from
  x 1393 to 1698 with a separate bright end; the BC page's two title lines at x 1465 (baselines 356, 396); two rows
  with a short label at x 1465, the value at x 1520 (24 px figures) and the unit after it, baselines 450 and 501.
- **Fuel and engine oil temperature** follow the [G80 M3 Competition photograph](https://hips.hearstapps.com/hmg-prod/images/p90415055-lowres-the-new-bmw-m3-compe-1665675219.jpg),
  with a second view from [Mirror Media](https://v3-statics.mirrormedia.mg/images/20211104095714-6a32533dad107b1488eb20f593ff2c1c-w1600.jpg)
  and a [G82 M4 comparison](https://www.mad4wheels.com/img/free-car-images/mobile/18747/bmw-m4-g82-competition-uk-version-2021-623938.jpg).
  The lower scale flattens into a short coloured line. The narrow upper bend ends in a hook.
  Both needles follow the same nine-point path, mirrored across the cluster. In the left frame the
  needle starts at (247, 627), crosses (161, 574) at half scale and reaches (151, 465) at full scale.
  These coordinates are estimates from photos. The fuel scale reads 0 to 1 tank and the
  oil-can symbol identifies the 50–150 °C engine oil scale. The app leaves a needle hidden if its signal
  is missing. The pump turns amber in reserve.
  Each gauge uses a 240 × 572 R8 texture. The top half stores the numbers, symbols and scale markings.
  The bottom half stores the silver fill. The shader reveals the fill up to the live pointer and dims it
  beneath the numbers. The visible layer measures 240 × 286 pixels.
- **Bottom row:** a pump symbol and the range from x 283, the clock from x 429, the outside temperature from x
  1490 (the photo: 1470, moved right so BMW's gear letter at x 1380-1460 stays clear), baseline 704.

## Live G21 differences

- **The setup bars** show how sporty the driving mode is (1 ECO PRO / COMFORT / ADAPTIVE, 2 SPORT / SPORT
  INDIVIDUAL, 3 SPORT+); on an M car they show the shift setting, which a 320d's gearbox does not have.
- **The scale** is the car's: 0 to 6 for the diesel by default (the M scale is 0 to 8 with numerals every 2,000).
- **The trail** combines a grey sweep below the pointer with a fading red grid above it. Pointer only and full fill remain selectable.
- **Cold engine:** the band is hatched amber past the cold-engine limit (BMW's tachometer lights a cold segment).
- **The mph line** is off by default. The main speed always uses km/h.
- **Shift lights** across the top are Track+'s own (the M cluster has none in this view); dark until they light.
- A pixel match cannot be verified from an angled photograph. Check the visible area and instrument positions with the parked test pattern on the target cluster.
