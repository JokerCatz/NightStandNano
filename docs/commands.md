# Command Reference

The UART serial port (115200 baud, one command per line) and the BLE CMD characteristic use the same command table (`k_cmds` in `app/main/cmd.c`).
The web page and the app use exactly these commands; replies are lines of text. Commands marked "**UART only**" always reply `?` over BLE (the command dispatcher blocks them in one place, see `cmd.c`):
writing files, deleting files, changing pins, and tests that crash the device can only be done over a wired connection.

## BLE GATT

Service `7f2a0001-a1c4-4e53-9a31-6e73616e6f00` (advertised name `NightStand Nano`)

| Characteristic | UUID | Direction | Content |
|---|---|---|---|
| CMD | `7f2a0002-…` | Write | One line of text command |
| EVT | `7f2a0003-…` | Notify | Reply text, each line ending with `\n`, split according to the MTU |
| SPEC | `7f2a0004-…` | Notify / read | `[sequence number, 32, 32 bands 0..255]` (40 Hz–16 kHz, about one record every 33 ms) |

**Reply boundaries (framing)**: put `@<number> ` (1–999999) in front of a command, and the reply is sandwiched between the two lines `\x02<number>` and `\x03<number> <line count>`, for example
`@12 st` → `\x0212`, `{"st":…}`, `\x0312 1`. The web page and `tools/boxtest.py` always send it this way: the reply counts as complete only when the end line is seen (no guessing from "how long it has been quiet"),
a late line carries its own number and is not counted toward the next command, and a line count that does not match shows that a line was lost. A command without `@` (typed by hand on the serial port) is left unframed as before.
This is the same for UART and BLE; a BLE command is at most 400 bytes, and when it exceeds the MTU it is written in segments (prepared write).

BLE has no encryption: anyone in range can connect and control playback. This is a design trade-off (see "Security" in the README).

## Status

| Command | Description |
|---|---|
| `st` | One line of JSON: state (`st`: idle / playing / paused), card (`card`: ok / bad / none), format, sample rate, position, length, volume, track, sleep time remaining, CPU% of the two cores (`cpu`), play mode, underrun count (`und`), output, whether the DAC / Bluetooth / Wi-Fi are connected, free memory, song title, radio state, file name, whether there is a bookmark (`bm`), tags (`artist` / `album`), ReplayGain (`rg`), whether heavy effects are suspended (`fxshed`), gapless playback (`gapless`), volume limit (`vmax`), DAC limit (`dacmax`) |
| `status` | A one-line text of the playback state |
| `spec` | The current 32 bands (hexadecimal) |
| `ver` | `ver <version> idf=<IDF version> chip=esp32s31 built=<first 9 characters of the ELF SHA-256>`; builds are reproducible, so there is no date |
| `card` | One line: `card state=mounted\|unreadable\|none size= free= fs= name= serial= fmt=` |
| `time` | Clock state; `time set <seconds> [timezone]` (used by the web page to set the time; when NTP is already synchronized only the timezone is applied), `time tz <timezone>` (default CST-8) |

## Playback

