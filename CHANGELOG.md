# Changelog

## Track+ 0.1.0 (2026-12-19), first version, for parked testing

Not yet run on a car. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for what the emulator proved and the
parked test plan.

- **Cluster theme** on cluster-render's 1920 × 720 panel: deep black; two symmetrical segmented RPM blades with
  progressive illumination (white, amber band, red zone), a bright leading tip, a machined bezel and soft spill
  light; a large metallic gear with its stage letter (D, S, M; P, R, N as letters); a large speed under it;
  progressive shift lights across the top (amber to red, all red at the shift point, flashing at 4 Hz, switched
  by the app); a fuel gauge at the far left and an oil temperature gauge at the far right; configurable side
  panels; clock, outside temperature and range in the bottom row with BMW's own gear letter left uncovered.
- **Diesel and petrol:** engine type from the car (or set); diesel scale 0-6,000 (red from 5,000), petrol
  0-8,000 (red from 6,500); maximum, redline, amber band, first light, shift point and light-up lead adjustable;
  a cold-engine limit from the oil temperature that hatches the blades and lowers the shift point (only with a
  valid oil temperature).
- **BC:** Track+ BC panel paged by the car's BC button (read-only stalk bit 0x40 and BC-page signal), or BMW's BC
  card on demand (peek), or off. Investigation and limits: [docs/BC-MENU.md](docs/BC-MENU.md).
- **Driving modes:** a display per mode (defaults: ECO PRO and COMFORT BMW cluster, SPORT, SPORT INDIVIDUAL and
  SPORT+ Track+, ADAPTIVE BMW), a fallback for no signal, BMW display now / Resume.
- **Safety:** releases at once for Check Control messages, KOMBI warnings and locks, missing speed or rpm,
  renderer errors, quarantine, errors, the kill file; renderer watchdog; read-only; [docs/SAFETY.md](docs/SAFETY.md).
- **Centre screen:** Home, Theme preview (live miniature), Appearance, RPM, Shift lights, BC widgets, Driving
  modes, Diagnostics (decision, renderer, signals, test pattern, watchdog test), About. Touch and kit controller
  targets; the kit's All settings list as the fallback.
- **Parked demo** (simulated diesel drive, marked DEMO) and a **parked test pattern** for measuring the visible
  area on the car.
- **Emulator** with a stand-in cluster-render, WebGL drawing of the real shaders, simulated diesel telemetry,
  fault injection, the kit's centre-screen emulator, and a 28-scenario run with screenshots.
- **Tests:** 59 unit and integration tests, on Node 8.16.2 and current Node.
