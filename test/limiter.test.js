'use strict';
// LIM ASSIST from the cluster's display data, as the G21 sent it on a drive on December 22 (docs/RESEARCH.md)
const assert = require('assert');
const path = require('path');
const A = path.join(__dirname, '..', 'apps', 'markwwd_mtrack') + path.sep;
const { Limiter, limiter } = require(A + 'mt_sign');
const P = require(A + 'mt_probe');

const DDS = 'de.bmw.infotainment.displaydataserver.DisplayDataServer', TSD = 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl';
const OFF = { ldmSym: 'LDM_SYM_NONE', ldmSymColor: 'LDM_OFF', statusLimiter: 'STATUS_INACTIVE', cruiseCtrlSpeedHUD: 65535 };
const on = (kmh, more) => Object.assign({ ldmSym: 'LDM_SYM_SLD_ASSIST', ldmSymColor: 'LDM_ACTIVE', statusLimiter: 'STATUS_ACTIVE', cruiseCtrlSpeedHUD: kmh }, more);
// the whole value, with some of its other members
const data = (lim, speed, rpm) => Object.assign({ speed: { kmH: speed, mlsH: Math.round(speed / 1.609) }, activeCruiseControl: { symbolACC: 'LDM_CAR_OFF', barsColorACC: 'LDM_OFF', accBarsHUD: 0 },
    xSpeedLimitAssist: { vSLISymbol: 'LDM_VZA_VSLI_NO_SYMBOL', statusVZA: 'STATUS_INACTIVE', ldmAdditionalSign: 'NO_TAKEOVER_OFFER', vSLISpeedValue: 0 }, rpm, currentGear: 103, pia: { piaSliNpi: 8 } }, lim);
/** A Live with the G21's two interfaces: TrafficSignDisplayControl in the list but not on the car, the display data on it. */
function rig(tsdThere) {
    const h = {}, sub = {}, r = { t: 1e6, speed: 50, sub, h };
    const signals = { watch: (iface, i, handlers) => { h[iface] = handlers; sub[iface] = { available: iface === DDS || tsdThere, shutdown() { this.over = true; } }; return Promise.resolve(sub[iface]); } };
    r.live = new P.Live({ signals, now: () => r.t, log: null, lookMs: 0, clock: () => 't', speed: () => r.speed,
        targets: [{ iface: TSD, instance: '1', others: [], fields: { displayDriverAssistanceLongitudinal: 's' }, events: [] }, { iface: DDS, instance: '1', others: [], fields: { functionalLibraryData: 'rs', codingData: 'rs' }, events: [] }] });
    r.send = (lim) => h[DDS].functionalLibraryData(data(lim, r.speed, 1500 + r.t % 97));
    r.now = () => { const l = r.live.limiter(r.t); return l.known ? [l.state, l.assist, l.set] : l.why; };
    return r;
}

