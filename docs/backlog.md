# NightStand Nano — What Else Can Be Done (Candidate Feature Master List)

> **Role:** candidate features that are not built yet, each with cost (S / M / L), risk and where it would go. When one is built it is marked here and its row in [`requirements.md`](requirements.md) says "done". Ideas that were rejected are in [`ideas.md`](ideas.md).

Compiled: 2026-11-25. Based on the owner's principle: "Nano just has no screen; anything the reference projects can do that does not need a screen should be supported, cheap ones first." The owner also asked: could the "mini apps" on the reference projects' devices become web versions inside the control web page (even if unrelated to the box)?

**How to read this**: each row is one feature. A is firmware only; B is firmware plus web (originally relied on a screen, now displayed or operated through the web page); C is pure web mini apps; D needs hardware the board does not have; E is already rejected by the owner or not applicable (do not bring up again); F is already scheduled, no need to choose. My recommendations are at the end.
- Cost: **S** under half a day, a few dozen lines; **M** one to three days; **L** a week or more, or needs a new component / new measurement.
- "Nano status": I checked `README.md`, `docs/requirements.md`, `docs/design.md`, `docs/ideas.md`, `web/` and `app/main/` before writing "none"; where I was not sure I wrote "unconfirmed".
- "Notes": the main risks are **internal RAM** (about 100 KB left, the bottleneck), **core 1** (decoding plus the Bluetooth encoder use about half of it), or needing new data.
- Source abbreviations: **R** = `ESP32S31_round` (JukeDial); **NS** = `nightstand`; **CC** = `chipchill`; **TT** = `tunetap`; **SM** = `sleepmixer`; **JC** = `~/self/RP2350_player` (JukeChip). `pc/xxx.h` means `R/components/player_core/include/pc/xxx.h` (pure C, no ESP-IDF dependency, the header's opening comment explains its purpose); `ui/xxx` means `R/app/main/ui/xxx`; `guide/NN` means `R/docs/guide/zh-TW/NN-*.md`; `features/xxx` means `R/docs/features/xxx.md`.
- Section C has different columns: Feature | Source | Box involvement | Porting approach | Cost | Sound and notes (reason given at the start of that section).

---

## A. Firmware: usable without a screen

### A1 Playback
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| Volume cap (no output ever exceeds it) | R `guide/11` (`volume_max`), `guide/12` | None (the scheduled "volume protection when switching output" is a different item) | Firmware; add a slider on the web page | S | Prevents sudden loudness at night; can be done together with the scheduled item |
| Remember volume per output (one for wired, one per headphone by address, one for speaker mode) | R `pc/pc_volsel.h`, `features/bluetooth.md` "Per-output volume" | Unconfirmed (the scheduled volume protection may cover only part of it) | Firmware | S | NVS keyed by Bluetooth address |
| Weighted shuffle (new files and favorites weighted higher, last 20 tracks weighted 0) | R `pc/pc_shuffle.h`, `features/base.md` LIBTREE | Partial: shuffle is just "another random track", previous track goes through history (`player.c` `s_hist`) | Firmware | S | Weights need favorites (scheduled) and file dates |
| Crossfade between tracks (equal power, 2/4/6 seconds; only when sample rates match) | R `guide/03` "Speed and crossfade", `pc/pc_gapless.h` | None; "gapless track change" is scheduled and may absorb this | Firmware | S–M | Core 1 must pre-open the next track; round turns it off automatically for LDAC / Auracast |
| Skip "the track that was playing at the last crash" | R `pc/pc_crashnet.h`, `app/main/crashnet.c`, `guide/03` | Partial: has `crash.txt` and boot-loop protection; track blacklist unconfirmed | Firmware | S | Stored in RTC memory; with no screen this is the only way to avoid booting into a bad file again and again |
| Get title / artist / album when a phone streams in (AVRCP 1.6 CT) | R `app/main/bt_meta*.c`, `pc/pc_btmeta.h`, `guide/05` | None: `avrc_ct_cb` in `bt_audio.c` only records the connection | Firmware (add fields to `st`; the web page already displays tags) | M | No cover art; only useful in speaker mode |
| AVRCP absolute volume (headphone volume keys directly adjust the box's headphone volume) | R `features/bluetooth.md` "Bluetooth headphone keys and volume"; requirements B9 | None (B9 notes it is not done) | Firmware | S–M | Design together with "remember volume per output" |

### A2 Sources and formats
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| Chiptune `.m3u`: use track names and lengths as the playlist, put remaining subtunes under "other subtunes" | NS `TODO.md` "M3U playlists (chiplib)"; GME `M3u_Playlist` | None (only `radio.c:87` reads station .pls / .m3u) | Firmware | S–M | Note KSS counts from 0, others from 1 |
| General playlist file `.m3u` (local track order) | CC `crates/chipchill-library/src/playlist_files.rs` | None | Firmware | M | Path resolution and encoding; can be done together with the "library index" |
| Library index: scan 8 folder levels, cache on the card, shuffle all, scanning does not interrupt playback | R `app/main/library_svc.c`, `pc/pc_library.h`, `guide/03` | **Done (0.4.0)**: `library_svc.c` + `pc_library` / `pc_shuffle` ported from JukeDial; `lib`, `lib ls`, `lib find`; a folder plays as its whole sub-tree; weighted shuffle (newer files weigh more, the last 20 tracks weigh 0; favourites are not ported) | Firmware | M | Index in PSRAM and in `/sdcard/_player/index/library.bin`; the scan reads the ID3 tags of every file, so a big card takes minutes the first time. Not yet: automatic rescan when the card changes, favourites, tag-based browsing pages |
| Chip radio: shuffle into a bag by platform, skip too-short tracks, 2:30 cap per track with fade-out | NS `TODO.md` "Chip radio" | None (multi-track files continue track by track, but there is no cross-file radio) | Firmware | M | Needs the library index and track length data |
| GME native timbre, tempo and stereo width controls for chiptunes | JC `src/app/screen_sound.c`; NS `TODO.md` "Not ported" | Partial: the effect chain has timbre and stereo width; GME tempo is missing (same origin as the scheduled "playback speed") | Firmware | S–M | Merge tempo with the scheduled item |
| Experimental format tiers (OPL / some trackers off by default, bad files may reboot) | R `guide/03` "Format tiers", `pc_chipseq.c` | No tiers; OPL / tracker are wired up but untested | Firmware plus web toggle | S | With no screen a bad-file reboot is harder to notice, so do the tiers first |
| Amiga sound (Paula emulation: A500 / A500+LED / A1200) | R `guide/03`, `features/base.md` AMIGA | Unconfirmed | Firmware plus web | S | A 4-channel `.mod` uses about 55% of the core |
| More chip formats: SNDH (Atari ST), S98 / VGM multi-chip (ymfm, 38 kinds), PSF / NCSF, libopenmpt's MO3 / Future Composer | CC `crates/libatariaudio-sys`, `libvgmchips-sys`, `chipchill-core/src/psf.rs`, `ncsf`, `libopenmpt-sys` | None | Firmware (new component) | M–L each | Measure CPU and internal RAM first; CC itself marks most as "nobody has actually listened to this yet" |
| ADPCM streams: DSP / BCSTM / BFSTM | CC `README` / `requirements.md` §2.1 | None (ADX / VAG / BRSTM already exist) | Firmware | M | Never tested with real game files |
| Multiple station lists `radio_<name>.txt` | R `guide/04` | Partial: only one `radio.txt` | Firmware plus web | S | The rule that BLE may only write `radio.txt` must be relaxed, which touches an already-decided security boundary |
| Station connection diagnostics (why it cannot connect: DNS, TLS, format) | R `features/bluetooth.md` "Radio: ... connection diagnostics" | Partial: red LED blinks 3 times plus `rstate` | Firmware (add a reason field to `st`) | S | Web display: see section B |
| Refuse https and explain when internal memory is insufficient (each TLS connection takes about 31 KB of PSRAM) | R `guide/04` | Unconfirmed | Firmware | S | Prevents a station from eating all internal RAM |
| ALAC (inside m4a) | `docs/ideas.md` "Unverified assumptions" | Unconfirmed (whether the m4a path covers it) | Firmware (measure first) | S | Just try one ALAC file |

### A3 Bluetooth
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| aptX / aptX HD encoding | R `pc/pc_btcodec.h`, `components/libfreeaptx`; requirements B5 | None (B5 P2) | Firmware | M–L | Loads core 1; LGPL; needs a real aptX headphone to verify |
| Automatic codec downgrade and upgrade (aptX HD→aptX→SBC, try upgrading after 2 quiet minutes) | R `guide/05`, `pc/pc_btcodec.h` | Partial: LDAC has ABR; nothing else | Firmware | S–M | Depends on aptX |
| Bluetooth audio cap settings (codec, sample rate, bit depth, LDAC maximum bitrate) | R `ui/scr_btaudio.c`, `guide/17` | None (the `bt` command has no cap setting) | Firmware plus web | S | Display: see section B |
| Auracast quality tiers and rejection of low-quality sources | R `pc/pc_castq.h` | Partial: fixed LC3 48 kHz | Firmware | S | Value is for the owner to judge |

### A4 USB
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| DAC sample rate rules: halve / quarter when above the cap, reject when below the floor | R `pc/pc_halve.h`, `pc_dacmax.h`, `pc_lowrate.h`, `guide/17` | Partial: Nano always resamples with polyphase, no halving, no rejection | Firmware | S | Closely tied to the scheduled "sample rate test + DAC cap detection"; decide after it is done |
| (USB flash drive, USB sound card, USB keyboard) | R `guide/14` | See section D | — | — | Only one USB host port, taken by the DAC |

### A5 Card and files
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| Plain-language mount failure reasons (GPT, no filesystem, no response) with "what to do" | R `pc/pc_sdguide.h`, `guide/12` | Partial: red LED 2 blinks = no card; reason unconfirmed | Firmware (add `sdreason` to `st`); display in B | S | Adjacent to the scheduled card formatting flow |
| Card protection: handling a card that stops responding after an unclean unplug | R `features/base.md` CARDSAFE | Unconfirmed | Firmware | S–M | Lower risk when there is no flash-drive mode |
| Skip files of 2 GiB or more | R `guide/12` | Unconfirmed | Firmware | S | Avoids FatFs boundary problems |
| Settings backup to the card (keep 30 copies, excluding Wi-Fi passwords and Bluetooth keys) | NS `TODO.md` "Backup" | None | Firmware (UART); or web export in section B | S | Under the rule that BLE cannot write the card, web export fits better |
| Card content pack version check (`pack.txt`) | R `app/main/pack_stamp.c`, `pc/pc_pack.h` | None | Firmware | S | Nano's scene files are generated by `make_scenes.py`; low value |

### A6 Sound processing
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| velvet room reverb (round's 14th effect) | R `features/fx.md` T17, `pc/pc_fxapp.h` | None (Nano has 13) | Firmware | S | Heavy; round enables it only for wired playback |
| Prompt sounds: short chip-timbre synthesized tones mixed into the output before volume | R `app/main/sfx.c`, `sfx_bank.def`, `pc/pc_sfx.h` | None (raised as `ideas.md` #3, not decided) | Firmware | S–M | Needs a mixing point in the decode task; prerequisite for games / timers making sound in section C |
| Test tone generator (sine, square, triangle, sawtooth, C2–C6) | R `app/main/test_tone.c`, `pc/pc_tuner.h` | Partial: `bt tone` (headphones only), `mkwav` (UART) | Firmware | S | For testing headphones and DACs; add a button on the web page |
| Vocal removal (subtract the part identical in left and right, add/subtract a few samples each) | CC `requirements.md` §2.7; `chipchill-dsp` | None | Firmware (add to the effect chain) | S | Cheap effect; CC states about 30 dB reduction at 800 Hz |
| Key shift ±12 semitones (tempo unchanged) | CC `crates/libstretch-sys`; `requirements.md` §2.8 | None (the scheduled "playback speed" only handles tempo) | Firmware | M | Signalsmith Stretch uses core 1; only needed for ordinary audio files |
| More effect nodes: Lo-fi, de-esser, transient, hall reverb (FDN), convolution (impulse response), linear-phase EQ, headphone surround | CC `crates/chipchill-dsp/src/nodes`; `requirements.md` §2.5 | None | Firmware | M–L each | All heavy; round's effect chain already takes 60% of core 1 |
| Loudness normalization (EBU R128 / BS.1770) | CC `crates/chipchill-loudness`; requirements D7 | None (ReplayGain only reads tags) | On board L; or PC-side tool writes tags (S) | S–L | On-board scanning is too heavy; PC side recommended |
| Per-track volume correction for chiptunes (take the median over the whole track, adjust only if outside the −22…−16 dBFS corridor) | NS `TODO.md` "Level correction (chiplib)" | None (chip files have no ReplayGain tags) | Firmware or offline | M | NS's first full-library index took 21 minutes; must be computed offline and stored on the card |
| Beat detection (BPM, beat phase) | R `pc/pc_beat.h`; CC `chipchill-dsp/src/beat.rs` | None | Firmware; or the web page computes it from the 32 bands | S–M | Only needed for LED-follows-beat and rhythm games |
| Remember effect settings per output device (DAC, one set per headphone) | CC `requirements.md` §2.5 | None | Firmware | S–M | Each fx.txt is a few hundred bytes |
| Binaural beats (brainwave tones): two sine waves synthesized live | SM `data_pipeline/render_brainwave_loops.py`; `docs/ideas.md` #20 | Unconfirmed (scene files are generated from the SM database; whether they contain brainwave loops was not checked) | Firmware | S | Lossy encoding may weaken the effect |
| Custom noise scenes: pick layers, per-layer volume, save as a custom scene | R `features/bluetooth.md` "Custom noise scene pack", `pc/pc_layerset.h`; SM App Scenes | Partial: scenes are generated by a PC script; cannot be edited on the device | Firmware plus web (see B) | M | Scenes use about 26 KB more internal RAM than other sources; layer limit 3 |

### A7 Time and scheduling
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| Time zone (POSIX string such as `CST-8`) | R `guide/12` (`tz`), `app/main/clock_svc.c` | Unconfirmed (night scheduling needs NTP; time zone handling not checked) | Firmware | S | Do together with the scheduled "web time sync" |
| Breathing guide: LED breathing plus noise follows (inhale, hold, exhale, hold) | R `pc/pc_breath.h`, `ui/scr_breath.c`; requirements F10 (P3) | None | Firmware (LED, noise) plus web (rhythm settings) | S | Single LED; night cap must be handled; different from the rejected "LED time light" |

### A8 Diagnostics and maintenance
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| Add PC address to the crash log (panic handler) | R `pc/pc_crash.h`; requirements F1 "no PC address yet" | Partial | Firmware | S–M | With no screen this is the only clue |
| Auto-restart when playback is stuck (position unchanged for 60 seconds restarts the source, at most 3 times per hour) | NS `TODO.md` "Watchdog" | None (only the IDF task watchdog) | Firmware | S | The existing underrun counter can serve as the signal |
| Chiptune decode CPU benchmark (per-block timing, report the distribution) | R `app/main/chipbench_ctl.c`, `pc/pc_chipbench.h` | Partial: `tools/stress.py` measures from outside | Firmware | S | The per-format CPU table does not exist yet |
| LAB: runtime knobs (formerly compile-time constants, changed by command) | R `pc/pc_lab.h`, `features/base.md` LAB | None | Firmware | S | Do it only when needed |
| Low-memory protection (refuse to open https and degrade when internal RAM is too low) | R `app/main/lowmem.c`, `pc/pc_lowmem.h` | Unconfirmed | Firmware | S | Internal RAM is the bottleneck, worth checking |
| Display version number and build info | R `guide` "Status" page | Unconfirmed | Firmware (`st` / `ver`) | S | Used when troubleshooting |

### A9 Settings
| Feature | Source | Nano status | Approach | Cost | Notes |
|---|---|---|---|---|---|
| LED modes: follow music (spectrum colors, beat flash), breathing, pulse, solid color | JC `src/led/led_effects.c` (11 kinds, 16-LED strip) | None (LED only shows status) | Firmware plus web | S–M | Only one RGB LED; night cap must still apply; recommend off by default |
| Experimental CPU clock (320 MHz, automatic recovery after a crash) | R `app/main/cpu_clock.c`, `guide/11` | None | Firmware | S | round itself marks it experimental; high risk, not necessary |

---

## B. Firmware plus web: usable when the web page displays or operates what used to rely on a screen

| Feature | Source | Nano status | Approach | Cost | Notes (what else the box must send) |
|---|---|---|---|---|---|
| Library browsing: by artist / album / year / folder, shuffle all, newest, search; data stored in IndexedDB | NS `panel/panel.py` (MUSIC), `musiclib/app.py` (`/api/library`); R `ui/scr_tracks.c`, `ui/scr_mp3.c`; `docs/ideas.md` #11 | Partial: the page can browse files level by level; no tags, no search | Both | M | **New**: a batch tag command (today `ls` returns only file names, `st` only the current track): title, artist, album, year, track number, length; about 100 bytes per file, thousands of tracks need batching | <!-- 0.4.0: search by title / artist / album / file name and "shuffle everything" are in the Music page (library sheet); browsing by artist / album / year is still open -->
| Queue: insert next track, list, clear | NS `musiclib/app.py` (`/api/queue`); CC `chipchill-core/src/queue.rs` | None | Both | S–M | **New**: `queue add/clear/list` commands; list kept in PSRAM |
| Cover art display (embedded or `cover.jpg` in the same folder) | R `app/main/thumb_svc.c`, `ui/scr_covers.c`; NS `/api/cover` | None; the `ideas.md` proposer advises against (BLE is slow), **no owner decision seen** | Both | M–L | If done: send only embedded covers ≤30 KB, reusing `lrc`'s base64 line splitting; large images need downscaling, round takes 3.4 seconds per image on FakePod and uses PSRAM. Another route: the web page looks up covers online by tags, no box change needed |
| Track detail page: title, artist, album, date, track number, copyright, description; technical info (bitrate, sample rate, channels, file size) | R `ui/scr_meta.c`; CC `requirements.md` §2.3 | Partial: only title / artist / album | Both | S | **New**: `st` or `info` sends a few more fields (`pc_id3` already parses more) |
| Chiptune info: host, chip, game, composer, track count, per-channel names | CC `chipchill-core/src/details`; `requirements.md` §2.3 | Partial | Both | S–M | **New**: GME's info fields |
| Voice bars / piano roll; voice mute and solo (chip, tracker) | R `ui/scr_viz.c`, `pc/pc_voice.h`, `pc_vmute.h`; JC; CC `chipchill-viz/src/pages/voices.rs`, `roll.rs` | None (only 32 bands are sent) | Both | M | **New**: another BLE notification, per-voice level plus note name about 16 bytes × 30 per second; write a mute mask. The back-end voice snapshot lives in PSRAM, small load on core 1 |
| Chiptune navigation: platform→game→track (with track names) | R `ui/scr_chip.c`; NS `chiplib` | Partial: can only walk folders | Web (group by tags) | S–M | Depends on the batch tags above |
| Output "honest explanation" page: output, source, processing, bits, slot width, volume, each with a reason (setting / headphone / DAC / busy) | R `pc/pc_outstat.h`, `guide/17` | Partial: `st` has format, sample rate, output | Both | S | **New**: `st` adds reason fields and actual processing (resample, passthrough, effects forcing processing) |
| Bluetooth audio page: headphone maximum capability vs actual negotiation (codec, sample rate, bit depth, bitrate) | R `ui/scr_btaudio.c`, `guide/17` | Partial: `st` has `bt` and codec name | Both | S | **New**: negotiation result, current LDAC bitrate |
| Diagnostics page: reboot reason, crash log, underrun history, uptime, Wi-Fi signal, chip temperature | NS `TODO.md` "hostctl status"; R `guide` "Status" page | Partial: the page has CPU and memory curves | Both | S–M | **New**: BLE reads `crash.txt` (currently UART only? unconfirmed); `st` adds uptime, RSSI; S31 temperature sensor unconfirmed |
| Card page: plain-language card status, a ladder of "which formats this card can keep up with" | R `ui/scr_cardtest.c`, `ui/scr_card.c`, `guide/12` | (Card speed test and formatting are scheduled, see F) | Web | — | Reminder only: the ladder criteria (1.5× the required speed / 75%) are rules round already settled, can be reused directly |
| Scene editor: pick layers, per-layer volume, save as a "recipe" (stored in the web page, sent to the box when needed) | SM App `ScenesScreen` / `NowPlayingScreen`; R `ui/scr_noise.c`; `docs/ideas.md` §5 | Partial: `scene N` plays fixed scenes on the card | Both | M | **New**: `scene` accepts a layer list and volumes, adjust single layers live; layer limit 3, scenes use about 26 KB more internal RAM |
| Scene / recipe URL (an NFC sticker tap opens the web page and applies "tonight's recipe") | TT `js/nfc.js`, `ui-share.js`; `docs/ideas.md` #15 | None | Web | S | Web Bluetooth needs a user gesture, reconnecting still needs a tap |
| Lyrics: word-by-word highlight, SRT / WebVTT, commentary subtitle packs (matched by file hash) | CC `crates/chipchill-lyrics`; `requirements.md` §2.7 | Partial: LRC timing works; per-word timing is discarded (`lrc.js`); no SRT / VTT | Web; the box's `lrc` must be able to send `.srt` | S | `lrc` currently reads only the same-named `.lrc` |
| Tag encoding repair (Big5 / GBK / Shift-JIS misread as Latin-1) | CC `chipchill-core/src/text_repair.rs`; `requirements.md` §2.3 | Unconfirmed (lyrics already handled; tags not checked) | Web; box sends raw bytes | S–M | Do not repair by default, let the user choose when it happens |
| Guess artist and title from the file name when tags are incomplete | CC `chipchill-library/src/guess.rs` | None | Web | S | Used only when there is no title |
| Statistics page: listening time, rankings, twelve-week grid, badges | CC `requirements.md` §2.10; JC `src/app/play_stats.c` | (Statistics data is scheduled, see F); rankings and badges none | Web | M | Data comes from the scheduled statistics; badges are extra content and may be skipped |
| Tuning by ear: 25 words named by how they sound (warm, bright...) → EQ bands, curve layering | CC `requirements.md` §2.5 | Partial: the page already has an EQ editor and AutoEq / APO import (`web/eq-nano.js`); REW format and word-based tuning do not exist | Web (converted to `fx set`) | M | No box change needed |
| Settings backup / restore: export all settings and effects to a file, import | NS `TODO.md` "Backup"; CC TOML preset | None | Web plus firmware reading all settings | S–M | **New**: a dump command |
| Web flashing (Web Serial plus esptool-js, with backup and hash check) | R `tools/web/flasher.js`, `guide/13`; requirements C8 (P3) | None | Web (no firmware change) | M | Not OTA (OTA was rejected); whether the dev board's serial port and DAC port are separate is unconfirmed |
| Station page enhancements: recently played, favorites export/import, station logos | TT `js/fav.js`, `ui-fav.js`, `README` | Partial: search and on-card favorites exist | Web | S | Stored in localStorage; no preview listening (the web page makes no sound) |
| Page color themes (ten) | R `guide/18`, `features/themes-icons.md` | Partial: follows system light/dark; visualization has a palette | Web | S | Low value |
| Native app (iOS has no Web Bluetooth) | requirements C3 (P2) | None | — | L | Listed only; CC has Android / Kotlin, but that is a different product |

---

## C. Pure web "mini apps": unrelated or nearly unrelated to the box, usable right inside the control web page

**First, answers to three questions.**

1. **Does round have a browser / WASM version? No.** The only WASM in the whole repo is the web tool's `tools/web/vendor/harfbuzzjs/.../harfbuzz-subset.wasm` (for font subsetting). The simulator `R/sim/` is native Linux (SDL2 plus LVGL plus `sim/shim`, `sim/fake_*.c`; you must run `make build` first to generate `app/sdkconfig`), has no Emscripten configuration; no `emcc` / `wasm` build script can be found (`grep` over the whole repo). This machine also has no `emcc` / `clang`, only `node` v20, so I **cannot verify here** whether compiling to WASM would work on the first try.
2. **Can the logic be used as is? Mostly yes; the screens cannot.** The following `pc/*.h` are all pure C using only libc (`string.h`, `math.h`, `stdlib.h`; no ESP-IDF, no LVGL): `pc_game_*` (rules of 15 games), `pc_clockapp`, `pc_timers`, `pc_fortune`, `pc_habit`, `pc_breath`, `pc_vocab`, `pc_reel`, `pc_listpick`, `pc_ambient`, `pc_beat`, `pc_tuner`, `pc_dial`, `pc_clockface`, about 5,200 lines in total, plus 182 host-side tests (`components/player_core/host_test/test_*.c`). **The screens live in `ui/scr_*.c` and shared LVGL components such as `ui_arena`, `ui_sectors`, `ui_board`, and cannot be reused**; every program must be redrawn with canvas / SVG.
3. **So the cost is mainly the screens, not the rules.** There are two approaches: (a) use Emscripten to compile `pc_*.c` into a `.wasm` of a few tens of KB, with a thin wrapper (structs need hand-written JS mappings, about half a day per game); (b) rewrite the rules directly in JS following the C, then compare against golden vectors produced by the host tests. TT already has this precedent (TT's `js/viz` is a JS port of CC's visualization, with `tests/fixtures/viz-*.json` generated by `tools/chipchill-fixtures`). I prefer (b): each program is only 60–500 lines and there is no WASM toolchain; only the games with heavier AI search (Connect Four, dominoes, `pc_game_ai.h`) are worth considering for WASM. Moving the "whole simulator into the browser" (LVGL plus SDL2 through Emscripten) would be L and needs CJK fonts, not recommended. License: R file headers are LGPL-2.1-or-later, a JS port keeps it; TT uses the same license.

**Sound rule**: the web page makes no sound. So each program's sound effects have only three options: (1) silence, using vibration (`navigator.vibrate`, needs a phone), notifications, or screen flashes instead; (2) ask the box to play — **the existing commands can only `play` files on the card and will interrupt the music currently playing**; (3) after the A6 "prompt sounds" are done, the box mixes in short tones before volume (R's approach: `sfx.c`, used by both games and timers). The "Sound" column in the table below says which one is feasible. **Nano's web page currently uses no screen wake lock, notifications or vibration** (none found in `index.html`), so the first C program must add them too.

| Feature | Source | Box involvement | Porting approach | Cost | Sound and notes |
|---|---|---|---|---|---|
| **Clock and time** | | | | | |
| Bedside clock face: large dark-red clock plus sleep time remaining plus spectrum, screen kept awake | `docs/ideas.md` #16; R `ui/clock_face.c`, `pc/pc_clockface.h`; TT `js/wakelock.js` | Uses the box's `st` (sleep remaining) and spectrum; the clock itself does not need it | JS (hand angle formulas are in `pc_clockface.h`, very short) | S | Silent. Must be very dim at night; a screen that stays on drains the phone battery |
| Multiple clock faces (analog, digital, info, HUD) | R `ui/clock_face.c`, `ui/scr_clock.c`, `pc/pc_clockface.h`; `_player/faces.zip` (images in the card content pack) | No | Redraw with canvas / SVG; HUD faces are an image pack, needs your own art | S–M each | Silent |
| World clock / time zones | R `app/main/clock_svc.c` | No | JS `Intl` | S | — |
| Sunrise and sunset, moon phase, 24 solar terms, city table | R `pc/pc_clockface.h` (sundial), console moon; JC `docs/decisions/0018`, `tools/gen_city_table.py`; JC `src/time/moon.c`, `city.c` | No (location chosen by the user, no geolocation required) | JS formulas (computable from date and time alone); JC explicitly dropped the lunar calendar | S–M | Silent |
| Countdown timer, stopwatch, lap times | R `pc/pc_timers.h` (96 lines), `app/main/timers_svc.c` | No; optional: when time is up the box flashes its LED or stops playback | JS | S | When time is up: vibration plus notification plus screen flash; box sound needs the A6 prompt sounds |
| Pomodoro timer | R `pc/pc_clockapp.h` (75 lines); requirements D10 (P3) | No; optional: box plays noise | JS | S | Same as above; R only vibrates while music is playing, without interrupting it |
| Drink water reminder | R `app/main/drink_svc.c`, `pc/pc_habit.h` | No | JS plus localStorage | S | Needs the page open; notification permission |
| Habit check-in (daily checklist) | R `pc/pc_habit.h` (100 lines), `ui/scr_habits.c` | No | JS plus IndexedDB | S | Silent |
| Breathing guide (ring, optional breathing sound) | R `pc/pc_breath.h` (69 lines), `ui/scr_breath.c` | Optional: box LED and noise in sync (A7) | JS | S | Breathing sound goes through the box's noise; web is silent |
| Counters (2 / 4 / 8) | R `ui/scr_counter.c`, `pc/pc_gamesave.h` | No | JS plus localStorage | S | Vibration |
| Flashlight (all white, brightest) | R `ui/ui_torch.c`, `guide/07` | No | Pure white screen plus screen wake lock | S | Phones already have it; low value |
| **Utilities** | | | | | |
| Fortune slips (omikuji) and spinning wheel; text customizable | R `pc/pc_fortune.h` (252 lines), `app/main/fortune_text.c`, `ui/scr_fortune.c` | No | JS; data is C strings, just copy them out | S | Silent; a daily seed makes the result the same within a day |
| Lunch / pick a person (take turns without repeats) / idea generator | R `pc/pc_listpick.h`, `ui/scr_lists.c`; data `R/tools/web/lists/*.json` (plain JSON) | No | JS; list JSON is ready-made | S | Silent. Note `assets/lists/*.zip` are font packs, do not use them as data |
| Dice, slot machine | R `pc/pc_reel.h` (176 lines), `assets/slot_syms.bin`, `ui/scr_games.c` | No | JS plus canvas | S | Vibration; slot payout rules are in `pc_reel.h` |
| Vocabulary quiz (flash cards, wrong answers reappear) | R `pc/pc_vocab.h` (370 lines), `ui/scr_vocab.c`, `tools/gen/make_vocab.py`; data ECDICT (MIT) | No | JS; word list must be supplied (`assets/vocab/sample.zip` is a font pack format, not plain text) | M | Silent |
| Bubble wrap popping | R `ui/ui_bubbles.c`, `ui/scr_bubbles.c` | No | canvas | S | Vibration |
| Sound bank preview (chip timbres) | R `ui/scr_sfxbank.c`, `sfx_bank.def` | The box must make the sound | The web page only sends "play number N" | M | Needs A6 prompt sounds; the web page itself does not play |
| Ambient screens: lava lamp, fish tank, campfire, night light (five brightness levels, three tones) | R `pc/pc_ambient.h` (495 lines), `ui/ambient_tone.c`, `ui/scr_ambient.c` | Optional: varies with spectrum or sleep remaining | JS / canvas; motion logic is all in pure C | M | Silent. Brightness steps 20–80%, night friendly |
| **Games** (15; R uses only taps, no dragging, so the web version can use touch directly) | `app/main/ui/games.def`; `pc/pc_game_*.h`; `guide/07` | See each row | Rules in JS / WASM, redraw the screens | See each row | All: silent plus vibration; if sound is wanted, go through A6 prompt sounds. D11 / F14 originally said "no games", meaning because the box has no screen; **the web version is a new question, please let the owner decide again** |
| Tic-tac-toe (with computer opponent) | `pc/pc_game_ttt.h` (204 lines), `pc_game_ai.h` | No | JS | S | — |
| Connect Four | `pc/pc_game_c4.h` (317 lines) | No | JS (search needs a time budget, `pc_game_ai.h`) | S–M | — |
| Dominoes | `pc/pc_game_dominoes.h` (163 lines) | No | JS | S–M | — |
| 15 puzzle | `pc/pc_game_puzzle15.h` (105 lines) | No | JS | S | — |
| Game of Life (fine-cell version) | `pc/pc_game_life.h` (276 lines) | No | JS / canvas | S | — |
| Tower stacking | `pc/pc_game_tower.h` (159 lines) | No | JS / canvas | S–M | — |
| Four-color memory (Simon) | `pc/pc_game_simon.h` (87 lines) | No | JS | S | Originally relied on four tones; the silent version uses flashes plus vibration |
| Safe cracking | `pc/pc_game_safe.h` (83 lines), `pc_dial.h` | No | JS: use dragging or two buttons in place of the knob | S | Proximity hints become vibration |
| Rotating deflector | `pc/pc_game_deflect.h` (212 lines) | No | JS / canvas | M | Knob becomes dragging |
| Ring breakout | `pc/pc_game_breakout.h` (396 lines) | No | JS / canvas | M | Knob becomes dragging |
| Spirograph | `pc/pc_game_spiro.h` (117 lines) | No | JS / canvas | S | Pure drawing, best suited to the web |
| Knob toys (wind-up, fishing, maze) | `pc/pc_game_knobtoy.h` (110 lines), `pc_game_maze.h` (264 lines), `ui/knobtoy_maze.h` | No | JS; maze gravity can use the phone motion sensor (see D) | M | — |
| Beat tapping | `pc/pc_game_beat.h`, `pc_beat.h`, `ui/ui_beat.c` | **Uses spectrum**: the box sends 32 bands about every 33 ms | JS: beat detection computed from the spectrum; the judging window must be widened (BLE jitter, estimated 30–100 ms, not measured) | M | Music is played by the box, the web page only judges; out of sync with headphone latency |
| Guess the song | `pc/pc_game_guess.h`, `ui/scr_game_guess.c` | **Uses audio**: the box plays a 2 or 5 second clip, options come from library tags | JS; needs the batch tags from section B | M | There is no "start playing from the middle of the file" command (only resume bookmarks); a version that plays from the start is feasible |
| Radio dial treasure hunt | `pc/pc_game_radio.h` (131 lines), `pc_dial.h` | No (optional: actually switch stations) | JS | S | Dial proximity hints become vibration |

---

## D. Needs hardware the board does not have

| Feature | Source | What is missing | Web substitute | Cost | Notes |
|---|---|---|---|---|---|
| Tuner (hear the note name, cents off, A4 reference 430–450) | R `app/main/tuner_svc.c`, `pc/pc_tuner.h` (138-line YIN detection), `ui/scr_tuner.c` | Microphone | **Yes, move to C**: phone microphone `getUserMedia` plus a JS port of YIN | S–M | The "sounding" half cannot be done by the web page (no sound); the A6 test tone can hand it to the box |
| Microphone on the USB DAC dongle (nicknamed 小尾巴, "little tail") (measure ambient noise, make masking noise follow) | `docs/ideas.md` #18 | Microphone; whether the dongle has an input is unverified | The phone microphone can also measure, but the page must stay open | M–L | The original proposer recommends leaving it for later |
| Tilt maze, motion games | R `app/main/imu_svc.c`, `pc/pc_imu.h`, `pc_imucal.h`, `pc/pc_game_maze.h` | IMU (QMI8658) | **Yes, move to C**: phone `DeviceMotionEvent` (iOS needs permission) | M | Calibration and zeroing logic are in `pc_imucal.h` |
| Haptic feedback (haptic motor DRV2605L) | R `guide/06`, `guide/11`; bsp `haptics` | Haptic motor | **Yes, move to C**: `navigator.vibrate` (not supported by iOS Safari) | S | Already folded into the programs in section C |
| Battery and power management (fuel gauge, charging screen, auto power-off, refuse to boot at low battery) | R `pc/pc_axp2101.h`, `pc/pc_pwrpol.h`, `app/main/power_svc.c`, `charge_mode.c`, `ui/scr_charge.c` | Battery and PMU | None | — | Nano is USB powered, not applicable |
| Real-time clock (time survives power loss) | R `pc/pc_rtc85063.h`; JC `docs/decisions/0018` (DS3231) | RTC chip | Partial: the scheduled "web time sync" sets the time on every connection | M (hardware) | After a power loss, night scheduling must wait for time sync; JC's conclusion is that RTC and NTP complement each other |
| USB flash drive (card as the computer's disk), USB sound card, USB / BLE keyboard | R `app/main/ext_mode.c`, `ext_uac.c`, `ext_hid_send.c`, `guide/14`; requirements A11 (P3) | A second USB device port (Nano's only USB-C is the host port, taken by the DAC; whether the dev board's other port can act as a device is unconfirmed) | Partial: BLE keyboard and BLE MIDI do not need USB | L | In round this mode is a reboot to switch modes, and Nano has no screen to prompt |
| Screen edge light ring (volume arc, LED ring effects, instrument LED ring) | R `ui/ledrim.c`, `pc/pc_ledring.h`, `pc_ledfx.h`, `pc/pc_viz.h` | Screen or LED ring | The web visualization already has spectrum and so on | — | Single-LED counterpart: see A9 |
| Touch / knob-specific operation (nine-grid, axis buttons, knob borrowing, re-layout) | R `ui/ui_ninegrid.c`, `ui_axis.c`, `ui_ring.c`; `features/ui.md` | Screen, knob | The web page itself is a touch UI | — | No need to port |
| A speaker so Nano can make sound (alarm, game sounds, prompt sounds) | All | Speaker; only possible through the DAC or Bluetooth | None (the web page makes no sound) | — | Prompt sounds are audible only when an output is present; this is why the alarm was rejected |
| Remote control without the web page: (1) an IR receiver with learnable keys (any IR remote; possibly forwarding IR later), (2) a BLE HID remote such as the Chromecast / Google TV remote, with the box as BLE central | Owner's idea, 2026-12 (not in a reference project) | (1) An IR receiver part on one GPIO. (2) GATT client and BLE HID host in the firmware (`esp_hidh`), not enabled today (only GATT server) | The control page (BLE or UART) already does everything; the wired in-line keys are missing when a plain speaker is plugged in | M | **Decision: not implemented now; kept as a possible trade-off, not a rejection.** IR is the cheaper and safer one (no radio, no effect on audio). BLE HID: the remote pairs with one device only (re-pairing takes it from the TV); the box would scan / stay connected beside the control link and Classic A2DP. Proposed rule: active only while the source is the card, noise / scenes or an HTTP radio, and switched off while Bluetooth audio (A2DP / phone) plays. Unmeasured: audio glitches from scanning on the ESP32-S31, connection count and RAM, how a sleeping remote reconnects. Third option: an advertising-only button (a cheap BLE beacon that broadcasts a packet with an ID and a counter, no pairing; the packet format could be our own, e.g. a small ESP32-C3 sender). **Advantages:** it is a good broadcast design: no pairing, no connection, one sender can reach many listeners, the sender sleeps between presses and costs almost nothing, and only a GAP scan is needed (no GATT client). **Drawbacks:** the cost moves to the listener: the box must scan all the time (continuous radio time, current draw and heat, and it competes with Wi-Fi and Classic audio); a press is seen only after a scan window, so it can be late or lost; a packet can be replayed unless the counter is signed. **Verdict:** a fine way to broadcast, but a poor fit for this project (a box that streams audio and has few spare radio resources); prefer IR |

---

## E. Not applicable or already rejected by the owner (do not bring up again)

**E1 Owner decisions (from `docs/requirements.md`)**
| Item | Source | Decision |
|---|---|---|
| Alarm clock (including multiple, weekdays, alarm safeguard, snooze) | NS `hostctl/cues.py`; CC; JC `wake_alarm.c`; R `pc/pc_clockapp.h` | Night of 2026-11-24: the box has no speaker, nobody may hear it; removed from firmware and web (D2, F7) |
| Radio time-shift buffer (pause, rewind) | `ideas.md` #9 | Night of 2026-11-24: not doing it |
| Headphones as buttons (headphone on/off triggers bedtime, snooze) | `ideas.md` #2 | Night of 2026-11-24: not doing it (headphone buttons and the USB DAC dongle (小尾巴) inline controls are kept) |
| JukeDial's "flatten" folders (`export` / `music` / `音乐` / `音樂`, later a list in `_player/flatten.txt`) and its T9 pinyin / zhuyin song search (a ~290 KB reading table) | JD `pc_library.c`, `pc_search.c` | 2026-12-09: not taken over. Nano plays the whole card as one range and shows real folders in the file list, so the tree shape the flattening changes is not shown; a phone types Chinese directly. If a folder / artist browsing page is added later, take the configurable version (list on the card, the index remembers its hash and rescans) |
| Night program schedule (cues: source plus time window plus fade in/out) | NS `hostctl/cues.py`, `panel` "Schedule" | Night of 2026-11-24: not doing it |
| LED time light / sunrise brightening | `ideas.md` #6 | Night of 2026-11-24: not doing it |
| OTA update | R `docs/web-hosting.md`; requirements F13 | Not doing it; reflash on failure (web Web Serial flashing is a separate matter, see B) |
| Long-duration soak test | R `app/main/soak_log.c` | 2026-11-24: not doing it |
| Waveform (oscilloscope) and phase (goniometer) visualizations | TT `js/viz/plugins`; CC `chipchill-viz` (scope, xy) | The device does not send waveforms; decided as unsupported (C9) |
| Phone→box→headphones relay | requirements A8 | Not possible (Bluedroid supports only one A2DP role at a time, tried on the board) |
| Auracast listening | R `guide/05`; requirements A12 | 2026-11-25: broadcast only |
| Video | `README.md` | Not doing it |
| Writing files, deleting files, changing pins over BLE (including web music upload, card file management) | NS `/api/upload`; CC `chipchill-transfer` | C5: the control layer is open, file writing only over the serial port; the single exception is `radio.txt` |
| Using Wi-Fi as a control channel (AirPlay, DLNA, Spotify Connect, local web page) | NS `dashboard`, shairport-sync | `README.md`: Wi-Fi is used only for radio and NTP |
| Web page making sound (web preview of stations, silent audio for lock-screen media keys) | TT `README` (preview-listen, media keys); `ideas.md` | Owner rule: the web page must not make sound |
| TF card formatting (cards that read normally) | R `app/main/sd_format.c` | 2026-11-25: allowed only on mount failure, with three-step confirmation (scheduled, see F) |

**E2 Not applicable (missing hardware or no screen; not an owner decision)**
| Item | Source | Reason |
|---|---|---|
| Album gallery, cover disc, boot screen, theme and font packs, nine-grid UI, first-boot language menu | R `ui/scr_album.c`, `guide/12`, `guide/18`, `features/ui.md` | No screen (the web page already has three languages and light/dark) |
| Cute pet (a character dancing to the music) | CC `crates/chipchill-pet`; requirements D11 | requirements marks it "not doing", and it needs a screen; if you want a web version, please raise it separately |
| Instrument apps (drum pad, metronome, looper, sampler kit, chip / FM timbres, BLE MIDI) | R `app/main/instrument.c`, `inst_*.c`, `guide/08`; JC `src/looper`, `src/midi`; CC `chipchill-midi` | requirements F14 judged it not applicable; if reconsidered: web Web MIDI→BLE→box synthesis, cost L, uses internal RAM and core 1 |
| HLS radio (TS / AAC segments) | R `pc/pc_hls.h`, `pc_ts.h`, `guide/04` | requirements A6 and README say "not doing / unsupported", no owner reason recorded; if reconsidered R already has a pure C implementation, cost M |
| GSF (mGBA), DSD, APE | CC `libmgba-sys`; `ideas.md` "not recommended" | The proposer judged the CPU load too heavy and in competition with LDAC for the core; not an owner decision |
| Voice assistant, TTS | `ideas.md` | No microphone or speaker, uses internal RAM |
| Sleep stage detection | `ideas.md` | No sensor, the data would be fake |
| Service management, system-level EQ, PipeWire volume model, dashboard tiles, Syncthing, panel (buttons plus OLED) | NS `hostctl`, `dashboard`, `panel` | Belongs to CM4 / Linux; Nano is a single firmware |
| License codes and trial period, achievement badges unlocking looks | CC `chipchill-license` | Commercial and app features, not applicable |
| External mode switching (reboot to change mode), safe mode screen, brand rename notes | R `guide/14`, `guide/15` | Nano is always on and needs no mode switching; safe mode already exists (LED red 4 blinks) |
| Virtual pet, Wi-Fi analyzer, infrared, NFC read/write, Sub-GHz, TOTP and other Flipper-style items | R `docs/ideas/flipper-pick-list.md` | round did not implement them, so they do not count as "things the reference projects can do" |

---

## F. Already scheduled, no need to choose

| Item | Notes |
|---|---|
| TF card speed test and protected formatting "only on mount failure" | In progress (requirements 2026-11-25) |
| Gapless track change | `pc/pc_gapless.h`; requirements F8 |
| Seamless scene looping (crossfade at the seam) | `pc/pc_loop.h` |
| Chiptune packs inside zip archives | `pc/pc_zip.h` |
| Playback speed (change tempo without changing pitch) | `pc/pc_speed.h` |
| Playback statistics | `pc/pc_stats.h` |
| Favorites and play history | `pc/pc_hist.h`, NS `playlog.py` (20 seconds counts as listened) |
| Sample rate test and DAC cap detection | R `app/main/rate_test.c`, `pc/pc_ratetest.h` |
| Volume protection when switching output | See A1: volume cap and per-output volume are adjacent but different items |
| Wi-Fi setup over BLE | JC `docs/decisions/0019`, `web/provision.js`; requirements C7 |
| Time sync from the web page | See A7: time zone must be handled together |

---

## Recommendations

**The 10 items I would do first (value / cost, bedside box first)**
1. **Volume cap plus per-output remembered volume (A1, S)**: no screen, often used in the middle of the night; cheapest when done together with the scheduled volume protection.
2. **Library browsing, search, queue (B, M plus S)**: with no screen, "finding a song" can only be done by walking `ls` level by level in the web page; once the batch tag command exists, several later items (chiptune navigation, guess the song, statistics page) can use it.
3. **Mount failure reasons and diagnostics page (A5 plus B, S)**: the only clue when there is no screen; just a few more fields in `st`, uses neither core nor internal RAM.
4. **Output "honest explanation" page plus Bluetooth audio page (B, S)**: headphone sound quality problems most often get stuck on "what was actually negotiated", which today can only be seen over UART.
5. **Skip the track from the last crash (A1, S)**: with no screen and frequent playing of chiptune / tracker bad files, this avoids boot loops.
6. **Show the song title for phone streaming (A1, M)**: speaker mode is a commonly used feature, the web page already has the tag fields and only lacks the data.
7. **Bedside clock face (C, S) plus screen wake lock**: pure web, no firmware change, and also the first building block the other section C programs need (wake lock, notifications, vibration).
8. **Breathing guide (A7 plus C, S)**: the LED is already there, the noise is already there, requirements F10 listed it as a candidate long ago.
9. **Prompt sounds (A6, S–M)**: unlocks every section C program that needs "sound" (timers, guess the song, sound bank), and is the only approach that does not violate "the web page makes no sound".
10. **Voice bars and voice mute / solo (B, M)**: chiptunes are P1, this is a signature feature of all three projects round / JC / CC, and the cost lies in one new notification characteristic.

Alternates: weighted shuffle (A1, S), settings backup (B, S–M), scene editor (B, M, mind the 26 KB internal RAM), crossfade between tracks (merge into the scheduled gapless track change).

**5 fun but optional ones (C, none touch the firmware)**
1. **Ambient screens** (lava lamp, fish tank, campfire, night light; `pc_ambient.h`): low brightness at night, can vary with the spectrum, best suited to the bedside.
2. **Fortune slips and spinning wheel** (`pc_fortune.h`): data is ready, logic is 250 lines, a small bedtime ritual.
3. **Spirograph** (`pc_game_spiro.h`): pure drawing, no winning or losing, prettier on the web than on a 360 round screen.
4. **Beat tapping** (`pc_game_beat.h`): the only game that "listens" to the box's spectrum, and it also verifies the timing accuracy of the BLE spectrum.
5. **Moon phase / sunrise / solar terms** (`pc_clockface.h`, JC 0018): computable from the date alone, pairs with the bedside clock face.

---

## Appendix: Things I Could Not Determine
- This machine has no `emcc` / `clang`, so WASM compilation could not be verified; for the `pc_*` files, "uses only libc" was judged solely by reading `#include`.
- That `ls` returns only file names comes from reading the source; whether BLE can read `crash.txt`, whether the S31 has a temperature sensor, and whether the dev board's second USB port can act as a device are all unconfirmed.
- For A1's "remember volume per output", A5's card protection, and A8's low-memory protection and version display, the Nano status is marked "unconfirmed" and needs a check item by item by reading `player.c` / `settings.c`.
- In section C, the "BLE spectrum judging window 30–100 ms" is an estimate, not measured.
- The S / M / L costs are my estimates, never implemented; for R's tags and setting details, `docs/guide/zh-TW` is authoritative, and they were not checked one by one inside `app/main`.
