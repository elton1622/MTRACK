# Vendored: the MGU App Kit

This folder is the MGU App Kit by cauliflowermossgrape
([cauliflowermossgrape/idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)), MIT License
(`kit/LICENSE`), as vendored in [bimmer-lab/apps](https://github.com/bimmer-lab/apps) at commit
`bfecc14c23053159a461fe39f8977fa9686d66bf`.

- `runtime/` ships inside the app (the head unit runs it); `tools/` builds the app (`build.py`, run by the MGU
  Store on the head unit) and runs it on a computer (`hu-stub.js`, `emu.js`); `emu/` is the centre-screen
  emulator's page; `platform/` the OAP permissions.
- bimmer-lab's one change from upstream, kept: `tools/build.py` copies an app.json `"shared"` list of files (marked
  "bimmer-lab addition"). M Track does not use it.
- M Track makes **no changes** to this folder. Update it by copying a newer kit over it and running the tests.
