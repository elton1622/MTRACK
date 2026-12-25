'use strict';
/**
 * mt_config.js - every tunable of M Track in one place. Plain Node 8 (the car's 8.16.2): no optional chaining,
 * no ??, no optional catch binding.
 *
 * Safety bounds here are not settings: no saved value can widen them.
 */

/** The cluster panel (cluster-render target "panel", KOMBI slot 0x203). */
const PANEL = { target: 'panel', w: 1920, h: 720, cx: 960 };

/**
 * What the car shows over or under the panel (bimmer-lab/apps shared/visible.js, measured on an X3 G01 in
 * Nov 2026; to be confirmed on a G21 with Diagnostics > Test pattern).
 */
const CAR = {
    /** first visible y along x: the binnacle hood hides the top corners */
    hood: [[0, 273], [100, 138], [200, 85], [300, 57], [400, 36], [500, 21], [600, 18], [700, 12], [800, 3], [900, 2],
        [1000, 1], [1100, 2], [1200, 5], [1300, 10], [1400, 19], [1500, 37], [1600, 67], [1700, 84], [1800, 128],
        [1900, 196], [1920, 240]],
    /** BMW's bottom strip (clock, outside temperature, range, gear letter) */
    stripY: 660,
    /** BMW's gear letter in the strip: left uncovered so BMW draws no black box over the theme */
    gearWindow: { x: 1380, y: 660, w: 80, h: 60 },
    /**
     * The car's own badge (on a G21 with the M Sport cluster: the M mark, level with the top numerals), drawn by the
     * KOMBI under the panel: left open so it shows through, as the gear letter does. From a photo of the G21's own
     * Sport display (Dec 2026); the test pattern outlines it in cyan, the settings move it.
     */
    badgeWindow: { x: 886, y: 64, w: 144, h: 70, fade: 10 },
    /**
     * BMW's Auto Hold (green AUTO H) and parking brake / hold (P) indicators, drawn by the KOMBI at the top right: left
     * open so they show through, as two windows, because BMW's rev-counter rim runs under AUTO H and left of the (P)
     * (G21 photos fitted to M Track's own elements, December 2026: AUTO H x 1777-1874, y 175-202; the (P) x 1840-1906,
     * y 214-258; the rim x 1764-1819, y 205-269). The edges fade over 3 px only: AUTO H ends 3 px above the rim.
     * After Cockpit+'s measurement on a G30 (shared/visible.js AUTO_HOLD_PARK).
     */
    holdWindow: { x: 1768, y: 166, w: 116, h: 39, fade: 3 },
    parkWindow: { x: 1833, y: 207, w: 80, h: 58, fade: 3 },
    /**
     * BMW's lane symbol (a car between two lane lines, green on the G21 while the lane assistance works), drawn by the
     * KOMBI at the top left, outside its speedometer. Two photos of the G21's own display (December 2026), fitted to its
     * numerals, its speed-limit sign and the display's edges, with the phone lens's bend taken out: x 66-112, y 150-207
     * (the two differ by 3 px). Always open: BMW says other things with it too, in other colours. BMW's speedometer rim
     * passes right of it (x 160 at the window's foot, further right above) and stays covered.
     */
    laneWindow: { x: 54, y: 139, w: 71, h: 80, fade: 3 },
    /**
     * BMW's recognized speed-limit sign (Speed Limit Info), drawn by the KOMBI at the foot of its speedometer: a round
     * window just left of the left rev bracket's foot, so it shows through. Two photos of the G21's own display, fitted
     * to the badge, AUTO H, the (P) and the gear letter (within 4 px; BMW's layout comes out mirror-symmetric to 3 px):
     * the sign's ring x 489-582, y 575-665. After Cockpit+'s G30 measurement (TRAFFIC_LIGHT_SIGN, x 495-580). With no
     * sign recognized, BMW's bottom line (y about 645) shows as a short stroke in the window.
     */
    signWindow: { cx: 536, cy: 620, r: 46, fade: 2 },
    /**
     * BMW's LIM ASSIST symbol (Speed Limit Assist), drawn inside BMW's speedometer: x 307-361, y 365-412 (the same
     * fit), which is the middle of M Track's tyre block, on BMW's grey dial face where its needle passes at town
     * speeds. M Track draws its own beside the tyre pressures (PANELS.lim) once the car sends the limiter's state; this
     * window is for a car that does not (setting carLim, off by default): the tyre block's car and cross make room.
     */
    limWindow: { x: 300, y: 358, w: 68, h: 61, fade: 4 },
    /**
     * BMW's own door picture, in the middle of its display (the G21's, fitted on two photos with a door open to the
     * badge, the gear letter and the speed-limit sign): the car in 3D with the open door red (x 743-1155,
     * y 293-502), under it the rear seat-belt overview when BMW shows it (x 698-1215, y 466-594) and the message
     * bar "Door open." (x 700-1220, y 604-695). When a door opens M Track opens these two windows onto it
     * (setting doorView) and takes its own gear and speed out of the way. BMW takes its picture away after a while with
     * the door still open: its map is there then, and in place of the bar its seat-belt overview as a bar of its own or its
     * odometer (y 660-697). So `top` closes after doorSec, and of `bottom` BMW's bar alone stays open, from the upper edge
     * of its bright lip down (`bar`): the overview's, the higher one (measured on a photo: y 588.8 between x 750 and 1170,
     * its ends sloping down to y 601 at x 709 and 1210; "Door open." has its lip 13 px lower). `top` keeps clear of BMW's
     * own speed readout, which ends near x 690 at y 330-380; `bottom` runs from "0" to "0" and down to the panel's foot,
     * so BMW's bottom row is not cut. (BMW's triangle, at x 1258, y 613, is under the right bracket's "0" and stays
     * covered; M Track's stands above the lip, `triY`.)
     */
    doorWindow: { top: { x: 716, y: 272, w: 488, h: 196 }, bottom: { x: 694, y: 456, w: 532, h: 264 }, fade: 12,
        bar: { cx: 960, y: 588, half: 214, triY: 558 } },
    /** BMW's seat-belt telltale, drawn over the panel */
    belt: [587, 663, 626, 700],
};

