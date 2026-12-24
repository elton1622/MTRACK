# Safety

M Track draws over BMW's speedometer and tachometer. It is designed so that BMW's own display comes back whenever
it should, and never shows numbers it does not have.

## What stays BMW's, always

- **Warning lights (telltales)** are drawn by the KOMBI *above* the panel M Track draws on (cluster-render.conf:
  "over the gauges and under the telltales (VERIFIED on the car)").
- **Warnings and open doors:** the KOMBI locks the panel's slot and takes M Track off screen by itself
  (cluster-render README, Arbitration).
- **BMW's gear letter** in the bottom row is left uncovered (a window in M Track's background), so the gear BMW
  shows is always visible.
- **BMW's parking-brake light** (the red (P) at the top right) is always left uncovered, in a window of its own. AUTO H
  beside it has a window too (*Appearance → BMW's AUTO H* can close that one, never the (P)'s).
- **BMW's lane symbol** at the top left is always left uncovered too, whatever BMW says with it, in whatever colour.
- **Speed limit sign** uses BMW's own display through a round window until the car's own signal gives a plain, valid
  limit in km/h; only that moves to the left panel. A limit with a supplementary sign, an uncertain or foreign sign, a
  no-overtaking sign beside it, a value marked invalid, two signals that differ, a figure whose scale is not settled and
  the loss of the provider all return to the BMW window. The signal is sent when it changes: it holds while its provider
  is there (one the car repeats is over 3 s after it stops). When BMW asks for its speed warning, the sign flashes, as
  BMW's does. The simulated demo values stay in the demo.
- **LIM ASSIST** is drawn only from what the car says BMW's own symbol is (`ldmSym` and its colour in the display data), or from the
  limiter's own signal (`dispSLD`). Another signal that only has a name about the limiter is listed in Diagnostics, never drawn. A
  state M Track does not know, a value marked invalid, display data that stops for 5 s while driving and the loss of the
  provider take it away. The set speed under it goes with it; a number that is not plausible, that BMW's
  display does not show or that is the cruise control's is left out. It says nothing about whether the limiter will act; BMW's own messages do.
- **The active cruise control's picture** is drawn only from the display data's `activeCruiseControl`, on the same terms: a word M Track does
  not know, data that stops for 5 s while driving and the loss of the provider take it away, and the tyre pressures are back. It is a
  notice of the state, not of the distance on the road: how far the car ahead is and whether the brakes will act, it does not say. When the
  data has BMW's warning about the car ahead (`LDM_CRITICAL`, `LDM_CAR_CRITICAL`), M Track leaves the cluster to BMW at once, with the picture
  switched off in the settings too. BMW's collision warning itself is not read; BMW's pop-ups and its lock of the panel come first as always.
- **Diagnostics → Car signals** subscribes to the signals accepted by the head unit's build once M Track has
  shown for about a second, or 20 seconds after the start. The sign reader uses those same read-only subscriptions. Saved history, cruise settings, the navigation's and
  predicted limits never supply a sign. After the start, until the car has said its limit, neither sign shows (at most a minute
  on a car known to send it, 6 seconds on another); then BMW's own does.
  A crash while subscribing leaves these signals alone until Car signals is opened. An app that was cut off meanwhile
  (the head unit switched off, or it hung) rests them for one start and tries once more; cut off again, it leaves them
  alone until Car signals is opened. Ending in good order does neither.
- **With a door open, BMW's own notice shows** (default): BMW's picture of the car and its bar "Door open." through M Track's
  windows; after the first seconds M Track's gear and speed cover the middle again and BMW's bar stays, for as long as BMW
  shows it. M Track's white warning triangle stands above it until everything is closed (BMW's own lies under a numeral).
  Covered then is what BMW shows in the middle, the rear seat-belt overview included. The red seat-belt light keeps its
  window, and BMW's telltales and Check Control pop-ups come first as always. *Diagnostics → While a door is open* can
  show M Track's bar "Door open." instead of BMW's until everything is closed, or BMW's whole display.
