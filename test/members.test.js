'use strict';
const assert = require('assert');
const path = require('path');
const A = path.join(__dirname, '..', 'apps', 'markwwd_mtrack') + path.sep;
const M = require(A + 'mt_members');
const NAMES = {
    yes: ['statusLimiterActive', 'speedLimiter', 'dispSLDStatus', 'StatusSLA', 'dispLIMStatus', 'limStatus', 'cruiseControlState', 'statusDCC', 'ACCState', 'accState', 'valueRequestedSpeed', 'setSpeed', 'targetSpeed',
        'displayDriverAssistanceLongitudinal', 'activeFuncLongitudinal', 'tempomatAktiv', 'speedLimitAssist'],
    no: ['speedLimit', 'displaySpeedLimit', 'statusActualValuePowerACCompressor', 'isVisibleMenuUserAccounts', 'LateralAcceleration', 'longitudinalAccelerationCenterOfGravity', 'offsetSpeed', 'MAX_LIMIT', 'GRAPH', 'climate',
        'ACCELERATION', 'accountName', 'displayChargingCurrentLimit', 'currentGear', 'slack', 'limit', 'accuracy'],
};

module.exports = {
    'names about the limiter: the same ones on the car and in the build'() {
        NAMES.yes.forEach((n) => assert.ok(M.about(n), n));
        NAMES.no.forEach((n) => assert.ok(!M.about(n), n));
        assert.ok(M.aboutPath('cruise.state') && M.aboutPath('a.b.dispSLD') && !M.aboutPath('speed.kmH'));
        const cp = require('child_process');
        if (cp.spawnSync('python3', ['--version']).error) return;       // no Python here (the car's test run): the PC covers it
        const r = cp.spawnSync('python3', ['-c', 'import json,sys; sys.path.insert(0, sys.argv[1]); sys.dont_write_bytecode = True; import build_app as b; print(json.dumps([b.about(n) for n in json.loads(sys.argv[2])]))',
            path.join(__dirname, '..', 'tools'), JSON.stringify(NAMES.yes.concat(NAMES.no))], { encoding: 'utf8' });
        assert.strictEqual(r.status, 0, r.stderr);
        assert.deepStrictEqual(JSON.parse(r.stdout), NAMES.yes.map(() => true).concat(NAMES.no.map(() => false)));
    },
    'the members about the limiter in a type: through structs, typedefs and lists, one that holds itself too'() {
        const types = { Data: { type: 'struct', members: [{ name: 'speed', dataRef: 'Speed' }, { name: 'assist', dataRef: 'Wrap' }, { name: 'next', dataRef: 'Data' }] }, Wrap: { type: 'typedef', dataRef: 'Assist' },
            Speed: { type: 'struct', members: [{ name: 'kmH', dataRef: 'UInt16' }] }, Assist: { type: 'struct', members: [{ name: 'limiterState', dataRef: 'State' }, { name: 'list', dataRef: 'List' }] },
            List: { type: 'array', elementDataRef: 'Item' }, Item: { type: 'struct', members: [{ name: 'setSpeed', dataRef: 'UInt16' }] }, State: { type: 'enum', items: { OFF: 0 } } };
        assert.deepStrictEqual(M.membersAbout('Data', types), [{ path: 'assist.limiterState', ref: 'State' }, { path: 'assist.list.setSpeed', ref: 'UInt16' }]);
        assert.deepStrictEqual([M.membersAbout('Speed', types), M.membersAbout('NotThere', types), M.membersAbout(undefined, types)], [[], [], []]);
    },
    'a value member by member: without counters and checksums, long lists and texts cut'() {
        assert.deepStrictEqual(M.flat({ counter: 3, crc: 9, a: { b: 1.23456, c: null }, l: [1, { d: 'X' }], long: new Array(40).fill(7) }).map((x) => x.join('=')),
            ['a.b=1.235', 'a.c=null', 'l[0]=1', 'l[1].d=X', 'long=[' + '7,'.repeat(28) + '...']);
        assert.deepStrictEqual([M.flat(true), M.flat(undefined), M.flat('EIN')], [[['value', 'true']], [['value', 'undefined']], [['value', 'EIN']]]);
        const wide = {};
        for (let i = 0; i < 900; i++) wide['m' + i] = i;
        assert.strictEqual(M.flat(wide).length, 500);
    },
    'the changes of a big signal: the seldom ones kept with their time, the ones that change all the time left out'() {
        const hist = [], c = new M.Changes(hist);
        c.feed({ rpm: 0, state: 'OFF', gear: 3 }, 't0', 0);
        assert.strictEqual(hist.length, 0, 'the first value is no change');
        for (let i = 1; i <= 200; i++) c.feed({ rpm: i, state: i < 100 ? 'OFF' : 'ON', gear: i < 150 ? 3 : 4 }, 't' + i, i);
        assert.deepStrictEqual(hist, [{ at: 't100', sp: 100, text: 'state: OFF -> ON', p: 'state' }, { at: 't150', sp: 150, text: 'gear: 3 -> 4', p: 'gear' }]);
        // too many: the member with the most gives its oldest, the single one stays
        for (let k = 0; k < 6; k++) for (let i = 0; i < 20; i++) c.feed({ ['x' + k]: i }, 'u', null);
        assert.strictEqual(hist.length, M.KEEP);
        assert.ok(hist.some((h) => h.p === 'state') && hist.some((h) => h.p === 'gear'));
        assert.strictEqual(c.feed({ rpm: 201, state: 'ON' }, 'v', 1), false);
    },
};
