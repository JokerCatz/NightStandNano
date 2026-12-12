/* SPDX-License-Identifier: LGPL-2.1-or-later */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "clock.h"
#include "events.h"
#include "player.h"
#include "schedule.h"
#include "sched_logic.h"
#include "settings.h"

static const char *TAG = "sched";
#define FADE_IN_S 30
#define FADE_OUT_S 30
#define PAUSE_STOP_US (10LL * 60 * 1000000)   /* a pause this long counts as a stop: the window may start (the user forgot it paused) */
#define RESUME_DELAY_US (5LL * 1000000)       /* after the user's playback ends, the scheduled sound comes back this much later */

static SemaphoreHandle_t s_mx;
static sch_seg_t s_seg[SCH_SEGS];
static sch_ex_t s_ex[SCH_EX];
static bool s_on;
/* the run the schedule started */
static bool s_owner; static uint32_t s_my_gen; static int32_t s_key = -1, s_suppress = -1; static int32_t s_run_left_set;

/* ---- NVS: sch_on, sch0..sch4 "on,days,start,end,src,vol", schx0..schx9 "from,to" ---- */
static void save_seg(int i)
{
    char k[8], v[48]; snprintf(k, sizeof k, "sch%d", i);
    if (!s_seg[i].on && !s_seg[i].days && !s_seg[i].src[0]) { nsn_settings_erase(k); return; }
    snprintf(v, sizeof v, "%d,%d,%d,%d,%s,%d", s_seg[i].on, s_seg[i].days, s_seg[i].start, s_seg[i].end, s_seg[i].src, s_seg[i].vol);
    nsn_settings_set_str(k, v);
}
static void save_ex(void)
{
    for (int i = 0; i < SCH_EX; i++) {
        char k[8], v[32]; snprintf(k, sizeof k, "schx%d", i);
        if (s_ex[i].to >= s_ex[i].from) { snprintf(v, sizeof v, "%ld,%ld", (long)s_ex[i].from, (long)s_ex[i].to); nsn_settings_set_str(k, v); } else nsn_settings_erase(k);
    }
}
static void load(void)
{
    s_on = nsn_settings_get_i32("sch_on", 0) != 0;
    sch_ex_clear(s_ex);
    for (int i = 0; i < SCH_SEGS; i++) {
        char k[8], v[48]; snprintf(k, sizeof k, "sch%d", i);
        memset(&s_seg[i], 0, sizeof s_seg[i]); s_seg[i].vol = -1;
        int on, days, st, en, vol; char src[20];
        if (nsn_settings_get_str(k, v, sizeof v) && sscanf(v, "%d,%d,%d,%d,%15[^,],%d", &on, &days, &st, &en, src, &vol) == 6) {
            s_seg[i].on = on != 0; s_seg[i].days = days & 0x7f; s_seg[i].start = st; s_seg[i].end = en; s_seg[i].vol = (int8_t)vol; strlcpy(s_seg[i].src, src, sizeof s_seg[i].src);
        }
    }
    for (int i = 0; i < SCH_EX; i++) {
        char k[8], v[32]; long a, b; snprintf(k, sizeof k, "schx%d", i);
        if (nsn_settings_get_str(k, v, sizeof v) && sscanf(v, "%ld,%ld", &a, &b) == 2 && b >= a) sch_ex_add(s_ex, (int32_t)a, (int32_t)b);
    }
}

/* ---- the clock as a local minute number ---- */
static bool local_now(int32_t *min, int *sec)
{
    if (!nsn_clock_valid()) return false;
    time_t t = time(NULL); struct tm tm; localtime_r(&t, &tm);
    *min = sch_minute(tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min); *sec = tm.tm_sec;
    return true;
}
static void fmt_min(int32_t m, char *o, size_t n)
{
    int y, mo, d; sch_civil(sch_day_of(m), &y, &mo, &d); int h = sch_min_of_day(m);
    char b[48]; snprintf(b, sizeof b, "%04d-%02d-%02d %02d:%02d", y % 10000, mo % 100, d % 100, h / 60 % 100, h % 60);
    strlcpy(o, b, n);
}

