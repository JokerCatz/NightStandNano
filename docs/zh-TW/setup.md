# 硬體與第一次使用

[English](../en/setup.md) · **繁體中文** · [简体中文](../zh-CN/setup.md) · [回 README](../../README.zh-TW.md)

## 硬體

不需要照片或特別的外殼，這些就夠了：

- 一塊 **ESP32-S31 開發板**，要有 **USB 主機埠**（接 DAC）和 **UART 橋接埠**（燒錄與設定用）。16 MB flash、八線 PSRAM（`app/sdkconfig.defaults` 的設定）。
- 一個 **TF 卡座**：板上內建的，或自己焊的（自己焊的要用 SPI 模式，見下）。卡用 FAT32 或 exFAT。
- 選用：一個 **USB-C DAC 小尾巴**（UAC2）。測過的是 Synaptics CX31993；其他 UAC2 裝置理論上可用，沒有逐一測過。
  沒有 DAC 時，可以播到藍牙耳機或用 Auracast 廣播。
- 選用：一顆 **WS2812** 單顆 RGB LED（預設 GPIO60，腳位與顏色順序可在燒錄頁改）。沒有 LED 也能用。

## 第一次使用

1. 到 [Releases](https://github.com/JokerCatz/NightStandNano/releases/latest) 下載 `NightStandNano-<版本>-full.bin`（一個檔案就夠；也可以下載另外三個檔，見燒錄頁說明）。
2. 用**桌面版 Chrome 或 Edge** 開[燒錄頁](https://jokercatz.github.io/NightStandNano/flash/)，板子的 UART 橋接埠接電腦，選檔案、燒錄。燒錄頁預設保留板上設定（Wi-Fi、配對）。
   燒錄頁也能設定 TF 卡腳位與 LED 腳位（只能經 UART，不能經藍牙）。
3. 用 Chrome 或 Edge（桌面或 Android）開[控制頁](https://jokercatz.github.io/NightStandNano/)，按連線，選 `NightStand Nano`。
4. 設定 Wi-Fi（電台與校時用）：在控制頁的「設定 › Wi-Fi」輸入，或在卡上放 `_player/config/wifi.txt`（兩行：`ssid=名稱`、`pass=密碼`）。
5. 把音樂放進 TF 卡（任何資料夾），插進盒子，在控制頁的「音樂」頁選資料夾播放。

不用燒錄頁時（會連設定區一起清掉）：

```
python -m esptool --chip esp32s31 -b 460800 --before default-reset --after hard-reset --no-stub write-flash --flash-mode dio --flash-size 16MB --flash-freq 80m 0x0 NightStandNano-<版本>-full.bin
```

每個 release 的說明檔有完整指令與 SHA-256。

## 更新

第一次用 USB 刷過之後，更新不用接線：開控制頁，**設定 › 韌體更新**，按「檢查有沒有新版本」，有新版就同意「更新」。盒子會自己從 GitHub 最新發行版本下載、核對 SHA-256、寫到兩個應用程式分區中閒置的那一個，然後重新啟動；新版本 30 秒內沒有正常運作會自動退回舊版。只有比目前新的版本才會寫入。只有 bootloader 或分區表改動時，才需要再用 UART 刷。

## 卡片內容

你的音樂放在卡的最上層（任何資料夾）；盒子自己的東西都在 `_player/` 裡（備份＝複製它），排法與 JukeDial 相同。

| 路徑 | 內容 |
|---|---|
| `_player/config/wifi.txt` | Wi-Fi（兩行 `ssid=…`、`pass=…`）。不要分享 |
| `_player/config/radio.txt` | 電台收藏，一行一台 `名稱\|網址` |
| `_player/sleep/library_nano.muk` | 場景包，Nano 版：用 `tools/make_nano_pack.py` 由 sleepmixer 的 `library.muk` 轉出，全部音檔都是 MP3 44.1 kHz，場景的每一層都能混音。有它就用它 |
| `_player/sleep/library.muk` | 場景包，sleepmixer 原版（不壓縮的 zip，裡面的 `default_scenes.json` 是場景清單）；取樣率和第一層不同的層會被跳過。兩個都沒有就沒有場景，噪音照常 |
| `_player/roms/ym2608_adpcm_rom.bin` | 選用：YM2608 節奏聲部的 ROM（自備，本專案不提供） |
| `_player/logs/`、`_player/cardtest.txt` | 機器寫的檔，可以刪 |
| `_player/test/` | 開發測試資料（晶片樂收藏、`tools/hosttest` 產生的合成檔）；一般使用不需要 |

每次掛上卡片，盒子會在背景檢查（約 20 ms，不讀大檔）：缺少的 `_player/` 資料夾會自動補建；`wifi.txt`、`radio.txt`（格式 `名稱|http(s)://網址`，最多 40 台）、場景包（只看 zip 目錄與 `default_scenes.json`）、YM2608 ROM（8192 位元組）有問題時，LED 黃色脈動，控制頁列出原因。

格式化（`cardfmt`）後會重建 `_player/`、`config/`、`logs/`、`sleep/` 這幾個空資料夾。

## LED 燈號（預設 GPIO60，單顆 RGB）

- **顏色＝在做什麼**：綠 播放到小尾巴／青 播放到藍牙耳機／紫 手機串流進來／琥珀 暫停／藍 待機。
- **動態＝怎麼做**：恆亮 播放中／快速脈動 電台連線或緩衝／慢呼吸 睡眠計時進行中（最後 30 秒隨聲音淡出）／藍色快閃 搜尋藍牙裝置。
- **紅燈每 4 秒閃幾下＝缺什麼**：1 沒有輸出／2 沒有 TF 卡／3 電台連不上／4 安全模式／5 有卡但讀不到（控制頁可以格式化）。播放中有故障時只插一下短紅光。
- **黃色脈動約 8 秒＝卡上內容有東西要修**：每次掛上卡片（開機、之後插卡、格式化後）會在背景做一次便宜的檢查，不影響播放；問題列在控制頁「設定 › 記憶卡」與「最近的事件」，`st` 的 `cc` 是問題數。
- 亮度 `led 0-255`（0 關閉）；夜間模式會把亮度上限壓低。

## 瀏覽器支援

| 功能 | 需要 | 可用的瀏覽器 |
|---|---|---|
| 控制頁（Web Bluetooth） | `https://` 或 `localhost`，藍牙 | 桌面與 Android 的 Chrome、Edge。**不支援 Safari、iOS 上的任何瀏覽器**（Firefox 也沒有 Web Bluetooth） |
| 燒錄頁（Web Serial） | USB 序列埠 | 只有桌面版 Chromium 系（Chrome、Edge）。手機不行 |
