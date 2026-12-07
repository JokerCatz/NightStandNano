# 能做的

[English](../en/features.md) · [繁體中文](../zh-TW/features.md) · **简体中文** · [返回 README](../../README.zh-CN.md)

**来源**
- TF 卡（FAT32、exFAT）：mp3 flac wav aiff m4a aac ogg opus mpc tta adx vag brstm，整个文件夹连续播放，`.zip` 当文件夹。
- 芯片音乐：GME（nsf nsfe gbs gym hes kss sap spc ay vgm vgz）；FM 芯片（ymfm 与两个 MAME 衍生内核，`components/fmvgm`：YM2151、YM2203、YM2608、YM2610／B、YM2612、AY8910、SN76489、OKIM6295 的 vgm／vgz，
  单或双芯片，依负载表分到两颗内核；s98 v0–v3）；tracker（libxmp：mod xm s3m it 等）；AdLib（AdPlug：rad hsc d00 a2m amd sa2 等）；sid、ym、ahx／hvl、PICO-8。
  - YM2610／YM2608 的 ADPCM 数据取自 VGM 数据区块，原地参照（大的 .vgz 在原地展开，上限依剩余 PSRAM，最多 24 MB）。
  - YM2608 节奏声部要自备 `_player/roms/ym2608_adpcm_rom.bin`（8192 字节；本项目不含也不提供），没有时节奏静音。
  - 缺采样芯片的文件在 `partial on`（默认）时播其余部分。一个 VGM 由标头决定交给 GME 或 FM 后端；两边的芯片混在同一文件、或含两边都不会播的芯片，就拒绝并说出芯片名。
    太重的组合在目前输出下会被跳过并写下原因，换轻的输出就能播。
  - **没有真的 YM2151／YM2203 曲子可测，只有合成的寄存器流**：音色与音高没验过，只验了与 ymfm 在 PC 上逐比特相同、以及时间与 CPU。
  - 2026-11-25 逐格式用真文件实测过 nsf（含 VRC6 / VRC7 / N163 / MMC5 / FDS / 5B）gbs hes kss sap sid ay ym ahx hvl vgz mod xm s3m it rad hsc d00 a2m amd sa2 与 zip 内的文件
    （表在 `docs/requirements.md` 文末）。
- 网络电台：http／https，MP3／AAC／Ogg，ICY 歌名，`.pls`／`.m3u`，HLS（`.m3u8`：TS／AAC 与 packed AAC／MP3 分段，直播与已结束的清单，母清单自动选音频版本；fMP4（CMAF）、AC-3／E-AC-3、加密（AES-128／SAMPLE-AES）的串流会被拒绝，状态栏写明原因）。控制页可以搜索电台（radio-browser），收藏存在卡上的 `radio.txt`。
- 手机蓝牙串流进来，播到小尾巴（喇叭模式，SBC／AAC）。
- 白噪音 8 种；场景（最多 3 层环境音循环混音）：直接读卡上 `_player/sleep/` 的场景包、不解开：有 `library_nano.muk`（全部 MP3 44.1 kHz，用 `tools/make_nano_pack.py` 产生）就用它，否则用 sleepmixer 的 `library.muk`（与 JukeDial 同一个文件与路径）。两者 repo 都不附。

**输出**
- USB-C DAC“小尾巴”（自写 UAC2 主机，8–384 kHz）。
- 蓝牙耳机（耳机模式，LDAC／AAC／SBC），记住上次的设备并自动重连。
- A2DP 一次只能一种角色：接收（手机→盒子）或发送（盒子→耳机），用 `bt mode` 切换；手机→盒子→耳机的中继做不到。
- Auracast 广播（`out cast`）：LE Audio 广播，名称“NightStand Nano”，LC3 48 kHz 立体声，任意数量的 Auracast 耳机可以收听。与蓝牙耳机输出互斥；Wi-Fi 与 BLE 控制可同时开。
  第一次启动时 BLE 控制会断线约 0.3 秒（网页自动重连）；LE Audio 启动后要重开机才会释放内存。

**播放**
- 播放方式：文件夹循环、随机、单曲重复、播完停止；无缝播放。
- 续播：停止时记下位置（存 NVS，重开机仍在），待机时 `resume` 接着播。
- 睡眠计时（最后 30 秒淡出）；`bedtime`：噪音或场景＋计时＋夜间模式；夜间模式可设每日时段。
- 音效链（十多个：等化器、响度、低音、压缩、限幅、crossfeed …）。属于可选功能：LDAC 或 Auracast 时重型效果自动暂停；其他情况下内核 1 连续重载 2 秒也会自动暂停。
- 标签（标题／演出者／专辑）与 ReplayGain；歌词（同名 `.lrc`，由网页对时）。
- 每种输出各自记音量，音量上限，轻柔起音。

