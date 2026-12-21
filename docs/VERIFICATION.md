# What is verified, and the parked car test

M Track 0.1.0 and 0.1.2 ran on the car: the centre screen worked, the cluster did not show (the causes, fixed in 0.1.1 and
0.1.3, are in CHANGELOG.md). 0.1.3 and 0.1.4 show on the G21 (December 20). 0.3.0 and 0.3.1 ran on the G21 (December 20 and 21). 0.3.2 did not install on the G21 (December 21): BMW's app manager refused the speed-limit signals its build added, and the Store kept 0.3.1. **0.3.3 (each signal tried against BMW's interface generator at build; an open door and Check Control messages in a message bar) 0.3.4 (that bar and M Track's own speed-limit sign as BMW's M cluster has them; the car's speed-limit signals recorded) and 0.3.5 (BMW's own door picture through windows; the signals' types listed) have not run on a car yet.** Everything below marked *emulator* was tested on a computer with the
app built exactly as the Store builds it, running on Node 8.16.2 (the head unit's version) in the MGU App Kit's
stub head unit, against a stand-in for cluster-render and simulated signals. Everything marked *car* still needs
the parked test below.

## Matrix

| Area | Emulator / tests | Needs the car |
|---|---|---|
| Package build (kit `build.py`, RHMI screens, manifest, signals) | built and parsed; flags match those other installed apps use | the Store's build on the head unit with its own oap-sdk; installation; the tile |
| Node 8 compatibility | every app file compiled and the whole app run on Node 8.16.2; 114 automated tests on 8.16.2 and 22 | — |
| cluster-render messages (assets, fonts, effect and text layers, uniforms, values, links, animations) | exact message stream checked against the protocol, layer and asset limits, field ranges, refs and frames as the real service checks them, pixel memory (about 1.35 MB of assets of 16 MB; 55 layers of 64, 56 with the test pattern) | the real service accepting every message (0.9.0+) |
| Shaders (GLSL ES 1.00) | compiled and drawn in WebGL 1; budgets inside the KOMBI marks (≤ 2 texture reads, ≤ 22 uniform vectors, small fixed loops, under 4,000 tokens) | the KOMBI's GPU compiling them, frame rate, no restarts (cluster-render's loss guard would quarantine) |
| Text layers (distance-field fonts) | laid out as the service does, drawn in WebGL | the service's own SDF text shader on the KOMBI |
| Geometry: 1920 × 720, hood line, BMW gear window, seat-belt light | every layer checked against the X3 measurements; test pattern | **the G21's real visible area** (photograph the test pattern) and where BMW's gear letter really sits |
| Telltales above the theme | stand-in drawing only | that BMW's warning lights show over M Track |
| Check Control pop-ups | M Track hides at once on a new message (15 s); `basicList` entries `{ ccmId, activeState }` as BMW's own apps read them | the signal (`CheckControlMaster.basicList`, `KombiInterface_2.newCCMessage`) on this car |
| The app installs (0.3.3) | the build's trial with a stand-in for BMW's generator: one that refuses an interface (that one is left out and named), one that takes everything or cannot run (nothing added: the manifest is the one 0.3.1 builds on the same unit, compared whole) | **that it installs**; what Diagnostics → Car signals says the trial did |
| An open door, a message's name | the door switches and `ccList` as other apps read them: the bar, the car with its doors, giving way above 5 km/h; a name's letters made plain and made to fit | that this unit's build takes `DoorsWindowsRoofMirrors` and `ccList`, their values on this car, and where BMW's own door picture is |
| KOMBI warning lock, BMW taking the panel | M Track hides and backs off | the target states the real service reports |
| Speed / rpm loss | released within 1 s / 1.5 s, at once when marked invalid; getters polled (the emulator sends them only on change) | the car's notification rate and getters |
| Driving modes (FES) | ECO PRO, COMFORT, SPORT, SPORT INDIVIDUAL, SPORT+, ADAPTIVE mapped; defaults as specified | the values a G21 320d sends for each mode |
| Diesel scale, cold-engine indication | 6,000 scale, red from 5,000, shift lights 3,000 to 4,400 | that these match your tachometer; oil temperature valid from cold |
| BC button (stalk bit 0x40, BC page signal) | press, release, long press, other bits, deduplication | that this car sends them (Cockpit+ verified them on its car) |
| BC peek | releases, comes back after its time | the delay until BMW's BC card shows (about 3 s expected) |
| M Track BC panel values | from KombiIF BC fields, dashes when missing | the values against BMW's own BC |
| Odometer (`statusRangeTankStatus.mileageKilometre`) | decoded, dashes when invalid | the value against BMW's odometer |
| Tyre pressures and temperatures (TPMS, read every 10 s) | decoded (the unit from an inflated tyre, then held; + 40 °C), amber 0.3 bar under the car's target, dashes when missing; the emulator answers only the getters | that a G21 answers the getters; the values against BMW's tyre page; how fresh they are while driving |
| The M layout (brackets, dials, blocks) | traced from photos of BMW's cluster and overlaid on them ([DESIGN.md](DESIGN.md)) | how it looks on the G21's glass next to BMW's telltales; adjust nothing on the car, report photos |
| Renderer restart, quarantine, kill file, switch-off | all release / recover as designed | — |
| Watchdog (hang fade) | value animation sent; the emulator can play it or not | whether the G21's KOMBI plays renderer animations |
| Night dimming | follows `statusDayNightChangeOver` | the signal on this car |
| Centre screen (all 9 pages, touch targets) | drawn by the kit's centre-screen emulator with its GPU renderer | the real HMI; the iDrive knob on the pages needs the Controller gate |
| Startup with the car, settings persistence | kit `autostart` and `data/settings.json` | the platform starting it |

## The parked test (do this first, parked, engine running, parking brake on)

Before you start: M Track installed with cluster-render 0.9.0 or newer, and the car parked in P. Take photos of
the cluster with a phone. Write down what Diagnostics says at each step.

1. **First start.** Open M Track from the Apps menu. Home should say *M Track is showing* in SPORT, or *BMW display
   in this driving mode* in COMFORT. If not, open Diagnostics: Decision, Renderer and Signals say why.
2. **Signals.** Diagnostics → Signals: speed `present` (0), rpm `present` (idle ~800), oil and coolant, mode,
   stage `P`. Note anything `missing`.
3. **Test pattern.** Preview → Test pattern. Photograph the whole cluster straight on. Check:
   where the glass cuts the top corners against the amber hood line (measured on an X3); whether BMW's gear
   letter sits in the red box at the bottom right; and where the seat-belt light lands. If BMW's letter is
   elsewhere, set Appearance → *BMW gear letter position* (or *Bottom row → BMW's own bottom row*) and report
   the photo.
4. **Theme in SPORT.** Press SPORT. Within about 1.5 s M Track shows. Check that the car's own badge shows whole
   in its window above the gear (the cyan box on the test pattern); if it is cut, move it with Appearance →
   *Badge window position*. With Auto Hold holding (or the parking brake on), BMW's AUTO H and (P) show whole, each in
   its top-right cyan box, with BMW's rev-counter rim between them covered. Check: the red pointers ride the revs on both brackets
   (blip the throttle gently), the gear reads P, the speed 0, fuel and oil gauges, panels, clock, outside
   temperature, range.
5. **Driving modes.** Press COMFORT: BMW's cluster within about 3 s, BMW's BC card back. ECO PRO: BMW's.
   SPORT again: M Track.
6. **Warnings.** With M Track showing, open the driver's door: BMW's door warning must show (the KOMBI locks the
   panel). Unbuckle the seat belt: the belt telltale must show over M Track.
7. **BC button.** Press the BC button on the stalk: the right panel pages (TRIP AVERAGE → RANGE → …).
   BC widgets shows the presses and the source. Set BC button → *Show BMW's BC (peek)*, press: BMW's cluster
   with its BC card for 10 s, then M Track.
8. **Restore.** Home → *BMW display now*: BMW's cluster at once. *Resume*: M Track.
9. **Demo.** Home → Play demo: the simulated drive with DEMO on the cluster. Releasing the parking brake is
   not needed: the demo stops as soon as the speed rises above 3 km/h or you leave P.
10. **Watchdog test.** With M Track showing (SPORT, parked), Diagnostics → *Watchdog test*. If the gear, speed
    and brackets fade out about half a second later (the panels within 2.5 to 3.5 s) and everything comes back after
    4 s, this KOMBI plays renderer animations and a hung app would fade out by itself. If nothing changes, it does not (as seen on a G01): note it, the theme is then
    removed only when the app ends (crash or exit closes its connection at once).
11. **Switch off.** Home → M Track OFF: BMW's cluster at once.

Only after all of this works parked, try a short drive in SPORT on an empty road, with a passenger watching
the cluster. Never change settings while driving.

## After installing 0.3.3 to 0.3.6

- **Diagnostics → Car signals**, first page: photograph the green `Build:` and `Added:` lines and every amber
  `left out:` line. They say whether BMW's interface generator could be run on this head unit and what it refused.
- **A door, parked** (M Track showing, engine running or ignition on, in P): open the driver's door. BMW's own door
  picture (the car with the red door, the bar "Door open.") should show in the middle of M Track, whole, with M
  Track's speed small above it; Diagnostics' `doors` row reads `FL`. Photograph the cluster: is the car or the bar
  cut anywhere, does anything else of BMW's show at the windows' edges? Try a rear door. If nothing shows, photograph
  Diagnostics (the `doors` row and the Car signals page).
- **G21 Touring graphic (0.3.6, parked only).** Select this view under *Diagnostics → While a door is open*.
  With the car in P and the parking brake on, check each door separately against the red panel and small icon.
  Closing the door should restore the central gear and speed. Open two doors together and check that BMW takes
  over. Check Control and a locked panel take priority. If the switch data is missing or the positions disagree,
  select *BMW's whole display* and verify the factory warning with M Track off.
- **The speed limit's type (0.3.5), parked:** *Diagnostics → Car signals → Types*, and photograph the first pages
  (the lines marked `>` first). They say how the car gives a limit; no drive is needed.
- **The speed limit (0.3.4).** Drive as usual past a few speed-limit signs. Afterwards, parked: *Diagnostics → Car
  signals → History*, and photograph every page. Each line is a change of one of the car's signals, with the time and
  the car's speed. If you remember which limits BMW's display showed, say so with the photo.
- **The sign's place (0.3.4), parked:** *Home → Demo* shows M Track's own sign on the left wing's bottom edge.
- **A Check Control message** (for example the washer fluid or a tyre pressure reset): BMW's pop-up first; when M
  Track is back, the message's name in the bar and the triangle.

## The speed-limit sign and LIM ASSIST (0.3.1)

- With a limit recognized, BMW's sign shows whole in its round window left of the left bracket's foot (the test
  pattern outlines the window in cyan). If it is cut or off-centre, photograph it.
- *Appearance → BMW's LIM ASSIST* on: the symbol in the tyre block. Photograph it with the assist on and off.
- **Diagnostics → Car signals:** with a limit shown on BMW's display, photograph every page of **Live values**
  (once more with the limiter on, and with LIM ASSIST on), then every page of **Names**. They say which signal
  carries the limit and how, which M Track needs to draw the sign and LIMIT where the M cluster has them.

## What to send back

The photos, Diagnostics' lines, and the app log `data/markwwd_mtrack.log` (the MGU Store's log tools or the
community Car Logs app collect it). They decide the next version's geometry and defaults.
