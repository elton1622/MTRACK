'use strict';
/**
 * Runs the BUILT app (dist/prowebio_track_plus, made by kit/tools/build.py - the same build the Store runs on the
 * head unit) inside the MGU App Kit's stub head unit (kit/tools/hu-stub.js, live mode), without the centre-screen
 * emulator. Works on Node 8.16.2 (the car's) and current Node. Started by emulator/server.js --no-centre:
 *
 *   node emulator/run_app.js <dist/prowebio_track_plus> <data dir>
 *
 * The app reaches the emulator through TRACKPLUS_CR_SOCKET (the stand-in cluster-render) and TRACKPLUS_EMU_FEED
 * (simulated signals), which server.js sets. The centre screen's frames go nowhere here (software path).
 */
const fs = require('fs');
const path = require('path');

const stage = path.resolve(process.argv[2] || ''), dataDir = path.resolve(process.argv[3] || '');
if (!process.argv[3]) { console.error('usage: run_app.js <dist/prowebio_track_plus> <data dir>'); process.exit(2); }
const fmt = (a) => a.map((x) => (x && x.stack) ? x.stack : (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ');
const log = {
    info: function () { console.log('[app] ' + fmt([].slice.call(arguments))); },
    warn: function () { console.log('[app] WARN ' + fmt([].slice.call(arguments))); },
    error: function () { console.error('[app] ERROR ' + fmt([].slice.call(arguments))); },
    debug: function () {},
};
// as on the car, an uncaught exception ends the app (kit/mgu.js)
process.on('uncaughtException', (e) => { log.error('uncaught (the car would exit the app here): ' + (e && e.stack || e)); process.exit(1); });
// and, as kit/mgu.js does, an unhandled rejection is logged and the app goes on
process.on('unhandledRejection', (e) => { log.error('unhandled rejection: ' + (e && e.stack || e)); });
try { fs.mkdirSync(dataDir); } catch (e) { /* there */ }
const { headUnit } = require(path.join(__dirname, '..', 'kit', 'tools', 'hu-stub.js'));
const hu = headUnit(stage, { live: true, dataDir, log, image: () => Promise.resolve(), closed: true });
log.info('app starting on node ' + process.version);
hu.start();
process.on('disconnect', () => process.exit(0));
