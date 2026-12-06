# Hardware and first use

**English** · [繁體中文](../zh-TW/setup.md) · [简体中文](../zh-CN/setup.md) · [back to README](../../README.md)

## Hardware

No photos or special case needed; this is enough:

- An **ESP32-S31 development board** with a **USB host port** (for the DAC) and a **UART bridge port** (flashing and setup). 16 MB flash, octal PSRAM (as in `app/sdkconfig.defaults`).
- A **TF card slot**: the one on the board, or one you wire yourself (then in SPI mode, see below). The card can be FAT32 or exFAT.
- Optional: a **USB-C DAC dongle** (UAC2). The one tested is a Synaptics CX31993; other UAC2 devices should work but have not been tried one by one.
  Without a DAC the box plays to Bluetooth headphones or an Auracast broadcast.
- Optional: one **WS2812** RGB LED (GPIO60 by default; the pin and the colour order can be changed on the flasher page). It works without an LED too.

## First use

1. Download `NightStandNano-<version>-full.bin` from [Releases](https://github.com/JokerCatz/NightStandNano/releases/latest) (one file is enough; the flasher page explains the three separate files).
2. Open the [flasher](https://jokercatz.github.io/NightStandNano/flash/) in **desktop Chrome or Edge**, connect the board's UART bridge port to the computer, pick the file, flash.
   By default the flasher keeps the board's settings (Wi-Fi, pairings). It can also set the TF card and LED pins (only over UART, never over Bluetooth).
3. Open the [control page](https://jokercatz.github.io/NightStandNano/) in Chrome or Edge (desktop or Android), press Connect, pick `NightStand Nano`.
4. Set up Wi-Fi (for radio and the clock): on the control page under Settings › Wi-Fi, or with `_player/config/wifi.txt` on the card (two lines: `ssid=name`, `pass=password`).
5. Put music on the TF card (any folder), insert it, and pick a folder on the Music page.

Without the flasher page (this also erases the settings area):

```
python -m esptool --chip esp32s31 -b 460800 --before default-reset --after hard-reset --no-stub write-flash --flash-mode dio --flash-size 16MB --flash-freq 80m 0x0 NightStandNano-<version>-full.bin
```

Each release's notes have the full commands and the SHA-256 sums.

## Updating

After the first flash over USB, updates need no cable: open the control page, **Settings › Firmware update**, press *Check for update*, and if there is a newer version agree to *Update*. The box downloads it from the latest GitHub release itself, checks its SHA-256, writes the idle one of its two app slots and restarts; a new version that does not run properly for 30 seconds is dropped and the old one comes back. Only a newer version is ever written. A UART flash is needed again only if the bootloader or the partition table changes.

## What goes on the card

Your music goes at the top of the card (any folders). Everything of the box's own is in `_player/` (to back it up, copy that folder); the layout is the same as JukeDial's.

| path | what |
|---|---|
| `_player/config/wifi.txt` | Wi-Fi (two lines `ssid=…`, `pass=…`). Do not share it |
| `_player/config/radio.txt` | radio favourites, one station per line `name\|url` |
| `_player/sleep/library_nano.muk` | the scene pack, Nano version: made from sleepmixer's `library.muk` with `tools/make_nano_pack.py`, every sound MP3 at 44.1 kHz so every layer of a scene can be mixed. Used when it is there |
| `_player/sleep/library.muk` | the scene pack, sleepmixer's original (an uncompressed zip; its `default_scenes.json` is the scene list); a layer whose sample rate differs from the first is skipped. With neither there are no scenes; noise still works |
| `_player/roms/ym2608_adpcm_rom.bin` | optional: the YM2608 rhythm ROM (bring your own; this project does not provide it) |
| `_player/logs/`, `_player/cardtest.txt` | written by the box, safe to delete |
| `_player/test/` | developer test data (chip music, files made by `tools/hosttest`); not needed for normal use |

Every time a card is mounted, the box checks it in the background (about 20 ms, no big files read). Missing `_player/` folders are created.
When `wifi.txt`, `radio.txt` (format `name|http(s)://url`, at most 40 stations), the scene pack (only its zip directory and `default_scenes.json`) or the YM2608 ROM
(8192 bytes) has a problem, the LED pulses yellow and the control page lists why.

Formatting (`cardfmt`) recreates the empty `_player/`, `config/`, `logs/` and `sleep/` folders.

## LED codes (GPIO60 by default, one RGB LED)

- **Colour = what it is doing**: green playing to the DAC / cyan playing to Bluetooth headphones / purple a phone is streaming in / amber paused / blue idle.
- **Motion = how**: steady playing / fast pulse radio connecting or buffering / slow breathing sleep timer running (fades with the sound in the last 30 s) / fast blue blink searching for Bluetooth devices.
- **Red blinks every 4 s = what is missing**: 1 no output / 2 no TF card / 3 radio cannot connect / 4 safe mode / 5 a card is there but cannot be read (the control page can format it). While playing, a fault shows only as one short red flash.
- **Yellow pulse for about 8 s = something on the card needs fixing**: after every mount (boot, inserting a card, after a format) a cheap background check runs without affecting playback; the problems are listed under Settings › Memory card and in Recent events; `cc` in `st` is the count.
- Brightness `led 0-255` (0 = off); night mode lowers the brightness limit.

## Browser support

| page | needs | browsers |
|---|---|---|
| Control page (Web Bluetooth) | `https://` or `localhost`, Bluetooth | Chrome and Edge on desktop and Android. **Not Safari, not any browser on iOS** (Firefox has no Web Bluetooth either) |
| Flasher (Web Serial) | a USB serial port | desktop Chromium browsers only (Chrome, Edge). Not on phones |
