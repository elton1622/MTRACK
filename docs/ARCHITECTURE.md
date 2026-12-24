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
                                        │   └─ mt_smooth (rev glide, sign, lead)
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
| `mt_telemetry.js` | last valid value per signal, with freshness and which interface it came from |
| `mt_clock.js` | the clock every age, hold and wait counts on (`process.hrtime`); `Date` is only for times shown and kept |
| `mt_guard.js` | `blocker()` (priority-ordered release reasons), `Supervisor` (1 s show hold), error guard |
| `mt_rpm.js` | scale from settings and profile, cold-engine limit, shift lights with hysteresis and app-switched flash |
| `mt_modes.js`, `mt_bc.js` | driving-mode themes; BC button detection, pages, peek |
| `mt_view.js` | the whole picture as data (pure) |
| `mt_cluster.js` | the cluster-render transport: build, diff, show/hide, preload, watchdog, test pattern, events |
| `mt_slots.js` | what BMW's cluster shows, slot by slot, from cluster-render's status text: whether its list has the panel's place |
| `mt_shaders.js` | GLSL ES 1.00 effect shaders |
| `mt_sheets.js`, `mt_raster.js` | static art (ticks, numerals, icons) drawn once into R8 coverage sheets |
| `mt_art_car.js` | the car ahead for the cruise control's picture, RGBA (`tools/art/car_ahead.svg`, baked by `tools/bake_car.js`) |
| `mt_fonts.js`, `mt_font_*.js` | the two distance-field faces (baked by `tools/bake_font.py`) |
| `mt_engine.js` | ties it together; demo, restore, test pattern, watchdog test, status |
| `mt_page.js`, `mt_preview.js` | the centre-screen app and its live miniature; what opens over a page is a sheet of the kit (`ctx.sheet`), which has the knob while it is open |
| `mt_frost.js` | when BMW's display warns of 3 °C or colder, so that its bar is seen through M Track |
| `mt_smooth.js` | the rev pointers' glide between the car's rpm messages, the speed-limit sign and the cruise control's picture in motion, and the shift lights' optional look-ahead |
| `mt_format.js`, `mt_readouts.js` | how each readout is written (speed, clock, units) and the BC / side-block readouts |
| `mt_sim.js` | the deterministic diesel model (demo and emulator) |
| `mt_sign.js` | M Track's own speed-limit sign and LIM ASSIST: which of the car's limits may be drawn, how its figure counts, and the limiter's state, from the display data (G21) or its own signal; the active cruise control's state from the display data |
| `mt_members.js` | looks into the car's big signals member by member: names about the limiter or the cruise control, and the members that change seldom, with the time of each change |
| `mt_probe.js`, `mt_probe_targets.js` | Diagnostics → Car signals: the names in the head unit's own interface list that may carry the speed limit, how the car gives each (its type: members and value names), and the values of those the build found, read in the background and each change recorded with the time and the car's speed (read-only) |
| `tools/build_app.py` | the Store's build entry. `app.json` "signals" holds only what a car installed with. On a head unit this tries each candidate (`app.json` "signalsToTry", and the car's speed-limit and limiter signals it finds by name or by type) against BMW's interface generator (all at once, then in halves down to what is refused: a run takes some 3 s there), adds those that generate, writes the outcome into `mt_probe_targets.js`, then runs the kit's build. A trial that cannot run, or that takes what 0.3.2 was refused for, adds nothing |
| `mt_emufeed.js` | emulator only, loaded only when `MTRACK_EMU_FEED` is set |
| `cluster_render_client.js` | cluster-render's own Node client (vendored, unmodified, MPL-2.0) |

## On the cluster (target `panel`)

| Layer | Kind | Rect | What |
|---|---|---|---|
Each layer's rect is its design size; the side and centre groups are placed 10 % larger (`C.ZOOM`, the placed size
in brackets).

| Layer | Kind | Rect | What |
|---|---|---|---|
| bgL, bgC, bgR | effect + R8 panel art | 584, 752 and 584 wide, the full height (`C.BACKGROUND`) | the background in three parts, each with its own work only ("Rendering budget"): black (the black level), the wings, the side blocks' hairlines and tyre symbol, the range pump; **windows over BMW's gear letter, the car's badge, AUTO H, the (P) parking-brake light, the lane symbol and the recognized speed-limit sign** (LIM ASSIST's as an option) |
| fuel, oil | effect + R8 sheet | 240 × 232 in the lower corners (264 × 255) | the G21's own dials: one slim white line with coloured ends, the orange-red needle folded in the dial's perspective (`mt_geom.gaugeNeedle`), the grey fill with its light edge (amber in reserve and when hot, red from critical), a soft light inside the line; figures, symbols, `DIESEL` and `COLD` (shown by the shader while cold) from the sheet |
| revL, revR | effect + R8 sheet | 300 × 540 each (330 × 594) | the mirrored rev brackets: per cross-section the outer contour, band width and scale position (a cubic per half, `mt_geom.bracketFit`), zones, trail, red pointer, contours, cold-limit hatching; ticks and numerals from the sheet |
| centre | effect + num atlas | 448 × 256 (493 × 282) | the gear, its shifter letter and the km/h speed as distance-field glyph cells, the three setup bars, the rule |
| shift | effect | 748 × 54 | 2 × 10 slanted shift lights, dark until lit, one halo around the lit ones of each side |
| lim | effect + R8 sheet | 72 × 64 | LIM ASSIST, left of the tyre pressures: the symbol in one colour (white in standby, green when active), its second line only with Speed Limit Assist; hidden while the car does not say its state. The sheet's lower half is the cruise control's symbol, shown in the same place |
| acc | effect + RGBA picture | 272 × 272 | the active cruise control in the tyre block's place while it is on: the car ahead from its picture (`mt_art_car.js`), the distance surface, its bars and their glow from the shader, moved by `mt_smooth.js` `Pace`; hidden otherwise |
| 49 text layers | text (SDF fonts) | mode, DEMO, km/h, mph, OFF, the limiter's set speed, tyre block, engine block, odometer, BC block, drive overview, bottom row | cluster-render lays the strings out; the unused block's layers hold empty strings |

