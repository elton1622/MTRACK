'use strict';
/**
 * mt_clock.js - the time M Track counts with. Node 8.
 *
 *   mono()    milliseconds on a clock nobody sets, for every age, hold and wait
 *
 * Date.now() is the head unit's own time: it jumps when the car sets it (after a start, by GPS, a time zone), and a jump
 * of a few ms back made the newest speed look like one from the future. Date is only for the times shown and kept.
 */
const mono = () => { const h = process.hrtime(); return h[0] * 1000 + h[1] / 1e6; };

module.exports = { mono };
