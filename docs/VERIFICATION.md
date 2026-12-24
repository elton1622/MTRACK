# What is verified, and the parked car test

M Track 0.1.0 and 0.1.2 ran on the car: the centre screen worked, the cluster did not show (the causes, fixed in 0.1.1 and
0.1.3, are in CHANGELOG.md). 0.1.3 and 0.1.4 show on the G21 (December 20). 0.3.0 and 0.3.1 ran on the G21 (December 20 and 21). 0.3.2 did not install on the G21 (December 21): BMW's app manager refused the speed-limit signals its build added, and the Store kept 0.3.1. **0.3.3 (each signal tried against BMW's interface generator at build; an open door and Check Control messages in a message bar) 0.3.4 (that bar and M Track's own speed-limit sign as BMW's M cluster has them; the car's speed-limit signals recorded) 0.3.5 (BMW's own door picture through windows; the signals' types listed), 0.3.6 (the door notice; the sign from the car's own limit) and 0.3.7 (fixes) were not tried one by one.** 0.3.7 installed on the G21 and shows (December 22): the build's trial ran there and took the door switches, the messages' names and 23 speed-limit signals. 0.3.8 installed too and listed the signals' types. 0.4.1 shows, with M Track's own speed-limit sign from the car's signal (December 22). 0.4.4 shows too (December 22), with the oil dial's needle and the sign; 0.4.5 or 0.4.6 listed the signal that says the limiter's state there (photographed after a drive, December 22). 0.4.7 shows (December 22), with BMW's own door picture in the middle, which goes away while the door is still open. At 60 frames a second the G21's cluster looked slower than at 30 (December 22). 0.5.0 shows (December 23): 30 frames/s with a longest wait of 38 ms, and the car's window closes in time, with M Track's gear and speed back. 0.5.1 shows (December 23): BMW's own bar stays under them, but without the bright line of its seat-belt overview; M Track goes while BMW's station list is open. **That line whole and the quicker return after the list (0.5.2), whether 0.5.0 is smoother, the messages and a white LIM ASSIST (0.4.7) are still to be seen on the car.** Everything below marked *emulator* was tested on a computer with the
app built exactly as the Store builds it, running on Node 8.16.2 (the head unit's version) in the MGU App Kit's
stub head unit, against a stand-in for cluster-render and simulated signals. Everything marked *car* still needs
the parked test below.

## Matrix

| Area | Emulator / tests | Needs the car |
|---|---|---|
| Package build (kit `build.py`, RHMI screens, manifest, signals) | built and parsed; flags match those other installed apps use | the Store's build on the head unit with its own oap-sdk; installation; the tile |
| Node 8 compatibility | every app file compiled and the whole app run on Node 8.16.2; 212 automated tests on 8.16.2 and 22 | — |
| cluster-render messages (assets, fonts, effect and text layers, uniforms, values, links, animations) | exact message stream checked against the protocol, layer and asset limits, field ranges, refs and frames as the real service checks them, pixel memory (about 1.4 MB of assets of 16 MB; 61 layers of 64, 62 with the test pattern) | the real service accepting every message (0.9.0+) |
| Shaders (GLSL ES 1.00) | compiled and drawn in WebGL 1; budgets inside the KOMBI marks (≤ 2 texture reads, ≤ 22 uniform vectors, small fixed loops, under 4,000 tokens) | the KOMBI's GPU compiling them, frame rate, no restarts (cluster-render's loss guard would quarantine) |
| Text layers (distance-field fonts) | laid out as the service does, drawn in WebGL | the service's own SDF text shader on the KOMBI |
| Geometry: 1920 × 720, hood line, BMW gear window, seat-belt light | every layer checked against the X3 measurements; test pattern | **the G21's real visible area** (photograph the test pattern) and where BMW's gear letter really sits |
| Telltales above the theme | stand-in drawing only | that BMW's warning lights show over M Track |
| Check Control pop-ups | M Track hides at once on a new message (15 s); `basicList` entries `{ ccmId, activeState }` as BMW's own apps read them | the signal (`CheckControlMaster.basicList`, `KombiInterface_2.newCCMessage`) on this car |
| The app installs (0.3.3) | the build's trial with a stand-in for BMW's generator: one that refuses an interface (that one is left out and named), one that takes everything or cannot run (nothing added: the manifest is the one 0.3.1 builds on the same unit, compared whole) | **that it installs**; what Diagnostics → Car signals says the trial did |
| An open door, a message's name | the door switches and `ccList` as other apps read them: the bar, the car with its doors, giving way above 5 km/h; BMW's picture for its time, then M Track's middle over BMW's bar until everything is closed; a name's letters made plain and made to fit | the doors' values are right on the G21 (0.4.7, December 22); **how long BMW's picture stays** |
| KOMBI warning lock, BMW taking the panel | M Track hides and backs off; BMW's list in the panel's place is never asked away, and M Track is back within 1.1 s after it | the target states and slots the real service reports |
| Speed / rpm loss | released within 1 s / 1.5 s, at once when marked invalid; getters polled (the emulator sends them only on change) | the car's notification rate and getters |
| Driving modes (FES) | ECO PRO, COMFORT, COMFORT+, SPORT, SPORT INDIVIDUAL, SPORT+, ADAPTIVE mapped; defaults as specified | the values a G21 320d sends for each mode |
| Diesel scale, cold-engine indication | 6,000 scale, red from 5,000, shift lights 3,000 to 4,400 | that these match your tachometer; oil temperature valid from cold |
| BC button (stalk bit 0x40, BC page signal) | press, release, long press, other bits, deduplication | that this car sends them (Cockpit+ verified them on its car) |
| BC peek | releases, comes back after its time | the delay until BMW's BC card shows (about 3 s expected) |
| M Track BC panel values | from KombiIF BC fields, dashes when missing | the values against BMW's own BC |
| Odometer (`statusRangeTankStatus.mileageKilometre`) | decoded, dashes when invalid | the value against BMW's odometer |
| Tyre pressures and temperatures (TPMS, read every 10 s) | decoded (the unit from an inflated tyre, then held; + 40 °C), amber 0.3 bar under the car's target, dashes when missing or not answered for 25 s; the emulator answers only the getters | that a G21 answers the getters; the values against BMW's tyre page; how fresh they are while driving |
| The M layout (brackets, dials, blocks) | traced from photos of BMW's cluster and overlaid on them ([DESIGN.md](DESIGN.md)) | how it looks on the G21's glass next to BMW's telltales; adjust nothing on the car, report photos |
| Renderer restart, quarantine, kill file, switch-off | all release / recover as designed | — |
| Watchdog (hang fade) | value animation sent; the emulator can play it or not; the app held up for 0.9 s does not make the theme fade | whether the G21's KOMBI plays renderer animations |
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
   its top-right cyan box, with BMW's rev-counter rim between them covered (the cyan box at the top left is the lane symbol's). Check: the red pointers ride the revs on both brackets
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
    and brackets fade out about one and a half seconds later (the texts within 3.5 s) and everything comes back after
    4 s, this KOMBI plays renderer animations and a hung app would fade out by itself. If nothing changes, it does not (as seen on a G01): note it, the theme is then
    removed only when the app ends (crash or exit closes its connection at once).
