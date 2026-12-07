# 能做的

[English](../en/features.md) · **繁體中文** · [简体中文](../zh-CN/features.md) · [回 README](../../README.zh-TW.md)

**來源**
- TF 卡（FAT32、exFAT）：mp3 flac wav aiff m4a aac ogg opus mpc tta adx vag brstm，整個資料夾連續播放，`.zip` 當資料夾。
- 晶片音樂：GME（nsf nsfe gbs gym hes kss sap spc ay vgm vgz）；FM 晶片（ymfm 與兩個 MAME 衍生核心，`components/fmvgm`：YM2151、YM2203、YM2608、YM2610／B、YM2612、AY8910、SN76489、OKIM6295 的 vgm／vgz，
  單或雙晶片，依負載表分到兩顆核心；s98 v0–v3）；tracker（libxmp：mod xm s3m it 等）；AdLib（AdPlug：rad hsc d00 a2m amd sa2 等）；sid、ym、ahx／hvl、PICO-8。
  - YM2610／YM2608 的 ADPCM 資料取自 VGM 資料區塊，原地參照（大的 .vgz 在原地展開，上限依剩餘 PSRAM，最多 24 MB）。
  - YM2608 節奏聲部要自備 `_player/roms/ym2608_adpcm_rom.bin`（8192 位元組；本專案不含也不提供），沒有時節奏靜音。
  - 缺取樣晶片的檔在 `partial on`（預設）時播其餘部分。一個 VGM 由標頭決定交給 GME 或 FM 後端；兩邊的晶片混在同一檔、或含兩邊都不會播的晶片，就拒絕並說出晶片名。
    太重的組合在目前輸出下會被跳過並寫下原因，換輕的輸出就能播。
  - **沒有真的 YM2151／YM2203 曲子可測，只有合成的暫存器流**：音色與音高沒驗過，只驗了與 ymfm 在 PC 上逐位元相同、以及時間與 CPU。
  - 2026-11-25 逐格式用真檔實測過 nsf（含 VRC6 / VRC7 / N163 / MMC5 / FDS / 5B）gbs hes kss sap sid ay ym ahx hvl vgz mod xm s3m it rad hsc d00 a2m amd sa2 與 zip 內的檔
    （表在 `docs/requirements.md` 文末）。
- 網路電台：http／https，MP3／AAC／Ogg，ICY 歌名，`.pls`／`.m3u`，HLS（`.m3u8`：TS／AAC 與 packed AAC／MP3 分段，直播與已結束的清單，母清單自動選音訊版本；fMP4（CMAF）、AC-3／E-AC-3、加密（AES-128／SAMPLE-AES）的串流會被拒絕，狀態欄寫明原因）。控制頁可以搜尋電台（radio-browser），收藏存在卡上的 `radio.txt`。
- 手機藍牙串流進來，播到小尾巴（喇叭模式，SBC／AAC）。
- 白噪音 8 種；場景（最多 3 層環境音循環混音）：直接讀卡上 `_player/sleep/` 的場景包、不解開：有 `library_nano.muk`（全部 MP3 44.1 kHz，用 `tools/make_nano_pack.py` 產生）就用它，否則用 sleepmixer 的 `library.muk`（與 JukeDial 同一個檔與路徑）。兩者 repo 都不附。

**輸出**
- USB-C DAC「小尾巴」（自寫 UAC2 主機，8–384 kHz）。
- 藍牙耳機（耳機模式，LDAC／AAC／SBC），記住上次的裝置並自動重連。
- A2DP 一次只能一種角色：接收（手機→盒子）或發送（盒子→耳機），用 `bt mode` 切換；手機→盒子→耳機的中繼做不到。
- Auracast 廣播（`out cast`）：LE Audio 廣播，名稱「NightStand Nano」，LC3 48 kHz 立體聲，任意數量的 Auracast 耳機可以收聽。與藍牙耳機輸出互斥；Wi-Fi 與 BLE 控制可同時開。
  第一次啟動時 BLE 控制會斷線約 0.3 秒（網頁自動重連）；LE Audio 啟動後要重開機才會釋放記憶體。

**播放**
- 播放方式：資料夾循環、隨機、單曲重複、播完停止；無縫播放。
- 續播：停止時記下位置（存 NVS，重開機仍在），待機時 `resume` 接著播。
- 睡眠計時（最後 30 秒淡出）；`bedtime`：噪音或場景＋計時＋夜間模式；夜間模式可設每日時段。
- 音效鏈（十多個：等化器、響度、低音、壓縮、限幅、crossfeed …）。屬於可選功能：LDAC 或 Auracast 時重型效果自動暫停；其他情況下核心 1 連續過載 2 秒也會自動暫停。
- 標籤（標題／演出者／專輯）與 ReplayGain；歌詞（同名 `.lrc`，由網頁對時）。
- 每種輸出各自記音量，音量上限，輕柔起音。

