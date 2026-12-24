'use strict';
/**
 * Scenario run and screenshots: starts the emulator (cluster only), plays each scenario, checks what M Track
 * decided, and saves the panel at its native 1920 x 720 to screenshots/ with a report (screenshots/REPORT.md).
 * Exits 1 if a scenario's decision is not the expected one: it doubles as the end-to-end test.
 *
 *   node emulator/shots.js                  every scenario
 *   node emulator/shots.js sport cc          only scenarios whose names contain one of the words
 *   node emulator/shots.js --node /path/to/node-v8.16.2/bin/node     the app on the car's Node 8
 *
 * Needs Playwright with Chromium (WebGL through SwiftShader).
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
let chromium;
try { chromium = require('playwright').chromium; } catch (e) { console.error('needs playwright (npm i -g playwright)'); process.exit(2); }

const ROOT = path.resolve(__dirname, '..');
const { FILES } = require('../apps/markwwd_mtrack/mt_config');
const OUT = path.join(ROOT, 'screenshots');
const args = process.argv.slice(2);
const nodeArg = args.indexOf('--node') >= 0 ? args[args.indexOf('--node') + 1] : null;
const words = args.filter((a, i) => a[0] !== '-' && args[i - 1] !== '--node');
const PORT = 8190 + Math.floor(Math.random() * 500);

const app = (d) => ({ action: 'app', value: d });
const wait = (ms) => ({ wait: ms });
const reset = [{ action: 'fault', value: 'stock', on: false }, { action: 'fault', value: 'list', on: false }, { action: 'fault', value: 'lock', on: false }, { action: 'fault', value: 'quarantine', on: false },
    { action: 'lose', value: 'speed', on: false }, { action: 'lose', value: 'rpm', on: false }, { action: 'lose', value: 'mode', on: false }, { action: 'lose', value: 'kombi', on: false },
    { action: 'kill', on: false }, { action: 'night', value: false }, { action: 'cold', value: false }, { action: 'engine', value: 'diesel' }, { action: 'mode', value: 1 },
    { action: 'scenario', value: 'drive' }, { action: 'at', value: 20 }, app({ do: 'stopDemo' }), app({ do: 'untest' }), app({ do: 'resume' }),
    app({ do: 'set', key: 'bcMode', value: 'mtrack' }), app({ do: 'set', key: 'enabled', value: true }), app({ do: 'set', key: 'shiftFlash', value: true }),
    { action: 'outside', value: 8 }, app({ do: 'set', key: 'coldBar', value: 'own' }),
    { action: 'tyreLow', value: false }, app({ do: 'set', key: 'leftBlock', value: 'tyres' }),
    { action: 'noSign', value: false }, { action: 'program', value: '' }, { action: 'lane', value: false }, app({ do: 'set', key: 'modeComfortPlus', value: 'comfort' }), app({ do: 'set', key: 'carLim', value: false }), { action: 'door', value: '' },
    app({ do: 'set', key: 'doorView', value: 'window' }), { action: 'limit', value: 90 }, { action: 'lim', value: 1 }, { action: 'acc', value: 0 }];

// Return to the drive overview even if the previous scenario advanced the BC page.
const otherPages = ['trip', 'range', 'dist', 'temps'];
[false, true].forEach((value) => otherPages.forEach((id) => reset.push(app({ do: 'set', key: 'bcPage_' + id, value }))));

/*
 * What a scenario looks at besides the decision (`is`, a function of what the renderer has now: seen()): "showing" alone
 * would pass with the very thing missing that the scenario is about.
 */
