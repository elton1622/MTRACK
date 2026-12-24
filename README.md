<p align="center"><img src="apps/markwwd_mtrack/icon.png" width="96" alt="M Track icon"></p>

<h1 align="center">M Track</h1>

<p align="center"><b>A digital instrument cluster for BMW iDrive 7 in the layout of the M cluster, by markwwd.</b><br>
An MGU Store app for the KOMBI4 live-cockpit cluster (1920 × 720), built for a G21 320d.</p>

<p align="center"><img src="screenshots/01-sport-pull.png" width="100%" alt="M Track in SPORT during a pull in 3rd gear"></p>

> **Development build for bench testing.** The TRACK revision has been rendered on Mesa with simulated values. It still needs verification on a parked car. Read [docs/VERIFICATION.md](docs/VERIFICATION.md) and [docs/SAFETY.md](docs/SAFETY.md) before installation.

## What it shows

M Track follows the layout of BMW's own M cluster, the "large bracket" view of the G80 M3 and G82 M4, traced
from photos of the real cluster ([docs/DESIGN.md](docs/DESIGN.md)) and redrawn by M Track's own shaders:

- **Two rev brackets**, mirror images either side of the centre: a dark glass band with a bright outer contour
  that bends outward at mid-scale, ticks running in from the outer edge, the numerals on the centre's side
  (0 to 6 on the diesel scale, 0 2 4 6 8 on a petrol one), the amber and red zones glowing along the outer edge,
  and **the red pointer bar** riding the rpm with a metallic sweep below and red grid above. **OFF** beside the right bracket when the
  engine is off.
- **The gear** in large white figures, its shifter letter beside it, and **three setup bars** to its right (BMW
  shows its shift setting there; M Track shows how sporty the driving mode is). A rule with brighter ends under it.
- **The speed in km/h**, with an optional smaller **mph** line. Set Second speed line to Off for the single-speed layout.
- **Tyre pressures and temperatures** (bar, °C) at the upper left; a tyre well under the car's own target
  pressure turns amber. Or two readouts of your choice instead.
- **Drive overview** shows drive mode, transmission, oil temperature and fuel on the G21. Press BC to see the trip average. Disable the overview in BC widgets to start on trip average.
- **The odometer** over a hairline, then the **M Track BC panel** (a two-line title and two values), paged with the
  car's own BC button.
- The **fuel gauge** (lower left) and **engine oil temperature gauge** (lower right) follow the G21's own dials: one
  slim white line with coloured ends, an orange-red needle in the dial's perspective and a grey fill. The oil scale runs from about 50 to 150 °C
  and says `COLD` below 70 °C. The fuel pump turns amber in reserve. A missing reading hides the needle.
- **LIM ASSIST** left of the tyre pressures, the limiter's set speed under it: white in standby,
  [green while it limits](screenshots/25-lim-assist.png).
- **The active cruise control** in the tyre pressures' place while it is on: the car ahead and the distance you have set.
- **Range, clock and outside temperature** along the bottom, BMW's gear letter left uncovered there.
- **Shift lights** across the top, dark until they light, with a soft halo: amber to red from the outside in, all red at the shift
  point (flashing), the gear turns red.
- **The driving mode** in the M Track bottom strip, and **DEMO** whenever simulated values are shown.
- **The car's own badge** above the gear: M Track draws no badge; it leaves a window open where the car draws its own
  (on a G21 with the M Sport cluster, its M mark), as it does for BMW's gear letter. Position and on/off in Appearance.
- **BMW's AUTO H and parking brake** at the top right, through a second window: the car's own indicators.
- **BMW's lane symbol** at the top left, [through a window of its own](screenshots/36-lane-symbol.png).

### Speed limit sign

