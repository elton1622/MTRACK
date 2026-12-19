'use strict';
/**
 * tp_view.js - what every layer of the theme shows right now, as plain data: uniforms per effect layer and
 * strings, colours and places per text layer. Pure (no I/O, no clock of its own), Node 8. tp_cluster.js sends
 * only what changed; the emulator and the tests read it directly.
 *
 *   EFFECTS / TEXTS      the layers (names, rects, faces, sizes)
 *   build(input)         -> { uniforms: { layer: { name: [numbers] } }, texts: { name: { text, color, x } }, show: { layer: bool } }
 *
 * input = { t (telemetry snapshot), sc (scale), cold (rpm or null), rpm (displayed rpm), shift ({lit, flash, on}),
 *           mode (slot or null), bc ({ page, index, count }), demo, night, get (settings) }
 */
const C = require('./tp_config');
const F = require('./tp_fonts');
const Fm = require('./tp_format');
const S = require('./tp_sheets');
const { READOUTS } = require('./tp_readouts');
const { PAGES } = require('./tp_bc');
const M = require('./tp_modes');

const num = (v) => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const PANEL_RECT = { x: 0, y: 0, w: C.PANEL.w, h: C.PANEL.h };

/** The effect layers, bottom to top. */
const EFFECTS = [
    { name: 'bg', shader: 'background', rect: PANEL_RECT, z: 0 },
    { name: 'fuel', shader: 'gauge', rect: S.gaugeRect(-1), z: 10, sheet: 'fuel' },
    { name: 'oil', shader: 'gauge', rect: S.gaugeRect(1), z: 10, sheet: 'oil' },
    { name: 'bladeL', shader: 'blade', rect: S.bladeRect(-1), z: 10, sheet: 'bladeL' },
    { name: 'bladeR', shader: 'blade', rect: S.bladeRect(1), z: 10, sheet: 'bladeR' },
    { name: 'centre', shader: 'centre', rect: C.CENTRE.rect, z: 20, atlas: 'num' },
    { name: 'shift', shader: 'shift', rect: C.SHIFT.rect, z: 20 },
];

/** A text layer's rect from its face, capital height, baseline, anchor x and alignment. */
function textRect(face, cap, baseline, x, align, w) {
    const b = F.textBox(face, cap, baseline);
    const rx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    return { x: Math.round(rx), y: Math.round(b.top), w: w, h: Math.ceil(b.size), size: b.size };
}

const P = C.PANELS;
function panelTexts(side, rowsAt) {
    const L = side < 0 ? P.left : P.right, out = [];
    rowsAt.forEach((row, i) => {
        const id = (side < 0 ? 'l' : 'r') + (i + 1);
        out.push({ name: id + 'Label', face: 'lbl', cap: P.labelCap, baseline: row.label, x: L.x, align: L.align, w: 380, spacing: 2.2, max: 24, role: 'label' });
        out.push({ name: id + 'Value', face: 'num', cap: P.valueCap, baseline: row.value, x: L.x, align: L.align, w: 260, spacing: 0, max: 8, role: 'value' });
        out.push({ name: id + 'Unit', face: 'lbl', cap: P.unitCap, baseline: row.value, x: L.x, align: L.align, w: 150, spacing: 0.6, max: 10, role: 'unit' });
    });
    return out;
}

/** The text layers (cluster-render text layers from the two faces). */
const TEXTS = [
    { name: 'mode', face: 'lbl', cap: C.CENTRE.mode.cap, baseline: C.CENTRE.mode.baseline, x: 960, align: 'center', w: 420, spacing: 4, max: 20 },
    { name: 'demo', face: 'lbl', cap: 15, baseline: 182, x: 960, align: 'center', w: 300, spacing: 5, max: 8 },
    { name: 'unit', face: 'lbl', cap: C.CENTRE.unit.cap, baseline: C.CENTRE.unit.baseline, x: 960, align: 'center', w: 200, spacing: 1.5, max: 8 },
    { name: 'title', face: 'lbl', cap: 14, baseline: P.title, x: P.right.x, align: 'right', w: 400, spacing: 3, max: 24 },
    { name: 'clock', face: 'lbl', cap: P.strip.cap, baseline: P.strip.baseline, x: P.strip.clockX, align: 'left', w: 140, spacing: 1, max: 8 },
    { name: 'temp', face: 'lbl', cap: P.strip.cap, baseline: P.strip.baseline, x: P.strip.tempX, align: 'left', w: 180, spacing: 1, max: 10 },
    { name: 'range', face: 'lbl', cap: P.strip.cap, baseline: P.strip.baseline, x: P.strip.rangeX, align: 'right', w: 220, spacing: 1, max: 12 },
].concat(panelTexts(-1, P.rows), panelTexts(1, P.rows));
TEXTS.forEach((t) => { t.rect = textRect(F[t.face], t.cap, t.baseline, t.x, t.align, t.w); });
const TEXT = {};
TEXTS.forEach((t) => { TEXT[t.name] = t; });

