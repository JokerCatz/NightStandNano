# NightStand Nano: bring-up log (2026-11-24 and 25)

The dated notes from the first days of the project, kept as history: what was tried, what failed and why. Some statuses here are out of date
(for example "not working yet" or "left to do" lines that were done later). For how the firmware is put together now, read [`../design.md`](../design.md).

Headless, single-board descendant of `~/self_remote/nightstand` (CM4 bedside speaker) on an ESP32-S31 dev board.
Port of the headless parts of `../ESP32S31_round` (JukeDial); owner: JC (zh-TW).

## Intent
Bedside audio box. Only peripherals: TF card, a USB-C DAC dongle ("小尾巴") on the OTG port, one plain LED.
Output: A2DP (SBC/LDAC) to headphones/speaker, or the USB DAC. Control: Bluetooth only (BLE GATT) from a
GitHub-Pages Web Bluetooth page (also shows the spectrum) and a native app. Wi-Fi: radio + time (+ maybe OTA).
Wi-Fi is never a control channel (https page cannot call LAN http).

## Decisions (owner, 2026-11-24)
- Name NightStandNano; directory `ESP32S31_single`; control = Bluetooth only; Wi-Fi yes.
- Wi-Fi credentials stay on the TF card (as in round); never read, printed or committed.
- User-adjustable TF pins; the on-board red LED (plain, not RGB) may be used as status if it is a GPIO.
- Test board: the peer devkit (its UART bridge appears under `/dev/serial/by-id`; the helper scripts take the port from `NSN_PORT`, see `tools/nsn_port.py`), not backed up, free to flash.
  Always flash with an explicit port; never touch the round board.

## Facts found
- S31: SOC_USB_OTG_SUPPORTED=1, one UTMI PHY. IDF 6.1 host examples do not list S31 -> USB host UAC is the first thing to prove.
- Reusable from round: wifi_svc, radio_svc, bt_svc*, sleep_timer, noise_engine/color_noise, player core/decoders.
- Not in round: USB host UAC (ext_uac.c is device side, never on a board), generic BLE GATT control + spectrum.

## Plan
1. Spike (throwaway): TF mount with configurable pins, USB host enumerates the DAC, LED.
2. Then the real design: approaches, GATT protocol, repo layout (share components with round vs copy).

## Spike results (2026-11-24, peer devkit)
- TF: SDMMC 4-bit with round's default pins (CLK24 CMD25 D0-3 20-23) mounts a 16 GB card (JukeDial layout). Pins are Kconfig `NSN_SD_*` for now; the user-facing way (NVS/console/BLE) is still to design.
- USB host on S31 works with IDF 6.1 + `espressif/usb` ^1.0.0: enumerates the DAC at high speed. Needs `CONFIG_USB_HOST_CONTROL_TRANSFER_MAX_SIZE=2048` (UAC config descriptors are ~422 B; the default 256 fails enumeration).
- DAC: Synaptics CX31993 "hifi audio" 06cb:1594, UAC2 (protocol 0x20), HS, 1 ISO OUT endpoint, 3 alt settings (192/288/384 B per microframe), ISO IN too (mic). IDF has no UAC host class driver: we write our own (class-specific AS descriptors, clock source, set-rate, ISO OUT streaming).
- LED: pin unknown. Red LED may be a fixed power LED. Need the devkit name/silkscreen.

## exFAT + storage (2026-11-24)
- exFAT: patched FatFs copy via `tools/fatfs_exfat` (docs/exfat.md). `exfat_selftest.c` formats an 8 MiB PSRAM RAM disk as exFAT, mounts it through the VFS and round-trips a file with a long UTF-8 name: PASS on the peer board. Not yet tried on a real exFAT card (the 16GB test card is FAT32).
- TF pins live in NVS (`nsn`/`sdpins`), Kconfig `NSN_SD_*` are defaults; serial console `sdpins`, `sdpins clk cmd d0 d1 d2 d3 width`, `sdpins reset`. Whether S31's SDMMC accepts arbitrary GPIOs (matrix) or only IOMUX pins is unverified.
- Helper: `tools/board.sh flash|log` (port always explicit).

## USB DAC playback works (2026-11-24, `app/main/uac_host.c`)
- Own UAC2 host: walks the config descriptor (clock id from the USB-streaming input terminal, best playback alt = 2ch/16-bit/2-byte slot,
  falls back to any OUT alt; 24/32-bit slots are converted from S16), GET_RANGE on the clock, SET_CUR sample rate, claims the AS interface, ISO OUT.
- 6 transfers x 16 microframes (2 ms each, ~12 ms in flight), pull callback `nsn_pcm_pull_t` (stereo S16) runs in the USB client task.
- CX31993 supports 8/16/32/44.1/48/96/192/384 kHz. 1 kHz tone at 48 kHz ran 22 s: 9999 transfers, 0 bad.
- NOT verified by ear (no way to listen from here) - owner to confirm the tone is audible and clean.
- Left to do: hot-unplug / replug test, rates other than 48k (44.1k uses the 5/6-frame accumulator), 24-bit sources, hardware volume (feature unit), mic alt ignored.