module.exports = {
    async 'the drive: on at 46, 50, off, on at 53, off, on at 50, off, each within one message'() {
        const r = rig(false);
        assert.strictEqual(r.now(), 'the car\'s signals are not read yet');
        await r.live.start();
        assert.strictEqual(r.now(), 'no source for it on this car so far');
        coding(r);
        const drive = [[0, 41, OFF], [2, 45, on(46)], [4, 46, on(50)], [41, 51, OFF], [48, 52, on(53)], [54, 54, OFF], [61, 49, on(50)], [69, 48, OFF]];
        const want = [[0, false, 0], [2, true, 46], [2, true, 50], [0, false, 0], [2, true, 53], [0, false, 0], [2, true, 50], [0, false, 0]];
        const t0 = r.t;
        drive.forEach((d, i) => {
            const end = i + 1 < drive.length ? drive[i + 1][0] : d[0] + 5;
            r.speed = d[1];
            for (let t = d[0] * 1000; t < end * 1000; t += 80) {          // 12 a second
                r.t = t0 + t;
                r.send(d[2]);
                assert.deepStrictEqual(r.now(), want[i], 'at ' + t + ' ms');
            }
        });
        r.live.stop();
        assert.strictEqual(r.now(), 'the car\'s signals are not read yet');
    },
    async 'over when the data stops while driving; held at a standstill with the engine stopped; gone with its provider'() {
        const r = rig(false);
        await r.live.start();
        r.send(on(50));
        r.t += 4900; assert.deepStrictEqual(r.now(), [2, true, 50]);
        r.t += 200; assert.strictEqual(r.now(), 'the last state is too old');
        r.send(on(50, { ldmSymColor: 'LDM_STANDBY' }));
        r.speed = 0; r.t += 600e3; assert.deepStrictEqual(r.now(), [1, true, 50], 'at a red light nothing in it changes');
        r.speed = null; assert.deepStrictEqual(r.now(), [1, true, 50]);
        r.speed = 30; assert.strictEqual(r.now(), 'the last state is too old', 'moving again, still nothing');
        r.send(on(50)); assert.deepStrictEqual(r.now(), [2, true, 50]);
        r.live._look();
        r.sub[DDS].available = false; assert.strictEqual(r.now(), 'no source for it on this car so far');
        r.sub[DDS].available = true; assert.strictEqual(r.now(), 'the car has sent no state yet', 'back: only a new value counts');
        r.live.stop();
    },
    async 'a car that has BMW\'s own limiter signal too: that one while it says something, else the display data'() {
        const r = rig(true), own = (st) => ({ invalidFlag: 0, dispSLD: { dispSLDStatus: st }, StatusSLA: 'SLA_AKTIV_MANUELL', valueRequestedSpeed: 70 });
        await r.live.start();
        r.send(on(50)); assert.deepStrictEqual(r.now(), [2, true, 50], 'there but silent');
        r.h[TSD].displayDriverAssistanceLongitudinal(own('SLD_STANDBY'));
        r.send(on(50)); assert.deepStrictEqual(r.now(), [1, true, 70]);
        r.live.stop();
    },
    'its words: the symbol, its colour, the speed; the cruise control\'s symbol is not the limiter\'s; anything else is not known'() {
        const says = (v) => { const l = limiter(data(v, 50, 1500)); return l.known ? [l.state, l.assist, l.set] : null; };
        assert.deepStrictEqual(says(OFF), [0, false, 0]);
        assert.deepStrictEqual(says(on(50)), [2, true, 50]);
        assert.deepStrictEqual(says(on(50, { ldmSym: 'LDM_SYM_SLD' })), [2, false, 50], 'without Speed Limit Assist: LIM alone');
        ['LDM_STANDBY', 'LDM_PASSOVER', 'LDM_CRITICAL'].forEach((c) => assert.deepStrictEqual(says(on(50, { ldmSymColor: c })), [1, true, 50], c));
        assert.deepStrictEqual(says(on(50, { ldmSymColor: 'LDM_OFF' })), [0, false, 0]);
        assert.deepStrictEqual(says(on(130, { ldmSym: 'LDM_SYM_XCC' })), [0, false, 0]);
        [65535, 0, 9, 301, 50.5, '50', null, undefined].forEach((n) => assert.deepStrictEqual(says(on(n)), [2, true, 0], 'no set speed: ' + n));
        [{ ldmSymColor: 'LDM_NEW' }, { ldmSymColor: 1 }, { ldmSymColor: undefined }, { ldmSym: 1 }, { ldmSym: null }].forEach((x) => assert.strictEqual(says(on(50, x)), null, JSON.stringify(x)));
        assert.ok(/ldmSym LDM_SYM_SLD_ASSIST, ldmSymColor LDM_NEW, cruiseCtrlSpeedHUD 50/.test(limiter(on(50, { ldmSymColor: 'LDM_NEW' })).why), 'Diagnostics shows the words as sent');
        const l = new Limiter();
        l.feed(on(50), 1000); assert.strictEqual(l.read(999, true, false).known, false, 'a clock that jumped back');
    },
};
/** Its neighbour, sent once at the start, says nothing about the limiter. */
function coding(r) { r.h[DDS].codingData({ sliSpeedLimitEnable: 1, sliWarningEnable: 1, sliPermanentEnable: 8 }); }