static const char *source_of(const sch_seg_t *s)
{
    if (strcmp(s->src, "last")) return s->src;
    return (!strncmp(g_set.last, "noise:", 6) || !strncmp(g_set.last, "scene:", 6)) ? g_set.last : "noise:brown";
}

/* ---- the runner: once a second ---- */
static void runner(void *arg)
{
    (void)arg;
    int64_t idle_since = 0, last_active_us = 0, paused_since = 0; bool was_active = false; int32_t last_day = INT32_MIN;
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(1000));
        int32_t now; int sec;
        bool clk = local_now(&now, &sec);
        int64_t us = esp_timer_get_time();
        bool act = nsn_player_active(); uint32_t gen = nsn_player_play_gen();
        static nsn_player_info_t pi; bool paused = false;
        if (act) { nsn_player_info(&pi); paused = pi.paused; }
        if (!paused) paused_since = 0; else if (!paused_since) paused_since = us;
        bool long_pause = paused && us - paused_since >= PAUSE_STOP_US;
        if (long_pause && s_owner) long_pause = false;                  /* only somebody else's playback can be taken over, not our own */
        if (was_active && !act) idle_since = us;
        if (!was_active && act) idle_since = 0;
        was_active = act; (void)last_active_us;
        xSemaphoreTake(s_mx, portMAX_DELAY);
        int seg = -1; int32_t run_end = 0;
        if (s_on && clk) {
            if (sch_day_of(now) != last_day) { last_day = sch_day_of(now); sch_ex_t before[SCH_EX]; memcpy(before, s_ex, sizeof before); sch_ex_prune(s_ex, now); if (memcmp(before, s_ex, sizeof before)) save_ex(); }
            seg = sch_active(s_seg, s_ex, now, &run_end);
        }
        int32_t left = seg >= 0 ? sch_left_s(now, sec, run_end) : 0;
        int32_t key = seg >= 0 ? run_end * 8 + seg : -1;
        if (s_owner) {
            if (gen != s_my_gen) { s_owner = false; ESP_LOGI(TAG, "somebody started something: the scheduled sound is replaced"); }          /* the player replaced our sound itself */
            else if (!act) { s_owner = false; if (s_key != -1) s_suppress = s_key; ESP_LOGI(TAG, "the scheduled sound ended or was stopped"); }
            else if (seg < 0 || key != s_key) {                                                                                         /* the window ended, was cut, or was edited */
                if (seg < 0) {
                    /* the timer set at the start of the run ends at this very minute, and its own fade (the last 30 s) has just played: setting a new 30 s
                     * timer now would put the volume back to full and fade again (two fades). Only a run that ends early (cut, edited) gets the fade here. */
                    nsn_player_info_t pi; nsn_player_info(&pi);
                    if (!(nsn_player_sleep_armed() && pi.sleep_left_s <= FADE_OUT_S)) nsn_player_sleep_s(FADE_OUT_S);
                    s_owner = false; ESP_LOGI(TAG, "schedule over: fading out"); }
                else { s_key = key; nsn_player_sleep_s(left); s_run_left_set = left; }
            }
        }
        if (!s_owner && seg >= 0 && (!act || long_pause) && key != s_suppress && sch_can_start(left) && (idle_since == 0 ? true : us - idle_since >= RESUME_DELAY_US)) {
            const sch_seg_t *sg = &s_seg[seg];
            const char *src = source_of(sg);
            if (sg->vol >= 0) nsn_player_set_volume(sg->vol);
            esp_err_t e = nsn_player_play_fade(src, FADE_IN_S);
            if (e == ESP_OK) {
                nsn_player_sleep_s(left); s_run_left_set = left;
                s_owner = true; s_my_gen = nsn_player_play_gen(); s_key = key;
                ESP_LOGI(TAG, "segment %d starts %s, %ld s left", seg + 1, src, (long)left);
                nsn_event("schedule: %s", src);
            } else { s_suppress = key; ESP_LOGW(TAG, "cannot start %s: %s", src, esp_err_to_name(e)); nsn_event("schedule: cannot start %s", src); }
        }
        xSemaphoreGive(s_mx);
    }
}

