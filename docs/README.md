# Documentation index

## For users (English, Traditional Chinese, Simplified Chinese)

Each folder has the same five documents: `setup`, `features`, `limits`, `security`, `building`.

- [`en/`](en/setup.md) English
- [`zh-TW/`](zh-TW/setup.md) 繁體中文
- [`zh-CN/`](zh-CN/setup.md) 简体中文

## For developers (English)

| document | what is in it |
|---|---|
| [`design.md`](design.md) | How the firmware is put together and why: audio path, control, Bluetooth, memory, CPU, settings, volume, HLS, FM chips. Start here |
| [`commands.md`](commands.md) | The command reference (UART console and BLE) |
| [`requirements.md`](requirements.md) | Requirements and their status (done / partial / not done) |
| [`measurements.md`](measurements.md) | Measured numbers: RAM, CPU, latency, DAC tests |
| [`porting.md`](porting.md) | Porting the firmware to another board |
| [`exfat.md`](exfat.md) | The patched FatFs copy for exFAT |
| [`backlog.md`](backlog.md) | Candidate features not built yet, with cost and risk |
| [`ideas.md`](ideas.md) | Ideas that were weighed and not taken up |
| [`research/`](research/) | Background research: the FM-chip emulator survey, the Waveshare board notes |
| [`licenses/`](licenses/) | Licence texts of the bundled components (see also `../THIRD_PARTY_NOTICES.md`) |

## History

| document | what is in it |
|---|---|
| [`history/bringup-log.md`](history/bringup-log.md) | The dated notes of the first days (what was tried and failed). Some statuses are out of date |
| [`history/ota-plan.md`](history/ota-plan.md) | The plan for over-the-air updates (built in 0.3.0) |
| [`history/schedule-plan.md`](history/schedule-plan.md) | The plan for the scheduled sleep sound (built in 0.3.1) |
| [`changes/`](changes/) | The release notes of each version (English, 繁體中文, 简体中文) |