60 layers (of 64 per client; 61 with the parked test pattern), 9 assets (2 font atlases, the 192 × 320 panel art, the car ahead,
5 sheets: about 1.6 MB of cluster-render's 16 MB pixel memory), 9 distinct shaders (under the 16-shader burst). The speed and gear are drawn by M Track's shader, not text
layers, so the watchdog value can fade them. An rpm change costs two uniform messages per bracket (its scale
position and its pointer's place, about 100 bytes each).

## Safety flow

Every tick (33 ms while showing, 250 ms otherwise; the frame between two ticks only moves the rev pointers) the engine builds the supervisor state (settings, kill file,
error guard, renderer link and target, Check Control, signal freshness, demo/parked, BC peek, driving-mode theme)
and `mt_guard.blocker()` returns the first reason to stay off. Hiding is immediate and atomic; showing waits for
1 s of all-clear. Off, kill file and error trip close the connection (the service drops everything at once).

## Rendering budget

Every change makes the KOMBI draw all of M Track's layers again, over BMW's own display, which goes on underneath: there is no
drawing of the moving part alone. So what a frame costs is the whole panel's shaders, however small the change, and 60 frames a
second cost twice what 30 do. On the G21 60 looked slower than 30 (December 22, 0.4.7 or later). That the KOMBI's graphics chip
could not keep up is the likely reason, not a measured one. Since 0.5.0:

| Time of a layer in a software renderer, ms (1920 × 720, driving; only the proportions say something) | 0.4.9 | 0.5.0 |
|---|---|---|
| background | 42 | 22 (three parts: 9, 5.5, 7) |
| rev brackets, each | 7.7 | 3.5 |
| dials, middle, shift lights | 10 | 9 |
| a frame | 71 | 35 |

- The background is three layers, so no pixel runs through the work of the others; the middle part does next to nothing while no
  message shows. The brackets' shader stops early beside the band. Drawn in 24 states, old and new differ by at most one step of
  255, in under 200 of 5.5 million values.
- The pointers go in steps of a quarter pixel (`POINTER_STEPS`), and what has not changed is not sent. With simulated values, at idle
  (± 2 rpm) 13 % of the frames at 60 a second are sent instead of 91 %, at steady revs (± 8 rpm) 51 % instead of 98 %, in a
  pull all of them as before.

The KOMBI renders the scene itself; M Track sends uniforms when values change, and cluster-render passes them on at
once (docs/RESEARCH.md, "Frame rate"). The rev pointers move 30 times a second (*Appearance → Rev brackets' motion*
makes it 60), everything else with the 33 ms tick. A frame goes out in one write, so both brackets reach the KOMBI
together, and one is left out while the service is behind with reading. The frames are counted from when the last one
was due: neither their work nor a late timer adds up.

Motion is made in the app, because the G01's KOMBI was seen not to play renderer animations. The car sends the rpm
only now and then (how often is not known for the G21; Diagnostics' `Revs` row counts it), so `Glide` runs the
pointers on along the recent slope until the next value is due (at most 150 rpm past the last value) in a real pull.

An engine never stands still, though: at a steady cruise its revs wander by some 50 rpm, several times a second. Until 0.5.8 the pointers
followed that with a slight swing of their own, and twitched. Since 0.5.9 they close in on the car's value the faster the further they are from it: 2.6
times a second (calm) within 50 rpm, 22 times beyond 400, and then through a second, quick step that softens the start. A trend counts only from about
220 rpm/s on, so wandering is not run ahead of. In a simulation with 12 values a second (rpm; `quick` is the setting's other choice):

| | 0.5.8 | calm | quick |
|---|---|---|---|
| steady cruise: movement a second, turns a second | 183, 4.5 | 35, 2.2 | 83, 2.2 |
| light throttle: movement a second | 226 | 92 | 153 |
| a pull of 900 rpm/s: off by, on average | 24 | 42 | 18 |

Measured for 0.4.4 from the simulated car to the stand-in service on Node
8.16.2, on a pull of 1,800 rpm/s with an rpm every 100 ms, against 0.4.3:

| | 0.4.3 | 0.4.4 |
|---|---|---|
| frames a second, longest wait | 30, 35 ms | 60, 19 ms |
| a frame's step | 60 rpm ± 21 | 30 rpm ± 3 |
| behind the engine | 102 ms | 82 ms; 32 ms if the car answers M Track's own reads (every 40 ms) with new values |
| processor (of one core here, not the head unit) | 4.8 % | 5.9 % |

Shaders stay far under the marks seen on cars (bimmer-lab's
shader budget: 32 texture reads, ~8k inlined tokens, ~22 uniform vectors with long loops on a G21).
