'use strict';
/**
 * mt_view.js - what every layer of the theme shows right now, as plain data: uniforms per effect layer and
 * strings, colours and places per text layer. Pure (no I/O, no clock of its own), Node 8. mt_cluster.js sends
 * only what changed; the emulator and the tests read it directly.
 *
 *   EFFECTS / TEXTS      the layers (names, rects, faces, sizes); STRIP_TEXTS: the bottom row's
 *   build(input)         -> { uniforms: { layer: { name: [numbers] } }, texts: { name: { text, color, x } }, show: { layer: bool } }
 *
 * input = { t (telemetry snapshot), sc (scale), cold (rpm or null), rpm (displayed rpm), shift ({lit, flash, on}),
 *           mode (slot or null), bc ({ page, index, count }), demo, night, get (settings), message (the engine's
 *           _message()), sign (null, or { limit: km/h, off, size, glow }: M Track's own speed-limit sign, in motion while it changes),
 *           lim (null: not known, or { state: 0 off | 1 standby | 2 active, assist, off, set: its set speed or 0 }: its own
 *           LIM ASSIST) }
 *
 * The layout is BMW's M cluster's ("large bracket" view, docs/DESIGN.md): the rev brackets left and right of
 * the centre, the gear with the setup bars over a rule, the speed in km/h and mph under it, the tyre block and
 * the fuel dial on the left, the odometer, the BC block and the oil dial on the right, range, clock and outside
 * temperature along the bottom (BMW's gear letter left open).
 */
const C = require('./mt_config');
const F = require('./mt_fonts');
const Fm = require('./mt_format');
const G = require('./mt_geom');
const S = require('./mt_sheets');
const D = require('./mt_decode');
const { READOUTS } = require('./mt_readouts');
const { PAGES } = require('./mt_bc');
const M = require('./mt_modes');

const num = (v) => typeof v === 'number' && isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CE = C.CENTRE, P = C.PANELS;

/**
 * The effect layers, bottom to top. `rect`: the design rect the shader works in (its u_rect); `place`: where the layer
 * sits on the panel (C.ZOOM: the design rect drawn larger about its group's point). The background is the exception:
 * its rects are the panel itself in three parts (no zoom group), and its shader zooms the side blocks itself, keeping
 * the windows onto BMW's drawing and the bottom row in panel coordinates. `of`: the layer takes the uniforms of that
 * name (build() gives the background's once, as uniforms.bg).
 */
const EFFECTS = [
    { name: 'bgL', of: 'bg', shader: 'background', part: 'left', rect: C.BACKGROUND.left, zoom: null, z: 0 },
    { name: 'bgC', of: 'bg', shader: 'background', part: 'centre', rect: C.BACKGROUND.centre, zoom: null, z: 0 },
    { name: 'bgR', of: 'bg', shader: 'background', part: 'right', rect: C.BACKGROUND.right, zoom: null, z: 0 },
    { name: 'fuel', shader: 'gauge', rect: S.gaugeRect(-1), zoom: 'left', z: 10, sheet: 'fuel' },
    { name: 'oil', shader: 'gauge', rect: S.gaugeRect(1), zoom: 'right', z: 10, sheet: 'oil' },
    { name: 'revL', shader: 'bracket', rect: S.bracketRect(-1), zoom: 'centre', z: 10, sheet: 'revL' },
    { name: 'revR', shader: 'bracket', rect: S.bracketRect(1), zoom: 'centre', z: 10, sheet: 'revR' },
    { name: 'centre', shader: 'centre', rect: CE.rect, zoom: 'centre', z: 20, atlas: 'num' },
    { name: 'shift', shader: 'shift', rect: C.SHIFT.rect, zoom: null, z: 20 },
    { name: 'lim', shader: 'symbol', rect: S.limRect(), zoom: null, z: 20, sheet: 'lim', rows: 2 },
    { name: 'acc', shader: 'acc', rect: P.acc.rect, zoom: null, z: 20, art: 'car' },
];
EFFECTS.forEach((e) => { if (!e.place) e.place = G.placeRect(G.zoomOf(e.zoom), e.rect); });

/** A text layer's rect from its face, capital height, baseline, anchor x and alignment. */
function textRect(face, cap, baseline, x, align, w) {
    const b = F.textBox(face, cap, baseline);
    const rx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    // kept on the panel: the line's room under the baseline is cut at the panel's bottom edge (the bottom row's
    // strings reach no lower than a few px under the baseline)
    const top = Math.round(b.top), h = Math.min(Math.ceil(b.size), C.PANEL.h - top);
    return { x: Math.round(rx), y: top, w: w, h: h, size: b.size };
}
const T = (name, face, cap, baseline, x, align, w, spacing, max) => ({ name, face, cap, baseline, x, align, w, spacing: spacing || 0, max });

