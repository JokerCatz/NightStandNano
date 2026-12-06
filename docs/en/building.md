# Building from source

**English** · [繁體中文](../zh-TW/building.md) · [简体中文](../zh-CN/building.md) · [back to README](../../README.md)

You need ESP-IDF **v6.1 (preview)**, target `esp32s31`, plus git, Python 3 and bash. Everything builds inside this repository, with no sibling checkouts.

```
source ~/.espressif/tools/activate_idf_v6.1.sh      # or the export script of your IDF v6.1 install
cd app
idf.py --preview set-target esp32s31
idf.py --preview build
idf.py --preview -p <serial port> flash
```

- Two generators run during the build: `tools/fatfs_exfat/make_fatfs.sh` (a FatFs copy with exFAT on, `.local/fatfs_exfat`) and `tools/bt_ldac/make_bt.sh`
  (patched Bluedroid with the LDAC endpoint, `.local/bt_ldac`, about 100 MB, not in git). After an IDF upgrade a patch that no longer applies stops the configure step.
- The component manager fetches `espressif/usb`, `espressif/led_strip`, `espressif/esp_audio_codec` and `espressif/cjson` (versions locked in `app/dependencies.lock`).
- Builds are reproducible (`CONFIG_APP_REPRODUCIBLE_BUILD`, source paths replaced by `/NSN`): the same source, IDF and `-DPROJECT_VER` give the same `.bin`.
  Version string: `-DPROJECT_VER`, else `git describe --tags --dirty`, else `version.txt` + the commit.
- Web pages: `cd web && npm ci && npm run build && npm test && npm run check`, the same for the flasher (`cd flash`). `dist/` is the committed build output that
  GitHub Pages serves. Details: `web/README.md`, `flash/README.md`.
- Test board helper: `NSN_PORT=/dev/ttyUSB0 tools/board.sh flash`, `tools/board.sh log 8 "st"` (restart, send a command, read 8 s of output). Without `NSN_PORT` a single
  serial device is used automatically; with more it stops and asks.
- Box test: `.local/venv/bin/python tools/boxtest.py [--setup]` runs the same checks over UART and then over BLE (protocol, status commands,
  controls, one file of every format on the card, scenes, noise, radio) and compares the replies of both. `--setup` first writes small format
  samples to `/sdcard/_player/test/formats/`. Needs pyserial and bleak, and the phone's Bluetooth off. Report in `.local/boxtest/`.
- Page test: `cd web && npm run ui` clicks through the page in headless Chrome against the `?demo` box; `npm run ui:uart` / `npm run ui:ble` do
  the same against the real box (music folders, files, pause, sleep timer, radio favourites and search with the star, scenes, noise, every
  settings page), with the box's own status as the check.
- Release: `tools/release.py <version>` (needs a clean tree and a tag `v<version>` on HEAD; `--dry-run` needs neither) builds from scratch, merges the image,
  writes SHA256SUMS and the notes (trilingual; "What's new" comes from `docs/changes/<version>.md`), checks the web pages, assembles the Pages site and runs a
  privacy scan; output in `release/`. `tools/publish_pages.sh` and `tools/publish_release.sh <version>` push it (both have `--dry-run`).

## File map

| path | what |
|---|---|
| `app/` | firmware (ESP-IDF project; `main/` is Nano's own code, `partitions.csv`, `sdkconfig.defaults`) |
| `components/` | decoders and `player_core` (copied from JukeDial and trimmed; origin and licences in `components/ORIGIN.md`) |
| `web/` | the control page (Web Bluetooth), built into `web/dist/` |
| `flash/` | the flasher and hardware setup page (Web Serial), built into `flash/dist/` |
| `tools/` | test board scripts, a BLE test program, `release.py`, `publish_*.sh`, the IDF patch generators (`bt_ldac`, `fatfs_exfat`) |
| `docs/` | user documents (`en/`, `zh-TW/`, `zh-CN/`), release changes (`changes/`), design and development records |
| `LICENSE`, `THIRD_PARTY_NOTICES.md`, `docs/licenses/` | licences |

## Developer documents

Written in English; the index is [`docs/README.md`](../README.md).

- [`docs/design.md`](../design.md): design and architecture (audio path, control, Bluetooth, memory, volume, and the decisions behind them).
- [`docs/commands.md`](../commands.md): UART / BLE command reference (which ones are UART-only).
- [`docs/porting.md`](../porting.md): another board: TF card pins, LED, extension points.
- [`docs/measurements.md`](../measurements.md): CPU, memory and leak measurements.
- [`docs/requirements.md`](../requirements.md): requirements and their status, item by item.
- [`docs/exfat.md`](../exfat.md), [`docs/ideas.md`](../ideas.md), [`docs/backlog.md`](../backlog.md): the exFAT approach, ideas not taken up, candidate features.
- [`docs/history/`](../history/): the bring-up log and the plans of the OTA update and the scheduled sound.

## Origin and licences

- Licence: **LGPL-2.1-or-later** (see `LICENSE`). Every own source file starts with an `SPDX-License-Identifier`.
- The decoders in `components/` and `player_core` were copied on 2026-11-25 from the author's other project [JukeDial](https://github.com/JokerCatz/JukeDial)
  (commit `6fdce40`) and trimmed; both are maintained separately since. The control page's visuals and station search come from [tunetap](https://github.com/JokerCatz/tunetap).
- Third-party components included or fetched, with their licences (including LDAC's certification note and the `esp_audio_codec` terms):
  [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). **The scene sound library is not in this repository.**
