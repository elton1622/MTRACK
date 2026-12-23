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
    'its motion: opens, the car comes nearer, one more step grows, the colour changes; then a light up the bars, and off is off at once'() {
        const { Pace, PACE } = require(A + 'mt_smooth');
        const p = new Pace(), on = (o) => Object.assign({ state: 2, car: true, bars: 2 }, o), rows = [];
        let t = 5000;
        const run = (acc, ms, moving) => { const out = []; for (const end = t + ms; t < end;) { t += 33; out.push(p.at(acc, t, moving)); } return out; };
        const rises = (a) => a.every((x, i) => !i || x >= a[i - 1]), last = (a) => a[a.length - 1];
        const open = run(on(), 1000);
        rows.push(open);
        assert.ok(open[0].grow === 0 && open[0].car === 0 && open[0].bars === 2 && open[0].green === 1);
        assert.ok(rises(open.map((x) => x.grow)) && rises(open.map((x) => x.car)) && open.every((x) => !x.car || x.grow === 1), 'the car once the surface is open');
        assert.deepStrictEqual([last(open).grow, last(open).car], [1, 1]);
        // the light: only now and then, from one end to the other, nothing to send in between
        const calm = run(on(), 9000), lights = calm.map((x) => x.run), seen = lights.filter((x) => x !== null);
        assert.ok(seen.length / lights.length < 0.5 && seen.length / lights.length > 0.35, 'moving for ' + Math.round(100 * seen.length / lights.length) + ' % of the time');
        assert.ok(Math.min.apply(null, seen) < 0.04 && Math.max.apply(null, seen) > 0.96 && lights.every((x, i) => !i || x === null || lights[i - 1] === null || x > lights[i - 1]));
        assert.ok(calm.every((x) => x.grow === 1 && x.car === 1 && x.bars === 2 && x.green === 1));
        // a step more, a step less: over a moment; the car gone, and white: no light then
        const more = run(on({ bars: 4 }), 600).map((x) => x.bars), less = run(on({ bars: 1 }), 900).map((x) => x.bars);
        assert.ok(rises(more) && more.some((x) => x > 2 && x < 3) && last(more) === 4 && rises(less.slice().reverse()) && last(less) === 1);
        const gone = run(on({ car: false }), 700).map((x) => x.car);
        assert.ok(gone.some((x) => x > 0.2 && x < 0.8) && last(gone) === 0);
        const white = run(on({ state: 1 }), 4000);
        assert.ok(white.every((x) => x.run === null) && white.some((x) => x.green > 0.2 && x.green < 0.8) && last(white).green === 0);
        // off: nothing left of it, and the next time it opens anew
        assert.strictEqual(p.at(null, t += 33), null);
        assert.strictEqual(p.at(on(), t += 33).grow, 0);
        // held up or hidden for longer: as it is now, no way there; the same with the motion switched off, and no light
        assert.deepStrictEqual(p.at(on({ bars: 3 }), t += PACE.gapMs + 50, true), { grow: 1, car: 1, bars: 3, green: 1, run: null });
        const q = new Pace(), still = { grow: 1, car: 1, bars: 2, green: 1, run: null };
        for (let i = 0; i < 200; i++) assert.deepStrictEqual(q.at(on(), i * 33, false), still);
        assert.deepStrictEqual(q.at(on({ state: 1, car: false, bars: 4 }), 6700, false), { grow: 1, car: 0, bars: 4, green: 0, run: null });
        // the clock going back is no way back
        assert.strictEqual(q.at(on(), 100, true).grow, 1);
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