/**
 * The rev brackets (mirrored about x 960), traced from photos of BMW's own M cluster on a G-series KOMBI
 * (docs/DESIGN.md): a tapered band whose outer contour bends outward at the middle of the scale. The left
 * bracket's outer contour is x(y) = bendX + sqrt(a^2 + (b (y - bendY))^2) - a, with (a, b) of `up` above the
 * bend and of `dn` below it. The band runs inward (toward the centre) from that contour, its horizontal width
 * w(y) = wBend - (wBend - wEnd) u^p with u = |y - bendY| / (the half's height). Cross-sections are horizontal,
 * as the photos' ticks are. The scale runs along the outer contour's arc length: 0 rpm at `bottom`, the
 * maximum at `top`.
 */
const BRACKET = {
    bendX: 540, bendY: 360, top: 117, bottom: 603,
    up: { a: 40, b: 0.70, w: 40, p: 1.5 }, dn: { a: 22, b: 0.44, w: 40, p: 1.3 },
    wBend: 70,
    tick: { major: 0.52, minor: 0.33 },          // tick lengths, in band widths, inward from the outer contour
    numeral: { cap: 27, gap: 12 },               // gap: from the inner contour to the numeral's near edge
    pointer: { h: 10 },                           // the red pointer bar's height
    rect: { x: 500, y: 92, w: 300, h: 540 },     // the left bracket's layer (the right one is its mirror image)
};

/** Shift lights across the top, between the brackets' tops: lit from the outside in, invisible while off. */
const SHIFT = {
    rect: { x: 586, y: 10, w: 748, h: 54 },
    perSide: 10, seg: 26, segGap: 8, centreGap: 36, h: 10, y: 34, sag: 8, slant: 5,
    glow: { reach: 16, on: 0.42 },     // the lit ones' halo: how far it reaches, px, and how strong it is at their edge
};

