# 硬件与第一次使用

[English](../en/setup.md) · [繁體中文](../zh-TW/setup.md) · **简体中文** · [返回 README](../../README.zh-CN.md)

## 硬件

不需要照片或特别的外壳，这些就够了：

- 一块 **ESP32-S31 开发板**，要有 **USB 主机口**（接 DAC）和 **UART 桥接口**（烧录与设置用）。16 MB flash、八线 PSRAM（`app/sdkconfig.defaults` 的设置）。
- 一个 **TF 卡座**：板上内置的，或自己焊的（自己焊的要用 SPI 模式，见下）。卡用 FAT32 或 exFAT。
- 选用：一个 **USB-C DAC 小尾巴**（UAC2）。测过的是 Synaptics CX31993；其他 UAC2 设备理论上可用，没有逐一测过。
  没有 DAC 时，可以播到蓝牙耳机或用 Auracast 广播。
- 选用：一颗 **WS2812** 单颗 RGB LED（默认 GPIO60，引脚与颜色顺序可在烧录页改）。没有 LED 也能用。

## 第一次使用

1. 到 [Releases](https://github.com/JokerCatz/NightStandNano/releases/latest) 下载 `NightStandNano-<版本>-full.bin`（一个文件就够；也可以下载另外三个文件，见烧录页说明）。
2. 用**桌面版 Chrome 或 Edge** 开[烧录页](https://jokercatz.github.io/NightStandNano/flash/)，板子的 UART 桥接口接电脑，选文件、烧录。烧录页默认保留板上设置（Wi-Fi、配对）。
   烧录页也能设置 TF 卡引脚与 LED 引脚（只能经 UART，不能经蓝牙）。
3. 用 Chrome 或 Edge（桌面或 Android）开[控制页](https://jokercatz.github.io/NightStandNano/)，按连接，选 `NightStand Nano`。
4. 设置 Wi-Fi（电台与校时用）：在控制页的“设置 › Wi-Fi”输入，或在卡上放 `_player/config/wifi.txt`（两行：`ssid=名稱`、`pass=密碼`）。
5. 把音乐放进 TF 卡（任何文件夹），插进盒子，在控制页的“音乐”页选文件夹播放。

不用烧录页时（会连设置区一起清掉）：

```
python -m esptool --chip esp32s31 -b 460800 --before default-reset --after hard-reset --no-stub write-flash --flash-mode dio --flash-size 16MB --flash-freq 80m 0x0 NightStandNano-<版本>-full.bin
```

每个 release 的说明文件有完整指令与 SHA-256。

## 更新

第一次用 USB 刷过之后，更新不用接线：开控制页，**设置 › 固件更新**，按“检查有没有新版本”，有新版就同意“更新”。盒子会自己从 GitHub 最新发行版本下载、核对 SHA-256、写到两个应用程序分区中空闲的那一个，然后重新启动；新版本 30 秒内没有正常运行会自动退回旧版。只有比当前新的版本才会写入。只有 bootloader 或分区表改动时，才需要再用 UART 刷。

## 卡片内容

你的音乐放在卡的最上层（任何文件夹）；盒子自己的东西都在 `_player/` 里（备份＝拷贝它），排法与 JukeDial 相同。

| 路径 | 内容 |
|---|---|
| `_player/config/wifi.txt` | Wi-Fi（两行 `ssid=…`、`pass=…`）。不要分享 |
| `_player/config/radio.txt` | 电台收藏，一行一台 `名稱\|網址` |
| `_player/sleep/library_nano.muk` | 场景包，Nano 版：用 `tools/make_nano_pack.py` 由 sleepmixer 的 `library.muk` 转出，全部音频文件都是 MP3 44.1 kHz，场景的每一层都能混音。有它就用它 |
| `_player/sleep/library.muk` | 场景包，sleepmixer 原版（不压缩的 zip，里面的 `default_scenes.json` 是场景清单）；采样率和第一层不同的层会被跳过。两个都没有就没有场景，噪音照常 |
| `_player/roms/ym2608_adpcm_rom.bin` | 选用：YM2608 节奏声部的 ROM（自备，本项目不提供） |
| `_player/logs/`、`_player/cardtest.txt` | 机器写的文件，可以删 |
| `_player/test/` | 开发测试数据（芯片乐收藏、`tools/hosttest` 产生的合成文件）；一般使用不需要 |

每次挂上卡片，盒子会在背景检查（约 20 ms，不读大文件）：缺少的 `_player/` 文件夹会自动补建；`wifi.txt`、`radio.txt`（格式 `名稱|http(s)://網址`，最多 40 台）、场景包（只看 zip 目录与 `default_scenes.json`）、YM2608 ROM（8192 字节）有问题时，LED 黄色脉动，控制页列出原因。

格式化（`cardfmt`）后会重建 `_player/`、`config/`、`logs/`、`sleep/` 这几个空文件夹。

## LED 灯号（默认 GPIO60，单颗 RGB）

- **颜色＝在做什么**：绿 播放到小尾巴／青 播放到蓝牙耳机／紫 手机串流进来／琥珀 暂停／蓝 待机。
- **动态＝怎么做**：恒亮 播放中／快速脉动 电台连接或缓冲／慢呼吸 睡眠计时进行中（最后 30 秒随声音淡出）／蓝色快闪 搜索蓝牙设备。
- **红灯每 4 秒闪几下＝缺什么**：1 没有输出／2 没有 TF 卡／3 电台连不上／4 安全模式／5 有卡但读不到（控制页可以格式化）。播放中有故障时只插一下短红光。
- **黄色脉动约 8 秒＝卡上内容有东西要修**：每次挂上卡片（开机、之后插卡、格式化后）会在背景做一次便宜的检查，不影响播放；问题列在控制页“设置 › 存储卡”与“最近的事件”，`st` 的 `cc` 是问题数。
- 亮度 `led 0-255`（0 关闭）；夜间模式会把亮度上限压低。

## 浏览器支持

| 功能 | 需要 | 可用的浏览器 |
|---|---|---|
| 控制页（Web Bluetooth） | `https://` 或 `localhost`，蓝牙 | 桌面与 Android 的 Chrome、Edge。**不支持 Safari、iOS 上的任何浏览器**（Firefox 也没有 Web Bluetooth） |
| 烧录页（Web Serial） | USB 串口 | 只有桌面版 Chromium 系（Chrome、Edge）。手机不行 |
