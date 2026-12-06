# Research Notes: Waveshare ESP32-S31-Zero

Status: **on hold** (owner, 2026-11-25). Recorded for now; other hardware may become available later, and then everything will be evaluated together. Everything here comes from official material and inference; **nothing has been verified on a physical board**.

Sources:
- https://docs.waveshare.com/ESP32-S31-Zero (the pinout is only an image)
- https://github.com/waveshareteam/ESP32-S31-Zero (examples `01_gpio_output`, `05_uart_loopback`, `06_i2c_scan`, `11_board_test`)

## What is on the board
- Chip ESP32-S31; combinations of 16 / 32 MB Flash and 16 / 32 MB PSRAM (N16R16, N32R16, N16R32, N32R32).
- WS2812B-1010 RGB LED on **GPIO60** (same as the Nano default).
- BOOT key on GPIO61 (active low); plus a RESET key (connected to the chip's EN).
- **Only one USB-C**, connected directly to the chip's USB (GPIO33 / 34, USB-Serial-JTAG). **There is no USB-UART bridge chip**.
- The back of the board has "USB Host solder pads" (D+, D−), which are the same signals as the USB-C.
- **No TF card socket**.
- One 40-pin board-to-board connector (fine pitch), carrying RGB LCD, touch, and SD signals.

## Side pads (USB-C facing up, top to bottom)
| Left side | Right side |
|---|---|
| 5V | GPIO58 (UART0 TX) |
| GND | GPIO59 (UART0 RX) |
| 3V3 | GPIO51 |
| GPIO0 | GPIO50 |
| GPIO1 | GPIO49 |
| GPIO2 | GPIO48 |
| GPIO3 | GPIO47 |
| GPIO4 | GPIO46 |
| GPIO5 | GPIO6 |

15 GPIOs in total: 0–6, 46–51, 58, 59. GPIO0–6 belong to the low-power domain (LP_GPIO), and 46–51 have ADC function.

## Signals on the 40-pin connector relevant to the Nano
- SD (SDMMC fixed pins): D0=GPIO20, D1=21, D2=22, D3=23, CLK=24, CMD=25 (the odd-numbered pins among pins 29–39).
- USB: GPIO33 (D−) and GPIO34 (D+) also appear here (shared with the LCD data lines).
- The rest are LCD (GPIO8–19, 35–37, 39, 40, 42–45) and touch (GPIO52, 53, 7, 38).

## Impact on the Nano
1. **SD card**: this chip's SDMMC can only use fixed pins (GPIO20–25, see `docs/porting.md`), and on the Zero these six pins are only on the 40-pin fine-pitch connector, which is not suitable for hand soldering. Connecting an SD card adapter can only use **SPI mode** (`hw sd spi …`).
2. **Little tail (USB DAC)**: the USB-C is a device-side design, and presumably does not supply 5 V outward; the little tail needs power from the host. A feasible approach, by inference: attach a USB receptacle to the USB Host solder pads on the back, plus 5V and GND. The USB-C and the Host pads are the same signals, so only one side can be used at a time. **This is currently the biggest open question; the owner also thinks having only one Type-C port is a problem.**
3. **Flashing and console**: there is no UART bridge. Once the firmware starts USB host mode, the computer can no longer connect through the USB-C; to reflash, hold BOOT while powering on. The hardware configuration (`hw`) needs a console; options are: an external USB-UART on GPIO58 / 59, or add a "setup mode" to the firmware (press BOOT after power-on, do not start USB host, and open the console on the USB-C). The latter is not implemented.
4. **Default pins**: the Nano default is the built-in card socket (SDMMC). The Zero needs a separate board-level default (SPI), and a dedicated firmware build can be set up with the board configuration framework.

## Wiring draft that was proposed (unverified)
SD card adapter entirely on the left side, SPI mode:

| SD adapter contact | SPI function | Zero |
|---|---|---|
| 1 | CS | GPIO0 |
| 2 | MOSI | GPIO1 |
| 3 | GND | GND |
| 4 | 3.3 V | 3V3 |
| 5 | CLK | GPIO2 |
| 6 | GND | GND |
| 7 | MISO | GPIO3 |
| 8, 9 | not connected | — |

Configuration command: `hw sd spi 2 1 3 0` (clk mosi miso cs). GPIO4 and 5 are left for future keys or I2S. The fallback is GPIO46–51 on the right side (the power wires would have to cross the board).

## To confirm before starting
- Whether SPI mode works on a real card and at what speed (the Nano has not currently run SPI mode on a real card).
- Whether low-power-domain GPIO0–5 can run 20 MHz SPI (preview chip, unverified).
- Whether plugging the little tail directly into the USB-C works; how to power it with a receptacle on the Host pads.
- Whether flashing over USB-C in BOOT mode, and the "setup mode" console, are feasible.
- Whether Flash / PSRAM combinations other than 16 MB need different build settings.
