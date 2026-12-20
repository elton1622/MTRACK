'use strict';
/**
 * tp_modes.js - which display each driving mode gets. Pure, Node 8.
 *
 * Slots (tp_decode.driveMode): ecopro, comfort, sport, sportind, sportplus, adaptive. Each has a setting whose
 * value is 'trackplus' or 'factory' (BMW's own cluster). Defaults (app.json): Eco Pro and Comfort factory,
 * Sport, Sport Individual and Sport+ M Track, Adaptive factory. With no drive mode from the car, modeFallback.
 */

const SLOTS = ['ecopro', 'comfort', 'sport', 'sportind', 'sportplus', 'adaptive'];
const KEY = {
    ecopro: 'modeEcoPro', comfort: 'modeComfort', sport: 'modeSport', sportind: 'modeSportInd',
    sportplus: 'modeSportPlus', adaptive: 'modeAdaptive',
};
const DEFAULT = { ecopro: 'factory', comfort: 'factory', sport: 'trackplus', sportind: 'trackplus', sportplus: 'trackplus', adaptive: 'factory' };
const LABEL = { ecopro: 'ECO PRO', comfort: 'COMFORT', sport: 'SPORT', sportind: 'SPORT INDIVIDUAL', sportplus: 'SPORT+', adaptive: 'ADAPTIVE' };

const theme = (v, d) => (v === 'trackplus' || v === 'factory' ? v : d);

/**
 * The display for slot under the settings (get(key)): { theme: 'trackplus' | 'factory', why }.
 * followMode off: fixedTheme for every mode.
 */
function themeFor(slot, get) {
    if (get('followMode') === false) return { theme: theme(get('fixedTheme'), 'trackplus'), why: 'fixed' };
    if (!slot || !KEY[slot]) return { theme: theme(get('modeFallback'), 'factory'), why: 'fallback' };
    return { theme: theme(get(KEY[slot]), DEFAULT[slot]), why: 'mode' };
}

module.exports = { SLOTS, KEY, DEFAULT, LABEL, themeFor };
