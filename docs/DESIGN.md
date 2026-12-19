# Design: BMW's M cluster layout, traced

Track+ follows the layout of BMW's own M cluster in its "large bracket" view (G80 M3, G82 M4 and other current M
cars on the iDrive 7 / KOMBI4 live cockpit). This page records where every element came from, the numbers used,
and what Track+ deliberately does differently.

## Source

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
- ticks from the outer edge inward: 0.45 of the band width at a numeral, 0.28 between;
- numerals on the centre's side, 28 px figures, their near edge 16 px from the inner contour (photo: 27-30 px
  figures, 7 to 23 px from the inner contour); 0 2 4 6 8 on BMW's 8,000 scale, so Track+ uses every 2,000 rpm
  above a 6,000 scale and every 1,000 up to it (the 320d's diesel scale reads 0 to 6);
- the amber and red zones glow along the outer edge (the photo: an orange-to-red glow in the outer part of the
  band from about 6,600 rpm); the pointer is a red bar across the band with a hot core and a glow (the photo: at
  0, at the bottom end of both brackets); **OFF** right of the right bracket's lower end (photo x 1282-1324).

## The centre

| | Photo (panel px) | Track+ |
|---|---|---|
| Gear | "P" 96 tall (with bloom), centred on the axis, bottom at 405 | 96 px figures, baseline 405, x 960 |
| Setup bars | 3 bars, x 1044-1089, y 369-408 | 3 bars of 9 px, 6 px apart, 45 px long, starting at x 1044 with at least 18 px clearance, bottom at 405 |
| Rule | y 429, x 752-1184, brighter ends | y 429, half length 216, 46 px ends |
| Speed (km/h) | 57 tall (with blur), bottom at 525 | 57 px figures, baseline 525 |
| "km/h" | x 1089, about 15 px | x 1089, 15 px label |
| Speed (mph) | 48 tall, bottom at 597 | 48 px figures, baseline 597 (switchable) |
| "mph" | x 1057 | x 1057 |
| Badge | "M3" at y 117-141 | the driving mode at baseline 141 (no badge) |

The photo's centre column sits about 8 px right of the brackets' axis; Track+ centres it on x 960.

## The side blocks

- **Tyres** (left): a tyre symbol at (336, 238), "bar" over "°C" beside it; columns centred at x 331 and 436;
  pressure baselines 327 and 420, temperatures 363 and 456 (22 px figures); a divider between front and rear. The
  photo shows a low tyre's pressure in amber.
- **Odometer and BC** (right): label at x 1396 and the value after it on baseline 294, a hairline at y 312 from
  x 1393 to 1698 with a separate bright end; the BC page's two title lines at x 1465 (baselines 356, 396); two rows
  with a short label at x 1465, the value at x 1520 (24 px figures) and the unit after it, baselines 450 and 501.
- **Dials:** a thin arc of the circle (270, 515), r 138, from 108° (empty / cold, at the bottom) to 205° (full /
  hot, at the top left), the right dial its mirror image. Labels 1, 1/2, 0 (fuel) and 150, 100, 50 (oil) inside
  the arc, the middle one a little above its tick (the photo: "100" just above the pointer). The red pointer
  starts white at the arc and points not at the circle's centre but at a focus (322, 555): the photo's pointer
  at mid-scale runs about 16° above horizontal, not 38° as a radial one would. A grey sweep fills the arc's inside
  under the pointer; the oil dial has a blue cold zone at its lower end and a red hot zone at its upper end.
- **Bottom row:** a pump symbol and the range from x 283, the clock from x 429, the outside temperature from x
  1490 (the photo: 1470, moved right so BMW's gear letter at x 1380-1460 stays clear), baseline 704.

The original overlay of a Track+ screenshot on the mapped photo was the check for all of the above; it agrees to a few
pixels for the brackets, the centre and both blocks.

## What Track+ does differently, and why

- **No BMW artwork, logos, badge or typeface.** Every shape is drawn by Track+'s shaders; the figures are the open
  Saira typeface at weight 700 and width 125, the closest open match for BMW's square M figures; the labels are
  Saira Semi Condensed. The "M3" badge is replaced by the driving mode (optional).
- **The setup bars** show how sporty the driving mode is (1 ECO PRO / COMFORT / ADAPTIVE, 2 SPORT / SPORT
  INDIVIDUAL, 3 SPORT+); on an M car they show the shift setting, which a 320d's gearbox does not have.
- **The scale** is the car's: 0 to 6 for the diesel by default (the M scale is 0 to 8 with numerals every 2,000).
- **The trail** under the pointer is Track+'s (a soft fill fading down from the pointer; "pointer only" and
  "filled" are settings). The photo was taken with the engine off and shows no fill.
- **Cold engine:** the band is hatched amber past the cold-engine limit (BMW's tachometer lights a cold segment).
- **The mph line** can be switched off; a European car shows km/h above it either way.
- **Shift lights** across the top are Track+'s own (the M cluster has none in this view); dark until they light.
- **Pixel-exact copies are neither possible nor intended:** the photo is blurred and in perspective, and the G21's
  visible area differs from an M car's. Compare the parked test photos with your own car.
