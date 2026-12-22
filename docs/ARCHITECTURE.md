# Architecture

```
 car (SOME/IP, read-only)            M Track (Node 8 OAP app)                                cluster-render (root service)
 ─────────────────────────           ───────────────────────────────────────────            ─────────────────────────────
 CDS, Vehicle2, FES, KombiIF,  ──▶  mt_signals ─▶ mt_decode ─▶ mt_telemetry                    panel = KOMBI slot 0x203
 Light, CheckControl, ...                                  │                                1920 x 720, over the gauges,
                                                           ▼                                under the telltales
                                     mt_engine ── mt_guard (supervisor) ── show / hide ──▶  layers flushed together,
                                        │   ├─ mt_rpm (scale, cold limit, shift lights)     as they come
                                        │   ├─ mt_bc (BC button, pages, peek)
                                        │   ├─ mt_modes (theme per driving mode)
                                        │   └─ mt_smooth (rev glide, lead)
                                        ▼
                                     mt_view (pure: uniforms + strings per layer) ──▶ mt_cluster ──▶ cluster_render_client.js ──▶ socket
                                        ▲                                                (diffs)        (MPL-2.0, unmodified)
                                     mt_page + mt_preview (centre screen, MGU App Kit canvas)
```

## Modules (apps/markwwd_mtrack)

| File | Role |
|---|---|
| `main.js` | the kit entry: `background()` starts the engine with the car, `start()` adds the centre-screen pages |
| `mt_config.js` | every tunable: geometry, palettes, engine profiles, timings, safety bounds |
| `mt_geom.js` | the bracket (contour, width, arc-length scale and its cubic fit), the dials, the shift lights; the hood line |
| `mt_signals.js` | subscriptions (must match `app.json` signals) and getter polling for speed, rpm and the tyres |
| `mt_decode.js` | raw fields to values (null for invalid) |
| `mt_telemetry.js` | last valid value per signal, with freshness |
| `mt_guard.js` | `blocker()` (priority-ordered release reasons), `Supervisor` (1 s show hold), error guard |
| `mt_rpm.js` | scale from settings and profile, cold-engine limit, shift lights with hysteresis and app-switched flash |
| `mt_modes.js`, `mt_bc.js` | driving-mode themes; BC button detection, pages, peek |
| `mt_view.js` | the whole picture as data (pure) |
| `mt_cluster.js` | the cluster-render transport: build, diff, show/hide, preload, watchdog, test pattern, events |
| `mt_shaders.js` | GLSL ES 1.00 effect shaders |
| `mt_sheets.js`, `mt_raster.js` | static art (ticks, numerals, icons) drawn once into R8 coverage sheets |
| `mt_fonts.js`, `mt_font_*.js` | the two distance-field faces (baked by `tools/bake_font.py`) |
| `mt_door.js`, `mt_door_art.js` | the car with its open doors: the seven pictures (baked by `tools/door_car.js`) and laying the open parts over the car |
| `mt_engine.js` | ties it together; demo, restore, test pattern, watchdog test, status |
| `mt_page.js`, `mt_preview.js` | the centre-screen app and its live miniature |
| `mt_smooth.js` | the rev pointers' glide between the car's rpm messages, and the shift lights' optional look-ahead |
| `mt_format.js`, `mt_readouts.js` | how each readout is written (speed, clock, units) and the BC / side-block readouts |
| `mt_sim.js` | the deterministic diesel model (demo and emulator) |
| `mt_sign.js` | M Track's own speed-limit sign and LIM ASSIST: which of the car's limits may be drawn, how its figure counts, and the limiter's state, from the display data (G21) or its own signal |
| `mt_members.js` | looks into the car's big signals member by member: names about the limiter or the cruise control, and the members that change seldom, with the time of each change |
| `mt_probe.js`, `mt_probe_targets.js` | Diagnostics → Car signals: the names in the head unit's own interface list that may carry the speed limit, how the car gives each (its type: members and value names), and the values of those the build found, read in the background and each change recorded with the time and the car's speed (read-only) |
| `tools/build_app.py` | the Store's build entry. `app.json` "signals" holds only what a car installed with. On a head unit this tries each candidate (`app.json` "signalsToTry", and the car's speed-limit and limiter signals it finds by name or by type) against BMW's interface generator, adds those that generate, writes the outcome into `mt_probe_targets.js`, then runs the kit's build. A trial that cannot run, or that takes what 0.3.2 was refused for, adds nothing |
| `mt_emufeed.js` | emulator only, loaded only when `MTRACK_EMU_FEED` is set |
| `cluster_render_client.js` | cluster-render's own Node client (vendored, unmodified, MPL-2.0) |