const TY = P.tyres, EN = P.engine, BCP = P.bc, ST = P.strip;
const TYRE_TEXTS = [];
D.CORNERS.forEach((c, i) => {
    const col = TY.cols[i % 2], row = i < 2 ? 0 : 2;
    TYRE_TEXTS.push(T('p' + c, 'lbl', TY.cap, TY.rows[row], col, 'center', 110, 0, 5));
    TYRE_TEXTS.push(T('t' + c, 'lbl', TY.cap, TY.rows[row + 1], col, 'center', 110, 0, 5));
});
const PD = P.pod;
const POD_TEXTS = [
    T('podC', 'lbl', 20, PD.coolUnitY, PD.unitX, 'right', 64, 0.2, 4),
    T('pod70', 'lbl', 16, PD.coolLblY, PD.x0 + 4, 'center', 64, 0, 4),
    T('pod100', 'lbl', 16, PD.coolLblY, (PD.x0 + PD.x1) / 2, 'center', 68, 0, 4),
    T('pod130', 'lbl', 16, PD.coolLblY, PD.x1 - 4, 'center', 68, 0, 4),
    T('podBar', 'lbl', 20, PD.turboUnitY, PD.unitX, 'right', 76, 0.2, 4),
    T('pod00', 'lbl', 16, PD.turboLblY, PD.x0 + 6, 'center', 64, 0, 4),
    T('pod10', 'lbl', 16, PD.turboLblY, (PD.x0 + PD.x1) / 2, 'center', 64, 0, 4),
    T('pod20', 'lbl', 16, PD.turboLblY, PD.x1 - 6, 'center', 64, 0, 4),
];
const BC_TEXTS = [
    T('odoLabel', 'lbl', 15, BCP.odo.baseline, BCP.odo.x, 'left', 95, 0.2, 10),
    T('odoValue', 'lbl', 21, BCP.odo.baseline, BCP.odo.x + 64, 'left', 175, 0.2, 10),
    T('odoUnit', 'lbl', 15, BCP.odo.baseline, BCP.odo.x + 158, 'left', 64, 0.2, 4),
    T('title1', 'lbl', 15, BCP.title.rows[0], BCP.title.x, 'left', 280, 0.2, 24),
    T('title2', 'lbl', 20, BCP.title.rows[1], BCP.title.x, 'left', 280, 0.2, 24),
];
BCP.rows.forEach((y, i) => {
    const id = 'r' + (i + 1);
    BC_TEXTS.push(T(id + 'Label', 'lbl', BCP.labelCap, y, BCP.labelX, 'left', 64, 0.6, 6));
    BC_TEXTS.push(T(id + 'Value', 'lbl', 22, y, BCP.valueX, 'left', 150, 0.2, 10));
    BC_TEXTS.push(T(id + 'Unit', 'lbl', 15, y, BCP.valueX + 84, 'left', 115, 0.2, 10));
});
// Four lines in the right wing, including a separate icon column and level bars.
const SETUP_TEXTS = P.setup.rows.map((y, i) => T('setup' + i, 'lbl', 20, y, P.setup.x, 'left', 232, 0.3, 21));
/**
 * The room each overview line has: from its start to the wing's contour at its height, less P.setup.inside (the
 * wing bows inward above and below its middle, so the top line has the least).
 */
const SETUP_ROOM = SETUP_TEXTS.map((s) => {
    let lo = 0, hi = s.w;
    const inside = (w) => { for (let y = s.baseline - s.cap; y <= s.baseline; y += 2) if (G.wingDistance(s.x + w, y) > -P.setup.inside) return false; return true; };
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (inside(mid)) lo = mid; else hi = mid; }
    return lo;
});
/** A line's size factor so it ends inside the wing: 1, or just enough smaller (never under 0.6). */
function setupScale(i, text) {
    const s = SETUP_TEXTS[i], w = F.width(F.lbl, text || '', s.cap, s.spacing);
    return w <= SETUP_ROOM[i] ? 1 : Math.max(0.6, Math.floor(SETUP_ROOM[i] / w * 100) / 100);
}
const STRIP_TEXTS = [
    T('mode', 'lbl', CE.mode.cap, CE.mode.baseline, 960, 'center', 420, 1, 20),
    T('range', 'lbl', ST.cap, ST.baseline, ST.rangeX, 'left', 130, 0.2, 5),
    T('rangeUnit', 'lbl', ST.unitCap, ST.baseline, ST.rangeX + 78, 'left', 56, 0.2, 3),
    T('clock', 'lbl', ST.cap, ST.baseline, ST.clockX, 'left', 150, 0.2, 8),
    T('period', 'lbl', ST.unitCap, ST.baseline, ST.clockX + 104, 'left', 52, 0, 2),
    T('temp', 'lbl', ST.cap, ST.baseline, ST.tempX, 'left', 128, 0.2, 6),
    T('tempUnit', 'lbl', ST.unitCap, ST.baseline, ST.tempX + 70, 'left', 40, 0, 3),
];

