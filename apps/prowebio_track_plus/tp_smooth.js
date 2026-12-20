'use strict';
/**
 * tp_smooth.js - motion for the readouts. Pure, Node 8.
 *
 *   Spring     a critically damped follower: the blades glide to each new rpm without overshoot, at the
 *              cluster-render tick (30 a second) whatever the car's update rate
 *   Lead       an optional look-ahead from the recent slope (Shift Lights' idea): the car reports rpm only when
 *              it changes and not very often, so the lights can come a few ms early while revving. Capped.
 */

class Spring {
    /** omega: stiffness in rad/s (higher follows faster). */
    constructor(omega) { this.w = omega || 28; this.x = null; this.v = 0; }
    reset(x) { this.x = x; this.v = 0; }
    /** Moves toward target over dt seconds and returns the new value. */
    step(target, dt) {
        if (typeof target !== 'number' || !isFinite(target)) return this.x;
        if (this.x === null) { this.x = target; this.v = 0; return this.x; }
        dt = Math.min(Math.max(dt, 0), 0.1);
        // semi-implicit steps of at most 8 ms keep a stiff spring stable
        const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n, w = this.w;
        for (let i = 0; i < n; i++) {
            const a = w * w * (target - this.x) - 2 * w * this.v;
            this.v += a * h;
            this.x += this.v * h;
        }
        if (Math.abs(target - this.x) < 0.5 && Math.abs(this.v) < 5) { this.x = target; this.v = 0; }
        return this.x;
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

module.exports = { Spring, Lead };
