# The BC menu and M Track

**Short answer:** BMW's own BC card cannot be drawn next to a full-cluster theme on iDrive 7, because the
instrument cluster (KOMBI) itself takes the card off screen while any app draws on the whole-cluster panel. This
is how the KOMBI behaves, not something M Track or cluster-render causes. M Track gives you two ways round it and
never touches the BC button:

| BC button setting | What a BC press does | Default |
|---|---|---|
| **M Track BC panel** | M Track's own BC panel on the right moves to its next page: the drive overview (driving mode, gearbox, oil temperature, fuel: the first page), trip average (consumption, average speed), range and fuel, distance and drive time, temperatures. Pick the pages you want on the BC widgets page | yes |
| **Show BMW's BC (peek)** | M Track steps aside for a set time (5 to 30 s; 10 s by default). The BMW cluster comes back with its own BC card, and further presses page through BMW's BC as usual. M Track returns when the time is up | |
| **Off** | M Track ignores the button. The right panel shows the two readouts you pick | |

Either way, the factory BC button does exactly what it always does. M Track only **reads** two signals about it.

## How the cluster is put together

| Slot | What it is | Who draws it |
|---|---|---|
| `0x203` (target `panel`) | the whole 1920 × 720 cluster, **over** BMW's gauges and **under** its telltales | apps, through cluster-render |
| `0x100` (target `map`) | the central map area, 1088 × 480 | BMW's navigation, or apps |
| `0x200` | the HMI's right-hand widget: media, phone, **the BC card** | BMW's HMI |
| warning lights | the telltales, drawn over everything | the KOMBI |

cluster-render's README (Arbitration) reports this from the car: *"While `panel` is shown the cluster takes the
stock HMI's media widget (slot 0x200) off screen, and puts it back as soon as `panel` goes off screen, before its
scene is released."* Cockpit+ (Hyperionism/idrive7-cockpit-plus) sees the same: in its "Pure Stock" mode it
"releases panel 0x203 completely for … the stock 0x200 BC card".

## What was investigated

1. **Cut-outs through the theme.** cluster-render 0.8.19 added `cutout`, a window through every app's layers
   that shows what the KOMBI draws *under* the panel. It works for Check Control pop-ups (seen on a G20). It
   cannot show the BC card, because slot 0x200 is not drawn at all while the panel is up. **Not possible.**
2. **Another target.** On iDrive 7 only `panel` covers the whole cluster. `map` leaves BMW's gauges and the BC
   card alone but holds only the 1088 × 480 middle, which cannot hold this theme. `hud` is the windscreen.
   **No other target gives a full theme next to the BC card.**
3. **Releasing the panel when BC is pressed.** This works with cluster-render as it is. M Track hides every layer
   (BMW's gauges show at once), cluster-render keeps the panel mapped for its 3 s linger, then lets it go, and
   the KOMBI puts the BC card back. A `preload` layer keeps M Track's scene loaded, so it comes back with no
   reload. **Implemented as "Show BMW's BC (peek)".** Limitation: BMW's card appears about 3 s after the press
   (`panel_linger_ms`). M Track does not change cluster-render's configuration.
4. **M Track's own BC panel.** The same values come from read-only KombiIF fields (`statusBordcomputerAverage`,
   `statusBordcomputerTravelData`, `statusRangeTankStatus`) plus the engine and outside temperatures. **Implemented
   as "M Track BC panel" (default).**

## Detecting the BC button (read-only)

| Source | Field | How it counts a press |
|---|---|---|
| Steering-column stalk | `de.bmw.body.Light` · `IndicatorSteeringColumn` · `operationColumnStalks` | bit `0x40` goes down then up within 1.2 s. A longer hold is BMW's trip reset and is not counted. Bits `0x01`/`0x02` (indicators), `0x04` (flash), `0x08` (main beam) never count. Car-verified by Cockpit+ on a KOMBI4 |
| The cluster's BC page | `de.bmw.infotainment.KombiIF` · `statusKombiSelection` · `statusActivationInstrumentPackBC` | the value changes when the cluster's BC page changes. The first value is only the baseline |

One press seen on both counts once. M Track subscribes to these fields; it never writes them. BC widgets (and
Diagnostics) show whether the signal has been seen, from which source, and how many presses were counted.

## Still to verify on a G21 (parked)

- that `IndicatorSteeringColumn` reports bit `0x40` on this car (Cockpit+ verified it on its car);
- that `statusKombiSelection` changes per press while M Track shows (the KOMBI keeps paging its hidden BC);
- the peek delay on this car (expected about 3 s plus the fade);
- that BMW's own BC values match M Track's panel (same signals, so they should).