**控制**
- 只经蓝牙 LE（GATT）：Web Bluetooth 控制页（`web/`），以及 UART 串口（开发与设置用）。另外两种实体操作：蓝牙耳机的按键（AVRCP），以及插在小尾巴上的有线耳机线控按键（最多三颗键、每颗四种手势、动作可自订）。Wi-Fi 只用于电台与校时，不做控制。
- 控制页：英文／繁中／简中、跟随系统亮暗、手机与桌面、断线自动重连；可视化（频谱、瀑布、夜行、录音带，来自 [tunetap](https://github.com/JokerCatz/tunetap)）。
  网址加 `?demo` 可以在没有设备时预览。
- “设置 › 诊断”最上面的“主机状态”：固件版本、开机多久、上次重新启动的原因、DAC／蓝牙／Auracast、存储卡、内存、固件空间与设置保存区用量，有问题的项目会标色。
- 指令清单：[`docs/commands.md`](../commands.md)（繁中）。

**其他**
- 崩溃记录写到卡上 `_player/logs/crash.txt`；连续 3 次开机后 60 秒内崩溃会进安全模式。
- TF 卡引脚与 LED 引脚可设置（存板上 NVS，不用重编）。ESP32-S31 的 SDMMC 只能用固定引脚；自己焊的卡座请用 SPI 模式（`hw sd spi …`）。见 [`docs/porting.md`](../porting.md)（繁中）。
- TF 卡测速；卡片有回应但文件系统读不到时，可以格式化（三步、两组确认码；读得到的卡任何接口都不能格式化）。
- 电台不支持：HLS 的 fMP4／CMAF 分段、AC-3／E-AC-3、加密串流、裸 TS 串流（状态文本 `HLS: fMP4 not supported`、`HLS: encrypted`、`HLS: unsupported audio`…）。
- 不做的（已裁定）：闹钟、OTA（故障就重刷）、波形与相位可视化、手机→盒子→耳机中继、Auracast 收听（只做广播出去）、视频、乐器模式、游戏。

## 定时播放

设置 > 声音 > 定时播放。像重复闹钟，但只会播白噪音或场景：最多 5 段（星期、开始、结束、声音、音量）和最多 10 个排除范围（日期时间到日期时间；默认 00:00 到 23:59 就是整天）。要先校好时间（Wi-Fi 校时或网页），并使用盒子的时区。淡入淡出各 30 秒。你自己播放的东西永远优先：排程的声音立刻停止，你停止后 5 秒回来播完剩下的时段。如果你把排程自己的声音停掉，这个时段就不再播，下一个时段才会再开始。暂停超过 10 分钟视同停止，排程会接手。每段至少 5 分钟。UART 或蓝牙可用 `sched` 命令（见命令表）。

## 固件更新

盒子会自己从 GitHub 最新发行版本更新：**设置 > 固件更新**显示运行中的版本、分区与状态、闪存用量和存储卡剩余空间。按“检查有没有新版本”会问 GitHub；有新版就出现“更新到 …”，要先同意（约 5 MB、播放会停止、盒子会重新启动），之后显示下载进度和中止按钮。下载完会先核对 SHA-256 才切换；只有比当前新的版本才会写入（同版本和旧版本都不刷）。新版本启动后 30 秒内没有正常运行，会自动退回旧版。闪存有两个各 7.9 MB 的分区。旧的单分区盒子第一次要用 USB 刷一次新的分区表（用烧录页，Wi-Fi 和设置会保留），之后就能在线更新。没有网络时：把 `…-app.bin` 和它在 `SHA256SUMS` 的那一行放到卡上的 `_player/update/`，执行 `ota card yes`。

## 蓝牙连接闲置上限

蓝牙控制连接同一时间只能有一台手机。控制页面在你在场时（20 分钟内有操作，或正看着“播放中”页面）会发送心跳，20 分钟没有就自己断开；盒子端也会在 20 分钟没收到心跳时关闭连接（被收起或冻结的浏览器标签页不会发送心跳）。忘了断开的手机就不会挡住别人。
