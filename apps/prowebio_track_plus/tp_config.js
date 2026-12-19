'use strict';
/**
 * tp_config.js - every tunable of Track+ in one place. Plain Node 8 (the car's 8.16.2): no optional chaining,
 * no ??, no object spread, no optional catch binding.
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
    /** BMW's seat-belt telltale, drawn over the panel */
    belt: [587, 663, 626, 700],
};

/** The RPM blades (both mirrored about x 960). Angles in degrees from the leftward horizontal, + downward. */
const BLADE = {
    // the left blade is an arc of the circle centred at (cx + offset, cy): its inner edge at radius r
    offset: 150, cy: 365, r: 430,
    a0: 31,          // s = 0 (0 rpm), the lower end
    a1: -33,         // s = 1 (max rpm), the upper end
    w0: 14, w1: 44,  // thickness at s = 0 and s = 1 (it grows outward)
    gap: 3,          // px between segments
    tick: { gap: 7, minor: 9, major: 16 },
    numeral: { gap: 30, cap: 26 },   // outside the blade, centred this far past its outer edge
    rect: { x: 572, y: 40, w: 232, h: 604 },  // the left blade's layer (the right one is its mirror image)
};

const SHIFT = {
    rect: { x: 590, y: 10, w: 740, h: 56 },
    perSide: 10, seg: 26, segGap: 8, centreGap: 36, h: 11, y: 31, sag: 10, slant: 5,
};

const CENTRE = {
    rect: { x: 690, y: 150, w: 540, h: 470 },
    gear: { cap: 190, baseline: 418, x: 960 },
    stage: { cap: 44 },
    speed: { cap: 78, baseline: 537, x: 960 },
    unit: { cap: 19, baseline: 576 },
    rule: { y: 445, w: 300 },
    mode: { cap: 17, baseline: 150 },
};

/** Fuel (far left) and oil temperature (far right) gauges: arcs mirrored about x 960. */
const GAUGE = {
    // the left gauge is an arc of the circle centred at (xEdge + r, cy); its band runs from radius r - band to r
    xEdge: 80, cy: 455, r: 520,
    a0: 18, a1: -18,                // s = 0 at the bottom, s = 1 at the top
    band: 8,
    rect: { x: 36, y: 268, w: 150, h: 386 },
    oil: { min: 50, max: 150, cold: 70, hot: 130, crit: 140 },
    fuel: { low: 0.15, reserveKm: 50 },
};

/** Side information panels and the bottom row. */
const PANELS = {
    left: { x: 205, align: 'left' },
    right: { x: 1715, align: 'right' },
    rows: [{ label: 300, value: 362 }, { label: 438, value: 500 }],
    title: 240, dots: 568,
    labelCap: 15, valueCap: 42, unitCap: 18,
    strip: { baseline: 702, cap: 20, clockX: 205, tempX: 372, rangeX: 1342 },
};

/** Colours, sRGB 0..1. */
const PALETTES = {
    track: { lit: [0.93, 0.94, 0.96], litLow: [0.72, 0.75, 0.80], warn: [1.0, 0.64, 0.12], red: [1.0, 0.17, 0.16],
        unlit: [0.105, 0.11, 0.128], unlitRed: [0.24, 0.05, 0.06], silver: [0.66, 0.68, 0.72], label: [0.56, 0.58, 0.62],
        value: [0.95, 0.955, 0.965] },
    silver: { lit: [0.80, 0.82, 0.86], litLow: [0.60, 0.62, 0.67], warn: [1.0, 0.64, 0.12], red: [1.0, 0.17, 0.16],
        unlit: [0.10, 0.105, 0.12], unlitRed: [0.22, 0.05, 0.06], silver: [0.62, 0.64, 0.68], label: [0.52, 0.54, 0.58],
        value: [0.90, 0.91, 0.93] },
    amber: { lit: [1.0, 0.70, 0.30], litLow: [0.86, 0.55, 0.20], warn: [1.0, 0.50, 0.08], red: [1.0, 0.16, 0.12],
        unlit: [0.11, 0.095, 0.08], unlitRed: [0.24, 0.05, 0.05], silver: [0.74, 0.62, 0.46], label: [0.62, 0.53, 0.40],
        value: [1.0, 0.86, 0.66] },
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
    showHoldMs: 1000,        // every condition holds this long before Track+ shows
    speedStaleMs: 1000,      // no valid speed for this long: released (bounds below)
    speedStaleMinMs: 500, speedStaleMaxMs: 3000,
    rpmStaleMs: 1500,
    pollAfterMs: 200,        // ask the car for speed / rpm when no notification came for this long
    pollBackoffMs: 2000,
    ccHoldMs: 15000,         // a new Check Control message: Track+ gives way this long
    heldBackoffMs: 10000,    // BMW took the panel: ask again after this
    flashMs: 125,            // shift flash half-period (app-switched: the KOMBI may not play animations)
    watchdogArmMs: 150, watchdogHoldMs: 450, watchdogFadeMs: 40,
    textArmMs: 1000, textHoldMs: 2500,   // text layers (their u_color) fade too, re-armed less often
    killPollMs: 1000,
    errorWindowMs: 10000, errorLimit: 5, errorHoldMs: 2000,
    bcPressMaxMs: 1200,      // a longer press is BMW's trip reset: not a BC click
    bcDebounceMs: 250,
    demoMaxMs: 90000,
    textMinMs: 250,          // a panel readout changes at most 4 times a second
    parkedKmh: 3,
};

/** Filenames in the app's data folder. */
const FILES = { kill: 'DISABLE', diag: 'trackplus-diag.log' };

/** cluster-render: the socket (overridable only for the emulator) and the version this app needs. */
const RENDERER = {
    socket: process.env.TRACKPLUS_CR_SOCKET || '/dev/shm/cluster-render/render.sock',
    app: 'prowebio_track_plus',
};

module.exports = { PANEL, CAR, BLADE, SHIFT, CENTRE, GAUGE, PANELS, PALETTES, PROFILES, TIMING, FILES, RENDERER };