/** The centre column: the gear with the setup bars beside it, the rule, the speed, a second speed in mph. */
const CENTRE = {
    rect: { x: 736, y: 288, w: 448, h: 256 },
    gear: { cap: 96, baseline: 405, x: 960 },
    stage: { cap: 30 },
    stack: { minX: 1044, gap: 18, w: 45, bar: 9, barGap: 6 },
    rule: { y: 429, half: 216, cap: 46 },
    speed: { cap: 57, baseline: 525, x: 960 },
    unit: { cap: 19, baseline: 492, x: 1082 },
    speed2: { cap: 48, baseline: 597, x: 960 },
    unit2: { cap: 15, baseline: 579, x: 1057 },
    mode: { cap: 19, baseline: 700 },
};

/**
 * The fuel and temperature dials, traced from two close-ups of the G21's own display (December 2026; docs/DESIGN.md):
 * mapped onto the KOMBI's pixels through its other elements (within 4 px), the line's points fitted within 1 px. BMW's
 * dials are the same size, 62 px further out. Coordinates in the left dial's frame (drawn C.ZOOM.k larger); the right
 * dial is its mirror image.
 */
const GAUGE = {
    // the scale: one line of an even stroke, above and below the half mark (cubic segments, 3 points each)
    line: {
        upper: [[140.5, 451.4], [139.2, 453.2], [137.8, 454.9], [136.5, 456.7], [121.6, 477.1], [116.9, 485.7], [116.9, 498.8],
            [116.9, 514.8], [126.0, 536.2], [136.3, 555.7], [138.9, 560.8], [141.6, 565.8], [144.2, 570.9]],
        lower: [[147.5, 576.2], [184.6, 634.3], [200.8, 641.9], [245.5, 641.9], [248.2, 641.9], [250.9, 641.9], [253.6, 641.9]],
        w: 4.3,
    },
    // the half mark: the line breaks into a point toward the centre
    notch: { pts: [[144.2, 570.9], [161.2, 570.0], [147.5, 576.2]], w: 3.4 },
    // past its corners the line turns toward the centre, thinner, and fades out: at the top (full) and the bottom (empty)
    returns: { top: [190.0, 446.6], bottom: [303.6, 622.7], w: [3.6, 2.4], level: 0.9 },
    // where the coloured ends start, with a small gap in the line: fuel's red reserve, the temperature dial's blue and red
    ends: { fuel: { bottomX: 214.9 }, oil: { bottomX: 200.0, topY: 500.0 }, gap: 2.8 },
    // the free ticks just inside the line (from, to); the needle's fill covers them
    ticks: {
        fuel: [[[122.5, 509.1], [132.0, 507.9]], [[187.3, 621.8], [197.5, 618.7]], [[215.5, 635.5], [225.5, 632.3]]],
        oil: [[[122.4, 500.9], [132.7, 499.1]], [[204.1, 632.3], [216.4, 628.2]]], w: 3.0,
    },
    // the needle's root and the fill's outer edge, empty to full in eighths: an even dark channel inside the line
    track: [[246.4, 632.6], [218.2, 630.8], [194.2, 619.1], [173.4, 597.1], [156.3, 572.1],
        [139.6, 541.0], [127.8, 507.9], [132.4, 480.3], [147.8, 460.0]],
    // the needle, empty to full in eighths: a folded bar seen in the dial's perspective (seven photos: cold to half on the
    // G21, full on the M cluster). Its foot is cut along the scale (`foot` px on it); from there it runs `fold` px to its
    // fold, `bend` degrees steeper than the rest, which points at `angle`; `w` px wide at the fold, `tip` at its end, `len`
    // long in all; `under` the darker underside that shows at the low end. It fades out from `solid` of its length.
    needle: {
        angle: [-18.5, -18.3, -17.3, -15.8, -13.2, -11.8, -10.5, -9.2, -8],
        bend: [10, 10.3, 5.5, 0.8, 0, -1, -2.5, -4, -5],
        foot: [7.8, 7.8, 7.6, 7.6, 8, 8.4, 8.8, 9.2, 9.6],
        fold: [20, 23, 24.5, 25, 24, 24, 24.5, 25, 26],
        w: [7.4, 7.5, 7.8, 7.9, 8, 8.5, 9, 9.4, 9.8],
        tip: [3.6, 4.6, 5, 5, 5.2, 5.5, 5.9, 6.3, 6.6],
        len: [66, 73, 77, 80, 84, 83, 79, 74, 70],
        under: [2.9, 2.5, 1.2, 0, 0, 0, 0, 0, 0],
        solid: 0.52, gap: 1.8,                    // (gap: the dark between its lower edge and the fill)
    },
    // the fill between the needle and empty: `rim` its thin light edge line (which runs on along the empty end's return,
    // `edge`), `body` the fill's own level under it (the sheet keeps the two apart by level), fading out over `fill` px;
    // `sep` its thin dark lines: two on the fuel dial, the lower one only on the oil dial
    fill: 78, rim: 3.7, body: 0.5, edge: [[258.2, 632.6], [305.5, 614.2]], sep: { fuel: [0.125, 0.25], oil: [0.125] },
    // the soft light inside the line between its coloured ends
    glow: { level: 0.38, deep: 44, from: 0.15, to: 0.78 },
    // the printed figures (centre x, y, half-width): the fuel dial's only, as BMW's temperature dial has none
    labels: { fuel: [[276.8, 606.1, 10], [186.5, 559.1, 18], [171.4, 454.1, 7]], oil: [[268.0, 605.0, 18], [210.0, 557.0, 22], [196.0, 479.0, 22]] },
    numbers: { fuel: ['0', '1/2', '1'], oil: ['50', '100', '150'] },
    labelCap: 22,
    // outside the line's lower part: a symbol with a word under it (DIESEL; COLD while the oil is cold)
    symbol: { pump: [121.0, 597.5], arrow: [150.0, 616.0], can: [146.0, 612.5], word: { fuel: [150.5, 649.0], oil: [146.0, 649.0] }, cap: 18 },
    rect: { x: 80, y: 430, w: 240, h: 232 },
    // the range puts 70 degC at the end of the blue piece and 130 at the start of the red one
    oil: { min: 50, max: 150, cold: 70, hot: 130, crit: 140 },
    fuel: { low: 0.15, reserveKm: 50 },
};

