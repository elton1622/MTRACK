'use strict';
/**
 * mt_emufeed.js - EMULATOR ONLY. Stands in for the car's SOME/IP when the environment variable
 * MTRACK_EMU_FEED names the emulator's socket (emulator/server.js). On a car that variable is never set,
 * and main.js never loads this file then.
 *
 * From the emulator, line-delimited JSON:
 *   { "iface": "...", "field": "...", "value": {...} }   a notification
 *   { "iface": "...", "field": "...", "value": {...}, "notify": false }   a value only the getter answers (TPMS)
 *   { "iface": "...", "field": "...", "available": false }   a lost signal: its getter fails until it is notified again
 *   { "iface": "...", "available": false }               the whole provider is gone
 *   { "ui": { "do": "demo" | "stopDemo" | "restore" | "resume" | "test" | "untest" | "bc" | "set", key, value } }
 *                                                        what the centre screen's buttons do (scripted runs)
 * To the emulator: { "status": {...} } once a second and when the engine's status changes.
 * watch() keeps the last value of each field for getValue(), as the car's getters answer, and, as the kit's
 * signals.js does, reads every field it has once when an interface becomes available.
 */
const net = require('net');
const C = require('./mt_config');

/**
 * What a build on a G21 adds for the sign and LIM ASSIST (tools/build_app.py): the emulator feeds them (controls "limit",
 * "lim"). LIM ASSIST is read from the cluster's display data, which the car sends many times a second.
 */
const TARGETS = [{ iface: 'de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl', instance: '1', fields: { displaySpeedLimitAndNoPassingRestriction: 's' }, events: [] },
    { iface: 'de.bmw.infotainment.displaydataserver.DisplayDataServer', instance: '1', fields: { functionalLibraryData: 'rs' }, events: [] }];

function create(path, log) {
    const handlers = {};      // iface -> [{ field: fn }]
    const last = {};          // iface.field -> value
    const avail = {};         // iface -> bool
    const lost = {};          // iface.field -> true while the emulator has it lost
    let sock = null, buf = '', attached = null;
    function dispatch(m) {
        if (!m) return;
        if (m.ui) return ui(m.ui);
        if (!m.iface) return;
        if (m.available === false) {
            // a lost field: its getter fails until it is notified again; without a field, the whole interface
            if (m.field) lost[m.iface + '.' + m.field] = true; else avail[m.iface] = false;
            return;
        }
        const was = avail[m.iface];
        avail[m.iface] = true;
        if (was !== true) setImmediate(() => fetchAll(m.iface));
        if (!m.field) return;
        lost[m.iface + '.' + m.field] = false;
        last[m.iface + '.' + m.field] = m.value;
        if (m.notify === false) return;
        (handlers[m.iface] || []).forEach((h) => { if (h[m.field]) h[m.field](m.value); });
    }
    /** The kit's fetchAll: each watched field's getter value, once (a provider that comes back is read again). */
    function fetchAll(iface) {
        (handlers[iface] || []).forEach((h) => Object.keys(h).forEach((f) => {
            const k = iface + '.' + f;
            if (avail[iface] !== false && !lost[k] && k in last) h[f](last[k]);
        }));
    }
    function ui(u) {
        const e = attached && attached.engine, s = attached && attached.settings;
        if (!e) return;
        const act = {
            demo: () => e.startDemo(), stopDemo: () => e.stopDemo('stopped'), restore: () => e.restore(), resume: () => e.resume(),
            test: () => e.testPattern(true), untest: () => e.testPattern(false), bc: () => e.simulateBc(), watchdog: () => e.watchdogTest(),
            stall: () => { const end = Date.now() + (Number(u.ms) || 0); while (Date.now() < end) { /* the head unit busy: the app stands still */ } },
            set: () => s && s.set(u.key, u.value), tab: () => attached.page && attached.page.goTab && attached.page.goTab(u.value),
            carSignals: () => { if (attached.page && attached.page.carSignals) { attached.page.carSignals(u.value); attached.page.kick(); } },
        }[u.do];
        if (act) { const r = act(); if (r) log.warn('emulator ui ' + u.do + ': ' + r); }
    }
    function send(obj) { if (sock) { try { sock.write(JSON.stringify(obj) + '\n'); } catch (e) { /* gone */ } } }
    function connect() {
        sock = net.connect(path);
        buf = '';                      // a line cut short by the old connection is not glued to the new one
        sock.setEncoding('utf8');
        sock.on('data', (d) => {
            buf += d;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1);
                if (!line) continue;
                try { dispatch(JSON.parse(line)); } catch (e) { log.warn('emu feed: ' + e.message); }
            }
        });
        sock.on('error', () => {});
        sock.on('close', () => { sock = null; setTimeout(connect, 500); });
    }
    connect();
    C.TIMING.probeDelayMs = 1000;                 // the sign's signals soon after the start here
    log.warn('EMULATOR FEED ACTIVE (' + path + '): vehicle signals come from the emulator, not a car');
    const statusOut = () => {
        const e = attached && attached.engine;
        if (!e) return;
        const st = e.status();
        send({ status: { reason: st.reason, text: st.reasonText, showing: st.showing, mode: st.mode, theme: st.theme, demo: st.demo, test: st.test,
            parked: st.parked, bc: st.bc, scale: st.scale, cold: st.cold, renderer: st.renderer && { link: st.renderer.link, target: st.renderer.target, errors: st.renderer.errors, layerError: st.renderer.layerError },
            msgRate: st.msgRate, motion: st.motion, errors: st.errors, killed: st.killed, limit: st.sign ? st.sign.limit : 0, lim: st.lim ? st.lim.state : null, limSet: st.lim ? st.lim.set : null, acc: st.acc ? st.acc.state : 0, accCar: !!(st.acc && st.acc.car), program: e.tele.get('program') || '' } });
    };
    return {
        targets: TARGETS,
        watch(iface, instance, h) {
            (handlers[iface] = handlers[iface] || []).push(h);
            const res = {
                iface, error: null,
                get available() { return avail[iface] !== false; },
                proxy: {
                    getValue: (field) => new Promise((resolve, reject) => {
                        const k = iface + '.' + field;
                        if (avail[iface] === false || lost[k] || !(k in last)) reject(new Error('no value'));
                        else setTimeout(() => resolve(last[k]), 2);
                    }),
                },
                shutdown: () => Promise.resolve(),
            };
            // a provider that was there before: its fields once, as the kit reads them (and a field notifies on subscribing)
            if (avail[iface] === true) setImmediate(() => Object.keys(h).forEach((f) => { const k = iface + '.' + f; if (avail[iface] !== false && !lost[k] && k in last) h[f](last[k]); }));
            return Promise.resolve(res);
        },
        /** main.js: the engine (and page) whose status goes to the emulator and whose actions it can press. */
        attach(o) {
            const first = !attached || attached.engine !== o.engine;
            attached = Object.assign({}, attached, o);
            if (!first) return;
            o.engine.on('status', statusOut);
            setInterval(statusOut, 1000);
        },
    };
}

module.exports = { create };
