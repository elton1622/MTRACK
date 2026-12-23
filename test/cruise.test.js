'use strict';
// The active cruise control from the cluster's display data (mt_sign.cruise): the names are the G21's own, the values while it is
// on are assumed (docs/RESEARCH.md)
const assert = require('assert');
const path = require('path');
const A = path.join(__dirname, '..', 'apps', 'markwwd_mtrack') + path.sep;
const { cruise, Cruise, limiter } = require(A + 'mt_sign');

const data = (car, color, bars, more) => Object.assign({ speed: { kmH: 80 }, activeCruiseControl: { symbolACC: car, barsColorACC: color, accBarsHUD: bars },
    ldmSym: 'LDM_SYM_NONE', ldmSymColor: 'LDM_OFF', statusLimiter: 'STATUS_INACTIVE', cruiseCtrlSpeedHUD: 65535 }, more);
const says = (v) => { const c = cruise(v); return c.known ? [c.state, c.car, c.bars, c.sym] : null; };

module.exports = {
    'off, holding the speed, standing by, overridden with the pedal; with a car ahead and without'() {
        assert.deepStrictEqual(says(data('LDM_CAR_OFF', 'LDM_OFF', 0)), [0, false, 0, 0]);
        assert.deepStrictEqual(says(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 2)), [2, true, 2, 2]);
        assert.deepStrictEqual(says(data('LDM_CAR_OFF', 'LDM_ACTIVE', 4)), [2, false, 4, 2]);
        assert.deepStrictEqual(says(data('LDM_CAR_ANIMATION', 'LDM_ACTIVE', 4)), [2, true, 4, 2]);
        ['LDM_STANDBY', 'LDM_PASSOVER'].forEach((c) => assert.deepStrictEqual(says(data('LDM_CAR_OFF', c, 1)), [1, false, 1, 1], c));
        // the same as numbers
        assert.deepStrictEqual(says(data(1, 1, 3)), [2, true, 3, 2]);
        assert.deepStrictEqual(says(data(0, 0, 0)), [0, false, 0, 0]);
    },
    'its symbol: the display\'s own colour where it says one; the limiter\'s symbol is not the cruise control\'s'() {
        assert.deepStrictEqual(says(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1, { ldmSym: 'LDM_SYM_ACC_ASSIST', ldmSymColor: 'LDM_STANDBY' })), [2, true, 1, 1]);
        assert.deepStrictEqual(says(data('LDM_CAR_OFF', 'LDM_OFF', 0, { ldmSym: 'LDM_SYM_ACC', ldmSymColor: 'LDM_ACTIVE' })), [2, false, 0, 2], 'the symbol alone');
        const lim = { ldmSym: 'LDM_SYM_SLD_ASSIST', ldmSymColor: 'LDM_ACTIVE', statusLimiter: 'STATUS_ACTIVE', cruiseCtrlSpeedHUD: 50 };
        assert.deepStrictEqual(says(data('LDM_CAR_OFF', 'LDM_OFF', 0, lim)), [0, false, 0, 0], 'the limiter on: the tyres stay');
        assert.strictEqual(limiter(data('LDM_CAR_OFF', 'LDM_OFF', 0, lim)).state, 2);
        assert.deepStrictEqual(says(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1, lim)), [2, true, 1, 0]);
        // on the cruise control's symbol the limiter says nothing of its own
        const l = limiter(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1, { ldmSym: 'LDM_SYM_ACC_ASSIST', ldmSymColor: 'LDM_ACTIVE', cruiseCtrlSpeedHUD: 90 }));
        assert.ok(!l.known || l.state === 0, JSON.stringify(l));
        const c = cruise(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1, { ldmSym: 'LDM_SYM_ACC_ASSIST', ldmSymColor: 'LDM_ACTIVE', cruiseCtrlSpeedHUD: 90 }));
        assert.deepStrictEqual([c.assist, c.set], [true, 90]);
        assert.strictEqual(cruise(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1)).set, 0, '65535: no speed');
    },
    'the warning about the car ahead, from either value, also when the rest is not understood'() {
        assert.strictEqual(cruise(data('LDM_CAR_CRITICAL', 'LDM_CRITICAL', 1)).critical, true);
        assert.strictEqual(cruise(data('LDM_CAR_CRITICAL', 'LDM_OFF', 0)).critical, true);
        assert.strictEqual(cruise(data('LDM_CAR_OFF', 'LDM_CRITICAL', 0)).critical, true);
        assert.strictEqual(cruise(data('LDM_CAR_CRITICAL', 'SOMETHING_NEW', 0)).critical, true);
        assert.strictEqual(cruise(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1)).critical, false);
    },
    'a value of another form, a name not known, a number of steps out of range: nothing made up'() {
        [null, 7, {}, { activeCruiseControl: null }, { activeCruiseControl: 3 }].forEach((v) => assert.strictEqual(says(v), null));
        assert.strictEqual(says(data('LDM_CAR_NORMAL', 'SOMETHING_NEW', 1)), null);
        assert.strictEqual(says(data('LDM_CAR_NORMAL', undefined, 1)), null);
        [0, 5, 255, 1.5, '2', null].forEach((b) => assert.strictEqual(says(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', b))[2], 0, String(b)));
    },
    'over when the data stops for 5 s while moving, held at a standstill, gone with its provider'() {
        const c = new Cruise(), known = (t, up, moving) => c.read(t, up, moving).known;
        assert.strictEqual(known(0, true, true), false);
        assert.strictEqual(c.feed({ speed: 3 }, 0), false, 'a value without it');
        assert.strictEqual(c.feed(data('LDM_CAR_NORMAL', 'LDM_ACTIVE', 1), 1000), true);
        assert.deepStrictEqual([known(1000, true, true), known(5900, true, true), known(6100, true, true), known(600000, true, false), known(900, true, true), known(1100, false, true)], [true, true, false, true, false, false]);
        c.gone(); assert.strictEqual(known(1100, true, true), false);
    },
};