const { SHIFT, CAR } = require('../apps/markwwd_mtrack/mt_config');
const V = require('../apps/markwwd_mtrack/mt_view'), Rpm = require('../apps/markwwd_mtrack/mt_rpm');
/** The gear by the glyphs it is drawn with: the view's own, for each gear there is. */
const GEARS = {};
const UP = [1, 2, 3, 4, 5, 6, 7, 8];
[['P', 0], ['R', 0], ['N', 0], ['D', 0]].concat(UP.map((n) => ['D', n]), UP.map((n) => ['S', n]), UP.map((n) => ['M', n])).forEach((g) => {
    const c = V.build({ t: { stage: /[SM]/.test(g[0]) ? 'D' : g[0], program: /[SM]/.test(g[0]) ? g[0] : '', gear: g[1], speed: 0, rpm: 800, mode: 'sport' }, sc: Rpm.resolveScale(() => undefined, 'diesel'), cold: null, rpm: 800, shift: { lit: 0, flash: false, on: true },
        mode: 'sport', bc: { page: 'trip', index: 0, count: 4 }, demo: false, night: false, get: () => undefined }).uniforms.centre;
    GEARS[JSON.stringify(c.u_src.slice(0, 12))] = g[0] + (g[1] || '');
});
const same = (a, b) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 0.02);
const amber = (c) => c[0] > 0.7 && c[1] > 0.3 && c[1] < 0.8 && c[2] < 0.3;
const green = (c) => c[1] > 1.5 * c[0];
const bright = (c) => (c[0] + c[1] + c[2]) / 3;
// places on the panel [x, y, w, h]: BMW's lane symbol; the middle of its picture of the car; where its map would be seen beside it
const LANE = [66, 150, 46, 57], CARPIC = [CAR.doorWindow.top.x + 184, 300, 120, 100], MAPSEEN = [CAR.doorWindow.top.x + 6, 300, 40, 100];
/** What is on the panel now, as the renderer has it. */
async function seen(page, app) {
    const layers = await page.evaluate(() => { const s = window.__emu.scene; return s ? [].concat.apply([], s.clients.map((c) => c.layers)) : []; });
    const on = layers.filter((l) => l.visible), v = (l) => { const o = {}; Object.keys(l.uniforms).forEach((k) => { o[k] = l.uniforms[k].v; }); return o; };
    /** The uniforms of the first layer shown that has all of these ('!name': and not this one). */
    const with_ = function () { const names = [].slice.call(arguments), l = on.filter((x) => names.every((n) => (n[0] === '!' ? !x.uniforms[n.slice(1)] : !!x.uniforms[n])))[0]; return l ? v(l) : null; };
    const texts = on.filter((l) => l.kind === 'text' && l.text && !l.error).map((l) => ({ text: l.text, color: l.color })), centre = with_('u_gearCol'), alive = on.filter((l) => l.links.u_alive)[0];
    return { app, texts, with: with_, has: (s) => texts.some((x) => x.text === s), bg: with_('u_msg') || { u_msg: [], u_fade: [] }, layers: on.length,
        gear: centre ? GEARS[JSON.stringify(centre.u_src.slice(0, 12))] || '?' : '', alive: alive ? Number(alive.links.u_alive[0]) : null, refused: layers.filter((l) => l.kind === 'text' && l.error).length,
        /** What a uniform was, one frame after the other, for `ms` after an action. */
        during: (action, ms, name) => page.evaluate((a) => new Promise((done) => {
            const out = [], t0 = Date.now();
            window.__emu.post(a[0]);
            const id = setInterval(() => {
                const s = window.__emu.scene, l = s && [].concat.apply([], s.clients.map((c) => c.layers)).filter((x) => x.uniforms[a[2]])[0], x = l && l.uniforms[a[2]].v;
                if (x && (!out.length || String(x) !== String(out[out.length - 1]))) out.push(x);
                if (Date.now() - t0 >= a[1]) { clearInterval(id); done(out); }
            }, 5);
        }), [action, ms, name]),
        /** The mean colour of a place on the panel, 0..255. */
        colour: async (r) => {
            const png = (await page.screenshot({ clip: { x: r[0], y: r[1], width: r[2], height: r[3] } })).toString('base64');
            return page.evaluate(async (b64) => {
                const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode();
                const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
                const g = c.getContext('2d'); g.drawImage(im, 0, 0);
                const d = g.getImageData(0, 0, c.width, c.height).data, o = [0, 0, 0];
                for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) o[k] += d[i + k];
                return o.map((x) => Math.round(x / (d.length / 4)));
            }, png);
        } };
}

