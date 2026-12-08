// SPDX-License-Identifier: LGPL-2.1-or-later
#include "library_svc.h"
#include <ctype.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_random.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "pc/pc_paths.h"
#include "player.h"
#include "storage.h"

static const char *TAG = "lib";
#define LIB_RULES 1u                       /* bump when the scan rules in this file or in pc_library change (the index format has its own version, VERSION in pc_library.c) */
#define LIB_PATH_MAX 159                   /* the player's playlist entries are 160 bytes */

/* What decides which files a scan lists, as one number: LIB_RULES, the path limit and which of the known extensions the player can play now (a decoder that is
 * added or taken out changes it). The index keeps the value it was made with; another value at boot means the scan is redone. */
static uint32_t rules_hash(void)
{
    static const char *const ext[] = { "mp3", "flac", "ogg", "oga", "opus", "m4a", "mp4", "aac", "wav", "aif", "aiff", "mpc", "tta", "ahx", "hvl", "p8", "ym", "s98", "sid", "adx", "vag", "brstm",
        "nsf", "nsfe", "gbs", "gym", "hes", "kss", "sap", "spc", "vgm", "vgz", "ay", "mod", "xm", "s3m", "it", "stm", "okt", "med", "dro", "imf", "laa", "cmf", "rad", "d00", "wma", "ape", "wv", "dsf", "mid" };
    uint32_t h = 2166136261u ^ LIB_RULES;
    h = (h * 16777619u) ^ LIB_PATH_MAX;
    for (unsigned i = 0; i < sizeof ext / sizeof *ext; i++) {
        char n[16]; snprintf(n, sizeof n, "x.%s", ext[i]);
        h = (h * 16777619u) ^ (nsn_player_can_play(n) ? 1u : 2u);
    }
    return h ? h : 1;
}
#define CARD "/sdcard"

static pc_library_t s_lib;                 /* what readers see */
static SemaphoreHandle_t s_mu;
static volatile int s_state;               /* 0 none, 1 scanning, 2 ready (an index is loaded) */
static volatile bool s_scanning;
static volatile int s_done;
static unsigned s_gen;
static pc_wscope_t s_ws;                   /* the weights of the last range a shuffle asked for */
static unsigned s_ws_gen;

static void *big_realloc(void *p, size_t n) { return heap_caps_realloc(p, n, MALLOC_CAP_SPIRAM); }
static void big_free(void *p) { heap_caps_free(p); }

void nsn_lib_lock(void) { if (s_mu) xSemaphoreTake(s_mu, portMAX_DELAY); }
void nsn_lib_unlock(void) { if (s_mu) xSemaphoreGive(s_mu); }
const pc_library_t *nsn_lib(void) { return &s_lib; }
bool nsn_lib_ready(void) { return s_state == 2 || (s_state == 1 && s_lib.n > 0); }
bool nsn_lib_scanning(void) { return s_scanning; }
unsigned nsn_lib_gen(void) { return s_gen; }

static void swap_in(pc_library_t *nl)
{
    nsn_lib_lock();
    pc_library_t old = s_lib;
    s_lib = *nl;
    pc_wscope_free(&s_ws);
    s_gen++;
    s_state = 2;
    nsn_lib_unlock();
    pc_library_free(&old);
}

static void scan_cb(int done, void *u) { (void)u; s_done = done; vTaskDelay(1); }

static void scan_task(void *arg)
{
    (void)arg;
    pc_library_t nl;
    int64_t t0 = esp_timer_get_time();
    int rc = pc_library_scan_card(CARD, &nl, scan_cb, NULL);
    if (rc) ESP_LOGW(TAG, "scan failed: %d", rc);
    else {
        mkdir(PC_INT, 0777); mkdir(PC_INDEX_DIR, 0777);
        int sv = pc_library_save(&nl, PC_LIB_INDEX);
        ESP_LOGI(TAG, "scan: %d tracks, %d folders in %lld s (%d skipped), index %s", nl.n, nl.nfolders, (long long)((esp_timer_get_time() - t0) / 1000000), (int)(nl.skipped_big + nl.skipped_long), sv ? "not saved" : "saved");
        swap_in(&nl);
    }
    if (rc && s_state == 1) s_state = s_lib.n ? 2 : 0;
    s_scanning = false;
    vTaskDeleteWithCaps(NULL);
}

bool nsn_lib_rescan(void)
{
    if (s_scanning || !nsn_storage_mounted()) return false;
    s_scanning = true; s_done = 0;
    if (!s_lib.n) s_state = 1;
    TaskHandle_t h = NULL;
    if (xTaskCreatePinnedToCoreWithCaps(scan_task, "libscan", 12 * 1024, NULL, 2, &h, 0, MALLOC_CAP_SPIRAM) != pdPASS) { s_scanning = false; return false; }
    return true;
}

