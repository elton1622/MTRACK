# Third-party notices and attribution

Track+'s own code is MIT (`LICENSE`, Copyright (c) 2026 Prowebio). These third-party parts are included, each
under its own licence; the full texts are in `LICENSES/`.

| Part | Where | Licence | Source |
|---|---|---|---|
| MGU App Kit (runtime, build tools, stub head unit, centre-screen emulator) | `kit/` (unmodified; ships `kit/runtime` in the app) | MIT, `LICENSES/MIT-MGU-App-Kit.txt` | [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps), via [bimmer-lab/apps](https://github.com/bimmer-lab/apps) `bfecc14` (`kit/NOTICE.md`) |
| cluster-render Node client | `apps/prowebio_track_plus/cluster_render_client.js` (unmodified) | MPL-2.0, `LICENSES/MPL-2.0.txt` | [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) `native/cluster-render/js/`, cluster-render 0.9.14 |
| Saira Semi Condensed typeface | `tools/fonts-src/*.ttf` (unmodified); distance-field renderings in `apps/prowebio_track_plus/tp_font_*.js` | SIL OFL 1.1, `LICENSES/OFL-1.1-SairaSemiCondensed.txt` | [google/fonts](https://github.com/google/fonts) `ofl/sairasemicondensed`, The Saira Project Authors. Reserved Font Name "Saira": the font files are not modified |
| Playwright (development only, not shipped) | `package.json` devDependency | Apache-2.0 | npm |

The app package the head unit builds contains a `NOTICE` file with the MIT, MPL-2.0 and OFL notices
(`apps/prowebio_track_plus/NOTICE`).

## Research credits (facts used, no code copied)

Track+ is an independent implementation. These projects' documentation and code were studied, and the facts
below came from them (details and commits in [docs/RESEARCH.md](docs/RESEARCH.md)):

- **robertnisipeanu/idrive-apps** (GPL-3.0 service, MPL-2.0 client and protocol): cluster-render's protocol,
  targets, limits, arbitration, the panel slot and the slot 0x200 behaviour.
- **robertnisipeanu/mgu-store**: the Store's source layouts and publishing rules.
- **bimmer-lab/apps** (MIT): the cluster's visible area (hood line, BMW gear box, seat-belt light, X3 G01
  photos, Nov 2026), BMW's bottom-strip gear window, the FES drive-mode enum, the shader budget marks, the bench
  idea for the emulator.
- **pinguinooo/idrive7-apps** (MIT): adam_mtrack's and adam_shiftlights' car findings: renderer animations not
  played on a G01, the dead-man recipe with an own value of 1, Check Control signals, guards, shift-flash behaviour.
- **Hyperionism/idrive7-cockpit-plus** (GPL-3.0): the BC stalk bit 0x40 and the BC-page signal (car-verified),
  KombiIF BC decoding, the panel release that brings back BMW's 0x200 BC card.
- **cauliflowermossgrape/idrive7-apps** (MIT): the kit, the vehicle signals reference and scalings.

BMW, iDrive and M are trademarks of BMW AG. Track+ is not made, approved or supported by BMW. It uses no BMW
artwork, fonts or logos, and includes no BMW code (the head unit supplies its own SDK at install).
