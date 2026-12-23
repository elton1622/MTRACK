'use strict';
/**
 * mt_modes.js - which display each driving mode gets. Pure, Node 8.
 *
 * Slots (mt_decode.driveMode): ecopro, comfort, comfortplus, sport, sportind, sportplus, adaptive. Each has a setting whose
 * value is 'mtrack' or 'factory' (BMW's own cluster); Comfort+ has 'comfort' too, the same as Comfort. Defaults (app.json):
 * Eco Pro and Comfort factory, Comfort+ as Comfort, Sport, Sport Individual and Sport+ M Track, Adaptive factory. With no
 * drive mode from the car, modeFallback.
 */

const SLOTS = ['ecopro', 'comfort', 'comfortplus', 'sport', 'sportind', 'sportplus', 'adaptive'];
const KEY = {
    ecopro: 'modeEcoPro', comfort: 'modeComfort', comfortplus: 'modeComfortPlus', sport: 'modeSport', sportind: 'modeSportInd',
    sportplus: 'modeSportPlus', adaptive: 'modeAdaptive',
};
const DEFAULT = { ecopro: 'factory', comfort: 'factory', comfortplus: 'comfort', sport: 'mtrack', sportind: 'mtrack', sportplus: 'mtrack', adaptive: 'factory' };
const LABEL = { ecopro: 'ECO PRO', comfort: 'COMFORT', comfortplus: 'COMFORT+', sport: 'SPORT', sportind: 'SPORT INDIVIDUAL', sportplus: 'SPORT+', adaptive: 'ADAPTIVE' };

const theme = (v, d) => (v === 'mtrack' || v === 'factory' ? v : d);

/**
 * The display for slot under the settings (get(key)): { theme: 'mtrack' | 'factory', why }.
 * followMode off: fixedTheme for every mode.
 */
function themeFor(slot, get) {
    if (get('followMode') === false) return { theme: theme(get('fixedTheme'), 'mtrack'), why: 'fixed' };
    if (!slot || !KEY[slot]) return { theme: theme(get('modeFallback'), 'factory'), why: 'fallback' };
    const v = get(KEY[slot]);
    if (slot === 'comfortplus' && v !== 'mtrack' && v !== 'factory') return themeFor('comfort', get);
    return { theme: theme(v, DEFAULT[slot]), why: 'mode' };
}

module.exports = { SLOTS, KEY, DEFAULT, LABEL, themeFor };
