# Porting to Other Boards and Extension Points

The NightStand Nano firmware runs by default on an ESP32-S31 development board (TF card socket on SDMMC slot 0, one WS2812 on GPIO60, a USB-C pigtail to the DAC). This document covers: the hardware settings you can change without touching code, which pins cannot be used (and the evidence), the real limits of the TF card on this chip, and three extension points that are "insertion points only, with no implementation".

> **To be clear up front**: the display, GPIO buttons and I2S output are **not implemented, and have not been tested on any hardware**. What is under `board/` is empty functions and a template that compiles; whoever wants to use them has to modify the firmware. Custom TF card pins (SPI mode) and an external LED have also **not been verified electrically** on this project's test board (the test board's wiring is fixed; only the settings, the refusal rules, saving, behavior after reboot, and "the box stays usable when no card is found" were verified).

## 1. Without changing code: the `hw` settings

The TF card pins and the LED pin are needed at initialization, so they are stored in the board's NVS (not on the card). **The place to change them is the flashing tool (UART serial port); BLE control can only read**, to prevent accidents: over BLE, `hw` can be read, and any `hw` with arguments (and setting `sdpins`) replies `?`. The settings are read once at boot; after a change you must reboot for it to take effect.

| Command | Who can use it | Reply |
|---|---|---|
| `hw` | Everyone (including BLE) | See below |
| `hw sd <clk> <cmd> <d0> <d1> <d2> <d3> <width>` | UART only | `hw sd: ok, reboot to apply` or `hw sd: refused <reason>` |
| `hw sd spi <clk> <mosi> <miso> <cs>` | UART only | Same as above |
| `hw led <gpio> [rgb\|grb\|brg\|rbg\|gbr\|bgr]` | UART only | `hw led: ok, reboot to apply` or `hw led: refused <reason>` |
| `hw led off` | UART only | Same as above (the LED task is not started, the pin is not touched) |
| `hw btn <gpio>` / `hw btn off` | UART only | `hw btn: ok, reboot to apply` or `hw btn: refused <reason>`. The board's own key (BOOT): the pin is read as an input with the internal pull-up, pressed = low (to ground); its gestures are the `b` row of `keys` (commands.md). Default GPIO61 (BOOT1 between IO61 and GND, Maple ESP32-S31 Alef schematic); `off` = no key. Refused: `range`, `reserved <n>` (the default 61 is exempt), `sd/btn conflict <n>`, `led/btn conflict <n>` |
| `hw reset` | UART only | `hw reset: ok, reboot to apply` (everything back to defaults) |
| `sdpins`, `sdpins a b c d e f w`, `sdpins reset` | Read: everyone; set: UART | Legacy command, still works, same rules as `hw sd` |
| `ver` | Everyone | `ver <version> idf=<IDF version> chip=esp32s31 built=<first 9 characters of the ELF SHA>` |

When `width` is 1, `d1`..`d3` must be `-1`.

### `hw` replies (every line starts with `hw `, so they are easy to pick out of a noisy log)

```
hw sd clk=24 cmd=25 d0=20 d1=21 d2=22 d3=23 width=4 src=default state=mounted mode=sdmmc
hw sdmmc routing=iomux clk=24 cmd=25 d0=20 d1=21 d2=22 d3=23 spi=any
hw led gpio=60 order=grb on=1 src=default
hw btn gpio=61 on=1 src=default
hw reserved 26,27,28,29,30,31,32,33,34,36,37,38,39,40,41,58,59,60,61
hw gpios 0-61
hw pending 0
```

- `hw sd` and `hw led` show the **saved** settings (what the next boot will use); `state` is the actual result of **this boot**: `mounted`, `unreadable` (the card responds but the file system cannot be mounted), `none` (no card, or no response). `src=custom` means it differs from the board default.
- In SPI mode the `hw sd` line is `hw sd clk=.. mosi=.. miso=.. cs=.. src=.. state=.. mode=spi`.
- When the LED is off: `hw led gpio=-1 order=grb on=0 src=custom`.
- The `hw sdmmc` line says the SDMMC host can only use fixed pins (see section 3), and `spi=any` means SPI mode can use any pins.
- `hw reserved` lists the GPIOs that cannot be assigned (including 29 and 41, which do not exist on the chip). **Defaults are always accepted**: the board's default LED pin 60 is in the reserved table (it is a strapping pin), but `hw led 60` and `hw reset` still succeed.
- `hw pending 1`: the saved settings differ from what this boot actually uses, so a reboot is needed.

### Refusal reasons (`refused …`)