/**
 * The two blue wings behind the side blocks (the left one, in px from the panel's left edge; the right one is its
 * mirror image): mt_geom.wingDistance. `edge`: the outer contour at mid-height, bowing inward above and below it
 * (edge + k (sqrt(a2 + dy^2) - sqrt(a2))); the top edge a shallow parabola; corners rounded by `round`.
 */
const WING = { edge: 169, k: 0.79, a2: 2250, midY: 360, top: 143, topK: 0.00075, topX: 598, bottom: 579, round: 42 };

/**
 * The theme's size on the panel: the layout drawn `k` times its designed size, in three groups that each grow about
 * their own point, so nothing moves against anything else within a group: the centre (brackets, gear, speed) about
 * `centre`; the left side (wing, tyre block, fuel dial) about `side`, the right side (wing, drive overview / BC,
 * oil dial) about its mirror image. `side` keeps the dials' feet above BMW's bottom row and the side blocks clear of
 * the brackets. The bottom row, the shift lights and the windows onto BMW's own drawing keep their panel places.
 * k 1: as designed (the M3's proportions).
 */
const ZOOM = { k: 1.10, centre: [960, 380], side: [720, 620] };

/** The side blocks and the bottom row. */
const PANELS = {
    // left: tyre pressures (bar) over temperatures (degC), front over rear
    // limShift: how far each column moves out while BMW's LIM ASSIST shows through between them (CAR.limWindow)
    tyres: { icon: [339, 255, 14], header: { x: 360, bar: 265, deg: 300 }, cols: [331, 437], rows: [337, 369, 421, 453], cap: 23, divider: [312, 456, 381], limShift: 16 },
    // left, instead of the tyres: two readouts
    pod: { x0: 300, x1: 486, coolY: 290, turboY: 400, coolIcon: [324, 250], turboIcon: [324, 362], unitX: 484, coolUnitY: 266, turboUnitY: 376, coolLblY: 325, turboLblY: 435 },
    engine: { x: 312, rows: [{ label: 300, value: 340 }, { label: 404, value: 444 }], labelCap: 13, valueCap: 30, unitCap: 15 },
    // right: the odometer over a hairline, the BC page's two title lines, two rows
    bc: { odo: { x: 1396, baseline: 294 }, rule: [1393, 1698, 312], title: { x: 1456, rows: [352, 390] }, labelX: 1456, valueX: 1504, rows: [444, 492],
        labelCap: 12, valueCap: 24, unitCap: 15, titleCap: 16 },
    // the message bar, as the M cluster has it (panel px, not zoomed; measured on a photo of BMW's M cluster with a
    // door open, docs/DESIGN.md): a line between the brackets' "0"s at their lower half, each end turning down a
    // quarter circle (`r`) and fading; the warning triangle above the line's right end; under the line, in the bottom
    // row in place of the mode, the car with its open doors (`icon`, the panel art's 28 x 54 car) and the message
    message: { cx: 960, half: 248, y: 629, r: 13, baseline: 683, cap: 20, room: 340, icon: [756, 681], tri: [1187, 600], triK: 1.35 },
    // The warning triangle sits above the curved right shoulder, inside the right "0".
    doorNotice: { top: 588, cx: 960, half: 248, lip: 598, icon: [753, 652], baseline: 664, tri: [1186, 570], text: 'Door open.' },
    // M Track's own speed-limit sign where the M cluster has it: on the left wing's bottom edge, centred under the tyre
    // block (its cross is at x 350 at this size), its centre just above the contour (panel px; the wing's bottom edge is
    // at y 575 at this size). `ring`: the red ring's inner and outer radius as parts of r; `halo`: how far a new sign's glow
    // reaches
    limit: { cx: 350, cy: 571, r: 41, ring: [0.77, 0.98], cap: 25, cap3: 20, halo: 26 },
    // The active cruise control while it is on, in the tyre block's place (panel px): the car ahead (mt_art_car.js, drawn 1:1
    // from its top left corner `car`) and the distance under it as BMW shows it: a dark surface in perspective from `top` down
    // (half its width there, wider by `slope` a px), with one bright bar for each step of the distance the driver has set
    // (`bars`: the first one's height, each next `grow` px higher, `gap` between them, `lead` above and `tail` below them, `inset`
    // from the surface's sides). `glow`: the bars' light: its reach on the surface and past the surface's edges in px, its
    // strength there and there. `light`: the light that runs up the bars to the car: half its height, how much whiter it makes them
    acc: { rect: { x: 214, y: 214, w: 272, h: 272 }, cx: 350, car: [272, 227], top: 350, half: 85, slope: 0.30,
        bars: { max: 4, h: 19, grow: 1, gap: 5, lead: 8, tail: 11, inset: 13 }, surface: 0.26,
        glow: { reach: [22, 16], on: 0.34, off: 0.36 }, light: { half: 26, white: 0.45 } },
    // M Track's own LIM ASSIST: between the left wing's edge and the tyre pressures, level with the block's cross (panel
    // px). BMW's symbol at 1.15 times its size: a gauge (centre, radius, stroke), LIM beside it, ASSIST under both. The cruise
    // control's symbol takes the same place (a car, a gauge, ASSIST), `rise` px taller
    lim: { cx: 190, cy: 357, w: 72, h: 64, rise: 11, gauge: [22.2, 18.6, 16.1, 4.4], lim: [30.0, 34.6, 32.0], assist: [0.4, 55.4, 62.0], cap: 16.2,
        size: [62.5, 55.6], set: { cap: 22, baseline: 417 }, standby: [0.93, 0.94, 0.95], active: [0.27, 0.87, 0.30] },
    // the speed while BMW's door picture has the middle: small, above it (as BMW's own readout is, beside it)
    doorSpeed: { x: 960, baseline: 240, cap: 40, unitCap: 17, gap: 12 },
    // right, the drive overview: four rows of an icon, a line of text and slanted level bars, inside the right wing
    // `inside`: how far a line's end stays inside the wing's contour (a longer string is drawn smaller)
    setup: { x: 1474, iconX: 1433, top: 231, rowH: 60, barY: 54, pitch: 78, bar: 72, barH: 4.4, rows: [268, 328, 388, 448], inside: 12 },
    strip: { baseline: 704, cap: 27, unitCap: 18, rangeX: 280, clockX: 432, tempX: 1524 },
    off: { x: 1190, baseline: 592, cap: 16 },
};

