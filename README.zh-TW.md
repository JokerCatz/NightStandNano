# NightStand Nano

[English](README.md) · **繁體中文** · [简体中文](README.zh-CN.md)

**[控制頁](https://jokercatz.github.io/NightStandNano/)** · **[燒錄頁](https://jokercatz.github.io/NightStandNano/flash/)** · **[最新版](https://github.com/JokerCatz/NightStandNano/releases/latest)**

無螢幕的 ESP32-S31 音樂盒：TF 卡、網路電台或手機串流進來；USB-C DAC、藍牙耳機（含 LDAC）或 Auracast 廣播出去；用藍牙從網頁遙控；只有一顆狀態 LED。
可以放在床頭，也可以放在客廳或書桌；「NightStand」只是名字。控制頁與燒錄頁都有英文、繁體中文、簡體中文。

## 控制頁面

| 連線（Web Bluetooth） | 播放中 | 電台收藏 | 環境音 | 設定 |
|---|---|---|---|---|
| <img src="docs/images/connect.jpg" width="180" alt="連線（Web Bluetooth）"> | <img src="docs/images/now-playing.jpg" width="180" alt="播放中"> | <img src="docs/images/radio.jpg" width="180" alt="電台收藏"> | <img src="docs/images/ambient.jpg" width="180" alt="環境音"> | <img src="docs/images/settings.jpg" width="180" alt="設定"> |

## 快速開始

1. 到 [Releases](https://github.com/JokerCatz/NightStandNano/releases/latest) 下載 `NightStandNano-<版本>-full.bin`。
2. 用**桌面版 Chrome 或 Edge** 開[燒錄頁](https://jokercatz.github.io/NightStandNano/flash/)，接上板子的 UART 橋接埠，燒錄。
3. 用 Chrome 或 Edge（桌面或 Android）開[控制頁](https://jokercatz.github.io/NightStandNano/)，按連線，選 `NightStand Nano`。
4. 把音樂放在 TF 卡的最上層，插進盒子，在「音樂」頁播放。

播放要有一個輸出：USB-C DAC、藍牙耳機或 Auracast，任一個都可以。

## 說明文件

| 文件 | 內容 |
|---|---|
| [硬體與第一次使用](docs/zh-TW/setup.md) | 需要的硬體、第一次設定、卡片內容、LED 燈號、瀏覽器支援 |
| [能做的](docs/zh-TW/features.md) | 來源、輸出、播放、控制與其他功能 |
| [還沒實測過](docs/zh-TW/limits.md) | 哪些部分還沒在真實條件下驗證 |
| [安全](docs/zh-TW/security.md) | 藍牙控制開放的範圍、Wi-Fi 密碼、UART 專用指令 |
開發文件（設計、指令、需求、量測、移植）都是英文，索引在 [`docs/README.md`](docs/README.md)。

開發文件（`docs/requirements.md`、`commands.md`、`porting.md` …）以繁中為主。

## 狀態

功能大致到位；最需要的是[還沒實測過](docs/zh-TW/limits.md)那些項目的驗證。版本與更新內容見 [Releases](https://github.com/JokerCatz/NightStandNano/releases)。

授權 **LGPL-2.1-or-later**（`LICENSE`）；第三方元件見 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
