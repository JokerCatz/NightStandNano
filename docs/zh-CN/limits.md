# 还没实测过（请当成未验证）

[English](../en/limits.md) · [繁體中文](../zh-TW/limits.md) · **简体中文** · [返回 README](../../README.zh-CN.md)

先讲清楚，下面这些都没有在真实条件下验证过：

- 解码器、音效链、LDAC 编码、Auracast 广播来源等“从 JukeDial 拷贝来的程序”，在 JukeDial 上充分验证过；Nano 只对自己写的胶合程序做了短的板上检查，**不做长时间测试**。
- **控制页**：功能对着假设备（`?demo`）和电脑上的 BLE 测试程序验过；**真手机、真浏览器的 Web Bluetooth 连接尚未实测**。
- **烧录页**：页面逻辑与单元测试通过，但**真的把固件烧进板子的流程（Web Serial）尚未实测**。
- **蓝牙耳机输出**：A2DP（AAC）只对另一块 JukeDial 当对端验证过；SBC 与 **LDAC 没有对真耳机测过**（LDAC 只有脱机编码检查，JukeDial 上的 LDAC 用真耳机测过）。耳机按键（AVRCP）、线控按键的**真实按键没按过**。
- **Auracast**：广播由 JukeDial 当接收端收过；**没有对真正的 Auracast 耳机或接收器测过**。
- **exFAT 与格式化**：2026-12-03 用一张真的 256 GB 卡（MBR 先在 PC 上清掉）在板上走完“读不到→`cardfmt` 三步确认→exFAT＋MBR→自动挂载”，挂载、列目录与 `cardtest` 都正常；**还没在 exFAT 卡上长时间播放或大量写入**，只测过这一张卡。**SPI 模式的 TF 卡没有实体测过**。
- **USB DAC**：只有一种 DAC（CX31993）；声音正不正确没有用耳朵听过（只确认数据送得出去、没有断音）。
- 手机串流进来（喇叭模式）：以 JukeDial 当手机验证，**真手机没测过**。
- 用正确的新密码经控制页设置 Wi-Fi 成功的路径没有第二个已知网络可测（密码错、找不到网络、忘记等路径通过；2026-12-06 经 UART 设置成功）。
- **网络电台**：2026-12-06 在板上实测过 MP3、AAC、`.pls`、HLS、Ogg Vorbis、Opus 各一到两台，每台 15–20 秒；**没有长时间播放，也没测 Wi-Fi 断线后恢复**。
- **FM 后端（YM2151／YM2203，vgm／vgz／s98）**：从没播过真的曲子（手上没有这两种芯片的真文件），只用合成的寄存器流（`tools/hosttest/gen_fm_vgm.py`）。已验：输出与 ymfm 在 PC 上逐比特一致（板子上同一组校验和）、时间与 CPU（`docs/measurements.md`）、坏文件与截断文件不崩溃。**没验：音色、音高、循环接点、淡出的听感，GD3／S98 标签只用合成文件看过，Shift-JIS 的 S98 标签显示为 `?`，采样芯片只有 OKIM6295（其余缺的采样芯片见 `partial`），ADPCM／OKI 只用随机数据验过（没有真的 ROM），YM2608 节奏 ROM 用随机假数据验过，LDAC 输出的成本是估计**。
- **芯片／tracker 格式**：spc、gym、PICO-8（p8）、真的 nsfe 文件，以及大部分冷门的 tracker／AdLib 扩展名没有测试文件，只有接线、没测；NSFE 只用合成文件测过。听感没人耳验过（只看输出端是不是数字静音、有没有断音）。已知播不了：SAP TYPE D、A2M v9–11（aPlib）、靠真 C64 时序的 RSID。HES／KSS 的曲目数一律显示 256（文件没有曲数）。
- **场景**：用 `library_nano.muk` 时，99 个场景的每一层都能加载（2026-12-06 板上检查）；循环接点量测干净（0 跳变、0 静音），3 层场景约占内核 1 的 34%；**还没有人耳听过**。用 sleepmixer 原版 `library.muk` 时，采样率和第一层不同的层会被跳过，且有两个音频文件开头会出现 Vorbis 解码错误。
- 只有 ESP-IDF v6.1 preview、一块 ESP32-S31 开发板、一张 16 GB FAT32 卡与一张 256 GB exFAT 卡实测过。

逐项状态见 [`docs/requirements.md`](../requirements.md)（开发日志，繁中）。