11. **Switch off.** Home → M Track OFF: BMW's cluster at once.

Only after all of this works parked, try a short drive in SPORT on an empty road, with a passenger watching
the cluster. Never change settings while driving.

## After installing 0.5.9

- **The warning at 3 °C (0.5.9):** with 3 °C or less outside, start a drive with M Track on: its bar with the snowflake and the temperature should show under the speed for 12 s. To make it look like
  BMW's own, a photo of BMW's bar is needed: the same start in COMFORT with BMW's display (parked, or taken by a passenger). Afterwards, parked, photograph *Diagnostics → Car signals → Display*: it says when the
  warning was due and what BMW's display showed after it. *Diagnostics → Warning at 3 °C or colder → BMW's own bar* shows BMW's bar through a window: if a
  piece of BMW's mileage stands there instead, its bar was already gone.
- **The rev pointers (0.5.9):** calm at a steady speed, and quick enough in a pull and at a gear change? *Appearance → Rev pointers → Quick* is the other choice.
- **The sign's motion (0.5.9):** when a new limit is read, the figure should grow together with its disc. If it stands still while the disc grows, or is
  missing, this KOMBI does not scale text layers: report it. *Play demo* changes the sign every 6 s.
- **The update itself (0.5.8):** how long does the Store take now? *Diagnostics → Car signals* should still say what the build added,
  as with 0.5.7, and M Track's own speed-limit sign, LIM ASSIST and the cruise control should show as before.
