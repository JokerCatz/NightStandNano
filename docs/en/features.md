# Features

**English** · [繁體中文](../zh-TW/features.md) · [简体中文](../zh-CN/features.md) · [back to README](../../README.md)

**Sources**
- TF card (FAT32, exFAT): mp3 flac wav aiff m4a aac ogg opus mpc tta adx vag brstm; whole folders play in a row, a `.zip` counts as a folder.
- Chip music: GME (nsf nsfe gbs gym hes kss sap spc ay vgm vgz); FM chips (ymfm plus two MAME-derived cores, `components/fmvgm`: vgm / vgz with YM2151, YM2203, YM2608,
  YM2610 / B, YM2612, AY8910, SN76489, OKIM6295, one or two of each, spread over both cores by a load table; s98 v0–v3); tracker modules (libxmp: mod xm s3m it …);
  AdLib (AdPlug: rad hsc d00 a2m amd sa2 …); sid, ym, ahx / hvl, PICO-8.
  - YM2610 / YM2608 ADPCM data comes from the VGM data blocks, referenced in place (a big .vgz is unpacked in place, limited by the free PSRAM, at most 24 MB).
  - The YM2608 rhythm part needs your own `_player/roms/ym2608_adpcm_rom.bin` (8192 bytes; not included or provided here); without it the rhythm is silent.
  - A file whose sample chip is missing plays the rest when `partial on` (the default). A VGM goes to GME or the FM backend by its header; a file that mixes chips of
    both, or has a chip neither plays, is refused with the chip's name. A combination too heavy for the current output is skipped with the reason; a lighter output plays it.
  - **No real YM2151 / YM2203 tunes were available, only synthetic register streams**: timbre and pitch are not verified, only bit-exactness against ymfm on a PC, timing and CPU.
  - Tested with real files on 2026-11-25: nsf (with VRC6 / VRC7 / N163 / MMC5 / FDS / 5B) gbs hes kss sap sid ay ym ahx hvl vgz mod xm s3m it rad hsc d00 a2m amd sa2, and files inside a zip
    (the table is at the end of `docs/requirements.md`).
