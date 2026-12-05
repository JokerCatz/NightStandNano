# 還沒實測過（請當成未驗證）

[English](../en/limits.md) · **繁體中文** · [简体中文](../zh-CN/limits.md) · [回 README](../../README.zh-TW.md)

先講清楚，下面這些都沒有在真實條件下驗證過：

- 解碼器、音效鏈、LDAC 編碼、Auracast 廣播來源等「從 JukeDial 複製來的程式」，在 JukeDial 上充分驗證過；Nano 只對自己寫的膠合程式做了短的板上檢查，**不做長時間測試**。
- **控制頁**：功能對著假裝置（`?demo`）和電腦上的 BLE 測試程式驗過；**真手機、真瀏覽器的 Web Bluetooth 連線尚未實測**。
- **燒錄頁**：頁面邏輯與單元測試通過，但**真的把韌體燒進板子的流程（Web Serial）尚未實測**。
- **藍牙耳機輸出**：A2DP（AAC）只對另一塊 JukeDial 當對端驗證過；SBC 與 **LDAC 沒有對真耳機測過**（LDAC 只有離線編碼檢查，JukeDial 上的 LDAC 用真耳機測過）。耳機按鍵（AVRCP）、線控按鍵的**真實按鍵沒按過**。
- **Auracast**：廣播由 JukeDial 當接收端收過；**沒有對真正的 Auracast 耳機或接收器測過**。
- **exFAT 與格式化**：2026-12-03 用一張真的 256 GB 卡（MBR 先在 PC 上清掉）在板上走完「讀不到→`cardfmt` 三步確認→exFAT＋MBR→自動掛載」，掛載、列目錄與 `cardtest` 都正常；**還沒在 exFAT 卡上長時間播放或大量寫入**，只測過這一張卡。**SPI 模式的 TF 卡沒有實體測過**。
- **USB DAC**：只有一種 DAC（CX31993）；聲音正不正確沒有用耳朵聽過（只確認資料送得出去、沒有斷音）。
- 手機串流進來（喇叭模式）：以 JukeDial 當手機驗證，**真手機沒測過**。
- 用正確的新密碼經控制頁設定 Wi-Fi 成功的路徑沒有第二個已知網路可測（密碼錯、找不到網路、忘記等路徑通過；2026-12-06 經 UART 設定成功）。
- **網路電台**：2026-12-06 在板上實測過 MP3、AAC、`.pls`、HLS、Ogg Vorbis、Opus 各一到兩台，每台 15–20 秒；**沒有長時間播放，也沒測 Wi-Fi 斷線後恢復**。
- **FM 後端（YM2151／YM2203，vgm／vgz／s98）**：從沒播過真的曲子（手上沒有這兩種晶片的真檔），只用合成的暫存器流（`tools/hosttest/gen_fm_vgm.py`）。已驗：輸出與 ymfm 在 PC 上逐位元一致（板子上同一組校驗和）、時間與 CPU（`docs/measurements.md`）、壞檔與截斷檔不當機。**沒驗：音色、音高、迴圈接點、淡出的聽感，GD3／S98 標籤只用合成檔看過，Shift-JIS 的 S98 標籤顯示為 `?`，取樣晶片只有 OKIM6295（其餘缺的取樣晶片見 `partial`），ADPCM／OKI 只用隨機資料驗過（沒有真的 ROM），YM2608 節奏 ROM 用隨機假資料驗過，LDAC 輸出的成本是估計**。
- **晶片／tracker 格式**：spc、gym、PICO-8（p8）、真的 nsfe 檔，以及大部分冷門的 tracker／AdLib 副檔名沒有測試檔，只有接線、沒測；NSFE 只用合成檔測過。聽感沒人耳驗過（只看輸出端是不是數位靜音、有沒有斷音）。已知播不了：SAP TYPE D、A2M v9–11（aPlib）、靠真 C64 時序的 RSID。HES／KSS 的曲目數一律顯示 256（檔案沒有曲數）。
- **場景**：用 `library_nano.muk` 時，99 個場景的每一層都能載入（2026-12-06 板上檢查）；迴圈接點量測乾淨（0 跳變、0 靜音），3 層場景約佔核心 1 的 34%；**還沒有人耳聽過**。用 sleepmixer 原版 `library.muk` 時，取樣率和第一層不同的層會被跳過，且有兩個音檔開頭會出現 Vorbis 解碼錯誤。
- 只有 ESP-IDF v6.1 preview、一塊 ESP32-S31 開發板、一張 16 GB FAT32 卡與一張 256 GB exFAT 卡實測過。

逐項狀態見 [`docs/requirements.md`](../requirements.md)（開發日誌，繁中）。