void nsn_lib_start(void)
{
    if (!s_mu) s_mu = xSemaphoreCreateMutex();
    pc_bigmem_set(big_realloc, big_free);
    pc_library_set_audio(nsn_player_can_play);
    pc_library_set_path_max(LIB_PATH_MAX);
    pc_library_set_rules(rules_hash());
    if (!nsn_storage_mounted()) return;
    pc_library_t l;
    int rc = pc_library_load(&l, PC_LIB_INDEX);
    if (!rc) {
        const bool stale = l.rules_hash != pc_library_rules();
        ESP_LOGI(TAG, "index loaded: %d tracks, %d folders%s", l.n, l.nfolders, stale ? " (made with other scan rules: rebuilding)" : "");
        swap_in(&l);
        if (stale) nsn_lib_rescan();                    /* the loaded one serves until the new one is swapped in */
        return;
    }
    ESP_LOGI(TAG, "no usable index (%d)", rc);
    if (pc_library_card_has_music(CARD)) nsn_lib_rescan();
}

/* ---- what the player asks ---- */
static bool norm_path(const char *in, char *out, size_t n)
{
    size_t l = strlen(in);
    while (l > 1 && in[l - 1] == '/') l--;
    if (l == 0 || l >= n) return false;
    memcpy(out, in, l); out[l] = 0;
    return true;
}

bool nsn_lib_range(const char *path, int *first, int *count)
{
    char p[200];
    if (!path || !norm_path(path, p, sizeof p)) return false;
    bool ok = false;
    nsn_lib_lock();
    if (s_lib.n > 0) {
        if (!strcmp(p, CARD)) { pc_library_scope(&s_lib, -1, first, count); ok = *count > 0; }
        else { int f = pc_library_find_folder(&s_lib, p); if (f >= 0) { pc_library_scope(&s_lib, f, first, count); ok = *count > 0; } }
    }
    nsn_lib_unlock();
    return ok;
}

bool nsn_lib_track_path(int i, char *out, size_t n)
{
    bool ok = false;
    nsn_lib_lock();
    if (i >= 0 && i < s_lib.n) { const char *p = pc_str(&s_lib, s_lib.tracks[i].path); if (strlen(p) < n) { strcpy(out, p); ok = true; } }
    nsn_lib_unlock();
    return ok;
}

int nsn_lib_find_in(const char *path, int first, int count)
{
    int r = -1;
    nsn_lib_lock();
    for (int i = first; i < first + count && i < s_lib.n; i++) if (!strcmp(pc_str(&s_lib, s_lib.tracks[i].path), path)) { r = i; break; }
    nsn_lib_unlock();
    return r;
}

int nsn_lib_pick(int first, int count, const pc_recent_t *recent)
{
    int r = -1;
    nsn_lib_lock();
    if (count > 0 && first >= 0 && first + count <= s_lib.n) {
        if (!pc_wscope_fresh(&s_ws, &s_lib, first, count) || s_ws_gen != s_gen) { if (pc_wscope_build(&s_ws, &s_lib, first, count)) goto out; s_ws_gen = s_gen; }
        r = pc_wscope_pick(&s_ws, recent, esp_random());
    }
out:
    nsn_lib_unlock();
    return r;
}

/* ---- the command ---- */
static void clean(char *dst, size_t n, const char *src)      /* a field of a tab-separated line: no tab / line breaks */
{
    size_t i = 0;
    for (; src[i] && i + 1 < n; i++) dst[i] = (src[i] == '\t' || src[i] == '\r' || src[i] == '\n') ? ' ' : src[i];
    dst[i] = 0;
}

static void emit_track(nsn_lib_emit_t emit, void *ctx, int i)
{
    const pc_track_t *t = &s_lib.tracks[i];
    const char *p = pc_str(&s_lib, t->path), *b = strrchr(p, '/');
    char f[160], ti[128], ar[96], al[128], pa[160], line[800];
    clean(f, sizeof f, b ? b + 1 : p); clean(ti, sizeof ti, pc_str(&s_lib, t->title)); clean(ar, sizeof ar, pc_str(&s_lib, t->artist)); clean(al, sizeof al, pc_str(&s_lib, t->album)); clean(pa, sizeof pa, p);
    snprintf(line, sizeof line, "lib t\t%d\t%s\t%s\t%s\t%s\t%s", i, f, ti, ar, al, pa);
    emit(ctx, line);
}