| Reason | Meaning |
|---|---|
| `syntax` | An argument is not a number, or the wrong number of arguments |
| `range` | The chip has no such GPIO (0..61, with 29 and 41 not brought out), or the number is too large |
| `reserved <n>` | GPIO n is in the reserved table |
| `duplicate <n>` | GPIO n is repeated within the SD pin set |
| `width` | The width is not 1 or 4; or with width 1, d1..d3 are not -1 |
| `order` | The color order is not one of rgb grb brg rbg gbr bgr |
| `sd/led conflict <n>` | The LED pin is the same as a saved SD pin (GPIO n), or vice versa |
| `not supported <reason>` | The chip cannot do it. Currently only `sdmmc-pins-fixed`: SDMMC-mode pins are not the fixed pins of slot 0, so use `hw sd spi …` instead |
| `storage` | NVS write failed |

**A wrong pin choice does not make the box unusable**: when the card cannot be mounted (`state=none`), BLE, UART and the `hw` commands do not depend on the card, so the box keeps working as usual, `card` in `st` is `none`, and you can recover with `hw reset` over UART followed by a reboot. The only thing `hw` truly cannot rescue is wiring that "keeps the chip from booting" (for example, external circuitry on a strapping pin pulling it to the wrong level), which is also why the reserved table below is conservative; in that case the only remedy is to erase NVS with esptool (`esptool erase-region`).

### Reserved pin table (`app/main/board/board_default.c`, based on IDF v6.1)

| GPIO | Reason | Evidence (under `~/.espressif/v6.1/esp-idf/components/`) |
|---|---|---|
| 29, 41 | Not brought out on the chip | `soc/esp32s31/include/soc/soc_caps.h`: `SOC_GPIO_VALID_GPIO_MASK` with BIT29 and BIT41 removed |
| 26 27 28 30 31 32 | SPI flash (CS0, Q, WP, HOLD, CLK, D) | `esp_hal_gpspi/esp32s31/include/soc/spi_pins.h`: `MSPI_IOMUX_PIN_NUM_*`; `soc/esp32s31/register/soc/io_mux_reg.h`: `FUNC_SPI*_FLASH_*_PAD` (function 0) |
| 33, 34 | D- and D+ of the built-in USB PHY0, which is the USB host port connected to the DAC | `io_mux_reg.h`: `USB_INT_PHY0_DM_GPIO_NUM`, `USB_INT_PHY0_DP_GPIO_NUM`. USB-Serial-JTAG has no separate pins in the header (`CONFIG_SOC_USB_FSLS_PHY_NUM=0`) |
| 36 | Strapping pin: LDO select | Comment above GPIO36 in `io_mux_reg.h`: `Strapping: LDO sel` |
| 37 | Strapping pin: USB-JTAG / pad-JTAG select | Same as above, GPIO37 |
| 38 39 40 | Strapping pins: boot mode 0, 1, 2 | Same as above; `soc/esp32s31/include/soc/boot_mode.h` describes each combination (including download mode) |
| 58, 59 | UART0 TX / RX of the serial console, also the port used by the flashing tool | `soc/esp32s31/include/soc/uart_pins.h`: `U0TXD_GPIO_NUM 58`, `U0RXD_GPIO_NUM 59`; `sdkconfig`: `CONFIG_ESP_CONSOLE_UART_NUM=0`; boot log "GPIO 59 and 58 are used as console UART I/O pins" |
| 60 | Strapping pin: boot mode 3. **The board's default LED is here and was verified to boot**, so only the LED default is allowed; other uses are conservatively reserved | `io_mux_reg.h`, GPIO60 |
| 61 | Strapping pin: boot mode 4, conservatively reserved. **The board's BOOT key is here** (to ground), so only the key default is allowed | `io_mux_reg.h`, GPIO61 |

Not reserved, but worth knowing:

- **Octal PSRAM**: uses dedicated pins that have no GPIO number (`IOMUX_MSPI_PIN_PSRAM_*` in `soc/esp32s31/register/soc/iomux_mspi_pin_reg.h`, not in the GPIO list of `io_mux_reg.h`). GPIO9–19 have only an optional debug function `DBG_PSRAM_*` (function 4, default is GPIO), so they are **not reserved**.
- **There are no "input-only" pins**: `SOC_GPIO_VALID_OUTPUT_GPIO_MASK` equals `SOC_GPIO_VALID_GPIO_MASK`, and `SOC_GPIO_OUT_RANGE_MAX` is also 61, so nothing needs to be excluded separately.
- **GPIO0, 1** (32 kHz crystal pins): this firmware uses `CONFIG_RTC_CLK_SRC_INT_RC=y` and does not use an external crystal, so they are not reserved. If your board has a 32 kHz crystal soldered on, add them to the table.
- **GPIO54–57** (pad JTAG: MTDO, MTCK, MTDI, MTMS): not reserved; using them as ordinary pins only loses pad-JTAG debugging.
- Wherever the data for the preview chip is incomplete, the choice is always conservative (marked "conservatively reserved" in the table); to relax it, first verify on a physical board, then change `board_default.c`.