- **The message bar is M Track's own notice, never a replacement.** BMW's Check Control pop-up always comes first: M
  Track gives way to it. The bar (an open door; afterwards the message's name; a triangle while a message is active)
  only says what the car's own signals say, and shows nothing when they are missing. The warning at 3 °C or colder, which
  BMW's display gives in the place of this bar, is shown there from the car's outside temperature (0.5.9); it can be BMW's own bar instead, but not switched off. The door switches are read only
  where the build on the head unit could add them (Diagnostics says so); without them an open door is not shown by M
  Track, as before 0.3.3. BMW's telltales stay above everything.
- **Nothing is written to the car.** Every signal is a read-only subscription or getter. There is no coding, no
  UDS (diagnostic) request, and no change to firmware or to other apps' configuration.

## When M Track releases the cluster

It checks every 33 ms while showing (4 times a second otherwise); the frames in between only move the rev pointers. The first condition below that fails hides
every layer in the same tick: cluster-render flushes a target's changes together, so the theme goes whole. After
the conditions all hold again, it waits 1 s before showing.

| Reason (as shown on Home / Diagnostics) | Condition | Can it be switched off? |
|---|---|---|
| M Track is switched off | Home → M Track OFF. The renderer connection closes and cluster-render drops every layer at once | it is the switch |
| Off: the DISABLE file is in the app's data folder | a file named `DISABLE` exists (checked every second; a failed check counts as found) | no |
| Stopped after repeated errors | 5 errors in 10 s. Closed until M Track is switched off and on | no |
| The cluster renderer has paused M Track | cluster-render's loss guard quarantined the app (its layers made the KOMBI restart) | no |
| cluster-render is not available | no service, or one without text layers (cluster-render < 0.9.0) | no |
| The cluster refused part of the theme | an effect layer or asset in `error` (a shader the KOMBI did not compile, memory full) | no |
| BMW display restored | Home → BMW display now, until Resume or the next driving-mode change | it is the switch |
| A Check Control message | each new message (`newCCMessage`, the same message again too; not the last message read back, which is the first value after the app's start and its repeats within 10 s, or the same one again within 5 s after its provider was away; or an entry of `basicList` that becomes active: `activeState` AKTIV) gives way for 15 s; setting *While any is active* gives way as long as any entry is active (until the car reports it INAKTIV) | strict option only |
| BMW warns about the car ahead | the display data's warning colour or symbol for the cruise control (`LDM_CRITICAL`, `LDM_CAR_CRITICAL`), and 3 s after it | no |
| A door is open | a door switch reads open and the speed is above 5 km/h: BMW's display, until the door is closed. With *Diagnostics → While a door is open: BMW's whole display*, at any speed | the standstill part: setting |
| Waiting for the Check Control signal | at start, until the Check Control list has come (at most 10 s, or 1.5 s after its interface subscribed) | no |
| The cluster is showing a warning / BMW is using the cluster panel | the panel is locked, or parked behind BMW's content; M Track then waits 10 s before asking again. BMW's own list or dialog in the panel's place (the station list): M Track does not ask while it is open (at most 60 s, then the 10 s again), and is back when it has been gone for 0.2 s; every other reason in this table still comes first | no |
| No current vehicle speed | no valid `statusCarSpeed2` for 1 s (0.5 to 3 s; no saved value can go outside these bounds; after a hold-up of the app see below), or at once when the car marks it invalid | the time only |
| No current engine speed | no valid `statusEngineSpeed2` for 1.5 s, or at once when the car marks it invalid | no |
| An error | any error in a callback hides the theme at once and keeps it hidden for 2 s; the supervisor's loop always goes on | no |
| BMW's BC card (BC peek) | BC button setting "Show BMW's BC" after a press | setting |
| BMW display in this driving mode | the mode is set to BMW cluster | settings |

All of these times count on a clock that nobody sets (`mt_clock.js`): the head unit's own time jumps when the car sets it.

Speed and rpm are notified by the car only when they change. When no notification has come for a moment (rpm
40 ms, speed 100 ms), M Track asks the car (the getter, one request at a time, given up when unanswered for 2 s, backing off after failures). A speed that stops completely is
therefore released, not frozen on screen.

## If the app itself stops

- **Crash or exit:** the socket to cluster-render closes and the service drops every layer at once.
- **Hang (the Node process alive but stuck):** every effect layer's alpha (the rev brackets, dials, shift lights, gear
  and speed) follows a shared value whose own value is 1. While showing, M Track restarts an animation every
  200 ms that holds it at 1 for 1.2 s and then fades it to 0 in 0.3 s. Text layers cannot follow a shared value, so the
  colour of each one that shows something gets a fade of its own, re-armed every 1.5 s (a few at a time, those nearest their end first), holding for 3 s. If the app hangs, a KOMBI that
  plays renderer animations has the speed, gear and rpm gone 1.3 to 1.5 s later and the texts within
  1.5 to 3.3 s, and BMW's cluster shows. Until 0.5.5 the hold was 0.45 s: shorter than a busy head unit sometimes keeps an app waiting, so
  the theme could blink with nothing wrong. A frozen speed can now stand for about as long as one the car stops sending (1 s) plus the
  fade. (A text layer's colour is premultiplied in the service, so its fade ends at
  0,0,0,0: transparent, not a colour drawn added on top.) A G01's
  KOMBI was seen not to play renderer animations (adam_shiftlights, adam_mtrack). On such a car the own value 1
  keeps the theme drawn, so it never goes blank by mistake, and only a crash or exit removes it. Whether the
  G21's KOMBI plays them is a car check (VERIFICATION.md). Setting: Diagnostics → Renderer watchdog.
- **A short hold-up (0.5.9):** the head unit busy, the app 0.3 to 1.2 s late with a frame. The car's values of that time wait to be read, and at a steady speed
  the car says its speed only when asked. M Track reads what waits, asks at once and gives the answer 0.2 s before it takes the speed for lost; until 0.5.8 it hid for about 1.3 s with nothing
  wrong. This holds only where the speed was fresh when the hold-up began and only once until a new one comes, so the last speed stands for at most 1.7 s. A longer hold-up, a speed marked
  invalid or one the car had stopped sending before: released at once.
- **cluster-render dies:** the KOMBI drops its content within about 10 s (its per-client watchdog), and the
  service restarts. M Track reconnects, rebuilds and checks every guard again before showing.

## Values

- Every readout comes from a car signal. With no valid value (none sent yet, or one the car marks invalid) it reads
  `--` (dashes), the dials and brackets show no pointer (no rpm is not shown as 0, and not as OFF). Nothing is
  invented. The rev pointers move smoothly between the car's rpm values: for a moment they run on along the recent
  change, at most 150 rpm (2.5 % of the diesel's scale) past the last value, and come back to it when no new one
  follows. The shift lights go by the car's value (and their own *Light-up lead*, 40 ms by default). The car sends most values only when they change, so between messages the last valid one
  stays, as long as what sends it is there: 3 s after a provider has gone its values are dashes, too (a door or a gear is then not known). Not the Check Control's: a
  warning is over when the car says so. Speed and rpm are asked for when none came for a moment (above), and the clock runs on from the cluster's
  last time (the cluster's own --:-- is kept).
- The tyre pressures and temperatures are BMW's own TPMS values, read (never written) every 10 s, and dashes after 25 s without an answer; BMW's TPMS
  telltale and its tyre page stay the authority. The pressure unit (bar, psi or kPa) is taken from the first value
  that says it for sure (an inflated tyre) and then holds, so a flat tyre reads as one; only when all tyres say another does it change. M Track only colours a tyre amber when it is 0.3 bar under the
  car's own target pressure, and shows nothing it does not receive.
- The speed is the car's `statusCarSpeed2` (the vehicle speed). BMW's speedometer usually reads a little high by
  design. **Speed calibration** (0 to +6 %, default 0) lets the number match BMW's; it never reads below the
  vehicle speed.
- The demo plays simulated values only while the car is parked (speed ≤ 3 km/h, in P or N, speed signal fresh; no
  gear known is not parked), marked **DEMO** on the cluster, and stops the moment the car moves. The test pattern has
  the same rule, gives way for every reason the theme does (a Check Control message, BMW's list, ...), and fades with the watchdog like it.
  *BMW display now* ends both.

## Before driving with it

Run the parked checks in [VERIFICATION.md](VERIFICATION.md) first. Do not change settings while driving.
