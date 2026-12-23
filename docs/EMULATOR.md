# The emulator (Mac mini, or any computer)

The emulator runs the real app, built exactly as the MGU Store builds it on the head unit, against a stand-in for
cluster-render, and draws the cluster in your browser with the app's own shaders. Nothing in it talks to a car.

## Set up on macOS (Apple Silicon)

```sh
xcode-select --install            # git and python3, if not there yet
brew install node                 # Node 18 or newer (the app itself also runs on Node 8, below)
git clone https://github.com/markwwd/bmw-apps && cd bmw-apps
npm install                       # only Playwright, for screenshots and the scenario run
npx playwright install chromium   # the browser Playwright drives
```

No Python packages are needed to build or run. (`tools/bake_font.py` and `tools/make_icon.py`, which regenerate
the committed font atlases and icon, need Pillow, numpy and scipy.)

## Run it

```sh
npm run emu          # cluster at http://localhost:8090, centre screen at http://localhost:8077
```

- **Cluster page** (8090): the 1920 × 720 panel over a stand-in for BMW's own cluster. The stand-in is not BMW's
  artwork; it shows the gauges, the slot 0x200 BC card (which the KOMBI hides while a theme shows), the bottom
  strip with BMW's gear letter, the telltales above the theme, and the hood line ("Car view").
- **Controls:** drive (a looping simulated diesel drive), parked, or manual sliders; the driving-mode buttons; the
  BC button (as the car's stalk and BC-page signals); a Check Control message (with its name, as the cluster's
  `ccList` carries it); the driver's door open (the scenarios can
  open any door, take BMW's own picture away and put its seat-belt overview in the bar's place); night; a cold engine; a low front-right
  tyre (TPMS); M Track's own centre-screen actions (demo, BMW display now, test pattern); faults (lose speed / rpm / drive mode / KombiIF,
  BMW holding the panel, BMW's list in the panel's place, a warning lock, a renderer restart, a quarantine, the kill file); whether the KOMBI plays
  renderer animations (the watchdog).
- **Centre screen** (8077): the MGU App Kit's own emulator. It runs the built app with its GPU renderer: mouse =
  touch, mouse wheel or `[` `]` = the iDrive knob, Enter = press, Backspace = BACK. Saving a file under
  `apps/markwwd_mtrack/` rebuilds and restarts the app.

```sh
npm run emu:cluster                                   # cluster only (the app in the kit's stub head unit)
node emulator/server.js --no-centre --node ~/node-v8.16.2-darwin-x64/bin/node   # the app on the car's Node 8
```

Node 8.16.2 for macOS is at nodejs.org/dist/v8.16.2/ (`node-v8.16.2-darwin-x64.tar.gz`, runs under Rosetta).

## Scenario run and screenshots

```sh
npm run shots        # every scenario: checks M Track's decision and what is drawn, saves screenshots/ and screenshots/REPORT.md
node emulator/shots.js bc cc        # only some
```

It exits non-zero when a scenario's decision is wrong, or what it is about is not there (`is` in `emulator/shots.js`: a text, the gear,
the values an effect gets, or the colour of a place on the panel), so it is also the end-to-end test.

## Tests

```sh
npm test                                  # the unit and integration tests (about 30 s)
~/node-v8.16.2-darwin-x64/bin/node test/run.js   # the same on the car's Node
```

## How close the stand-in is

It checks what the app sends as cluster-render 0.9.x does: refs, field ranges, the limits (layers, assets, fonts,
uniforms, animations, pixel memory), frames, a bind or link to a name the shader lacks, a refused glyph write (the
text is hidden), a quarantine (the client is ignored until the next ignition cycle) and the panel's states. Text is
drawn with the service's premultiplied colour, so a text fade looks as it would on the car. The signals come as the
car sends them: speed and rpm only when they change (the app's getter answers in between), the tyres only through
the getter, `basicList` as `{ ccmId, activeState }` entries. One thing differs: a shader is compiled only once the
page draws it (the real service compiles it when the layer is made), so a broken shader shows only with the page
open and the panel shown.

## What the emulator cannot show

The KOMBI's GPU (shader compile, frame rate, colours on the real LCD), the real visible area and BMW's own
artwork, which signals this car sends and how often, cluster-render's real timing and link to the KOMBI, and the
real HMI around the centre screen. See [VERIFICATION.md](VERIFICATION.md) for the parked test that covers them.
