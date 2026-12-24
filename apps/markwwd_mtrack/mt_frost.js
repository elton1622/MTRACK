'use strict';
/**
 * mt_frost.js - the car's warning that it is +3 °C or colder outside (ice on the road), for the bar under the speed. Pure (every
 * time is passed in), Node 8.
 *
 * BMW's display shows it in the bar where "Door open." stands, which M Track covers, and none of the messages M Track
 * reads says so. So M Track shows it itself, from the outside temperature the car sends:
 *   - at the start of a drive that is that cold, and when it gets that cold on the way: once, for showMs
 *   - again once it was clearly warmer in between (which also ends it), or after the car stood parked with the engine off
 * It waits for M Track to show and for the bar to be free (an open door and a Check Control message come first), but no longer
 * than waitMs: BMW's own display showed it meanwhile.
 *
 *   const f = new Frost();
 *   f.at({ outside, running, parked }, now, free, taken) -> the temperature to show, or null
 *     running: the engine runs or the car moves; parked: neither, and not in a driving position
 *     free: M Track shows and the bar is free; taken: BMW's own display has the cluster for a message
 *   f.due                since when the warning is due, null: none is
 */
const FROST = { at: 3, clearAt: 6, showMs: 12000, waitMs: 60000, parkedMs: 60000 };
const num = (v) => typeof v === 'number' && isFinite(v);

class Frost {
    constructor() { this.armed = true; this.due = null; this.from = null; this.parkedAt = null; }
    at(car, now, free, taken) {
        // parked with the engine off: the next start is another drive (the engine also stops at every red light)
        if (!car.parked) this.parkedAt = null;
        else if (this.parkedAt === null || now < this.parkedAt) this.parkedAt = now;
        else if (now - this.parkedAt >= FROST.parkedMs) this.armed = true;
        if (!num(car.outside)) return null;
        if (car.outside >= FROST.clearAt) { this.armed = true; this.due = this.from = null; }
        if (this.armed && car.running && car.outside <= FROST.at) { this.armed = false; this.due = now; this.from = null; }
        if (this.due === null) return null;
        if (this.from === null && free) this.from = now;
        if (taken || now < this.due || (this.from === null ? now - this.due >= FROST.waitMs : now - this.from >= FROST.showMs)) { this.due = this.from = null; return null; }
        return this.from === null ? null : car.outside;
    }
}

module.exports = { Frost, FROST };
