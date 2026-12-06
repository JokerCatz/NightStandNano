# OTA update: plan (built in 0.3.0)

Status: built and released in 0.3.0; kept as the record of the design and the reasons. What the firmware does today: `docs/commands.md` (`ota`) and `docs/en/features.md`. The plan below was written before the code, so details (command lines, file names) may differ a little from what shipped.
itself, and it needs a way back when an update is bad.

## 1. Flash layout (16 MB), everything that is left goes to the two app slots

No other partitions (the user does not need any). Bootloader stays at 0x2000 and the partition table at 0x8000 (as `tools/release.py` has them).

| name     | type/subtype | offset     | size                   |
|----------|--------------|------------|------------------------|
| nvs      | data/nvs     | 0x9000     | 0x6000 (as now)        |
| otadata  | data/ota     | 0xF000     | 0x2000                 |
| phy_init | data/phy     | 0x11000    | 0x1000                 |
| ota_0    | app/ota_0    | 0x20000    | 0x7F0000 (7,995,392 B) |
| ota_1    | app/ota_1    | 0x810000   | 0x7F0000 (7,995,392 B) |

- 0x20000 + 2 x 0x7F0000 = 0x1000000, so the 16 MB is used to the last byte (app slots must start on a 64 KB boundary: 0x20000 and 0x810000 do).
- Each slot is 7.62 MiB; today's image is 5,119,360 B (4.88 MiB), so a slot has 2.8 MB (56 %) of room to grow. The two slots together hold 2 images
  at a time, which is the minimum OTA needs.
- NVS keeps its address and size, so the Wi-Fi password and every setting survive the switch (flash with `write-flash`, never `erase-flash`).
- No `factory` slot: the first image goes to ota_0, and the bootloader's rollback (below) is the way back.

## 2. Rollback (the safety net)

- `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE=y`. A freshly written slot boots as "pending verify".
- The app marks itself good (`esp_ota_mark_app_valid_cancel_rollback()`) only after the self-check passes, about 30 s after boot:
  SD card mounted, the command task answering, no panic. A reset (crash, watchdog, power loss) before that makes the bootloader go back to the
  previous slot at the next boot.
- A write that is cut in the middle (power loss while downloading) only damages the slot that is not running, so the old image still boots.
- `esp_ota_get_state_partition()` gives the state; `sys` reports it.

## 3. Where the image comes from

The box fetches it itself over HTTPS from the public GitHub release (the browser cannot: github.com's redirect has no CORS header). The CA bundle
(`CONFIG_MBEDTLS_CERTIFICATE_BUNDLE_DEFAULT_FULL`) and `esp_http_client` with redirects are already in the firmware (radio.c).

1. `ota check`: GET `https://github.com/JokerCatz/NightStandNano/releases/latest/download/manifest.json` (follows the 2 redirects), reads `version` and the
   `app` file name, compares with the running version. Changes nothing. Answers: `ota: current 0.2.6, latest 0.2.7, update available` or `up to date`.
2. `ota get` (only after the user agreed, see 4): GET `SHA256SUMS`, take the app line; GET `NightStandNano-<ver>-app.bin`, and while it streams: write to the idle
   slot (`esp_ota_write`), feed mbedtls SHA-256. At the end the hash must equal the published one, then `esp_ota_end`, `esp_ota_set_boot_partition`, reboot.
3. `ota card` (backup and test source, no network): the same writer, from `/sdcard/_player/update/NightStandNano-<ver>-app.bin` with its `SHA256SUMS`.

Checks before writing: image header and chip id (`esp32s31`), project name, size fits the slot, the version is newer unless `force`.
After: SHA-256 equal. The repository must stay public (no token on the box).

## 4. What the page shows and asks (agreement before updating)

- A "Firmware" section in the settings tab: running version, running slot, state (valid / pending verify), the other slot's version, SD card free / total, flash:
  image size / slot size.
- Button **Check for update**: sends `ota check`, shows the result (current vs latest, release notes link). Nothing is downloaded.
- Button **Update to <ver>** appears only when a newer version was found; it opens a confirm ("download ~5 MB, playback stops, the box restarts, it goes back to the
  old version by itself if the new one does not start") and sends `ota get` only after the user presses OK. No automatic update, ever; the box never starts one by itself.
- Progress: the page polls `ota` once a second (it already polls the box that way; no push line is needed). While a job runs the answer carries
  `job=<idle|check|write|verify|reboot|done|fail> done=<bytes> total=<bytes> pct=<n> kbps=<n> err=<word>`.
  The page draws one bar with the phase name, bytes, percent, speed and a Cancel button (`ota cancel`; nothing is switched until the hash matches, so a cancel is safe).
  Download and write run together, so one bar is both. After the reboot the page reconnects and shows the new version and "pending verify" -> "valid".
  A failure shows the reason (`no Wi-Fi`, `release not reachable`, `hash mismatch`, `image for another chip`, `too large`, `SD card has no update file`).
- Commands: `ota` (state), `ota check`, `ota get`, `ota card`, `ota cancel`. They work over UART and BLE; `ota get` and `ota card` need `confirm` as an argument
  (`ota get yes`), which the page sends only after its confirm dialog, so a stray line cannot start an update.
- During an update playback is stopped first (flash writes stall the cache; the decoder and the USB DAC feed must not be running); the LED shows progress.

## 5. Release and tools

- `tools/release.py`: app at 0x20000 (was 0x10000), `full.bin` rebuilt for the new table, `manifest.json` gets the slot size, so the page can
  warn when an image would not fit.
- The first move to this table is a one-time UART flash (bootloader + partition table + app, no erase). After that, updates are over the air.
  `docs/*/setup.md` get a note for that step.
- `tools/boxtest.py`: a test that runs `ota card` with the same image (a no-op update), reboots, and checks `ota_state` is valid; and one with a
  deliberately broken image (wrong chip id, flipped byte) to check it is refused and the box keeps running.

## 6. Order of work

1. Partition table + rollback + `sys` fields + `ota` state command; flash by UART once; boot and mark valid. (Checks the layout on the board.)
2. `ota card` writer + progress lines + tests (good, wrong chip, bad hash, too large, power cut during write by resetting the board).
3. `ota check` / `ota get` over Wi-Fi from the release.
4. Page section: state, check, agree-then-update, progress bar, cancel.
5. Release script and docs (3 languages), then a release that is the first OTA-capable one.

## 7. Open points

- A failed self-check that is a real fault of the new image vs. one caused by a missing SD card: the check must not roll back only because the
  card was pulled out. Self-check = the command task answers and the USB/audio path starts, not "card present".
- Secure boot and flash encryption are not used; the SHA-256 only guards against a damaged or wrong download, not a forged one. If the box is
  exposed on a network, a signature (`esp_secure_boot` signed images or a signed manifest) should come later. The plan is to keep the
  image-signing option open (do not remove the app descriptor fields it uses).
- Update while the box is on Bluetooth speaker or Auracast: stop those first (same as playback).