/* name, steps, expect ({ showing, reason, is }), file, note */
const SCENARIOS = [
    ['sport-pull', [{ action: 'at', value: 26.3 }, wait(2200)], { showing: true, limit: 90, is: (d) => d.gear === 'D3' && d.has('SPORT') }, '01-sport-pull.png', 'SPORT, 3rd gear pull at ~3,900 rpm: the red pointers on both brackets with their fading trail, shift lights filling'],
    ['sport-shift-point', [app({ do: 'set', key: 'shiftFlash', value: false }), { action: 'manual', value: { rpm: 4450, speed: 87, gear: 3, stage: 'D', oil: 98, coolant: 90, fuelL: 38, range: 643 } }, { action: 'scenario', value: 'manual' }, wait(2600)], { showing: true, is: (d) => d.with('u_lit', 'u_flash').u_lit[0] === SHIFT.perSide && same(d.with('u_gearCol').u_gearCol, d.with('u_flash').u_red) }, '02-shift-point.png', 'At the 4,400 rpm diesel shift point: every shift light and the gear red (flash off for a still picture; normally 4 Hz, app-switched)'],
    ['cruise', [{ action: 'at', value: 20 }, wait(1800)], { showing: true, is: (d) => d.gear === 'D6' && d.with('u_lit', 'u_flash').u_lit[0] === 0 }, '03-cruise.png', 'Cruising at 55 km/h in D6, 1,280 rpm'],
    ['parked-idle', [{ action: 'scenario', value: 'parked' }, wait(2200)], { showing: true, is: (d) => d.gear === 'P' && !d.has('OFF') }, '04-parked-idle.png', 'Parked, engine idling in P'],
    ['engine-off', [{ action: 'manual', value: { rpm: 0, speed: 0, gear: 0, stage: 'P', oil: 62, coolant: 60, fuelL: 30, range: 308 } }, { action: 'scenario', value: 'manual' }, { action: 'mode', value: 2 }, wait(2600)], { showing: true, is: (d) => d.gear === 'P' && d.has('OFF') }, '19-engine-off.png', 'Ignition on, engine off, in P (the reference photo\'s state): both pointers at 0, OFF beside the right bracket, speed in km/h'],
    ['d-standstill', [{ action: 'manual', value: { rpm: 780, speed: 0, gear: 0, stage: 'D', oil: 45, coolant: 60, fuelL: 25, range: 348 } }, { action: 'scenario', value: 'manual' }, { action: 'mode', value: 2 }, wait(2400)], { showing: true, is: (d) => d.gear === 'D' && !d.has('OFF') }, '22-d-standstill.png', 'In D at a standstill (Auto Hold): D, though the engaged gear (DataPowerTrain2) reads N'],
    ['tyre-low', [{ action: 'tyreLow', value: true }, { action: 'at', value: 26.3 }, wait(11000)], { showing: true, is: (d) => d.texts.filter((x) => amber(x.color)).map((x) => x.text).join() === '1.9' }, '20-tyre-low.png', 'Front right tyre 0.6 bar under the car\'s own target pressure: amber within the 10 s tyre read (BMW\'s TPMS telltale stays the authority)'],
    ['left-engine-block', [app({ do: 'set', key: 'leftBlock', value: 'engine' }), { action: 'at', value: 26.3 }, wait(2200)], { showing: true, is: (d) => d.has('OIL') && d.has('COOLANT') && !d.has('bar') }, '21-left-engine-block.png', 'Left block set to two readouts (oil and coolant temperature) instead of the tyres'],
    ['sport-individual', [{ action: 'mode', value: 3 }, { action: 'at', value: 26.3 }, wait(2400)], { showing: true, is: (d) => d.has('SPORT INDIVIDUAL') }, '23-sport-individual.png', 'SPORT INDIVIDUAL: the overview\'s long first line drawn smaller, inside the wing'],
    ['speed-limit', [{ action: 'limit', value: 40 }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, limit: 40, is: (d) => d.has('40') && !(d.bg.u_fade[0] & 1) }, '30-speed-limit.png', 'The car sends its recognized limit (the G21\'s displaySpeedLimitAndNoPassingRestriction): M Track\'s own sign on the left wing\'s bottom edge, BMW\'s window closed'],
    ['speed-limit-new', [{ action: 'limit', value: 40 }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, limit: 40, is: async (d) => {
        // (both ends of its way are seen even where the emulator draws only a few frames a second)
        const s = (await d.during({ action: 'limit', value: 90 }, 2200, 'u_sign')).map((x) => x[0]), end = s[s.length - 1];
        return Math.min.apply(null, s) < 0.7 && Math.max.apply(null, s) > 1.02 && end === 1;
    } }, null, 'A new limit is read: the old sign draws together, the new one opens a little past its size and settles'],
    ['cold-warning', [{ action: 'outside', value: 8 }, wait(400), { action: 'outside', value: 2.5 }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, is: (d) => d.bg.u_msg[0] === 6 && d.has('Outside temperature +2.5 \u00b0C') && d.gear === 'D3' && d.texts.filter((x) => x.text === 'SPORT').length === 1 }, '41-cold-warning.png', 'It gets 3 °C or colder: the warning BMW shows in its bar, in M Track\'s own, for 12 s'],
    ['cold-warning-over', [{ action: 'outside', value: 8 }, wait(400), { action: 'outside', value: 3 }, wait(14000)], { showing: true, is: (d) => d.bg.u_msg[0] === 0 && d.texts.filter((x) => x.text === 'SPORT').length === 2 && !d.texts.some((x) => /^Outside/.test(x.text)) }, null, 'After that: the driving mode is back in the bottom row, the warning does not come again while it stays cold'],
    ['cold-warning-bmw', [app({ do: 'set', key: 'coldBar', value: 'bmw' }), { action: 'outside', value: 8 }, wait(400), { action: 'outside', value: 2 }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, is: async (d) => d.bg.u_msg[0] === 5 && !d.texts.some((x) => /^Outside/.test(x.text)) && bright(await d.colour([800, 603, 300, 3])) > 150 }, null, 'The same with the setting "BMW\'s own bar": its bar through M Track\'s window (a stand-in for it)'],
    ['speed-limit-rain', [{ action: 'limit', value: 90, more: { displaySpeedLimitSupplemental: 'REGEN' } }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, limit: 0, is: (d) => d.bg.u_fade[0] === 1 }, '31-speed-limit-bmw.png', 'A limit with a supplementary sign (rain), or a car that sends none: BMW\'s own sign shows through its round window beside the left bracket'],
    ['speed-limit-gone', [{ action: 'limit', value: 90 }, wait(1200), { action: 'limit', value: 0 }, wait(1200)], { showing: true, limit: 0, is: (d) => d.bg.u_fade[0] === 1 }, null, 'The signal\'s provider goes away: BMW\'s own sign'],
    ['no-sign', [{ action: 'noSign', value: true }, { action: 'limit', value: 90, more: { displaySpeedLimit: 255 } }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, limit: 0, is: (d) => d.bg.u_fade[0] === 0 }, '24-no-sign.png', 'The car says it recognizes no speed limit: the sign\'s window is closed'],
    ['no-sign-unsaid', [{ action: 'noSign', value: true }, { action: 'limit', value: 0 }, { action: 'at', value: 26.3 }, wait(1500)], { showing: true, limit: 0, is: (d) => d.bg.u_fade[0] === 1 }, null, 'A car that does not say so: the window stays open and shows a short stroke of BMW\'s bottom line'],
    ['lane-symbol', [{ action: 'lane', value: true }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, is: async (d) => { const c = await d.colour(LANE); return c[1] > 12 && c[1] > 1.5 * c[0]; } }, '36-lane-symbol.png', 'BMW\'s own lane symbol (here a plain stand-in for it) through its window at the top left, green while the car follows the lane lines'],
    ['gearbox-s', [{ action: 'program', value: 'S' }, { action: 'at', value: 26.3 }, wait(2200)], { showing: true, program: 'S', is: (d) => d.gear === 'S3' }, '37-gearbox-s.png', 'The selector in S: S instead of D beside the gear'],
    ['gearbox-m', [{ action: 'program', value: 'M' }, wait(1500)], { showing: true, program: 'M', is: (d) => /^M\d$/.test(d.gear) }, null, 'Shifting by hand: M'],
    ['gearbox-d', [{ action: 'program', value: 'S' }, wait(800), { action: 'program', value: '' }, wait(1000)], { showing: true, program: '', is: (d) => /^D\d$/.test(d.gear) }, null, 'Back in D: D'],
    ['lim-assist', [{ action: 'lim', value: 2 }, { action: 'at', value: 26.3 }, wait(2400)], { showing: true, lim: 2, limSet: 80, is: (d) => { const l = d.with('u_row'); return !!l && l.u_row[0] === 0 && green(l.u_col) && d.texts.some((x) => x.text === '80' && green(x.color)) && d.has('bar'); } }, '25-lim-assist.png', 'LIM ASSIST limiting the speed: M Track\'s own symbol left of the tyre pressures, green (white while it stands by, as in the other pictures)'],
    ['lim-no-speed', [{ action: 'lim', value: 1, set: 0 }, wait(1500)], { showing: true, lim: 1, limSet: 0, is: (d) => { const l = d.with('u_row'); return !!l && l.u_row[0] === 0 && !green(l.u_col) && !d.has('80'); } }, null, 'The limiter without a set speed: the symbol alone'],
    ['lim-off', [{ action: 'lim', value: 0 }, wait(1500)], { showing: true, lim: 0, is: (d) => !d.with('u_row') }, null, 'The limiter off: no symbol'],
    ['acc-car', [{ action: 'acc', value: 2, bars: 1, set: 90 }, { action: 'at', value: 26.3 }, wait(2400)], { showing: true, acc: 2, accCar: true, lim: 0, is: (d) => { const a = d.with('u_move'); return !!a && a.u_car[0] === 1 && a.u_col[3] === 1 && green(a.u_col) && d.with('u_row').u_row[0] === 1 && d.texts.some((x) => x.text === '90' && green(x.color)) && !d.has('bar'); } }, '38-cruise-control.png', 'The active cruise control on, in the tyre pressures\' place: the car ahead, the distance under it (step 1), its symbol with the set speed where LIM ASSIST stands'],
    ['acc-free', [{ action: 'acc', value: 2, bars: 3, set: 120, car: false }, { action: 'at', value: 26.3 }, wait(2400)], { showing: true, acc: 2, accCar: false, is: (d) => { const a = d.with('u_move'); return !!a && a.u_car[0] === 0 && a.u_col[3] === 3 && green(a.u_col) && d.has('120'); } }, '39-cruise-control-free.png', 'The same with no car ahead: the distance set (step 3) alone'],
    ['acc-standby', [{ action: 'acc', value: 1, bars: 4, set: 90 }, wait(1500)], { showing: true, acc: 1, accCar: true, is: (d) => { const a = d.with('u_move'); return !!a && a.u_car[0] === 1 && a.u_col[3] === 4 && !green(a.u_col); } }, null, 'The cruise control standing by: white'],
    ['acc-off', [{ action: 'acc', value: 2 }, wait(1200), { action: 'acc', value: 0 }, wait(1200)], { showing: true, acc: 0, lim: 1, is: (d) => !d.with('u_move') && d.with('u_row').u_row[0] === 0 && d.has('bar') }, null, 'The cruise control switched off: the tyre pressures are back'],
    ['acc-warning', [{ action: 'acc', value: 2 }, wait(1200), { action: 'acc', value: 3 }, wait(1200)], { showing: false, reason: 'ahead' }, '40-cruise-control-warning.png', 'BMW warns about the car ahead: its own display at once'],
    ['lim-assist-bmw', [{ action: 'lim', value: null }, app({ do: 'set', key: 'carLim', value: true }), { action: 'at', value: 26.3 }, wait(2400)], { showing: true, lim: null, is: (d) => !d.with('u_row') && d.bg.u_fade[0] === 2 && d.bg.u_ring[3] > 0 && d.bg.u_lines[3] === 0 }, '32-lim-assist-bmw.png', 'A car that does not say the limiter\'s state, with the setting "BMW\'s own LIM ASSIST" on: its window in the tyre block (BMW\'s dial face shows grey around the symbol), the block\'s car and cross gone'],
    ['door-open', [{ action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: true }, wait(2000)], { showing: true, is: async (d) => d.bg.u_msg[0] === 2 && !d.gear && bright(await d.colour(CARPIC)) > 40 }, '26-door-open.png', 'Parked, the driver\'s door just opened: BMW\'s own picture of the car (here a stand-in) through M Track\'s middle, BMW\'s own bar "Door open." under it (a stand-in too), the speed small above'],
    ['door-open-long', [{ action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: 'FL RL RR' }, wait(6500), { action: 'door', value: 'FL RL RR', gone: 'belts' }, wait(3500)], { showing: true, is: async (d) => d.bg.u_msg[0] === 5 && d.gear === 'P' && bright(await d.colour(MAPSEEN)) < 12 }, '29-door-open-long.png', 'Three doors open for a while: BMW has taken its picture of the car away (its map is there again, under the panel) and shows its seat-belt overview as the bar; M Track\'s gear and speed are back in the middle, and BMW\'s own bar stays under them, its bright line whole'],
    ['door-open-long-message', [{ action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: 'FL RL RR' }, wait(6500), { action: 'door', value: 'FL RL RR', gone: true }, wait(3500)], { showing: true, is: async (d) => d.bg.u_msg[0] === 5 && d.gear === 'P' && bright(await d.colour(MAPSEEN)) < 12 }, '34-door-open-long-message.png', 'The same with BMW\'s bar "Door open.", whose line is 13 px lower: a thin strip of the map above it'],
    ['door-open-no-bar', [{ action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: true }, wait(6500), { action: 'door', value: true, gone: 'bar' }, wait(3500)], { showing: true, is: async (d) => d.bg.u_msg[0] === 5 && d.gear === 'P' && bright(await d.colour(MAPSEEN)) < 12 }, null, 'BMW has taken its bar away too: its own mileage in the same place, no map'],
    ['door-closed', [{ action: 'scenario', value: 'parked' }, { action: 'door', value: true }, wait(1500), { action: 'door', value: '' }, wait(1200)], { showing: true, is: (d) => d.bg.u_msg[0] === 0 && d.gear === 'P' && d.has('SPORT') }, null, 'Everything closed again: the gear and the speed are back'],
    ['door-open-notice', [app({ do: 'set', key: 'doorView', value: 'notice' }), { action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: true }, wait(2000)], { showing: true, is: async (d) => d.bg.u_msg[0] === 3 && !d.gear && bright(await d.colour(CARPIC)) > 40 }, '33-door-open-mtrack-bar.png', 'Setting "While a door is open: BMW\'s car, M Track\'s bar": M Track\'s notice in place of BMW\'s bar'],
    ['door-open-bar', [app({ do: 'set', key: 'doorView', value: 'bar' }), { action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: true }, wait(2000)], { showing: true, is: (d) => d.bg.u_msg[0] === 1 && d.bg.u_msg[1] === 1 && d.gear === 'P' && d.texts.some((x) => /door/i.test(x.text)) }, '28-door-open-bar.png', 'Setting "While a door is open: M Track\'s bar alone": the M cluster\'s line between the "0"s, the car with its door and the message under it, the triangle beside the right "0"'],
    ['door-open-bmw', [app({ do: 'set', key: 'doorView', value: 'bmw' }), { action: 'scenario', value: 'parked' }, wait(1200), { action: 'door', value: true }, wait(2200)], { showing: false, reason: 'door' }, null, 'Setting "While a door is open: BMW\'s whole display": M Track gives way'],
    ['door-open-moving', [{ action: 'door', value: true }, { action: 'at', value: 26.3 }, wait(2200)], { showing: false, reason: 'door' }, null, 'A door open while moving: BMW\'s own display'],
    ['cold-engine', [{ action: 'cold', value: true }, { action: 'at', value: 26.3 }, wait(2500)], { showing: true, is: (d) => d.app.cold > 0 && d.with('u_side', 'u_zone', 'u_litLow').u_zone[2] < 0.7 }, '05-cold-engine.png', 'Cold engine (oil 32 °C): the brackets hatched amber past the cold limit; the shift point follows it'],
    ['bc-page-range', [{ action: 'bc' }, wait(1100), { action: 'bc' }, wait(1200)], { showing: true, is: (d) => d.app.bc.page === 'range' && d.has('RANGE') && !d.has('TRIP AVERAGE') }, '06-bc-page-range.png', 'BC button pressed twice (read-only from the stalk signal): the M Track BC panel moves to RANGE'],
    ['bc-page-temps', [{ action: 'bc' }, wait(1100), { action: 'bc' }, wait(1100), { action: 'bc' }, wait(1100), { action: 'bc' }, wait(1200)], { showing: true, is: (d) => d.app.bc.page === 'temps' && d.has('TEMPERATURES') }, '07-bc-page-temps.png', 'BC button pressed four times: TEMPERATURES'],
    ['comfort-plus', [app({ do: 'set', key: 'modeComfortPlus', value: 'mtrack' }), { action: 'mode', value: 5 }, { action: 'at', value: 26.3 }, wait(2500)], { showing: true, is: (d) => d.has('COMFORT PLUS') && d.has('COMFORT+') }, '35-comfort-plus.png', 'COMFORT+ with M Track chosen for it: its own name in the bottom row and the drive overview'],
    ['comfort-plus-default', [{ action: 'mode', value: 5 }, wait(1500)], { showing: false, reason: 'mode' }, null, 'COMFORT+ without a choice of its own: as COMFORT, BMW\'s cluster'],
    ['comfort-factory', [{ action: 'mode', value: 4 }, wait(4200)], { showing: false, reason: 'mode' }, '08-comfort-factory.png', 'COMFORT (default: BMW cluster): M Track released, BMW cluster with its BC card (slot 0x200) back after the 3 s linger'],
    ['ecopro-factory', [{ action: 'mode', value: 7 }, wait(1500)], { showing: false, reason: 'mode' }, null, 'ECO PRO: BMW cluster'],
    ['sportplus', [{ action: 'mode', value: 2 }, { action: 'at', value: 26.3 }, wait(2400)], { showing: true, is: (d) => d.has('SPORT+') && d.has('SPORT PLUS') }, '09-sport-plus.png', 'SPORT+: M Track, the mode tag reads SPORT+'],
    ['bc-peek', [app({ do: 'set', key: 'bcMode', value: 'peek' }), wait(1500), { action: 'bc' }, wait(4200)], { showing: false, reason: 'bcpeek' }, '10-bc-peek.png', 'BC mode "peek": a BC press releases the panel so BMW\'s own BC card shows (after the 3 s linger)'],
    ['speed-lost', [{ action: 'lose', value: 'speed', on: true }, wait(2500)], { showing: false, reason: 'nospeed' }, '12-speed-lost.png', 'Vehicle speed signal lost: released within the 1 s timeout, BMW\'s speedometer shows'],
    ['rpm-lost', [{ action: 'lose', value: 'rpm', on: true }, wait(2500)], { showing: false, reason: 'norpm' }, null, 'Engine speed lost: released'],
    ['mode-lost', [{ action: 'lose', value: 'mode', on: true }, wait(1500)], { showing: true, is: (d) => d.has('SPORT') }, null, 'Drive-mode signal lost: the last value is kept (a car that never sends one uses the fallback)'],
    ['bmw-holds-panel', [{ action: 'fault', value: 'stock', on: true }, wait(2500)], { showing: false, reason: 'held' }, null, 'BMW takes slot 0x203 (pop-up, speech dialog): M Track backs off 10 s'],
    ['bmw-list', [{ action: 'fault', value: 'list', on: true }, wait(13000)], { showing: false, reason: 'held', list: true }, null, 'BMW\'s list (the steering wheel\'s roller) in the panel\'s place, open for 13 s: M Track leaves it alone for as long as it is open'],
    ['bmw-list-closed', [{ action: 'fault', value: 'list', on: true }, wait(4000), { action: 'fault', value: 'list', on: false }, wait(1500)], { showing: true, list: false }, null, 'The list has just closed: M Track is back within 1.5 s'],
    ['warning-lock', [{ action: 'fault', value: 'lock', on: true }, wait(2000)], { showing: false, reason: 'held' }, null, 'A KOMBI warning lock takes the panel off: M Track waits'],
    ['text-glyphs', [{ action: 'fault', value: 'glyphs', on: true }, wait(1800)], { showing: true, is: (d) => d.refused > 5 }, null, 'The renderer refuses every text layer\'s glyphs once (each in error until its string changes): missing labels, never a reason to give up the theme'],
    ['renderer-restart', [{ action: 'fault', value: 'restart' }, wait(6500)], { showing: true, is: (d) => d.has('SPORT') && d.layers > 40 }, '13-after-renderer-restart.png', 'cluster-render restarts: the client reconnects, rebuilds every layer and shows again'],
    ['quarantine', [{ action: 'fault', value: 'quarantine', on: true }, wait(3000)], { showing: false, reason: 'quarantine' }, null, 'Loss-guard quarantine: nothing shown until the next ignition cycle'],
    ['kill-file', [{ action: 'kill', on: true }, wait(2500)], { showing: false, reason: 'kill' }, null, 'DISABLE file in the data folder: connection closed, every layer dropped'],
    ['switched-off', [app({ do: 'set', key: 'enabled', value: false }), wait(1500)], { showing: false, reason: 'off' }, null, 'M Track switched off: BMW cluster at once'],
    ['restore', [app({ do: 'restore' }), wait(1200)], { showing: false, reason: 'restore' }, null, '"BMW display now" on the centre screen'],
    ['night-short', [{ action: 'night', value: true }, wait(900), { action: 'night', value: false }, wait(600)], { showing: true, bright: 1 }, null, 'Under a bridge: the car says night for 0.9 s, the brightness stays'],
    ['night', [{ action: 'night', value: true }, { action: 'at', value: 26.3 }, wait(3200)], { showing: true, bright: 0.55 }, '14-night.png', 'Night (the car\'s light sensor): dimmed to 55 %'],
    ['petrol', [{ action: 'engine', value: 'petrol' }, { action: 'manual', value: { rpm: 5600, speed: 96, gear: 3, stage: 'D', oil: 98, coolant: 90, fuelL: 30, range: 380 } }, { action: 'scenario', value: 'manual' }, wait(2500)], { showing: true, is: (d) => d.app.scale.redline === 6500 && d.with('u_side', 'u_zone', 'u_litLow').u_zone[1] === 0.8125 }, '15-petrol-profile.png', 'Petrol profile (engine type from the car): the M scale 0 2 4 6 8, redline 6,500'],
    ['demo', [{ action: 'scenario', value: 'parked' }, wait(1500), app({ do: 'demo' }), { action: 'mode', value: 4 }, wait(9000)], { showing: true, is: (d) => d.has('DEMO') }, '16-demo.png', 'Parked demo (simulated diesel telemetry, marked DEMO), shown even in COMFORT; with M Track\'s own speed-limit sign where the M cluster has it, on the left wing\'s bottom edge (BMW\'s window closed)'],
    ['test-pattern', [{ action: 'scenario', value: 'parked' }, wait(1500), app({ do: 'test' }), wait(2500)], { showing: true, is: (d) => d.app.test && !!d.with('u_badgeWin', '!u_msg') }, '17-test-pattern.png', 'Parked test pattern: grid, hood line (X3 measurement), BMW strip, gear window, seat-belt light'],
    ['short-standstill', [{ action: 'at', value: 26.3 }, wait(1200), app({ do: 'stall', ms: 900 }), wait(1800)], { showing: true, aliveLow: 1 }, null, 'The head unit busy, the app 0.9 s late with its next frame: the theme stays as it is, no flicker'],
    ['watchdog-fade', [{ action: 'scenario', value: 'parked' }, wait(2500), app({ do: 'watchdog' }), wait(3300)], { showing: true, is: (d) => d.alive < 0.05 }, '18-watchdog-fade.png', 'Diagnostics > Watchdog test, parked: re-arming paused, so a KOMBI that plays renderer animations fades the theme out (the app still decides to show)'],
    ['check-control', [{ action: 'cc' }, wait(1200)], { showing: false, reason: 'cc' }, '11-check-control.png', 'A new Check Control message: M Track hides at once, the KOMBI\'s pop-up (drawn under the panel) shows'],
    ['check-control-after', [{ action: 'cc' }, wait(17800)], { showing: true, is: (d) => d.bg.u_msg[0] === 1 && d.bg.u_msg[2] > 0 && /^D[3-8]$/.test(d.gear) }, '27-check-control-after.png', 'After giving way for 15 s: M Track is back with the message\'s own name under the line and the amber triangle (the triangle stays while the message is active)'],
];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