## 2. TF card

### Can the SDMMC on this chip use arbitrary pins? **No.**

Evidence (`~/.espressif/v6.1/esp-idf/components/`):

- `soc/esp32s31/include/soc/soc_caps.h`: `SOC_SDMMC_USE_IOMUX 1`, and **no** `SOC_SDMMC_USE_GPIO_MATRIX`.
- `esp_hal_sd/esp32s31/include/hal/sdmmc_ll.h`: `SDMMC_LL_SLOT_SUPPORT_GPIO_MATRIX(SLOT_ID) 0` (for both slots).
- `esp_hal_sd/esp32s31/sdmmc_periph.c`: `sdmmc_slot_gpio_sig[]` is all `-1` (there are no signal numbers for the GPIO matrix).
- `esp_driver_sdmmc/src/sd_host_sdmmc.c`: routing slot 1 through the matrix returns `ESP_ERR_INVALID_ARG` directly ("doesn't support routing from GPIO matrix, driver uses dedicated IOs"); the check for slot 0 only compares whether the pins equal the IOMUX pins.
- Fixed pins (`esp_hal_sd/esp32s31/include/soc/sdmmc_pins.h`): **slot 0**: CLK 24, CMD 25, D0 20, D1 21, D2 22, D3 23; slot 1: CLK 39, CMD 40, D0 35, D1 36, D2 37, D3 38. Slot 1's pins include 36–40 (strapping pins), which are in the reserved table, so `hw sd` refuses them with `reserved`.

So:

- `hw sd <…>` (SDMMC mode) accepts only the slot 0 pins (width 4 or 1); any other combination is refused with `refused not supported sdmmc-pins-fixed`, and the `hw sdmmc routing=iomux …` line of `hw` says exactly this.
- **To put the card on other pins (an SD card socket soldered onto an S31 mini), use SPI mode: `hw sd spi <clk> <mosi> <miso> <cs>`**. SPI goes through the GPIO matrix, so the pins are arbitrary (they must pass the reserved-table check above), with CMD→MOSI, D0→MISO, D3→CS. It is implemented in `app/main/storage.c` (`esp_driver_sdspi`, SPI2 host, 20 MHz).
- SPI mode speed: a 1-bit bus, about 20 MHz at most, with real reads of roughly 1–2 MB per second (the same card measured 7.95 MB/s in SDMMC 4-bit mode). That is enough for ordinary audio files; uncompressed files with a high sample rate and bit depth (for example 384 kHz/24-bit stereo, about 2.3 MB/s) may not keep up. If the wiring is very long or messy, you can lower `SPI_FREQ_KHZ` in `storage.c`.
- Once a card has been switched to SPI mode, you must **power-cycle** it to return to SDMMC mode; after changing back to the SDMMC setting, if the card does not respond, remove and reinsert the card (or power off the whole device).

### Wiring advice (when soldering your own socket)

- **3.3 V only**. The socket's power must be stable; the instantaneous current when the card writes can exceed 100 mA, so place a 10 µF + 0.1 µF capacitor next to it.
- Add an **external 10 kΩ pull-up resistor to 3.3 V** to each of CMD and D0–D3 (SPI mode: MOSI, MISO, CS). The firmware enables the chip's internal pull-ups, but they are too weak (about 45 kΩ), and long hand-soldered wires easily fail to read the card.
- Keep the CLK wire as short as possible; in SPI mode CS must be pulled up, to avoid the card being selected by mistake at boot.
- If the socket has a detect pin (CD), this firmware does not use it; with no card `state=none`, and after a card is inserted it mounts automatically within 5 seconds.

## 3. WS2812 LED

