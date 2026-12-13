# NightStand Nano

[English](README.md) · [繁體中文](README.zh-TW.md) · **简体中文**

**[控制页](https://jokercatz.github.io/NightStandNano/)** · **[烧录页](https://jokercatz.github.io/NightStandNano/flash/)** · **[最新版](https://github.com/JokerCatz/NightStandNano/releases/latest)**

无屏幕的 ESP32-S31 音乐盒：TF 卡、网络电台或手机串流进来；USB-C DAC、蓝牙耳机（含 LDAC）或 Auracast 广播出去；用蓝牙从网页遥控；只有一颗状态 LED。
可以放在床头，也可以放在客厅或书桌；“NightStand”只是名字。控制页与烧录页都有英文、繁体中文、简体中文。

## 控制页面

| 连接（Web Bluetooth） | 播放中 | 电台收藏 | 环境音 | 设置 |
|---|---|---|---|---|
| <img src="docs/images/connect.jpg" width="180" alt="连接（Web Bluetooth）"> | <img src="docs/images/now-playing.jpg" width="180" alt="播放中"> | <img src="docs/images/radio.jpg" width="180" alt="电台收藏"> | <img src="docs/images/ambient.jpg" width="180" alt="环境音"> | <img src="docs/images/settings.jpg" width="180" alt="设置"> |

## 快速开始

1. 到 [Releases](https://github.com/JokerCatz/NightStandNano/releases/latest) 下载 `NightStandNano-<版本>-full.bin`。
2. 用**桌面版 Chrome 或 Edge** 开[烧录页](https://jokercatz.github.io/NightStandNano/flash/)，接上板子的 UART 桥接口，烧录。
3. 用 Chrome 或 Edge（桌面或 Android）开[控制页](https://jokercatz.github.io/NightStandNano/)，按连接，选 `NightStand Nano`。
4. 把音乐放在 TF 卡的最上层，插进盒子，在“音乐”页播放。

播放要有一个输出：USB-C DAC、蓝牙耳机或 Auracast，任一个都可以。

## 说明文档

| 文档 | 内容 |
|---|---|
| [硬件与第一次使用](docs/zh-CN/setup.md) | 需要的硬件、第一次设置、卡片内容、LED 灯号、浏览器支持 |
| [能做的](docs/zh-CN/features.md) | 来源、输出、播放、控制与其他功能 |
| [还没实测过](docs/zh-CN/limits.md) | 哪些部分还没在真实条件下验证 |
| [安全](docs/zh-CN/security.md) | 蓝牙控制开放的范围、Wi-Fi 密码、UART 专用指令 |
开发文档（设计、命令、需求、测量、移植）都是英文，索引在 [`docs/README.md`](docs/README.md)。

开发文档（`docs/requirements.md`、`commands.md`、`porting.md` …）以繁中为主。

## 状态

功能大致到位；最需要的是[还没实测过](docs/zh-CN/limits.md)那些项目的验证。版本与更新内容见 [Releases](https://github.com/JokerCatz/NightStandNano/releases)。

许可证 **LGPL-2.1-or-later**（`LICENSE`）；第三方组件见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)。
