// SPDX-License-Identifier: LGPL-2.1-or-later
/* Card content check: see cardcheck.h. */
#include "cardcheck.h"
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "esp_heap_caps.h"
#include "pc/pc_kv.h"
#include "pc/pc_radio.h"
#include "pc/pc_zip.h"
#include "pc/pc_io.h"
#include "events.h"
#include "scene.h"
#include "storage.h"

static const char *TAG = "cardcheck";
#define LED_US (8 * 1000 * 1000)                   /* the yellow pulse after a check that found something */
#define RADIO_MAX 16383                             /* what radio.c reads of radio.txt */
#define RADIO_STATIONS 40                           /* radio.c MAX_ST */

static char s_prob[NSN_CC_MAX][96];
static volatile int s_n = -1;                       /* -1 = no finished run */
static volatile bool s_running, s_again;
static volatile int64_t s_led_until;

static int s_work_n;
static char s_work[NSN_CC_MAX][96];
static void add(const char *kind, const char *fmt, ...) __attribute__((format(printf, 2, 3)));
static void add(const char *kind, const char *fmt, ...)
{
    if (s_work_n >= NSN_CC_MAX) return;
    char d[80]; va_list ap; va_start(ap, fmt); vsnprintf(d, sizeof d, fmt, ap); va_end(ap);
    snprintf(s_work[s_work_n++], sizeof s_work[0], "%s %s", kind, d);
}

static void check_dirs(void)
{
    static const char *const dirs[] = { "/sdcard/_player", "/sdcard/_player/config", "/sdcard/_player/logs", "/sdcard/_player/sleep" };
    struct stat st;
    for (size_t i = 0; i < sizeof dirs / sizeof dirs[0]; i++) {
        if (stat(dirs[i], &st) == 0) { if (!S_ISDIR(st.st_mode)) add("dir", "%s is a file", dirs[i] + 8); continue; }
        if (mkdir(dirs[i], 0777) != 0) add("dir", "cannot make %s", dirs[i] + 8);
        else ESP_LOGI(TAG, "made %s", dirs[i]);
    }
}

static void check_wifi(void)
{
    const char *path = "/sdcard/_player/config/wifi.txt";
    struct stat st;
    if (stat(path, &st) != 0) return;                                  /* no file: Wi-Fi from the page or none, not a problem */
    pc_kv_t kv[4];
    int n = pc_kv_load(path, kv, 4);
    const char *ss = pc_kv_get(kv, n, "ssid"), *pw = pc_kv_get(kv, n, "pass");
    size_t ls = ss ? strlen(ss) : 0, lp = pw ? strlen(pw) : 0;
    if (!ss || !ls) add("wifi", "wifi.txt has no ssid= line");
    else if (ls > 32) add("wifi", "wifi.txt: ssid over 32 bytes");
    else if (lp && (lp < 8 || lp > 63)) add("wifi", "wifi.txt: pass not empty or 8-63 bytes");
}

