# Research notes (M Track 0.1.0)

This is what M Track is built on, and where each fact comes from. Each repository was read at the commit listed.
"Car-verified" means the source reports seeing it on a real car. "Unverified" means nobody has reported it yet.

| Repository | Commit | What it gave us |
|---|---|---|
| [robertnisipeanu/idrive-apps](https://github.com/robertnisipeanu/idrive-apps) | `a4bb63c` | **cluster-render** 0.9.14: the service that owns the cluster display slots, its protocol (`PROTOCOL.md`) and the Node 8 client (`js/cluster_render_client.js`, MPL-2.0) |
| [robertnisipeanu/mgu-store](https://github.com/robertnisipeanu/mgu-store) | `b744890` | Store source layouts (`docs/PUBLISHING.md`): repo tree with `mgu-repo.json`, build scripts, `requires`, `mguHmi`, icons |
| [cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) | `ae27762` | the **MGU App Kit** (MIT): `app.json` → OAP package, RHMI screens, settings, SOME/IP signals, stub head unit and centre-screen emulator |
| [bimmer-lab/apps](https://github.com/bimmer-lab/apps) | `bfecc14` | **cluster_themes**: whole-panel themes on cluster-render. Supplies the measured visible area (hood, BMW gear box, seat-belt light), the bottom-strip gear window, FES drive-mode enum and shader budget marks. Its kit snapshot is the one vendored here |
| [pinguinooo/idrive7-apps](https://github.com/pinguinooo/idrive7-apps) | `660d132` | **adam_mtrack** (M Track cover) and **adam_shiftlights**: guards, staged build, Check Control signals, dead-man recipe, shift-flash behaviour, car-day findings |
| [Hyperionism/idrive7-cockpit-plus](https://github.com/Hyperionism/idrive7-cockpit-plus) | `8459ae5` | **Cockpit+**: the BC widget implementation, BC stalk detection (car-verified), KombiIF BC decoders |

No source code was copied from cluster_themes, adam_mtrack, adam_shiftlights or Cockpit+. We use facts from them: signal names, enums, measurements and behaviour seen on cars, each credited where it is used. Two pieces of code are vendored, each with its licence: the MGU App Kit (MIT, `kit/`) and the cluster-render Node client (MPL-2.0, `apps/markwwd_mtrack/cluster_render_client.js`).

## The cluster display (iDrive 7, KOMBI4)

- **Target `panel`** = KOMBI slot `0x203`, **1920×720**, scene id `0x010004f8` (fallback `0x01000400`, which is shared with the HUD and BMW's speech dialog). From cluster-render.conf: *"The whole cluster panel, over the gauges and under the telltales (VERIFIED on the car)."* So **BMW's warning telltales stay drawn above any theme**.
- **Slot 0x200** holds the HMI's right-hand widget: media, phone and the **BC (on-board computer) card**. cluster-render README, Arbitration: *"While `panel` is shown the cluster takes the stock HMI's media widget (slot 0x200) off screen, and puts it back as soon as `panel` goes off screen, before its scene is released (seen on the car)."* Cockpit+ also calls 0x200 the "stock right BC card".
- **Warnings**: *"During a warning or with a door open, the cluster locks a group of slots … takes everything in it off screen."* The KOMBI does this by itself.
- **An open door on the G21** (photos of 0.4.7, Dec 22, 2026): BMW draws its door picture under the panel and takes it away after a while with the door still open. Its map, the mileage (y 660-697) and its bottom line (y 631-641) are what is there then. Its bar "Door open." has a time of its own (one photo shows the bar without the car, another the car without the bar). After the car, BMW can also show its seat-belt overview as a taller bar of its own (photos of 0.5.1, December 23). No signal found says when either goes. The door switches (`CentralLockingSystemAndPanelStatus`) follow the doors.
- **How long a door warning lasts, on another car**: cluster-render's source notes that the KOMBI locks the map's slot (`0x100`) *"during a warning (a red-light flash, about 2 s; a door open, often 8.2 s)"* and keeps a test from a car's log of November 15, 2026 with such a lock. The map comes back when it ends, as in the G21's photo. A `status` request names each slot's state (`slot 0x100 status 0` while locked), so M Track could follow the lock instead of a fixed time; not tried, and not known to end with BMW's picture on the G21.
- **The warning at 3 °C**: BMW's owner's manuals say that from +3 °C (37 °F) down a signal sounds and a message is displayed, because of the danger of ice (read for other models: [5 Series](https://www.manualslib.com/manual/889993/Bmw-535i.html?page=75), and [an article on the chime](https://www.slashgear.com/1877304/bmw-chime-37-degrees-explained/)). The G21's text, how long it stays and whether it comes again are not said there. For Check Control messages in general the manuals say that some are hidden automatically after about 20 s and others stay until the fault is gone (for example [X5](https://www.manualslib.com/manual/2753045/Bmw-X5-2018.html?page=100)). On the G21 (0.5.8, December 24) the bar under the speed shows it on BMW's own display and it was not seen under M Track, so it does not seem to come as a new Check Control message (M Track would have given way).
- **BMW's lists** (stations, sources, calls, opened with the steering wheel's roller): cluster-render.conf has them as content `0x1000251` in slot `0x322` of the head-up display, and as `0x1000351` in slot `0x202` of the cluster, where they go when the head-up display does not take them. `0x201` to `0x203` share one place, and the KOMBI shows one of them: when the list opens it takes the panel (`0x203`) off. The panel's slot is locked for a moment, then free with the list still there, and whoever asks for it then pushes the list away (the head-up display's case in cluster-render's source; on the G21 seen from outside only: M Track goes when the list opens and comes back when it closes). Cockpit+ gives way to the same slot (`panel_yield_slots`). So M Track cannot stand beside the list. The `status` text names each slot's contents, and M Track reads it every quarter of a second while BMW has the display (`mt_slots.js`).
- **Check Control pop-ups** are drawn by the KOMBI *under* the panel. cluster-render 0.8.19 added `cutout` because *"a Check Control pop-up of the cluster's own showed through a layout covering the panel"* on a G20 KOMBI (Nov 2026).
- **Linger**: with no visible layer left, the panel stays mapped for `panel_linger_ms` = 3000 ms, then fades and is released. A layer with `preload` keeps the scene loaded but off screen, so the next show needs no reload.
- **Frame rate**: the service passes an app's uniform changes on as soon as it has read them (`Service::after_poll` → `Compositor::render`: `EffectLayer::stage` reports a write for any changed uniform and the target is flushed at once). `fps = 30` in its conf is only the tick with nothing to read, though its README says "once a tick"; a text layer writes its glyphs at most 30 times a second (`kFps`), an image layer as often as its own `fps`. So an app may move uniforms 60 times a second (read in the 0.9.x source; the KOMBI's own rate is not known). On the G21, M Track at 60 a second looked slower than at 30 (December 22, 2026); cluster-render hands over a scene and the KOMBI draws all of it for each change (docs/ARCHITECTURE.md, "Rendering budget").
- **Renderer animations are not reliable**: on a G01 KOMBI, animations the service hands to the cluster never played (adam_shiftlights 0.4.2 shift flash; adam_mtrack 0.1.1, whose `u_alive` base value 0 drew nothing). Anything essential is driven by uniforms the app sends.
- **Limits** (cluster-render 0.9.x source): 64 layers per client and 96 in total; 16 assets per client; 16 MiB of pixel memory (images and uncompressed assets count twice); a new-shader burst of 16, then one every 125 ms; a loss guard that quarantines an app whose layers keep restarting the KOMBI.
- **KOMBI shader marks** (bimmer-lab `tools/shader_budget.js`, from several cars): 32 texture reads held and 38 restarted the KOMBI; about 7.8k–8.7k inlined tokens is the edge; about 70 uniform vectors with 80-step loops restarted a **G21**, and about 22 ran fine; a heavy whole-panel shader dropped the cluster.

### Visible area (bimmer-lab `shared/visible.js`, X3 G01 photos, Nov 2026)

- The binnacle hood hides the top corners. The first visible y is 273 at x 0, 138 at x 100, 85 at x 200, 57 at x 300, 36 at x 400, about 0–20 across the centre, 67 at x 1600, 128 at x 1800 and 240 at x 1920.
- BMW draws its **seat-belt light over the panel** at x 587–626, y 663–700.
- BMW's **bottom strip** is y 660–720. Its **gear letter** sits at about x 1380–1460. If a theme covers that letter, BMW draws a solid black box over the theme (bimmer-lab issue #5). With the letter left uncovered, the X3 draws no box, but M cars and the G22 still draw two.
- **Unverified on a G21.** M Track ships a calibration pattern (Diagnostics → Test pattern) so these numbers can be photographed and corrected on the car.

## Vehicle signals (raw SOME/IP, read-only subscriptions)

| Value | Interface · field · member | Scaling / enum | Source |
|---|---|---|---|
| Engine speed | `vehicle.CDS` · `statusEngineSpeed2` · `actualValueRPMEngineCrankshaft` | ×0.25 rpm, 65535 invalid | kit, Cockpit+, Shift Lights |
| Vehicle speed | `vehicle.Vehicle2` · `statusCarSpeed2` · `speedVehicleCentreOfGravity` | ×0.015625 km/h, 65535 invalid | kit, M Track |
| Coolant / oil | `vehicle.CDS` · `statusEngineTemperature` · `temperatureEngineDrive` / `temperatureEngineOilDrive` | ×1 −48 °C, 255 invalid | kit |
| Gear | `infrastructure.VehicleInformation` · `statusGearboxDrive` · `statusActualGearDrive`, `statusActualStageDrive` | `G1`…`G10`, `R`, `N_OR_P` (or 3…12 = 1st…10th, 1 = R, 2 = N/P); stage P/R/N/D (or 1…4) | kit, Cockpit+ |
| Gear (alt.) | `VehicleInformation` · `DataPowerTrain2` · `statusGearSelectionDrive` | 1 N, 2 R, 3 P, 5…13 = D1…D9 | Cockpit+ |
| Shifter programme | `misc.MDrive` · `dataDisplayGearbox` · `displayProgramGearbox` | `S_MINUS_PROGRAMM` 1, `M_MINUS_PROGRAMM` 2; notified only. The G21 sends it (neither of the two in P; S and M not seen on it yet) | kit's Car Vitals, Cockpit+ |
| Drive mode | `drivingexcitement.FES` · `statusFESVehicleDynamicSwitchHMI` · `actualValueModeDrivingExperience` | 1 Sport, 2 Sport+, 3 Sport Individual, 4 Comfort, 5 Comfort+, 6 Comfort Individual, 7 Eco Pro, 8 Eco Pro+, 9 Eco Pro Individual, 10 Adaptive (or the names) | kit live_data via bimmer-lab |
| Engine type | `vehicle.Vehicle2` · `statusVehiclePartType` · `typeEngine` | `DIESEL_*` / 6, 7 = diesel | kit `engine.js` |
| Fuel, range | `KombiIF` · `statusRangeTankStatus` · `fluidLevelFuelTank`, `range` | litres (255 none), km (4095 none) | kit live_data, bimmer-lab |
| Odometer | `KombiIF` · `statusRangeTankStatus` · `mileageKilometre` | km (16777215 none) | Cockpit+ |
| Tyre pressures | `vehicle.TPMS` · `statusTyrePressure` · `actualValuePressureTyre{FL,FR,RL,RR}H`; targets `statusTargetTyrePressure` · `targetPressureTyre..H` | ×0.1 in the unit the car displays: 0.5-6.5 bar, 7-65 psi, 65-600 kPa (disjoint ranges); 65532+ invalid. Not known to be notified: read with the getter every 10 s | Cockpit+, cluster_themes, adam_mtrack |
| Tyre temperatures | `vehicle.TPMS` · `statusTyreTemperature` · `actualValueTemperatureTyre..H` | raw −40 in the car's degrees (°F where it shows psi) | Cockpit+, cluster_themes |
| Outside temp | `infrastructure.EnvironmentalInformation` · `ExteriorTemperature` · `temperatureExterior` | ×0.5 −40 °C, 255 invalid | Cockpit+ |
| BC averages | `KombiIF` · `statusBordcomputerAverage` · `consumptionAverage1BC1`, `speedAverage1BC1` | ×0.1; unit enum 1 l/100 km, 2 mpg UK, 3 mpg US, 4 km/l, 7 invalid | Cockpit+ |
| BC trip | `KombiIF` · `statusBordcomputerTravelData` · `wayPassed`, `rideDurationHours`, `rideDurationMinutes` | km; h, min | Cockpit+ |
| Cluster clock | `KombiIF` · `statusShowTimeDate` · `displayHour`, `displayMinute` | 15 in `statusDisplayClockTimeDate` = invalid | Cockpit+, kit carclock |
| **BC button** | `body.Light` · `IndicatorSteeringColumn` · `operationColumnStalks` | **bit 0x40** = BC button (0x01/0x02 turn, 0x04 flash, 0x08 main beam). Car-verified by Cockpit+ (KOMBI4). Short press ≤ 1.2 s; a long press resets the trip | Cockpit+ |
| BC page | `KombiIF` · `statusKombiSelection` · `statusActivationInstrumentPackBC` | changes when the BC page changes | Cockpit+ |
| Check Control | `checkcontrol.CheckControlMaster` · `basicList`; `KombiInterface_2` · `newCCMessage` | list of active messages; a new message | M Track |
| Day / night | `vehicle.Vehicle` · `statusDayNightChangeOver` · `dayNightChangeOver` | `TAG` day, `NACHT` night | Shift Lights |

### The recognized speed limit on the G21

Names, access and types from the head unit's own interface list (`/etc/oap/someip/someip-interfaces.json`, 689
interfaces), photographed in Diagnostics → Car signals in December 2026. Parked, none of these had sent a value (FASuS, which can be
asked, did not answer either). **On the road the G21 does send its limit**: M Track's own sign showed 50 on December 22.

**What the G21 has (0.4.4's live values, photographed December 22).** On this car: `FASuS`,
`TrafficSignRecognition` (the sign M Track draws: 90 as class 18, 50), `SignRecognitionFrontCamera` and `...Legacy`,
`Guidance`, `GuidanceEventList`, `GuidanceRenderedContent` and `DisplayDataServer`. Never seen on it:
**`TrafficSignDisplayControl`, the limiter's signal by its names**, `CCP`, `SettingsDriverAssistanceFunctions`,
`MultimodalControlDriverAssistance`, `DisplayDataServer2`, `DisplayEfficiencyTrainer`, `MapApiLinksSD` and `...SDLow`.
The limiter's state comes from the last one:

**What says the limiter's state on the G21** (0.4.5's Limiter list, photographed after a drive on December 22 with the
limiter switched on and off four times): `de.bmw.infotainment.displaydataserver.DisplayDataServer` · `functionalLibraryData`,
read and notified, 12 to 21 times a second, the enums as names. By its members' names it feeds the head-up display. Beside the speed
(`speed.kmH`), the revs (`rpm`) and the selector
(`currentGear`: 1 in P, 2 in R, 4 in D, the gear itself not) it has:

| Member | Limiter off | Limiter on |
|---|---|---|
| `ldmSym` | `LDM_SYM_NONE` | `LDM_SYM_SLD_ASSIST` |
| `ldmSymColor` | `LDM_OFF` | `LDM_ACTIVE` |
| `statusLimiter` | `STATUS_INACTIVE` | `STATUS_ACTIVE` |
| `cruiseCtrlSpeedHUD` | 65535 | the set speed in km/h (46, 50 and 53 seen) |

All four changed in the same second, every time. The colour's other names are in the type of its neighbour
`activeCruiseControl.barsColorACC` (`LDM_OFF` 0, `LDM_ACTIVE` 1, `LDM_PASSOVER` 2, `LDM_STANDBY` 3, `LDM_CRITICAL` 4) and were not seen
for the limiter: BMW's own display shows a white LIM ASSIST on this car when parked with the limiter standing by, and what
the display data says then is not known yet.

**The active cruise control** is in the same value, `activeCruiseControl`: `symbolACC` (`LDM_CAR_OFF` 0, `LDM_CAR_NORMAL` 1, `LDM_CAR_CRITICAL` 2,
`LDM_CAR_ANIMATION` 3, `LDM_CAR_FLASH_OFF` 4), `barsColorACC` (as above) and `accBarsHUD` (UInt8). The names are from the type the car lists;
with the cruise control off the car sends `LDM_CAR_OFF`, `LDM_OFF` and 0. Assumed from the names (0.5.5), and borne out by a photo of 0.5.5 on the road (December 23: green, a car ahead, two bars, ASSIST and the set speed 70): `barsColorACC` says that it is on and its
colour, `symbolACC` the car ahead, `accBarsHUD` the distance set in steps from 1 to 4. What `ldmSym` calls its symbol is not known: M Track takes
one with `ACC` in its name, and draws the symbol by `barsColorACC` where it says nothing. Its name has `ASSIST` in it, since that line showed. Not seen yet: white, a car gone, one, three and four bars.
*Diagnostics → Car signals → Limiter* keeps what the car last sent while it was on.

To compare, `FASuS` · `displayDriverAssistenceSystemLongitudinalGuidance` changed with it:
`activeFunctionDriverAssistenceSystemLDM` (`KEINE_LAENGSDYNAMIKFUNKTION_AKTIV`, `SLD_AKTIV`), `displaySLD` (0, 8), `statusISA2`
(`ISA_NICHT_AKTIV`, `ISA_AKTIV_MANUELL`), `displayRequestSpeed` (2 off; 11, then 10 on) and `valueRequestSpeed`, the set speed with its
bytes swapped: `((v & 0xff) << 4) | (v >> 8)` (3586 is 46, 515 is 50, 1283 is 53). M Track does not draw from it.

| Interface · signal | Access | What it holds |
|---|---|---|
| `de.bmw.dass.driverassistanceapplications.TrafficSignDisplayControl` · `displaySpeedLimitAndNoPassingRestriction` | notified | `invalidFlag`; `displaySymbolStyle` (`ECE` 0, `ECE_UNSURE` 1, US, China, Korea, Japan); `displaySpeedLimit` (UInt8); `displaySpeedLimitUnit` (`KM_H` 0, `MPH` 1, 2 none); `displaySpeedLimitSupplemental` (`KEIN_ZUSATZZEICHEN` 0, `UHRZEIT` 1, `REGEN` 2, `SCHNEE` 3, `NEBEL` 9, `ANHAENGER` 11, `ZONE` 12, ...); `displayNoPassingRestriction` (`KEIN_UEBERHOLVERBOT_ERKANNT` 0, `UEBERHOLVERBOT_PKW` 1, ...); `displaySpeedLimitWarning` (0 none, 1 asked for, 2 stage 2) |
| the same · `displayDriverAssistanceLongitudinal` | notified | the limiter and cruise control: `StatusSLA` (0 off, 1 manual, 2 automatic), `dispSLD` (`dispSLDStatus`: `SLD_OFF` 0, `SLD_STANDBY` 1, `SLD_ACTIVE` 2; `dispLIMStatus`), `valueRequestedSpeed` (UInt16, the set speed by its name, taken as whole km/h or mph), `dispRequestedSpeed` (`dispRequestedSpeedStatus`: `NO_DISP_OF_REQUESTED_SPEED` 0, `…_STANDBY` 1, `…_ACTIVE` 2; `unitOfRequestedSpeedValue`, a Bool whose meaning is not known), `activeFuncLongitudinal` (`XCC_AKTIV` 1, `HDC_AKTIV` 2, `SLD_AKTIV` 3): M Track's LIM ASSIST and its set speed are read from here |
| the same · `displayForesight` | notified | the next limit: `dispSpeedForesight` (`SPEED_50` 10, `SPEED_90` 18: a class, x 5 km/h), its distance |
| `de.bmw.dass.TrafficSignRecognition` · `TrafficSignRecognition` | event | `presentClassLimitSpeed` (255 none), `presentWithdrawalLimitSpeed` (1 a limit, 2 its end), `displaySupplementalSign`, `recognitionNoPassing`, `unitOfMeasurementSpeedLimit`, `controlSLIWarning`, ... |
| `de.bmw.infotainment.fasus.FASuS` · `statusNextSpeedLimitRecognition` | read, notified | `nextClassLimitSpeed` names the classes: `_5` 1, `_50` 10, `_90` 18, `_130` 26, `AUFHEBUNG_ALLES` 0, 254 and 255 none |
| `de.bmw.infotainment.navigation.externalize.adasng.CCP` · `effectiveSpeedLimit`, `speedLimitUnit` | events | the navigation's limit (`speedLimit`, UInt32; `KMH` 0): from the map, not the sign BMW shows |
| `de.bmw.environmentalmodel.SignRecognitionFrontCamera`, `...Legacy` | events | the camera's raw signs, with type, value, position and quality |

The list's form (as the kit's `sigdoc.py` reads it): a field has a `dataRef` into `datatypes` (`struct` with `members`
and `extends`, `enum` with `items`, `typedef`, `array` with `elementDataRef`), an event has `outputs`. A `getter`
counts only with an `id`: the settings in `SettingsDriverAssistanceFunctions` list a getter BMW's generator
does not accept ("Requested read for settingDCC but no getter available").

## The M cluster's layout

The layout M Track follows (BMW's M cluster, "large bracket" view) was traced from public product photos of the
real cluster on a G-series KOMBI; the measurements, the fitted curves and what M Track does differently are in
[DESIGN.md](DESIGN.md). BimmerPost threads were not reachable from the development machine (HTTP 403); BMW's own
pages and press material describe the M view but give no measurements.

## Why the BC card disappears, and what we can do

The KOMBI itself takes slot 0x200 off screen while the panel is shown. Our layers do not cover the card; the card is not drawn at all. These approaches were considered:

1. **Cut-out through our layers**: does not help. A cut-out shows what the KOMBI draws *under* the panel, and slot 0x200 is not drawn while the panel is shown. (Cut-outs do help with Check Control pop-ups, which are drawn under the panel.)
2. **Another target**: `map` (0x100, 1088×480) leaves BMW's gauges and the 0x200 card alone, but it cannot hold a full cluster theme. `hud` is the windscreen display. So no other target gives a full theme with the BC card beside it.
3. **Release the panel on a BC press (BC peek)**: works with the service as it is. Hiding every layer shows BMW's gauges at once, and the 0x200 card comes back when the panel goes off screen, after the 3 s linger. A layer with `preload` keeps the scene loaded, so M Track comes back without a reload. Implemented as **BC button: Show BMW's BC (peek)**.
4. **Our own BC panel** fed from the KombiIF BC signals and cycled by the BC button, read-only, as Cockpit+ does on cars. Implemented as **BC mode: M Track BC panel** (default).

The factory BC button is never touched: M Track only subscribes to the stalk and selection signals. It writes nothing, holds nothing back and sends nothing.
