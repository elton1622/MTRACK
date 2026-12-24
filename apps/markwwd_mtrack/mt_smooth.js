'use strict';
/**
 * mt_smooth.js - motion for the readouts. Pure, Node 8.
 *
 *   Glide      the rev pointers' motion between the car's rpm messages: calm on small changes, close behind a real pull,
 *              never past the car's value on its own swing. An even sweep at any frame rate, whatever the car's own rate
 *   SignPop    M Track's speed-limit sign when a new limit is read: the old one goes, the new one comes with a short glow
 *   Pace       the cruise control's picture in motion: it opens, the car ahead comes nearer or drives off, the bars and the
 *              colour change over a moment, and while it holds the speed a light runs up the bars
 *   Lead       an optional look-ahead from the recent slope (Shift Lights' idea): the car reports rpm only when
 *              it changes and not very often, so the lights can come a few ms early while revving. Capped.
 */

/**
 * The shown rpm. feed() takes each value the car sends, at() gives the value to draw now.
 *
 * An engine never stands still: at a steady cruise its revs wander by some 50 rpm, several times a second, and a pointer that
 * follows them twitches. So the pointer closes in on the car's value as fast as it is away from it: slowly on a small
 * change, quickly on a big one (a gear change, a blip), then through a short second step that takes the edge off its start.
 * Neither can swing past the value. In a real pull (the trend past `slow`..`fast` rpm/s) the value also runs on along the trend
 * until the next message, so the sweep is even and close behind the engine. A trend that turns or slows is dropped at once.
 */
const FEEL = {
    // rest, go: the share of the way closed a second, near the value and far from it (1/s); near, far: what that is (rpm);
    // slow, fast: a trend under `slow` is wandering, past `fast` a pull (rpm/s); ease: the second step (1/s)
    calm: { rest: 2.6, go: 22, near: 50, far: 400, slow: 220, fast: 650, ease: 24 },
    quick: { rest: 8, go: 26, near: 25, far: 250, slow: 120, fast: 400, ease: 32 },
};
const GLIDE = {
    trendMs: 220,        // the trend is taken over this long
    window: 1.3,         // and run on along for this long, in message intervals
    cap: 150,            // rpm: never further than this from what the car sent
    gapMs: 400,          // two values further apart than this give no trend
};
const ramp = (x, a, b) => { const k = Math.min(Math.max((x - a) / (b - a), 0), 1); return k * k * (3 - 2 * k); };

class Glide {
    constructor(feel) { this.feel(feel); this.reset(null); }
    /** 'calm' or 'quick' (FEEL). */
    feel(name) { this.look = FEEL[name] || FEEL.calm; }
    /** Stands at x (null: at the first value fed). */
    reset(x) {
        const known = typeof x === 'number';
        this.x = this.z = known ? x : null;        // drawn, and the first step behind it
        this.s = known ? x : null; this.at0 = null; // the car's last new value and when
        this.m = 0;                                // its trend, rpm/s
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
            const m = (value - this.s) / g * 1000;
            this.m += (m - this.m) * (1 - Math.exp(-g / GLIDE.trendMs));
            if (this.m * m <= 0) this.m = 0; else if (Math.abs(this.m) > 1.6 * Math.abs(m)) this.m = 1.6 * m;
        } else this.m = 0;                         // the first one, one after a gap, or a clock that went back
        this.s = value; this.at0 = t;
    }
    /** The value to draw at t, dt seconds after the last one. */
    at(t, dt) {
        if (this.s === null) return null;
        if (this.x === null) { this.x = this.z = this.s; return this.x; }
        dt = Math.min(Math.max(dt, 0), 0.1);
        const L = this.look, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n, span = this.gap * GLIDE.window;
        const m = this.m * ramp(Math.abs(this.m), L.slow, L.fast);
        let goal = this.s;
        for (let i = 1; i <= n; i++) {
            const age = Math.max(0, t - this.at0 - (n - i) * h * 1000);
            const run = age <= span ? age : span * Math.exp((span - age) / (0.5 * span));
            const on = m * run / 1000;
            goal = this.s + Math.min(Math.max(on, -GLIDE.cap), GLIDE.cap);
            const e = goal - this.z;
            this.z += (e * (L.rest + (L.go - L.rest) * ramp(Math.abs(e), L.near, L.far)) + (age <= span && e * m > 0 && Math.abs(on) < GLIDE.cap ? m : 0)) * h;
            this.x += (this.z - this.x) * L.ease * h;
        }
        // at rest: on the car's value to the digit, and nothing more to send
        if (Math.abs(goal - this.s) < 0.5 && Math.abs(this.s - this.z) < 1 && Math.abs(this.s - this.x) < 1) this.x = this.z = this.s;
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

/**
 * M Track's own speed-limit sign in motion: at(limit, now) -> { limit: the figure to draw (0 none), size: 0..1.1 of its own size,
 * glow: 0..1 }. When the car reads another limit the sign there draws together and is gone, the new one opens a little past
 * its size and settles, with a glow that fades. The first look and one after a gap (hidden meanwhile, the app held up): the
 * sign as it is, without the way there. limit 0: the car says there is none, the sign goes the same way; null: BMW's own sign
 * shows through its window, M Track's is gone at once.
 */
const POP = { outMs: 150, inMs: 380, over: 1.5, glowMs: 1100, gapMs: 400 };
class SignPop {
    constructor() { this.reset(); }
    reset() { this.t = null; this.limit = 0; this.size = 0; this.k = 1; this.since = null; }
    at(limit, now) {
        const to = limit || 0, dt = this.t === null ? -1 : now - this.t;
        this.t = now;
        if (dt < 0 || dt > POP.gapMs || limit === null) { this.limit = to; this.k = 1; this.size = to ? 1 : 0; this.since = null; }
        else if (to !== this.limit) {
            this.size = Math.max(0, this.size - dt / POP.outMs);
            this.since = null;
            if (this.size === 0) { this.limit = to; this.k = 0; if (to) this.since = now; }
        } else if (to && (this.k < 1 || this.size < 1)) {
            // (coming back to the limit it was just leaving: from the size it has)
            if (this.k >= 1) this.size = Math.min(1, this.size + dt / POP.outMs);
            else {
                this.k = Math.min(1, this.k + dt / POP.inMs);
                const q = this.k - 1;
                this.size = 1 + (POP.over + 1) * q * q * q + POP.over * q * q;
            }
        }
        const age = this.since === null ? -1 : (now - this.since) / POP.glowMs;
        if (age >= 1) this.since = null;
        const r3 = (x) => Math.round(x * 1000) / 1000;
        return { limit: this.limit, size: r3(this.size), glow: age >= 0 && age < 1 ? r3((1 - age) * (1 - age)) : 0 };
    }
}

module.exports = { Glide, GLIDE, FEEL, Lead, Pace, PACE, SignPop, POP };