| Command | Description |
|---|---|
| `play <path or folder>` | A file, a folder (continuous play), or a `.zip` (walked into like a folder; `<zip>/<item>` also works). The reply is `play: ESP_OK`, or `play: <esp error name>`; `.vgm` / `.vgz` are routed by `vgmgate.c` by looking at the header: chips that GME can play (SN76489, YM2612, YM2413) go to GME, YM2151 / YM2203 (single or dual chip) go to the FM backend (`components/fmvgm`), and `.s98` always goes to the FM backend; when a single file is refused, the reply is `play: ESP_ERR_NOT_SUPPORTED unsupported chip YM2608, OKIM6295` (it uses chips nobody can play), `… unsupported chip SN76489 + YM2151 (mixed)` (GME chips and FM chips mixed in one file; one file can only be played by one backend), or `… file too large (N MB, M MB free)` (after expansion the file is larger than the biggest block PSRAM can give, with a limit of 24 MB at most; .vgz is expanded in place), or `… too heavy for Bluetooth AAC` (this chip set is known to be too heavy with the current output and core allocation; a lighter output will play it). A file in a folder, playlist or zip that cannot be opened or is refused is skipped, and `events` gets an extra line `skip <file name>: chip YM2151`, `skip <file name>: too heavy for Bluetooth AAC` (or GME's reason); if the FM chip's generation cannot keep up partway through (see `dbg fm`), the same kind of line is written, and then it moves on to the next track |
| `stop`, `pause`, `resume` | In standby, `resume` continues from the bookmark (the position where it last stopped); with no bookmark (a fresh card or box) it sets the play mode to shuffle and plays the whole card (`resumed: shuffling the whole card`). The same is what the Play key of a headset or the BOOT key does when idle |
| `next`, `prev` | For multi-track files (chip music), first changes track within the file |
| `vol [0-100]` | Volume of the current output (each kind of output remembers its own); never exceeds `vollimit` |
| `vollimit [0-100]` | Volume limit, default 100; no path ever exceeds it |
| `mode folder\|shuffle\|one\|once` | Loop the folder, shuffle, repeat one track, stop after playing |
| `gapless [on\|off]` | Gapless playback (when the sample rate and output are the same), default on |
| `partial [on\|off]` | Partial playback (default on, NVS `partial`, available over both UART and BLE): when a chip file needs a **sample-based chip** nobody can play (Sega PCM, K053260, QSound …) while its other chips can be played, it is played without the sample chip and a line `partial <file name>: missing <chip>` is written to `events`; when off, it is refused as before. If the chip responsible for the melody is missing, it is always refused (the rule table is in `vgmgate.c`). Takes effect from the next file |
| `expfmt [on\|off]` | "Experimental" tracker / AdLib formats (a2m a2t d00 sa2 …, see `pc_chipseq.c`): default on, takes effect from the next file |
| `rg [off\|track\|album]` | Apply ReplayGain according to the tags; takes effect from the next track |
| `ls [path]` | List a folder (default `/sdcard`); folders and `.zip` files end with `/` |
| `lrc` | Send the `.lrc` with the same name as the playing track as base64 lines (`lrc begin <bytes>`, `lrc+ <base64>`…, `lrc end`; `lrc none` if there is none); the web page parses it and syncs it to the playback time |
| `autoplay 0\|1` | Whether to continue the previous source after boot |
| `timer <minutes>` | Sleep timer (0 cancels), fades out over the last 30 seconds |

## Sources

| Command | Description |
|---|---|
| `radio <URL>` | Play an internet radio station (http / https; MP3 / AAC / Ogg; HLS `.m3u8` with TS / AAC, packed AAC / MP3 segments; fMP4, AC-3 and encryption are refused and the reason is shown in `rstate`. When the URL is dead (404 / 410 → `station not found`) or refused (400 / 401 / 403 / 451 → `access denied`), it does not retry, and stops only after every backup URL in the favorite does the same; transient errors such as being unable to connect or 5xx are retried indefinitely. An https redirect to http is followed (one line in the log)) |
| `radio` or `radio list` | List the favorites in `/sdcard/_player/config/radio.txt` |
| `radio <N>` | Play the Nth favorite |
| `radio mv <from> <to>`, `radio sort` | Reorder the favourites (1-based; the others shift; `radio sort` = by name, ASCII case-folded, other characters by their bytes, equal names keep their order). Replies `radio mv: ok` / `radio sort: ok`, or `refused` / `cannot write the card`. The numbers used by `radio <N>` follow the new order. Same limits as add / del (BLE may use it: it only reorders `radio.txt`) |
| `radio add <name>\|<URL>`, `radio del <N>` | Edit the favorites. **This is the only path by which BLE can change a file on the card**: a fixed file `radio.txt`, only http(s) URLs accepted, with limits on length and count |
| `noise [color]` | White noise: white pink brown blue violet grey green velvet |
| `sys` | Host status, one line of JSON (read-only, available over BLE; polled every 5 seconds while the "Diagnostics" page of the control page is open): `ver` `up` (seconds) `reset` (reason for the last restart: poweron sw panic int_wdt task_wdt wdt brownout …) `safe`, `imem` `imin` `ibig` (internal RAM free / lowest since boot / largest block), `pfree` `ptot` (PSRAM), `app` `apart` (firmware image / partition bytes), `nvs:[used,total]`, `dac` (`{name,vid,pid,rmin,rmax,bits,ch}` or null), `btmode`, `bt` (`{addr,codec,rate,stream}` or null), `phone`, `cast` |
| `sched` | Scheduled white-noise playback (`docs/history/schedule-plan.md`). `sched` → one status line (`on` `clock` `tz` `now` `active` `owner` `next`), then one line per segment `sched seg <1..5> on days=<Monday to Sunday, 7 digits of 0/1> start end src vol`, then one line per exclusion range `sched ex <from> <to>`. `sched on\|off`; `sched set <i> <days> <HH:MM> <HH:MM> <noise:color\|scene:N\|last> <volume\|keep> [on\|off]` (each segment at least 5 minutes); `sched del <i>`; `sched ex add <YYYY-MM-DD> [HH:MM] <YYYY-MM-DD> [HH:MM]` (times default to 00:00 and 23:59), `sched ex del <YYYY-MM-DD> [HH:MM]`, `sched skip` (the whole of today). It does nothing until the clock has been set. |
| `lib` | The music library index (`design.md` "Music library"). `lib` → `lib state=<none\|scanning\|ready> tracks= folders= done= gen= skipped=`; `lib scan` (rebuild the index in the background); `lib ls [<offset> <limit>] [<path>]` → a header `lib ls own= dirs= total= offset= shown=`, one `lib d<TAB><songs below><TAB><name>` per sub-folder, one track line per own song; `lib find <word> [<word>...]` (every word must appear in the title, artist, album or file name; 50 results at most) → `lib find n=<all matches> shown=<listed>` and track lines. A track line is `lib t<TAB><index><TAB><file><TAB><title><TAB><artist><TAB><album><TAB><path>`. `play <folder>` plays everything in that folder and below when it is in the index. |
| `hb` | Heartbeat of the control page: it sends this every 30 s while somebody is present (acting, or watching the now-playing page). Answers `hb ok`. Once a BLE connection has sent its first `hb`, only heartbeats keep it alive: the box closes it after 20 minutes without one. A client that never sends `hb` is closed after 20 minutes without any command. |
| `reboot` | Restart the box (frees every allocation). Over the wired console `reboot`; over Bluetooth `reboot yes` (the web page's confirmation; a stray line cannot restart it). The reply is `reboot: restarting`; the link drops and the web page reconnects by itself. |
| `ota` | Firmware update (web page: Settings > Firmware update). `ota` → `ota slot=<ota_0\|ota_1> state=<valid\|pending\|new\|invalid\|aborted\|undefined> other=<the other slot> other_ver=<version or _> latest=<latest version or _> avail=<0\|1> job=<idle\|check\|download\|write\|verify\|reboot\|done\|fail> done= total= pct= kbps= err=<reason or _>`; `ota check` (asks GitHub for the latest release version, changes nothing; if Wi-Fi is off it is started first, and the check waits up to 20 s for the connection and 15 s for the clock, since the box has no RTC and the HTTPS check needs the date; the errors are `no_wifi`, `no_wifi_credentials`, `clock_not_set`, `release_not_reachable`), `ota get yes` (downloads, checks the SHA-256, writes to the other partition, and restarts; only a version newer than the current one is written: the same version and older versions are never flashed), `ota card yes [file name]` (update from `/sdcard/_player/update/`, which needs a `SHA256SUMS`), `ota cancel`. Nothing starts without `yes`. If the new image is not marked as good within 30 seconds after boot, it rolls back to the old version. |
| `cardcheck`, `cardcheck run` | Card content check (runs automatically in the background after every card mount): `cardcheck state running\|done\|none problems=N`, followed by one line per problem `cardcheck problem <kind> <description>` (kinds: dir wifi radio scenes rom); `run` checks again. Read-only, available over BLE. `cc` in `st` = number of problems (-1 = not checked yet) |
| `scene`, `scene <N>` | List / play scenes (a loop mix of up to 3 layers of ambient sound), from the scene pack in `/sdcard/_player/sleep/` on the card (`library_nano.muk` is used if present, otherwise `library.muk`); when listing, each line is `N English name\|Traditional Chinese name` (only the English name when there is no Chinese name) |

## Output and Bluetooth

| Command | Description |
|---|---|
| `out auto\|dac\|bt\|cast` | Choose the output: automatic, USB DAC, Bluetooth headset, Auracast broadcast. `out bt` switches to headphone mode; `out cast` is mutually exclusive with the Bluetooth headset, and the first time LE Audio is started the BLE control link drops for about 0.3 seconds (the web page reconnects automatically), and it is released only after a reboot |
| `cast` | Auracast broadcast state |
| `bt` | Bluetooth state |
| `bt mode speaker\|headphones` | A2DP role: receive (phone → box) or transmit (box → headset); only one at a time |
| `bt pair [seconds]` | Open a pairing window (default 120 seconds) |
| `bt scan`, `bt list` | Search for and list nearby devices |
| `bt conn <MAC>`, `bt disc`, `bt pause`, `bt unpair` | Connect, disconnect, pause the stream, forget all pairings |
| `bt tone`, `bt ldactest` | Tests: a 1 kHz tone sent to the headset; an offline LDAC encoding test |
| `dacmax [auto\|<Hz>]` | Sample rate limit of the USB DAC (48000 / 96000 / 192000 / 384000, `96k` also works); tracks above it are downsampled |
| `ratetest [status\|cancel]` | Test the sample rates the DAC advertises one by one; the result is stored in NVS by USB identifier |
| `keys` | Show the inline-remote key settings and the last detected gesture; `keys preset 1\|2\|3` (preset sets for one-button, two-button and three-button headsets); `keys set <c\|p\|m\|b> <1\|2\|3\|h> <none\|play\|next\|prev\|vol+\|vol-\|stop>` (key × gesture → action). `b` is the board's own BOOT key (GPIO from `hw btn`): 1 click play / pause, 2 next, 3 prev, hold stop by default; `keys preset` does not change it. A stop during a scheduled sound ends only that run of the schedule (it is not restarted), the next segment or day still starts |

## Sleep and night

| Command | Description |
|---|---|
| `bedtime [minutes]` | Night mode + sleep timer (default 30 minutes) |
| `wake` | End night mode |
| `night on\|off\|auto HH:MM HH:MM\|auto off` | Night mode and the daily time window |
| `led <brightness 0-255>` | LED brightness (0 turns it off; night mode lowers the upper limit) |
| `led <R> <G> <B>` | Test a color for 3 seconds |

## Audio effects

| Command | Description |
|---|---|
| `fx params` | List the effects and parameters (the web page builds its panel automatically from this) |
| `fx state`, `fx on <name> 0\|1`, `fx set <name> <parameter> <value>`, `fx off` | Read state, switch on/off, set a parameter, turn everything off |
| `fx import <file name>`, `fx export` | Import / export the effect settings |
| `fxs` | List the effect setting files on the card |

With LDAC or Auracast, heavy effects are suspended automatically; if core 1 is overloaded continuously for 2 seconds they are also suspended (`fxshed` in `st`).

## Wi-Fi

| Command | Description |
|---|---|
| `wifi` | State and source: `wifi <state> ip= rssi= time= src=nvs\|card\|none ssid="…"`; state is connected / connecting / wrong password / not found / off / no credentials. `wifi` also prints `wifi policy auto=<minutes, 0 = never> asleep=<0\|1>`; `wifi auto off\|on\|<1-240>` sets how many idle minutes switch Wi-Fi off by itself (default 5; `on` = the default). Wi-Fi comes back by itself for an HTTP stream, an update, `wifi on` or `wifi set`, and when the clock was never set (every 10 min) or the last network time sync is over 7 days old. |
| `wifi on`, `wifi off` | Switch on / off |
| `wifi set <name>\|<password>` | Save to NVS and reconnect immediately (split at the first `\|`; the password may contain `\|`). The password cannot be read back and does not go into the log; when set over BLE, **the password is sent in plain text** |
| `wifi forget` | Forget the NVS settings and fall back to `wifi.txt` on the card (if any) |
| `wifi scan` | Scan, at most 20, strongest to weakest: `wifi ap <rssi> open\|secured "<name>"` |

Settings made through the web page take priority over `/sdcard/_player/config/wifi.txt` on the card (format: `ssid=` / `pass=`, one line each).

## Memory card

| Command | Description |
|---|---|
| `cardtest`, `cardtest raw\|file`, `cardtest cancel` | Speed test (raw read / file write with read-back verification), with a verdict on whether each audio format is fast enough; apart from one temporary file it does not change data on the card |
| `cardfmt` | Formatting is offered **only** when the card responds but mounting the file system fails: three steps, two different confirmation codes (each within 30 seconds). A readable card is always refused |
| `cardfmt <code>`, `cardfmt status`, `cardfmt cancel` | Confirmation flow |
| `cardfmt selftest`, `cardfmt sim on\|off` | **UART only**: a formatting test on a RAM disk / pretend the card is broken |

## Hardware settings (pins)

`hw` and `sdpins`: reading is available to everyone; **all settings are UART only** (with arguments over BLE they always reply `?`), and take effect after a reboot. For details and the reply format see `docs/porting.md`.

| Command | Description |
|---|---|
| `hw` | Read the current settings and the pending changes |
| `hw sd <clk> <cmd> <d0> <d1> <d2> <d3> <width>` | TF card SDMMC pins (when `width` is 1, fill `d1`–`d3` with `-1`) |
| `hw sd spi <clk> <mosi> <miso> <cs>` | TF card SPI mode (for a self-soldered socket) |
| `hw led <gpio> [rgb\|grb\|brg\|rbg\|gbr\|bgr]`, `hw led off` | GPIO and color order of the status LED |
| `hw reset` | Everything back to defaults |
| `sdpins [...]` | Legacy command, same rules as `hw sd` |

## UART only

| Command | Description |
|---|---|
| `reboot` | Restart |
| `putx! <path> <hex>`, `putx <path> <hex>` | Write a file (`!` writes from the beginning, otherwise appends); the content is not echoed and does not go into the log. `tools/put_file.py` uses it to push files onto the card |
| `mkdir <path>`, `rm <path>` | Create a folder, delete a file |
| `mkwav <path> [sample rate]` | Generate a 5-second test WAV |
| `crash` | Crash on purpose (to test the crash record and safe mode) |
| `memwatch [seconds]` | Record the lowest point of free internal memory during this period (1–60 seconds) |
| `keys sim <c\|p\|m> <1\|2\|3\|h>` | Simulate a gesture of the inline-remote keys |
| `dbg …` | For testing: `dbg oc arm\|off\|show` (output check), `dbg vol [forget bt\|cast]`, `dbg ramp`, `dbg looplen <ms>`, `dbg scene …`, `dbg trim on\|off`, `dbg rt <rate> ok\|bad\|untested`, `dbg opendelay <ms>`, `dbg xfade <ms>`, `dbg spare 0\|1`, `dbg hlsreuse 0\|1` (whether HLS reuses the connection), `dbg conns` (how many connections have been opened), `dbg fm …` (FM backend, see below)|
| Setting with `hw sd\|led\|reset`, `sdpins` | See above |
| `cardfmt selftest`, `cardfmt sim` | See above |

An unrecognized command replies `?`; a command that needs an argument but gets none, or should have none but gets one, also replies `?`.

## `dbg fm` (UART only; FM backend `components/fmvgm`: VGM and S98 for YM2151 YM2203 YM2608 YM2610/B YM2612 AY8910 SN76489 OKIM6295)

Stage 2: `dbg fm core auto` (default) = for every file and every output, the load table in `fmglue.c` resolves the "chip → core" assignment (everything on core 0 if possible, otherwise the split with the lowest peak, one worker on each of the two cores); `dbg fm plan <digits>` forces an assignment (one digit per chip, in header order, 0 = in the decode task, 1 = core 0, 2 = core 1; `plan auto` clears it); `dbg fm stat` additionally lists the placement and busy microseconds of each lane. The YM2608 rhythm ROM (optional): `/sdcard/_player/roms/ym2608_adpcm_rom.bin` (8192 bytes); when it is missing the rhythm part is silent, and `events` gets one line per play session `rhythm silent: ym2608_adpcm_rom.bin missing`.
| Command | Description |
|---|---|
| `dbg fm core 0\|1\|inline` | Where chip synthesis runs: the resident worker on core 0, the worker on core 1, or directly inside `render()` of the decode task (default `inline`, decided after measurement according to the comments in `fmglue.c`). It can be changed during playback and takes effect on the next block |
| `dbg fm prio N` | Worker priority (default 1: lower than every task that has work to do, using only CPU nobody else wants) |
| `dbg fm taps N`, `dbg fm ring MS`, `dbg fm loops N` | Resampler length (default 24), producer ring buffer depth (default 340 ms), number of loops (default 2, then an 8-second fade-out); takes effect from the next file |
| `dbg fm rate auto\|native\|<Hz>` | Sample rate the backend hands to the player: `auto` = the sample rate of the output (the player no longer resamples); `native` = the chip's native rate (converted by the player's pc_rsq, used to measure the old approach); takes effect from the next file |
| `dbg fm thr <window ms> <threshold ms>` | Overload rule: if the silence inserted within the window exceeds the threshold, this track is stopped and the next one is played (default 6000 / 600; threshold 0 = no check) |
| `dbg fm check 0\|1` | Switch for the static pre-check (which chip sets are too heavy), default 1 |
| `dbg fm sum on\|off`, `dbg fm stat` | Integer checksum (sum of the chip's raw output, output hash); statistics of the current or most recent track (lowest water mark of the producer ring buffer, inserted silence, production cost per second of audio, skip count) |
| `dbg fm bench <path> [seconds] [core] [priority]` | Run only the producer (chip + resampler) with no sound output, and print the cost per second of audio and the checksum (bit-for-bit identical to the PC's `test_fmvgm bench`) |
