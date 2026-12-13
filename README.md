# NightStand Nano

**English** · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md)

**[Control page](https://jokercatz.github.io/NightStandNano/)** · **[Flasher](https://jokercatz.github.io/NightStandNano/flash/)** · **[Latest release](https://github.com/JokerCatz/NightStandNano/releases/latest)**

A headless audio box on an ESP32-S31 board. **In:** a TF card, internet radio, or a phone streaming over Bluetooth. **Out:** a USB-C DAC, Bluetooth headphones
(LDAC / AAC / SBC) or an Auracast broadcast. **Control:** a web page over Bluetooth LE (Web Bluetooth): no app, no screen, one RGB status LED.
It can sit on a nightstand, a desk or a shelf; "NightStand" is just the name. The control page and the flasher are in English, Traditional Chinese and Simplified Chinese.

## The control page

| Connect (Web Bluetooth) | Now playing | Radio favourites | Ambient sound | Settings |
|---|---|---|---|---|
| <img src="docs/images/connect.jpg" width="180" alt="Connect (Web Bluetooth)"> | <img src="docs/images/now-playing.jpg" width="180" alt="Now playing"> | <img src="docs/images/radio.jpg" width="180" alt="Radio favourites"> | <img src="docs/images/ambient.jpg" width="180" alt="Ambient sound"> | <img src="docs/images/settings.jpg" width="180" alt="Settings"> |

## Quick start

1. Download `NightStandNano-<version>-full.bin` from the [latest release](https://github.com/JokerCatz/NightStandNano/releases/latest).
2. Open the [flasher](https://jokercatz.github.io/NightStandNano/flash/) in **desktop Chrome or Edge**, connect the board's UART bridge port, flash.
3. Open the [control page](https://jokercatz.github.io/NightStandNano/) in Chrome or Edge (desktop or Android), press Connect, pick `NightStand Nano`.
4. Put music at the top of the TF card, insert it, and play it from the Music page.

Playing needs one output: a USB-C DAC, Bluetooth headphones or Auracast. Any one of them is enough.

## Documentation

| document | what is in it |
|---|---|
| [Hardware and first use](docs/en/setup.md) | what you need, first setup, what goes on the card, LED codes, browser support |
| [Features](docs/en/features.md) | sources, outputs, playback, control and the rest |
| [Not tested yet](docs/en/limits.md) | what has not been verified under real conditions |
| [Security](docs/en/security.md) | what the open Bluetooth control allows, the Wi-Fi password, UART-only commands |
| [Building from source](docs/en/building.md) | build, release, file map, developer documents, origin and licences |

Developer documents (design, commands, requirements, measurements, porting) are in English: see [`docs/README.md`](docs/README.md). The code, its comments and the box's messages are in English too.

## Status

The features are mostly in place. What it needs most is verification of the items in [Not tested yet](docs/en/limits.md).
Honest summary: the pieces that came from the author's other device (JukeDial) are well tested there; Nano's own glue was checked on one board only.
Versions and what changed: [Releases](https://github.com/JokerCatz/NightStandNano/releases).

Licence **LGPL-2.1-or-later** (`LICENSE`); third-party components: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