/** Colours, sRGB 0..1. "track" is the M cluster's: white figures, silver contours, a grey fill, red. */
const PALETTES = {
    track: { lit: [0.93, 0.94, 0.95], litLow: [0.55, 0.57, 0.60], warn: [1.0, 0.50, 0.10], red: [0.95, 0.10, 0.09],
        unlit: [0.062, 0.064, 0.072], unlitRed: [0.30, 0.04, 0.04], silver: [0.78, 0.80, 0.83], label: [0.76, 0.79, 0.84],
        value: [0.99, 0.995, 1.0], cold: [0.07, 0.56, 0.93] },
    silver: { lit: [0.80, 0.82, 0.86], litLow: [0.45, 0.47, 0.50], warn: [1.0, 0.55, 0.12], red: [0.95, 0.12, 0.10],
        unlit: [0.06, 0.062, 0.07], unlitRed: [0.26, 0.04, 0.04], silver: [0.66, 0.68, 0.72], label: [0.52, 0.54, 0.58],
        value: [0.88, 0.89, 0.91], cold: [0.12, 0.54, 0.88] },
    amber: { lit: [1.0, 0.70, 0.30], litLow: [0.60, 0.42, 0.18], warn: [1.0, 0.45, 0.08], red: [1.0, 0.14, 0.10],
        unlit: [0.07, 0.06, 0.05], unlitRed: [0.28, 0.05, 0.04], silver: [0.80, 0.66, 0.48], label: [0.62, 0.53, 0.40],
        value: [1.0, 0.86, 0.66], cold: [0.30, 0.50, 0.95] },
};

