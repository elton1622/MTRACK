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
- **Fuel and engine oil temperature**: the G21's own dials, see "The dials as on the G21" below.
- **Bottom row:** a pump symbol and the range from x 283, the clock from x 429, the outside temperature from x
  1490 (the photo: 1470, moved right so BMW's gear letter at x 1380-1460 stays clear), baseline 704.

## Live G21 differences

- **The setup bars** show how sporty the driving mode is (1 ECO PRO / COMFORT / ADAPTIVE, 2 SPORT / SPORT
  INDIVIDUAL, 3 SPORT+); on an M car they show the shift setting, which a 320d's gearbox does not have.
- **The scale** is the car's: 0 to 6 for the diesel by default (the M scale is 0 to 8 with numerals every 2,000).
- **The trail** combines a grey sweep below the pointer with a fading red grid above it. Pointer only and full fill remain selectable.
- **Cold engine:** the band is hatched amber past the cold-engine limit (BMW's tachometer lights a cold segment).
- **The mph line** is off by default. The main speed always uses km/h.
- **Shift lights** across the top are M Track's own (the M cluster has none in this view); dark until they light. The lit ones of
  a side share one halo (`SHIFT.glow`, 0.5.7): 16 px, in the colour of the nearest light, over a gap as well as outside.
- A pixel match cannot be verified from an angled photograph. Check the visible area and instrument positions with the parked test pattern on the target cluster.

## The car's own badge

A G21 with the M Sport cluster draws its M mark at the top centre of its Sport display, level with the top numerals
(first estimated from a photo of the G21's own display at about x 945-1024, y 104-134; the 0.2.0 fit below, against
M Track's own elements, put it at x 912-1005, y 85-119). M Track draws no badge of its own. Its background leaves the
window x 886-1030, y 64-134 open (alpha 0, fading in over 10 px at its edge so no seam shows), so the KOMBI's drawing
under the panel shows there, the way the bottom row's gear letter does. Nothing else of M Track's covers the window (a
test checks it). The test pattern outlines it in cyan where it is; *Appearance → Badge window position* moves it (its
defaults are the measured place), *The car's own badge* closes it (black).

## The wings (0.1.2)

On BMW's cluster the drive overview's level bars end just inside the right wing's contour (the 2021 M3 TRACK
photograph). M Track's ran a few pixels past it. The overview now starts at x 1462 (`PANELS.setup`) and the wings' outer
contour is 10 px further out (`WING.edge` 169), so the nearest bar corner is 10 px inside (`mt_geom.wingDistance`, which
is the background shader's own formula; a test holds the margin).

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
- **S and M (0.5.4).** `MDrive.dataDisplayGearbox` says the shifter's programme, by what the kit's apps found: the letter beside
  the gear. A name M Track does not know leaves D there and stands in Diagnostics.
- **Gear letter.** `statusGearboxDrive.statusActualStageDrive` is the selector (P R N D, what BMW's strip shows);
  `DataPowerTrain2.statusGearSelectionDrive` the engaged gear, which reads N while the gearbox idles at a stop in D.

## The sign, a long name (0.3.1)

- **The speed-limit sign.** Two photos of the G21's own display, fitted to the badge, AUTO H, the (P) and the gear
  letter (4 px; BMW's layout comes out mirror-symmetric to 3 px), put the sign's ring at x 489-582, y 575-665, SET left
  of it (x 438-499, y 597-643) and LIM ASSIST at x 307-361, y 365-412. Cockpit+ measured the sign at x 495-580 on a
  G30. `CAR.signWindow` is a round window there (r 46): 4 px clear of the left bracket's outer contour, touching the
  wing's bottom edge. SET has no window: BMW's needle and its "km/h" sit in that place most of the time.
- **Where the M cluster has them.** BMW's M layout shows the sign and a LIMIT symbol at the foot of the left wing.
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

## BMW's door picture (0.3.5)

With a door open the G21 shows, in the middle of its display, the car in 3D with the open door red, under it the rear
seat-belt overview (when it has one) and its message bar. M Track shows it for a set time after a door
opens. Two photos of that, fitted to the badge, the gear letter
and the speed-limit sign (an affine fit per photo; the two agree to about 20 px):

| BMW draws | Panel px |
|---|---|
| the car in 3D | x 743-1155, y 293-502 |
| the seat-belt overview (a seat-belt figure, the car from above with the seats) | x 698-1215, y 466-594 |
| the message bar: a small car, "Door open." | x 700-1222, y 602-692 (0.5.1, from two photos straightened on M Track's 14 numerals, which agree within 1 px: a bright lip, y 602-608 between x 750 and 1172, its ends sloping down to y 621-626; the car x 731-756, y 634-686; the text x 887-1051, baseline y 671) |
| the seat-belt overview as a bar of its own, after the car has gone | x 696-1224, y 589 down (0.5.2, from two photos straightened the same way, within 0.5 px: the bright line's upper edge at y 588.8 between x 750 and 1170, falling to y 594 at x 722 and 1195 and y 601 at x 708 and 1210; a dark line under it, y 595-597, then the plate; the figure x 803-875, the car x 913-1115) |
| the warning triangle beside the bar | centre (1258, 613), about 45 wide |
| BMW's own speed readout, left of the middle | to about x 692 at y 330-380 |

`CAR.doorWindow` is two windows in the background (alpha 0, 12 px soft edges): `top` x 716-1204, y 272-468, clear of
BMW's speed readout; `bottom` x 694-1226, y 456-720, from the left bracket's "0" (its numeral ends at x 692) to the
right one's (from 1228). BMW's triangle lies under the right "0" and stays covered: half a triangle around a
numeral would be worse than none. While the windows are open the centre layer (gear, setup bars, rule, speed) is
hidden, as are km/h, the second speed, OFF, the mode and M Track's own message; the speed stands in its own two text
layers above the picture (`PANELS.doorSpeed`: 40 px figures, baseline 240). The bottom window ended at y 700 until 0.4.7,
and its soft edge ran through BMW's mileage (y 660-697).

## An open door, step by step (0.4.9, 0.5.1, 0.5.2)

Photos of the G21 show that BMW takes its picture away after a while with the door still open. Its map, its mileage and
pieces of its bottom line then stood in the two windows. No signal says when the picture goes, and M Track cannot keep it.
(0.4.8 drew a car of its own instead; it was taken out again.)

| When | The middle | The bottom row |
|---|---|---|
| a door opens, for `doorSec` (8 s, a setting) | BMW's picture through the upper window, the speed small above (`u_msg.x` 2) | BMW's own bar "Door open." through the lower window |
| after that, until everything is closed | M Track's gear and speed, that window closed (`u_msg.x` 5) | BMW's own bar, still: "Door open." or the seat-belt overview; M Track's triangle above its right end |
| another door opens | as the first row again | |

- This is the default again since 0.5.1 (`window`): an open door looks as BMW draws it. Until 0.5.0 M Track's notice came
  in place of BMW's bar when the car's window closed.
- In the second row the lower window is open only from the upper edge of the bar's lip down (`CAR.doorWindow.bar`): BMW's
  map ends there. BMW has two bars, and the seat-belt overview's line is 13 px higher than that of "Door open."; which of
  them shows is not known from any signal. The window follows the higher one: y 588, and beyond 214 px from x 960 it falls
  as 0.0085 s² for 35 px, then 0.6 px per px. (0.5.1 followed the lower one, y 602, and cut the other's line off.) Over
  "Door open." a strip of about 13 px of BMW's map can show, fading into the bar's own shadow. A darker strip there
  looked worse on the photos: it left a second, dim line.
- The triangle stands at y 558 there, 12 px clear of the higher line; in M Track's own notice it stays at y 570.
- M Track's triangle stands for BMW's own, which lies under the right "0". It takes a Check Control message's colour
  while one is active; the message's name waits, because its place is BMW's bar's.
- When BMW takes its bar away with the door still open, its mileage shows in the same place, whole, with the ends of its
  bottom line left and right (x 696-743 and the mirror, y 631-641). They cross the place of the bar's small car, so they
  cannot be covered without cutting the bar.
- With *BMW's car, M Track's bar* (`notice`, 0.4.9's default) M Track's notice "Door open." with the doors marked
  (`PANELS.doorNotice`) stands in the bottom row all the time, under BMW's car (`u_msg.x` 3) and under the gear and speed
  (4). It is opaque from "0" to "0", so BMW's bottom row under it never shows.
- A door that is open already when the switches' first value comes goes straight to the second row: nobody knows since
  when it is open.
- On one of the photos BMW's bar is still there and its car is gone, on another it is the other way round: the two have
  different times. 8 s was a careful guess; cluster-render's source has a door warning of 8.2 s from another car's log
  (docs/RESEARCH.md).

## The warning at 3 °C or colder (0.6.0)

BMW's display shows it in its bar under the speed, where "Door open." stands. M Track opens the window of an open door's second row there (`u_msg.x` 5, `CAR.doorWindow.bar`)
and draws nothing of its own. (0.5.9 drew a bar with a snowflake; it was taken out again.) No message M Track reads is known to say that BMW's warning is there, so the time comes from the
outside temperature (`mt_frost.js`):

- Due at 3.0 °C or colder with the engine running or the car moving, once; again after 6 °C or more (which also ends it), or after 60 s parked with the engine off.
- The window is open for `coldSec` (20 s, a setting) from then on, not from when M Track shows: before that BMW's display showed it by itself. BMW's manuals give about 20 s for messages that
  go by themselves (docs/RESEARCH.md); this one's own time is not known. If its bar goes earlier, BMW's mileage shows there for the rest.
- A door has its own view before it. The name of a Check Control message (M Track's bar) waits until the time is over; its triangle stays.
- The bar's place is taken from "Door open."; how the warning looks on the G21 has not been photographed yet.

## M Track's own speed-limit sign (0.3.4)

On BMW's M cluster the recognized limit sits on the left wing's bottom edge, between the fuel dial and the bracket
(a photo of the left side: the sign's centre on the wing's contour, about a third of the way from the dial's "0" to
the bracket's "0", between the range and the clock below it). `PANELS.limit`: centre (350, 571), r 41, under the middle
of the tyre block: the wing's
bottom edge is at y 575 at this size. A white disc in a red ring (0.77 to 0.98 r) from the background's shader, the
figure a text layer in the label face (25 px capitals, 20 px for three figures).

With no sign recognized BMW draws its bottom line there, and a piece of it stood in the window; the window is closed when
the car says so (`none`, 0.4.8), and while a door is open. The KOMBI draws its own sign under the panel at BMW's place (`CAR.signWindow`) and a window cannot move it. So M
Track's sign needs the limit as a number, and shows only when it has one (`build({ sign })`; BMW's window is then
closed). `mt_sign.js` reads it from the car's own signals as the G21 defines them (docs/RESEARCH.md) and says why when
it does not; Diagnostics → Car signals shows that on its first line.

**Motion (0.5.9, `mt_smooth.js` `SignPop`).** Another limit: the sign there draws together within 0.15 s, the new one opens in 0.38 s, to 1.08 times its size and
back, and a soft reddish glow (`PANELS.limit.halo`, 26 px) fades within 1.1 s. `u_sign` has size and glow; the figure's layer is scaled about the sign's
middle, so no glyph is written again. The sign stands as it is when M Track appears, after a gap of 0.4 s, and in BMW's flashing
speed warning. No limit any more: it goes the same way; BMW's own sign in its place: at once.

## The dials as on the G21 (0.4.2)

Traced from two photos of the G21's own display (its Sport view), each mapped onto the panel by its printed elements
(within 4 px); the curves fitted to the line within 1 px. BMW's dials are as large as M Track's and stand 62 px further
out, so the shape is taken over at M Track's place (`GAUGE`, left dial's design coordinates; the right one is its
mirror).

| BMW draws | Here |
|---|---|
| one white line of an even stroke, about 5 px on the panel | `line`: cubic segments above and below the half mark, 4.3 px (4.7 placed) |
| at the half, the line steps inwards and back: a Z with a sharp point | `notch` |
| past its corners the line runs on inwards, thinner, fading out | `returns` |
| the ends in colour, in the same stroke, a hair's gap before them: red at empty; blue at cold, red at hot | `ends`: the oil's meet the white at 70 and 130 °C, to a few degrees |
| short ticks that do not touch the line, covered by the fill | `ticks` |
| a slim orange-red needle from just inside the line, in the dial's perspective, fading toward its tip | `needle`, see below |
| under the needle a grey fill, fading inwards, with a light line along the scale and two dark separators | `fill`, `rim`, `sep` (at 1/8 and 1/4: they stay where they are at another level; M Track's oil dial has the lower one only) |
| a soft light inside the line between its ends | `glow` |
| "0", a fraction one half and "1" in squarer, narrower figures; the pump with its arrow, `DIESEL` under it | `mt_sheets.figure`, `symbol`; the word follows the engine profile |
| the temperature dial: no figures, a symbol, `COLD` while cold | the same with M Track's own oil can: M Track's dial shows the oil, BMW's the engine |

**The needle (0.4.3).** Measured on seven photos, each mapped onto the panel: cold, low and warm on the G21's temperature
dial; 3/8, just under a half and a half on its fuel dial; full on pictures of the M cluster. BMW's is no straight bar but
a folded one, and its shape changes with the reading. `GAUGE.needle` holds it at every eighth, `mt_geom.gaugeNeedle`
makes the corners, the shader draws the edges between them:

| BMW's needle | `needle` |
|---|---|
| the foot lies on the scale and is cut along it | `foot`: 7.6 to 9.6 px along the line |
| a steeper piece up to a slightly round fold, then a flatter one: by 10° at cold, straight at a half, the other way by 5° at full | `fold` (20 to 26 px in), `angle`, `bend` |
| widest at the fold, narrowing to the tip | `w`, `tip` |
| the piece before the fold more orange, the one after it redder | in the shader |
| near empty its underside shows, darker | `under` |
| a thin dark gap, then the fill | `gap` |

Between the photographed readings the shape is interpolated; from a half to full only the end is from pictures.

The dials draw from a 240 × 464 R8 sheet: the upper half the print, the lower half the fill, which the shader shows on
the needle's empty side. What BMW writes under a warm engine's symbol has not been seen on the G21, so nothing stands
there from 70 °C.

## LIM ASSIST (0.4.2)

`PANELS.lim`: centre (190, 357) on the panel, level with the tyre block's cross, midway between the left wing's edge and
the pressures; 62 × 56 px, BMW's symbol at 1.15 times its size, redrawn in strokes (`mt_sheets.limSheet`): a
speedometer open at the lower right with its needle, LIM beside it, ASSIST under both. Its own layer, in one colour:
white in standby, green while the limiter works, as BMW's manuals colour the assistants' symbols
([X7, 2023](https://www.manualslib.com/manual/3088272/Bmw-X7-2023.html?page=218)); ASSIST only with Speed Limit Assist.

**The set speed (0.4.3)** stands under the symbol in its colour (`PANELS.lim.set`: capitals of 22 px; three figures end 17 px
inside the wing), as long as the symbol does. On the G21 it is `cruiseCtrlSpeedHUD` (65535: none). In
`TrafficSignDisplayControl` it is `valueRequestedSpeed`, shown when BMW's own display shows a set speed
(`dispRequestedSpeedStatus`), the cruise control or hill descent is not the one working
(`activeFuncLongitudinal`), and the number is a whole one from 10 to 300. No unit stands beside it: the car counts in the
unit it is set to.

**The state on the G21 (0.4.7)** is the cluster's display data (docs/RESEARCH.md), read by `mt_sign.Limiter`: `ldmSym` names the
symbol (`LDM_SYM_NONE`, `LDM_SYM_SLD_ASSIST`), `ldmSymColor` its colour. `LDM_ACTIVE` is green; `LDM_STANDBY`, `LDM_PASSOVER` and
`LDM_CRITICAL` (on, but not holding the speed, by their names) are white; the cruise control's symbol is not drawn; a word M
Track does not know draws nothing. It comes many times a second while the car moves: over after 5 s without it.

On a car that has it, the state is `TrafficSignDisplayControl`'s `displayDriverAssistanceLongitudinal`: `dispSLDStatus`
for off, standby and active, `StatusSLA` for ASSIST, `dispLIMStatus` for the warning, which flashes it. While M Track knows
the state, BMW's own window in the tyre block (`CAR.limWindow`, setting `carLim`) stays closed; an invalid or unknown
value, or a provider that is gone, leaves it to that window.

## The active cruise control (0.5.5, 0.5.6)

BMW draws it to the right of its speedometer: the car ahead from behind while there is one, a dark green surface in perspective under it with
a bright bar for each step of the distance set, its symbol (a car, a gauge, ASSIST) at the left. In M Track's layout that place is behind the left rev bracket,
so no window can show it: M Track draws its own, in the tyre block's place (`PANELS.acc`), as asked for. The proportions are from a photo of the G21's
display: the surface 1.3 times the car's width at the top, the first bar a little wider than the car, the margin below the bars wider than the one above.
With more steps the surface grows downwards, its sides going on (85 px half a width at the top, 1 px more for every 3.3 down); how BMW draws two and more has not been photographed.
0.5.6 made car and surface 13 % smaller, as asked for; the symbol kept LIM ASSIST's size.

**Glow (0.5.6).** Each bar is brightest along its middle. Its light falls off over 22 px on the surface, 16 px past the surface's edges and on the car's bumper; in white
it is a third as strong. The tail lights' glow is in the car's picture, the symbol's in its sheet (`Sheet.glow`).

**Motion (0.5.6, `mt_smooth.js` `Pace`).** The surface opens in 0.4 s; then the car comes nearer (0.5 s, from 78 % of its size and 7 px farther up), and
drives off the same way. A step takes 0.24 s, white to green 0.26 s. While the cruise control holds the speed, a light runs from the lowest bar to the car in 1.3 s, every 3 s. It says only that the
cruise control is working, nothing about the distance on the road. Switched off, all of it goes at once: no motion keeps a state on the display that is over. The app moves it with each whole
tick (30 a second), not the KOMBI: whether this KOMBI plays animations is not known. Between two lights nothing is sent: about 13 messages a second on average, none with *On, still*.

The car is original artwork (`tools/art/car_ahead.svg`, a silver saloon without a maker's badge), 156 × 126 px, drawn 1:1. The symbol is redrawn in strokes from
the same photo into the lower half of LIM ASSIST's sheet and shows in LIM ASSIST's place, with the set speed under it; where the limiter
itself is on, its own symbol stays. Colours are LIM ASSIST's: green for `LDM_ACTIVE`, white for `LDM_STANDBY` and `LDM_PASSOVER`
(docs/RESEARCH.md). `LDM_CRITICAL` hands the cluster to BMW (docs/SAFETY.md).

## BMW's lane symbol (0.5.4)

BMW draws a small car between two lane lines at the top left, outside its speedometer; green while the lane assistance works. Two
photos of the G21's own display, fitted to the speedometer's numerals, the speed-limit sign and the display's left and
lower edges, put it at x 66-112, y 150-207; they differ by 3 px. The fit has a term for the phone lens: without the edges and that
term the left side came out 5 to 9 px too far left. `CAR.laneWindow` (x 54-125, y 139-219, 3 px fades) leaves 6 px and more around it.
BMW's speedometer rim passes at x 160 at the window's foot and further right above, and stays covered. The window is a constant in the
background's left part and has no setting. It is plain black in M Track's layout, outside the left wing; a test keeps every
layer off it.

## Corrections (0.2.1)

- **The badge window's defaults.** 0.2.0 moved `CAR.badgeWindow` to the measured place but left the settings'
  defaults at the old 900 / 90, and the settings win: on the car the window sat at x 900-1044, y 90-160. The defaults
  are now 886 / 64 and reset once on update (`"reset": 1`).
- **The parking-brake light** is a warning light: its window (`parkWindow`) is always open. *BMW's AUTO H* closes only
  AUTO H's.
- **The test pattern** outlines all four of these windows (gear letter, badge, AUTO H, (P)) where the theme has them now: they
  come as uniforms, so a moved badge window moves its box.
