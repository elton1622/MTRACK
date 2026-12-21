'use strict';
/**
 * Builds the app locally exactly as the MGU Store does on the head unit (kit/tools/build.py), for inspection
 * and the emulator. The head unit supplies BMW's oap-sdk itself; here a placeholder stands in (oap-sdk/, git-
 * ignored). A package built this way contains the placeholder: never install it on a car. The Store builds
 * its own from this repository.
 *
 *   node tools/build_local.js        -> dist/markwwd_mtrack@<version>.tgz (and .mgu, and the staged tree)
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const sdk = path.join(ROOT, 'oap-sdk');
if (!fs.existsSync(path.join(sdk, 'index.js'))) {
    fs.mkdirSync(sdk, { recursive: true });
    fs.writeFileSync(path.join(sdk, 'index.js'), '// EMULATOR / LOCAL BUILD PLACEHOLDER - never shipped (the head unit supplies its own oap-sdk)\nmodule.exports = {};\n');
    fs.writeFileSync(path.join(sdk, 'package.json'), '{"name": "oap-sdk", "version": "0.0.0-placeholder", "main": "index.js"}\n');
    console.log('made a placeholder oap-sdk/ (local builds only)');
}
// the Store's own entry (mgu-repo.json): on a PC it finds no head-unit interface list and runs the kit's build as it is
const r = spawnSync('python3', [path.join(ROOT, 'tools', 'build_app.py'), 'markwwd_mtrack'], { cwd: ROOT, stdio: 'inherit' });
if (r.error) console.error('could not run python3 (the build needs Python 3): ' + r.error.message);
if (r.status === 0) console.log('local build only: it contains the placeholder SDK, do not install it on a car');
process.exit(r.status === null ? 1 : r.status);
