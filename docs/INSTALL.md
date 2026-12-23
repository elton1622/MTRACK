# Install, update, remove, recover

M Track installs through the community **MGU Store** on an iDrive 7 head unit (MGU). It is a normal Store app:
it adds nothing to the head unit's system partition and codes nothing in the car.

## What you need

- A BMW with iDrive 7 (MGU) and the live-cockpit digital cluster (KOMBI4). Built for a G21 320d; any iDrive 7
  car with this cluster should work. Not for iDrive 8.
- The MGU Store installed (github.com/robertnisipeanu/mgu-store).
- **cluster-render 0.9.0 or newer**, from the Store source `robertnisipeanu/idrive-apps`. M Track draws on the
  cluster through it.
- The kit's **GPU renderer** (`idrive7-renderd`) from the Store's default source `cauliflowermossgrape/idrive7-apps`:
  M Track's centre-screen pages with touch. The Store installs it with M Track.
- Optional: the **Controller gate** (`mgu-inputgate`, same source) for the iDrive knob on M Track's own pages. It
  loads into BMW's HMI at the next head-unit start, behind a boot guard that leaves it out if the HMI does not
  start healthy. Without it, use the knob in the **SETTINGS** list at the top (without the GPU renderer: **All settings** in the bar), which has every setting.

## Install

1. In the Store: **Settings → Add source**, enter `robertnisipeanu/idrive-apps` (if it is not there yet), and
   install **Cluster renderer** (cluster-render).
2. **Settings → Add source**, enter `markwwd/bmw-apps` and pick the branch **`main`** (the repository's default
   branch: every update goes there). A source added earlier on another branch gets no more updates: remove it and
   add it again on `main`.
3. Pick **M Track**, Install. The head unit builds it from this repository with its own BMW SDK (nothing from BMW
   is in this repository), and installs the renderer it requires.
4. Open **M Track** from the Apps menu once, parked. Then follow the parked test in
   [VERIFICATION.md](VERIFICATION.md).

M Track starts with the car by itself from then on. With Diagnostics → *Start with the car* off it starts when you open it.

## Update

The Store offers an update when this repository's app changes. Settings are kept (`data/settings.json`).

**If the Store says an update failed** (`the app manager could not update … UPDATE_FAILED`): BMW's app manager
refused the new version and the Store kept the one you had, which goes on working. That happened with 0.3.2, which
asked for signals of the car that BMW's installer does not give. From 0.3.3 the build tries each such signal on the
head unit first and leaves out what the installer would refuse; *Diagnostics → Car signals* shows what it did.

**From a version before 0.3.0:** 0.3.0 has a new app id (`markwwd_mtrack`), so the Store lists it as a new app and
the earlier one does not update to it. Remove the earlier **M Track** first (Store → M Track → Remove), then install
the new one: two copies would both try to draw on the cluster. Its settings start from their defaults.

## Turn it off without removing it (fastest first)

1. Press **COMFORT** or **ECO PRO** (BMW's cluster in those modes by default).
2. M Track → Home → **BMW display now** (until Resume or the next mode change), or **M Track OFF**.
3. Create an empty file named `DISABLE` in the app's data folder (its path is on Diagnostics: *Kill file*).
   M Track closes its connection within a second and stays off while the file exists. Delete it to allow it again.

## Remove

MGU Store → **M Track** → **Remove**. The app and its data go; BMW's cluster is as before. cluster-render and the
GPU renderer stay (other apps may use them); remove them in the Store if you want, cluster-render last.

## Recovery

- **The cluster shows nothing of M Track, or shows it when it should not:** BMW's own cluster always comes back
  when M Track hides or exits. Check Diagnostics → Decision for the reason.
- **M Track's layers stay on screen and nothing responds** (not seen; listed for completeness): restart the head
  unit (hold the volume knob about 30 s). The KOMBI drops every app's content when the renderer goes.
- **The tile is gone after a crash:** the platform removes an app that exits unexpectedly twice. Reinstall from the
  Store and send the log (see VERIFICATION.md). Never kill the app's process by hand: the platform counts that as
  a crash.
- **After a head-unit firmware update** the community apps may be hidden until the Store's own components are
  updated; follow the MGU Store's instructions.

M Track never asks you to SSH into the head unit, and nothing here deploys to the car automatically.
