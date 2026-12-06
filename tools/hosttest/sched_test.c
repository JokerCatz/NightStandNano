// SPDX-License-Identifier: LGPL-2.1-or-later
// Host test of app/main/sched_logic.h:  cc -O1 -Wall -I app/main tools/hosttest/sched_test.c -o /tmp/sched_test && /tmp/sched_test
#define _GNU_SOURCE
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include "sched_logic.h"
static int fails, checks;
#define CHECK(c, ...) do { checks++; if (!(c)) { fails++; printf("FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
#define M(y, mo, d, h, mi) sch_minute(y, mo, d, h, mi)
#define HM(h, m) ((h) * 60 + (m))

static void clear_seg(sch_seg_t *s) { memset(s, 0, SCH_SEGS * sizeof *s); }
static void seg(sch_seg_t *s, int i, int days, int sh, int sm, int eh, int em) { s[i].on = 1; s[i].days = days; s[i].start = HM(sh, sm); s[i].end = HM(eh, em); s[i].vol = -1; strcpy(s[i].src, "noise:brown"); }
enum { MON = 1, TUE = 2, WED = 4, THU = 8, FRI = 16, SAT = 32, SUN = 64, ALL = 127, WEEKDAYS = 31 };

int main(void)
{
    /* ---- the calendar maths against libc (UTC) for 40 years of days ---- */
    setenv("TZ", "UTC", 1); tzset();
    for (int32_t day = -800; day < 16000; day += 7) {
        time_t t = (time_t)day * 86400; struct tm g; gmtime_r(&t, &g);
        CHECK(sch_days(g.tm_year + 1900, g.tm_mon + 1, g.tm_mday) == day, "days of %d-%d-%d", g.tm_year + 1900, g.tm_mon + 1, g.tm_mday);
        int y, m, d; sch_civil(day, &y, &m, &d);
        CHECK(y == g.tm_year + 1900 && m == g.tm_mon + 1 && d == g.tm_mday, "civil of %d is %d-%d-%d", day, y, m, d);
        CHECK(sch_weekday(day) == (g.tm_wday + 6) % 7, "weekday of %d is %d, libc %d", day, sch_weekday(day), g.tm_wday);
    }
    CHECK(sch_weekday(sch_days(2026, 12, 7)) == 0, "2026-12-07 is a Monday");
    CHECK(sch_weekday(sch_days(2000, 2, 29)) == 1, "2000-02-29 is a Tuesday");
    CHECK(sch_days(2026, 3, 1) - sch_days(2026, 2, 28) == 1, "no Feb 29 in 2026");
    CHECK(sch_days(2028, 3, 1) - sch_days(2028, 2, 28) == 2, "Feb 29 in 2028");
    CHECK(sch_days(1900, 3, 1) - sch_days(1900, 2, 28) == 1, "1900 is not a leap year");
    CHECK(sch_min_of_day(M(2026, 12, 7, 23, 59)) == 1439 && sch_min_of_day(M(1969, 12, 31, 23, 59)) == 1439, "minute of day, also before 1970");

    sch_seg_t sg[SCH_SEGS]; sch_ex_t ex[SCH_EX]; int32_t re; sch_ex_clear(ex);

    /* ---- one overnight segment 22:30 -> 06:30 every day ---- */
    clear_seg(sg); seg(sg, 0, ALL, 22, 30, 6, 30);
    CHECK(sch_seg_len(HM(22, 30), HM(6, 30)) == 480, "overnight length");
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 22, 29), &re) == -1, "before the start");
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 22, 30), &re) == 0 && re == M(2026, 12, 8, 6, 30), "at the start, ends next morning");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 0, 0), &re) == 0 && re == M(2026, 12, 8, 6, 30), "after midnight");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 6, 29), &re) == 0, "last minute");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 6, 30), &re) == -1, "the end minute is already off");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 12, 0), &re) == -1, "noon");
    CHECK(sch_active(sg, ex, M(2026, 12, 31, 23, 59), &re) == 0 && re == M(2027, 1, 1, 6, 30), "across the year end");

    /* ---- weekdays: Monday..Friday nights; the tail after midnight belongs to the start day ---- */
    clear_seg(sg); seg(sg, 0, WEEKDAYS, 22, 30, 6, 30);
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 23, 0), &re) == 0, "Monday night plays");
    CHECK(sch_active(sg, ex, M(2026, 12, 11, 23, 0), &re) == 0, "Friday night plays");
    CHECK(sch_active(sg, ex, M(2026, 12, 12, 1, 0), &re) == 0, "Saturday 01:00 is the tail of Friday's window");
    CHECK(sch_active(sg, ex, M(2026, 12, 12, 23, 0), &re) == -1, "Saturday night is not ticked");
    CHECK(sch_active(sg, ex, M(2026, 12, 13, 1, 0), &re) == -1, "Sunday 01:00 is the tail of Saturday: not ticked");
    CHECK(sch_active(sg, ex, M(2026, 12, 14, 1, 0), &re) == -1, "Monday 01:00 is the tail of Sunday: not ticked");
    CHECK(sch_active(sg, ex, M(2026, 12, 14, 23, 0), &re) == 0, "Monday night again");
    clear_seg(sg); seg(sg, 0, SUN, 23, 0, 7, 0);
    CHECK(sch_active(sg, ex, M(2026, 12, 14, 2, 0), &re) == 0, "Sunday window wraps into Monday 02:00");
    clear_seg(sg); seg(sg, 0, ALL, 23, 59, 6, 0);
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 23, 59), &re) == 0, "a start at 23:59 (the highest time of a day)");

    /* ---- a daytime segment and a second one; the first listed wins when they overlap ---- */
    clear_seg(sg); seg(sg, 0, ALL, 13, 0, 14, 0); seg(sg, 1, ALL, 13, 30, 15, 0);
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 13, 45), &re) == 0 && re == M(2026, 12, 7, 14, 0), "overlap: the first one wins");
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 14, 10), &re) == 1 && re == M(2026, 12, 7, 15, 0), "then the second");
    sg[0].on = 0; CHECK(sch_active(sg, ex, M(2026, 12, 7, 13, 45), &re) == 1, "a disabled segment never counts");
    sg[1].days = 0; CHECK(sch_active(sg, ex, M(2026, 12, 7, 13, 45), &re) == -1 && !sch_seg_valid(&sg[1]), "no day ticked = nothing, and invalid");

    /* ---- validity: at least 5 minutes ---- */
    { sch_seg_t s = { .on = 1, .days = ALL, .start = HM(22, 0), .end = HM(22, 4) }; CHECK(!sch_seg_valid(&s), "4 minutes refused");
      s.end = HM(22, 5); CHECK(sch_seg_valid(&s), "5 minutes accepted"); s.end = s.start; CHECK(!sch_seg_valid(&s), "start == end refused");
      s.start = HM(23, 58); s.end = HM(0, 3); CHECK(sch_seg_valid(&s), "5 minutes across midnight"); s.end = HM(0, 2); CHECK(!sch_seg_valid(&s), "4 minutes across midnight");
      s.start = 1440; CHECK(!sch_seg_valid(&s), "start out of range"); }

    /* ---- excluded ranges: whole days (default 00:00 .. 23:59), with times, across month and year ---- */
    clear_seg(sg); seg(sg, 0, ALL, 22, 30, 6, 30); sch_ex_clear(ex);
    CHECK(sch_ex_add(ex, M(2026, 12, 2, 0, 0), M(2026, 12, 6, 23, 59)), "add 12/2 ~ 12/6");
    CHECK(sch_active(sg, ex, M(2026, 12, 1, 23, 0), &re) == 0 && re == M(2026, 12, 2, 0, 0), "12/1 night is cut when 12/2 begins (a range that starts at midnight)");
    CHECK(sch_active(sg, ex, M(2026, 12, 2, 0, 0), &re) == -1, "12/2 00:00 is excluded");
    CHECK(sch_active(sg, ex, M(2026, 12, 4, 23, 0), &re) == -1, "inside the range");
    CHECK(sch_active(sg, ex, M(2026, 12, 6, 23, 59), &re) == -1, "the last minute is excluded");
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 0, 0), &re) == 0 && re == M(2026, 12, 7, 6, 30), "12/7 00:00 plays again: the tail of 12/6 night");
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 23, 0), &re) == 0, "12/7 night");
    { int s; int32_t st; bool ok = sch_next(sg, ex, M(2026, 12, 3, 12, 0), &s, &st);
      CHECK(ok && st == M(2026, 12, 7, 22, 30), "next start skips the excluded days: %d", (int)(st - M(2026, 12, 7, 22, 30)));
      ok = sch_next(sg, ex, M(2026, 12, 1, 12, 0), &s, &st); CHECK(ok && st == M(2026, 12, 1, 22, 30), "next from 12/1: tonight's run starts and is cut at 00:00 (90 minutes, still a run)"); }
    /* with times: 12/2 18:00 ~ 12/3 09:00 */
    sch_ex_clear(ex); sch_ex_add(ex, M(2026, 12, 2, 18, 0), M(2026, 12, 3, 9, 0));
    CHECK(sch_active(sg, ex, M(2026, 12, 2, 12, 0), &re) == -1, "noon is not in the segment anyway");
    CHECK(sch_active(sg, ex, M(2026, 12, 2, 23, 0), &re) == -1, "12/2 night starts inside the range");
    CHECK(sch_active(sg, ex, M(2026, 12, 3, 9, 1), &re) == -1, "past the range but outside the segment");
    CHECK(sch_active(sg, ex, M(2026, 12, 3, 23, 0), &re) == 0, "12/3 night plays");
    CHECK(sch_active(sg, ex, M(2026, 12, 1, 23, 0), &re) == 0 && re == M(2026, 12, 2, 6, 30), "12/1 night is untouched by a range that starts later in the day");
    sch_ex_clear(ex); sch_ex_add(ex, M(2026, 12, 8, 3, 0), M(2026, 12, 8, 3, 59));
    CHECK(sch_active(sg, ex, M(2026, 12, 7, 23, 0), &re) == 0 && re == M(2026, 12, 8, 3, 0), "a range in the middle of the night cuts the run there");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 3, 30), &re) == -1, "inside it");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 4, 0), &re) == 0 && re == M(2026, 12, 8, 6, 30), "after it the window plays again (the page will start it 5 s later if 5 minutes are left)");
    CHECK(sch_active(sg, ex, M(2026, 12, 8, 4, 0), &re) == 0 && sch_can_start(sch_left_s(M(2026, 12, 8, 4, 0), 0, re)), "150 minutes left is enough");

    /* ---- the 5 minute minimum ---- */
    CHECK(!sch_can_start(sch_left_s(M(2026, 12, 8, 6, 26), 0, M(2026, 12, 8, 6, 30))), "4 minutes left: skip");
    CHECK(sch_can_start(sch_left_s(M(2026, 12, 8, 6, 25), 0, M(2026, 12, 8, 6, 30))), "exactly 5 minutes: start");
    CHECK(!sch_can_start(sch_left_s(M(2026, 12, 8, 6, 25), 1, M(2026, 12, 8, 6, 30))), "4:59: skip");
    { sch_seg_t s2[SCH_SEGS]; clear_seg(s2); seg(s2, 0, ALL, 22, 0, 22, 10); sch_ex_clear(ex); sch_ex_add(ex, M(2026, 12, 7, 22, 4), M(2026, 12, 7, 23, 0));
      int s; int32_t st; CHECK(sch_next(s2, ex, M(2026, 12, 7, 12, 0), &s, &st) && st == M(2026, 12, 8, 22, 0), "a start that an excluded range would cut under 5 minutes is not offered"); }

    /* ---- sch_next: the nearest start, any segment, days, wrap over a week ---- */
    clear_seg(sg); sch_ex_clear(ex); seg(sg, 0, SAT, 23, 0, 7, 0); seg(sg, 1, MON, 21, 0, 22, 0);
    { int s; int32_t st;
      CHECK(sch_next(sg, ex, M(2026, 12, 7, 12, 0), &s, &st) && s == 1 && st == M(2026, 12, 7, 21, 0), "Monday 21:00 is next");
      CHECK(sch_next(sg, ex, M(2026, 12, 7, 21, 0), &s, &st) && s == 0 && st == M(2026, 12, 12, 23, 0), "at the start moment the next one is Saturday");
      CHECK(sch_next(sg, ex, M(2026, 12, 12, 23, 30), &s, &st) && s == 1 && st == M(2026, 12, 14, 21, 0), "inside Saturday's run the next is the Monday after");
      clear_seg(sg); CHECK(!sch_next(sg, ex, M(2026, 12, 7, 12, 0), &s, &st), "no segment: no next"); }

    /* ---- exclusion table: merge, touch, full, delete, prune ---- */
    sch_ex_clear(ex);
    CHECK(sch_ex_add(ex, 100, 200) && sch_ex_add(ex, 300, 400), "two ranges");
    CHECK(sch_ex_add(ex, 201, 299), "a range that touches both"); { int n = 0; for (int i = 0; i < SCH_EX; i++) if (ex[i].to >= ex[i].from) { n++; CHECK(ex[i].from == 100 && ex[i].to == 400, "merged to 100..400"); } CHECK(n == 1, "one range left, %d", n); }
    CHECK(sch_ex_add(ex, 150, 160) && sch_excluded(ex, 150) && sch_excluded(ex, 400) && !sch_excluded(ex, 401) && !sch_excluded(ex, 99), "inside an existing range changes nothing");
    CHECK(!sch_ex_add(ex, 10, 5), "first after last refused");
    sch_ex_clear(ex); for (int i = 0; i < SCH_EX; i++) CHECK(sch_ex_add(ex, i * 1000, i * 1000 + 10), "fill %d", i);
    CHECK(!sch_ex_add(ex, 99999, 100000), "the 11th is refused"); CHECK(sch_ex_add(ex, 5, 12), "but a merge into an existing one works when full");
    CHECK(sch_ex_del(ex, 3000) && !sch_excluded(ex, 3005) && !sch_ex_del(ex, 3000), "delete by first moment");
    sch_ex_prune(ex, 5000); CHECK(!sch_excluded(ex, 4005) && sch_excluded(ex, 5005) && sch_excluded(ex, 9005), "prune drops the ranges that ended before now");

    /* ---- time zones: the caller's local fields decide; the same instant is a different local minute ---- */
    { sch_seg_t s3[SCH_SEGS]; clear_seg(s3); seg(s3, 0, ALL, 22, 30, 6, 30); sch_ex_clear(ex);
      /* 2026-12-07 15:00 UTC is 23:00 in Taipei (+8) and 10:00 in New York (-5) */
      int32_t utc = M(2026, 12, 7, 15, 0);
      CHECK(sch_active(s3, ex, utc + 8 * 60, &re) == 0, "Taipei 23:00 plays");
      CHECK(sch_active(s3, ex, utc - 5 * 60, &re) == -1, "New York 10:00 does not");
      CHECK(sch_active(s3, ex, utc + 14 * 60, &re) == 0 && sch_day_of(utc + 14 * 60) == sch_day_of(utc) + 1, "+14:00 is already the next day"); }

    printf("%d checks, %d failed\n", checks, fails);
    return fails != 0;
}
