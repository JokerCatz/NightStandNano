# Measurement log

Tools: `tools/stress.py load` (8–10 s per scenario, reads `cpu`, `mem`, `big`, `und` from `st`), `tools/stress.py leak N`, and the UART command `memwatch [seconds]` (samples internal RAM every 10 ms to find short-lived lows).
Board: ESP32-S31 dev board, Wi-Fi + Classic Bluetooth + BLE all on, output to the USB dongle.

## 2026-11-25 Load (CPU is core 0 / core 1)
| Scenario | No BLE client | BLE connected + subscribed to spectrum (33 frames/s) | Internal RAM free (with BLE connected) | Largest contiguous block | Underruns |
|---|---|---|---|---|---|
| Idle | 2% / 1% | 6% / 1% | 99 KB | 63 KB | 0 |
| FLAC 48 kHz | 8% / 12% | 14% / 12% | 95 KB | 61 KB | 0 |
| MP3 | 8% / 14% | 14% / 15% | 95 KB | 61 KB | 0 |
| Opus | 8% / 22% | 14% / 24% | 94 KB | 59 KB | 0 |
| Scene (2-layer Ogg) | 8% / 27% | 14% / 29% | 69 KB | 35 KB | 0 |
| AAC radio | 11% / 17% | 17% / 19% | 81 KB | 47 KB | 0 |
| FLAC + all 11 sound effects | 7% / 73% | 13% / 76% | 94 KB | 61 KB | 0 |
| Scene + all 11 sound effects | 7% / 91% | 14% / 94% | 69 KB | 35 KB | 0 |
| AAC radio + all 11 sound effects | 12% / 75% | 17% / 78% | 81 KB | 47 KB | 0 |