## Sharing code with round (decision 2026-11-24, reversible)
`app/CMakeLists.txt` adds JukeDial's `player_core`, `libxmp`, `libmpcdec`, `libtta`, `libhvl`, `libcrsid`, `libadplug`, `emu2413`, `gme` straight from
`../ESP32S31_round/components` (single source of truth, no 29k-line copy). Cost: this repo is not self-contained; to publish it, vendor those
components (or round's export whitelist). libadplug needs `esp_timer` linked in by our CMake.

## File -> DAC path works (2026-11-24, `player.c`)
decode task (core 1, `pc_backend_t` float stereo) -> S16 ring (96 KB internal) -> UAC pull. Backends wired: mp3 flac wav aiff mpc tta ahx/hvl sid.
Console: `ls [dir]`, `play PATH`, `stop`, `status`, `mkwav PATH` (5 s 44.1 kHz test file), `rm PATH`, `sdpins ...`, `reboot`.
Test: generated WAV 44.1 kHz played to the end through the DAC; 7 underruns at the start (to investigate; mp3/flac not yet tried: the test card has no music).
`/sdcard/nsn_test.wav` was left on the owner's test card.
Gotcha: stdin on UART needs `uart_driver_install` + `uart_vfs_dev_use_driver`, otherwise `fgets` returns EOF immediately.
Gotcha: the CH343 bridge does not reset the board on port open; `tools/board.sh log` pulses RTS itself (set NSN_NORESET=1 to skip).

## Bluetooth A2DP: not working yet against the PC (2026-11-24)
`bt_audio.c` (Bluedroid dual mode, A2DP source SBC, inquiry, SSP auto-accept, `bt scan|list|conn|tone|unpair`). On the dev PC (BlueZ, no WirePlumber
bluez monitor, so no media endpoints) SSP pairing works but AVDTP fails: we send AVDT_DISCOVER, the peer answers, we close L2CAP,
`BTA_AV_OPEN_EVT FAILED status 3` (FAIL_STREAM). Same with a temporary SBC sink endpoint (`tools/a2dp_sink_probe.py`) registered on BlueZ.
Not proven to be our bug (the PC may simply not offer a usable SEP) and not proven fine. Needs a real headphone / speaker. JukeDial's A2DP works with
a Sony WH-1000XM5 and uses the 6.1 multi-endpoint API + external codec (`esp_a2d_source_register_stream_endpoint`); that is the fallback if the legacy path is the problem.
Debug overlay: `app/sdkconfig.btdbg` (own build dir `build-dbg`, `SDKCONFIG=sdkconfig.dbg`); AVDT traces do not print even at VERBOSE.
PC state was restored (not discoverable; the owner's JukeDial pairing untouched).

## BLE control + spectrum work (2026-11-24, `bt_ctl.c`, `cmd.c`, `spectrum.c`)
- One text command interpreter (`cmd.c`) serves the UART console and the BLE CMD characteristic: `st` (JSON status), `play PATH`, `stop`, `pause`, `resume`, `vol N`, `ls [DIR]`, `spec`, `bt ...`, `sdpins ...`, `mkwav`, `rm`, `reboot`.
- GATT service 7f2a0001-a1c4-4e53-9a31-6e73616e6f00; CMD write (…0002), EVT notify (…0003, reply text split to the MTU, '\n' per line), SPEC notify/read (…0004, `[seq, 32, 32 bands 0..255]`).
- Spectrum: pull callbacks push the played samples (so it follows the audio, not the decoder) into a 1024 mono window; a core-1 task does a Hann FFT every 33 ms, 32 log bands 40 Hz..16 kHz, -70..0 dBFS -> 0..255, fast attack / slow release.
- Legacy (4.2) advertising: S31 defaults to BLE 5.0 extended-adv API only; `CONFIG_BT_BLE_42_FEATURES_SUPPORTED=y`.
- Tested from the PC with `tools/ble_probe.py` (bleak in `.local/venv`): found in 0.2 s, commands + replies fine, 33.4 spectrum frames/s, 34-byte frames (MTU negotiated by BlueZ).
- SECURITY OPEN: `CONFIG_NSN_BLE_OPEN=y` (default for bring-up) = no encryption, anyone in range can control the box. Decide before release: bonding with a pairing window (boot button / first N minutes / console), allow-list of bonded addresses.
- Internal RAM: 231 KB free idle, 53 KB while playing (96 KB ring + 24 KB decode stack are internal). Wi-Fi will need more: move the ring to PSRAM.

## Status 2026-11-24 night (owner away, autonomous run)
Done and tested on the peer devkit: TF (FAT + exFAT RAM-disk proof, NVS pins), USB DAC playback (UAC2 host), file/folder playback with repeat,
next/prev, sleep timer with 30 s fade, BLE control + spectrum (driven from the PC), Wi-Fi from the card + SNTP (connected, time correct),
2.5 min soak: internal RAM flat at ~100 KB free while playing with Wi-Fi + BT + BLE up, no underruns.
Not done / not verified: A2DP against real headphones, internet radio, white noise, LED (pin unknown; owner: not required), real exFAT card,
web page in a real browser (Web Bluetooth chooser cannot be automated), UAC hot-unplug, BLE security (OPEN flag), resampler for 22.05/88.2 kHz sources.
Mistakes made on the way (for the next person): console stdin needed the UART driver; port open does not reset the board (RTS pulse does);
a byte ring returns short at its wrap point; `sleep` in board.sh collides with a device command of the same name (device command is `timer`).
Next steps in order: (1) A2DP with a real headphone and, if the legacy API is the problem, port JukeDial's multi-endpoint a2dp source;
(2) BLE bonding + pairing window; (3) internet radio (`pc_backend_stream` + esp_http_client); (4) white noise from `noise_engine`; (5) settings persistence
(volume, last output, last folder) and auto-resume at boot; (6) iOS: native app or Bluefy.

## 2026-11-24 later (owner away again, autonomous)
- A2DP proven against JukeDial in speaker mode (round `btmode 1`, pairing answered with round's `pair yes`; round was restored to `btmode 0`; it now has a bond for "NightStand Nano").
  The earlier PC failure was the PC (no media endpoints), not our source. SBC only; `short=11` pulls at stream start are harmless.
- Output routing (`out auto|dac|bt`), resampling with JukeDial's `pc_rsq` (22.05->48 kHz on the DAC and 48->44.1 kHz on A2DP both played through), reconnect to the last A2DP device.
- RGB LED on GPIO60 via `espressif/led_strip` (WS2812 assumed; the owner saw the blue idle breath, so it works; R/G/B order unchecked).
- Settings in NVS (`settings.c`), alarm (`alarm.c`), noise sources, radio (`radio.c`: esp_http_client + pc_stream + pc_backend_mp3, MP3 only, TLS buffers in PSRAM).
- From the owner's earlier ESP32-S3 project (`~/self/RP2350_player`, JukeChip): decisions 0019 (BLE for control: Web Bluetooth page on a static host, pairing offered not required,
  open control tier, credentials only via a one-time-code provisioning window), 0027 (storage state must be visible and re-mountable), 0006 (Wi-Fi gated by wifi.txt),
  alarm.c (crossing logic), and the noise generators (already in round as pc_noisegen). Adopted: 0019's security posture, 0027 (LED + quiet remount), alarm, noise.
  Not adopted: provisioning window (needs a panel or another way to show the one-time code; with no screen it could blink on the LED).
  Also in there: `web/index.html` + `web/provision.js` (their Web Bluetooth page: a UI style the owner may prefer), `docs/reference/ble-gatt.md`.
- Soak (2.5 min folder playback with Wi-Fi + BT + BLE) and radio (SomaFM, 45 s) ran clean. Radio internal RAM: ~70 KB free while streaming.

## 2026-11-24 later still: A2DP rewrite, roles, LDAC, chip music, memory
- `bt_audio.c` rewritten on external codecs (esp_audio_codec): SBC/AAC in both directions + LDAC out. Bluedroid allows one A2DP role at a time (`esp_a2d_sink_init` after `source_init` = ESP_ERR_INVALID_STATE, measured),
  so there are two modes: speaker (sink: phone -> Nano -> DAC via the source "bt:in") and headphones (source). `bt mode speaker|headphones`; `out bt` implies headphones mode. Controller, Bluedroid and BLE stay up in both.
- Speaker mode: decode task (core 1) -> PCM ring in PSRAM -> `bt:in` backend (100 ms cushion, drift trimmed by dropping beyond 250 ms) -> same pipeline as any track. Round as the "phone" (AAC): 92 s, 0 underruns.
- LDAC: uses JukeDial's patched Bluedroid (`../ESP32S31_round/.local/bt_ldac`, build it with round's `tools/bt_ldac/make_bt.sh`) and libldac; the build fails with a clear message if it is missing.
  Offline `bt ldactest` encodes 1 s of tone per quality. NOT tested against a real LDAC sink.
- Chip music: GME wrapper copied from round (`backend_gme.cpp`), whole file in PSRAM (<= 8 MB, .vgz gunzipped), trackers/OPL through `pc_backend_chain`; multi-tune files advance tune by tune, `next`/`prev` move inside the file first.
- Internal RAM: tasks that never write flash have PSRAM stacks (`...WithCaps`), so a task must not delete itself: decode is a persistent worker woken by a notification. ~57 KB -> ~100 KB free while playing.
- Harness lessons (cost hours): (1) opening the Nano serial port from `board.sh` RESETS the board (also with NSN_NORESET), so every extra call drops BT links and the pairing window: do a whole scenario in ONE `board.sh log` session;
  (2) after a few mode changes JukeDial's headphones mode stops connecting until it is rebooted (`ctl.py {"op":"reboot"}`); (3) `btmode` on round survives reboots: always restore `btmode 0`.