function palette(get) { return C.PALETTES[get('palette')] || C.PALETTES.track; }
const scale3 = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const rgba = (c, k) => [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1), 1];

/** The glyph cells (dst panel px, src atlas uv) of a string centred on x, capitals cap tall on baseline. */
function cells(str, cap, baseline, xCentre, align) {
    const face = F.num, k = cap / face.capHeight;
    const cs = F.codes(str);
    const w = F.rawWidth(face, str, 0) * k;
    let pen = align === 'right' ? xCentre - w : align === 'left' ? xCentre : xCentre - w / 2;
    const top = baseline - face.ascent * k, out = [];
    for (let i = 0; i < cs.length; i++) {
        const g = face.glyphs[cs[i]];
        if (!g) continue;
        if (g[2] && g[3]) {
            out.push({ dst: [pen + g[4] * k, top + g[5] * k, g[2] * k, g[3] * k], src: [g[0] / face.w, g[1] / face.h, g[2] / face.w, g[3] / face.h] });
        }
        pen += g[6] * k + (i + 1 < cs.length ? (face.kern[cs[i] + ',' + cs[i + 1]] || 0) * k : 0);
    }
    return { cells: out, w, k };
}

/** What the gear spot shows: { big, small } (small: D, S or M next to a gear number). */
function gearGlyphs(t) {
    const st = t.stage, g = t.gear, prog = t.program;
    if (st === 'P' || st === 'R' || st === 'N') return { big: st, small: '' };
    if (st === 'D' || (num(g) && g >= 1)) {
        if (num(g) && g >= 1 && g <= 10) return { big: String(g), small: prog || 'D' };
        return { big: prog || 'D', small: '' };
    }
    if (num(g) && g === -1) return { big: 'R', small: '' };
    return { big: '-', small: '' };
}

function readout(id, t) { return READOUTS[id] || READOUTS.none; }

