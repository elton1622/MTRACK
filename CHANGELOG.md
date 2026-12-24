# Changelog

## M Track 0.6.0 (2026-12-24)

- **The low outside temperature warning is BMW's own bar**, seen through M Track like BMW's "Door open.". The bar 0.5.9 drew itself is gone. When it gets
  3 °C or colder, or a drive starts that cold, M Track opens the window under the speed for 20 s; the gear, the speed and everything else stay.
- *Diagnostics → BMW's cold warning stays* sets the time (5 to 30 s). It takes the place of *Warning at 3 °C or colder*.
- The name of a Check Control message, which M Track writes in the same place, waits until BMW's warning has had its time.

## M Track 0.5.9 (2026-12-24)

- **Calmer rev pointers.** At a steady speed the engine's revs wander a little all the time, and the pointers followed every bit of it. Now they settle
  on small changes and stay quick on big ones: in a simulated steady cruise they move about a fifth as much as before, and a gear change or a pull is
  still followed closely. *Appearance → Rev pointers → Quick* follows more closely. The shift lights still use the engine's own value.
- **A new speed limit comes with a motion.** M Track's own sign draws together, and the new one opens a little past its size and settles, with a soft
  glow that fades within about a second. BMW's own sign, where it shows, stays as BMW draws it.
- **The warning at 3 °C or colder shows.** BMW's display gives it in the bar under the speed, which M Track covers. M Track now shows it in a
  bar of its own like that of an open door: a snowflake and the outside temperature, for 12 s, once when it gets that cold (or a drive starts that cold), and again
  only after it was 6 °C or warmer or the car was parked. An open door and a Check Control message come first. *Diagnostics → Warning at 3 °C or colder* can show
  BMW's own bar through a window instead.
- **No more blinking away when the head unit is busy for a moment.** After about a second in which the app could not run, M Track took the speed for lost, because it
  had not read or asked for it meanwhile, and hid for about 1.3 s. Now it reads what is waiting, asks the car at once and hides only if there is no answer within 0.2 s.
- *Diagnostics → Car signals → Display* also notes the Check Control messages, when the warning is due, and what BMW's display shows in the minute after it.

## M Track 0.5.8 (2026-12-23)

A pass through all of the code. Nothing here changes how the cluster looks; everything below was wrong or could go wrong.

**The Store's build is quicker.** The head unit tried each group of the car's extra signals with a run of its own, some 3 s each: 15 runs and
39 s on the G21 with 0.3.8. All of them are now tried at once, which makes 2 runs where nothing is refused, as it seems to be there; only what is refused
is still looked for step by step. How long it takes on the car is to be seen. A run that is cut off no longer counts as a refusal.

On the cluster:

- **The head unit's clock may jump** (when the car sets it after a start) without M Track taking the newest speed for an old one and giving
  way for a moment. All ages and waits now count on a clock of their own.
- **Values that have ended go.** Tyre pressures the car stops answering for turn into dashes after 25 s, and so do the values of a part of the car that has gone
  silent for good, after 3 s. Before, the last ones stayed for ever.
- **No BMW sign beside the rev bracket** in the moment before M Track draws its own from the car's second source of limits.
- **An old Check Control message** that the car reads back when that part of it comes up late is no longer taken for a new one, and an empty one is none.
- **The texts stay lit when the head unit is held up**: after a pause all of them were renewed at once, and could run out together a moment later.
- The needles start from the car's own revs when the demo ends. *BMW display now* also ends a demo and the test pattern, and the test pattern fades with the
  watchdog and gives way as the theme does.
- The average consumption is the one since the reset, never another trip's in its place. A changed pressure unit is followed. The mph line makes room for the bar of an open door.
- A signal that could not be subscribed at the start is tried again every 15 s, and a question the car never answers no longer stops the asking.

On the centre screen:

- **The iDrive knob works in the lists that open over a page** (a setting's values, Car signals), starting at the value in use; pushed left, it closes the list and stands where it was.
- **Every setting has its row**: *Bottom row* (Appearance) and the last ones of Diagnostics had no room. A second tap no longer
  presses what lay under a list. Long texts are made to fit or go on in the next line instead of being cut.
- **"Start with the car" off means off**: M Track starts when you open it. Before, it started with the car all the same.

The emulator's scenarios now check what is drawn, not only that M Track shows.

## M Track 0.5.7 (2026-12-23)

- **The shift lights have a soft halo**: one around all the lit ones of a side, in their colours, and each light is brightest along its middle. Before, it was
  hardly visible, with a dark gap at every light. Unlit ones stay dark, and at night the halo is dimmed with the rest.

## M Track 0.5.6 (2026-12-23)

From a photo of 0.5.5 on the G21: the cruise control's picture works there, with the car ahead, two steps and the set speed.

- **The cruise control's picture is a little smaller** (13 %), and **it glows**: the bars are brightest along their middle and light the
  surface around them, the car's bumper and a little of the panel; the tail lights and the symbol have a soft glow too.
- **It moves**: the surface opens when you switch the cruise control on, the car ahead comes nearer when one is found and drives off when it is
  gone, a bar grows with each step, white and green change over a moment. While it holds the speed, a light runs up the bars to the
  car every 3 seconds. *Appearance → Cruise control in the tyres' place* has *On, with motion*, *On, still* and *Off* (it replaces 0.5.5's switch, and starts at *On, with motion*).

## M Track 0.5.5 (2026-12-23)

