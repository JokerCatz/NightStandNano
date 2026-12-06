# NightStand Nano — More Possibilities (proposal, 2026-11-24)

> **Role:** the first brainstorm (2026-11-24); the candidates that were kept are in [`backlog.md`](backlog.md). This list stays as the record of the ideas and their reasoning. Status lives in `backlog.md` and `requirements.md`, not here.

Source: a proposal from an independent agent after reading this project and round / nightstand / chipchill / tunetap / sleepmixer / JukeChip. Not yet ruled on by the owner; the internal RAM and CPU costs are estimates and have not been measured on the board. Cost: S small, M medium, L large.

## What the proposer would do first
0. Prerequisite: put CPU measurement into `st` ("automatically offload effects when busy" needs a load signal). S
1. Night program (#1)
2. Headphones as a button (#2) + prompt tones (#3)
3. Audiobook / podcast resume (#4)
4. Web radio search (#8) + radio time-shift buffer (#9)
5. LED time light and sunrise (#6) + alarm safety net (#5)

## 1. Bedside / sleep
| # | Idea | Key points | Cost | Reuses |
|---|---|---|---|---|
| 1 | Night program | A night is a series of "source + time window + fade in/out + volume", replacing the separate timer, alarm, and bedtime; runs even with the phone offline. Only one decode pipeline at a time, so only "file / radio + synthesized noise" is guaranteed | M | nightstand `hostctl/cues.py`, `night.c`, `alarm.c`, `pc_noisegen`, `pc_mix` |
| 2 | Headphones as a button | During the night window, connecting the headphones starts bedtime; powering the headphones off stops it; any key snoozes while the alarm rings. Must guard against false triggers from auto-reconnect at power-on | S | `pc_remote.h`, `pc_clockapp.h` |
| 3 | Prompt tones | When the web page is not open, short synthesized tones give feedback such as "30 minutes set" and "alarm enabled" | S | `pc_sfx.h` |
| 4 | Audiobook resume | Save a bookmark when the sleep timer starts fading out, and next day continue from 5 minutes before falling asleep; speed change can be added. The backend has a `byte_pos` resume token; the Nano just isn't wired to it | S–M | `pc_backend.h`, `pc_resume.h`, `pc_speed.h` |
| 5 | Alarm safety net | The box has no speaker: if the headphones are not on the head in the morning or the radio is disconnected, the alarm is silent. When the source fails, fall back to a synthesized tone on any available output; report "where the alarm will sound from" before sleep. Also add multiple alarms and weekdays | S–M | `pc_clockapp.h`, `alarm.c` |
| 6 | LED time light and sunrise | At night, the color tells you how long until the alarm; gradually brightens before the alarm. Whether a single LED is bright enough is unverified | S | `led.c` |
| 7 | Low-volume sound quality | Bedside volume is often 5–15%; sending 16-bit after software gain loses bits; DAC hardware volume (for reasons and trade-offs see design.md "Volume: software only"; the 24-bit pipeline is done). A2DP is still 16-bit | M | `uac_host.c` |

## 2. The web page as the brain (almost zero cost on the box)
| # | Idea | Key points | Cost |
|---|---|---|---|
| 8 | Web radio search | Move tunetap's radio-browser search and favorites into the radio tab; selecting one sends `radio URL`; the list is stored in the web page, so BLE writing to the card need not be opened | S |
| 9 | Radio time-shift buffer | PSRAM stores the last few minutes of the compressed stream: can pause and rewind, and Wi-Fi jitter does not cut the sound (128 kbps for 10 minutes is about 9.6 MB) | M |
| 10 | Lyrics handled by the web page | The box only sends the raw bytes of the `.lrc`; parsing, Big5 / GBK transcoding, and timing alignment are all in the web page | S |
| 11 | Library index and queue | The web page scans the card with `ls` and stores it in IndexedDB; search and lists are done on the phone; the box adds `queue` and ID3 title reporting | Web M / box S |
| 12 | Auto-apply EQ per headphone | The web page fetches AutoEq curves and converts them to EQ band parameters; the box stores settings by headphone address. The 10-band EQ is a heavy effect | S–M |
| 13 | Passive health log | The web page charts `st` dropout counts and memory: everyday use serves as a soak test | S |
| 14 | Songs heard last night | The box keeps the last few dozen radio song titles and times; the web page retrieves them in the morning | S |
| 15 | NFC sticker and recipe link | One tap of the phone opens the web page and runs "tonight's recipe"; reconnecting still needs a tap | S |
| 16 | Phone as bedside clock face | The web page becomes a dim red large clock + spectrum + remaining sleep time, with the screen kept awake | S |

## 3. Under-used hardware on the board
| # | Idea | Key points | Cost |
|---|---|---|---|
| 17 | Little-tail inline remote keys | A wired headphone's inline remote keys become physical buttons through the DAC's HID; whether the DAC has an HID interface is unverified | M |
| 18 | Little-tail microphone to measure ambient noise | Take only the volume, so masking noise grows with the environment; many conditions, recommended for later | M–L |
| 19 | USB hub | Connect a DAC plus a flash drive or MIDI keyboard at the same time; internal RAM cost unknown, the proposer recommends not doing it yet | M–L |
| 20 | Binaural beat generator | Two sine waves synthesized in real time, zero storage; sleepmixer has 21 parameter sets. SBC / AAC may weaken the effect | S |

## 4. Formats and sources
- **Almost free**: ADX / VAG / BRSTM (round already has the backends, the Nano just doesn't map the file extensions, S); ALAC (whether the m4a path already covers it is unverified, S); chiptune packs inside zip (`pc_zip.h`, M); tags and ReplayGain (`pc_id3.h`, `pc_rg.h`); gapless track change (`pc_gapless.h`).
- **Need a new library**: MIDI + SoundFont (sound bank in PSRAM, M); SNDH Atari ST (chipchill's AtariAudio, M); WavPack (M, need unclear).

## 5. Integration with other projects
- Add a "remote-control Nano" screen to chipchill's Android app, serving as a native app (M–L).
- sleepmixer: the web page does scene layer-volume editing, and the box adds live adjustment of a single layer's volume (S–M).
- JukeDial as a physical remote (round currently has no GATT client, so it must be newly written, M, put later).

## What the proposer does not recommend
- Voice assistant or TTS on the box: no microphone, and it eats internal RAM and CPU.
- Playing silent audio in the web page to get lock-screen media keys: violates "the web page makes no sound".
- Sending cover art or uploading files over BLE: slow, and breaks "wireless cannot write the card".
- DSD, high-compression APE, GSF: CPU too heavy, competes with LDAC for the core.
- AirPlay / DLNA / Spotify Connect / Home Assistant: violates "Wi-Fi is not a control channel", and would eat the last remaining internal RAM.
- MIDI instrument mode, games, pomodoro timer, habit check-in: daytime toys that need a screen.
- Auracast: round notes that Wi-Fi must be turned off to have enough memory.
- Sleep stage detection: no sensors, so the result would be fake data.

## Unverified assumptions
Internal RAM and CPU costs; whether the DAC has HID and a usable microphone; the brightness of a single LED as a sunrise light; cross-origin access for RSS and AutoEq; Chrome reconnecting without the picker; the effect of lossy encoding on binaural beats; whether the m4a path can play ALAC; whether the on-board BOOT key can serve as a snooze key.