- **The iDrive knob (0.5.8, only with the Controller gate):** open a setting with it: the list should start at the value in use, and pushed left only the list should close.
- **The shift lights' halo (0.5.7):** parked in P, rev the engine past the first light (or *Play demo*): a soft glow around the lit ones, not too strong at night?
- **The flicker (0.5.5, 0.5.9):** one cause is gone since 0.5.9: M Track hiding for about a second after the head unit had been busy. Drive as usual with M Track on. If the cluster still flickers, note the time, and parked photograph
  *Diagnostics → Car signals → Display*, page 1 (and 2). It lists with the time when M Track stood still, hid (and why), or lost the display. Whether the
  whole theme goes or only a part of it is worth noting too. Nothing in the list at that time would mean that the cluster itself dropped a frame.
- **The cruise control (0.5.5, 0.5.6):** the car ahead, two bars, the symbol in green and the set speed showed on December 23. Still to see, a passenger
  watching: all the steps of the distance, one bar more each time; no car ahead: only the bars; cancelled but not off: white; off: the tyre pressures again.
  And the motion (0.5.6): the car gliding in and out, the light up the bars, and whether the revs stay as smooth with it (*On, still* in
  *Appearance → Cruise control in the tyres' place* if not). If anything differs from BMW's own display, photograph *Diagnostics → Car signals → Limiter*, page 1,
  when parked: its line about the cruise control says what the car last sent while it was on.
- **The lane symbol (0.5.4):** on a road with clear lane lines, with the lane assistance on, BMW's green symbol should show whole at the
  top left, with nothing of BMW's white speedometer rim beside it. If a side is cut off, photograph it with the whole cluster
  in the picture.
- **S beside the gear (0.5.4):** standing, with your foot on the brake, push the selector from D to the left. S should stand
  beside the gear in place of D, and D again when you push it back. If it stays D, photograph *Diagnostics → Signals* with the
  selector still in S: the rows `gearProg`, `gearBox` and `gearSel` say what the car sends.
- **COMFORT+ (0.5.3):** press it with M Track chosen for it (*Driving modes → COMFORT+*). The cluster should say COMFORT+. If it
  does not, photograph the line *Now:* at the foot of that page: it says what the car calls the mode.
- **The start (0.5.3):** switch the car on in a mode that shows M Track, where a limit is recognized. No red sign should show
  beside the left rev bracket; M Track's own should come under the tyre pressures after a few seconds. If a sign still shows beside the bracket,
  photograph it, and *Diagnostics → Car signals → Live values*, page 1, right after it.
- **The gear at a stop:** the number is the one the gearbox reports; on December 23 it was 2 at a standstill in D, in COMFORT.
  Look at it in SPORT too, and at the highest one on a motorway: 8 is right for this gearbox, 9 would mean that M Track counts one too
  many. *Diagnostics → Signals* has both readings of it (`gearBox`, `gearSel`).
- **The revs (0.5.0):** at 30 frames a second (*Appearance → Rev brackets' motion*), parked in P, rev the engine gently; then watch
  a pull on a drive. Do the pointers sweep evenly and keep up with the engine? Then the same at 60: still slower than 30? While M Track shows, photograph *Diagnostics* (a passenger, or parked with the engine
  running and revved): at 60, the `Revs` row should say about 60 frames/s and a longest wait under 40 ms. If it does and
  the cluster still looks slower, the KOMBI does not keep up with drawing; if not, the head unit does not keep up with sending. The row
  also says how often this car gives a new rpm, which is not known yet.
- **The dials' needles (0.4.3):** beside BMW's own (COMFORT) in one photo each, cold and warm. The fold, the foot along the
  scale and the taper as there?
- **LIM ASSIST (0.4.7):** with M Track running for half a minute, switch the limiter on during a drive: the symbol should
  show green left of the tyre pressures, with the speed you set under it, follow a change of that speed at once, and go
  when you switch the limiter off. Then parked, with the limiter standing by: BMW's own display (another theme or *BMW display now*)
  shows a white LIM ASSIST; does M Track's show white too? If either is missing, photograph pages 1 to 3 of *Diagnostics → Car signals →
  Limiter* in that very moment: they say what the car sends.
- **The oil dial (0.4.6):** one thin dark line across the grey fill, near its lower end, at every temperature.
- **Diagnostics → Car signals**: photograph the green `Build:` and `Added:` lines at the top, and any amber `left out:`
  line after the list. They say whether BMW's interface generator could be run on this head unit and what it refused.
- **BMW's station list** (0.5.2; M Track showing, a passenger or parked): open the list with the steering wheel's roller, scroll
  for more than 10 s, then leave it. The list should stay for as long as you scroll, and M Track should be back within
  about a second after it has closed. Then photograph *Diagnostics → Car signals → Display*, page 1: it says what BMW showed, in
  which slot, and for how long. With a head-up display that is switched on, BMW may show the list there instead, and M
  Track may stay.
- **A door, parked** (0.5.2; M Track showing, engine running or ignition on, in P): open the driver's door. BMW's own car
  and BMW's own bar "Door open." should show for 8 s, then M Track's gear and speed in the middle with BMW's bar still under
  them. Photograph it then, with the bar "Door open." and with the seat-belt overview: is the bright line whole, and does the map above
  "Door open." show enough to disturb? *Diagnostics → Car signals → Display* right after it says which slots changed
  meanwhile: that may tell the two bars apart. If the map flashes up
  before the 8 s are over, choose a shorter *Diagnostics → BMW's car picture stays*; if the car is still there, a longer one.
  Leave the door open for a minute: does BMW's bar stay? If it goes, photograph what is in its place. Open a second
  door: BMW's car again. Close everything: the mode is back in the bottom row.
- **The speed limit:** M Track's own sign showed 50 on the G21 (December 22). Still open: a limit with a supplementary
  sign (rain, time), which should show BMW's own sign at its place.
- **The sign's place (0.3.4), parked:** *Home → Demo* shows M Track's own sign on the left wing's bottom edge.
- **A Check Control message** (for example the washer fluid or a tyre pressure reset): BMW's pop-up first; when M
  Track is back, the message's name in the bar and the triangle.

## The speed-limit sign and LIM ASSIST (0.3.1)

- With a limit recognized, BMW's sign shows whole in its round window left of the left bracket's foot (the test
  pattern outlines the window in cyan). If it is cut or off-centre, photograph it.
- *Appearance → BMW's own LIM ASSIST* on, and *LIM ASSIST* off: BMW's symbol in the tyre block, whole.

## What to send back

The photos, Diagnostics' lines, and the app log `data/markwwd_mtrack.log` (the MGU Store's log tools or the
community Car Logs app collect it). They decide the next version's geometry and defaults.
