/* SPDX-License-Identifier: LGPL-2.1-or-later */
/* Scheduled sleep sound: the pure time logic (no clock, no player, no ESP-IDF), so a host test covers it (tools/hosttest/sched_test.c).
 * Times are LOCAL minute numbers: minutes since 1970-01-01 00:00 local time (the caller turns the clock into local fields with the box's zone).
 * A segment belongs to the day it starts on; an end that is earlier than the start runs into the next morning. docs/history/schedule-plan.md. */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#define SCH_SEGS 5
#define SCH_EX 10
#define SCH_MIN_RUN 5            /* minutes: a run shorter than this is skipped */

typedef struct { uint8_t on; uint8_t days; uint16_t start, end; char src[16]; int8_t vol; } sch_seg_t;   /* days: bit0 = Monday .. bit6 = Sunday; start/end: minute of the day; vol -1 = keep */
typedef struct { int32_t from, to; } sch_ex_t;                                                      /* local minute numbers, both included; to < from = unused slot */

static inline int32_t sch_floor_div(int32_t a, int32_t b) { int32_t q = a / b; return (a % b != 0 && ((a < 0) != (b < 0))) ? q - 1 : q; }

/* days since 1970-01-01 of a civil date (proleptic Gregorian) */
static inline int32_t sch_days(int y, int m, int d)
{
    y -= m <= 2;
    int32_t era = sch_floor_div(y, 400), yoe = y - era * 400;
    int32_t doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + doe - 719468;
}
static inline int32_t sch_minute(int y, int m, int d, int h, int mi) { return sch_days(y, m, d) * 1440 + h * 60 + mi; }
static inline int32_t sch_day_of(int32_t minute) { return sch_floor_div(minute, 1440); }
static inline int sch_min_of_day(int32_t minute) { return (int)(minute - sch_day_of(minute) * 1440); }
/* 0 = Monday .. 6 = Sunday (1970-01-01 was a Thursday) */
static inline int sch_weekday(int32_t day) { int w = (int)((day + 3) % 7); return w < 0 ? w + 7 : w; }
/* the civil date of a day number */
static inline void sch_civil(int32_t z, int *y, int *m, int *d)
{
    z += 719468;
    int32_t era = sch_floor_div(z, 146097), doe = z - era * 146097;
    int32_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365, yy = yoe + era * 400, doy = doe - (365 * yoe + yoe / 4 - yoe / 100), mp = (5 * doy + 2) / 153;
    *d = doy - (153 * mp + 2) / 5 + 1; *m = mp + (mp < 10 ? 3 : -9); *y = (int)(yy + (*m <= 2));
}

/* length of a segment in minutes (end before start = into the next morning); 0 when start == end */
static inline int sch_seg_len(int start, int end) { return end > start ? end - start : end < start ? end + 1440 - start : 0; }
static inline bool sch_seg_valid(const sch_seg_t *s) { return s->start < 1440 && s->end < 1440 && sch_seg_len(s->start, s->end) >= SCH_MIN_RUN && (s->days & 0x7f); }

static inline bool sch_excluded(const sch_ex_t *ex, int32_t minute)
{
    for (int i = 0; i < SCH_EX; i++) if (ex[i].to >= ex[i].from && minute >= ex[i].from && minute <= ex[i].to) return true;
    return false;
}

/* the window of segment `s` that starts on `day`: false when the day is not ticked */
static inline bool sch_window(const sch_seg_t *s, int32_t day, int32_t *start, int32_t *end)
{
    if (!s->on || !(s->days & (1 << sch_weekday(day)))) return false;
    *start = day * 1440 + s->start; *end = *start + sch_seg_len(s->start, s->end);
    return *end > *start;
}

/* the run end: the end of the window, or the start of the first excluded range inside it, whichever is first */
static inline int32_t sch_run_end(const sch_ex_t *ex, int32_t from, int32_t win_end)
{
    int32_t e = win_end;
    for (int i = 0; i < SCH_EX; i++) if (ex[i].to >= ex[i].from && ex[i].from > from && ex[i].from < e) e = ex[i].from;
    return e;
}

/* What is scheduled at local minute `now`: the first segment whose window holds it and that is not excluded. Gives the segment and the effective end (a minute number).
 * `seg` of -1 = nothing. */
static inline int sch_active(const sch_seg_t *sg, const sch_ex_t *ex, int32_t now, int32_t *run_end)
{
    if (sch_excluded(ex, now)) return -1;
    int32_t today = sch_day_of(now);
    for (int i = 0; i < SCH_SEGS; i++) {
        for (int back = 0; back <= 1; back++) {                 /* a window that started today, or yesterday and runs past midnight */
            int32_t st, en;
            if (!sch_window(&sg[i], today - back, &st, &en)) continue;
            if (now >= st && now < en) { if (run_end) *run_end = sch_run_end(ex, now, en); return i; }
        }
    }
    return -1;
}

/* seconds of run left at (minute, second) for a run that ends at minute `run_end` */
static inline int32_t sch_left_s(int32_t now, int sec, int32_t run_end) { return (run_end - now) * 60 - sec; }
static inline bool sch_can_start(int32_t left_s) { return left_s >= SCH_MIN_RUN * 60; }

/* the next start after `now` (a minute number) within 8 days: not excluded at its start and with at least SCH_MIN_RUN minutes before an excluded range or the end */
static inline bool sch_next(const sch_seg_t *sg, const sch_ex_t *ex, int32_t now, int *seg, int32_t *start)
{
    int32_t best = 0; int bi = -1, today = (int)sch_day_of(now);
    for (int dd = 0; dd <= 8; dd++) {
        for (int i = 0; i < SCH_SEGS; i++) {
            int32_t st, en;
            if (!sch_window(&sg[i], today + dd, &st, &en) || st <= now || sch_excluded(ex, st)) continue;
            if (sch_run_end(ex, st, en) - st < SCH_MIN_RUN) continue;
            if (bi < 0 || st < best) { best = st; bi = i; }
        }
    }
    if (bi < 0) return false;
    *seg = bi; *start = best;
    return true;
}

/* excluded ranges: add (merging what overlaps or touches); false when the table is full or from > to */
static inline bool sch_ex_add(sch_ex_t *ex, int32_t from, int32_t to)
{
    if (to < from) return false;
    for (int i = 0; i < SCH_EX; i++)
        if (ex[i].to >= ex[i].from && from <= ex[i].to + 1 && to >= ex[i].from - 1) {      /* overlaps or touches: absorb it, then add the union again */
            int32_t f = from < ex[i].from ? from : ex[i].from, t = to > ex[i].to ? to : ex[i].to;
            ex[i].from = 0; ex[i].to = -1;
            return sch_ex_add(ex, f, t);
        }
    for (int i = 0; i < SCH_EX; i++) if (ex[i].to < ex[i].from) { ex[i].from = from; ex[i].to = to; return true; }
    return false;
}
static inline bool sch_ex_del(sch_ex_t *ex, int32_t from)
{
    for (int i = 0; i < SCH_EX; i++) if (ex[i].to >= ex[i].from && ex[i].from == from) { ex[i].from = 0; ex[i].to = -1; return true; }
    return false;
}
/* drop the ranges that ended before `now` */
static inline void sch_ex_prune(sch_ex_t *ex, int32_t now)
{
    for (int i = 0; i < SCH_EX; i++) if (ex[i].to >= ex[i].from && ex[i].to < now) { ex[i].from = 0; ex[i].to = -1; }
}
static inline void sch_ex_clear(sch_ex_t *ex) { for (int i = 0; i < SCH_EX; i++) { ex[i].from = 0; ex[i].to = -1; } }
