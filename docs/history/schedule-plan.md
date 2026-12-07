# Scheduled sleep sound: plan (built in 0.3.1)

Status: built in 0.3.1 (firmware, `sched` command, page). Board tests with short windows are still to be done.
The box is a sleep aid, so a schedule can only start **white noise or a scene** (never music, a radio station or Bluetooth).

## 1. What the user sets

Like a repeating alarm. Up to **5 segments**; each one has

| field    | meaning |
|----------|---------|
| enabled  | on / off |
| days     | Mon..Sun check boxes (any mix, all seven is allowed). A segment belongs to the day it **starts** on |
| start    | HH:MM, 00:00..23:59 (the lowest and highest time of a day) |
| end      | HH:MM, the run stops at that minute; an end earlier than the start means "until the next morning" (22:30 -> 06:30). **At least 5 minutes** from start to end (the page refuses less) |
| source   | a noise colour, a scene of the pack, or "the last one used" |
| volume   | 0..100, or "keep the current one" |

Plus **up to 10 excluded ranges**: each one is a first and a last moment, `YYYY-MM-DD HH:MM` .. `YYYY-MM-DD HH:MM` (e.g. 12/2 ~ 12/6; may cross a month or a year).
The times default to **00:00** for the first and **23:59** for the last, which is a whole day (and 00:00 / 23:59 are the lowest and highest time of a day): a range from 12/2 to 12/6
with the defaults covers 12/2 00:00 to 12/6 24:00; with times it can be partial, e.g. 12/2 18:00 ~ 12/3 09:00. The last minute is included (23:59 reaches midnight). Nothing scheduled plays inside a range.
First moment must not be after the last one. Also a master switch, and a "skip today" shortcut that adds today 00:00 ~ 23:59.
Fade in 30 s at the start, fade out 30 s at the end (the existing sleep-timer fade). Segments do not touch night mode (that has its own daily schedule, `night auto`).

## 2. Rules

1. **Clock first.** Nothing fires until the clock is valid (NTP, or set by the page). The page says so ("clock not set, schedule paused"). The box has no RTC, so after a power cut it waits for Wi-Fi time.
2. **Time zone.** Every comparison uses local time from the box's POSIX zone (already stored in NVS, key `tz`, default `CST-8`, set by the page from the phone; `time tz <zone>` takes a full POSIX string with daylight-saving rules too). Day changes, weekdays and excluded ranges are all read with `localtime_r`, so the day boundary is the zone's midnight. A fixed offset (what the page sends) has no daylight saving: fine for Taiwan; in a DST region the page should send a rule string (open point, section 6).
3. **Active** = the local time is inside the window of an enabled segment whose start day is ticked, and the local time is in none of the excluded ranges (compared as one number, minutes since a fixed date, so a range with times and an overnight window work the same way; an overnight window is cut at the start of a range that begins in the night).
4. **The user always wins.** Whenever the user plays anything (music, radio, a noise or scene by hand, Bluetooth), a scheduled run **stops at once** (no fade, the user's playback starts), and a schedule that would start meanwhile stays out of the way.
5. **The schedule wakes the box again.** When the user's playback ends (stop, end of the folder) and a window is still open, the scheduled sound **fades in 5 seconds later**, for the rest of the window. Exception: if the user stops the playback **the schedule started**, that is a "no" for this window only; the next window (tomorrow, the next segment) starts as usual.
5b. **A long pause is a stop (added in 0.3.2).** If somebody else's playback has been paused for 10 minutes while a window is open, the schedule takes over as if it had been stopped.
6. **Minimum run: 5 minutes.** A start (or a restart after rule 5) happens only when at least 5 minutes of the window are left; otherwise this time is skipped. (So the fade in, 30 s, always fits before the end.)
7. **End:** at the end time (or when an excluded range begins, or the segment is disabled or deleted) a scheduled run fades out (30 s, ending at that moment) and stops.
8. Overlapping segments: the first one in the list wins.
9. A reboot loses no setting (NVS); a run in progress is picked up again by rule 5 once the clock is valid (and rule 6 holds).

## 3. Storage and memory

One NVS blob `sched`: 5 x (flags, day mask, start, end, source id, volume) + 10 x (first moment, last moment) + master switch, about 190 bytes; ranges that ended in the past are dropped by the box. The check runs once a second in a small task (a few KB of stack, no allocation). No effect on RAM headroom.

## 4. Interface

Commands (setters work over UART and BLE, like `night auto`):

```
sched                          -> sched on=1 clock=ok tz=CST-8 now=<local ISO> active=<segment|none> next=<local ISO or ->
                                  sched seg <i> on=<0|1> days=<MTWTFSS as 1/0> start=HH:MM end=HH:MM src=<noise:brown|scene:<id>|last> vol=<0..100|keep>   (5 lines)
                                  sched ex <YYYY-MM-DD> <HH:MM> <YYYY-MM-DD> <HH:MM>                       (0..10 lines: first and last moment)
sched on|off                   master switch
sched set <i> <days> <HH:MM> <HH:MM> <src> <vol> [on|off]     one segment
sched del <i>                  disable and clear a segment
sched ex add <date> [<HH:MM>] <date> [<HH:MM>] | ex del <first date> | skip      excluded ranges (times default to 00:00 and 23:59); skip = today 00:00~23:59; overlapping ranges are merged
```

Page: new `#/settings/schedule` ("Scheduled sound" / 定時播放 / 定时播放) in the Sound group of Settings, with the master switch, the clock / zone status line, five cards (switch, seven day chips, two time inputs, source select, volume), the excluded ranges (from and to, each a date and a time that defaults to 00:00 / 23:59; add, delete, skip today; shown as "12/2 ~ 12/6", with the times only when they are not the whole day) and "next start: Wed 22:30". Strings in three languages; demo box and tests as for the other pages.

## 5. Order of work

1. `schedule.c/h`: the pure window logic (is a time inside a segment, next start, excluded dates, day boundary and weekday for any zone) with a host test in `tools/hosttest/` (many cases: overnight, midnight, excluded range at the tail and across a month / year end, all days, Sunday wrap, zone with +/- offsets).
2. The runner task: rules 4-9 against the player (stop at once for a user playback, start 5 s after it ends with a fade in, `nsn_player_sleep` for the end, detecting who started the current playback), `sched` commands, NVS blob.
3. Board tests with a short window set a few minutes ahead (start, fade, user plays music in the middle and stops: back after 5 s, user stops the scheduled noise, less than 5 minutes left, end, excluded range with times, reboot inside a window).
4. The page, strings, demo, UI test.
5. Docs in three languages, `boxtest` cases, then a release (0.3.1; the first update to go over the air).

## 6. Open points

- Daylight saving: have the page send a POSIX rule string for zones that have one (needs the browser's rule, not just the current offset).
- A fade length per segment is not in the first version (fixed 30 s / 30 s).
- "Last one used" falls back to brown noise when nothing was used yet.
