'use strict';
/**
 * mt_smooth.js - motion for the readouts. Pure, Node 8.
 *
 *   Glide      the rev pointers' motion between the car's rpm messages: runs on along the recent slope until the
 *              next one is due, through a spring as stiff as the messages are frequent. An even sweep at any
 *              frame rate, whatever the car's own rate
 *   Pace       the cruise control's picture in motion: it opens, the car ahead comes nearer or drives off, the bars and the
 *              colour change over a moment, and while it holds the speed a light runs up the bars
 *   Lead       an optional look-ahead from the recent slope (Shift Lights' idea): the car reports rpm only when
 *              it changes and not very often, so the lights can come a few ms early while revving. Capped.
 */

/**
 * The shown rpm. feed() takes each value the car sends, at() gives the value to draw now.
 *
 * Between two messages the target runs on along their slope (GLIDE.ahead of it, at most GLIDE.cap rpm) and, when the
 * next one stays out, back to the last value the car sent. The spring follows it with the slope fed forward, so a
 * steady pull is drawn as an even sweep and not as a run-and-stop from message to message. Where the slope turns
 * (throttle lifted, a gear change) the old one is dropped at once.
 */
const GLIDE = {
    slope: 0.6,          // weight of the newest slope against the ones before
    ahead: 0.6,          // how much of the slope the target runs on along
    window: 1.3,         // and for how long, in message intervals
    cap: 150,            // rpm: never further than this from what the car sent
    stiff: 2.1,          // the spring: rad/s for each message a second ...
    min: 18, max: 40,    // ... within these
    gapMs: 400,          // two values further apart than this give no slope
};

class Glide {
    constructor() { this.reset(null); }
    /** Stands at x (null: at the first value fed). */
    reset(x) {
        const known = typeof x === 'number';
        this.x = known ? x : null; this.v = 0;     // drawn: rpm, rpm/s
        this.s = known ? x : null; this.at0 = null; // the car's last new value and when
        this.m = 0;                                // its slope, rpm/ms
        this.gap = 60;                             // the usual time between two new values, ms
    }
    /** A value from the car at t (ms). The same value again within gapMs says nothing new (a read between two messages). */
    feed(value, t) {
        if (typeof value !== 'number' || !isFinite(value)) return;
        const g = this.at0 === null ? Infinity : t - this.at0;
        if (g >= 0 && g < GLIDE.gapMs && value === this.s) return;
        if (g === 0) { this.s = value; return; }
        if (g > 0 && g < GLIDE.gapMs) {
            this.gap += 0.3 * (Math.min(Math.max(g, 16), 250) - this.gap);
            const m = (value - this.s) / g;
            this.m = GLIDE.slope * m + (1 - GLIDE.slope) * (m * this.m > 0 ? this.m : 0);
        } else this.m = 0;                         // the first one, one after a gap, or a clock that went back
        this.s = value; this.at0 = t;
    }
    /** The value to draw at t, dt seconds after the last one. */
    at(t, dt) {
        if (this.s === null) return null;
        if (this.x === null) { this.x = this.s; this.v = 0; return this.x; }
        dt = Math.min(Math.max(dt, 0), 0.1);
        const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
        const w = Math.min(Math.max(GLIDE.stiff * 1000 / this.gap, GLIDE.min), GLIDE.max);
        const span = this.gap * GLIDE.window;
        let goal = this.s;
        for (let i = 1; i <= n; i++) {
            const age = Math.max(0, t - this.at0 - (n - i) * h * 1000);
            const run = age <= span ? age : span * Math.exp((span - age) / (0.5 * span));
            const d = this.m * GLIDE.ahead * run;
            const off = Math.min(Math.max(d, -GLIDE.cap), GLIDE.cap);
            const vGoal = age <= span && off === d ? this.m * GLIDE.ahead * 1000 : 0;
            goal = this.s + off;
            this.v += (w * w * (goal - this.x) + 2 * w * (vGoal - this.v)) * h;
            const from = this.x;
            this.x += this.v * h;
            // its own swing must not carry it past the cap either (coming from a value further away is no swing)
            const top = this.s + GLIDE.cap, low = this.s - GLIDE.cap;
            if (this.x > top && from <= top) { this.x = top; this.v = 0; }
            if (this.x < low && from >= low) { this.x = low; this.v = 0; }
        }
        // at rest: on the car's value to the digit, and nothing more to send
        if (Math.abs(goal - this.s) < 0.5 && Math.abs(this.s - this.x) < 0.5 && Math.abs(this.v) < 5) { this.x = this.s; this.v = 0; }
        return Math.max(0, this.x);
    }
}