- Internet radio: http / https, MP3 / AAC / Ogg, ICY titles, `.pls` / `.m3u`, HLS (`.m3u8`: TS / AAC and packed AAC / MP3 segments, live and finished playlists, the master
  playlist's audio variant picked automatically). fMP4 (CMAF), AC-3 / E-AC-3 and encrypted (AES-128 / SAMPLE-AES) streams are refused with the reason in the status line.
  The control page can search stations (radio-browser); favourites are kept in `radio.txt` on the card and can be moved up / down or sorted by name.
- A phone streaming in over Bluetooth, played to the DAC (speaker mode, SBC / AAC).
- White noise in 8 colours; scenes (up to 3 looping ambient layers mixed): read straight from a scene pack in `_player/sleep/` on the card, never unpacked:
  `library_nano.muk` (every sound MP3 44.1 kHz, made with `tools/make_nano_pack.py`) when it is there, else sleepmixer's `library.muk` (the same file and path as JukeDial).
  Neither is in this repository.

**Outputs**
- A USB-C DAC dongle (own UAC2 host, 8–384 kHz).
- Bluetooth headphones (headphone mode, LDAC / AAC / SBC); the last device is remembered and reconnected.
- A2DP has one role at a time: sink (phone → box) or source (box → headphones), switched with `bt mode`; relaying phone → box → headphones is not possible.
- Auracast broadcast (`out cast`): LE Audio broadcast named "NightStand Nano", LC3 48 kHz stereo, any number of Auracast headphones can listen. It excludes the
  Bluetooth headphone output; Wi-Fi and the BLE control keep working. The first start drops the BLE control for about 0.3 s (the page reconnects); the memory
  LE Audio takes is freed only by a restart.

**Playback**
- Modes: folder loop, shuffle, repeat one, stop at the end; gapless.
- Resume: the position is stored on stop (in NVS, kept across restarts); `resume` continues from it.
- Sleep timer (fades out in the last 30 s); `bedtime`: noise or a scene + a timer + night mode; night mode can follow a daily schedule.
- An effects chain (a dozen: equalizer, loudness, bass, compressor, limiter, crossfeed, …). Optional: heavy effects pause during LDAC or Auracast, and when core 1
  is overloaded for 2 s in a row.
- Tags (title / artist / album) and ReplayGain; lyrics (a `.lrc` with the same name, timed by the web page).
- A volume per output, a volume limit, a soft start.

**Control**
- Only over Bluetooth LE (GATT): the Web Bluetooth control page (`web/`), plus the UART serial console (development and setup). Three physical controls as well:
  the buttons of Bluetooth headphones (AVRCP), the inline remote of wired headphones on the DAC (up to three buttons, four gestures each, actions can be changed), and the BOOT key on the board (one click play / pause, two next, three previous, hold stop; its pin can be set with `hw btn`).
  Wi-Fi is only for radio and the clock, never for control.
- The control page: English / Traditional Chinese / Simplified Chinese, follows the system's light or dark theme, phone and desktop layouts, reconnects by itself;
  visuals (spectrum, waterfall, night drive, cassette, from [tunetap](https://github.com/JokerCatz/tunetap)). Add `?demo` to the address to try it without a box.
- "The box" at the top of Settings › Diagnostics: firmware version, uptime, why it last restarted, DAC / Bluetooth / Auracast, the memory card, memory,
  firmware space and settings storage; problems are coloured.
- Command list: [`docs/commands.md`](../commands.md) (Traditional Chinese).

**Other**
- Crashes are logged to `_player/logs/crash.txt` on the card; crashing within 60 s of boot 3 times in a row starts safe mode.
- The TF card and LED pins can be set (stored in the board's NVS, no rebuild). The ESP32-S31's SDMMC has fixed pins; a card slot you wire yourself must use SPI mode
  (`hw sd spi …`). See [`docs/porting.md`](../porting.md) (Traditional Chinese).
- A TF card speed test. A card that answers but whose file system cannot be read can be formatted (three steps, two confirmation codes; a readable card can never be formatted, from any interface).
- Not supported for radio: HLS fMP4 / CMAF segments, AC-3 / E-AC-3, encrypted streams, raw TS streams (status texts `HLS: fMP4 not supported`, `HLS: encrypted`, `HLS: unsupported audio`, …).
- Decided against: alarms, OTA (reflash instead), waveform and phase visuals, phone → box → headphones relay, Auracast listening (broadcast only), video, instrument modes, games.

## Music library

Music page > Music library. The box scans the whole card in the background (the first time takes minutes on a big card; it is saved on the card as `_player/index/library.bin`) and knows every song's title, artist and album. You can search by title, artist, album or file name and tap a result to play it, rescan after changing the card, or choose "Shuffle everything". "Play this folder" now plays the folder and everything below it, and at the top of the card that means all your music; shuffle starts on a random song and leans towards newer songs (the last 20 played are not repeated). Over UART or Bluetooth: `lib` (see the command list). The `_player` folder and system folders are never listed.

## Wi-Fi

Settings > Wi-Fi. The box connects at start (to set the clock) and switches Wi-Fi off by itself after 5 idle minutes; you can change the time or turn it off there. It comes back on its own for an internet radio station, a firmware update, or when the clock has never been set (the schedule needs the clock), and it asks for the time again each time it starts. Over UART or Bluetooth: `wifi auto`.

## Scheduled sleep sound

Settings > Sound > Scheduled sound. Like a repeating alarm, but it only starts white noise or a scene: up to 5 segments (days of the week, start, end, sound, volume) and up to 10 excluded ranges (date and time to date and time; the default 00:00 to 23:59 means whole days). It needs the clock to be set (Wi-Fi time or the page) and uses the box's time zone. Fade in and out take 30 s. What you play yourself always wins: the scheduled sound stops at once and comes back 5 seconds after you stop, for the rest of the window. If you stop the scheduled sound itself, it stays off until the next window. If you leave something paused for 10 minutes it counts as stopped, and the schedule takes over. A run needs at least 5 minutes. Over UART or Bluetooth: `sched` (see the command list).

## Firmware update

The box updates itself from the latest GitHub release: **Settings > Firmware update** shows the running version, the slot and its state, the flash use and the card's free space. *Check for update* asks GitHub; if there is a newer version, *Update to …* asks you to agree first (about 5 MB, playback stops, the box restarts), then shows the download progress and a Stop button. The download is checked against its SHA-256 before anything is switched; only a newer version is ever written. A new version that does not run properly for 30 seconds is dropped and the old one comes back. Flash holds two slots of 7.9 MB each. The first time (a box with the older single-slot layout) the new layout has to be flashed over USB once (with the flasher page; Wi-Fi and settings stay); after that, updates are over the air. Offline: put `…-app.bin` and its `SHA256SUMS` line in `_player/update/` on the card and run `ota card yes`.

## Bluetooth link idle limit

One phone holds the only Bluetooth control link. The control page sends a heartbeat while you are there (you tapped within 20 minutes, or you are watching the now-playing page) and disconnects itself after 20 minutes without that; the box also closes a link that has sent no heartbeat for 20 minutes (a hidden or frozen browser tab sends nothing). A forgotten phone cannot lock out the others.
