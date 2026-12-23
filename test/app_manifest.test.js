'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'apps', 'markwwd_mtrack');
const app = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
const repo = JSON.parse(fs.readFileSync(path.join(ROOT, 'mgu-repo.json'), 'utf8'));
const { SUBSCRIPTIONS } = require(path.join(APP, 'mt_signals'));

/* Flags other installed apps use for these fields (a wrong 'r' makes the head unit refuse the install). */
const PROVEN = {
    statusCarSpeed2: 'rs', statusVehiclePartType: 'rs', statusEngineSpeed2: 'rs', statusEngineTemperature: 'rs', statusGearboxDrive: 's',
    DataPowerTrain2: 's', statusFESVehicleDynamicSwitchHMI: 'rs', basicList: 'rs', newCCMessage: 'rs', statusRangeTankStatus: 'rs',
    statusBordcomputerAverage: 'rs', statusBordcomputerTravelData: 'rs', statusShowTimeDate: 'rs', statusKombiSelection: 'rs',
    ExteriorTemperature: 's', IndicatorSteeringColumn: 's', statusDayNightChangeOver: 'rs', dataDisplayGearbox: 's',
    // TPMS: as cluster_themes (bimmer-lab) and Cockpit+ declare them; read through the getter (polled)
    statusTyrePressure: 'rs', statusTyreTemperature: 'rs', statusTargetTyrePressure: 'rs',
};
// the Check Control messages' names and the door switches: the G21 installed with them (0.3.7's build tried them there)
Object.assign(PROVEN, { ccList: 'rs', CentralLockingSystemAndPanelStatus: 's' });
// app.json "signalsToTry": not yet seen to install on a car. The build on the head unit adds each only when BMW's own
// interface generator takes it (tools/build_app.py); "signals" itself holds only what a car installed with. None now.
const TO_TRY = {};

function jsFiles() { return fs.readdirSync(APP).filter((f) => /^(mt_.*|main)\.js$/.test(f) && !/^mt_font_/.test(f)); }

