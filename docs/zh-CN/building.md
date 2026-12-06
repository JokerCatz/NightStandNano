# 从源代码构建

[English](../en/building.md) · [繁體中文](../zh-TW/building.md) · **简体中文** · [返回 README](../../README.zh-CN.md)

需要 ESP-IDF **v6.1（preview）**，目标 `esp32s31`，以及 git、Python 3、bash。完全在本 repo 内置置，没有同层的相依 checkout。

```
source ~/.espressif/tools/activate_idf_v6.1.sh      # 或你安裝 IDF v6.1 的 export 腳本
cd app
idf.py --preview set-target esp32s31
idf.py --preview build
idf.py --preview -p <序列埠> flash
```

- 构建时会自动运行两个产生器：`tools/fatfs_exfat/make_fatfs.sh`（打开 exFAT 的 FatFs 副本，`.local/fatfs_exfat`）与 `tools/bt_ldac/make_bt.sh`（打过补丁的 Bluedroid，LDAC 端点，`.local/bt_ldac`，约 100 MB，不进版控）。IDF 升级后补丁对不上会直接让设置阶段失败。
- 组件管理员会下载 `espressif/usb`、`espressif/led_strip`、`espressif/esp_audio_codec`、`espressif/cjson`（版本锁在 `app/dependencies.lock`）。
- 构建可重现（`CONFIG_APP_REPRODUCIBLE_BUILD`，源代码路径以 `/NSN` 取代）：相同源代码、相同 IDF、相同 `-DPROJECT_VER`，得到相同的 `.bin`。版本字符串：`-DPROJECT_VER`，否则 `git describe --tags --dirty`，否则 `version.txt`＋commit。
- 网页：`cd web && npm ci && npm run build && npm test && npm run check`，烧录页同理（`cd flash`）。`dist/` 是提交进 git 的构建结果，GitHub Pages 直接发布它。细节见 `web/README.md`、`flash/README.md`。
- 测试板辅助脚本：`NSN_PORT=/dev/ttyUSB0 tools/board.sh flash`、`tools/board.sh log 8 "st"`（重开机、送指令、读 8 秒输出）。没有设 `NSN_PORT` 时，只有一个串行设备才会自动使用，否则停下来要你指定。
- 盒子测试：`.local/venv/bin/python tools/boxtest.py [--setup]` 用同一份检查先走 UART、再走 BLE（协议、状态指令、操作、卡上每种格式一个文件、场景、白噪音、电台），并比对两边的回复。`--setup` 会先把小的格式样本写到 `/sdcard/_player/test/formats/`。需要 pyserial 与 bleak，手机的蓝牙要先关。报告在 `.local/boxtest/`。
- 网页测试：`cd web && npm run ui` 用无头 Chrome 对 `?demo` 假盒子把网页点一遍；`npm run ui:uart`／`npm run ui:ble` 对真盒子做同样的事（音乐文件夹、文件、暂停、睡眠计时、电台收藏与搜索加星号、场景、白噪音、每个设置页），以盒子自己的状态为准。
- 发布：`tools/release.py <版本>`（要干净的工作目录与指在 HEAD 的 tag `v<版本>`；`--dry-run` 不需要）会做干净构建、合并镜像、SHA256SUMS、发布说明（三种语言；“更新内容”取自 `docs/changes/<版本>.md`）、网页检查、组出 Pages 网站并做隐私扫描，输出在 `release/`。
  `tools/publish_pages.sh` 与 `tools/publish_release.sh <版本>` 负责推送（都有 `--dry-run`）。

## 文件地图

| 路径 | 内容 |
|---|---|
| `app/` | 固件（ESP-IDF 项目；`main/` 是 Nano 自己的程序，`partitions.csv`、`sdkconfig.defaults`） |
| `components/` | 解码器与 `player_core`（从 JukeDial 拷贝并精简，来源与许可证见 `components/ORIGIN.md`） |
| `web/` | 控制页（Web Bluetooth），构建到 `web/dist/` |
| `flash/` | 烧录页与硬件设置页（Web Serial），构建到 `flash/dist/` |
| `tools/` | 测试板脚本、BLE 测试程序、`release.py`、`publish_*.sh`、修补 IDF 的产生器（`bt_ldac`、`fatfs_exfat`） |
| `docs/` | 使用说明（`en/`、`zh-TW/`、`zh-CN/`）、各版更新内容（`changes/`）、设计与开发记录 |
| `LICENSE`、`THIRD_PARTY_NOTICES.md`、`docs/licenses/` | 许可证 |

## 开发文档

都是英文，索引在 [`docs/README.md`](../README.md)：

- [`docs/design.md`](../design.md)：设计与架构（音频路径、控制、蓝牙、内存、音量，以及背后的决定）。
- [`docs/commands.md`](../commands.md)：UART／BLE 命令参考（哪些只有 UART）。
- [`docs/porting.md`](../porting.md)：换板子：TF 卡引脚、LED、扩展点。
- [`docs/measurements.md`](../measurements.md)：CPU、内存、泄漏的测量。
- [`docs/requirements.md`](../requirements.md)：需求表与逐项状态。
- [`docs/exfat.md`](../exfat.md)、[`docs/ideas.md`](../ideas.md)、[`docs/backlog.md`](../backlog.md)：exFAT 做法、没采用的点子、候选功能清单。
- [`docs/history/`](../history/)：开发初期的日志，以及 OTA 更新和定时播放的规划。

## 来源与许可证

- 许可证：**LGPL-2.1-or-later**（见 `LICENSE`）。每个自己写的源文件开头有 `SPDX-License-Identifier`。
- `components/` 的解码器与 `player_core` 是 2026-11-25 从作者的另一个项目 [JukeDial](https://github.com/JokerCatz/JukeDial)（commit `6fdce40`）拷贝来并精简的，之后各自维护。控制页的可视化与电台搜索来自 [tunetap](https://github.com/JokerCatz/tunetap)。
- 内含与下载的第三方组件及其许可证（包含 LDAC 的认证提示、`esp_audio_codec` 的许可条款）：[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)。**场景素材库不在 repo 里。**
