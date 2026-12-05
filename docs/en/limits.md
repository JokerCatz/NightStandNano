# Not tested yet (treat as unverified)

**English** · [繁體中文](../zh-TW/limits.md) · [简体中文](../zh-CN/limits.md) · [back to README](../../README.md)

To be clear up front: none of the following has been verified under real conditions.

- Decoders, the effects chain, the LDAC encoder, the Auracast broadcast source and the other code copied from JukeDial are well tested on JukeDial; Nano's own glue
  had only short checks on the board. **No long runs.**
- **Control page**: checked against the fake box (`?demo`) and a BLE test program on a PC; **a real phone and a real browser over Web Bluetooth have not been tried**.
- **Flasher**: page logic and unit tests pass, but **flashing a board through it (Web Serial) has not been tried**.
- **Bluetooth headphones**: A2DP (AAC) was only checked against another JukeDial; SBC and **LDAC were never tried with real headphones** (LDAC only had an offline
  encoder check; JukeDial's LDAC was tested with real headphones). The headphone buttons (AVRCP) and **real inline remote buttons were never pressed**.
- **Auracast**: the broadcast was received by a JukeDial; **never by real Auracast headphones or receivers**.
- **exFAT and formatting**: on 2026-12-03 a real 256 GB card (MBR wiped on a PC first) went through "unreadable → `cardfmt` three steps → exFAT + MBR → mounted" on the board;
  mounting, listing and `cardtest` were fine. **No long playback or heavy writing on exFAT yet**, and only that one card. **A TF card in SPI mode was never tried in hardware.**
- **USB DAC**: only one DAC (CX31993); whether the sound is right was never checked by ear (only that the data goes out without dropouts).
- A phone streaming in (speaker mode): checked with a JukeDial as the phone; **never with a real phone**.
- Setting Wi-Fi from the control page with a correct new password: no second known network to try (wrong password, network not found and forget work; setting it over UART worked on 2026-12-06).
- **Internet radio**: on 2026-12-06 one or two stations each of MP3, AAC, `.pls`, HLS, Ogg Vorbis and Opus played on the board for 15–20 s; **no long runs, and recovery after a Wi-Fi drop was not tried**.
- **FM backend (YM2151 / YM2203, vgm / vgz / s98)**: never played a real tune (none at hand for these chips), only synthetic register streams (`tools/hosttest/gen_fm_vgm.py`).
  Verified: output bit-identical to ymfm on a PC (same checksums on the board), timing and CPU (`docs/measurements.md`), broken and truncated files do not crash.
  **Not verified: timbre, pitch, loop points, how fades sound; GD3 / S98 tags only seen with synthetic files; Shift-JIS S98 tags show as `?`; the only sample chip is
  OKIM6295 (for the others see `partial`); ADPCM / OKI only with random data (no real ROMs); the YM2608 rhythm ROM only with random fake data; the LDAC output cost is an estimate.**
- **Chip / tracker formats**: spc, gym, PICO-8 (p8), real nsfe files and most rare tracker / AdLib extensions have no test files: wired up, not tested. NSFE only with
  synthetic files. Nobody listened (only checked that the output is not digital silence and has no dropouts). Known not to play: SAP TYPE D, A2M v9–11 (aPlib),
  RSID that needs real C64 timing. HES / KSS always show 256 tracks (the files do not say how many).
- **Scenes**: with `library_nano.muk` all 99 scenes load every layer (checked on the board 2026-12-06); loop seams measured clean (0 jumps, 0 silence) and a 3-layer scene takes about 34 % of core 1; **nobody has listened yet**. With sleepmixer's original `library.muk` a layer whose sample rate differs from the first is skipped, and two of its sounds give Vorbis decoder errors at their start.
- Only ESP-IDF v6.1 preview, one ESP32-S31 development board, one 16 GB FAT32 card and one 256 GB exFAT card were used.

Item-by-item status: [`docs/requirements.md`](../requirements.md) (the development log, Traditional Chinese).
