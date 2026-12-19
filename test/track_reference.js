'use strict';
// Offline comparison frame for the 2021 G80 Competition TRACK photo linked in docs/DESIGN.md.
// Deliberately outside the app. No M setting, telltale or drive-mode override is injected into the car.
const R = require('../apps/prowebio_track_plus/tp_rpm');
function reference() {
    const settings = { rpmMax: 8000, redline: 7300, warnBand: 600, clock24: false };
    const get = (k) => settings[k];
    const pressures = { FL: 2.4, FR: 2.4, RL: 2.4, RR: 2.4 };
    const t = {
        engine: 'petrol', speed: 0, rpm: 710, gear: 1, stage: 'D', oil: 92, rangeKm: 307, fuelL: 32,
        outside: 12.5, clock: { h: 10, m: 41 }, tyreP: pressures, tyreTarget: pressures,
        tyreT: { FL: 26, FR: 28, RL: 25, RR: 26 },
    };
    return {
        t, get, sc: R.resolveScale(get, 'petrol'), rpm: t.rpm, cold: null, shift: { lit: 0, on: true },
        mode: 'sportplus', bc: { page: 'setup' }, night: false, demo: false,
        mSetup: { track: true, engine: 3, dampers: 3, steering: 2, brakes: 1, drivelogic: 3 },
    };
}
module.exports = reference;