/** The text layers (cluster-render text layers from the two faces). */
const TEXTS = [
    T('scaleUnit', 'lbl', 18, 609, 1312, 'left', 172, 0, 14),
    T('demo', 'lbl', 14, 243, 960, 'center', 300, 5, 8),
    T('unit', 'lbl', CE.unit.cap, CE.unit.baseline, CE.unit.x, 'left', 90, 0.5, 6),
    T('msg', 'lbl', P.message.cap, P.message.baseline, P.message.cx, 'center', P.message.room + 20, 0.4, 40),
    T('limit', 'lbl', P.limit.cap, P.limit.cy + P.limit.cap / 2, P.limit.cx, 'center', 2 * P.limit.r, 0, 3),
    T('limSet', 'lbl', P.lim.set.cap, P.lim.set.baseline, P.lim.cx, 'center', P.lim.w, 0.5, 3),
    T('doorSpeed', 'num', P.doorSpeed.cap, P.doorSpeed.baseline, P.doorSpeed.x, 'left', 150, 0, 4),
    T('doorUnit', 'lbl', P.doorSpeed.unitCap, P.doorSpeed.baseline, P.doorSpeed.x, 'left', 80, 0.5, 4),
    T('speed2', 'num', CE.speed2.cap, CE.speed2.baseline, CE.speed2.x, 'center', 200, 0, 4),
    T('unit2', 'lbl', CE.unit2.cap, CE.unit2.baseline, CE.unit2.x, 'left', 70, 0.5, 4),
    T('off', 'lbl', P.off.cap, P.off.baseline, P.off.x, 'right', 80, 1.5, 4),
    T('tyreBar', 'lbl', 21, TY.header.bar, TY.header.x, 'left', 70, 0.5, 4),
    T('tyreDeg', 'lbl', 20, TY.header.deg, TY.header.x, 'left', 50, 0, 3),
].concat(TYRE_TEXTS, POD_TEXTS, BC_TEXTS, SETUP_TEXTS, STRIP_TEXTS);
// `rect` and `size` in design coordinates, `place` and `psize` on the panel: every text but the bottom row's grows
// with the layout (C.ZOOM), the bottom row keeps BMW's strip
const GROUP = {};
STRIP_TEXTS.forEach((t) => { GROUP[t.name] = null; });
GROUP.msg = null;            // the message bar is a panel place, in the bottom row
GROUP.limit = null; GROUP.limSet = null;           // and so are M Track's own speed-limit sign and the limiter's set speed
GROUP.doorSpeed = null; GROUP.doorUnit = null;     // the small speed above BMW's door picture
TYRE_TEXTS.concat(POD_TEXTS).forEach((t) => { GROUP[t.name] = 'left'; });
GROUP.tyreBar = 'left'; GROUP.tyreDeg = 'left';
BC_TEXTS.concat(SETUP_TEXTS).forEach((t) => { GROUP[t.name] = 'right'; });
TEXTS.forEach((t) => {
    t.rect = textRect(F[t.face], t.cap, t.baseline, t.x, t.align, t.w);
    t.zoom = Object.prototype.hasOwnProperty.call(GROUP, t.name) ? GROUP[t.name] : 'centre';
    const z = G.zoomOf(t.zoom);
    t.place = G.placeRect(z, t.rect);
    t.psize = z ? t.rect.size * z.k : t.rect.size;
});
const TEXT = {};
TEXTS.forEach((t) => { TEXT[t.name] = t; });

/** A message in the letters the label face has: accents dropped, anything else unknown as a space. */
function plain(s) {
    let x = String(s);
    try { x = x.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) { /* as it is */ }
    return x.replace(/\u00df/g, 'ss').replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
}

function palette(get) { return C.PALETTES[get('palette')] || C.PALETTES.track; }
const rgba = (c, k) => [clamp(c[0] * k, 0, 1), clamp(c[1] * k, 0, 1), clamp(c[2] * k, 0, 1), 1];