![M Track's own speed-limit sign, under the tyre block](screenshots/30-speed-limit.png)

With **Appearance → Speed limit sign** on, supported km/h signs appear on the lower edge of the left panel, centred
under the tyre pressures. The screenshots use a simulated signal, in the G21's own format. BMW's original sign stays
[in its own position](screenshots/31-speed-limit-bmw.png) for anything but a plain limit, and until the car sends one. The G21 does send it:
M Track's own sign showed there on the road. When a new limit is read, the old sign goes and the new one opens with a short glow.

### LIM ASSIST

M Track draws its own LIM ASSIST symbol beside the tyre pressures, with the speed the limiter is set to under it. On the
G21 it follows the cluster's own display data, which names BMW's symbol, its colour and the set speed: green while the
limiter is on, white while it stands by, nothing when it is off. **Diagnostics → Car signals → Limiter** shows what the car
sends. **Appearance → BMW's own LIM ASSIST** can open a window onto BMW's symbol
[in the middle of the tyre block](screenshots/32-lim-assist-bmw.png) for a car that does not say the state.

### Active cruise control

![The active cruise control in the tyre pressures' place, with a car ahead](screenshots/38-cruise-control.png)

While the active cruise control is on, its picture takes the place of the tyre pressures (or of the two readouts), and they
are back when it is off. The car shows while one is ahead ([without one](screenshots/39-cruise-control-free.png) the distance stands
alone), each bar is one step of the distance set, and BMW's symbol stands beside it with the set speed. Green while it holds the speed,
white while it does not. The car comes nearer when one is found, and a light runs up the glowing bars now and then. When BMW warns about the
car ahead, M Track gives way to BMW's own display at once.
**Appearance → Cruise control in the tyres' place** has *On, with motion*, *On, still* and *Off*. It shows on the G21, with the car ahead, two steps and
the set speed; white and other steps have not been seen there yet. **Diagnostics → Car signals → Limiter** keeps what the car sent.

### Door notice

![BMW's own car and bar while a door is open](screenshots/26-door-open.png)

When a door opens, BMW's own picture of the car shows in the middle, with BMW's own bar "Door open." under it (the
screenshots use the emulator's stand-ins for both). BMW takes its car away after a while, so after 8 s, before BMW's map can
show there, [M Track's gear and speed are back](screenshots/29-door-open-long.png) and BMW's bar stays under them: its seat-belt
overview, or ["Door open."](screenshots/34-door-open-long-message.png).
**Diagnostics → BMW's car picture stays** sets the time. Above 5 km/h BMW's whole display takes over.

**Diagnostics → While a door is open** can show [M Track's bar](screenshots/33-door-open-mtrack-bar.png) in place of BMW's,
until everything is closed, BMW's whole display, or [M Track's bar alone](screenshots/28-door-open-bar.png).

### Cold weather

![BMW's own bar with its warning at 3 °C or colder](screenshots/41-cold-warning.png)

At 3 °C and below BMW's display warns in its bar under the speed. M Track lets BMW's own bar show there, as with an open door (the screenshot uses the
emulator's stand-in for it), for 20 s: when it gets that cold on the way, or when a drive starts that cold. **Diagnostics → BMW's cold warning stays** sets the time.

### BMW's own lists

The station list that the steering wheel's roller opens has the same place on the cluster as M Track, and the cluster shows
only one of the two. M Track goes for as long as the list is open and is back within about a second after it has closed.

### Engine off, in P

![Ignition on, engine off](screenshots/19-engine-off.png)

The state of the M3 reference photo: both pointers at 0, OFF beside the right bracket. The [offline fixture](test/track_reference.js)
for the 2021 M3 Competition photo (individual engine, damper, steering and brake settings) is used by the tests only;
the G21 uses its own RPM profile, selector, drive mode and telemetry. The grey "CAR BADGE" box is the emulator's
stand-in for the car's own badge, seen through M Track's window.

### G21 BC page

![G21 with a BC page](screenshots/06-bc-page-range.png)

These frames are the app itself drawing through the emulated cluster-render at 1920 × 720, with simulated inputs; every scenario is in [screenshots/REPORT.md](screenshots/REPORT.md).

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
next to a full theme. M Track offers its **own BC panel**, paged by the BC button (default), or a **BC peek** that
steps aside for a few seconds after a press so BMW's own card shows. Either way, the button keeps doing what it
always does: M Track only reads it. The investigation and its limits are in [docs/BC-MENU.md](docs/BC-MENU.md).

## Driving modes

Each mode chooses M Track or BMW's cluster. By default ECO PRO, COMFORT and ADAPTIVE show BMW's cluster; SPORT,
SPORT INDIVIDUAL and SPORT+ show M Track. COMFORT+ follows COMFORT unless it is given a choice of its own. **BMW display now** on the centre screen restores BMW's cluster at once,
until you resume or change mode.

## Safety in one paragraph

BMW's warning lights stay above the theme, and the KOMBI takes the theme off for its own warnings. M Track gives
way at once to each new Check Control message, to a missing speed (1 s) or rpm (1.5 s), to renderer errors or a
quarantine, to its own errors, and to a `DISABLE` file in its data folder. It shows `--` for anything the car does
not send and never invents values. It is read-only: no coding, no diagnostics, no firmware changes. Details:
[docs/SAFETY.md](docs/SAFETY.md).

## The centre-screen app

<p align="center"><img src="screenshots/centre/home.png" width="100%" alt="M Track Home on the centre screen"></p>

Home, Theme preview (a live miniature), Appearance, RPM, Shift lights, BC widgets, Driving modes, Diagnostics
(the decision and its reason, renderer state, every signal, a test pattern and a watchdog test for the car),
and About. Use touch, or the iDrive knob (with the optional Controller gate; every setting is also in the kit's
own list, **SETTINGS** at the top). Parked only: **Play demo** (a simulated diesel drive, marked DEMO) and the **test pattern**.

| RPM | BC widgets | Driving modes |
|---|---|---|
| ![RPM](screenshots/centre/rpm.png) | ![BC](screenshots/centre/bc.png) | ![Modes](screenshots/centre/modes.png) |

## Install

In the MGU Store, add the source `robertnisipeanu/idrive-apps` and install **cluster-render** (0.9.0 or newer).
Then add the source `markwwd/bmw-apps` on its branch **`main`** (where every update goes) and install **M Track**. Open it once, parked, and follow the parked test.
Update, remove and recovery are covered in [docs/INSTALL.md](docs/INSTALL.md).

## For developers

```sh
npm install && npx playwright install chromium   # Playwright, for screenshots only
npm test                                         # 212 unit and integration tests (also on Node 8.16.2)
npm run emu                                      # cluster http://localhost:8090, centre screen http://localhost:8077
npm run shots                                    # 71 scenarios: the decision and what is drawn, screenshots/
npm run build                                    # the Store's build, locally (inspection only: a placeholder SDK)
```

| Path | |
|---|---|
| [`apps/markwwd_mtrack`](apps/markwwd_mtrack) | the app: `app.json`, `main.js`, modules `mt_*.js` ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)) |
| [`emulator`](emulator) | stand-in cluster-render, simulated signals, the WebGL cluster page, scenario runner ([docs/EMULATOR.md](docs/EMULATOR.md)) |
| [`test`](test) | dependency-free tests, Node 8 and current Node |
| [`kit`](kit) | the MGU App Kit (MIT), vendored unmodified ([kit/NOTICE.md](kit/NOTICE.md)) |
| [`tools`](tools) | `build_app.py` (the Store's build entry), `bake_font.py` (glyph atlases), `make_icon.py` (the icon), font sources |
| [`docs`](docs) | research, BC menu, safety, verification, install, emulator, architecture |
| `mgu-repo.json` | how the Store builds the app (repo tree, `tools/build_app.py`, which settles the car's signals on the head unit and runs the kit's `build.py`) |

The head unit builds the app with its own BMW SDK. No BMW code is in this repository, and nothing deploys to a
car automatically.

## Licence and credits

M Track is MIT (`LICENSE`). It includes the MGU App Kit (MIT), the cluster-render Node client (MPL-2.0) and glyph
atlases rendered from Saira and Saira Semi Condensed (SIL OFL 1.1). It is built on the work of robertnisipeanu
(cluster-render, MGU Store), cauliflowermossgrape (MGU App Kit), bimmer-lab, pinguinooo and Hyperionism:
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

M Track is unofficial and has no affiliation with BMW AG. BMW, iDrive, M and M3 are BMW trademarks. M Track draws no badge: the one above the gear is the car's own, seen through a window. Always follow the car's own warnings and set up the app while parked.