## On the cluster (target `panel`)

| Layer | Kind | Rect | What |
|---|---|---|---|
Each layer's rect is its design size; the side and centre groups are placed 10 % larger (`C.ZOOM`, the placed size
in brackets).

| Layer | Kind | Rect | What |
|---|---|---|---|
| bg | effect + R8 panel art | whole panel | black (the black level), the wings, the side blocks' hairlines and tyre symbol, the range pump; **windows over BMW's gear letter, the car's badge, AUTO H, the (P) parking-brake light and the recognized speed-limit sign** (LIM ASSIST's as an option) |
| fuel, oil | effect + R8 sheet | 240 × 232 in the lower corners (264 × 255) | the G21's own dials: one slim white line with coloured ends, the orange-red needle folded in the dial's perspective (`mt_geom.gaugeNeedle`), the grey fill with its light edge (amber in reserve and when hot, red from critical), a soft light inside the line; figures, symbols, `DIESEL` and `COLD` (shown by the shader while cold) from the sheet |
| revL, revR | effect + R8 sheet | 300 × 540 each (330 × 594) | the mirrored rev brackets: per cross-section the outer contour, band width and scale position (a cubic per half, `mt_geom.bracketFit`), zones, trail, red pointer, contours, cold-limit hatching; ticks and numerals from the sheet |
| centre | effect + num atlas | 448 × 256 (493 × 282) | the gear, its shifter letter and the km/h speed as distance-field glyph cells, the three setup bars, the rule |
| shift | effect | 740 × 50 | 2 × 10 slanted shift lights, dark until lit |
| lim | effect + R8 sheet | 72 × 64 | LIM ASSIST, left of the tyre pressures: the symbol in one colour (white in standby, green when active), its second line only with Speed Limit Assist; hidden while the car does not say its state |
| door | effect + RGBA sheet | 470 × 260 | the car with its open doors; hidden while everything is closed. The sheet is sent again when a door changes |
| 49 text layers | text (SDF fonts) | mode, DEMO, km/h, mph, OFF, the limiter's set speed, tyre block, engine block, odometer, BC block, drive overview, bottom row | cluster-render lays the strings out; the unused block's layers hold empty strings |

58 layers (of 64 per client; 59 with the parked test pattern), 9 assets (2 font atlases, the 192 × 400 panel art,
5 sheets, the door picture: about 1.9 MB of cluster-render's 16 MB pixel memory), 7 distinct shaders (under the 16-shader burst). The speed and gear are drawn by M Track's shader, not text
layers, so the watchdog value can fade them. An rpm change costs two uniform messages per bracket (its scale
position and its pointer's place, about 100 bytes each).

## Safety flow

Every tick (33 ms while showing, 250 ms otherwise; the frame between two ticks only moves the rev pointers) the engine builds the supervisor state (settings, kill file,
error guard, renderer link and target, Check Control, signal freshness, demo/parked, BC peek, driving-mode theme)
and `mt_guard.blocker()` returns the first reason to stay off. Hiding is immediate and atomic; showing waits for
1 s of all-clear. Off, kill file and error trip close the connection (the service drops everything at once).

## Rendering budget

The KOMBI renders the scene itself; M Track sends uniforms when values change, and cluster-render passes them on at
once (docs/RESEARCH.md, "Frame rate"). The rev pointers move 60 times a second (*Appearance → Rev brackets' motion*
makes it 30), everything else with the 33 ms tick. A frame goes out in one write, so both brackets reach the KOMBI
together, and one is left out while the service is behind with reading. The frames are counted from when the last one
was due: neither their work nor a late timer adds up.

Motion is made in the app, because the G01's KOMBI was seen not to play renderer animations. The car sends the rpm
only now and then (how often is not known for the G21; Diagnostics' `Revs` row counts it), so `Glide` runs the
pointers on along the recent slope until the next value is due (60 % of it, at most 150 rpm past the last value),
through a spring as stiff as the values are frequent. Measured from the simulated car to the stand-in service on Node
8.16.2, on a pull of 1,800 rpm/s with an rpm every 100 ms, against 0.4.3:

| | 0.4.3 | 0.4.4 |
|---|---|---|
| frames a second, longest wait | 30, 35 ms | 60, 19 ms |
| a frame's step | 60 rpm ± 21 | 30 rpm ± 3 |
| behind the engine | 102 ms | 82 ms; 32 ms if the car answers M Track's own reads (every 40 ms) with new values |
| processor (of one core here, not the head unit) | 4.8 % | 5.9 % |

Shaders stay far under the marks seen on cars (bimmer-lab's
shader budget: 32 texture reads, ~8k inlined tokens, ~22 uniform vectors with long loops on a G21).
