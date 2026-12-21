# Design: BMW's M cluster layout, traced

M Track follows the layout of BMW's own M cluster in its "large bracket" view (G80 M3, G82 M4 and other current M
cars on the iDrive 7 / KOMBI4 live cockpit). This page records where every element came from, the numbers used,
and what M Track deliberately does differently.

## TRACK photo

The [2021 M3 Competition review](https://www.whichcar.com.au/reviews/2021-bmw-m3-competition-review) has a [straight-on TRACK photograph](https://media.whichcar.com.au/uploads/2025/02/c1b31f99-EDewar_210314-0387-scaled.jpg). The visible TRACK label distinguishes this view. The camera, binnacle and reflections affect the photo. The images here show the flat 1920 × 720 panel.

![Engine off, as in the TRACK photo](../screenshots/19-engine-off.png)

The comparison frame uses `V.build(require('./test/track_reference')())` from the repository root. Values such as RPM and fuel are estimates for the photographed state. Only the fixture supplies the M setup channels. The app does not draw the factory DSC, seat-belt or other telltales.

The two blue wings frame the tyre cross and four-row drive overview. The wheel, car and system symbols share a 192 × 256 one-channel mask. M Track draws no badge: the background leaves a window (`CAR.badgeWindow`, x 886-1030, y 64-134 by default) where the car's own badge shows through, as BMW's gear letter does in the bottom row. The ten wide numerals are generated into spare space in the existing numeric distance-field texture. The gear and speed shader selects six fixed glyph cells to keep the first digit visible across graphics drivers.

## Earlier geometry source

Public product photos of the real cluster on a G-series KOMBI, from the vendor page
<https://mtriupgrade.com/products/bmw-m-track-instrument-cluster-activation> (photo `mtrack_1`, taken with the
car parked, ignition on, engine off, in P). The photos are not in this repository. BimmerPost threads with more
photos were not reachable (HTTP 403); BMW's own material describes the view but gives no measurements.

The photo was mapped to panel pixels (1920 × 720, x 960 on the axis) with
`X = 960 + (px - 381.5) × 2.65`, `Y = 360 + (py - 179) × 3.0` (photo px of the 768 × 355 image), checked on the
brackets' symmetry (left bend at x 540, right at x 1377: axis 958.5) and on the rule's length. The photo is taken
slightly from the left and below, so the right side reads a little low; M Track keeps the layout symmetric.

## The rev brackets

Measured on the left bracket (photo rows, brightness profiles), outer contour then band width:

| y (panel) | 123 | 159 | 198 | 228 | 273 | 318 | 360 | 423 | 468 | 513 | 558 | 597 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| outer x | 672 | 646 | 621 | 598 | 569 | 545 | 540 | 556 | 572 | 588 | 604 | 620 |
| width | | 48 | 51 | 58 | 61 | 69 | 69 | 63 | 58 | 53 | | |

Fitted (`mt_config.BRACKET`, `mt_geom.js`):

- outer contour `x(y) = 540 + sqrt(a² + (b·(y − 360))²) − a`, with `a = 40, b = 0.70` above the bend and
  `a = 22, b = 0.44` below it; within 4 px of every measured point;
- band width `w(y) = 70 − 30·u^p` (u: 0 at the bend, 1 at the end; p = 1.5 above, 1.3 below): 70 at the bend,
  40 at both ends (y 117 and 603);
- horizontal cross-sections, as the photo's ticks are level; the scale runs along the outer contour's arc length
  (539.7 px), 0 at the bottom. The shader gets the scale position per cross-section from a cubic per half fitted to
  the exact arc length (largest error 0.4 px);