class Lead {
    constructor() { this.hist = []; }
    /** Adds a sample (value, time ms) and returns value + slope * leadMs while rising fast, capped at cap. */
    feed(value, t, leadMs, cap) {
        if (typeof value !== 'number') return value;
        this.hist.push([t, value]);
        // a clock that went back: the older samples are from another timeline
        if (this.hist.length > 1 && t < this.hist[this.hist.length - 2][0]) this.hist = [[t, value]];
        while (this.hist.length > 2 && t - this.hist[0][0] > 150) this.hist.shift();
        if (!leadMs || this.hist.length < 2) return value;
        const a = this.hist[0], b = this.hist[this.hist.length - 1];
        const dt = b[0] - a[0];
        if (dt <= 0) return value;
        const slope = (b[1] - a[1]) / dt;            // per ms
        if (slope * 1000 < 1000) return value;       // under 1000 rpm/s: nothing
        return value + Math.min(cap || 300, slope * leadMs);
    }
}

/**
 * The cruise control's picture, from what the car says now (Engine._acc) to what is drawn: at(acc, now, moving) ->
 * { grow: 0..1 how far it has opened, car: 0..1, bars: 0..4 with fractions, green: 0 white .. 1 green, run: how far the light has
 * come, 0 at the driver's end .. 1 at the car, null while there is none }, or null while it is off: gone at once, no picture outlives
 * the state it shows. `moving` false, and after a gap (hidden meanwhile, the app held up): everything as it is, without the way there.
 */
const PACE = {
    openMs: 380, carMs: 520, barMs: 240, colorMs: 260,
    waitMs: 700, runMs: 1300, everyMs: 3000,     // the light: first after waitMs, runMs from end to end, every everyMs
    gapMs: 400,
};
class Pace {
    constructor() { this.reset(); }
    reset() { this.t = null; this.grow = 0; this.car = 0; this.bars = 0; this.green = 0; this.since = null; }
    at(acc, now, moving) {
        if (!acc) { this.reset(); return null; }
        const dt = this.t === null ? 0 : now - this.t, car = acc.car ? 1 : 0, green = acc.state === 2 ? 1 : 0;
        const to = (x, y, ms) => (x < y ? Math.min(y, x + dt / ms) : Math.max(y, x - dt / ms));
        if (this.t === null) { this.bars = acc.bars; this.green = green; }
        if (moving === false || dt < 0 || dt > PACE.gapMs) {
            this.grow = 1; this.car = car; this.bars = acc.bars; this.green = green;
        } else {
            this.grow = to(this.grow, 1, PACE.openMs);
            if (this.grow >= 1 || !car) this.car = to(this.car, car, PACE.carMs);       // (the car once there is a road for it)
            this.bars = to(this.bars, acc.bars, PACE.barMs);
            this.green = to(this.green, green, PACE.colorMs);
        }
        this.t = now;
        if (!green || moving === false) this.since = null; else if (this.since === null || now < this.since) this.since = now;
        const k = this.since === null ? -1 : (now - this.since - PACE.waitMs) % PACE.everyMs;
        const soft = (x) => x * x * (3 - 2 * x), r3 = (x) => Math.round(x * 1000) / 1000;
        return { grow: r3(1 - (1 - this.grow) * (1 - this.grow)), car: r3(soft(this.car)), bars: r3(this.bars), green: r3(this.green), run: k >= 0 && k < PACE.runMs ? r3(k / PACE.runMs) : null };
    }
}

module.exports = { Glide, GLIDE, Lead, Pace, PACE };
