'use strict';
/**
 * M Track by markwwd - a cluster theme for BMW iDrive 7 (MGU + KOMBI4) in the layout of the M cluster, drawn on the
 * instrument cluster's 1920 x 720 panel through cluster-render, with its settings on the centre screen.
 *
 * The platform starts the app with the car (app.json "autostart"): background() starts the engine without any
 * screen. The app's screens run start(): the centre-screen pages (mt_page.js) over the same engine. The platform makes
 * the screens at the car's start too, so with "Start with the car" off the engine waits until they are first looked at.
 * Plain Node 8 (the car's 8.16.2). An exit here would count as a crash on the car (the platform wipes the
 * app's data after one and uninstalls it after a second), so a failed start logs and stays idle.
 */
const mgu = require('./kit/mgu');
const { Engine } = require('./mt_engine');
const { Page } = require('./mt_page');

/** The car's signals, or the emulator's feed when MTRACK_EMU_FEED is set (never on a car). */
let emuFeed = null;
function signalSource(bg) {
    if (process.env.MTRACK_EMU_FEED) return (emuFeed = emuFeed || require('./mt_emufeed').create(process.env.MTRACK_EMU_FEED, bg.log));
    return bg.signals;
}

function startEngine(bg) {
    try {
        const eng = new Engine({ log: bg.log, settings: bg.settings, signals: signalSource(bg), dataDir: bg.dataDir });
        if (emuFeed) eng.probeTargets = emuFeed.targets;
        eng.start();
        if (emuFeed) emuFeed.attach({ engine: eng, settings: bg.settings });
        process.on('exit', (code) => { try { eng.stop(!!code); } catch (e) { /* exiting anyway */ } });
        return eng;
    } catch (e) {
        bg.log.error('M Track failed to start: ' + (e && e.stack || e));
        return null;
    }
}

mgu.run({
    background(bg) {
        if (bg.settings.get('autoStart') === false) { bg.log.info('Start with the car is off: waiting to be opened'); return null; }
        return startEngine(bg);
    },
    start(ctx) {
        const wait = !ctx.background && ctx.settings.get('autoStart') === false;
        let eng = ctx.background || (wait ? null : startEngine(ctx));
        try {
            const page = new Page(ctx, eng);
            page.start();
            const ready = () => { if (emuFeed && eng) emuFeed.attach({ engine: eng, settings: ctx.settings, page }); };
            ready();
            const opened = () => {
                if (eng || !ctx.ui.isVisible('MAIN')) return;
                ctx.log.info('opened: M Track starts');
                eng = startEngine(ctx);
                page.attach(eng);
                ready();
            };
            if (wait) { ctx.ui.onVisible(opened); opened(); }
        } catch (e) {
            ctx.log.error('M Track page failed: ' + (e && e.stack || e));
        }
    },
});