- `hw btn <gpio>`: the BOOT key; the default is GPIO61 (a strapping pin, read only after boot, so it is a normal input at run time). A board whose key is on another pin sets it here; `hw reset` restores the default.
- `hw led <gpio> [order]`: the default is GPIO60, order `grb`. The order is the byte order of the colors the LED actually receives; a common WS2812 is `grb`, and some LEDs (such as some WS2811 modules) are `rgb`. If the colors are wrong, change the order.
- A 5 V WS2812 on a 3.3 V data line: the specification wants a high level of 0.7 × VDD = 3.5 V, and 3.3 V often barely works and often does not. The sound approach is to use a 3.3 V part (SK6812 and the like), or to add level shifting on the data line (a 74HCT125 or similar). Put a 220–470 Ω resistor in series with the data line.
- Only the first LED is driven (`max_leds = 1`): the firmware assumes only one is connected, and the LEDs after it are not turned off. If you connect a strip, you have to handle that yourself.
- Current: one WS2812 at full white draws about 60 mA; the firmware's default brightness is very low (12/255), and bedside use will not exceed a few mA.
- The LED model (timing) is in `board_led_model()`, default `LED_MODEL_WS2812`; change it there for SK6812 / WS2811.
- `hw led off`: no LED task is created at all at boot, and the pin is not touched (safe even if something else is connected). The red/white alternating format warning and the card speed test pulse are only visible when the LED is on.

## 4. Extension points (not implemented)

All the files are in `app/main/board/`, and the interface is `board.h`. They live in the `main` component and are not made into a separate component: these hooks call internal `main` modules such as the player, keys and spectrum, and a separate component would create a circular dependency.

General rules (also at the top of `board.h`):

- Internal RAM is very tight (Bluetooth and Wi-Fi live in it): buffers, frame buffers, ring buffers and task stacks all go in PSRAM (`heap_caps_malloc(…, MALLOC_CAP_SPIRAM)`, `xTaskCreate…WithCaps(…, MALLOC_CAP_SPIRAM)`). A task created with `WithCaps` **must not delete itself** (its stack is in PSRAM, so make it permanent and wake it with notifications).
- **A task that writes NVS (anything that writes flash) must use an internal stack**; a task with a PSRAM stack must not write NVS (PSRAM is inaccessible during flash writes).
- A hook is called only once at boot, running in the `app_main` task (8 KB stack): start your own task and return quickly; do not loop forever inside a hook.
- On failure, return an error code; never abort. The box must remain usable when a hook fails.

### 4.1 Display: `board_display_init()`

- File and function: `board_display_init()` in `app/main/board/board_default.c` (empty by default).
- When it is called: in `app_main`, after storage, the player and the BLE control service are all up, before the main loop (log: `board display: ESP_OK`).
- What you can do: initialize the bus and the panel, and create your own display task (PSRAM stack, **frame buffer in PSRAM**). **LVGL was deliberately not included** (its working memory and timer task are not cheap).
- Read-only data sources:
  - `nsn_player_info()` (`player.h`): playback state, title, performer, position, volume, sample rate, sleep timer.
  - Spectrum (`spectrum.h`): `nsn_spec_last()` returns the latest 32 bands; originally only the BLE control side registered a callback with `nsn_spec_start()`, and **`nsn_spec_observe()` was added** so that a second consumer (the display) can register too (at most 2; called about 30 times per second in the spectrum task, so keep it short and never block).
- What you must not do: change the player state directly. If you need to issue a command, go through `nsn_cmd_exec()` (`cmd.h`, the same entry point BLE uses).

### 4.2 GPIO buttons: `board_buttons_init()`

- File and function: `board_buttons_init()` in `board_default.c` (empty by default), with an example in the comments that you can copy.
- When it is called: in the same place as the display, immediately after it (log: `board buttons: ESP_OK`).
- How: configure the pins (input, pull-up; avoid the reserved table and the TF card/LED pins), start a polling task (10 ms is enough for debouncing), and on press and release call `nsn_keys_event(NSN_KEY_CENTER / NSN_KEY_PLUS / NSN_KEY_MINUS, down)` (`keys.h`). After that, `keys.c` handles everything: single/double/triple click/long press → action, configured with the `keys` command and stored in NVS.
- This task may use an internal stack (as the example does); the actions and the NVS writes are done by `keys.c`'s own internal-stack task, so this task itself does not write NVS.
- Number of keys: `NSN_KEY_N` is 3 (center, plus, minus), and it was not extended for this, to avoid disturbing the saved mapping table. When you need more keys, append to the enum in `keys.h` and to the `BTN` and `NVKEY` tables in `keys.c`; the storage format of the first three does not change.

### 4.3 I2S output (and I2C codec initialization)

Output is now a "sink table" (`app/main/sink.h`): the player knows only `nsn_sink_t`, and the USB DAC (`dac`), the Bluetooth headset (`bt`) and Auracast (`cast`) are all entries in this table (defined in `player.c`, with fixed ids 1, 2, 3).