/** Engine profiles: scale and shift-light defaults. Diesel numbers are B47-class defaults: check them against
 *  your own tachometer's red zone and set them on the RPM page. */
const PROFILES = {
    diesel: { max: 6000, redline: 5000, warn: 4600, shiftStart: 3000, shiftPoint: 4400,
        cold: { limit: 3000, fullC: 80, coldC: 30 } },
    petrol: { max: 8000, redline: 6500, warn: 5500, shiftStart: 4200, shiftPoint: 6100,
        cold: { limit: 4000, fullC: 90, coldC: 30 } },
};

/** Timings (ms) and the guards' fixed bounds. */
const TIMING = {
    tickMs: 33,              // while shown: signals, safety and every readout this often ...
    frameMs: 1000 / 60,      // ... and the rev pointers this often (cluster-render passes each change on at once)
    idleMs: 250,             // the supervisor while hidden
    showHoldMs: 1000,        // every condition holds this long before M Track shows
    speedStaleMs: 1000,      // no valid speed for this long: released (bounds below)
    speedStaleMinMs: 500, speedStaleMaxMs: 3000,
    rpmStaleMs: 1500,
    pollAfterMs: { speed: 100, rpm: 40 },    // ask the car for them when no notification came for this long
    tyrePollMs: 10000,        // and for the tyres this often; without an answer for tyreStaleMs their values are over
    tyreStaleMs: 25000,
    goneMs: 3000,             // a signal's provider gone for this long: its last values are dropped
    resubMs: 15000,           // a subscription that failed is tried again after this
    readMs: 2000,             // a read the car never answers is given up after this
    probeDelayMs: 20000,      // the car's speed-limit signals are subscribed this long after the start at the latest, ...
    probeShownMs: 1200,       // ... else once M Track has shown for this long (the theme first)
    probeSettleMs: 10000,     // and count as subscribed safely once the app still runs this long after
    pollBackoffMs: 2000,
    ccHoldMs: 15000,         // a new Check Control message: M Track gives way this long
    ccBaseMs: 10000,         // the first newCCMessage this soon after its provider came is the car's last one read back, not a new one
    ccRereadMs: 5000,        // the same one again this soon after its provider was away: read back too
    msgShowMs: 20000,        // then its name shows in the message bar this long; after that the triangle alone
    accWarnMs: 3000,         // the cruise control's or the brakes' warning about the car ahead: BMW's own display until this long after it
    doorMovingKmh: 5,        // a door open above this speed: BMW's own display
    ccWaitMs: 10000,         // at start, wait at most this long for the Check Control list
    ccReadMs: 1500,          // ... or this long after its interface subscribed (an empty list may never come)
    heldBackoffMs: 10000,    // BMW took the panel: ask again after this
    slotPollMs: 240,         // then ask cluster-render this often what the cluster shows: BMW's list keeps the display ...
    listGoneMs: 200,         // ... until it has been gone this long, and M Track is back
    listMaxMs: 60000,        // (a list reported for longer than this is not waited for)
    slotWatchMs: 1000,       // the same for Diagnostics > Car signals > Display: while that is open, and ...
    slotDoorMs: 120000,      // ... for this long after a door moved, and
    slotColdMs: 60000,       // ... after it got 3 degC or colder: BMW's own warning comes and goes then
    flashMs: 125,            // shift flash half-period (app-switched: the KOMBI may not play animations)
    // the fade the KOMBI plays if the app stops: long enough for a busy head unit (a hold of 450 ms, before 0.5.5, let the
    // theme blink when the app came 0.3 s late), and gone within the time a missing speed is given
    watchdogArmMs: 200, watchdogHoldMs: 1200, watchdogFadeMs: 300,
    textArmMs: 1500, textHoldMs: 3000, textsAtOnce: 6,   // text layers (their u_color) fade too, re-armed less often and so many at a time
    stallMs: 300,            // the app later than this with a frame: noted in Diagnostics > Car signals > Display ...
    lateMs: 200,             // ... and the car, not asked meanwhile, has this long to say its speed again
    gapHoldMs: 500,          // a readout the car marks invalid keeps its last value this long (never speed or rpm)
    dayNightMs: 2000,        // the car's day or night must stay this long before M Track follows (a bridge, a tunnel's end)
    killPollMs: 1000,
    errorWindowMs: 10000, errorLimit: 5, errorHoldMs: 2000,
    bcPressMaxMs: 1200,      // a longer press is BMW's trip reset: not a BC click
    bcDebounceMs: 800,       // the stalk and the BC page id report the same click: once within this
    demoMaxMs: 90000,
    parkedKmh: 3,
};

/** In the app's data folder: the kill file; the car's speed-limit signals' changes; a mark while those are subscribed. */
const FILES = { kill: 'DISABLE', history: 'car_signals.json', probeMark: 'car_signals.starting' };

/** cluster-render: the socket (overridable only for the emulator) and the version this app needs. */
const RENDERER = {
    socket: process.env.MTRACK_CR_SOCKET || '/dev/shm/cluster-render/render.sock',
    app: 'markwwd_mtrack',
};

/** The background's three layers side by side (panel px): the wings with all that is on them end inside the outer two. */
const BACKGROUND = { left: { x: 0, y: 0, w: 584, h: 720 }, centre: { x: 584, y: 0, w: 752, h: 720 }, right: { x: 1336, y: 0, w: 584, h: 720 } };

module.exports = { PANEL, BACKGROUND, CAR, BRACKET, SHIFT, CENTRE, GAUGE, WING, ZOOM, PANELS, PALETTES, PROFILES, TIMING, FILES, RENDERER };
