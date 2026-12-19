'use strict';
/**
 * tp_readouts.js - what a side panel or a BC page can show. Every readout is backed by a car signal; with no
 * valid value it reads "--". Pure, Node 8.
 *
 *   READOUTS[id] = { label, unit, value(t) -> string }   t: the telemetry snapshot (tp_telemetry.snapshot())
 */
const F = require('./tp_format');

const READOUTS = {
    oil: { label: 'OIL', unit: '°C', value: (t) => F.temp(t.oil) },
    coolant: { label: 'COOLANT', unit: '°C', value: (t) => F.temp(t.coolant) },
    outside: { label: 'OUTSIDE', unit: '°C', value: (t) => F.outside(t.outside) },
    range: { label: 'RANGE', unit: 'km', value: (t) => F.int(t.rangeKm) },
    fuelL: { label: 'FUEL', unit: 'L', value: (t) => F.int(t.fuelL) },
    consumption: { label: 'AVG CONSUMPTION', unit: 'l/100 km', value: (t) => F.dec1(t.consumption) },
    avgSpeed: { label: 'AVG SPEED', unit: 'km/h', value: (t) => F.int(t.avgSpeed) },
    tripKm: { label: 'DISTANCE', unit: 'km', value: (t) => F.int(t.tripKm) },
    tripTime: { label: 'DRIVE TIME', unit: 'h', value: (t) => F.duration(t.tripMin) },
    none: { label: '', unit: '', value: () => '' },
};
/** For the settings' choices: [id, name]. */
const CHOICES = [
    ['oil', 'Oil temperature'], ['coolant', 'Coolant temperature'], ['outside', 'Outside temperature'],
    ['range', 'Range'], ['fuelL', 'Fuel (litres)'], ['consumption', 'Average consumption'],
    ['avgSpeed', 'Average speed'], ['tripKm', 'Trip distance'], ['tripTime', 'Drive time'], ['none', 'Nothing'],
];

module.exports = { READOUTS, CHOICES };