```c
typedef struct nsn_sink {
    const char *name;        /* "dac" "bt" "cast" "i2s": `st` "out" field, `out <name>` */
    const char *label;       /* short name for logs */
    const char *desc;        /* for the "first use of <desc>" log */
    const char *vol_key;     /* NVS key of this output's own volume; NULL = master volume (dac only) */
    uint8_t auto_rank;       /* `out auto` picks the present one with the smallest rank; 0 = never picked by auto (cast) */
    bool resume_after_drop;  /* remember the track when it disappears during playback, resume when it returns (Bluetooth) */
    const char *gone_msg;    /* warning log when present() becomes false during playback */
    bool (*present)(void);
    uint32_t (*link_rate)(uint32_t src_rate);
    void (*describe)(char *buf, size_t n);
    esp_err_t (*start)(uint32_t rate, nsn_sink_pull_t pull, void *ctx);
    void (*stop)(void);
} nsn_sink_t;
```

The `auto` order is decided by `auto_rank`: dac 10 < i2s 20 < bt 30; cast is 0 (never chosen by auto). To select it explicitly, use `out i2s` (it only has an effect when `present()` returns true).

The template `app/main/board/sink_i2s.c` is compiled only when the Kconfig option `NSN_SINK_I2S=y` (default n); when it is off, no code goes into the image. **The template is not implemented**: all pins are `GPIO_NUM_NC`, so `present()` always returns false and `out i2s` has no effect; the places marked `TODO(board)` are what you have to decide.

**Checklist for adding an I2S DAC**

1. `idf.py menuconfig` → NightStand Nano → turn on `NSN_SINK_I2S` (or add `CONFIG_NSN_SINK_I2S=y` to `sdkconfig.defaults`).
2. Fill in `I2S_PIN_MCLK/BCLK/WS/DOUT` in `sink_i2s.c`. The pins must pass `hw reserved` (not in the reserved table) and must not duplicate the TF card or LED pins; I2S goes through the GPIO matrix, so any GPIO will do.
3. `i2s_link_rate()`: which sample rates this DAC accepts. The return value is the rate the player resamples to (by default everything is converted to 48 kHz).
4. For a codec that must be configured over I2C (for example ES8311, or the control interface of the PCM5xxx): create the I2C bus (`esp_driver_i2c`) and write the registers in `board_codec_init(rate)` in `board_default.c`; for a pure I2S DAC (PCM5102 and the like) keep it returning `ESP_ERR_NOT_SUPPORTED`. Mute/unmute is written in `board_codec_mute()`. The I2C pins must likewise avoid the reserved table.
5. `i2s_present()`: fill in the check for "is the DAC there" (return true if it is soldered on; if it is removable, probe and cache the result, and do not block here).
6. `slot_cfg`: for a DAC that is not in Philips format, change to MSB / PCM. If it needs MCLK, change `mclk_multiple`.
7. The output volume is the player's software volume, one per output, stored in the NVS key `vol_i2s`; the safe starting volume rule for first use is the same as for Bluetooth and Auracast.
8. Test: `out i2s` → `play /sdcard/…` → `"out":"i2s"` in `st`; with `out auto`, the USB DAC comes first, then I2S, then Bluetooth.

The pull callback (`nsn_sink_pull_t`) runs in the sink's own context (in this template, the `i2s` task): be fast, do not block, do not write NVS, do not write logs. The `i2s` task stack in the template is in PSRAM, permanent, woken by notifications, and never deletes itself.

## 5. Version

- `ver` reports the project version, the IDF version and the first 9 characters of the ELF SHA (builds are reproducible, so there is no build date; the ELF SHA is used to tell two builds of the same version apart). The first line of the boot log also carries the version.
- Version sources (`app/CMakeLists.txt`): `idf.py -DPROJECT_VER=1.2.3 build` (for releases) > `git describe --tags --dirty` (when there is a tag) > `version.txt` in the repo root plus the commit (`0.1.0-19c6046`; with no git, just `0.1.0`). The version is read at the configure stage, so after committing or tagging, run `idf.py reconfigure`.

## Optional files on the card (FM backend)
`/sdcard/_player/roms/ym2608_adpcm_rom.bin`: the 8192-byte ADPCM-A image of the YM2608's rhythm section, in the layout ymfm's example player reads (`ym2608_adpcm_rom.bin`). It is not part of this repository and not distributed with it: the chip's internal ROM is not in VGM / S98 files, and the licence of reconstructed copies is unclear. A user who wants the rhythm channels of YM2608 (PC-88 / PC-98) files supplies an image he is entitled to use; without the file those channels are silent and one event per play session says so.
The component takes the image through `fmvgm_set_rom(FMVGM_ROM_YM2608_RHYTHM, data, size)`; the host keeps the memory alive while any file is open. A host without a card simply never calls it.