let srv = null, browser = null;
async function main() {
    fs.mkdirSync(OUT, { recursive: true });
    // a run cut off while the app subscribed the car's signals leaves its mark, and the next start leaves them alone
    try { fs.unlinkSync(path.join(ROOT, 'emulator', '.data', 'markwwd_mtrack', FILES.probeMark)); } catch (e) { /* none */ }
    const sargs = [path.join(__dirname, 'server.js'), '--no-centre', '--port', String(PORT), '--quiet'];
    if (nodeArg) sargs.push('--node', nodeArg);
    srv = spawn(process.execPath, sargs, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    let srvLog = '';
    srv.stdout.on('data', (d) => { srvLog += d; });
    srv.stderr.on('data', (d) => { srvLog += d; });
    browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1920, height: 720 }, deviceScaleFactor: 1 });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    for (let i = 0; i < 40; i++) { try { await page.goto('http://localhost:' + PORT + '/?only=1&car=0'); break; } catch (e) { await sleep(500); } }
    await page.waitForFunction(() => window.__emu && window.__emu.app && window.__emu.app.showing, null, { timeout: 30000 });
    const post = (m) => page.evaluate((x) => window.__emu.post(x), m);
    const report = [], fails = [];
    const list = SCENARIOS.filter((s) => !words.length || words.some((w) => s[0].indexOf(w) >= 0));
    for (const sc of list) {
        for (const r of reset) await post(r);
        // every scenario starts from the theme shown (the one before may have left a back-off or a reconnect)
        await sleep(600);
        const back = await page.waitForFunction(() => window.__emu.app && window.__emu.app.showing, null, { timeout: 20000 }).then(() => true, () => false);
        if (!back) fails.push(sc[0] + ': M Track did not show again after the reset');
        await post({ action: 'outside', value: 4.5 });       // (8 before: a warning of the scenario before is over)
        await sleep(400);
        for (const st of sc[1]) { if (st.wait) await sleep(st.wait); else await post(st); }
        const app = await page.evaluate(() => window.__emu.app);
        const scene = await page.evaluate(() => window.__emu.scene && window.__emu.scene.panel);
        const bmw = await page.evaluate(() => { const s = window.__emu.scene; return s ? { list: !!s.faults.list, pushed: !!s.listPushed } : {}; });
        const exp = sc[2];
        // the background's brightness as the cluster has it, and the lowest the watchdog's value was
        const drawn = await page.evaluate(() => {
            const s = window.__emu.scene, l = s && [].concat.apply([], s.clients.map((c) => c.layers)).filter((x) => x.links && x.links.u_alive)[0];
            const n = (v) => Number(Array.isArray(v) ? v[0] : v && v.v !== undefined ? [].concat(v.v)[0] : v);
            return { bright: l ? n(l.uniforms.u_bright) : null, aliveLow: window.__emu.car ? window.__emu.car.aliveLow : null };
        });
        let ok = !!app && app.showing === exp.showing && (!exp.reason || app.reason === exp.reason) && (exp.aliveLow === undefined || drawn.aliveLow === exp.aliveLow) && (exp.bright === undefined || drawn.bright === exp.bright) && (exp.limit === undefined || app.limit === exp.limit) && (exp.lim === undefined || app.lim === exp.lim) && (exp.limSet === undefined || app.limSet === exp.limSet) && (exp.program === undefined || app.program === exp.program) && (exp.acc === undefined || app.acc === exp.acc) && (exp.accCar === undefined || app.accCar === exp.accCar) && (exp.list === undefined || (bmw.list === exp.list && !bmw.pushed));
        const now = exp.is ? await seen(page, app) : null;
        if (ok && exp.is) {
            ok = await Promise.resolve(exp.is(now)).then((x) => x === true, (e) => { console.log(e.stack); return false; });
            if (!ok) console.log('     not as it should be (' + String(exp.is).replace(/^(async )?\(d\) => /, '') + '): gear ' + now.gear + ', u_msg ' + now.bg.u_msg + ', u_fade ' + now.bg.u_fade + ', alive ' + now.alive + ', texts ' + now.texts.map((x) => x.text).join(' | '));
        }
        if (!ok) fails.push(sc[0] + ': expected ' + JSON.stringify(exp) + ', app says ' + JSON.stringify(app && { showing: app.showing, reason: app.reason, text: app.text, limit: app.limit, lim: app.lim, limSet: app.limSet, acc: app.acc, accCar: app.accCar, program: app.program }) + ', drawn ' + JSON.stringify(drawn));
        if (sc[3]) await page.screenshot({ path: path.join(OUT, sc[3]) });
        report.push({ name: sc[0], ok, file: sc[3], note: sc[4], app: app ? app.text : '-', reason: app ? app.reason : '-', panel: scene ? scene.state : '-' });
        console.log((ok ? 'ok   ' : 'FAIL ') + sc[0] + ' - ' + (app ? app.text : 'no status') + ' (panel ' + (scene ? scene.state : '-') + ')');
    }
    // the car view of the hero shot
    if (!words.length || words.indexOf('carview') >= 0) {
        for (const r of reset) await post(r);
        await post({ action: 'outside', value: 4.5 });
        await post({ action: 'at', value: 26.3 });
        // (a Check Control message in the scenario before holds M Track back for 15 s)
        const back = await page.waitForFunction(() => window.__emu.app && window.__emu.app.showing, null, { timeout: 20000 }).then(() => true, () => false);
        await sleep(3000);
        await page.goto('http://localhost:' + PORT + '/?only=1&car=1');
        await sleep(2500);
        await page.screenshot({ path: path.join(OUT, '00-car-view.png') });
        const shown = back && await page.evaluate(() => !!(window.__emu.app && window.__emu.app.showing));
        if (!shown) fails.push('car-view: M Track is not showing');
        report.unshift({ name: 'car-view', ok: shown, file: '00-car-view.png', note: 'What the driver sees: the binnacle hood hides the top corners (X3 G01 measurement)', app: '', reason: '', panel: '' });
    }
    const md = ['# Emulator scenarios', '', 'Generated by `node emulator/shots.js` (cluster only, the app built with the kit and run in its stub head unit, ' +
        (nodeArg ? 'on ' + path.basename(path.dirname(path.dirname(nodeArg))) : 'on Node ' + process.version) + '). Panel at its native 1920 x 720.', '',
        '| Scenario | Result | What M Track said | Notes |', '|---|---|---|---|']
        .concat(report.map((r) => '| ' + (r.file ? '[' + r.name + '](' + r.file + ')' : r.name) + ' | ' + (r.ok ? 'pass' : '**FAIL**') + ' | ' + r.app + (r.reason ? ' (`' + r.reason + '`)' : '') + ' | ' + r.note + ' |'));
    if (!words.length) fs.writeFileSync(path.join(OUT, 'REPORT.md'), md.join('\n') + '\n');
    if (pageErrors.length) { console.log('page errors:\n' + pageErrors.join('\n')); fails.push('page errors'); }
    if (fails.length) { console.log('\nFAILED:\n' + fails.join('\n') + '\n\n' + srvLog.split('\n').slice(-30).join('\n')); process.exitCode = 1; return; }
    console.log('\nall ' + report.length + ' scenarios passed');
}
main().then(() => 0, (e) => { console.error(e); return 1; }).then(async (code) => {
    // never leave the emulator running, whatever happened
    if (browser) { try { await browser.close(); } catch (e) { /* closing */ } }
    if (srv) srv.kill();
    process.exitCode = code || process.exitCode;
});