/** The glyph cells (dst in the centre layer's design coordinates, src atlas uv) of a string centred on x, capitals cap tall on baseline. */
function cells(str, cap, baseline, xCentre, align) {
    const face = /^[0-9]+$/.test(str) ? F.track : F.num, k = cap / face.capHeight;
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
    return { cells: out, w, k, sdf: face.sdf, x0: align === 'right' ? xCentre - w : align === 'left' ? xCentre : xCentre - w / 2 };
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

/** The setup bars beside the gear: how sporty the driving mode is (BMW shows its shift setting there). */
const STACK = { ecopro: 1, comfort: 1, comfortplus: 1, adaptive: 1, sport: 2, sportind: 2, sportplus: 3 };

function readout(id) { return READOUTS[id] || READOUTS.none; }

/** The scale in steps of about a quarter pixel (3 rpm of 6000): see pointer(). */
const POINTER_STEPS = 2048;
/** What an rpm moves on a bracket: its place on the scale and the pointer bar's height. */
function pointer(rpm, sc) {
    if (!num(rpm)) return { u_rpm: [-1], u_ptr: [-100, 0] };
    // a frame that would move the bar by less than a step is not worth sending: the KOMBI draws the whole panel for it
    const B = C.BRACKET, half = B.pointer.h / 2, f = Math.round(clamp(rpm / sc.max, 0, 1) * POINTER_STEPS) / POINTER_STEPS;
    return { u_rpm: [Math.round(f * 10000) / 10000], u_ptr: [Math.round(clamp(G.bracketY(f), B.top + half, B.bottom - half) * 100) / 100, 0] };
}
/** The frames between two whole views: the rev pointers alone. */
function motion(rpm, sc) { const p = pointer(rpm, sc); return { revL: p, revR: p }; }

/** Where the cruise control's light is, px below its surface's top edge: run 0 below the last bar, 1 up on the car's bumper. */
function accLight(run, bars) {
    const B = P.acc.bars, n = Math.max(1, bars), end = B.lead + B.tail - B.gap + n * (B.h + B.gap) + n * (n - 1) * B.grow / 2, r = P.acc.light.half;
    return Math.round((end + r - run * (end + 2 * r)) * 10) / 10;
}

function build(input) {
    const get = input.get, t = input.t, sc = input.sc, pal = palette(get);
    const bright = clamp((num(get('brightness')) ? get('brightness') : 100) / 100, 0.3, 1) *
        (input.night ? clamp((num(get('nightLevel')) ? get('nightLevel') : 55) / 100, 0.25, 1) : 1);
    const black = clamp(num(get('blackLevel')) ? get('blackLevel') : 4, 0, 24) / 255;
    const U = {}, X = {}, show = {};
    const hasRpm = num(input.rpm);
    const coldFrac = num(input.cold) ? clamp(input.cold / sc.max, 0, 1) : 2;
    // at and past the shift point every light is red; it flashes when the flash is on (the app switches it)
    const atPoint = !!(input.shift && (input.shift.atPoint || input.shift.flash));
    const lightsOn = atPoint && (input.shift.on || get('shiftFlash') === false);
    const flashU = [atPoint ? 1 : 0, lightsOn ? 1 : 0];
    // the active cruise control, while it is on, has the left block's place: tyres or readouts make room
    const acc = input.acc && input.acc.state > 0 ? input.acc : null;
    const lb = get('leftBlock') || 'pod';
    const pod = !acc && lb === 'pod', tyres = !acc && lb === 'tyres';
    // the recognized speed limit as a figure to show, when M Track knows it; signOn: not in the dark part of a warning's flash
    const sign = input.sign || {}, ownLimit = num(sign.limit) && sign.limit >= 5 && sign.limit <= 160 ? Math.round(sign.limit) : 0;
    const signOn = ownLimit && !sign.off, signSize = num(sign.size) ? sign.size : 1;
    // an open door (setting doorView): 2 BMW's own picture and bar through its windows (CAR.doorWindow), 3 the picture with
    // M Track's notice in place of BMW's bar: M Track's gear, speed and mode make room, the speed stands small above.
    // 4: BMW's picture has had its time; no window, M Track's gear and speed, the notice until everything is closed.
    // 5: the same after 2: BMW's own bar stays, through a window along its lip (CAR.doorWindow.bar); it is also where
    // BMW's display warns that it is 3 °C or colder (cold)
    const im = input.message || {}, cold = !im.doors && im.cold === true;
    const doorStyle = im.doors || cold ? { window: 2, notice: 3, after: 4, bmwbar: 5 }[im.view] || 0 : 0, doorView = doorStyle === 2 || doorStyle === 3, notice = doorStyle === 3 || doorStyle === 4;

    // background: black, BMW's gear letter open, the side blocks' hairlines and the tyre symbol
    const bw = C.CAR.badgeWindow;
    const gw = C.CAR.gearWindow, gx = num(get('gearWindowX')) && get('gearWindowX') > 0 ? get('gearWindowX') : gw.x;
    const strip = get('strip') !== 'bmw';
    const r = BCP.rule;
    const bcMode = get('bcMode') || 'mtrack';
    // Only a renderer caller with explicit M data (the offline reference fixture)
    // can supply M settings. The live G21 engine never synthesises these channels.
    const ms = input.mSetup;
    const overview = bcMode === 'mtrack' && input.bc && input.bc.page === 'setup';
    // the windows onto BMW's own drawing: panel places (x, y, w, h; 0 0 0 0 closed)
    const dwin = (on, r) => (on ? [r.x, r.y, r.w, r.h] : [0, 0, 0, 0]);
    const hw = C.CAR.holdWindow, pw = C.CAR.parkWindow;
    // LIM ASSIST: M Track's own symbol once the car sends the limiter's state; else, with carLim on, a window onto BMW's
    // in the tyre block, whose car and cross make room
    // the cruise control's symbol takes LIM ASSIST's place unless the limiter's own is there: BMW's display has one of them
    const own = input.lim || null, lim = get('carLim') === true && !own && tyres;
    const limOn = !!own && own.state > 0, cruise = acc && acc.sym > 0 && !limOn ? acc : null;
    const sym = cruise ? { green: cruise.sym === 2, assist: cruise.assist, set: cruise.set } : { green: limOn && own.state === 2, assist: !!own && own.assist, set: own ? own.set : 0 };
    show.lim = !!cruise || (limOn && !own.off);
    const LS = P.lim, lr = S.limRect();
    U.lim = { u_rect: [lr.x, lr.y, lr.w, lr.h], u_bright: [bright], u_part: [sym.assist ? 1 : 0], u_row: [cruise ? 1 : 0],
        u_col: (sym.green ? LS.active : LS.standby).concat([Math.round((LS.rise + (LS.h - LS.size[1]) / 2 + LS.lim[1] + 2) / lr.h * 1000) / 1000]) };
    show.acc = !!acc;
    const AC = P.acc.rect;
    // its motion (mt_smooth.js Pace); without one, as in the previews: everything as the car says it, no light on the way
    const am = (acc && acc.pace) || { grow: 1, car: acc && acc.car ? 1 : 0, bars: acc ? acc.bars : 0, green: acc && acc.state === 2 ? 1 : 0, run: null };
    U.acc = { u_rect: [AC.x, AC.y, AC.w, AC.h], u_bright: [bright], u_car: [am.car],
        u_col: LS.standby.map((x, i) => Math.round((x + (LS.active[i] - x) * am.green) * 1000) / 1000).concat([am.bars]),
        u_move: [am.grow, am.run === null ? -999 : accLight(am.run, am.bars), Math.round((0.35 + 0.65 * am.green) * 1000) / 1000] };
    U.bg = {
        u_rect: [0, 0, C.PANEL.w, C.PANEL.h], u_bright: [bright], u_base: [black, black, black * 1.15],
        u_line: pal.silver, u_gearWin: dwin(strip, { x: gx, y: gw.y, w: gw.w, h: gw.h }), u_strip: [strip ? 1 : 0],
        u_badgeWin: dwin(get('carBadge') !== false, { x: num(get('badgeWindowX')) ? get('badgeWindowX') : bw.x,
            y: num(get('badgeWindowY')) ? get('badgeWindowY') : bw.y, w: bw.w, h: bw.h }),
        u_holdWin: dwin(get('carHold') !== false, hw),
        // BMW's red (P) parking-brake light is a warning light: its window is always open
        u_parkWin: dwin(true, pw),
        // x: which of BMW's left-side drawings show through (1 the recognized sign, 2 LIM ASSIST, 3 both)
        // BMW's own sign shows through its window unless M Track draws the limit itself, at the M cluster's place, the car
        // says there is none, or a door is open: with no sign there, a piece of BMW's bottom line would stand in it
        u_fade: [(get('carSign') !== false && !ownLimit && !sign.none && (!doorStyle || cold) ? 1 : 0) + (lim ? 2 : 0), bw.fade, hw.fade, pw.fade],
        u_lines: [TY.divider[0], TY.divider[1], TY.divider[2], tyres && !lim ? 0.82 : 0,
            r[0], r[1], r[2], 0.42, r[0], r[0], r[2], 0],
        u_ring: [TY.icon[0], TY.icon[1], TY.icon[2], tyres ? 0.75 : 0],
        u_pod: [num(t.coolant) ? clamp((t.coolant - 70) / 60, 0, 1) : 0, num(t.boost) ? clamp(t.boost / 2.0, 0, 1) : 0, pod ? 1 : 0, 0],
        u_mBadge: [get('carBadge') === true ? 0 : 1],
        u_bcIcons: [bcMode === 'mtrack' && input.bc && input.bc.page === 'indiv' ? 1 : 0],
    };
    // the rev brackets
    const fill = get('revFill') === 'pointer' ? 0 : get('revFill') === 'full' ? 2 : 1;
    const revCommon = Object.assign({
        u_bright: [bright],
        u_zone: [clamp(sc.warn / sc.max, 0, 1), clamp(sc.redline / sc.max, 0, 1), get('coldEngine') === false ? 2 : coldFrac, 0],
        u_style: [fill, 1, 1, 0],
        u_lit: pal.lit, u_litLow: pal.litLow, u_warn: pal.warn, u_red: pal.red, u_unlit: pal.unlit, u_silver: pal.silver, u_num: pal.value,
    }, pointer(input.rpm, sc));
    ['revL', 'revR'].forEach((n, i) => {
        const rr = S.bracketRect(i ? 1 : -1);
        U[n] = Object.assign({ u_rect: [rr.x, rr.y, rr.w, rr.h], u_side: [i ? 1 : -1] }, revCommon);
    });
    // the gear, the setup bars, the rule and the speed
    const gg = gearGlyphs(t);
    const big = cells(gg.big, CE.gear.cap, CE.gear.baseline, CE.gear.x, 'center');
    let cellList = big.cells.slice(0, 2);
    while (cellList.length < 2) cellList.push(null);
    if (gg.small && big.cells.length && !(ms && ms.track && num(t.gear) && t.gear > 0)) {
        const sm = cells(gg.small, CE.stage.cap, CE.gear.baseline - CE.gear.cap + CE.stage.cap, big.x0 - 14, 'right');
        cellList.push(sm.cells[0] || null);
    } else cellList.push(null);
    const spd = Fm.speed(t.speed, get('speedCal'));
    const sp = cells(spd, CE.speed.cap, CE.speed.baseline, CE.speed.x, 'center');
    cellList = cellList.concat(sp.cells.slice(0, 3));
    while (cellList.length < 6) cellList.push(null);
    const dst = [], src = [];
    cellList.forEach((c) => { (c ? c.dst : [0, 0, 0, 0]).forEach((v) => dst.push(Math.round(v * 100) / 100)); (c ? c.src : [0, 0, 0, 0]).forEach((v) => src.push(Math.round(v * 1e5) / 1e5)); });
    const aaOf = (k, sdf) => clamp(0.5 / (sdf * 2 * k) * 1.3, 0.004, 0.25);
    const gearRed = lightsOn && get('gearFlash') !== false;
    const stackX = Math.round(Math.max(CE.stack.minX, big.x0 + big.w + CE.stack.gap));
    U.centre = {
        u_rect: [CE.rect.x, CE.rect.y, CE.rect.w, CE.rect.h], u_bright: [bright],
        u_dst: dst, u_src: src, u_gearCol: gearRed ? pal.red : pal.value, u_stageCol: pal.silver, u_speedCol: pal.value,
        u_aa: [aaOf(big.k, big.sdf), aaOf(CE.stage.cap / F.num.capHeight, F.num.sdf), aaOf(sp.k, sp.sdf)],
        u_rule: [CE.rule.y, CE.rule.half, CE.rule.cap, 1], u_ruleCol: pal.silver,
        u_stack: [stackX, CE.gear.baseline, ms ? clamp(ms.drivelogic || 0, 0, 3) : (STACK[input.mode] || 0), 1],
    };
    // shift lights: dark until they light
    const mono = get('shiftStyle') === 'mono';
    U.shift = {
        u_rect: [C.SHIFT.rect.x, C.SHIFT.rect.y, C.SHIFT.rect.w, C.SHIFT.rect.h], u_bright: [bright],
        u_lit: [input.shift ? Math.round(input.shift.lit * 100) / 100 : 0], u_flash: flashU, u_mono: [mono ? 1 : 0], u_ghost: [0],
        u_c1: pal.warn, u_c2: [1.0, 0.40, 0.10], u_red: pal.red, u_unlit: pal.unlit, u_white: pal.lit,
    };
    show.shift = get('shiftLights') !== false;
    // the dials: the needle in the left dial's frame (the right one is its mirror)
    const Gc = C.GAUGE;
    const dial = (value) => {
        if (value < 0) return { u_ptr: [-1000, -1000, 1, 0], u_edge: [0, 0, 1, 0], u_foot: [1, 0, 0, 0], u_span: [20, 80] };
        const n = G.gaugeNeedle(value), r4 = (v) => Math.round(v * 1e4) / 1e4;
        return { u_ptr: n.at.concat(n.dir).map(r4), u_edge: n.edge.map(r4), u_foot: n.foot.map(r4), u_span: n.span.map(r4) };
    };
    const dialCommon = { u_bright: [bright], u_strip: [strip ? 1 : 0], u_lit: pal.lit, u_warn: pal.warn, u_red: pal.red, u_cold: pal.cold, u_silver: pal.silver, u_num: pal.value };
    const tank = num(get('tankLitres')) && get('tankLitres') > 0 ? get('tankLitres') : 59;
    const fuelV = num(t.fuelL) ? clamp(t.fuelL / tank, 0, 1) : -1;
    const lowFuel = (num(t.rangeKm) && t.rangeKm < Gc.fuel.reserveKm) || (fuelV >= 0 && fuelV < Gc.fuel.low);
    const rf = S.gaugeRect(-1);
    U.fuel = Object.assign({ u_rect: [rf.x, rf.y, rf.w, rf.h], u_side: [-1], u_value: [Math.round(fuelV * 1000) / 1000],
        u_zone: [-1, 2, 0, lowFuel ? 1 : 0] }, dial(fuelV), dialCommon);
    const om = Gc.oil, oilV = num(t.oil) ? clamp((t.oil - om.min) / (om.max - om.min), 0, 1) : -1;
    const ro = S.gaugeRect(1);
    const oz = (c) => Math.round((c - om.min) / (om.max - om.min) * 1000) / 1000;
    // the oil: COLD below the first, the fill amber from hot and red from critical (the shader's zones)
    U.oil = Object.assign({ u_rect: [ro.x, ro.y, ro.w, ro.h], u_side: [1], u_value: [Math.round(oilV * 1000) / 1000],
        u_zone: [oz(om.cold), oz(om.hot), oz(om.crit), 0] }, dial(oilV), dialCommon);

    // text
    const label = rgba(pal.label, bright), value = rgba(pal.value, bright), unit = rgba(pal.label, bright * 0.95);
    const dim = rgba(pal.label, bright * 0.8), accent = rgba(pal.warn, bright);
    const valueCol = (v) => (v === Fm.DASH || v === '-:--' ? dim : value);
    const X_ = {};
    const TX = {};
    // the message bar, as the M cluster's: an open door, or a Check Control message's own name (plain letters, made
    // to fit), under the bar's line in the bottom row, where the mode stands otherwise; the triangle beside "0"
    // (with a door open, the notice's own caption)
    const msgText = doorStyle ? '' : plain(im.text || '').slice(0, 40);
    const msgW = F.width(F.lbl, msgText, P.message.cap, 0.4);
    TX.msg = { text: msgText, color: value, scale: msgW > P.message.room ? Math.max(0.6, Math.floor(P.message.room / msgW * 100) / 100) : 1 };
    const tri = doorView && !notice ? 0 : (im.triangle || 0);
    const style = doorStyle || (msgText ? 1 : 0);
    U.bg.u_msg = [style, notice || msgText ? (im.doors || 0) : 0, tri, signOn ? 1 : 0];
    U.bg.u_sign = signOn ? [signSize, sign.glow || 0] : [0, 0];
    show.centre = !doorView;
    const DS = P.doorSpeed, dsText = doorView ? Fm.speed(t.speed, get('speedCal')) : '';
    const dsW = F.width(F.num, dsText, DS.cap, 0), duW = F.width(F.lbl, 'km/h', DS.unitCap, 0.5);
    TX.doorSpeed = { text: dsText, color: value };
    TX.doorUnit = { text: doorView ? 'km/h' : '', color: unit };
    X_.doorSpeed = Math.round(DS.x - (dsW + DS.gap + duW) / 2);
    X_.doorUnit = Math.round(X_.doorSpeed + dsW + DS.gap);
    TX.limit = { text: signOn ? String(ownLimit) : '', color: [0.07, 0.07, 0.08, 1], scale: ownLimit >= 100 ? P.limit.cap3 / P.limit.cap : 1, mid: true, grow: signOn ? Math.max(0.02, signSize) : 1 };
    // the set speed under the symbol, in its colour: the limiter's or the cruise control's
    TX.limSet = { text: show.lim && num(sym.set) && sym.set > 0 ? String(sym.set) : '', color: rgba(sym.green ? P.lim.active : P.lim.standby, bright) };
    TX.mode = { text: get('modeTag') === false || msgText || doorStyle ? '' : (ms && ms.track ? 'TRACK' : M.LABEL[input.mode] || ''), color: value };
    TX.scaleUnit = { text: '1/min x1000', color: label };
    TX.demo = { text: input.demo ? 'DEMO' : '', color: accent };
    TX.unit = { text: doorView ? '' : 'km/h', color: unit };
    const mph = get('speed2') === 'mph' && !doorStyle;      // (the bar under an open door's gear and speed stands on its line)
    TX.speed2 = { text: mph ? Fm.speed(num(t.speed) ? t.speed / 1.609344 : null, get('speedCal')) : '', color: value };
    TX.unit2 = { text: mph ? 'mph' : '', color: unit };
    TX.off = { text: hasRpm && input.rpm < 1 && !tri && !doorView ? 'OFF' : '', color: label };      // the triangle takes OFF's place
    // left: tyres (pressure over temperature per corner; amber well under the car's own target) or two readouts
    TX.tyreBar = { text: tyres ? 'bar' : '', color: label };
    TX.tyreDeg = { text: tyres ? '\u00b0C' : '', color: label };
    const tp = t.tyreP || {}, tt = t.tyreT || {}, tg = t.tyreTarget || {};
    D.CORNERS.forEach((c) => {
        const pv = Fm.bar(tp[c]), low = num(tp[c]) && num(tg[c]) && tp[c] < tg[c] - 0.3;
        TX['p' + c] = { text: tyres ? pv : '', color: low ? accent : valueCol(pv) };
        const tv = Fm.temp(tt[c]);
        TX['t' + c] = { text: tyres ? tv : '', color: tv === Fm.DASH ? dim : rgba(pal.value, bright * 0.86) };
        // with LIM ASSIST's window open between them, the two columns stand a little further apart
        const col = TY.cols[D.CORNERS.indexOf(c) % 2];
        X_['p' + c] = X_['t' + c] = col + (lim ? (col < TY.divider[0] + (TY.divider[1] - TY.divider[0]) / 2 ? -TY.limShift : TY.limShift) : 0);
    });
    TX.podC = { text: pod ? '\u00b0C' : '', color: label };
    TX.pod70 = { text: pod ? '70' : '', color: value };
    TX.pod100 = { text: pod ? '100' : '', color: value };
    TX.pod130 = { text: pod ? '130' : '', color: value };
    TX.podBar = { text: pod ? 'bar' : '', color: label };
    TX.pod00 = { text: pod ? '0.0' : '', color: value };
    TX.pod10 = { text: pod ? '1.0' : '', color: value };
    TX.pod20 = { text: pod ? '2.0' : '', color: value };
    // right: the odometer, then the BC page (or two readouts with the BC off)
    const bcSoft = rgba(pal.value, bright * 0.86);
    const odo = Fm.int(t.odoKm);
    TX.odoLabel = { text: 'Totale', color: label };
    TX.odoValue = { text: odo, color: odo === Fm.DASH ? dim : bcSoft };
    TX.odoUnit = { text: 'km', color: unit };
    X_.odoValue = Math.round(BCP.odo.x + F.width(F.lbl, 'Totale', 15, 0.2) + 12);
    X_.odoUnit = Math.round(X_.odoValue + F.width(F.lbl, odo, 21, 0.2) + 7);
    const indivPage = bcMode === 'mtrack' && input.bc && input.bc.page === 'indiv';
    const bcRows = (ids) => ids.forEach((id, i) => {
        const rd = readout(id), p = 'r' + (i + 1), v = rd.value(t);
        TX[p + 'Label'] = { text: indivPage ? '' : (rd.short || ''), color: label };
        TX[p + 'Value'] = { text: v, color: v === Fm.DASH ? dim : bcSoft };
        TX[p + 'Unit'] = { text: rd.unit, color: unit };
        X_[p + 'Unit'] = Math.round(BCP.valueX + F.width(F.lbl, v, 22, 0.2) + 7);
    });
    if (bcMode === 'mtrack' && input.bc && input.bc.page && PAGES[input.bc.page]) {
        const pg = PAGES[input.bc.page];
        TX.title1 = { text: pg.title, color: label };
        TX.title2 = { text: pg.sub || '', color: bcSoft };
        bcRows(pg.rows);
    } else {
        TX.title1 = { text: '', color: label };
        TX.title2 = { text: '', color: label };
        bcRows([get('rightTop') || 'consumption', get('rightBottom') || 'avgSpeed']);
    }
    // A 320d reports drive mode and transmission, but no individual M chassis settings.
    // Use real temperatures and tank data for the remaining rows. Missing signals stay blanked.
    const mode = input.mode, level = STACK[mode] || 0;
    const gear = t.stage === 'D' ? (t.program || 'D') : t.stage;
    const trans = { D: 'DRIVE', S: 'SPORT', M: 'MANUAL', P: 'PARK', R: 'REVERSE', N: 'NEUTRAL' };
    const rows = [mode === 'sportplus' ? 'SPORT PLUS' : mode === 'comfortplus' ? 'COMFORT PLUS' : M.LABEL[mode] || '--',
        trans[gear] || '--', num(t.oil) ? Fm.temp(t.oil) + ' °C' : '--', num(t.fuelL) ? Fm.int(t.fuelL) + ' L' : '--'];
    const levels = [level, gear === 'D' ? 1 : gear === 'S' ? 2 : gear === 'M' ? 3 : 0,
        oilV < 0 ? 0 : 1 + Math.round(2 * oilV), fuelV < 0 ? 0 : 1 + Math.round(fuelV)];
    if (ms) {
        const choices = [
            ['EFFICIENT', 'SPORT', 'SPORT PLUS'], ['COMFORT', 'SPORT', 'SPORT PLUS'],
            ['COMFORT', 'SPORT'], ['COMFORT', 'SPORT'],
        ];
        [ms.engine, ms.dampers, ms.steering, ms.brakes].forEach((setting, i) => {
            rows[i] = choices[i][setting - 1] || '--';
            levels[i] = rows[i] === '--' ? 0 : setting;
        });
    }
    U.bg.u_mSetup = [ms ? 1 : 0];
    U.bg.u_setup = overview ? levels : [-1, 0, 0, 0];
    U.bg.u_wheels = D.CORNERS.map((c) => !num(tp[c]) || !num(tg[c]) ? 0 : tp[c] < tg[c] - 0.3 ? -1 : 1);
    SETUP_TEXTS.forEach((s, i) => {
        // a long name (SPORT INDIVIDUAL in the top line) is drawn a little smaller, on the same baseline
        TX[s.name] = { text: overview ? rows[i] : '', color: !ms && i === 3 && lowFuel ? accent : valueCol(rows[i]), scale: overview ? setupScale(i, rows[i]) : 1 };
    });
    if (overview) BC_TEXTS.forEach((s) => { TX[s.name].text = ''; });
    // the bottom row
    const stripCol = rgba(pal.value, bright * 0.92);
    const rangeV = num(t.rangeKm) ? Fm.int(t.rangeKm) : Fm.DASH, tempV = Fm.outside(t.outside);
    TX.range = { text: rangeV, color: stripCol };
    TX.rangeUnit = { text: 'km', color: unit };
    TX.clock = { text: Fm.clock(t.clock, get('clock24') !== false), color: stripCol };
    TX.period = { text: get('clock24') === false && t.clock && num(t.clock.h) && num(t.clock.m) ? (t.clock.h < 12 ? 'am' : 'pm') : '', color: unit };
    X_.period = Math.round(ST.clockX + F.width(F.lbl, TX.clock.text, ST.cap, 0.2) + 5);
    TX.temp = { text: tempV, color: stripCol };
    TX.tempUnit = { text: '\u00b0C', color: unit };
    X_.rangeUnit = Math.round(ST.rangeX + F.width(F.lbl, rangeV, ST.cap, 0.2) + 6);
    X_.tempUnit = Math.round(ST.tempX + F.width(F.lbl, tempV, ST.cap, 0.2) + 6);
    show.strip = strip;
    Object.keys(X_).forEach((k) => { X[k] = X_[k]; });
    Object.keys(X).forEach((k) => { if (TX[k]) TX[k].x = X[k]; });
    return { uniforms: U, texts: TX, show, bright };
}

module.exports = { EFFECTS, TEXTS, TEXT, STRIP_TEXTS: STRIP_TEXTS.map((t) => t.name), build, motion, cells, gearGlyphs, textRect, palette, STACK };
