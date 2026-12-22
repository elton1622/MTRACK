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
     * speeds. Off by default (setting carLim): opened, the tyre block's car and cross make room for it.
     */
    limWindow: { x: 300, y: 358, w: 68, h: 61, fade: 4 },
    /**
     * BMW's own door picture, in the middle of its display (the G21's, fitted on two photos with a door open to the
     * badge, the gear letter and the speed-limit sign): the car in 3D with the open door red (x 743-1155,
     * y 293-502), under it the rear seat-belt overview when BMW shows it (x 698-1215, y 466-594) and the message
     * bar "Door open." (x 675-1218, y 588-695). While a door is open M Track opens these two windows onto it
     * (setting doorView) and takes its own gear and speed out of the way. `top` keeps clear of BMW's own speed
     * readout, which ends near x 690 at y 330-380; `bottom` runs from "0" to "0". (BMW's triangle, at x 1258,
     * y 613, is under the right bracket's "0" and stays covered.)
     */
    doorWindow: { top: { x: 716, y: 272, w: 488, h: 196 }, bottom: { x: 694, y: 456, w: 532, h: 244 }, fade: 12 },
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
    rect: { x: 590, y: 10, w: 740, h: 50 },
    perSide: 10, seg: 26, segGap: 8, centreGap: 36, h: 10, y: 34, sag: 8, slant: 5,
};

/** The centre column: the gear with the setup bars beside it, the rule, the speed, a second speed in mph. */
const CENTRE = {
    rect: { x: 736, y: 288, w: 448, h: 256 },
    gear: { cap: 96, baseline: 405, x: 960 },
    stage: { cap: 30 },
    stack: { minX: 1044, gap: 18, w: 45, bar: 9, barGap: 6 },
    rule: { y: 429, half: 216, cap: 46 },
    speed: { cap: 57, baseline: 525, x: 960 },
    unit: { cap: 19, baseline: 486, x: 1089 },
    speed2: { cap: 48, baseline: 597, x: 960 },
    unit2: { cap: 15, baseline: 579, x: 1057 },
    mode: { cap: 19, baseline: 700 },
};

/**
 * M3 / M4 side instruments. Track anchors follow the inside edge of the scale,
 * from empty to full in eighths. Coordinates are in the left dial's frame.
 */