module.exports = {
    'identity: id, version, logging id, vendor'() {
        assert.strictEqual(app.id, 'markwwd_mtrack');
        assert.strictEqual(app.title, 'M Track');
        assert.strictEqual(app.version, '0.5.5');
        assert.ok(/^[A-Z0-9]{4}$/.test(app.loggingId));
        assert.strictEqual(app.vendor, 'markwwd');
        assert.strictEqual(app.autostart, true);
    },
    'signals in app.json are exactly what mt_signals subscribes, with proven flags'() {
        const fromCode = {};
        SUBSCRIPTIONS.forEach((s) => { fromCode[s[0]] = s[2].slice().sort(); });
        const fromApp = {};
        [app.signals, app.signalsToTry].forEach((part) => Object.keys(part).forEach((i) => {
            fromApp[i] = (fromApp[i] || []).concat(Object.keys(part[i]).filter((f) => f[0] !== '_')).sort();
        }));
        assert.deepStrictEqual(fromApp, fromCode);
        Object.keys(app.signalsToTry).forEach((i) => Object.keys(app.signalsToTry[i]).filter((f) => f[0] !== '_').forEach((f) => {
            assert.strictEqual(app.signalsToTry[i][f], TO_TRY[f], f + ': to try, read-only');
            assert.ok(!PROVEN[f] && !(app.signals[i] && app.signals[i][f]), f + ' is not in "signals" until a car installed with it');
        }));
        Object.keys(app.signals).forEach((i) => assert.ok(!('_unproven' in app.signals[i]), i));
        Object.keys(app.signals).forEach((i) => Object.keys(app.signals[i]).filter((f) => f[0] !== '_').forEach((f) => {
            assert.ok(PROVEN[f], 'no proven flag for ' + f);
            assert.strictEqual(app.signals[i][f], PROVEN[f], f);
            assert.ok(app.signals[i][f].indexOf('w') < 0, 'M Track never writes: ' + f);
        }));
    },
    'settings: unique keys, defaults valid for their type'() {
        const seen = {};
        app.settings.forEach((s) => {
            assert.ok(!seen[s.key], 'duplicate ' + s.key); seen[s.key] = true;
            if (s.type === 'choice') assert.ok(s.options.some((o) => o[0] === s.default), s.key);
            else if (s.type === 'number') assert.ok(s.steps.indexOf(s.default) >= 0, s.key);
            else assert.strictEqual(typeof s.default, 'boolean', s.key);
        });
    },
    'every setting the code reads is declared'() {
        const keys = {};
        app.settings.forEach((s) => { keys[s.key] = true; });
        const used = {};
        jsFiles().forEach((f) => {
            const src = fs.readFileSync(path.join(APP, f), 'utf8');
            const re = /(.{0,6})\bget\('([a-zA-Z0-9_]+)'\)/g;
            let m;
            while ((m = re.exec(src))) if (!/(\bt|tele|live)\.$/.test(m[1])) used[m[2]] = f;
        });
        // bcPage_<id> is built from the page list
        Object.keys(used).forEach((k) => assert.ok(keys[k], 'setting ' + k + ' (read in ' + used[k] + ') is not in app.json'));
        ['bcPage_trip', 'bcPage_range', 'bcPage_dist', 'bcPage_temps'].forEach((k) => assert.ok(keys[k], k));
    },
    'driving-mode defaults are the specified ones'() {
        const d = {};
        app.settings.forEach((s) => { d[s.key] = s.default; });
        assert.strictEqual(d.modeEcoPro, 'factory');
        assert.strictEqual(d.modeComfort, 'factory');
        assert.strictEqual(d.modeComfortPlus, 'comfort');
        assert.strictEqual(d.modeSport, 'mtrack');
        assert.strictEqual(d.modeSportPlus, 'mtrack');
        assert.strictEqual(d.enabled, true);
        assert.strictEqual(d.bcMode, 'mtrack');
    },
    'mgu-repo.json lists the app with its build and requirements'() {
        assert.strictEqual(repo.schema, 1);
        const c = repo.components.find((x) => x.id === 'markwwd_mtrack');
        assert.ok(c, 'component listed');
        assert.strictEqual(c.kind, 'app');
        assert.strictEqual(c.path, 'apps/markwwd_mtrack');
        assert.deepStrictEqual(c.mguHmi, ['ID7']);
        assert.ok(c.requires && c.requires['cluster-render'], 'requires cluster-render');
        // the Store runs M Track's own entry, which runs the kit's build (and the kit's folders are what it reads)
        assert.strictEqual(c.build.python, 'tools/build_app.py');
        const entry = fs.readFileSync(path.join(ROOT, c.build.python), 'utf8');
        assert.ok(/kit', 'tools', 'build\.py'/.test(entry), 'runs the kit\'s build');
        assert.ok(c.build.shared.indexOf('kit/tools') >= 0);
        // the app itself declares none of the car's speed-limit signals: the build finds them on the unit
        assert.deepStrictEqual(require(path.join(APP, 'mt_probe_targets.js')), []);
        assert.strictEqual(c.build.output, 'dist/{id}@{version}.tgz');
        c.build.shared.forEach((p) => assert.ok(fs.existsSync(path.join(ROOT, p)), p));
        assert.ok(fs.existsSync(path.join(ROOT, c.path, 'icon.png')));
    },
    'the icon is a 140 x 140 PNG under 128 KiB'() {
        const b = fs.readFileSync(path.join(APP, 'icon.png'));
        assert.strictEqual(b.toString('latin1', 1, 4), 'PNG');
        assert.strictEqual(b.readUInt32BE(16), 140);
        assert.strictEqual(b.readUInt32BE(20), 140);
        assert.ok(b.length < 128 * 1024);
    },
    'app code is Node 8 syntax: every file compiles on this Node (run on 8.16.2: the car), and no ?., ?? or optional catch'() {
        const vm = require('vm');
        jsFiles().forEach((f) => {
            const raw = fs.readFileSync(path.join(APP, f), 'utf8');
            // compiled, not run: also the files the tests never load (main.js, mt_page.js, mt_preview.js, mt_emufeed.js)
            assert.doesNotThrow(() => new vm.Script('(function (exports, require, module, __filename, __dirname) {' + raw + '\n})', { filename: f }), f);
            const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
            assert.ok(!/\?\.[a-zA-Z_(\[]/.test(src), f + ': optional chaining');
            assert.ok(!/\?\?/.test(src), f + ': nullish coalescing');
            assert.ok(!/catch\s*\{/.test(src), f + ': optional catch binding');
        });
    },
    'the emulator feed is only loaded behind its environment variable'() {
        const main = fs.readFileSync(path.join(APP, 'main.js'), 'utf8');
        assert.ok(/if \(process\.env\.MTRACK_EMU_FEED\) return/.test(main));
        jsFiles().filter((f) => f !== 'main.js').forEach((f) => assert.ok(fs.readFileSync(path.join(APP, f), 'utf8').indexOf("require('./mt_emufeed')") < 0, f));
    },
};
