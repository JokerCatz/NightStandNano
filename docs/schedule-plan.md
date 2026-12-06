# Scheduled sleep sound: plan (not built yet)

Status: plan, 2026-12-07. Nothing in the firmware or the page has changed.
The box is a sleep aid, so a schedule can only start **white noise or a scene** (never music, a radio station or Bluetooth).

## 1. What the user sets

Like a repeating alarm. Up to **5 segments**; each one has

| field    | meaning |
|----------|---------|
| enabled  | on / off |
| days     | Mon..Sun check boxes (any mix, all seven is allowed). A segment belongs to the day it **starts** on |
| start    | HH:MM |
| end      | HH:MM; an end earlier than the start means "until the next morning" (22:30 -> 06:30) |
| source   | a noise colour, a scene of the pack, or "the last one used" |
| volume   | 0..100, or "keep the current one" |

Plus **up to 10 excluded ranges**: each one is a first and a last date (`YYYY-MM-DD` .. `YYYY-MM-DD`, both included; one day = the same date twice; may cross a month or a year, e.g. 12/2 ~ 12/6).
A range covers whole local days: nothing scheduled plays at any moment of those calendar days, 00:00-24:00. Also a master switch, and a "skip today" shortcut that adds today as a one-day range.
Fade in 30 s at the start, fade out 30 s at the end (the existing sleep-timer fade). Segments do not touch night mode (that has its own daily schedule, `night auto`).

## 2. Rules

1. **Clock first.** Nothing fires until the clock is valid (NTP, or set by the page). The page says so ("clock not set, schedule paused"). The box has no RTC, so after a power cut it waits for Wi-Fi time.
2. **Time zone.** Every comparison uses local time from the box's POSIX zone (already stored in NVS, key `tz`, default `CST-8`, set by the page from the phone; `time tz <zone>` takes a full POSIX string with daylight-saving rules too). Day changes, weekdays and excluded ranges are all read with `localtime_r`, so the day boundary is the zone's midnight. A fixed offset (what the page sends) has no daylight saving: fine for Taiwan; in a DST region the page should send a rule string (open point, section 6).
3. **Active** = the local time is inside the window of an enabled segment whose start day is ticked, and today's local date is in none of the excluded ranges (so an overnight window is cut at midnight when the next day is inside a range).
4. **A scheduled start only happens when the box is idle**, or already playing noise / a scene that the schedule started. If the user is playing anything (music, radio, noise by hand, Bluetooth), the schedule stays out of the way.
5. **The schedule can still wake the box later.** If the user's playback ends (stop, end of folder) while a window is still open, the schedule starts then, for the rest of the window (fade in again). Stopping a playback the **schedule** started suppresses this window only: the next window (tomorrow, the next segment) starts as usual. Playing something else by hand during a scheduled run hands the box over to the user.
6. **End:** at the end time (or when the window becomes excluded or the segment is disabled or deleted) a scheduled run fades out and stops. A run the user took over is left alone.
7. Overlapping segments: the first one in the list wins.
8. A reboot loses no setting (NVS); a run in progress is picked up again by rule 5 once the clock is valid.

## 3. Storage and memory

One NVS blob `sched`: 5 x (flags, day mask, start, end, source id, volume) + 10 x (first date, last date) + master switch, about 170 bytes; past ranges (last date before today) are dropped by the box. The check runs once a second in a small task (a few KB of stack, no allocation). No effect on RAM headroom.

## 4. Interface

Commands (setters work over UART and BLE, like `night auto`):

```
sched                          -> sched on=1 clock=ok tz=CST-8 now=<local ISO> active=<segment|none> next=<local ISO or ->
                                  sched seg <i> on=<0|1> days=<MTWTFSS as 1/0> start=HH:MM end=HH:MM src=<noise:brown|scene:<id>|last> vol=<0..100|keep>   (5 lines)
                                  sched ex <YYYY-MM-DD> <YYYY-MM-DD>                                      (0..10 lines: first and last day)
sched on|off                   master switch
sched set <i> <days> <HH:MM> <HH:MM> <src> <vol> [on|off]     one segment
sched del <i>                  disable and clear a segment
sched ex add <first> [<last>] | ex del <first> | skip      excluded ranges (last defaults to first); skip = add today; an overlapping range is merged
```

Page: new `#/settings/schedule` ("Scheduled sound" / 定時播放 / 定时播放) in the Sound group of Settings, with the master switch, the clock / zone status line, five cards (switch, seven day chips, two time inputs, source select, volume), the excluded ranges (two date inputs: from and to, add, delete, skip today; shown as "12/2 ~ 12/6") and "next start: Wed 22:30". Strings in three languages; demo box and tests as for the other pages.

## 5. Order of work

1. `schedule.c/h`: the pure window logic (is a time inside a segment, next start, excluded dates, day boundary and weekday for any zone) with a host test in `tools/hosttest/` (many cases: overnight, midnight, excluded range at the tail and across a month / year end, all days, Sunday wrap, zone with +/- offsets).
2. The runner task: rules 4-7 against the player (start with fade in, `nsn_player_sleep` for the end, take-over detection), `sched` commands, NVS blob.
3. Board tests with a short window set a few minutes ahead (start, fade, user stop, user play, end, excluded range, reboot inside a window).
4. The page, strings, demo, UI test.
5. Docs in three languages, `boxtest` cases, then a release (0.3.1; the first update to go over the air).

## 6. Open points

- Daylight saving: have the page send a POSIX rule string for zones that have one (needs the browser's rule, not just the current offset).
- A fade length per segment is not in the first version (fixed 30 s / 30 s).
- "Last one used" falls back to brown noise when nothing was used yet.