static void check_radio(void)
{
    FILE *f = fopen("/sdcard/_player/config/radio.txt", "rb");
    if (!f) return;
    char *txt = heap_caps_malloc(RADIO_MAX + 2, MALLOC_CAP_SPIRAM);
    pc_station_t *st = heap_caps_malloc(sizeof *st, MALLOC_CAP_SPIRAM);
    if (!txt || !st) { fclose(f); heap_caps_free(txt); heap_caps_free(st); return; }
    size_t n = fread(txt, 1, RADIO_MAX + 1, f); fclose(f);
    if (n > RADIO_MAX) { add("radio", "radio.txt over %d bytes, end not read", RADIO_MAX); n = RADIO_MAX; }
    txt[n] = 0;
    int lines = 0, bad = 0, first_bad = 0, line_no = 0;
    for (char *p = txt; *p; ) {                                        /* lines that mean a station: not empty, not a comment */
        char *e = strchr(p, '\n'); size_t len = e ? (size_t)(e - p) : strlen(p);
        line_no++;
        size_t a = 0; while (a < len && (p[a] == ' ' || p[a] == '\t' || p[a] == '\r')) a++;
        if (a < len && p[a] != '#') {
            lines++;
            char one[512]; size_t k = len < sizeof one - 1 ? len : sizeof one - 1;
            memcpy(one, p, k); one[k] = 0;
            /* what radio.c would keep and can play: parsed, and an http(s) address (the box plays nothing else) */
            if (pc_radio_parse(one, st, 1) != 1 || (strncmp(st->url, "http://", 7) && strncmp(st->url, "https://", 8))) { bad++; if (!first_bad) first_bad = line_no; }
        }
        p = e ? e + 1 : p + len;
    }
    if (bad) add("radio", "radio.txt: %d bad line(s), first %d", bad, first_bad);
    if (lines - bad > RADIO_STATIONS) add("radio", "radio.txt: %d stations, %d used", lines - bad, RADIO_STATIONS);
    heap_caps_free(txt); heap_caps_free(st);
}

static void check_scenes(void)
{
    const char *path = nsn_scene_pack();                              /* the one the scenes come from: library_nano.muk, else library.muk */
    if (!path) return;                                                 /* no pack: no scenes, by choice */
    const char *nm = strrchr(path, '/') + 1;
    FILE *f = fopen(path, "rb");
    pc_reader_t r;
    if (!f || pc_reader_file(&r, f) != 0) { if (f) fclose(f); add("scenes", "%s cannot be opened", nm); return; }
    static const char *const want[] = { "default_scenes.json" };
    pc_zip_entry_t out[1];
    int found = pc_zip_lookup(&r, want, 1, out);                       /* the directory only, no heap */
    fclose(f);
    if (found < 0) add("scenes", "%s is not a zip", nm);
    else if (!found) add("scenes", "%s: no default_scenes.json", nm);
}

static void check_rom(void)
{
    struct stat st;
    if (stat("/sdcard/_player/roms/ym2608_adpcm_rom.bin", &st) != 0) return;
    if (st.st_size != 8192) add("rom", "ym2608 rom %ld bytes, not 8192", (long)st.st_size);
}

static void task(void *arg)
{
    do {
        s_again = false;
        s_work_n = 0;
        int64_t t0 = esp_timer_get_time();
        if (nsn_storage_mounted()) { check_dirs(); check_wifi(); check_radio(); check_scenes(); check_rom(); }
        if (!nsn_storage_mounted()) { s_n = -1; continue; }           /* the card went away during the run: no verdict */
        memcpy(s_prob, s_work, sizeof s_prob);
        s_n = s_work_n;
        for (int i = 0; i < s_work_n; i++) { ESP_LOGW(TAG, "%s", s_work[i]); nsn_event("card: %s", s_work[i]); }
        ESP_LOGI(TAG, "%d problem(s), %lld ms", s_work_n, (long long)((esp_timer_get_time() - t0) / 1000));
        if (s_work_n) s_led_until = esp_timer_get_time() + LED_US;
    } while (s_again);
    s_running = false;
    vTaskDelete(NULL);
}

void nsn_cardcheck_start(void)
{
    if (s_running) { s_again = true; return; }
    s_running = true;
    s_n = -1;
    if (xTaskCreatePinnedToCore(task, "cardcheck", 6144, NULL, 2, NULL, 0) != pdPASS) { s_running = false; ESP_LOGW(TAG, "no task"); }
}
int  nsn_cardcheck_count(void) { return nsn_storage_mounted() ? s_n : -1; }
const char *nsn_cardcheck_problem(int i) { return i >= 0 && i < s_n && i < NSN_CC_MAX ? s_prob[i] : NULL; }
bool nsn_cardcheck_running(void) { return s_running; }
bool nsn_cardcheck_led(void) { return esp_timer_get_time() < s_led_until; }