- **The active cruise control shows in the tyre pressures' place while it is on**: the car ahead, the distance under it with a bar
  for each step you have set, and BMW's symbol with the set speed in LIM ASSIST's place. Green while it holds the speed, white while
  it does not. Switched off, the tyre pressures are back. M Track draws all of it: BMW's own picture lies under the left
  rev bracket, so no window can show it. *Appearance → Cruise control in the tyres' place while it is on* turns it off.
- **BMW warns about the car ahead: BMW's own display at once**, whatever that setting says.
- **No more flicker when the head unit is busy.** If the app came a third of a second late with a frame, the cluster began to
  fade M Track out, as it should when an app hangs, and had it back a moment later. It now waits 1.2 s. That this is the flicker seen on the
  G21 while driving is likely, not proven.
- **Far less work for the cluster beside the picture**: M Track renewed that fade for each of its 49 texts every second, all at once. Now only for
  those that show something, a few at a time.
- **Readouts keep their value for half a second** when the car marks it invalid for a moment (a gear between two gears, the driving
  mode), and day or night must last two seconds before M Track dims or brightens (a bridge). Without a speed or engine speed BMW's display
  comes at once, as before.
- ***Diagnostics → Car signals → Display* says what a flicker was**: when M Track stood still and for how long, when and why it hid, and
  when the display or the connection was lost.

## M Track 0.5.4 (2026-12-23)

- **BMW's green lane symbol shows at the top left.** M Track covered it. It is BMW's own symbol, through a window at its place
  (as AUTO H has at the top right), so it also shows whatever else BMW says there, in BMW's colours.
- **S instead of D, more surely.** M Track shows S (or M) beside the gear when the car says that the gearbox is in it. It
  now knows more of the names the car may use for that, and *Diagnostics → Signals* has a new row, `gearProg`, with what the
  car says as it says it. Which name the G21 sends in S has not been seen yet.

## M Track 0.5.3 (2026-12-23)

- **COMFORT+ is a driving mode of its own**: with its name on the cluster and its own choice of display (*Driving modes →
  COMFORT+*). Before, M Track took it for COMFORT. Until you choose, it shows what COMFORT shows. The page also says how the
  car itself names the mode.
- **No second speed-limit sign beside the rev bracket after the start.** For the first 20 seconds or so BMW's own sign showed there, until
  M Track read the limit and drew its own under the tyre pressures. M Track now reads the limit about a second after it
  shows, and leaves that place black until the car has answered. LIM ASSIST comes sooner too. A car that never sends its limit
  gets BMW's sign after a few seconds, as before.

## M Track 0.5.2 (2026-12-23)

From two photos of 0.5.1 on the G21, and from scrolling the station list with the steering wheel.

- **The bright line of BMW's bar is whole.** BMW has two bars while a door is open: "Door open.", and the taller seat-belt
  overview, whose line is 13 px higher. M Track's window began at the lower one and cut the other's line off. It now
  begins at the higher one, and M Track's triangle has moved up to make room. Above "Door open." a thin strip of BMW's
  map can show.
- **BMW's station list is left alone while it is open, and M Track is back as soon as it has closed.** The list opens in
  M Track's place on the cluster, and only one of the two can be there. Before, M Track asked for the place every 10 s:
  it could push an open list away, or stay away for up to 10 s after the list had closed.
- **New list: *Diagnostics → Car signals → Display***: what BMW's cluster shows, slot by slot, and what changed when, with the
  doors. It says for how long BMW last took the display, and for what.

## M Track 0.5.1 (2026-12-23)

From two photos of 0.5.0 on the G21.

