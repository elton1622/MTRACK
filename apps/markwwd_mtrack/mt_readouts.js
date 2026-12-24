'use strict';
/**
 * mt_readouts.js - what a side panel or a BC page can show. Every readout is backed by a car signal; with no
 * valid value it reads "--". Pure, Node 8.
 *
 *   READOUTS[id] = { label, short, unit, value(t) -> string }   t: the telemetry snapshot (mt_telemetry.snapshot())
 *   (short: the label in the BC block's narrow column)
 */
const F = require('./mt_format');

const READOUTS = {
    oil: { short: 'OIL', label: 'OIL', unit: '°C', value: (t) => F.temp(t.oil) },
    coolant: { short: 'COOL', label: 'COOLANT', unit: '°C', value: (t) => F.temp(t.coolant) },
    outside: { short: 'OUT', label: 'OUTSIDE', unit: '°C', value: (t) => F.outside(t.outside) },
    range: { short: 'RNG', label: 'RANGE', unit: 'km', value: (t) => F.int(t.rangeKm) },
    fuelL: { short: 'FUEL', label: 'FUEL', unit: 'L', value: (t) => F.int(t.fuelL) },
    consumption: { short: 'AVG', label: 'AVG CONSUMPTION', unit: 'l/100 km', value: (t) => F.dec1(t.consumption) },
    avgSpeed: { short: 'MED', label: 'VELOCITA MEDIA', unit: 'km/h', value: (t) => F.dec1(t.avgSpeed) },
    tripKm: { short: 'DIST', label: 'DISTANZA', unit: 'km', value: (t) => F.dec1(t.tripKm) },
    tripTime: { short: 'TIME', label: 'DRIVE TIME', unit: 'h', value: (t) => F.duration(t.tripMin) },
    none: { short: '', label: '', unit: '', value: () => '' },
};
/** For the settings' choices: [id, name]. */
const CHOICES = [
    ['oil', 'Oil temperature'], ['coolant', 'Coolant temperature'], ['outside', 'Outside temperature'],
    ['range', 'Range'], ['fuelL', 'Fuel (litres)'], ['consumption', 'Average consumption'],
    ['avgSpeed', 'Average speed'], ['tripKm', 'Trip distance'], ['tripTime', 'Drive time'], ['none', 'Nothing'],
];

module.exports = { READOUTS, CHOICES };