function build(input) {
    const get = input.get, t = input.t, sc = input.sc, pal = palette(get);
    const bright = clamp((num(get('brightness')) ? get('brightness') : 100) / 100, 0.3, 1) *
        (input.night ? clamp((num(get('nightLevel')) ? get('nightLevel') : 55) / 100, 0.25, 1) : 1);
    const black = clamp(num(get('blackLevel')) ? get('blackLevel') : 4, 0, 24) / 255;
    const U = {}, X = {}, show = {};
    const rpmFrac = num(input.rpm) ? clamp(input.rpm / sc.max, 0, 1) : 0;
    const coldFrac = num(input.cold) ? clamp(input.cold / sc.max, 0, 1) : 2;
    const segs = get('bladeStyle') === 'solid' ? 1 : Math.round(sc.max / 250);
    // at and past the shift point every light is red; it flashes when the flash is on (the app switches it)
    const atPoint = !!(input.shift && (input.shift.atPoint || input.shift.flash));
    const lightsOn = atPoint && (input.shift.on || get('shiftFlash') === false);
    const flashU = [atPoint ? 1 : 0, lightsOn ? 1 : 0];

    // background
    const gw = C.CAR.gearWindow, gx = num(get('gearWindowX')) && get('gearWindowX') > 0 ? get('gearWindowX') : gw.x;
    const strip = get('strip') !== 'bmw';
    const bcOn = get('bcMode') === 'trackplus' && input.bc && input.bc.count > 1;
    U.bg = {
        u_rect: [0, 0, C.PANEL.w, C.PANEL.h], u_bright: [bright], u_base: [black, black, black * 1.15],
        u_line: pal.silver, u_gearWin: strip ? [gx, gw.y, gw.w, gw.h] : [0, 0, 0, 0], u_strip: [strip ? 1 : 0],
        u_dots: bcOn ? [Math.min(6, input.bc.count), input.bc.index, P.dots, P.right.x - 3] : [0, 0, 0, 0],
    };
    // blades
    const bladeCommon = {
        u_bright: [bright], u_rpm: [rpmFrac],
        u_zone: [clamp(sc.warn / sc.max, 0, 1), clamp(sc.redline / sc.max, 0, 1), get('coldEngine') === false ? 2 : coldFrac, segs],
        u_flash: flashU, u_style: [segs > 1 ? 1 : 0, 1, 1, 0],
        u_lit: pal.lit, u_litLow: pal.litLow, u_warn: pal.warn, u_red: pal.red, u_unlit: pal.unlit, u_unlitRed: pal.unlitRed, u_label: pal.silver,
    };
    ['bladeL', 'bladeR'].forEach((n, i) => {
        const r = S.bladeRect(i ? 1 : -1);
        U[n] = Object.assign({ u_rect: [r.x, r.y, r.w, r.h], u_side: [i ? 1 : -1] }, bladeCommon);
    });
    // gear and speed
    const gg = gearGlyphs(t);
    const CE = C.CENTRE;
    const big = cells(gg.big, CE.gear.cap, CE.gear.baseline, CE.gear.x, 'center');
    let cellList = big.cells.slice(0, 2);
    while (cellList.length < 2) cellList.push(null);
    if (gg.small && big.cells.length) {
        const left = big.cells[0].dst[0];
        const sm = cells(gg.small, CE.stage.cap, CE.gear.baseline - CE.gear.cap + CE.stage.cap, left - 16, 'right');
        cellList.push(sm.cells[0] || null);
    } else cellList.push(null);
    const spd = Fm.speed(t.speed, get('speedCal'));
    const sp = cells(spd, CE.speed.cap, CE.speed.baseline, CE.speed.x, 'center');
    cellList = cellList.concat(sp.cells.slice(0, 3));
    while (cellList.length < 6) cellList.push(null);
    const dst = [], src = [];
    cellList.forEach((c) => { (c ? c.dst : [0, 0, 0, 0]).forEach((v) => dst.push(Math.round(v * 100) / 100)); (c ? c.src : [0, 0, 0, 0]).forEach((v) => src.push(Math.round(v * 1e5) / 1e5)); });
    const aaOf = (k) => clamp(0.5 / (F.num.sdf * 2 * k) * 1.3, 0.004, 0.25);
    const gearRed = lightsOn && get('gearFlash') !== false;
    const ruleOn = 1;
    U.centre = {
        u_rect: [CE.rect.x, CE.rect.y, CE.rect.w, CE.rect.h], u_bright: [bright],
        u_dst: dst, u_src: src, u_gearCol: gearRed ? pal.red : pal.value, u_stageCol: pal.silver, u_speedCol: pal.value,
        u_aa: [aaOf(big.k), aaOf(CE.stage.cap / F.num.capHeight), aaOf(sp.k)],
        u_rule: [CE.rule.y, CE.rule.w / 2, ruleOn * 0.55, 0], u_ruleCol: pal.silver,
    };
    // shift lights
    const mono = get('shiftStyle') === 'mono';
    U.shift = {
        u_rect: [C.SHIFT.rect.x, C.SHIFT.rect.y, C.SHIFT.rect.w, C.SHIFT.rect.h], u_bright: [bright],
        u_lit: [input.shift ? Math.round(input.shift.lit * 100) / 100 : 0], u_flash: flashU, u_mono: [mono ? 1 : 0],
        u_c1: pal.warn, u_c2: [1.0, 0.40, 0.10], u_red: pal.red, u_unlit: pal.unlit, u_white: pal.lit,
    };
    show.shift = get('shiftLights') !== false;
    // gauges
    const Gc = C.GAUGE;
    const tank = num(get('tankLitres')) && get('tankLitres') > 0 ? get('tankLitres') : 59;
    const fuelV = num(t.fuelL) ? clamp(t.fuelL / tank, 0, 1) : -1;
    const lowRange = num(t.rangeKm) && t.rangeKm < Gc.fuel.reserveKm;
    U.fuel = {
        u_rect: [Gc.rect.x, Gc.rect.y, Gc.rect.w, Gc.rect.h], u_bright: [bright], u_side: [-1], u_value: [Math.round(fuelV * 1000) / 1000],
        u_zone: [lowRange ? 2 : Gc.fuel.low, lowRange ? 2 : 0.07, 2, 2], u_cold: [-1],
        u_lit: pal.lit, u_warn: pal.warn, u_red: pal.red, u_unlit: pal.unlit, u_label: pal.silver,
    };
    const om = Gc.oil, oilV = num(t.oil) ? clamp((t.oil - om.min) / (om.max - om.min), 0, 1) : -1;
    const ro = S.gaugeRect(1);
    U.oil = {
        u_rect: [ro.x, ro.y, ro.w, ro.h], u_bright: [bright], u_side: [1], u_value: [Math.round(oilV * 1000) / 1000],
        u_zone: [-1, -1, (om.hot - om.min) / (om.max - om.min), (om.crit - om.min) / (om.max - om.min)],
        u_cold: [(om.cold - om.min) / (om.max - om.min)],
        u_lit: pal.lit, u_warn: pal.warn, u_red: pal.red, u_unlit: pal.unlit, u_label: pal.silver,
    };

    // text
    const label = rgba(pal.label, bright), value = rgba(pal.value, bright), unit = rgba(pal.silver, bright * 0.92);
    const accent = rgba(pal.warn, bright);
    const modeCol = input.mode === 'sportplus' ? rgba(pal.red, bright) : (input.mode === 'sport' || input.mode === 'sportind') ? accent : rgba(pal.silver, bright);
    const T = {};
    T.mode = { text: get('modeTag') === false ? '' : (input.mode ? M.LABEL[input.mode] : ''), color: modeCol };
    T.demo = { text: input.demo ? 'DEMO' : '', color: accent };
    T.unit = { text: 'km/h', color: unit };
    // panels: label, value, unit; the unit sits right after the value (left panel) or the value before it (right)
    const rows = (side, ids) => ids.forEach((id, i) => {
        const r = readout(id, t), p = (side < 0 ? 'l' : 'r') + (i + 1);
        const v = r.value(t);
        T[p + 'Label'] = { text: r.label, color: label };
        T[p + 'Value'] = { text: v, color: v === Fm.DASH || v === '-:--' ? rgba(pal.label, bright) : value };
        T[p + 'Unit'] = { text: r.unit, color: unit };
        const vw = F.width(F.num, v, P.valueCap, 0), uw = F.width(F.lbl, r.unit, P.unitCap, 0.6);
        if (side < 0) X[p + 'Unit'] = Math.round(P.left.x + vw + 9);
        else X[p + 'Value'] = Math.round(P.right.x - uw - (r.unit ? 9 : 0));
    });
    rows(-1, [get('leftTop') || 'oil', get('leftBottom') || 'coolant']);
    const bcMode = get('bcMode') || 'trackplus';
    if (bcMode === 'trackplus' && input.bc && input.bc.page && PAGES[input.bc.page]) {
        const pg = PAGES[input.bc.page];
        T.title = { text: pg.title, color: rgba(pal.warn, bright * 0.9) };
        rows(1, pg.rows);
    } else {
        T.title = { text: '', color: label };
        rows(1, [get('rightTop') || 'consumption', get('rightBottom') || 'avgSpeed']);
    }
    const stripCol = rgba(pal.value, bright * 0.86);
    T.clock = { text: Fm.clock(t.clock, get('clock24') !== false), color: stripCol };
    T.temp = { text: Fm.outside(t.outside) + ' \u00b0C', color: stripCol };
    T.range = { text: (num(t.rangeKm) ? Fm.int(t.rangeKm) : Fm.DASH) + ' km', color: stripCol };
    show.strip = strip;
    Object.keys(X).forEach((k) => { if (T[k]) T[k].x = X[k]; });
    return { uniforms: U, texts: T, show, bright };
}

module.exports = { EFFECTS, TEXTS, TEXT, build, cells, gearGlyphs, textRect, palette };
