<p align="center"><img src="apps/prowebio_track_plus/icon.png" width="96" alt="Track+ icon"></p>

<h1 align="center">Track+</h1>

<p align="center"><b>An M Track-inspired digital instrument cluster for BMW iDrive 7, by Prowebio.</b><br>
An MGU Store app for the KOMBI4 live-cockpit cluster (1920 × 720), built for a G21 320d.</p>

<p align="center"><img src="screenshots/01-sport-pull.png" width="100%" alt="Track+ in SPORT during a pull in 3rd gear"></p>

> **Status: 0.1.0, ready for controlled parked testing. It has not run on a car yet.** Everything here was
> tested in the emulator with the app built as the Store builds it, on the head unit's Node 8.16.2. Read
> [docs/VERIFICATION.md](docs/VERIFICATION.md) and [docs/SAFETY.md](docs/SAFETY.md) before installing.

## What it shows

Track+ follows the layout of BMW's own M cluster, the "large bracket" view of the G80 M3 and G82 M4, traced
from photos of the real cluster ([docs/DESIGN.md](docs/DESIGN.md)) and redrawn by Track+'s own shaders:

- **Two rev brackets**, mirror images either side of the centre: a dark glass band with a bright outer contour
  that bends outward at mid-scale, ticks running in from the outer edge, the numerals on the centre's side
  (0 to 6 on the diesel scale, 0 2 4 6 8 on a petrol one), the amber and red zones glowing along the outer edge,
  and **the red pointer bar** riding the rpm with a soft trail under it. **OFF** beside the right bracket when the
  engine is off.
- **The gear** in large white figures, its shifter letter beside it, and **three setup bars** to its right (BMW
  shows its shift setting there; Track+ shows how sporty the driving mode is). A rule with brighter ends under it.
- **The speed in km/h**, with a smaller **mph** line under it as on the M cluster (it can be switched off).
- **Tyre pressures and temperatures** (bar, °C) at the upper left; a tyre well under the car's own target
  pressure turns amber. Or two readouts of your choice instead.
- **The odometer** over a hairline, then the **Track+ BC panel** (a two-line title and two values), paged with the
  car's own BC button.
- **Fuel** (lower left) and **oil temperature** (lower right) as BMW's thin dials: a silver arc, a red pointer, a
  grey sweep under it, cold (blue) and hot (red) zones on the oil dial.
- **Range, clock and outside temperature** along the bottom, BMW's gear letter left uncovered there.
- **Shift lights** across the top, dark until they light: amber to red from the outside in, all red at the shift
  point (flashing), the gear turns red.
- **The driving mode** where the M cluster has its badge, and **DEMO** whenever simulated values are shown.

<p align="center"><img src="screenshots/19-engine-off.png" width="100%" alt="Ignition on, engine off: the reference photo's state"></p>

