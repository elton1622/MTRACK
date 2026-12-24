# M Track (`markwwd_mtrack`) 0.6.0

<img src="icon.png" width="72" align="left" alt="M Track icon">

A digital cluster for BMW iDrive 7 (MGU, KOMBI4) in the layout of the M cluster, by markwwd. It draws on the instrument
cluster's whole 1920 × 720 panel through **cluster-render**, with its settings on the centre screen.

0.1.3, 0.1.4, 0.3.0 and 0.3.1 ran on a G21; 0.3.2 did not install there (BMW's app manager refused its added
signals). 0.3.7 and later, which try each signal first, installed and show, the speed-limit sign and the open doors
included (0.5.0 too), and in 0.5.5 the cruise control in the tyre pressures' place; BMW's own bar staying while a door is open (0.5.1 too); its seat-belt bar's whole line, the return after BMW's station list (0.5.2), COMFORT+ and the start without BMW's sign (0.5.3), BMW's lane symbol and S beside the gear (0.5.4), the longer watchdog (0.5.5), the cruise control's motion (0.5.6), the shift lights' halo (0.5.7), the knob in the pages' lists (0.5.8), the calmer rev pointers, the sign's motion (0.5.9), BMW's own bar at 3 °C (0.6.0), the messages and a white LIM ASSIST are still to be seen on the car. Do the parked test in
[docs/VERIFICATION.md](../../docs/VERIFICATION.md) first.

## Requirements

- iDrive 7 (MGU) with the live-cockpit cluster; built for a G21 320d (diesel), works for petrol engines too.
- cluster-render 0.9.0 or newer (Store source `robertnisipeanu/idrive-apps`).
- The kit's GPU renderer `idrive7-renderd` (installed by the Store with M Track). Optional: the Controller gate
  `mgu-inputgate` for the iDrive knob on M Track's own pages.

## Pages

| Page | |
|---|---|
| Home | what the cluster shows now and why; M Track ON/OFF; BMW display now / Resume; Play demo (parked); live preview |
| Theme preview | a larger live preview; demo; test pattern; BC page |
| Appearance | colours (Track, Silver, Amber), brightness, night dimming, black level, rev bracket fill, the rev pointers (calm or quick, 30 or 60 frames a second), scale numerals, driving mode in the bottom row, mph line, speed calibration, bottom row (M Track or BMW's), BMW gear letter position, the car's own badge and its window's position, BMW's AUTO H, speed limit sign and LIM ASSIST, the cruise control's picture, 24-hour clock, tank size |
| RPM | engine (auto / diesel / petrol), scale maximum, redline, amber band, cold-engine indication, cold limit, warm temperature |
| Shift lights | on/off, first light, shift point, flash, gear flash, colours, light-up lead |
| BC widgets | BC button (M Track panel / BMW's BC peek / off), peek time, pages, left block (tyres or two readouts), readouts; the BC signal's status |
| Driving modes | follow the driving mode; ECO PRO, COMFORT, COMFORT+, SPORT, SPORT INDIVIDUAL, SPORT+, ADAPTIVE; no-signal fallback |
| Diagnostics | the decision, the renderer, every signal, start with the car (off: when you open it), what shows while a door is open, how long BMW's cold warning stays, Check Control rule, speed timeout, watchdog, instant switching; test pattern, BMW display now, watchdog test |
| About | version, safety, credits |

## Files

See [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md). `NOTICE` lists the third-party parts that ship in the
package. `mt_emufeed.js` is the emulator's signal feed: it ships, but loads only when `MTRACK_EMU_FEED` is set,
which never happens on a car.