const GAUGE = {
    rail: [[142, 461], [116, 491], [116, 501], [126, 531], [136, 563], [162, 608], [183, 627],
        [192, 635], [203, 641], [215, 642]],
    // the foot, as BMW's: a thin coloured line on from the rail, the end face of a bar (an inverted V), and the bar
    // itself running up and away from `apex`, `thick` px deep under its bright top edge, fading out over `len`
    bottom: [[215, 642], [244, 642.5], [248, 631.5], [252, 642.5]],
    foot: { apex: [248, 631.5], base: [252, 642.5], slope: -0.33, len: 48, thick: 10.5 },
    top: [[142, 461], [150, 465], [146, 456]],
    marks: [[[122, 519], [127, 517]], [[184, 628], [188, 623]], [[147, 577], [155, 574], [150, 581]]],
    // the fill's outer edge and the needle's root: an even 14 to 16 px inside the rail, so a dark channel runs
    // between the scale and the fill, as on BMW's dial
    track: [[247, 627], [215, 627], [194, 616], [177, 595], [161, 574],
        [146, 543], [136, 514], [138, 491], [154, 466]],
    emptyAngle: -21, fullAngle: -5,
    // rim: the fill's bright edge line along the track (px wide); body: the fill's own level under it (the sheet
    // keeps the two apart by level: the shader draws the rim white); sep: the quarter separators across the fill
    pointer: { len: 62, w: 9 }, fill: 57, rim: 3.2, body: 0.74, sep: [0.25, 0.75], labelCap: 18.5,
    // Centre x, y and half-width of the printed numbers in the left frame, low to high.
    labels: { fuel: [[249, 602, 11], [207, 548, 25], [173, 477, 7]], oil: [[241, 602, 23], [203, 550, 31], [181, 490, 31]] },
    numbers: { fuel: ['0', '1/2', '1'], oil: ['50', '100', '150'] },
    rect: { x: 80, y: 430, w: 240, h: 232 },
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
    engine: { x: 312, rows: [{ label: 300, value: 340 }, { label: 404, value: 444 }], labelCap: 13, valueCap: 30, unitCap: 15 },
    // right: the odometer over a hairline, the BC page's two title lines, two rows
    bc: { odo: { x: 1396, baseline: 294 }, rule: [1393, 1698, 312], title: { x: 1465, rows: [356, 396] }, labelX: 1465, valueX: 1520, rows: [450, 501],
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
    // at y 575 at this size). `ring`: the red ring's inner and outer radius as parts of r
    limit: { cx: 350, cy: 571, r: 41, ring: [0.77, 0.98], cap: 25, cap3: 20 },
    // the speed while BMW's door picture has the middle: small, above it (as BMW's own readout is, beside it)
    doorSpeed: { x: 960, baseline: 240, cap: 40, unitCap: 17, gap: 12 },
    // right, the drive overview: four rows of an icon, a line of text and slanted level bars, inside the right wing
    // `inside`: how far a line's end stays inside the wing's contour (a longer string is drawn smaller)
    setup: { x: 1474, iconX: 1433, top: 231, rowH: 60, barY: 54, pitch: 78, bar: 72, barH: 4.4, rows: [268, 328, 388, 448], inside: 12 },
    strip: { baseline: 704, cap: 27, unitCap: 17, rangeX: 283, clockX: 429, tempX: 1490 },
    off: { x: 1190, baseline: 592, cap: 16 },
};

/** Colours, sRGB 0..1. "track" is the M cluster's: white figures, silver contours, a grey fill, red. */
const PALETTES = {
    track: { lit: [0.93, 0.94, 0.95], litLow: [0.55, 0.57, 0.60], warn: [1.0, 0.50, 0.10], red: [0.95, 0.10, 0.09],
        unlit: [0.062, 0.064, 0.072], unlitRed: [0.30, 0.04, 0.04], silver: [0.78, 0.80, 0.83], label: [0.76, 0.79, 0.84],
        value: [0.99, 0.995, 1.0], cold: [0.20, 0.45, 0.95] },
    silver: { lit: [0.80, 0.82, 0.86], litLow: [0.45, 0.47, 0.50], warn: [1.0, 0.55, 0.12], red: [0.95, 0.12, 0.10],
        unlit: [0.06, 0.062, 0.07], unlitRed: [0.26, 0.04, 0.04], silver: [0.66, 0.68, 0.72], label: [0.52, 0.54, 0.58],
        value: [0.88, 0.89, 0.91], cold: [0.25, 0.45, 0.90] },
    amber: { lit: [1.0, 0.70, 0.30], litLow: [0.60, 0.42, 0.18], warn: [1.0, 0.45, 0.08], red: [1.0, 0.14, 0.10],
        unlit: [0.07, 0.06, 0.05], unlitRed: [0.28, 0.05, 0.04], silver: [0.80, 0.66, 0.48], label: [0.62, 0.53, 0.40],
        value: [1.0, 0.86, 0.66], cold: [0.30, 0.50, 0.95] },
};

/** Engine profiles: scale and shift-light defaults. Diesel numbers are B47-class defaults: check them against
 *  your own tachometer's red zone and set them on the RPM page. */
const PROFILES = {
    diesel: { max: 6000, redline: 5000, warn: 4200, shiftStart: 3000, shiftPoint: 4400,
        cold: { limit: 3000, fullC: 80, coldC: 30 } },
    petrol: { max: 8000, redline: 6500, warn: 5500, shiftStart: 4200, shiftPoint: 6100,
        cold: { limit: 4000, fullC: 90, coldC: 30 } },
};

/** Timings (ms) and the guards' fixed bounds. */
const TIMING = {
    tickMs: 33,              // the render loop while shown: cluster-render flushes at most 30 times a second
    idleMs: 250,             // the supervisor while hidden
    showHoldMs: 1000,        // every condition holds this long before M Track shows
    speedStaleMs: 1000,      // no valid speed for this long: released (bounds below)
    speedStaleMinMs: 500, speedStaleMaxMs: 3000,
    rpmStaleMs: 1500,
    pollAfterMs: 200,         // ask the car for speed / rpm when no notification came for this long
    tyrePollMs: 10000,        // and for the tyres this often
    probeDelayMs: 20000,      // the car's speed-limit signals are subscribed this long after the start (the theme first)
    probeSettleMs: 10000,     // and count as subscribed safely once the app still runs this long after
    pollBackoffMs: 2000,
    ccHoldMs: 15000,         // a new Check Control message: M Track gives way this long
    ccBaseMs: 10000,         // the first newCCMessage this soon after start is the car's last one read back, not a new one
    ccRereadMs: 5000,        // the same one again this soon after its provider was away: read back too
    msgShowMs: 20000,        // then its name shows in the message bar this long; after that the triangle alone
    doorMovingKmh: 5,        // a door open above this speed: BMW's own display
    ccWaitMs: 10000,         // at start, wait at most this long for the Check Control list
    ccReadMs: 1500,          // ... or this long after its interface subscribed (an empty list may never come)
    heldBackoffMs: 10000,    // BMW took the panel: ask again after this
    flashMs: 125,            // shift flash half-period (app-switched: the KOMBI may not play animations)
    watchdogArmMs: 150, watchdogHoldMs: 450, watchdogFadeMs: 40,
    textArmMs: 1000, textHoldMs: 2500,   // text layers (their u_color) fade too, re-armed less often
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

module.exports = { PANEL, CAR, BRACKET, SHIFT, CENTRE, GAUGE, WING, ZOOM, PANELS, PALETTES, PROFILES, TIMING, FILES, RENDERER };