void nsn_sched_start(void)
{
    s_mx = xSemaphoreCreateMutex();
    load();
    xTaskCreate(runner, "sched", 4096, NULL, 2, NULL);
}

/* ---- the commands ---- */
static bool parse_hm(const char *s, int *m)
{
    int h, mi; char c;
    if (sscanf(s, "%d:%d%c", &h, &mi, &c) != 2 || h < 0 || h > 23 || mi < 0 || mi > 59) return false;
    *m = h * 60 + mi; return true;
}
static bool parse_date(const char *s, int32_t *day)
{
    int y, m, d; char c;
    if (sscanf(s, "%d-%d-%d%c", &y, &m, &d, &c) != 3 || y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
    *day = sch_days(y, m, d);
    int yy, mm, dd; sch_civil(*day, &yy, &mm, &dd);
    return yy == y && mm == m && dd == d;                               /* 2026-02-31 is not a date */
}
static bool src_ok(const char *s)
{
    static const char *const col[] = { "white", "pink", "brown", "blue", "violet", "grey", "green", "velvet" };
    if (!strcmp(s, "last")) return true;
    if (!strncmp(s, "noise:", 6)) { for (int i = 0; i < 8; i++) if (!strcmp(s + 6, col[i])) return true; return false; }
    if (!strncmp(s, "scene:", 6)) { int k = atoi(s + 6); return k >= 1 && k < 1000 && strlen(s) < 16; }
    return false;
}

void nsn_sched_status(nsn_sched_emit_t emit, void *ctx)
{
    char b[200], a[24], nx[24] = "-"; int32_t now; int sec;
    xSemaphoreTake(s_mx, portMAX_DELAY);
    bool clk = local_now(&now, &sec);
    const char *tz = getenv("TZ");
    int act = -1; int32_t re = 0; int ns = -1; int32_t nst = 0;
    if (clk) { act = sch_active(s_seg, s_ex, now, &re); if (sch_next(s_seg, s_ex, now, &ns, &nst)) fmt_min(nst, nx, sizeof nx); }
    if (clk) fmt_min(now, a, sizeof a); else strcpy(a, "-");
    snprintf(b, sizeof b, "sched on=%d clock=%s tz=%s now=%s active=%d owner=%d next=%s", s_on, clk ? "ok" : "none", tz ? tz : "", a, act >= 0 ? act + 1 : 0, s_owner, nx);
    emit(ctx, b);
    for (int i = 0; i < SCH_SEGS; i++) {
        char d[8];
        for (int k = 0; k < 7; k++) d[k] = (s_seg[i].days >> k) & 1 ? '1' : '0';
        d[7] = 0;
        snprintf(b, sizeof b, "sched seg %d on=%d days=%s start=%02d:%02d end=%02d:%02d src=%s vol=%s", i + 1, s_seg[i].on, d, s_seg[i].start / 60, s_seg[i].start % 60,
                 s_seg[i].end / 60, s_seg[i].end % 60, s_seg[i].src[0] ? s_seg[i].src : "last", s_seg[i].vol < 0 ? "keep" : (snprintf(a, sizeof a, "%d", s_seg[i].vol), a));
        emit(ctx, b);
    }
    for (int i = 0; i < SCH_EX; i++) if (s_ex[i].to >= s_ex[i].from) {
        char f[24], t[24]; fmt_min(s_ex[i].from, f, sizeof f); fmt_min(s_ex[i].to, t, sizeof t);
        snprintf(b, sizeof b, "sched ex %s %s", f, t); emit(ctx, b);
    }
    xSemaphoreGive(s_mx);
}

static int split(char *s, char **t, int max) { int n = 0; for (char *p = strtok(s, " "); p && n < max; p = strtok(NULL, " ")) t[n++] = p; return n; }

void nsn_sched_cmd(const char *args, nsn_sched_emit_t emit, void *ctx)
{
    char buf[160]; strlcpy(buf, args ? args : "", sizeof buf);
    char *t[8]; int n = split(buf, t, 8);
    if (n == 0) { nsn_sched_status(emit, ctx); return; }
    xSemaphoreTake(s_mx, portMAX_DELAY);
    const char *r = "sched: refused";
    if (n == 1 && (!strcmp(t[0], "on") || !strcmp(t[0], "off"))) {
        s_on = !strcmp(t[0], "on"); nsn_settings_set_i32("sch_on", s_on); s_suppress = -1; r = s_on ? "sched: on" : "sched: off";
    } else if (!strcmp(t[0], "set") && n >= 7) {                         /* set <i> <days 7x0/1> <HH:MM> <HH:MM> <src> <vol|keep> [on|off] */
        int i = atoi(t[1]) - 1, st, en;
        bool dok = strlen(t[2]) == 7; for (int k = 0; dok && k < 7; k++) if (t[2][k] != '0' && t[2][k] != '1') dok = false;
        if (i < 0 || i >= SCH_SEGS || !dok || !parse_hm(t[3], &st) || !parse_hm(t[4], &en) || !src_ok(t[5])) r = "sched: refused bad value";
        else {
            int vol = !strcmp(t[6], "keep") ? -1 : atoi(t[6]);
            sch_seg_t s = { .on = !(n >= 8 && !strcmp(t[7], "off")), .start = st, .end = en, .vol = (int8_t)(vol > 100 ? 100 : vol) };
            for (int k = 0; k < 7; k++) if (t[2][k] == '1') s.days |= 1 << k;
            strlcpy(s.src, t[5], sizeof s.src);
            if (!sch_seg_valid(&s)) r = "sched: refused a segment needs a day and at least 5 minutes";
            else { s_seg[i] = s; save_seg(i); s_suppress = -1; r = "sched: ok"; }
        }
    } else if (!strcmp(t[0], "del") && n == 2) {
        int i = atoi(t[1]) - 1;
        if (i >= 0 && i < SCH_SEGS) { memset(&s_seg[i], 0, sizeof s_seg[i]); s_seg[i].vol = -1; save_seg(i); r = "sched: ok"; } else r = "sched: refused no such segment";
    } else if (!strcmp(t[0], "skip") && n == 1) {
        int32_t now; int sec;
        if (!local_now(&now, &sec)) r = "sched: refused clock not set";
        else { int32_t d = sch_day_of(now) * 1440; r = sch_ex_add(s_ex, d, d + 1439) ? (save_ex(), "sched: ok") : "sched: refused the excluded list is full"; }
    } else if (!strcmp(t[0], "ex") && n >= 3 && (!strcmp(t[1], "add") || !strcmp(t[1], "del"))) {
        /* ex add <date> [<HH:MM>] <date> [<HH:MM>]   |   ex del <date> [<HH:MM>]  (the first moment of the range) */
        int k = 2; int32_t d1 = 0, d2 = 0; int m1 = 0, m2 = 23 * 60 + 59; bool ok = parse_date(t[k++], &d1);
        if (ok && k < n && strchr(t[k], ':')) ok = parse_hm(t[k++], &m1);
        if (!strcmp(t[1], "add")) {
            if (ok && k < n) ok = parse_date(t[k++], &d2); else ok = false;
            if (ok && k < n) ok = parse_hm(t[k++], &m2);
            if (ok && k != n) ok = false;
            if (!ok) r = "sched: refused usage: sched ex add <YYYY-MM-DD> [HH:MM] <YYYY-MM-DD> [HH:MM]";
            else if (!sch_ex_add(s_ex, d1 * 1440 + m1, d2 * 1440 + m2)) r = "sched: refused the excluded list is full, or the first moment is after the last";
            else { save_ex(); r = "sched: ok"; }
        } else {
            if (!ok || k != n) r = "sched: refused usage: sched ex del <YYYY-MM-DD> [HH:MM]";
            else if (!sch_ex_del(s_ex, d1 * 1440 + m1)) r = "sched: refused no such range";
            else { save_ex(); r = "sched: ok"; }
        }
    }
    xSemaphoreGive(s_mx);
    emit(ctx, r);
}
