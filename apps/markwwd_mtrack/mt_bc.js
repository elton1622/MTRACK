'use strict';
/**
 * mt_bc.js - the BC (on-board computer) button and pages. Pure, Node 8, read-only by design: M Track only
 * watches what the car reports about the button; the factory button keeps doing what it does.
 *
 * Two independent sources, either one is enough:
 *   - body.Light.IndicatorSteeringColumn.operationColumnStalks, bit 0x40 (car-verified by Cockpit+ on a
 *     KOMBI4): a press then a release within 1.2 s is a click; a longer hold is BMW's trip reset, not a click.
 *     The stalk's other bits (indicators, high beam, flash) never count.
 *   - KombiIF.statusKombiSelection.statusActivationInstrumentPackBC: changes when the cluster's BC page
 *     changes, i.e. after a click.
 * A click seen on both within the debounce counts once.
 *
 *   const bc = new BcButton();  bc.feedStalk(raw, now) / bc.feedSelection(id, now) -> true on a new click
 *   const pages = new BcPages(); pages.set(['trip', 'range']); pages.next(); pages.current()
 *   const peek = new Peek(); peek.press(now, ms); peek.active(now)
 */
const C = require('./mt_config');
const D = require('./mt_decode');

class BcButton {
    constructor(opts) {
        this.maxPress = (opts && opts.maxPressMs) || C.TIMING.bcPressMaxMs;
        this.debounce = (opts && opts.debounceMs) || C.TIMING.bcDebounceMs;
        this.down = null;          // when the BC bit went down (stalk)
        this.stalkSeen = false;    // the stalk source has reported at least once
        this.selBase = null;       // the last BC page id
        this.selSeen = false;
        this.lastClick = -1e12;
        this.clicks = 0;
        this.lastSource = null;
    }
    _click(now, source) {
        if (now - this.lastClick < this.debounce) return false;
        this.lastClick = now;
        this.clicks++;
        this.lastSource = source;
        return true;
    }
    /** raw: operationColumnStalks (0..254) or null. */
    feedStalk(raw, now) {
        if (typeof raw !== 'number') return false;
        const pressed = (raw & D.STALK_BC) !== 0;
        if (!this.stalkSeen) { this.stalkSeen = true; this.down = pressed ? now : null; return false; }
        if (pressed) { if (this.down === null) this.down = now; return false; }
        if (this.down === null) return false;
        const held = now - this.down;
        this.down = null;
        return held >= 0 && held <= this.maxPress ? this._click(now, 'stalk') : false;
    }
    /** id: statusActivationInstrumentPackBC or null. The first value is the baseline, not a click. */
    feedSelection(id, now) {
        if (typeof id !== 'number') return false;
        if (!this.selSeen) { this.selSeen = true; this.selBase = id; return false; }
        if (id === this.selBase) return false;
        this.selBase = id;
        return this._click(now, 'selection');
    }
    available() { return this.stalkSeen || this.selSeen; }
}

/** The M Track BC panel's pages. */
const PAGES = {
    indiv: { title: 'Valori da', sub: 'Individuale', rows: ['tripKm', 'avgSpeed'] },
    trip: { title: 'Consumo medio', sub: 'Da azzeramento', rows: ['consumption', 'avgSpeed'] },
    range: { title: 'Autonomia', sub: 'Serbatoio', rows: ['range', 'fuelL'] },
    dist: { title: 'Da partenza', sub: 'Distanza e tempo', rows: ['tripKm', 'tripTime'] },
    temps: { title: 'Temperature', sub: 'Motore e esterna', rows: ['coolant', 'oil'] },
};
const PAGE_ORDER = ['indiv', 'trip', 'range', 'dist', 'temps', 'setup'];

class BcPages {
    constructor() { this.list = PAGE_ORDER.slice(); this.i = 0; }
    set(ids) {
        const cur = this.current();
        this.list = PAGE_ORDER.filter((p) => ids.indexOf(p) >= 0);
        const j = this.list.indexOf(cur);
        this.i = j >= 0 ? j : 0;
    }
    next() { if (this.list.length) this.i = (this.i + 1) % this.list.length; return this.current(); }
    current() { return this.list.length ? this.list[this.i] : null; }
    index() { return this.i; }
    count() { return this.list.length; }
}

/** Native BC peek: M Track steps aside for a while after each click, so BMW's own BC card shows. */
class Peek {
    constructor() { this.until = 0; }
    press(now, ms) { this.until = now + ms; this.from = now; }
    /** A clock that went back before the press ends the peek (it never lasts longer than asked). */
    active(now) { return now < this.until && now >= (this.from || 0); }
    cancel() { this.until = 0; }
    left(now) { return this.active(now) ? this.until - now : 0; }
}

module.exports = { BcButton, BcPages, Peek, PAGES, PAGE_ORDER };