/* case-insensitive for ASCII, exact bytes for the rest (CJK needs no case) */
static bool has(const char *hay, const char *needle)
{
    const size_t n = strlen(needle);
    if (!n) return true;
    for (; *hay; hay++) {
        size_t k = 0;
        while (k < n && hay[k] && tolower((unsigned char)hay[k]) == tolower((unsigned char)needle[k])) k++;
        if (k == n) return true;
    }
    return false;
}

static void cmd_ls(char *args, nsn_lib_emit_t emit, void *ctx)
{
    int off = 0, lim = 200;
    char *p = args ? args : "";
    while (*p == ' ') p++;
    if (isdigit((unsigned char)*p)) {                                    /* ls <offset> <limit> <path> */
        char *e; off = (int)strtol(p, &e, 10); lim = (int)strtol(e, &e, 10); p = e;
        while (*p == ' ') p++;
        if (lim <= 0 || lim > 1000) lim = 200;
    }
    char path[200];
    if (!*p) strcpy(path, CARD); else if (!norm_path(p, path, sizeof path)) { emit(ctx, "lib: refused bad path"); return; }
    char line[640];
    nsn_lib_lock();
    int f = -1, first, count, nchild;
    if (strcmp(path, CARD) && (f = pc_library_find_folder(&s_lib, path)) < 0) { nsn_lib_unlock(); emit(ctx, "lib: refused not in the index"); return; }
    pc_library_level(&s_lib, f, &first, &count, &nchild);
    if (off < 0 || off > count) off = count;
    int show = count - off < lim ? count - off : lim;
    snprintf(line, sizeof line, "lib ls own=%d dirs=%d total=%d offset=%d shown=%d", count, nchild, (int)(f < 0 ? s_lib.n : s_lib.folders[f].sub_count), off, show);
    emit(ctx, line);
    for (int c = pc_library_first_child(&s_lib, f); c >= 0; c = pc_library_next_sibling(&s_lib, c, f)) {
        char nm[160]; clean(nm, sizeof nm, pc_str(&s_lib, s_lib.folders[c].name));
        snprintf(line, sizeof line, "lib d\t%d\t%s", (int)s_lib.folders[c].sub_count, nm);
        emit(ctx, line);
    }
    for (int i = first + off; i < first + off + show; i++) emit_track(emit, ctx, i);
    nsn_lib_unlock();
}

static void cmd_find(char *args, nsn_lib_emit_t emit, void *ctx)
{
    char *w[6] = { 0 }; int nw = 0;
    for (char *p = args ? strtok(args, " ") : NULL; p && nw < 6; p = strtok(NULL, " ")) w[nw++] = p;
    if (!nw) { emit(ctx, "lib: refused what to look for"); return; }
    char line[96];
    int total = 0, shown = 0, hits[50];
    nsn_lib_lock();
    for (int i = 0; i < s_lib.n; i++) {
        const pc_track_t *t = &s_lib.tracks[i];
        const char *p = pc_str(&s_lib, t->path), *b = strrchr(p, '/');
        bool all = true;
        for (int k = 0; k < nw && all; k++)
            all = has(pc_str(&s_lib, t->title), w[k]) || has(pc_str(&s_lib, t->artist), w[k]) || has(pc_str(&s_lib, t->album), w[k]) || has(b ? b + 1 : p, w[k]);
        if (!all) continue;
        total++;
        if (shown < 50) hits[shown++] = i;
    }
    snprintf(line, sizeof line, "lib find n=%d shown=%d", total, shown);
    emit(ctx, line);
    for (int k = 0; k < shown; k++) emit_track(emit, ctx, hits[k]);
    nsn_lib_unlock();
}

void nsn_lib_cmd(char *args, nsn_lib_emit_t emit, void *ctx)
{
    char *sub = args; char *rest = NULL;
    if (sub) { while (*sub == ' ') sub++; rest = strchr(sub, ' '); if (rest) *rest++ = 0; }
    char line[160];
    if (!sub || !*sub) {
        nsn_lib_lock();
        snprintf(line, sizeof line, "lib state=%s tracks=%d folders=%d done=%d gen=%u skipped=%u", s_scanning ? "scanning" : s_lib.n || s_state == 2 ? "ready" : "none", s_lib.n, s_lib.nfolders, (int)s_done, s_gen, (unsigned)(s_lib.skipped_big + s_lib.skipped_long));
        nsn_lib_unlock();
        emit(ctx, line);
    } else if (!strcmp(sub, "scan")) {
        emit(ctx, nsn_lib_rescan() ? "lib: scanning" : s_scanning ? "lib: refused already scanning" : "lib: refused no card");
    } else if (!strcmp(sub, "ls")) cmd_ls(rest, emit, ctx);
    else if (!strcmp(sub, "find")) cmd_find(rest, emit, ctx);
    else emit(ctx, "lib: refused");
}