- ticks from the outer edge inward: 0.52 of the band width at a numeral, 0.33 between;
- numerals on the centre's side, 27 px figures, their near edge 12 px from the inner contour (photo: 27-30 px
  figures, 7 to 23 px from the inner contour); 0 2 4 6 8 on BMW's 8,000 scale, so M Track uses every 2,000 rpm
  above a 6,000 scale and every 1,000 up to it (the 320d's diesel scale reads 0 to 6);
- the amber and red zones glow along the outer edge (the photo: an orange-to-red glow in the outer part of the
  band from about 6,600 rpm); the pointer is a red bar across the band with a hot core and a glow (the photo: at
  0, at the bottom end of both brackets); **OFF** on the inner side leaves room for the RPM unit.

## The centre

| | Photo (panel px) | M Track |
|---|---|---|
| Gear | "P" 96 tall (with bloom), centred on the axis, bottom at 405 | 96 px figures, baseline 405, x 960 |
| Setup bars | 3 bars, x 1044-1089, y 369-408 | 3 bars of 9 px, 6 px apart, 45 px long, starting at x 1044 with at least 18 px clearance, bottom at 405 |
| Rule | y 429, x 752-1184, brighter ends | y 429, half length 216, 46 px ends |
| Speed (km/h) | 57 tall (with blur), bottom at 525 | 57 px figures, baseline 525 |
| "km/h" | x 1089, about 15 px | x 1089, 19 px label |
| Speed (mph) | 48 tall, bottom at 597 | 48 px figures, baseline 597 (switchable) |
| "mph" | x 1057 | x 1057 |
| Badge | "M3" at y 117-141 | none of M Track's: a window where the car draws its own badge (G21 photo: the M mark at x 912-1005, y 85-119) |

The photo's centre column sits about 8 px right of the brackets' axis; M Track centres it on x 960.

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
  Each gauge uses a 240 × 464 R8 texture. The top half stores the numbers, symbols and scale markings.
  The bottom half stores the silver fill. The shader reveals the fill up to the live pointer and dims it
  beneath the numbers. The visible layer measures 240 × 232 pixels (placed at 264 × 255, see 0.2.0). The oil
  dial's fill is blue below 70 °C, amber from 130 °C and red from 140 °C (`GAUGE.oil`).
- **Bottom row:** a pump symbol and the range from x 283, the clock from x 429, the outside temperature from x
  1490 (the photo: 1470, moved right so BMW's gear letter at x 1380-1460 stays clear), baseline 704.

## Live G21 differences

- **The setup bars** show how sporty the driving mode is (1 ECO PRO / COMFORT / ADAPTIVE, 2 SPORT / SPORT
  INDIVIDUAL, 3 SPORT+); on an M car they show the shift setting, which a 320d's gearbox does not have.
- **The scale** is the car's: 0 to 6 for the diesel by default (the M scale is 0 to 8 with numerals every 2,000).
- **The trail** combines a grey sweep below the pointer with a fading red grid above it. Pointer only and full fill remain selectable.
- **Cold engine:** the band is hatched amber past the cold-engine limit (BMW's tachometer lights a cold segment).
- **The mph line** is off by default. The main speed always uses km/h.
- **Shift lights** across the top are M Track's own (the M cluster has none in this view); dark until they light.
- A pixel match cannot be verified from an angled photograph. Check the visible area and instrument positions with the parked test pattern on the target cluster.

## The car's own badge

A G21 with the M Sport cluster draws its M mark at the top centre of its Sport display, level with the top numerals
(first estimated from a photo of the G21's own display at about x 945-1024, y 104-134; the 0.2.0 fit below, against
M Track's own elements, put it at x 912-1005, y 85-119). M Track draws no badge of its own. Its background leaves the
window x 886-1030, y 64-134 open (alpha 0, fading in over 10 px at its edge so no seam shows), so the KOMBI's drawing
under the panel shows there, the way the bottom row's gear letter does. Nothing else of M Track's covers the window (a
test checks it). The test pattern outlines it in cyan where it is; *Appearance → Badge window position* moves it (its
defaults are the measured place), *The car's own badge* closes it (black).

## The wings and the dials' feet (0.1.2)

Two details corrected against the 2021 M3 TRACK photograph:

- **Wings.** On BMW's cluster the drive overview's level bars end just inside the right wing's contour. M Track's ran
  a few pixels past it. The overview now starts at x 1462 (`PANELS.setup`) and the wings' outer contour is 10 px
  further out (`WING.edge` 169), so the nearest bar corner is 10 px inside (`mt_geom.wingDistance`, which is the
  background shader's own formula; a test holds the margin).
- **Feet.** Past the white rail BMW's dial continues as a thin coloured line (red on the fuel dial, blue on the oil
  dial), rises through the end face of a bar (an inverted V) and runs up and away as that bar: a bright top edge
  over a dimmer body, fading out. M Track drew a stepped line and a blurred streak beside it. It now draws the bar
  itself (`GAUGE.foot`, `mt_sheets.gaugeFoot`): 48 px long, 10.5 px deep, slope -0.33, crisp on every side, with the
  outer hairline under it left white.

## BMW's Auto Hold and parking brake (0.1.4)

The KOMBI draws Auto Hold (green AUTO H over a (P)) and the parking brake light at the top right, beside its
rev counter. Under a theme that covers the panel they are hidden, so the background leaves a second window open:
`CAR.holdWindow`, x 1760-1916, y 144-275. It starts from Cockpit+'s measurement on a G30 (`AUTO_HOLD_PARK`,
x 1748-1916, y 144-265). On the G21, a photo of M Track with the parking brake on, fitted to M Track's own elements
(within about 5 px), put the red (P) at x 1834-1895, y 220-260; BMW's own display put AUTO H about x 1783-1895,
y 188-216 and its rev-counter rim about x 1749 at that height. So the window starts 12 px right of Cockpit+'s
(keeping the rim covered) and ends 10 px lower (keeping the fading edge off the (P)). It is plain black background in
M Track's layout, outside the right wing; a test keeps every M Track layer off it. (0.2.0 split it in two, below.)

## Size, the windows again, the gear letter (0.2.0)

- **Size.** `ZOOM` draws the layout 10 % larger without touching its geometry: each effect layer is placed at its
  design rect drawn larger about its group's point while its shader keeps working in the design rect (`u_rect`),
  each text layer at its rect and size likewise. The centre grows about (960, 380), the left side about (720, 620)
  and the right side about (1200, 620) (`ZOOM.side` and its mirror). The background is the exception: its rect is the
  plain panel and its shader zooms the side blocks itself, while the windows onto BMW's drawing, the range's pump and
  the bottom row stay in panel coordinates, where BMW draws. The bottom row and the shift lights stay as they are.
  Tests check every placed layer against the panel, the hood, BMW's gear letter, the seat-belt light and the windows.
- **Windows.** Fitted to M Track's own elements in a photo of the G21 (within about 5 px): the M mark x 912-1005,
  y 85-119; AUTO H x 1777-1874, y 175-202; the (P) x 1840-1906, y 214-258; BMW's rev-counter rim x 1764-1819,
  y 205-269, between AUTO H and the (P). So AUTO H and the (P) get a window each (`holdWindow`, `parkWindow`, 3 px
  fades: AUTO H ends 3 px above the rim), and the badge window is x 886-1030, y 64-134.
- **Gear letter.** `statusGearboxDrive.statusActualStageDrive` is the selector (P R N D, what BMW's strip shows);
  `DataPowerTrain2.statusGearSelectionDrive` the engaged gear, which reads N while the gearbox idles at a stop in D.

## The dials' edge line, the sign, a long name (0.3.1)

- **Dials.** BMW's fill has a bright edge line and stands off the scale: outer hairline, white rail with its ticks, a
  dark channel, then the fill's white edge, with faint separators across the fill at the quarters (reference photo of
  the M cluster, full tank: channel about 15 px rail to edge line at this size). `GAUGE.track` (the fill's edge and the
  needle's root) now runs an even 14 to 16 px inside the rail, the sheet draws the edge line at full level (`rim`) over
  a body kept at or under `body`, and the shader paints what is above the body's level white.
- **The speed-limit sign.** Two photos of the G21's own display, fitted to the badge, AUTO H, the (P) and the gear
  letter (4 px; BMW's layout comes out mirror-symmetric to 3 px), put the sign's ring at x 489-582, y 575-665, SET left
  of it (x 438-499, y 597-643) and LIM ASSIST at x 307-361, y 365-412. Cockpit+ measured the sign at x 495-580 on a
  G30. `CAR.signWindow` is a round window there (r 46): 4 px clear of the left bracket's outer contour, touching the
  wing's bottom edge. SET has no window: BMW's needle and its "km/h" sit in that place most of the time.
- **Where the M cluster has them.** BMW's M layout shows the sign and the LIMIT symbol at the foot of the left wing.
  On a G21 the KOMBI draws them at its own layout's places, under the panel, and a window cannot move them. Drawing
  them at the M place needs the values from the car (`mt_probe.js` lists the candidates on the car).
- **A long name.** The wing bows inward above and below its middle, so the overview's top line has the least room
  (`SETUP_ROOM`); a string wider than its room is scaled down to fit `PANELS.setup.inside` px inside the contour.

## The message bar (0.3.3, redrawn in 0.3.4)

BMW's own cluster draws its door picture under the panel, where M Track covers it, so M Track draws the message
itself (`PANELS.message`). 0.3.4 follows a photo of BMW's M cluster with a door open (an X4 M; the brackets' "0"s
at x 188 and 685, y 987 of the photo, 1.16 panel px per photo px between them):

| On the photo | Photo px | Here (panel px) |
|---|---|---|
| the line: flat, its ends turning down a quarter circle and fading | x 232-660, y 993, ends down to 1003 | x 712-1208, y 629 (the lower half of the "0"s, which span y 610-640), r 13 |
| the warning triangle, outlined, above the line's right end | centre (640, 968), 28 wide | centre (1187, 600), 34 wide |
| the car in plan view, the open door swung out from its hinge | centre (265, 1038), 47 high | centre (756, 681), 54 high |
| the message, centred under the line | centre y 1030 | centre x 960, baseline 683, capitals 20 px |

- The text is on the label face, at most 340 px wide (a longer name is drawn smaller, down to 60 %; past 40 letters
  it is cut). The car's own names are made plain first: accents dropped, ß as ss, anything the face lacks as a space.
- The car is a 28 × 54 outline in the panel art; the shader adds a stroke per open door from its hinge, out and back.
- The triangle is white with a door open, amber while a Check Control message is active, red for a red message. It
  shows without the line once a message's name has had its 20 s.
- The mode (bottom row, centre) is not drawn while the message shows, and OFF (beside the right "0") not while the
  triangle does: they share those places, as on BMW's.
- With *BMW's bottom row* (setting), the row is opened but for the line's width while a message shows.

## G21 Touring graphic (0.3.6)

The optional illustration is independent of the factory image. Three generated views of a silver G21 are
packed as straight RGBA in `mt_door_art.js`. The 440 × 220 frames run vertically in driver, rear, passenger
order. The last has a glovebox instead of a steering wheel. The right views flip horizontally.
The background shader uses the second texture read for the car and a short reflection below the tyres.
The texture is uploaded once per renderer connection. Only the switch mask changes when changing doors.

The graphic occupies x 740–1180 and y 282–502 before reflection. The notice uses the message layer,
a brighter lip and a solid icon in the panel atlas. The speed stays above the car. Multiple open switches
release the panel to BMW. The original factory window option remains available for the rear belt overview.

## BMW's door picture (0.3.5)

With a door open the G21 shows, in the middle of its display, the car in 3D with the open door red, under it the rear
seat-belt overview (when it has one) and its message bar. Two photos of that, fitted to the badge, the gear letter
and the speed-limit sign (an affine fit per photo; the two agree to about 20 px):

| BMW draws | Panel px |
|---|---|
| the car in 3D | x 743-1155, y 293-502 |
| the seat-belt overview (a seat-belt figure, the car from above with the seats) | x 698-1215, y 466-594 |
| the message bar: a small car, "Door open." | x 675-1218, y 588-695 |
| the warning triangle beside the bar | centre (1258, 613), about 45 wide |
| BMW's own speed readout, left of the middle | to about x 692 at y 330-380 |

`CAR.doorWindow` is two windows in the background (alpha 0, 12 px soft edges): `top` x 716-1204, y 272-468, clear of
BMW's speed readout; `bottom` x 694-1226, y 456-700, from the left bracket's "0" (its numeral ends at x 692) to the
right one's (from 1228). BMW's triangle lies under the right "0" and stays covered: half a triangle around a
numeral would be worse than none. While the windows are open the centre layer (gear, setup bars, rule, speed) is
hidden, as are km/h, the second speed, OFF, the mode and M Track's own message; the speed stands in its own two text
layers above the picture (`PANELS.doorSpeed`: 40 px figures, baseline 240). The setting `doorView` chooses this,
BMW's whole display, or M Track's own bar.

## M Track's own speed-limit sign (0.3.4)

On BMW's M cluster the recognized limit sits on the left wing's bottom edge, between the fuel dial and the bracket
(a photo of the left side: the sign's centre on the wing's contour, about a third of the way from the dial's "0" to
the bracket's "0", between the range and the clock below it). `PANELS.limit`: centre (341, 571), r 40: the wing's
bottom edge is at y 575 at this size. A white disc in a red ring (0.70 to 0.95 r) from the background's shader, the
figure a text layer in the label face (24 px capitals, 19 px for three figures).

The KOMBI draws its own sign under the panel at BMW's place (`CAR.signWindow`) and a window cannot move it. So M
Track's sign needs the limit as a number, and shows only when it has one (`build({ limit })`; BMW's window is then
closed). Until the car's signal for it is decoded only the demo has one.

## Corrections (0.2.1)

- **The badge window's defaults.** 0.2.0 moved `CAR.badgeWindow` to the measured place but left the settings'
  defaults at the old 900 / 90, and the settings win: on the car the window sat at x 900-1044, y 90-160. The defaults
  are now 886 / 64 and reset once on update (`"reset": 1`).
- **The parking-brake light** is a warning light: its window (`parkWindow`) is always open. *BMW's AUTO H* closes only
  AUTO H's.
- **The test pattern** outlines all four windows (gear letter, badge, AUTO H, (P)) where the theme has them now: they
  come as uniforms, so a moved badge window moves its box.