Conclusions:
- Cost of a BLE client connected and watching the spectrum: about +6% on core 0, about +2% on core 1, about −4 KB internal RAM.
- Plain playback is light; turning on all effects together takes about 60% of core 1. Scene + all effects reaches 94%: no underruns, but no headroom.
- A scene uses about 26 KB more internal RAM than other sources (the Ogg decoder's allocation), and the largest contiguous block drops to 35 KB.
- Not measured: Bluetooth headphone output (AAC / SBC / LDAC encoding) together with effects. LDAC takes about half a core (a rough figure), so a rule was set: with LDAC, the heavy effects are paused automatically.

## 2026-11-25 Leaks
`stress.py leak 12`: each round runs, in order, 7 formats, folders, next/previous track, 2 scenes, 2 kinds of noise, radio, tag files, effect on/off, lyrics, bedtime / wake, shuffle, stop, resume; 12 rounds in total.
- Internal RAM: start 103,243 → 102,615 after round 1, then 102,6xx (±150) for the remaining 11 rounds. No leak.
- PSRAM: start 16,395,156 → 15,930,5xx after round 1, then unchanged. The −465 KB in round 1 is buffers allocated on first use and then kept (playback ring, radio ring, lists, etc.).

## Short-lived lows (memwatch)
| Action | Lowest internal RAM | Largest contiguous block at that time |
|---|---|---|
| Start playing MP3 | 91 KB | 55 KB |
| Start playing a scene | 70 KB | 37 KB |
| Connect to radio | 82 KB | 49 KB |

## Boot stages (internal RAM free)
Start 306 KB → 212 KB after Bluetooth init → 194 KB after USB → about 103 KB once Wi-Fi and BLE are both up.

## Note
`heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL)` cannot be trusted on this board: it is the sum of the per-region minimums, so right after boot it is already about 65 KB below the really usable value (at boot free is 306 KB, "min" is 241 KB). So `st` does not report it and reports `big` (largest contiguous block) instead; to see the real short-lived low, use `memwatch`.

## 2026-11-25 Auracast broadcast (`out cast`)
Setup: BLE 5.0 feature set + LE Audio broadcast source (same as JukeDial), LC3 48 kHz stereo (2 BIS, 120 bytes / 10 ms each), Wi-Fi on, Classic Bluetooth on.

**Memory (internal RAM free / largest contiguous block)**
| State | Before the Wi-Fi slimming | After |
|---|---|---|
| Idle, LE Audio not started | 78 KB / 45 KB | 112 KB / 63 KB |
| Broadcasting, nothing playing | 46 KB / 32 KB | 79 KB / 47 KB |
| Broadcast + AAC radio | 32 KB / 31 KB | 69 KB / 35 KB |
| Broadcast + scene | **crash** (Bluetooth controller assert, out of memory) | 53 KB / 32 KB (momentary low 50 KB) |

- Starting LE Audio itself takes about 26 KB, and starting the broadcast takes about 6 KB more.
- "Wi-Fi slimming" = the settings JukeDial measured and uses: static TX buffers 16→6, Wi-Fi hot path executed from flash. Together this frees about 33 KB.
- Turning on the BLE 5.0 + ISO settings and the 1 ms tick by themselves (without starting LE Audio) costs about 25 KB at idle; after the slimming the total is actually larger than before.

**CPU (core 0 / core 1)**: broadcast idle 15% / 19%; broadcast + radio 18% / 24%; broadcast + scene 19% / 47%; broadcast + folder playback (test sine-wave file) 18% / 79–90%. LC3 takes about 1.0–2.4 ms per channel per 10 ms, varying with the signal content.

**Reception quality**: JukeDial listened to the Nano broadcast with `btmode 4`, and both streams were established. With the Nano running Wi-Fi radio and a BLE client connected and subscribed to the spectrum at the same time, 22 of 2000 frames were compensated (about 1.1%); JukeDial's own documentation records about 1.6% with Wi-Fi on. On the Nano side underflow 0, send errors 0.

**BLE control coexisting with the broadcast**: yes. While broadcasting, a BLE client can connect, send commands and receive the spectrum (about 30 frames/s).
- Limitation: the first time LE Audio is started there must be no BLE connection, otherwise IDF asserts (the GATT connection callback of `esp_ble_iso` is called before its queue is created). Approach: before starting, disconnect the client and stop advertising, then restore them after the start; the client just reconnects (about 0.3 s).
- LE Audio cannot be unloaded after it starts; those 26 KB only come back after a reboot. Stopping the broadcast (switching back to another output) only removes the streams and the advertising.

## 2026-11-25 Bluetooth headphone output (AAC, to JukeDial) and effects
| Scenario | Core 0 | Core 1 | Result |
|---|---|---|---|
| FLAC 48 kHz → Bluetooth AAC (including 48→44.1 kHz resampling) | 11–12% | 45–49% | OK |
| Same + all 11 effects (before the shedding mechanism was added) | 12–13% | 87–100% | **Overload**: a 2-second piece took 2.6 s to finish playing, the sound could not keep up |
| Same + all 11 effects (after the shedding mechanism was added) | 13% | 55–56% | Overload detected within about 2 s, heavy effects paused automatically, underruns 0 |

**Automatic shedding**: when core 1 stays at 90% or more for 2 consecutive seconds and heavy effects are running, the heavy effects are paused (light ones stay) until this playback ends or the output is changed; `fxshed` in `st` is 1. This is a general protection that applies to any combination that is too heavy, not only Bluetooth. LDAC has a separate fixed rule (always pause heavy effects).

## 2026-11-25 Gapless playback, scene looping, volume rules
- Tools: UART `dbg oc arm|show` (output-side check: J = sine-prediction jump, Z = consecutive digital silence, see `docs/design.md`), `dbg vol`, `dbg ramp`, `dbg looplen MS`, `dbg xfade MS`, `dbg spare 0|1`, `dbg opendelay MS`, `dbg scene name|file:volume`.
- Gapless playback (997 Hz sine cut into three pieces from a 48 kHz FLAC, 6.5 s): on and off both give 312000 frames, 0 jumps, 0 silence (the ring buffer has 0.5 s of extra buffering, and opening the next file takes only 5–10 ms). 22.05 kHz→48 kHz (resampled): off = 34 frames of silence + 2 jumps at every join; on = 0. MP3 (`-write_xing 1`): the total frame count is exactly 312000 (delay / padding trimmed), and every join has a small step of about 30 LSB (4% of the peak 808), because each piece is encoded independently. `dbg opendelay 800`: if opening the file takes longer than the buffer (0.5 s) there is a gap of about 300 ms (same on and off).
- Scene looping (480 Hz sine, 2-second Ogg with a whole number of periods, 6 joins): crossfade 50 ms = 0 jumps, 0 silence; `dbg xfade 0` (hard cut, equivalent to the old close-and-reopen) gives 45 frames of silence + 1 jump at every join. Layer lengths of the real scenes: scene 1 is 7.9 / 11.4 s, scene 2 is 4.7 / 8.0 s.
- Scene memory (internal RAM free / largest contiguous block, KB): old → new (in-place rewind): scene 1 DAC 74.4/41.0 → 73.7/41.0, scene 2 DAC 75.6/43.0 → 74.9/41.0, broadcast + scene 1 45.9/31.7 → 45.0/31.7, broadcast + scene 2 46.5/31.7 → 46.0/31.7 (lowest point 41.6). With pc_loop's spare decoder (`dbg spare 1`): scene 1 DAC 47.9/31.7, 26 KB less, which would fall below 35 KB while broadcasting, so it is not used.

## 2026-11-25 HLS radio (https, FIP's TS / AAC 185 kbps, 4-second segments, output to the USB dongle)
Tools: `st`, `memwatch 20–25` (spanning several segments), `tools/ble_probe.py --spec`, UART `dbg hlsreuse` / `dbg conns`. Internal RAM in KB.
| Scenario | CPU core 0 / 1 | Internal RAM free | Largest contiguous block | memwatch lowest point (largest block then) | Underruns |
|---|---|---|---|---|---|
| Idle (old firmware → new firmware) | 2% / 1% | 99.6 → 110.9 | 63 → 63 | | 0 |
| HLS https → dongle | 12% / 16–17% | 92.7 | 58 | 87.5 (52) | 0 |
| Same, BLE connected and subscribed to spectrum (30.3 frames/s) | 18% / 17% | 88.6 | 55 → 51 | 83.2 (48) | 0 |
| HLS https → `out cast` (Auracast) | 23–25% / 62–66% | 63.6 | 31 | 58.2 (31) | 0 |
| HLS https → `out cast` + BLE connected and subscribed to spectrum | 24–28% / 32–49% | 59.6 | 31 | 53.4 (31) | 0 |
- For comparison: "AAC radio" in the table above (ICY, BLE connected) is 81 KB / 47 KB; the HLS version has about 7 KB more, because this time the radio's 4 KB read buffer and 8 KB playlist buffer (previously static arrays in internal RAM) were moved to PSRAM; idle therefore has 11 KB more.
- Auracast + https HLS + BLE works: the largest contiguous block is 31 KB, above the lower limit for opening TLS (24 KB, `tls_ok()`); LC3 takes core 1 to 62–66%, with no underruns. If the largest block is below 24 KB, opening a new https connection is refused (status `https: low memory`), and a stream that is already playing is not affected. This refusal path has not been triggered on the board (no combination was found that could safely create that memory state); the logic is the same as JukeDial's.
- Connection reuse (FIP, 4-second segments, about one playlist plus one segment every 4 s): reusing the same `esp_http_client` handle → **1 connection** in 90 s (1 TLS handshake); closing the connection on every request (`dbg hlsreuse 0`) → 22 connections in 66 s, about 20 handshakes per minute, and the segment download time goes from 0.5–1.0 s to about 2.2 s (occasionally 11 s). http streams (BBC 6 Music, AIR) likewise open only 1 connection in 3 minutes.
- Memory across segments: no downward trend over a long run (see below); `tools/stress.py leak 3`: internal RAM 111339 → 110711 (round 1 −484, round 2 −132, round 3 −12), PSRAM constant after round 1. Another HLS-specific cycle (FIP, BBC, LAN VOD, encryption refusal, AC-3 refusal, file on card, ICY radio, stop; 5 rounds): internal RAM 110423 → 110291 (constant from round 2), PSRAM ±240 bytes per round.
- 20 minutes of continuous playback (FIP https, `st` every minute): `pos` +60.0 s per minute, underruns 0, internal RAM 92331–92379 KB constant (no downward trend), largest block 59.4 → 57.3 KB (from minute 15, BLE not connected, a shift in block placement), PSRAM 15,634,992 (one −29 KB dip and then recovery), 305 segments, 1 connection throughout, longest single segment 3.7 s, 0 warnings.
- Also 3 minutes each: Radio Italia (https, TS / AAC, Akamai), BBC 6 Music (http, TS / AAC), a VOD outside the LAN (Apple bipbop, packed AAC, 52 segments in 3 minutes): underruns 0; during minute 2 of Radio Italia the whole local network lost DNS for about 70 s (getaddrinfo failed, and the PC could not ping the gateway either), the stream stalled with status `reconnecting`, and it recovered automatically about 4 s after the network came back.

## 2026-11-25 CPU for chip / tracker formats (USB dongle output at 44.1 kHz, `cpu` from `st`, % of core 1; three samples per file)
Output is directly 44.1 kHz, no resampling, no effects; core 0 stays at a constant 9–12% in these tests (Wi-Fi / BLE idle). Underruns are 0 for all files except where the table says otherwise. "Heaviest" is the highest value measured for that family in this set of files, not a theoretical upper bound.
| Family | Files | Core 1 |
|---|---|---|
| NSF 2A03 | lan master, Danish Mega Pony | 11–16% |
| NSF VRC6 / MMC5 / FDS / N163 | japan / radiozonde celestial elegy / BoBombBattlefield / energy breaker, 3-n163_vrc6 | 11–16% (BoBomb 24% at first, 3-n163_vrc6 27% at first, 13–16% once stable) |
| **NSF VRC7 (heaviest)** | bass samples king | **36–38%** |
| NSF all expansions (VRC6+VRC7+MMC5+N163+5B) | t to s | 31–37% |
| GBS | cpl gbc intro 6, knark, mental respirator | 10–13% |
| HES | ropm 02 / 1941 | 27–33% / 12–14% |
| **KSS (MSX-MUSIC's YM2413 on, default)** | ind revolution, nemesis gametune, 2001 | **41–48%** (2001: 24–27%) |
| SAP / AY | ABBUC JHV 2002 2, Electra / interchrome, acoustic dreams | 9–12% |
| VGM SN76489 (vgz) | 6 files | 10–13% |
| YM (Atari ST) | lap2, ooh yeah, decade demo | 8–13% |
| AHX / HVL | 4 files | 10–13% |
| **SID (heaviest)** | single SID: 15 Years Oxyron, Santas | 26–38% |
| | 2SID: Crank Powered Async Loader | 42–53% |
| | **3SID: Light Years** | **59–82%** (measured twice: 59→79, 78→82); underruns 0, but already close to the "core 1 at 90% for 2 consecutive seconds" effect-shedding threshold |
| AdPlug (OPL) | rad backlash, christmas song / hsc hardc1 / amd cosmos-theme / d00 ergo, jungle / sa2 fairy tale / a2m | 20–33% (backlash 26–33%) |
| libxmp tracker | mod giel, monday / s3m overdriv, ZAK / xm jt strng, radix / it 1 channel moog, beek | 11–25% (beek 20–22%, jt_strng 15–25%, radix 17%) |
- Stereophonik (2SID, RSID) also measured 80–83% on core 1, but that piece is silent both on the PC and on the board (see `requirements.md`), so it is not listed.
- Within-file `next`: on each KSS / HES track change there is a moment (re-initialization plus GME seeking ahead for sound) when core 1 is higher; before the fix each of these was counted as an underrun, now the gap of a track change is not counted, same as a file change.

## 2026-11-25 FM chip backend (YM2151 / YM2203, `components/fmvgm`): measurements of synthesized streams
**All numbers are for synthesized register streams** (produced by `tools/hosttest/gen_fm_vgm.py`; no real YM2151 / YM2203 tunes were available): "typical" has a 60 % gate time per voice, "dense" 100 % (voices back to back), "silent" = the chip is set up but never sounds. The study (`docs/research/fm-chips-ymfm.md` §4.5) estimated from real Mega Drive files that real tunes are about 0.4–0.7 times dense; this was not verified on these two chips. CPU is `cpu` from `st` (core 0 / core 1, average after it settles); "producer cost" is the "wall time spent per second of audio" from `dbg fm bench` / `dbg fm stat` (including time taken by other tasks). Board: ESP32-S31 dev board, Wi-Fi on, Classic Bluetooth + BLE both on.

### A. Resampling: what the player's pc_rsq needs (study §10.2 A, using ordinary WAV files)
Mono 16-bit pink-noise WAV (4 s, `mode one` repeat), output USB dongle 48 kHz, no effects, core 1 from `st`:
| File | Conversion | Core 1 | More than 48 k→48 k |
|---|---|---|---|
| r48000.wav | 48000 → 48000 (pc_rsq not running) | 9 % | – |
| r55930.wav | 55930 → 48000 (YM2151's native rate) | 29–30 % | **+20 points** |
| r166400.wav | 166400 → 48000 (output of YM2203 MIN fidelity, ratio 3.47) | 25–26 % | +16–17 points |
The study estimated 18–32 points; the measured values are within the range and near the lower limit. Core 0 is 9–11 % throughout, underruns 0. Conclusion: this item is large enough to be worth replacing.

### B. The producer's own cost (chip + 3:1 downsampling + resampling, `dbg fm bench`, 20 s per stream, ms per second of audio = % of one core)
Output 48 kHz, 24-tap interpolating polyphase filter; chip state in internal RAM. Core 1 / core 0:
| Stream | Unpatched ymfm (core 1 / core 0, native rate, no resampling) | Patched (native rate) | Patched, output 48 kHz (final firmware) |
|---|---|---|---|
| YM2203 typical | 523 / 535 | 535 / 546 | 528 / 538 |
| YM2203 dense | 532 / 544 | 550 / 562 | 543 / 556 |
| YM2151 typical | 900 / 921 | 662 / 678 | 732 / 746 |
| YM2151 dense | 937 / 958 | 713 / 733 | 789 / 805 |
| YM2151 silent | 462 / 472 | 164 / 165 | 237 / 236 |
- ymfm patches (`components/fmvgm/SOURCE.md`): YM2151 dense −24 %, typical −26 %, silent −64 %; YM2203 unchanged (no PM, no idle operators to skip). The patches are bit-exact: on the PC, all checksums of 26 test files (including 4 random-register stress streams per chip family, with SSG-EG, LFO, CSM, channel 3 mode) equal the unpatched ones, and the negative control (loosening the skip condition to 0x3c0) was caught in every file.
- Resampler: 24 taps +7 points (YM2151 dense 718 → 789; about 2.5 ms/s per tap), 16 taps 768, 32 taps 808, 48 taps 848 (YM2151 dense, 48 kHz). pc_rsq in the player is +16–20 points, so this is about 2.5–3 times cheaper.
- Compared with the study's estimate: YM2151 dense unpatched 937 ms/s (study: 90–98 %); YM2203 53–55 % (study: 17–49 %, higher because of the extra 3:1 downsampling and the 24-tap filter).
- **Chip state in internal RAM or PSRAM** (study §10.2 B4): after Auracast is loaded, internal RAM has 75 KB free / largest block 43 KB; the version at the time (requiring 40 KB to remain after allocation) put the chip state in PSRAM: YM2151 dense 953 (vs 713–718), YM2203 dense 727 (vs 550), silent 219 (vs 164), **about 33 % slower**. The current rule is "use internal RAM if the largest internal block is still 24 KB after allocation", so with Auracast on the chip state fits as well (the table above and the matrix below are in this state).
- **PC and board are bit-identical**: the same file, the same sample rate, the same tap count; the raw chip output sums (left / right), output hash and filter-table hash are exactly the same on the PC (x86-64, `test_fmvgm bench`) and on the board (`dbg fm bench`). Tried: YM2203 typical / dense, YM2151 typical / dense / silent, S98 YM2203 and YM2151, output rate native and 48000, core 0 and core 1; over 50 combinations, all identical (example: YM2151 dense 20 s, 48 kHz: sumL = −33397323, out_hash 116f4de5, table_hash ac11e25b; YM2203 typical: sumL = 18529386755, out_hash 3e6a9bd9). A VGM and an S98 with the same events give the same output hash on the PC.

### C. Spectrum of the resampling (PC, `tools/hosttest/alias_test.c`, integer polyphase vs pc_rsq vs a 192-tap long filter)
Input 55930 Hz (YM2151's native rate), sine sweep of amplitude 0.9. Output 48 kHz:
| Method | Gain at 20 kHz (relative to 1 kHz) | 22 kHz | Worst spur below 15 kHz | Alias of 24.5 kHz input | 25.5 kHz | 26.5 kHz | 27.5 kHz |
|---|---|---|---|---|---|---|---|
| fmvgm 16 taps | −1.8 dB | −5.2 | −66 dBc | −8 dB | −13 | −21 | −31 |
| fmvgm **24 taps (default)** | −1.0 | −4.9 | −82 | −12 | −22 | −38 | −64 |
| fmvgm 32 taps | −0.5 | −4.7 | −93 | −17 | −32 | −71 | −76 |
| fmvgm 48 taps | 0 | −4.1 | −95 | −34 | −75 | −77 | −82 |
| pc_rsq (68 taps, floating point) | 0 | 0 | −99 (measurement floor) | −6 | −28 | −86 | −87 |
For ordinary 44.1 kHz output: 24 taps give −4.4 dB at 20 kHz and −8 dB at 21 kHz (the passband edge is set at 93 % of the narrower Nyquist).
Dense stream of the FM chip (`ym2151_dense`, 55930 → 48000, power in dB, relative to the reference in the 0–16 kHz band):
| Method | 16–20 kHz | 20–22.05 kHz | 22.05–24 kHz |
|---|---|---|---|
| fmvgm 24 taps | −26.2 | −36.3 | **−44.4** |
| pc_rsq | −26.1 | −33.1 | −37.4 |
| 192-tap reference (cutoff 22 kHz) | −26.1 | −33.6 | −56.3 |
At 44.1 kHz: in the 22.05–24 kHz band fmvgm 24 taps gives −89 dB and pc_rsq −81 dB. Trade-off: pc_rsq passes up to Nyquist, so source content at 24–28 kHz folds into 20–24 kHz (the 22–24 kHz band in the table above is 7 dB higher than fmvgm); fmvgm's passband is narrower (1 dB down at 20 kHz, 4 dB down with 44.1 kHz output), and 256 phases + linear interpolation give a time-domain spur of −82 dBc (24 taps) instead of −99. Not verified by ear; the tap count can be changed with `dbg fm taps`. (The "difference from reference" column of `alias_test` is meaningless for pc_rsq: it has a delay of T/2 input samples.)

### D. Matrix of output × placement × stream (`st` within 9 s after `play`)
"Underruns" = `und` from `st` (the output-side ring buffer ran dry); "producer starvation" = silence that `render()` fills in when the worker cannot keep up. The inline / core 1 rows of the first version were not measured again with the final firmware (the code for those two placements did not change). "Verdict": OK = no underruns and both cores below 97 %; marginal = reaches 97 % or more, no headroom; overload = underruns or starvation. Rows rejected by the static pre-check were not played (the core columns are the idle values at that time).

**USB DAC**

| Firmware | Placement | File | Core 0 | Core 1 | Underruns | Producer starvation | Verdict |
|---|---|---|---|---|---|---|---|
| First version (worker priority 5) | inline (core 1) | YM2203 typical | 9 % | 56 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2203 dense | 9 % | 58 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2151 typical | 9 % | 77 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2151 dense | 9 % | 82 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2151 silent (chip not sounding) | 10 % | 29 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2203 typical | 10 % | 60 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2203 dense | 10 % | 62 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2151 typical | 10 % | 80 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2151 dense | 10 % | 86 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2151 silent (chip not sounding) | 10 % | 31 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2203 typical | 66 % | 8 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2203 dense | 68 % | 8 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 typical | 86 % | 8 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 dense | 92 % | 8 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 silent (chip not sounding) | 33 % | 8 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 typical | 55 % | 9 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 dense | 58 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 typical | 76 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 dense | 82 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 silent (chip not sounding) | 26 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto | YM2151×2 dense | 3 % | 1 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | auto | YM2203×2 dense | 2 % | 1 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | core 0 worker | YM2203 typical | 55 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2203 dense | 57 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 typical | 76 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 dense | 81 % | 10 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 silent (chip not sounding) | 26 % | 10 % | 0 | 0 (0 ms) | OK |

**Bluetooth AAC (JukeDial, A2DP 44.1 kHz)**

| Firmware | Placement | File | Core 0 | Core 1 | Underruns | Producer starvation | Verdict |
|---|---|---|---|---|---|---|---|
| First version (worker priority 5) | inline (core 1) | YM2203 typical | 12 % | 77 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2203 dense | 12 % | 79 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | inline (core 1) | YM2151 typical | 12 % | 98 % | 0 | 0 (0 ms) | marginal (no headroom) |
| First version (worker priority 5) | inline (core 1) | YM2151 dense | 12 % | 100 % | 0 | 0 (0 ms) | marginal (no headroom) |
| First version (worker priority 5) | inline (core 1) | YM2151 silent (chip not sounding) | 12 % | 40 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2203 typical | 12 % | 78 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2203 dense | 13 % | 79 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 1 worker | YM2151 typical | 12 % | 100 % | 0 | 0 (0 ms) | marginal (no headroom) |
| First version (worker priority 5) | core 1 worker | YM2151 dense | 12 % | 100 % | 0 | 0 (0 ms) | marginal (no headroom) |
| First version (worker priority 5) | core 1 worker | YM2151 silent (chip not sounding) | 12 % | 41 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2203 typical | 64 % | 26 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2203 dense | 66 % | 26 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 typical | 86 % | 26 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 dense | 92 % | 24 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 5) | core 0 worker | YM2151 silent (chip not sounding) | 36 % | 17 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 typical | 64 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 dense | 66 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 typical | 86 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 dense | 92 % | 24 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2151 silent (chip not sounding) | 36 % | 18 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto | YM2151×2 dense | 4 % | 1 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | core 0 worker | YM2203 typical | 64 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2203 dense | 66 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 typical | 86 % | 26 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 dense | 91 % | 24 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2151 silent (chip not sounding) | 36 % | 18 % | 0 | 0 (0 ms) | OK |

**Auracast (LC3 48 kHz, 2 BIS)**

| Firmware | Placement | File | Core 0 | Core 1 | Underruns | Producer starvation | Verdict |
|---|---|---|---|---|---|---|---|
| First version (worker priority 1) | inline (core 1) | YM2203 typical | 19 % | 100 % | 104 | 0 (0 ms) | overload (underruns 104) |
| First version (worker priority 1) | inline (core 1) | YM2203 dense | 19 % | 100 % | 131 | 0 (0 ms) | overload (underruns 131) |
| First version (worker priority 1) | inline (core 1) | YM2151 typical | 19 % | 100 % | 321 | 0 (0 ms) | overload (underruns 321) |
| First version (worker priority 1) | inline (core 1) | YM2151 dense | 19 % | 100 % | 354 | 0 (0 ms) | overload (underruns 354) |
| First version (worker priority 1) | inline (core 1) | YM2151 silent (chip not sounding) | 20 % | 55 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 1) | core 1 worker | YM2203 typical | 20 % | 100 % | 206 | 0 (0 ms) | overload (underruns 206) |
| First version (worker priority 1) | core 1 worker | YM2203 dense | 19 % | 100 % | 214 | 0 (0 ms) | overload (underruns 214) |
| First version (worker priority 1) | core 1 worker | YM2151 typical | 19 % | 100 % | 365 | 0 (0 ms) | overload (underruns 365) |
| First version (worker priority 1) | core 1 worker | YM2151 dense | 19 % | 100 % | 388 | 0 (0 ms) | overload (underruns 388) |
| First version (worker priority 1) | core 1 worker | YM2151 silent (chip not sounding) | 20 % | 57 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 1) | core 0 worker | YM2203 typical | 76 % | 57 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 1) | core 0 worker | YM2203 dense | 77 % | 57 % | 0 | 0 (0 ms) | OK |
| First version (worker priority 1) | core 0 worker | YM2151 typical | 100 % | 58 % | 0 | 0 (0 ms) | marginal (no headroom) |
| First version (worker priority 1) | core 0 worker | YM2151 dense | 100 % | 57 % | 26 | 0 (0 ms) | overload (underruns 26) |
| First version (worker priority 1) | core 0 worker | YM2151 silent (chip not sounding) | 43 % | 33 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 typical | 73 % | 53 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → core 0 | YM2203 dense | 75 % | 53 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto → — | YM2151 typical | 10 % | 12 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | auto | YM2151 dense | 16 % | 23 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | auto | YM2151 silent (chip not sounding) | 16 % | 23 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | auto | YM2151×2 dense | 16 % | 23 % | 0 | – | rejected by static pre-check |
| Final (priority 12) | core 0 worker | YM2203 typical | 74 % | 56 % | 0 | 0 (0 ms) | OK |
| Final (priority 12) | core 0 worker | YM2203 dense | 76 % | 56 % | 0 | 0 (0 ms) | OK |

