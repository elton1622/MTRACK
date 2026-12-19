# Architecture

```
 car (SOME/IP, read-only)            Track+ (Node 8 OAP app)                                cluster-render (root service)
 ─────────────────────────           ───────────────────────────────────────────            ─────────────────────────────
 CDS, Vehicle2, FES, KombiIF,  ──▶  tp_signals ─▶ tp_decode ─▶ tp_telemetry                    panel = KOMBI slot 0x203
 Light, CheckControl, ...                                  │                                1920 x 720, over the gauges,
                                                           ▼                                under the telltales
                                     tp_engine ── tp_guard (supervisor) ── show / hide ──▶  layers flushed together,
                                        │   ├─ tp_rpm (scale, cold limit, shift lights)     30 a second
                                        │   ├─ tp_bc (BC button, pages, peek)
                                        │   ├─ tp_modes (theme per driving mode)
                                        │   └─ tp_smooth (spring, lead)
                                        ▼
                                     tp_view (pure: uniforms + strings per layer) ──▶ tp_cluster ──▶ cluster_render_client.js ──▶ socket
                                        ▲                                                (diffs)        (MPL-2.0, unmodified)
                                     tp_page + tp_preview (centre screen, MGU App Kit canvas)
```

## Modules (apps/prowebio_track_plus)

| File | Role |
|---|---|
| `main.js` | the kit entry: `background()` starts the engine with the car, `start()` adds the centre-screen pages |
| `tp_config.js` | every tunable: geometry, palettes, engine profiles, timings, safety bounds |
| `tp_geom.js` | blade, gauge and shift-light geometry; the hood line |
| `tp_signals.js` | subscriptions (must match `app.json` signals) and getter polling for speed and rpm |
| `tp_decode.js` | raw fields to values (null for invalid) |
| `tp_telemetry.js` | last valid value per signal, with freshness |
| `tp_guard.js` | `blocker()` (priority-ordered release reasons), `Supervisor` (1 s show hold), error guard |
| `tp_rpm.js` | scale from settings and profile, cold-engine limit, shift lights with hysteresis and app-switched flash |
| `tp_modes.js`, `tp_bc.js` | driving-mode themes; BC button detection, pages, peek |
| `tp_view.js` | the whole picture as data (pure) |
| `tp_cluster.js` | the cluster-render transport: build, diff, show/hide, preload, watchdog, test pattern, events |
| `tp_shaders.js` | GLSL ES 1.00 effect shaders |
| `tp_sheets.js`, `tp_raster.js` | static art (ticks, numerals, icons) drawn once into R8 coverage sheets |
| `tp_fonts.js`, `tp_font_*.js` | the two distance-field faces (baked by `tools/bake_font.py`) |
| `tp_engine.js` | ties it together; demo, restore, test pattern, watchdog test, status |
| `tp_page.js`, `tp_preview.js` | the centre-screen app and its live miniature |
| `tp_sim.js` | the deterministic diesel model (demo and emulator) |
| `tp_emufeed.js` | emulator only, loaded only when `TRACKPLUS_EMU_FEED` is set |

## On the cluster (target `panel`)

| Layer | Kind | Rect | What |
|---|---|---|---|
| bg | effect | whole panel | near-black base, soft lift, bottom hairline, BC page dots, **a window over BMW's gear letter** |
| fuel, oil | effect + R8 sheet | 150 × 386 at each edge | curved band gauges filled from the bottom; ticks, labels, icons from the sheet |
| bladeL, bladeR | effect + R8 sheet | 232 × 604 each | the mirrored segmented RPM blades, bezel, glow, cold-limit hatching; ticks and numerals from the sheet |
| centre | effect + num atlas | 540 × 470 | the gear and stage letter and the speed as distance-field glyph cells, the rule between |
| shift | effect | 740 × 56 | 2 × 10 slanted shift lights |
| 19 text layers | text (SDF fonts) | panels, mode tag, DEMO, km/h, bottom row | cluster-render lays the strings out |

26 layers, 6 assets (2 font atlases, 4 sheets), about 2.6 MB of cluster-render's 16 MB pixel memory, 5 distinct
shaders (under the 16-shader burst). The speed and gear are drawn by Track+'s shader, not text layers, so the
watchdog value can fade them. An rpm change costs one uniform message per blade (about 100 bytes).

## Safety flow

Every tick (33 ms while showing, 250 ms otherwise) the engine builds the supervisor state (settings, kill file,
error guard, renderer link and target, Check Control, signal freshness, demo/parked, BC peek, driving-mode theme)
and `tp_guard.blocker()` returns the first reason to stay off. Hiding is immediate and atomic; showing waits for
1 s of all-clear. Off, kill file and error trip close the connection (the service drops everything at once).

## Rendering budget

The KOMBI renders the scene itself; Track+ sends uniforms when values change, at most at cluster-render's tick
(30 a second). Motion is smoothed in the app (a critically damped spring at 30 updates a second), because the
G01's KOMBI was seen not to play renderer animations. Shaders stay far under the marks seen on cars (bimmer-lab's
shader budget: 32 texture reads, ~8k inlined tokens, ~22 uniform vectors with long loops on a G21).
