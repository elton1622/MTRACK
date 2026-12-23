'use strict';
/* What the cluster shows, read from cluster-render's status text. Node 8 compatible. */
const assert = require('assert');
const S = require('../apps/markwwd_mtrack/mt_slots');

const PANEL = 'target panel: slot 0x203 scene 0x10004f8 1920x720: ';
const text = (state, slots) => ['cluster-render 0.10.0 up 812 s', 'target hud: slot 0x373 scene 0x1000400 480x240: idle', PANEL + state].concat(slots, ['']).join('\n');
const SHOWN = text('shown', ['slot 0x200 status 1: 0x1000300 class 0 map 0', 'slot 0x202 status 1: 0x1000351 class 512 map 0', 'slot 0x203 status 2: 0x10004f8 class 0 map 1']);
const LIST = text('waiting (slot locked)', ['slot 0x200 status 1: 0x1000300 class 0 map 0', 'slot 0x202 status 2: 0x1000351 class 512 map 1, 0x1000352 class 0 map 0', 'slot 0x203 status 1: 0x10004f8 class 0 map 0']);

module.exports = {
    'the status text: the panel\'s own slot and scene, each reported slot with its contents'() {
        const t = S.parse(LIST);
        assert.deepStrictEqual(t.panel, { slot: 0x203, scene: 0x10004f8 });
        assert.deepStrictEqual(t.slots[0x202], { status: 2, rows: [{ id: 0x1000351, klass: 512, map: 1 }, { id: 0x1000352, klass: 0, map: 0 }] });
        assert.deepStrictEqual(Object.keys(t.slots).map(Number), [0x200, 0x202, 0x203]);
        ['', null, undefined, 'something else entirely', PANEL + 'idle\n', 'slot 0x203 not reported'].forEach((x) => assert.strictEqual(S.parse(x), null, 'no slot named: ' + x));
    },
    'BMW\'s list: a content of its own in the panel\'s group, shown now'() {
        assert.strictEqual(S.list(S.parse(SHOWN)), null, 'M Track\'s own panel is not one');
        assert.deepStrictEqual(S.list(S.parse(LIST)), { slot: 0x202, id: 0x1000351 });
        assert.strictEqual(S.list(null), null);
        const one = (l) => S.list(S.parse(text('idle', [l])));
        assert.deepStrictEqual(one('slot 0x203 status 2: 0x1000361 class 512 map 2'), { slot: 0x203, id: 0x1000361 }, 'a dialog in the panel\'s own slot');
        assert.strictEqual(one('slot 0x202 status 2: 0x1000351 class 512 map 3'), null, 'waiting behind another: not on screen');
        assert.strictEqual(one('slot 0x202 status 0: 0x1000351 class 512 map 1'), null, 'the slot switched off by a warning');
        assert.strictEqual(one('slot 0x200 status 2: 0x1000300 class 0 map 1'), null, 'the media widget is there whenever the panel is not');
        assert.strictEqual(one('slot 0x322 status 2: 0x1000251 class 512 map 1'), null, 'a list on the head-up display takes nothing');
        assert.strictEqual(one('slot 0x202 status 2: 0x0 class 0 map 1'), null, 'an empty row');
    },
    'what was there while M Track showed is no list'() {
        const quiet = S.mapped(S.parse(text('shown', ['slot 0x201 status 2: 0x1000340 class 0 map 1', 'slot 0x203 status 2: 0x10004f8 class 0 map 1'])));
        assert.deepStrictEqual(quiet, { '0x201:0x1000340': true, '0x203:0x10004f8': true });
        const t = S.parse(text('waiting', ['slot 0x201 status 2: 0x1000340 class 0 map 1', 'slot 0x202 status 2: 0x1000351 class 512 map 1']));
        assert.deepStrictEqual(S.list(t, quiet), { slot: 0x202, id: 0x1000351 });
        quiet[S.key(0x202, 0x1000351)] = true;
        assert.strictEqual(S.list(t, quiet), null);
        assert.deepStrictEqual(S.mapped(null), {});
    },
    'changes and lines for Diagnostics'() {
        const a = S.parse(SHOWN), b = S.parse(LIST);
        assert.deepStrictEqual(S.changes(a, a), []);
        assert.deepStrictEqual(S.changes(a, b), ['0x202: in use \u00b7 0x1000351 shown \u00b7 0x1000352 not shown', '0x203: free \u00b7 0x10004f8 not shown']);
        assert.deepStrictEqual(S.changes(b, S.parse(text('idle', ['slot 0x203 status 0: 0x10004f8 class 0 map 3']))),
            ['0x200: no longer reported', '0x202: no longer reported', '0x203: off \u00b7 0x10004f8 waiting']);
        assert.strictEqual(S.lines(a)[0], 'slot 0x200: free \u00b7 0x1000300 not shown');
        S.lines(b).concat(S.changes(a, b)).forEach((l) => assert.ok(l.length < 150));
    },
};