Additional measurements taken separately:
- Auracast, chip state in internal RAM, static pre-check turned off (`dbg fm check 0`): YM2203 typical / dense on the core 0 worker 73–75 % / 52 %, underruns 0; on core 1 (inline or worker) core 1 reaches 100 %, underruns 0–46; YM2151 on core 0: typical 96 % (ring-buffer low water 768 / 16384, no headroom), dense 99–100 % (stopped by the dynamic rule after about 18 s); on core 1: underruns 185–203.
- Dual chips: the producer cost of YM2151×2 dense is 1.9 s/s (also twice as much on the PC), and no output can hold it; YM2203×2 dense is predicted at 108–120 %. All are rejected by the static pre-check; with the pre-check off, BT AAC inline is stopped by the dynamic rule after about 12 s (`und` 254) and the core 0 worker after about 7 s.
- Internal RAM when idle (`mem` from `st`, Wi-Fi on, just booted): before adding the FM backend 108723 (once), after adding it 108531 / 108019 / 108019 (three boots) — every boot differs by ±200 bytes anyway, so the idle cost is about 0.5–0.7 KB (the new code's static data); no allocation of any kind, and the largest block stays at 63488.
- Internal RAM (`mem` from `st`, idle 108.0 KB / largest block 63.5 KB): 88.8–89.4 KB while playing YM2203, 83.5 KB for YM2151 (each FM file uses 19–24.5 KB more internal RAM: chip arena 5.9 / 9.1 KB, FIFO, scratch, structures), and it returns to the idle value after stop; the first use of the worker and the pre-check task uses about 560 bytes more internal RAM (two task control blocks, with no further increase afterwards). `tools/stress.py leak 3`: internal RAM 107923 → 107331 (round 1 −592, then 107199–107331), PSRAM constant after round 1. 36 FM on/off cycles (three placements, changing placement during playback, VGM / S98 / inside a zip): internal RAM 107219–107363, PSRAM constant. The log has no Guru / assert / abort (except the CPU lockup reboot in the "known issue" below).

### E. Static pre-check table (`app/main/fmglue.c`, one comment block)
Predicted "% of the producer's core" = base (output) + Σ chip costs; reject if greater than 90:
| | Core 0 | Core 1 |
|---|---|---|
| Base: USB DAC | 10 | 8 |
| Base: Bluetooth AAC (SBC not measured, same as AAC) | 12 | 25 |
| Base: Bluetooth LDAC (**estimate**: AAC's 25 + the encoder at about half a core; no LDAC sink available to measure) | 12 | 58 |
| Base: Auracast | 19 | 57 |
| One YM2203 | 55 | 50 |
| One YM2151 | 76 | 69 |
Two chips count as two. Checked cell by cell against the matrix: everything the formula lets through has no underruns (example: BT AAC + YM2151 on core 0: 12 + 76 = 88, measured 86–92 %); everything the formula rejects really does fail (Auracast + YM2203 on core 1: 57 + 50 = 107, measured 100 %; Auracast + YM2151 on core 0: 19 + 76 = 95, measured 96–100 %, ring buffer ran dry; BT AAC + YM2151 inline: 25 + 69 = 94, measured 98–100 % with no headroom). The automatic placement (`dbg fm core auto`, the default) tries core 0 first and then core 1. The resulting rules:
| Output | YM2203 | YM2203×2 | YM2151 | YM2151×2 |
|---|---|---|---|---|
| USB DAC | core 0 (or core 1) | rejected | core 0 (or core 1) | rejected |
| Bluetooth AAC / SBC | core 0 (core 1 also works: 25 + 50) | rejected | core 0 (core 1 does not work) | rejected |
| Bluetooth LDAC (estimate) | core 0 | rejected | core 0 (88) | rejected |
| Auracast | core 0 | rejected | **rejected** | rejected |
Real tunes are lighter than synthesized streams, so among the combinations the static pre-check rejects there are certainly some real files that would actually fit (for example Auracast plus a YM2151 tune with only a few voices); the dynamic rule never kills a file that fits, but there is no way to let a statically rejected file "try" (other than `dbg fm check 0`).

### F. Worker priority (A2DP connected to JukeDial, YM2151 dense on core 0 at about 91 %, a Wi-Fi scan about every 7 s, 24 s)
| Priority | Bluetooth side (JukeDial's receive underruns) | Nano `und` | Producer starvation | Ring-buffer low water (after 3.4 s, /16384) | `st` reply time (average) |
|---|---|---|---|---|---|
| 1 | 0 | 0 | 0 | 7680 | 0.07 s |
| 8 | 0 | 0 | 0 | 16128 | 0.12 s |
| **12 (default)** | 0 | 0 | 0 | 16128 | 0.13 s |
| 20 | 0 | 0 | 0 | 16128 | 0.14 s |
(An earlier round used the old low-water calculation and 2, 5, 23: underruns 0, starvation 0–1 times (5 ms), console and Wi-Fi scanning normal.) USB DAC, core 0 worker, YM2151 dense, priorities 1 / 5 / 8 / 12: underruns 0, `st` reply 50–86 ms. Conclusion: no effect on Bluetooth or Wi-Fi was measured for priorities from 1 to 23 (theirs are higher and they take the CPU first); the priority only determines the producer's headroom; 12 was chosen = higher than the USB host tasks (9, 10) and the housekeeping tasks, lower than lwIP (18), the Auracast task (21) and Wi-Fi / Bluetooth (22–23). When there was no real sleep other than `task_wait` (first version), YM2151 dense + Auracast on core 0 starved the idle task (task watchdog warning); now it really sleeps one tick every four blocks, the same situation produces no warning, and the console responds as usual.

### G. Dynamic skip (`dbg fm check 0` turns off the static pre-check)
YM2151×2 dense (core 1 about 190 %, core 0 about 190 %): Bluetooth AAC + inline: after about 12 s (2.5 s buffering period + 4 s window, output ring buffer ran dry) `skip ym2151_dual_dense.vgm: too heavy for Bluetooth AAC` → `nothing playable`, `und` 254; Bluetooth + core 0 worker: about 7 s; Auracast + core 0: about 8 s. YM2151 dense + Auracast + core 0 (99 %, no underruns): stopped by the dynamic rule after about 20 s. Folder (with a mixed SN76489, a YM2608 S98 and one playable file): the files that cannot be played are skipped, `events` has one line each, and the playable file plays to the end. Static pre-check: `play: ESP_ERR_NOT_SUPPORTED too heavy for Bluetooth AAC` / `… for Auracast` / `… for USB DAC`.

### H. Other integration checks (USB DAC)
GME files as usual (vgz, nsf, gbs; SID unaffected); the 27 files of `gen_vgm_cases.py`: GME's psg / YM2612 / YM2413 files play, `refuse_YM2151*` / `YM2203` / `v100_shared_clock_YM2151` are now played by the FM backend, `SN76489_YM2151` is refused as "SN76489 + YM2151 (mixed)", `YM2151_OKIM6295` by OKIM6295, `YM2608_YM2610B` and `YM2612_YM2413` are refused by name, and a corrupt file does not crash; S98 YM2608 (including the v1 default device), an S98 that writes SN76489 is refused by name; tags (GD3 / S98 track name, author, game → title / artist / album), length (looping file 6 s + 2 × 14 s = 34 s, plus an 8 s fade-out; `len` shows 34000, not including the fade-out); vgm / s98 inside a zip (single file, whole archive, `next` / `prev`); gapless playback (four 3-s OPN / OPM alternating files: at every join "opened in 29 ms, 482 ms of audio still queued", output check 0 jumps, no silence within ±300 frames of the join); bookmark / `resume` (replays from the start, by definition); `stop` to reply about 50 ms (core 0 worker, YM2151 dense).

### I. CPU lockup on `play` / `stop` while Auracast is on (fixed, 2026-11-26)
**Symptom**: after `out cast`, with `play` / `stop` about every 2 s, core 0 had a CPU lockup reboot after about 30–55 times (the same for mp3 / flac / ogg / m4a, unrelated to the FM backend).
**Cause (confirmed)**: the panic PC `0x400388e0` is not ROM but flash-mapped code: `addr2line` resolves it to `wr_btdm_coex_iso_end_int_handle` (IDF v6.1 `components/bt/porting_btdm/controller/btdm_common/src/btdm_coex.c:176`), exception cause 1 (instruction access fault), and the second exception is `panic_handler`. This wrapper is called by the Bluetooth controller inside the interrupt at the end of an ISO event, and IDF did not give it `IRAM_ATTR` (the `coex_end_int_handle` it calls is in IRAM, and `wr_btdm_coex_iso_protect_frame_thres_get` also has `IRAM_ATTR`; only `iso_start/end_int_handle` were missed). During NVS writes (volume, the setting `g_set.last`, the resume bookmark on stop) the flash cache is disabled; if an ISO interrupt arrives during that time it fetches an instruction from flash → exception → lockup. `play` / `stop` write NVS every time, which is why it was mistaken for being related to play / stop.
**Evidence**: (1) with no playback, only alternating `vol 30` / `vol 31` while broadcasting (one NVS write each, 2 per second): the same PC and the same lockup after 61, 62, 62 rounds (about 122 writes); (2) `play` / `stop` baseline 28, 46, 47 rounds; (3) after the fix (see below) a 300-round NVS hammer (600 writes) gave 0 occurrences, and play / stop 3 × 280 rounds gave 0.
**Fix**: `app/main/linker.lf` uses a linker fragment to put `wr_btdm_coex_iso_end_int_handle` (and the start version) into IRAM (`noflash`) without changing the IDF source (`_start_int_handle` is currently not linked in; it is listed in the fragment only as a precaution); the cost is about 8 bytes of IRAM. This is a real root-cause fix, not a mitigation.
**Verification**: play / stop cycle of 2 s (`t.mp3`, `t.flac`, `t.ogg`, `t.m4a` in turn), 3 times × 280 rounds (5.9 times the worst baseline of 47) all survived, `underflows=0`, `send_err=0`. Side effect: `cast`'s `gap_max_us` went from 11–12 ms to 30–32 ms (the esp_timer task is delayed during a flash write; before, it never survived to that point), and `underflows` is still 0.
**Not investigated**: the effect on the receiver of a 10 ms timer delay of about 30 ms during flash erase / write (not measured while listening on JukeDial); other controller callbacks that may not be in IRAM (none showed up in this test).


## FM backend stage 2 (2026-11-26): split cores, new chips, outputs (board ESP32-S31, synthetic streams)
**Everything here is a figure for synthetic register streams** (`tools/hosttest/gen_fm2_vgm.py`, 20 s files of the card demos, gate 0.7 = "typical"; ADPCM / OKI data is random bytes), 48 kHz output, 24-tap producer-side resampler, USB DAC unless said otherwise. `cpu` = `st`'s per-core percent (three samples 1.5 s apart after 4 s, +-10 points between repeats of the same file); `lane` = the producer's own wall time per second of audio (`dbg fm stat`; it includes being preempted, so it is higher than the CPU it uses and can exceed 100 % without an underrun while the ring stays full). No row had an output underrun (`und`) unless stated.

**Bit-exactness (PC and board).** `dbg fm bench` (board) = `test_fmvgm bench` (PC) for every file tried, same sums, same output hash, same table hash: YM2608 vgm (with the 8 KB test ROM) 587d118d and without it 5414d525, YM2608 dense 6e7a28f1, YM2610 4325f8c1, YM2610B bf600631, YM2612 + PCM bank 747c4311, AY8910 9b179db1, OKIM6295 88a1f419, YM2151 + SN76489 835f8471, YM2151 + OKIM6295 cdd96f05, dual YM2151 47e8dd25, dual YM2151 dense 06ddbc2d (not re-run on the board: busy), YM2612 typical a0839801, YM2151 + YM2203 mix 3d584c01, YM2610 with 8.4 MB ADPCM (.vgz) fd72ad49. On the PC the same files (`test_fmvgm run`) equal an independent reference (`tools/hosttest/refrun.cpp`, unpatched ymfm from upstream + the MAME cores, its own walker) in raw chip sum and sample count for 60 files incl. 16 random-register stress streams of OPNA / OPNB / OPNB(B) / OPN2 and S98 (YM2608 with DELTA-T loaded through register 0x08); the three ymfm patches are therefore still bit-exact on the new chip families. Not on the board: `ym2610_huge.vgz` (bench loads with a plain gunzip and runs out of memory: "gunzip failed", the player refuses it before that), `ym2203_ym2151_demo`, dual dense (a bench was still running when asked).

**One chip alone on one core (typical streams, DAC): `st` cpu of that core / lane ms per second**

| chip (file) | core 0 | core 1 | note |
|---|---|---|---|
| YM2608 typical (rhythm ROM present, DELTA-T) | 64 / 896 | 63 / 868 | dense stream: 90 / 914 and 69 / 887 |
| YM2610 (ADPCM-A + B) | 70 / 707 | 64 / 683 | |
| YM2610B | 86 / 889 | 68 / 858 | |
| AY8910 | 28 / 228 | 33 / 219 | |
| OKIM6295 (4 voices) | 12 / 90 | 19 / 88 | |
| SN76489 (in YM2151 + SN76489, SN on core 0 / core 1) | 22 / 271 | 35 / 257 | the YM2151 lane is 730 / 759 |
| YM2612 (in YM2612 + YM2151) | 55 / 664 | 62 / 642 | the YM2151 lane is 723 / 748; alone a YM2612 file goes to GME (about 21 % on core 1) |
These gave the weights in `fmglue.c` (conservative reading of the larger run, less the base): YM2608 60, YM2610 62, YM2610B 72, YM2612 55, AY8910 25, SN76489 19, OKIM6295 11 (YM2151 76 / 69 and YM2203 55 / 50 from stage 1). The `st` cpu figure scatters (the dense OPNA stream read 69 and 90 on two runs, 91 and 67 on two others): treat the table as +-10 points. Compared with the study's estimates (PC instruction counts x 0.347): YM2608 dense 92-104 % -> measured 70-90 %; YM2610 31-91 % -> 64-70 %.
**ADPCM read cost.** Chip data in PSRAM referenced in place from the file image: the YM2610 with 8.4 MB of ADPCM in the .vgz (read randomly by 6 + 1 voices) cost the same as the 200 KB file (cpu 71 vs 72 on core 0 with the same stream; bench checksums differ only because the data differs), i.e. the PSRAM reads (one segment lookup and one PSRAM byte per ADPCM-A / B sample pair) are below the measurement noise.

**Split over both cores (DAC, `dbg fm plan`): chip -> core, `st` cpu core 0 / core 1, lane ms/s core 0 / core 1**

| file (chips in header order) | plan | cpu | lane |
|---|---|---|---|
| YM2151 + SN76489 (SN, OPM) | 12 (SN core 0, OPM core 1) | 22 / 61 | 271 / 732 |
| | 21 | 70 / 35 | 257 / 759 |
| YM2151 + OKI6295 (OPM, OKI) | 12 | 71 / 22 | 760 / 91 |
| YM2612 + YM2151 | 12 | 55 / 63 | 664 / 723 |
| | 21 | 62 / 63 | 642 / 748 |
| dual YM2151 typical | 12 / 21 | 59 / 68, 63 / 67 | 760 / 768, 733 / 790 |
| dual YM2151 dense | 12 / 21 | 61 / 68, 63 / 68 | 797 / 788, 769 / 812 |
| the same dual YM2151 dense on ONE lane on core 1 (an accident of a bug found while measuring) | | 2 / 89 | 1538 (the producer cannot keep up) |
Split playback had no underrun and the rings stayed full (low water 15.6-16.4 K of 16.4 K frames). Dual YM2151 (two chips at 70-75 % each) is impossible on one core and plays on the DAC only because of the split; before this stage it was refused on every output.

**The matrix with the static table in force (`dbg fm core auto`): plays / skipped, 12 files**

| file | USB DAC | Bluetooth AAC (JukeDial sink) | Auracast |
|---|---|---|---|
| YM2608 typical | plays (core 0, 64 / 6) | plays (66 / 19) | **dies after a few seconds** (underruns 50, ended by the dynamic rule): the static table of this build did not know; base of Auracast on core 0 raised from 19 to 31, which refuses it now |
| YM2608 dense | plays (90 / 9) | plays, ends by the dynamic rule (starved) | not run |
| YM2610 | plays (70 / 9) | plays (75 / 25) | plays, no margin (cpu 88 / 53, ring low water 0) |
| YM2610B | plays (87 / 9) | plays, one starved block (90 / 25) | not run |
| AY8910 | plays (28 / 9) | plays (36 / 24) | plays (39 / 52) |
| OKIM6295 | plays (12 / 9) | plays (21 / 26) | plays (27 / 52) |
| YM2151 + SN76489 | plays, split (23 / 63) | plays, split (80 / 50) | skipped: too heavy for Auracast |
| YM2151 + OKIM6295 | plays, split (11 / 66) | plays, split (83 / 39) | skipped |
| YM2612 + YM2151 | plays, split (52 / 65) | plays, split (82 / 85) | skipped |
| dual YM2151 | plays, split (63 / 67) | skipped: too heavy for Bluetooth AAC | skipped |
| dual YM2151 dense | plays, split (63 / 68) | skipped | not run |
| YM2151 + YM2203 | plays, split (44 / 66) | plays, split (72 / 67) | skipped |
LDAC: not measured (no sink here): the static table adds half a core on core 1 as in stage 1 (ESTIMATE), so every pair of chips is skipped there and a single typical YM2608 / YM2610 would need core 0. Auracast rows are with the table before the change to its core-0 base; with the new base only AY8910 / OKIM6295 files (and the SSG-only ones) pass on core 0. The table decides per file at open; the dynamic rule (400 ms of silence in 4 s) is the second line.

**Memory and large files.** Idle `st` `mem`: 108.0 KB before this stage, 106.3 KB after it (idle, Wi-Fi up; the difference is the new code's static data). A 8.4 MB-ADPCM .vgz (inflated in place into one 8.5 MB PSRAM block): plays; `st` `psram` 16.39 MB idle -> 7.38 MB while it plays (the 8.4 MB file plus the rings) -> 16.19 MB after `stop` (0.2 MB stays: buffers the first session creates and keeps). Side effect to know: those persistent buffers can be placed behind the big block, so after the first big file the largest free PSRAM block was 8.5 MB instead of 15.1 MB, and the 18.9 MB file was then refused with "PSRAM allows 6.5 MB" (13.1 MB on a freshly booted box). A reboot restores the limit (not tried: whether playing a normal file first would); the number to quote is therefore "about 13 MB on a fresh boot". A 18.9 MB one is refused: "18903831 bytes inflated needs 19006288, PSRAM allows 13107200" (the largest free PSRAM block with Wi-Fi up is 13.1 MB after the 2 MB reserve is taken from 15.1 MB). Chip state per file: YM2608 8.1 KB, YM2610 8.1 KB, YM2612 7 KB, dual YM2151 18.9 KB (the arena, internal RAM while it fits), plus a 128 KB int32 ring per lane in PSRAM.
