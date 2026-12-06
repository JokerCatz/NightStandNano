# 從原始碼建置

[English](../en/building.md) · **繁體中文** · [简体中文](../zh-CN/building.md) · [回 README](../../README.zh-TW.md)

需要 ESP-IDF **v6.1（preview）**，目標 `esp32s31`，以及 git、Python 3、bash。完全在本 repo 內建置，沒有同層的相依 checkout。

```
source ~/.espressif/tools/activate_idf_v6.1.sh      # 或你安裝 IDF v6.1 的 export 腳本
cd app
idf.py --preview set-target esp32s31
idf.py --preview build
idf.py --preview -p <序列埠> flash
```

- 建置時會自動執行兩個產生器：`tools/fatfs_exfat/make_fatfs.sh`（打開 exFAT 的 FatFs 副本，`.local/fatfs_exfat`）與 `tools/bt_ldac/make_bt.sh`（打過補丁的 Bluedroid，LDAC 端點，`.local/bt_ldac`，約 100 MB，不進版控）。IDF 升級後補丁對不上會直接讓設定階段失敗。
- 元件管理員會下載 `espressif/usb`、`espressif/led_strip`、`espressif/esp_audio_codec`、`espressif/cjson`（版本鎖在 `app/dependencies.lock`）。
- 建置可重現（`CONFIG_APP_REPRODUCIBLE_BUILD`，原始碼路徑以 `/NSN` 取代）：相同原始碼、相同 IDF、相同 `-DPROJECT_VER`，得到相同的 `.bin`。版本字串：`-DPROJECT_VER`，否則 `git describe --tags --dirty`，否則 `version.txt`＋commit。
- 網頁：`cd web && npm ci && npm run build && npm test && npm run check`，燒錄頁同理（`cd flash`）。`dist/` 是提交進 git 的建置結果，GitHub Pages 直接發布它。細節見 `web/README.md`、`flash/README.md`。
- 測試板輔助腳本：`NSN_PORT=/dev/ttyUSB0 tools/board.sh flash`、`tools/board.sh log 8 "st"`（重開機、送指令、讀 8 秒輸出）。沒有設 `NSN_PORT` 時，只有一個序列裝置才會自動使用，否則停下來要你指定。
- 盒子測試：`.local/venv/bin/python tools/boxtest.py [--setup]` 用同一份檢查先走 UART、再走 BLE（協定、狀態指令、操作、卡上每種格式一個檔案、場景、白噪音、電台），並比對兩邊的回覆。`--setup` 會先把小的格式樣本寫到 `/sdcard/_player/test/formats/`。需要 pyserial 與 bleak，手機的藍牙要先關。報告在 `.local/boxtest/`。
- 網頁測試：`cd web && npm run ui` 用無頭 Chrome 對 `?demo` 假盒子把網頁點一遍；`npm run ui:uart`／`npm run ui:ble` 對真盒子做同樣的事（音樂資料夾、檔案、暫停、睡眠計時、電台收藏與搜尋加星號、場景、白噪音、每個設定頁），以盒子自己的狀態為準。
- 發布：`tools/release.py <版本>`（要乾淨的工作目錄與指在 HEAD 的 tag `v<版本>`；`--dry-run` 不需要）會做乾淨建置、合併映像、SHA256SUMS、發布說明（三種語言；「更新內容」取自 `docs/changes/<版本>.md`）、網頁檢查、組出 Pages 網站並做隱私掃描，輸出在 `release/`。
  `tools/publish_pages.sh` 與 `tools/publish_release.sh <版本>` 負責推送（都有 `--dry-run`）。

## 檔案地圖

| 路徑 | 內容 |
|---|---|
| `app/` | 韌體（ESP-IDF 專案；`main/` 是 Nano 自己的程式，`partitions.csv`、`sdkconfig.defaults`） |
| `components/` | 解碼器與 `player_core`（從 JukeDial 複製並精簡，來源與授權見 `components/ORIGIN.md`） |
| `web/` | 控制頁（Web Bluetooth），建置到 `web/dist/` |
| `flash/` | 燒錄頁與硬體設定頁（Web Serial），建置到 `flash/dist/` |
| `tools/` | 測試板腳本、BLE 測試程式、`release.py`、`publish_*.sh`、修補 IDF 的產生器（`bt_ldac`、`fatfs_exfat`） |
| `docs/` | 使用說明（`en/`、`zh-TW/`、`zh-CN/`）、各版更新內容（`changes/`）、設計與開發紀錄 |
| `LICENSE`、`THIRD_PARTY_NOTICES.md`、`docs/licenses/` | 授權 |

## 開發文件

都是英文，索引在 [`docs/README.md`](../README.md)：

- [`docs/design.md`](../design.md)：設計與架構（音訊路徑、控制、藍牙、記憶體、音量，以及背後的決定）。
- [`docs/commands.md`](../commands.md)：UART／BLE 指令參考（哪些只有 UART）。
- [`docs/porting.md`](../porting.md)：換板子：TF 卡腳位、LED、擴充點。
- [`docs/measurements.md`](../measurements.md)：CPU、記憶體、洩漏的量測。
- [`docs/requirements.md`](../requirements.md)：需求表與逐項狀態。
- [`docs/exfat.md`](../exfat.md)、[`docs/ideas.md`](../ideas.md)、[`docs/backlog.md`](../backlog.md)：exFAT 做法、沒採用的點子、候選功能清單。
- [`docs/history/`](../history/)：開發初期的日誌，以及 OTA 更新和定時播放的規劃。

## 來源與授權

- 授權：**LGPL-2.1-or-later**（見 `LICENSE`）。每個自己寫的原始檔開頭有 `SPDX-License-Identifier`。
- `components/` 的解碼器與 `player_core` 是 2026-11-25 從作者的另一個專案 [JukeDial](https://github.com/JokerCatz/JukeDial)（commit `6fdce40`）複製來並精簡的，之後各自維護。控制頁的視覺化與電台搜尋來自 [tunetap](https://github.com/JokerCatz/tunetap)。
- 內含與下載的第三方元件及其授權（包含 LDAC 的認證提示、`esp_audio_codec` 的授權條款）：[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)。**場景素材庫不在 repo 裡。**
