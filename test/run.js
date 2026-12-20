'use strict';
/**
 * The test runner: no dependencies, runs on Node 8.16.2 (the car's) and on current Node.
 *
 *   node test/run.js                 every test/*.test.js
 *   node test/run.js guard bc        only the files whose names contain one of the words
 *
 * A test file exports { 'name': fn, ... }; fn may return a promise. assert is Node's.
 */
const fs = require('fs');
const path = require('path');

const filters = process.argv.slice(2);
const files = fs.readdirSync(__dirname).filter((f) => /\.test\.js$/.test(f))
    .filter((f) => !filters.length || filters.some((w) => f.indexOf(w) >= 0)).sort();

let pass = 0, fail = 0;
const failures = [];

async function main() {
    for (const f of files) {
        const tests = require(path.join(__dirname, f));
        for (const name of Object.keys(tests)) {
            try {
                await tests[name]();
                pass++;
            } catch (e) {
                fail++;
                failures.push(f + ' > ' + name + '\n    ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n    '));
            }
        }
    }
    failures.forEach((x) => console.log('FAIL ' + x));
    console.log((fail ? 'FAILED' : 'ok') + ': ' + pass + ' passed, ' + fail + ' failed (' + files.length + ' files, node ' + process.version + ')');
    process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