**控制**
- 只經藍牙 LE（GATT）：Web Bluetooth 控制頁（`web/`），以及 UART 序列埠（開發與設定用）。另外兩種實體操作：藍牙耳機的按鍵（AVRCP），以及插在小尾巴上的有線耳機線控按鍵（最多三顆鍵、每顆四種手勢、動作可自訂）。Wi-Fi 只用於電台與校時，不做控制。
- 控制頁：英文／繁中／簡中、跟隨系統亮暗、手機與桌面、斷線自動重連；視覺化（頻譜、瀑布、夜行、錄音帶，來自 [tunetap](https://github.com/JokerCatz/tunetap)）。
  網址加 `?demo` 可以在沒有裝置時預覽。
- 「設定 › 診斷」最上面的「主機狀態」：韌體版本、開機多久、上次重新啟動的原因、DAC／藍牙／Auracast、記憶卡、記憶體、韌體空間與設定儲存區用量，有問題的項目會標色。
- 指令清單：[`docs/commands.md`](../commands.md)（繁中）。

**其他**
- 當機記錄寫到卡上 `_player/logs/crash.txt`；連續 3 次開機後 60 秒內當機會進安全模式。
- TF 卡腳位與 LED 腳位可設定（存板上 NVS，不用重編）。ESP32-S31 的 SDMMC 只能用固定腳位；自己焊的卡座請用 SPI 模式（`hw sd spi …`）。見 [`docs/porting.md`](../porting.md)（繁中）。
- TF 卡測速；卡片有回應但檔案系統讀不到時，可以格式化（三步、兩組確認碼；讀得到的卡任何介面都不能格式化）。
- 電台不支援：HLS 的 fMP4／CMAF 分段、AC-3／E-AC-3、加密串流、裸 TS 串流（狀態文字 `HLS: fMP4 not supported`、`HLS: encrypted`、`HLS: unsupported audio`…）。
- 不做的（已裁定）：鬧鐘、OTA（故障就重刷）、波形與相位視覺化、手機→盒子→耳機中繼、Auracast 收聽（只做廣播出去）、影片、樂器模式、遊戲。

## 定時播放

設定 > 聲音 > 定時播放。像重複鬧鐘，但只會播白雜訊或場景：最多 5 段（星期、開始、結束、聲音、音量）和最多 10 個排除範圍（日期時間到日期時間；預設 00:00 到 23:59 就是整天）。要先校好時間（Wi-Fi 校時或網頁），並使用盒子的時區。淡入淡出各 30 秒。你自己播放的東西永遠優先：排程的聲音立刻停止，你停止後 5 秒回來播完剩下的時段。如果你把排程自己的聲音停掉，這個時段就不再播，下一個時段才會再開始。暫停超過 10 分鐘視同停止，排程會接手。每段至少 5 分鐘。UART 或藍牙可用 `sched` 指令（見指令表）。

## 韌體更新

盒子會自己從 GitHub 最新發行版本更新：**設定 > 韌體更新**顯示執行中的版本、分區與狀態、Flash 用量和記憶卡剩餘空間。按「檢查有沒有新版本」會問 GitHub；有新版就出現「更新到 …」，要先同意（約 5 MB、播放會停止、盒子會重新啟動），之後顯示下載進度和中止鈕。下載完會先核對 SHA-256 才切換；只有比目前新的版本才會寫入（同版本和舊版本都不刷）。新版本啟動後 30 秒內沒有正常運作，會自動退回舊版。Flash 有兩個各 7.9 MB 的分區。舊的單分區盒子第一次要用 USB 刷一次新的分區表（用燒錄頁，Wi-Fi 和設定會保留），之後就能線上更新。沒有網路時：把 `…-app.bin` 和它在 `SHA256SUMS` 的那一行放到卡上的 `_player/update/`，執行 `ota card yes`。

## 藍牙連線閒置上限

藍牙控制連線同一時間只能有一支手機。控制頁面在你人在時（20 分鐘內有操作，或正看著「播放中」頁面）會送出心跳，20 分鐘沒有就自己斷線；盒子端也會在 20 分鐘沒收到心跳時關閉連線（被收起或凍結的瀏覽器分頁不會送心跳）。忘了斷線的手機就不會擋住別人。
