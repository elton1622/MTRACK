'use strict';
/**
 * mt_frost.js - when BMW's display warns that it is +3 °C or colder outside (ice on the road). Pure (every time is passed in),
 * Node 8.
 *
 * BMW shows the warning in its bar under the speed, where "Door open." stands, and M Track covers that place. None of the
 * messages M Track reads says that it is there, so the time is taken from the outside temperature the car sends:
 *   - at the start of a drive that is that cold, and when it gets that cold on the way: once, for the time given
 *   - again once it was clearly warmer in between (which also ends it), or after the car stood parked with the engine off
 * For that time M Track opens its window onto BMW's own bar. It counts from the temperature on, not from when M Track shows:
 * until then BMW's display showed it by itself.
 *
 *   const f = new Frost();
 *   f.at({ outside, running, parked }, now, showMs) -> true while BMW's warning may be on its display
 *     running: the engine runs or the car moves; parked: neither, and not in a driving position
 */
const FROST = { at: 3, clearAt: 6, parkedMs: 60000 };
const num = (v) => typeof v === 'number' && isFinite(v);

class Frost {
    constructor() { this.armed = true; this.due = null; this.parkedAt = null; }
    at(car, now, showMs) {
        // parked with the engine off: the next start is another drive (the engine also stops at every red light)
        if (!car.parked) this.parkedAt = null;
        else if (this.parkedAt === null || now < this.parkedAt) this.parkedAt = now;
        else if (now - this.parkedAt >= FROST.parkedMs) this.armed = true;
        if (num(car.outside)) {
            if (car.outside >= FROST.clearAt) { this.armed = true; this.due = null; }
            if (this.armed && car.running && car.outside <= FROST.at) { this.armed = false; this.due = now; }
        }
        if (this.due !== null && (now < this.due || now - this.due >= showMs)) this.due = null;
        return this.due !== null;
    }
}

module.exports = { Frost, FROST };
