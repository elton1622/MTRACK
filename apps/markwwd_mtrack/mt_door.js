'use strict';
/**
 * mt_door.js - M Track's own door picture: the car seen from the rear left above with what stands open in red
 * (the drawing is made by tools/door_car.js, its pixels are in mt_door_art.js). Node 8.
 *
 *   D.W, D.H                 the picture's size, one pixel a panel pixel (PANELS.doorCar)
 *   D.picture(mask)          RGBA pixels (straight alpha), W * H * 4 bytes. mask: 1 front left, 2 front right,
 *                            4 rear left, 8 rear right, 16 tailgate, 32 bonnet
 */
const zlib = require('zlib');
const Art = require('./mt_door_art');

const W = Art.w, H = Art.h;
const BIT = { FL: 1, FR: 2, RL: 4, RR: 8, tail: 16, hood: 32 };
const parts = {};

/** One drawing of the file: its box and its channels one after the other (each byte was stored less the one above it). */
function part(name) {
    if (parts[name]) return parts[name];
    const a = Art[name], px = zlib.inflateSync(Buffer.from(a.data, 'base64')), n = a.w * a.h;
    if (px.length !== n * 4) throw new Error('door picture ' + name + ': ' + px.length + ' bytes, not ' + n * 4);
    for (let c = 0; c < 4; c++) for (let i = c * n + a.w; i < (c + 1) * n; i++) px[i] = (px[i] + px[i - a.w]) & 255;
    parts[name] = { x: a.x, y: a.y, w: a.w, h: a.h, px };
    return parts[name];
}

/** A drawing laid over the picture ("over", straight alpha). */
function lay(out, d) {
    const n = d.w * d.h;
    for (let y = 0, i = 0; y < d.h; y++) for (let x = 0; x < d.w; x++, i++) {
        const a = d.px[3 * n + i];
        if (!a) continue;
        const q = ((d.y + y) * W + d.x + x) * 4, b = out[q + 3];
        if (a === 255 || !b) { for (let c = 0; c < 3; c++) out[q + c] = d.px[c * n + i]; out[q + 3] = a; continue; }
        const under = b * (255 - a) / 255, sum = a + under;
        for (let c = 0; c < 3; c++) out[q + c] = Math.round((d.px[c * n + i] * a + out[q + c] * under) / sum);
        out[q + 3] = Math.round(sum);
    }
}

function picture(mask) {
    const out = Buffer.alloc(W * H * 4);
    Art.order.forEach((name) => { if (!BIT[name] || (mask & BIT[name])) lay(out, part(name)); });
    return out;
}

module.exports = { W, H, BIT, picture };