What is not BMW's: no BMW software, artwork, logo, M badge or typeface. The figures use the open Saira typeface
(the closest open match for BMW's square M figures), every shape is Track+'s own shader. Compare it with your own
car before you rely on any detail.

| Shift point (diesel, 4,400 rpm) | Cold engine: limit from the oil temperature |
|---|---|
| ![Shift point](screenshots/02-shift-point.png) | ![Cold engine](screenshots/05-cold-engine.png) |
| **Petrol scale: 0 2 4 6 8** | **A tyre under its target pressure** |
| ![Petrol](screenshots/15-petrol-profile.png) | ![Tyre low](screenshots/20-tyre-low.png) |
| **COMFORT: BMW's own cluster, BC card back** | **What the driver sees (hood line)** |
| ![Comfort](screenshots/08-comfort-factory.png) | ![Car view](screenshots/00-car-view.png) |

Every screenshot is the real app drawing through the emulated cluster-render at the panel's native 1920 × 720.
The full scenario list is in [screenshots/REPORT.md](screenshots/REPORT.md).

## Diesel and petrol

The engine type comes from the car (`Vehicle2.statusVehiclePartType`), or you set it.

| | Diesel (default) | Petrol |
|---|---|---|
| Scale | 0-6,000 rpm | 0-8,000 rpm |
| Amber / red from | 4,200 / 5,000 | 5,500 / 6,500 |
| Shift lights | 3,000 to 4,400 | 4,200 to 6,100 |
| Cold engine | 3,000 rpm limit under 30 °C oil, rising to the redline at 80 °C | 4,000 under 30 °C, redline at 90 °C |

Every value is adjustable on the RPM and Shift lights pages. The diesel numbers are typical B47 values: match them
to your own tachometer. The cold-engine indication appears only with a valid oil temperature.

## The BC menu

The KOMBI itself hides BMW's BC card (slot 0x200) whenever an app draws over the whole cluster, so it cannot show
next to a full theme. Track+ offers its **own BC panel**, paged by the BC button (default), or a **BC peek** that
steps aside for a few seconds after a press so BMW's own card shows. Either way, the button keeps doing what it
always does: Track+ only reads it. The investigation and its limits are in [docs/BC-MENU.md](docs/BC-MENU.md).

## Driving modes

Each mode chooses Track+ or BMW's cluster. By default ECO PRO, COMFORT and ADAPTIVE show BMW's cluster; SPORT,
SPORT INDIVIDUAL and SPORT+ show Track+. **BMW display now** on the centre screen restores BMW's cluster at once,
until you resume or change mode.

## Safety in one paragraph

BMW's warning lights stay above the theme, and the KOMBI takes the theme off for its own warnings. Track+ gives
way at once to each new Check Control message, to a missing speed (1 s) or rpm (1.5 s), to renderer errors or a
quarantine, to its own errors, and to a `DISABLE` file in its data folder. It shows `--` for anything the car does
not send and never invents values. It is read-only: no coding, no diagnostics, no firmware changes. Details:
[docs/SAFETY.md](docs/SAFETY.md).

## The centre-screen app

<p align="center"><img src="screenshots/centre/home.png" width="100%" alt="Track+ Home on the centre screen"></p>

Home, Theme preview (a live miniature), Appearance, RPM, Shift lights, BC widgets, Driving modes, Diagnostics
(the decision and its reason, renderer state, every signal, a test pattern and a watchdog test for the car),
and About. Use touch, or the iDrive knob (with the optional Controller gate; every setting is also in the kit's
All settings list). Parked only: **Play demo** (a simulated diesel drive, marked DEMO) and the **test pattern**.

| RPM | BC widgets | Driving modes |
|---|---|---|
| ![RPM](screenshots/centre/rpm.png) | ![BC](screenshots/centre/bc.png) | ![Modes](screenshots/centre/modes.png) |

## Install

In the MGU Store, add the source `robertnisipeanu/idrive-apps` and install **cluster-render** (0.9.0 or newer).
Then add the source `markwwd/bmw-apps` and install **Track+**. Open it once, parked, and follow the parked test.
Update, remove and recovery are covered in [docs/INSTALL.md](docs/INSTALL.md).

## For developers

```sh
npm install && npx playwright install chromium   # Playwright, for screenshots only
npm test                                         # 62 unit and integration tests (also on Node 8.16.2)
npm run emu                                      # cluster http://localhost:8090, centre screen http://localhost:8077
npm run shots                                    # 31 scenarios with expected decisions, screenshots/
npm run build                                    # the Store's build, locally (inspection only: a placeholder SDK)
```

| Path | |
|---|---|
| [`apps/prowebio_track_plus`](apps/prowebio_track_plus) | the app: `app.json`, `main.js`, modules `tp_*.js` ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)) |
| [`emulator`](emulator) | stand-in cluster-render, simulated signals, the WebGL cluster page, scenario runner ([docs/EMULATOR.md](docs/EMULATOR.md)) |
| [`test`](test) | dependency-free tests, Node 8 and current Node |
| [`kit`](kit) | the MGU App Kit (MIT), vendored unmodified ([kit/NOTICE.md](kit/NOTICE.md)) |
| [`tools`](tools) | `bake_font.py` (glyph atlases), `make_icon.py` (the icon), font sources |
| [`docs`](docs) | research, BC menu, safety, verification, install, emulator, architecture |
| `mgu-repo.json` | how the Store builds the app (repo tree, the kit's `build.py`) |

The head unit builds the app with its own BMW SDK. No BMW code is in this repository, and nothing deploys to a
car automatically.

## Licence and credits

Track+ is MIT (`LICENSE`). It includes the MGU App Kit (MIT), the cluster-render Node client (MPL-2.0) and glyph
atlases rendered from Saira and Saira Semi Condensed (SIL OFL 1.1). It is built on the work of robertnisipeanu
(cluster-render, MGU Store), cauliflowermossgrape (MGU App Kit), bimmer-lab, pinguinooo and Hyperionism:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Track+ is unofficial. It is not made, approved or supported by BMW AG; BMW, iDrive and M are BMW's trademarks.
Its layout follows BMW's M cluster; it uses no BMW artwork, logos or fonts. Readouts are for information; always follow BMW's own warnings. Set it up
parked, and use it at your own risk.
