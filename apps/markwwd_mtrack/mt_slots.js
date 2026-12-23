'use strict';
/*
 * mt_slots.js - what BMW's cluster shows, slot by slot, read from cluster-render's status text. Pure. Node 8.
 *
 * The KOMBI shows its contents in numbered slots, one content of a group at a time. M Track's panel is slot 0x203. The
 * list the steering wheel's roller opens (stations, sources, calls) comes in 0x202 of the same group, and the KOMBI takes
 * the panel off for it; the panel's slot is free again at once, and whoever asks for it then pushes the list away.
 * The status text has a line for each slot the KOMBI last reported:
 *
 *   target panel: slot 0x203 scene 0x10004f8 1920x720: shown
 *   slot 0x202 status 2: 0x1000351 class 512 map 1, 0x1000352 class 0 map 0
 *
 *   parse(text)          { panel: { slot, scene } or null, slots: { 0x202: { status, rows: [{ id, klass, map }] } } },
 *                        or null when the text names no slot (another service version)
 *   list(table, quiet)   BMW's list or dialog that has the panel's place: { slot, id }, or null. `quiet`: the contents
 *                        (key()) that were there while M Track showed, which take nothing from it
 *   mapped(table)        { key: true } of every content the KOMBI shows in the panel's group
 *   changes(a, b)        what is different in b, one short line a slot
 *   lines(table)         the whole table, one line a slot
 *   key(slot, id)        a content in a slot, as text
 */
const STATUS = ['off', 'free', 'in use'];
const MAP = ['not shown', 'shown', 'shown', 'waiting'];
const hex = (n) => '0x' + n.toString(16);
const key = (slot, id) => hex(slot) + ':' + hex(id);
const on = (r) => r.map === 1 || r.map === 2;

function parse(text) {
    const slots = {};
    let panel = null, n = 0;
    String(text || '').split('\n').forEach((line) => {
        let m = /^slot (0x[0-9a-f]+) status (\d+):(.*)$/i.exec(line);
        if (m) {
            const rows = [], re = /(0x[0-9a-f]+) class (\d+) map (\d+)/gi;
            for (let r = re.exec(m[3]); r; r = re.exec(m[3])) rows.push({ id: parseInt(r[1], 16), klass: Number(r[2]), map: Number(r[3]) });
            slots[parseInt(m[1], 16)] = { status: Number(m[2]), rows };
            n++;
            return;
        }
        m = /^target panel: slot (0x[0-9a-f]+) scene (0x[0-9a-f]+)/i.exec(line);
        if (m) panel = { slot: parseInt(m[1], 16), scene: parseInt(m[2], 16) };
    });
    return n ? { panel, slots } : null;
}

/** The slots that share the panel's place: 0x201 to 0x203 (0x200 is BMW's media widget, off while the panel shows). */
function group(table) {
    const slot = table.panel ? table.panel.slot : 0x203, base = slot - slot % 256;
    return [1, 2, 3].map((i) => base + i).filter((s) => table.slots[s]);
}
function mapped(table) {
    const out = {};
    if (table) group(table).forEach((s) => { if (table.slots[s].status) table.slots[s].rows.forEach((r) => { if (r.id && on(r)) out[key(s, r.id)] = true; }); });
    return out;
}
function list(table, quiet) {
    if (!table) return null;
    const ours = table.panel ? table.panel.scene : 0x010004f8;
    let found = null;
    group(table).forEach((s) => {
        if (!table.slots[s].status) return;      // switched off by the KOMBI (a warning): nothing of it is on screen
        table.slots[s].rows.forEach((r) => { if (!found && r.id && r.id !== ours && on(r) && !(quiet && quiet[key(s, r.id)])) found = { slot: s, id: r.id }; });
    });
    return found;
}

const said = (t) => (STATUS[t.status] || 'status ' + t.status) + t.rows.filter((r) => r.id).map((r) => ' \u00b7 ' + hex(r.id) + ' ' + (MAP[r.map] || 'map ' + r.map)).join('');
function changes(a, b) {
    const A = a ? a.slots : {}, B = b ? b.slots : {}, out = [];
    Object.keys(Object.assign({}, A, B)).map(Number).sort((x, y) => x - y).forEach((s) => {
        const now = B[s] ? said(B[s]) : 'no longer reported';
        if ((A[s] ? said(A[s]) : '') !== now) out.push(hex(s) + ': ' + now);
    });
    return out;
}
function lines(table) { return Object.keys(table.slots).map(Number).sort((x, y) => x - y).map((s) => 'slot ' + hex(s) + ': ' + said(table.slots[s])); }

module.exports = { parse, list, mapped, changes, lines, key, hex };