- **An open door looks as BMW draws it: BMW's own car and BMW's own bar "Door open."** (*Diagnostics → While a door is
  open: BMW's car and bar*, the default again).
- **When BMW's car goes, BMW's bar stays, and M Track's gear and speed are back in the middle**, as when driving. Before,
  M Track's own bar took its place at that moment. The window onto BMW's bar follows the bar's upper edge, measured on
  photos, so the map above it stays covered.
- An installed M Track goes back to this setting once; M Track's bar is still there to choose.

## M Track 0.5.0 (2026-12-22)

On the G21, 60 frames a second looked slower than 30.

- **About half the work for the cluster in every frame.** The KOMBI draws the whole panel again whenever a rev pointer
  moves. Two thirds of that was the background, one heavy layer over the whole panel. It is now three layers side by
  side, each with the work of its own part, and the rev brackets skip the empty area beside the band. The picture is the
  same.
- **No frames that nobody can see.** The rev pointers move in quarter pixels. At idle and at steady revs most frames moved
  them by less, and the KOMBI drew everything again for each.
- **30 frames a second is the default** (*Appearance → Rev brackets' motion*); 60 is still there to try. An installed
  M Track changes to the new default once.

## M Track 0.4.9 (2026-12-22)

- **BMW's own picture of the car is back while a door is open**; the car M Track drew itself in 0.4.8 is gone.
- **BMW's map no longer shows behind it.** BMW takes its picture away after a while, and neither can M Track keep it nor
  does the car say when it goes. So M Track closes its windows 8 s after a door opened and shows its gear and speed
  again. *Diagnostics → BMW's car picture stays* sets the time (3 to 30 s). Another door opened starts it anew.
- **"Door open." stays until everything is closed**, in M Track's bar with the doors marked. The bar covers BMW's
  bottom row, so no cut mileage and no pieces of lines show. *Diagnostics → While a door is open* can show BMW's own bar
  instead. An installed M Track changes to the new default once.
- The tailgate and the bonnet are not shown any more: that belonged to the drawn car.

## M Track 0.4.8 (2026-12-22)

From three photos of the G21 with a door open.

- **The car with its open doors stays until everything is closed.** BMW takes its own door picture away after a while
  though the door is still open, and then its map showed through M Track's middle. M Track now draws the car itself: the
  open doors in red with a bright edge, the bar "Door open." under it, the speed small above. No window onto BMW's
  middle is open any more, so nothing of the display behind shows.
- **No shadow on BMW's mileage, no pieces of lines beside it.** They were BMW's bottom row, cut by the lower window's
  soft edge, and are covered now. The round window for BMW's speed-limit sign closes too while a door is open, and
  when the car says that there is no sign.
- The tailgate and the bonnet are drawn as well, if the car's central-locking signal names them. Their names on the G21
  are not known yet: the app's log now writes the name of everything that opens (`open: ...`).
- *Diagnostics → While a door is open* has the new choice *M Track's car, until closed*. It is the default, and an
  installed M Track changes to it once. BMW's own picture stays available; its lower window now reaches the panel's
  foot, so the mileage is whole there.
- Above 5 km/h with a door open, BMW's whole display takes over, as before.

## M Track 0.4.7 (2026-12-22)

- **LIM ASSIST shows on the G21, left of the tyre pressures, with the set speed under it.** The photos of the Limiter list
  gave this car's signal: the cluster's own display data (`DisplayDataServer`) names BMW's limiter symbol, its colour
  and the set speed, and all three changed in the same second each time the limiter was switched. M Track now reads them.
  Green: the limiter is on. Off: no symbol.
- White, for a limiter that stands by or is overridden, follows the names BMW has for these colours. The drive had the
  limiter only on or off, so white is still to be seen on the car.
- The state ends when the display data stops for 5 s while the car moves, or when its provider goes away.
- The build no longer adds the interfaces 0.4.5 read to search for that signal, so it is shorter, and M Track no longer
  handles the thousands of messages they sent. *Diagnostics → Car signals → Limiter* stays.
- The nine centre-screen pictures in `screenshots/centre/` were empty in 0.4.6; they are retaken.

## M Track 0.4.6 (2026-12-22)

- **The oil dial's grey fill has one thin dark line, not two.** The upper one, under the needle, is gone.
- The light edge along the oil dial's fill is back. 0.4.5 took that away instead, which was the wrong line.

## M Track 0.4.5 (2026-12-22)

- **The oil dial has no second line.** The light line along its fill, inside the scale, is gone: BMW's temperature dial has
  none. The fuel dial keeps it, as BMW's has it.
- **LIM ASSIST: why nothing shows on the G21, and the search for its signal.** M Track reads the limiter's state from
  `TrafficSignDisplayControl`, and photos of 0.4.4 show that this car has no such signal. The cluster's own display data
  (`DisplayDataServer`, with the gear, the speed and the revs) is there, but M Track closed it because it comes 12 to 21
  times a second. It now stays open. LIM ASSIST itself still shows nothing on such a car until its signal is known.
- ***Diagnostics → Car signals → Limiter***, a new list to photograph: every value with a name about the limiter or the cruise
  control, the display data whole, what changed in it and when, and every such name in the head unit's interface list.
- A big signal is recorded member by member: a state that changes now and then is kept with the time and the car's
  speed, a measurement that changes all the time is left out.
- The build also reads up to 8 more interfaces that may say the limiter's state, each tried first as before. If
  one sends the same structure as BMW's own signal, LIM ASSIST is drawn from it.

## M Track 0.4.4 (2026-12-22)

- **The revs move at 60 frames a second instead of 30, evenly and with less delay.** The limit was M Track's own loop:
  it was written for a display service that passes changes on 30 times a second, but cluster-render passes them on at
  once. On a simulated pull with an rpm from the car every 100 ms, each frame's step varies by a tenth instead of a
  third, and the pointers are 82 ms behind the engine instead of 102.
- Between the car's rpm values the pointers now run on along the recent change (at most 150 rpm past the last value)
  instead of stopping and starting with each one. A gear change or a lifted throttle drops the old direction at once.
- The car is asked for the rpm when it has sent none for 40 ms, and for the speed after 100 ms (both 200 ms before).
  Where the car answers with new values, the pointers are about 32 ms behind.
- Both brackets reach the cluster in the same frame. The safety checks run as often as before.
- *Appearance → Rev brackets' motion* goes back to 30 frames a second. *Diagnostics* has a `Revs` row: the frames a
  second, the longest wait between two, and how many new rpm values a second the car gives.

## M Track 0.4.3 (2026-12-22)

- **The dials' needles stand in the dial's perspective, like BMW's.** They were straight bars with a square foot and
  looked flat. Measured on seven photos of BMW's needle from cold to full: the foot is cut along the scale line, the bar
  is steeper up to a fold about a third of the way in and flatter after it, widest at the fold and narrower at the tip,
  its underside darker near empty, with a thin dark gap to the fill. All of that changes with the reading, as on the car.
- The fill's light edge keeps its width around the corner and stays light longer on its way in.
- **The limiter's set speed under LIM ASSIST**, in the symbol's colour. It is `valueRequestedSpeed` of the same signal,
  which has not been seen on the G21 yet: a number no limiter can be set to, a speed BMW's display does not show, or the
  cruise control's or hill descent's leaves the symbol alone.
- *Diagnostics → Car signals* names the set speed and the number as the car sent it.

## M Track 0.4.2 (2026-12-22)

From photos of 0.4.1 and of BMW's own cluster on the G21.

- **The fuel and temperature dials are drawn like BMW's own.** They were bulky: a rail, an outer hairline, a dark
  channel and a heavy foot. Now, traced from two photos of the G21's display (to 1 px): one slim white line with the
  notch at the half mark, the ends coloured in the same stroke (red at empty; blue at cold and red at hot), thin ends
  fading out past the corners, short free ticks, a slim orange-red needle and a grey fill with one light edge and two
  separators. "1/2" is a fraction, `DIESEL` stands under the pump, and the temperature dial has no figures and says
  `COLD` while the oil is under 70 °C. It still shows the oil's temperature (from 53 to 152 °C); the figure itself is in
  the drive overview.
- **LIM ASSIST left of the tyre pressures.** M Track's own symbol, level with the tyre block's cross: white in standby,
  green while it limits, `LIM` alone without Speed Limit Assist, gone when it is off. The state comes from the car's
  `displayDriverAssistanceLongitudinal`; no value of it has been seen on the G21 yet, so what each means is taken from
  its names. While the car does not say it, nothing is drawn, and *BMW's own LIM ASSIST* opens the window onto BMW's
  symbol as before. *Appearance → LIM ASSIST* turns it off.
- *Diagnostics → Car signals* says what LIM ASSIST shows and why. The history leaves out the counter and checksum some
  signals carry, so it keeps real changes only.
- A sign or limiter state that arrives while its signal is still being subscribed is kept.

## M Track 0.4.1 (2026-12-22)

- **The speed-limit sign no longer stays off after the head unit was switched off at the wrong moment.** The app marks
  the 10 seconds in which it subscribes the car's speed-limit signals, so that a crash there is not repeated at every
  start. Being cut off in them (20 to 30 s after the app's start) counted as a crash, and the signals, and with them M
  Track's sign, stayed off until *Car signals* was opened. Now only a real crash does that; after a cut-off the
  start after next reads them again, and a second one in a row leaves them alone.
- The pictures show the sign where M Track draws it; one shows BMW's own, for the limits left to it.

## M Track 0.4.0 (2026-12-22)

- M Track's own speed-limit sign sits centred under the tyre block: 9 px further right.

## M Track 0.3.9 (2026-12-22)

From eleven photos of 0.3.8 on the G21: the Types list, whole, and the Live values.

- **M Track's own speed-limit sign reads the car's real signals.** `displaySpeedLimitAndNoPassingRestriction` (what
  BMW's display is told to show) and, beside it, `TrafficSignRecognition`, as the G21 defines them (`mt_sign.js`). It
  replaces the reader of a format this car does not have. Only a plain limit in km/h moves to the left panel; one with a
  supplementary sign (rain, time, trailer, ...), an uncertain sign, a no-overtaking sign beside it or anything marked
  invalid stays with BMW's own sign, and so does a limit on which the two signals differ. When BMW asks for its speed
  warning, M Track's sign flashes too.
- **How `displaySpeedLimit` counts settles itself.** The list says it is a number, not whether that is km/h or the class
  the other signals use (x 5 km/h). 18 can only be the class of 90, and 90 only 90 km/h; until a sign like that has
  come, an ambiguous figure (10: 10 or 50) is not drawn. Once settled it is kept.
- **On the G21, parked, none of the sign signals had sent anything.** The lists now say why: which providers this car has
  now, which were seen before (kept across restarts, so one drive tells) and which never. The first line says what M
  Track's sign shows and, if none, the reason.
- **The search is exact now, and looks deeper.** It took *Acceleration*, *UserAccounts* and *ACCompressor* for ACC
  (cruise control), so 0.3.8 listened to the car's acceleration all the time, many times a second, for nothing.
  Those are gone. A signal whose name says nothing is found by the members of its type, German names included. Anything
  that still floods (over 12 a second) and is no source of the sign is closed.
- Types: the value for "none" is shown as such, not as raw text.

## M Track 0.3.8 (2026-12-22)

From seven photos of the G21's *Diagnostics → Car signals → Types*. 0.3.7 installed there: the build's trial ran on the
head unit (31 runs, 104 s) and BMW's interface generator took the door switches, the messages' names and 23
speed-limit signals.

- **Types shows the types.** The head unit's list names a signal's type by reference, and the page printed the
  reference. It is resolved now, down to the members and the names of their values. BMW's own sign comes first:
  `TrafficSignDisplayControl.displaySpeedLimitAndNoPassingRestriction`, with every value name, on the first page.
- **The lists start with what matters.** Live values and History are in the same order, and long values are no longer
  cut short. What the build left out comes after the list, a line each.
- **Why 0.3.2 did not install, and a shorter build.** The list has getters without an id (the driver-assistance
  settings); BMW's generator refuses an app that asks to read one, and the build asked. It no longer does, and leaves
  those settings out altogether: about 13 runs on the G21 instead of 31. The trial still proves itself first on what
  0.3.2 asked for.
- The door switches and the Check Control messages' names are part of the app's signals now, not candidates: the G21
  installed with them.

The speed limit sign cannot show on the G21 yet: 0.3.6 reads a field `displaySpeedLimit`, which this car does not have.
Its own field is the one above; its members decide how to read it.

## M Track 0.3.7 (2026-12-21)

A review of 0.3.3 to 0.3.6. Every item was reproduced first and has a test now.

- **No false Check Control message at start.** The car's last message is read back when the app starts, and the kit
  reads it two or three times. Since 0.3.3 only the first of these was known as old, so the next one made M Track give
  way to BMW's display for 15 s at a start, and again whenever the messages' provider came back. A repeat within 10 s
  of the start, or just after the provider was away, is now read back; the same message sent again later is still new.
- **The message bar names the right message.** The name was taken from the end of the cluster's list, which can be an
  older message. It is the newest message's now, and once that one is over, the one still active.
- **The triangle is red while any red message is active.** It followed only the newest named message: a newer amber
  one turned it amber, and a red one that was over kept it red.
- **The speed limit sign stays put.** One failed read made it jump to BMW's place for about a second; it is asked again
  now and runs out after two seconds without an answer. A limit the car only notifies, with no way to read it again,
  is not drawn: the sign would have shown for two seconds after each change and jumped back.
- **The speed-limit signals are not switched off by mistake.** Turning the car off within about 30 s of the start left
  the mark of a crash, and the signals (and with them the sign) stayed off until Car signals was opened by hand. Only a
  hang or a crash leaves it now.
- **The centre-screen preview** drew the gear and a second speed where the cluster shows BMW's door picture, and left
  out the message bar's line, its car and the triangle.
- Three-figure limits (100, 120, 130) sit in the middle of the sign (they were 2.5 px low).
- The recorded signal history is written whole even when the car is turned off during a save.

## M Track 0.3.6 (2026-12-21)

- **Appearance → Speed limit sign** now draws a compatible current km/h reading on the lower edge of the left
  panel, including in the centre-screen preview. Missing, stale, conditional or unsupported readings leave BMW's
  sign in its original position. Tested with simulated values only.
- **Diagnostics → While a door is open → BMW car + M Track notice** keeps BMW's own car and replaces only the
  lower notice with a curved silver edge, graphite shading and the English text “Door open.” The overhead icon
  shows which doors are open. The triangle follows the Check Control warning colour.
- BMW's localized display remains the default. Check the notice and seat-belt overview for overlap while parked.

## M Track 0.3.5 (2026-12-21)

From three photos of the G21's own display with a door open.

- **With a door open, BMW's own door picture shows.** The car draws it in the middle of its display: the car in 3D
  with the open door red, the rear seat-belt overview when it has one, and the bar "Door open.". M Track now opens
  two windows onto it while a door is open (x 716-1204 from y 272, x 694-1226 from y 456 to 700: between the
  brackets' numerals, from "0" to "0") and takes its own gear, speed and mode out of the way; the speed stands small
  above the picture, BMW's gear letter stays in the bottom row. It is BMW's drawing, in the car's own language, not a
  copy. Above 5 km/h with a door open M Track still gives way altogether.
- **Diagnostics → While a door is open** chooses: *BMW's door picture* (default), *BMW's whole display* (M Track
  gives way while a door is open), or *M Track's own bar* (0.3.4's line, car and text). The demo keeps M Track's
  bar.
- **Diagnostics → Car signals → Types**: how the car says each speed-limit signal, from the head unit's own
  interface definitions: the members of every related signal and the names of its values (for example a figure with
  a unit, or a list of sign names). Parked, no drive needed. With it the sign can be drawn where the M cluster has
  it; until then BMW's own sign shows at BMW's place.
- The test pattern outlines the door windows (violet).

## M Track 0.3.4 (2026-12-21)

The door message and the speed-limit sign, against two photos of BMW's own M cluster (one with a door open, one of
the left wing with a recognized limit).

- **The door message as the M cluster draws it.** 0.3.3's framed box was not it. Now: a line between the brackets'
  "0"s, at their lower half, whose ends turn down and fade; under it, in the bottom row where the mode stands
  otherwise, the car in plan view with each open door swung out, and the message (*Door open*, or a Check Control
  message's own name); the warning triangle above the line's right end, beside the right "0" (white for a door, amber
  or red while a Check Control message is active). The mode and OFF make room while it shows.
- **M Track's own speed-limit sign where the M cluster has it**: on the left wing's bottom edge, between the fuel
  dial and the bracket. The car draws its own sign under the panel at its own place and that cannot be moved, so M
  Track has to draw the sign itself, and for that it must read the limit from the car. The sign is drawn and placed
  (the demo shows it: 50, 90, 120); while it shows, BMW's window is closed. **On the road BMW's own sign still shows
  at BMW's place**: how this car says a limit is not known yet, and M Track draws no limit it is not sure of.
- **The car's speed-limit signals are recorded.** The signals the build added are now read in the background
  (read-only, 20 s after the start), and each change is kept with the time and the car's speed: *Diagnostics → Car
  signals → History*, saved across restarts. After a drive past a few signs, one photo of that list (parked) tells
  the format, and the next version draws the sign from it. These signals were never subscribed on this car before:
  a start that ends while they are being subscribed leaves them alone the next time (until the list is opened).

## M Track 0.3.3 (2026-12-21)

**0.3.2 did not install on the G21.** BMW's app manager refused the update (`UPDATE_FAILED:
generateSomeipInterfaces`) and the Store kept 0.3.1. The 0.3.2 build added the car's speed-limit interfaces as it
found them in the unit's interface list, and BMW's interface generator, which the app manager runs at install, does
not take all of them.

- **The build tries each signal before it asks for it.** `app.json` "signals" is again exactly what 0.3.1 installed
  with, and the kit's build reads nothing else. On the head unit, `tools/build_app.py` runs BMW's own interface
  generator (the one the app manager runs; the kit's `oapgen` loads it from the unit's firmware) on the app's manifest
  with one candidate added at a time, and adds only what generates. Candidates are the car's speed-limit signals and
  `app.json` "signalsToTry" (the door switches and the Check Control messages' names, below). The trial has to prove
  itself first: it must take what 0.3.1 installed with and refuse what 0.3.2 added. If it does not, or cannot run,
  nothing is added and the app asks for exactly what 0.3.1 did.
- **Diagnostics → Car signals says how that went**: the trial's result, what was added, and each signal left out
  with the generator's own words. A photo of it tells what the car refuses.
- **An open door shows.** With M Track on the cluster, opening a door showed nothing: BMW draws its door picture
  under the panel. M Track now reads the door switches (`DoorsWindowsRoofMirrors`, read-only) and shows a message bar
  between the brackets' feet, as the M cluster has it: DOOR OPEN and a small car with the open doors marked. With a
  door open above 5 km/h, M Track gives way to BMW's display.
- **Check Control messages by name.** A new message still makes M Track give way to BMW's pop-up for 15 s. Back
  again, the bar shows the message's own name (from the cluster's `ccList`, accents dropped) for 20 s, and a warning
  triangle stays in the bar's place for as long as any message is active (red for a red message).
- **The same message again is new.** Since 0.2.1 a message with the id of the last one was taken as read back, so
  a second identical message did not give way. Now only the first value after the app's start (the last message, read
  back) is not new; every later one is.
- A signal the build left out is not subscribed (the app looks in its own interface configs first).
- Diagnostics' signal table shows all 29 rows (doors and the last message's name are new).

## M Track 0.3.2 (2026-12-21)

The G21's interface list (Diagnostics → Car signals, 0.3.1) names signals for the recognized speed limit
(`TrafficSignDisplayControl`, `FASuS`, `CCP` and others). This version reads them, so the next can draw the sign and
LIMIT where the M cluster has them.

- **The build finds them on the head unit.** Which interfaces a car has, and their full names, differ between cars
  and firmware versions, so `tools/build_app.py` (now the Store's build entry) looks them up by name in the unit's own
  interface list and adds them to the app's signals: read-only (getters and notifications, never a setter or a
  method), marked optional, and checked again by the kit's build. Anything unexpected and it builds as before.
- **Diagnostics → Car signals** has two lists, a page at a time: **Live values** (each of those signals with the
  newest value the car sent, as it came) and **Names** (every related name with its full interface name; 0.3.1 cut
  them short). The signals are subscribed only while the list is open.

## M Track 0.3.1 (2026-12-20)

From photos of 0.3.0 on the G21.

- **The side dials' lines.** As on BMW's M dials, the fill now has a crisp white edge line, with an even dark channel
  (14 to 16 px) between it and the scale, and faint separators across the fill at the quarters. The needle's path moved
  a few pixels inward at the top for the even channel.
- **SPORT INDIVIDUAL inside the wing.** The overview's top line ran past the right wing's contour (the wing bows
  inward at that height). A line too long for its room is now drawn just enough smaller (SPORT INDIVIDUAL: 82 %), on
  the same baseline, 12 px inside the contour. A test checks every mode and gear name.
- **BMW's speed-limit sign shows.** The KOMBI draws the recognized sign under the panel, at the foot of its own
  speedometer (measured on two photos of the G21's display: the ring x 489-582, y 575-665). M Track leaves a round
  window there, just left of the left rev bracket's foot. *Appearance → BMW's speed limit sign* closes it. With no sign
  recognized, a short stroke of BMW's bottom line shows in the window.
- **LIM ASSIST, as an option.** BMW draws it in the middle of what is M Track's tyre block (x 307-361, y 365-412), on
  its grey dial face. *Appearance → BMW's LIM ASSIST* (off by default) opens a window there; the tyre block's car and
  cross then make room and its columns stand 16 px further apart.
- **Not yet: the sign and LIMIT where the M cluster has them** (at the foot of the left wing). The car draws them
  itself, at its own places, and they cannot be moved; to draw them there M Track must read the limit from the car, and
  no signal for it is known. **Diagnostics → Car signals** lists the names in this head unit's own interface list that
  may carry it (one file read, nothing subscribed): a photo of that list is what the next version needs.
- The test pattern outlines the sign's and LIM ASSIST's windows too.

## M Track 0.3.0 (2026-12-20)

- **A new app id: `markwwd_mtrack`.** The car's Store sees this version as a new app. **Remove the earlier M Track
  first** (Store → M Track → Remove), then install this one: two copies would both try to draw on the cluster. Settings
  start from their defaults (they belong to the app id).
- Every file and module carries the M Track name (`mt_*.js`, the emulator's `MTRACK_*` variables, the setting value
  `mtrack` for "M Track" in the driving-mode and BC settings); logging id `OAMT`.
- **Fixed:** after a signal's provider came back, M Track could hand the cluster back to BMW for a second. Its getter
  had failed while the provider was gone and kept backing off for 2 s, longer than the speed and rpm timeouts, so a value
  that then held still (speed while stopped) went stale. A value that arrives by itself now ends the back-off.

## M Track 0.2.1 (2026-12-20)

A review of all the code. What it fixed, most important first:

- **Safety: a hung app's text now fades.** The watchdog's text fade ended on the colour with alpha 0, but
  cluster-render's text colour is premultiplied, so a KOMBI playing it would have drawn every label added on top at
  full strength instead of hiding it. It now ends on 0,0,0,0, and every text layer is armed (an empty or hidden one
  too, so a string that appears later is never left on an ended fade). The emulator now draws text as the service
  does, so it would show this.
- **Safety: one error no longer stops the supervisor.** A tick that threw ended the loop for good: the theme stayed
  up with frozen values and no guard ran again. The loop always goes on now, and any error hides the theme at once.
- **Safety: the test pattern gives way like the theme.** It ignored Check Control, *BMW display now* and the other
  release reasons and covered the panel (where the KOMBI draws Check Control pop-ups). It now follows the same decision.
- **Safety: speed or rpm marked invalid release at once**, not after the 1 s / 1.5 s timeout.
- **Safety: the parking-brake light's window is always open.** *BMW's AUTO H* (setting) now closes only AUTO H's.
- **The badge window was not where 0.2.0 said.** The settings' defaults were still 900 / 90, and they win: the window
  sat at x 900-1044, y 90-160, so the top of the M mark was cut. Defaults 886 / 64 now, reset once on update.
- **Check Control** read as BMW's own apps read it: `basicList` entries `{ ccmId, activeState }`, active from AKTIV
  until INAKTIV (an inactive entry no longer blocks *While any is active*; a replaced or re-activated message counts
  as new); the same `newCCMessage` read again when its provider comes back is no longer a new message; at start M
  Track waits for the list until it comes (at most 10 s) rather than 3 s.
- **Kill file:** a data folder that cannot be checked counts as the file found, as SAFETY.md always said (it read as
  absent).
- **Engine type:** an invalid or unknown `typeEngine` (15, 0, 1-3 ...) no longer selects the petrol scale on the
  diesel; the kit's table is used.
- **Tyres:** the pressure unit is taken from an inflated tyre and then held, so a flat tyre reads as one (it read
  `--`, or in kPa cars as a high value), and one stray value no longer turns every temperature to Fahrenheit.
- **Night dimming** keeps night through the car's "no change" value, and takes the numeric values too.
- **Watchdog switched off while shown** stops the fade already armed (the theme faded away on KOMBIs that play it).
- **Clock:** the cluster's --:-- is kept, and the time runs on from the cluster's last value (it froze when the car
  did not send every minute).
- **The oil dial** shows its zones: blue fill while cold (under 70 °C), amber from 130 °C, red from 140 °C.
- **Smaller:** an invalid gearbox stage hands over to `DataPowerTrain2` (no old letter stays); the demo and the test
  pattern need P or N (no gear known is not parked); D1-D9 by name (`_4`); mph by number in the BC average speed;
  *BMW display now* survives a mode missing for a moment; a backward clock step no longer stretches a BC peek, the
  watchdog test or the shift-light look-ahead's history; the scale on the pages is the current one while M Track is
  off; the cluster output can restart cleanly and an error of the test pattern no longer stops the theme.
- **Centre screen:** tapping a picker option now chooses it (the backdrop took every tap); a page whose tab throws
  keeps its touch targets; Appearance's last row and Diagnostics' *Start with the car* fit on screens without
  room below the page; the engine line says "(set)" when the engine is chosen by hand; the preview and the Shift
  lights strip follow *Shift lights* off and the mono colour; the version comes from app.json.
- **Test pattern** outlines all four windows where the theme has them (it now also shows the (P) and follows the
  badge-position settings).
- **Emulator** closer to the real cluster-render: a quarantined client is ignored until the next ignition cycle, an
  unwanted parked or waiting panel is released, refs, field ranges, frames and the limits are checked as the service
  checks them, a glyph refusal hides the text, binds and links to names the shader lacks are refused, speed and rpm
  are sent only when they change and the tyres only through the getter (as the car), `basicList` in the car's shape.
  Scenario runs wait for M Track to show before each scenario and never leave the emulator running.
- **Docs** brought in line with the code (layer counts, sizes, the zoom points, the badge window, the German Store
  text, the old name in a few places).

## M Track 0.2.0 (2026-12-20)

From this version every update goes to the repository's `main` branch.

- **Fixed: N in D.** At a standstill in D (Auto Hold holding) the centre showed N. The selector letter is
  `statusGearboxDrive`'s stage; `DataPowerTrain2` (the engaged gear, N while the gearbox idles at a stop) overwrote it.
  It now only fills in what `statusGearboxDrive` does not send. Both readings show in Diagnostics (`gearBox`,
  `gearSel`); an emulator scenario and two integration tests keep it so.
- **Bigger:** the whole layout is drawn 10 % larger (`ZOOM`): every layer placed larger about the centre while its
  shader keeps its design coordinates, so nothing moves against anything else; the side blocks grow about (720, 620)
  and its mirror, the range's pump stays in the background's bottom row; the bottom row keeps BMW's strip with larger text (27 px figures); the shift lights and the windows onto
  BMW's drawing keep their places.
- **AUTO H without BMW's rim:** two windows now, one for AUTO H and one for the (P), measured on the G21 (AUTO H x
  1777-1874, y 175-202; the (P) x 1840-1906, y 214-258); BMW's rev-counter rim between them stays covered.
- **The whole badge:** its window is x 886-1030, y 64-134 (the G21's M mark spans about x 912-1005, y 85-119), and
  BMW's map frame under it stays covered.
- **Icon:** in the manner of iDrive 7's own icons: the two rev brackets in chrome and graphite with red pointers and
  the centre rule, on transparent (no BMW logo or M stripes).

## M Track 0.1.4 (2026-12-20)

First drive with the theme on the car (0.1.3 works on the G21: the car's own M badge shows through its window).

- **AUTO H visible:** the background leaves a second window at the top right where the KOMBI draws BMW's Auto Hold
  indicator (green AUTO H over a (P)) and the parking brake light, so they show through M Track as the badge does.
  Placed from Cockpit+'s measurement (G30) and checked on the G21's photos (the red (P) at x 1834-1895, y 220-260);
  its left edge stays clear of BMW's rev-counter rim. *Appearance → BMW's AUTO H and parking brake* closes it;
  outlined in cyan on the test pattern.

## M Track 0.1.3 (2026-12-20)

Second car test (0.1.2): still BMW's cluster. Diagnostics named the cause: `font:lbl: a font's glyphs are
code:x,y,w,h,left,top,advance`, then `text clock: no such layer`.

- **Fixed:** cluster-render takes a font's glyph table and kerning in whole numbers only. M Track sent the baked
  advances and kerning to two decimals (`37.12`, `-2.6`), so the service refused both fonts, made none of the 44 text
  layers, and M Track (rightly) gave way. The metrics are now rounded once when the fonts load, so the service and
  M Track's own layout measure the same (under half an atlas pixel a glyph).
- **Emulator:** its stand-in service now parses fonts with cluster-render's own rules and words (ported from
  `text_layer.cpp`); the integration tests fail with 0.1.2's fonts exactly as the car did. A test runs both fonts
  through that parser.

## M Track 0.1.2 (2026-12-19)

- **No drawn M3 badge:** the background leaves a window where the car's own badge shows through (the G21's M mark,
  measured from a photo of its own display), as BMW's gear letter does; settings for its position and to close it;
  outlined in cyan on the test pattern.
- **Design fixes** (checked against the 2021 M3 TRACK photo): the drive overview's level bars ran past the right
  wing's curved edge: the block sits 10 px further in and both wings are 10 px wider, so every bar is at least 10 px
  inside; the dials' lower end was a stepped line with a detached blur: it is now BMW's foot, a thin coloured line
  into the end face of a crisp bar with a bright top edge that fades out, the outer hairline staying white; a stray
  pixel after the last row's bars is gone.

## M Track 0.1.1 (2026-12-19)

First car test (G21, cluster-render 0.10.0): the centre screen worked, but the cluster stayed BMW's with "The cluster
refused part of the theme".

- **Fixed:** a text layer in error (the KOMBI refusing its glyphs, which the service clears at the next string or
  style) was treated as a refused theme. The list that tells text layers from effect layers predated the M layout's
  new labels (mph, OFF, tyres, odometer, setup rows, the bottom row's units), and the error was never cleared. Now a
  text layer's error is a missing label, never a reason to give up the theme; an effect layer's error releases the
  theme only while the layer is in error, and everything is judged afresh after a reconnect.
- **Home** shows which layer the cluster refused and the service's own words under the reason, and Diagnostics keeps
  every error.
- **Emulator:** a fault that makes every text layer refuse its glyphs once, and a scenario that checks M Track keeps
  showing through it (it failed with 0.1.0 exactly as the car did).

## M Track 0.1.0 (2026-12-19), first version, for parked testing

Not yet run on a car. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for what the emulator proved and the
parked test plan.

- **Cluster theme** on cluster-render's 1920 × 720 panel, in the layout of BMW's M cluster ("large bracket" view,
  traced from photos: [docs/DESIGN.md](docs/DESIGN.md)): black; two mirrored rev brackets (dark glass band,
  bright outer contour bending out at mid-scale, ticks from the outer edge, numerals on the centre's side, amber
  and red zones along the outer edge, a red pointer bar with a fading trail, OFF with the engine off); the gear
  with its shifter letter and three setup bars (the driving mode's sportiness), a rule with bright ends, the speed
  in km/h and a switchable mph line; tyre pressures and temperatures (TPMS, read-only, amber well under the car's
  target) or two readouts; the odometer and the M Track BC panel; BMW-style fuel and oil dials (silver arc, red
  pointer toward a focus, grey sweep, cold and hot zones); range, clock and outside temperature along the bottom
  with BMW's gear letter uncovered; shift lights across the top, dark until lit (amber to red, all red at the shift
  point, flashing at 4 Hz, switched by the app).
- **Diesel and petrol:** engine type from the car (or set); diesel scale 0-6,000 (red from 5,000), petrol
  0-8,000 (red from 6,500); maximum, redline, amber band, first light, shift point and light-up lead adjustable;
  a cold-engine limit from the oil temperature that hatches the brackets and lowers the shift point (only with a
  valid oil temperature).
- **BC:** M Track BC panel paged by the car's BC button (read-only stalk bit 0x40 and BC-page signal), or BMW's BC
  card on demand (peek), or off. Investigation and limits: [docs/BC-MENU.md](docs/BC-MENU.md).
- **Driving modes:** a display per mode (defaults: ECO PRO and COMFORT BMW cluster, SPORT, SPORT INDIVIDUAL and
  SPORT+ M Track, ADAPTIVE BMW), a fallback for no signal, BMW display now / Resume.
- **Safety:** releases at once for Check Control messages, KOMBI warnings and locks, missing speed or rpm,
  renderer errors, quarantine, errors, the kill file; renderer watchdog; read-only; [docs/SAFETY.md](docs/SAFETY.md).
- **Centre screen:** Home, Theme preview (live miniature), Appearance, RPM, Shift lights, BC widgets, Driving
  modes, Diagnostics (decision, renderer, signals, test pattern, watchdog test), About. Touch and kit controller
  targets; the kit's All settings list as the fallback.
- **Parked demo** (simulated diesel drive, marked DEMO) and a **parked test pattern** for measuring the visible
  area on the car.
- **Emulator** with a stand-in cluster-render, WebGL drawing of the real shaders, simulated diesel telemetry,
  fault injection, the kit's centre-screen emulator, and a 31-scenario run with screenshots.
- **Tests:** 62 unit and integration tests, on Node 8.16.2 and current Node.
