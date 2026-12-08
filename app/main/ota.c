/* SPDX-License-Identifier: LGPL-2.1-or-later */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <dirent.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_system.h"
#include "esp_app_desc.h"
#include "psa/crypto.h"
#include "player.h"
#include "uac_host.h"
#include "wifi.h"
#include "esp_http_client.h"
#include "esp_https_ota.h"
#include "esp_crt_bundle.h"
#include "cJSON.h"
#include "events.h"
#include "esp_log.h"
#include "esp_ota_ops.h"
#include "esp_timer.h"
#include "esp_heap_caps.h"
#include "clock.h"
#include "ota.h"

static const char *TAG = "ota";
#define VERIFY_AFTER_US (30LL * 1000000)

static void verify_cb(void *arg)
{
    (void)arg;
    esp_ota_img_states_t st;
    const esp_partition_t *p = esp_ota_get_running_partition();
    if (p && esp_ota_get_state_partition(p, &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY) {
        esp_err_t e = esp_ota_mark_app_valid_cancel_rollback();
        ESP_LOGI(TAG, "self-check passed after 30 s, the new image is kept (%s)", esp_err_to_name(e));
    }
}

void nsn_ota_boot(void)
{
    static esp_timer_handle_t t;
    const esp_timer_create_args_t a = { .callback = verify_cb, .name = "ota_ok" };
    if (esp_timer_create(&a, &t) == ESP_OK) esp_timer_start_once(t, VERIFY_AFTER_US);
    ESP_LOGI(TAG, "running %s, state %s", nsn_ota_slot(), nsn_ota_state());
}

const char *nsn_ota_slot(void)
{
    const esp_partition_t *p = esp_ota_get_running_partition();
    return p ? p->label : "";
}

const char *nsn_ota_state(void)
{
    esp_ota_img_states_t st;
    const esp_partition_t *p = esp_ota_get_running_partition();
    if (!p || esp_ota_get_state_partition(p, &st) != ESP_OK) return "undefined";
    switch (st) {
    case ESP_OTA_IMG_NEW: return "new";               case ESP_OTA_IMG_PENDING_VERIFY: return "pending";
    case ESP_OTA_IMG_VALID: return "valid";           case ESP_OTA_IMG_INVALID: return "invalid";
    case ESP_OTA_IMG_ABORTED: return "aborted";       default: return "undefined";
    }
}

void nsn_ota_other(char *other, size_t on, char *ver, size_t vn)
{
    if (on) other[0] = 0;
    if (vn) ver[0] = 0;
    const esp_partition_t *p = esp_ota_get_next_update_partition(NULL);
    if (!p) return;
    if (on) strlcpy(other, p->label, on);
    esp_app_desc_t d;
    if (vn && esp_ota_get_partition_description(p, &d) == ESP_OK) strlcpy(ver, d.version, vn);
}

/* ---- the update job: one at a time, shown by nsn_ota_job ---- */
#define UPDATE_DIR "/sdcard/_player/update"
#define CHIP_ID_S31 32                       /* the chip id in the image header (tools/release.py checks the same number) */
#define CHUNK 8192

static struct { char phase[10]; uint32_t done, total; int64_t t0; char err[56]; volatile bool cancel, busy; } J = { .phase = "idle" };
static char s_file[96];

static void fail(const char *why) { snprintf(J.err, sizeof J.err, "%s", why); strcpy(J.phase, "fail"); ESP_LOGE(TAG, "update failed: %s", why); nsn_event("ota failed: %s", why); }

/* 0.2.6 / v0.2.6-1-gabc-dirty -> 0x00MMNNPP; -1 when it is not a version */
static long ver_num(const char *v)
{
    int a = 0, b = 0, c = 0;
    if (*v == 'v') v++;
    if (sscanf(v, "%d.%d.%d", &a, &b, &c) < 2) return -1;
    return ((long)a << 16) | ((long)b << 8) | c;
}

static bool hex_to_bin(const char *h, uint8_t *o)
{
    for (int i = 0; i < 32; i++) {
        unsigned v; char t[3] = { h[2 * i], h[2 * i + 1], 0 };
        if (!t[0] || !t[1] || sscanf(t, "%2x", &v) != 1) return false;
        o[i] = (uint8_t)v;
    }
    return true;
}

/* the SHA-256 for `name` out of "<64 hex>  <name>" lines */
static bool sums_find(const char *sums_path, const char *name, uint8_t *digest)
{
    FILE *f = fopen(sums_path, "r");
    if (!f) return false;
    char l[200]; bool ok = false;
    while (fgets(l, sizeof l, f)) {
        size_t n = strlen(l); while (n && (l[n - 1] == '\n' || l[n - 1] == '\r')) l[--n] = 0;
        if (n < 66) continue;
        const char *nm = l + 64; while (*nm == ' ' || *nm == '*') nm++;
        if (!strcmp(nm, name) && hex_to_bin(l, digest)) { ok = true; break; }
    }
    fclose(f);
    return ok;
}

/* the checks on the first bytes of an image; returns an error word or NULL */
static const char *check_header(const uint8_t *b, size_t n)
{
    if (n < 96 || b[0] != 0xE9) return "not_an_image";
    if ((b[12] | (b[13] << 8)) != CHIP_ID_S31) return "image_for_another_chip";
    if (memcmp(b + 32, "\x32\x54\xcd\xab", 4)) return "no_app_description";
    const esp_app_desc_t *d = (const esp_app_desc_t *)(b + 32), *me = esp_app_get_description();
    if (strncmp(d->project_name, me->project_name, sizeof d->project_name)) return "other_project";
    long nv = ver_num(d->version), cv = ver_num(me->version);
    if (nv < 0) return "bad_version";
    if (cv >= 0 && nv == cv) return "same_version";                    /* only a newer version is ever written: not the same one, not an older one */
    if (cv >= 0 && nv < cv) return "older_version";
    return NULL;
}

static void job_task(void *arg)
{
    (void)arg;
    char path[160], dir_sums[160];
    uint8_t want[32], got[32];
    uint8_t *buf = malloc(CHUNK);
    FILE *f = NULL; esp_ota_handle_t h = 0; bool begun = false;
    psa_hash_operation_t sha = PSA_HASH_OPERATION_INIT; bool hashing = false;
    if (!buf) { fail("no_memory"); goto out; }

    if (!s_file[0]) {                                           /* the first *-app.bin of the folder */
        DIR *d = opendir(UPDATE_DIR);
        if (!d) { fail("no_update_folder"); goto out; }
        for (struct dirent *e; (e = readdir(d));) {
            size_t n = strlen(e->d_name);
            if (n > 8 && !strcmp(e->d_name + n - 8, "-app.bin") && n < sizeof s_file) { strlcpy(s_file, e->d_name, sizeof s_file); break; }
        }
        closedir(d);
        if (!s_file[0]) { fail("no_app_bin_in_update_folder"); goto out; }
    }
    snprintf(path, sizeof path, UPDATE_DIR "/%s", s_file);
    snprintf(dir_sums, sizeof dir_sums, UPDATE_DIR "/SHA256SUMS");
    struct stat st;
    if (stat(path, &st) || !(f = fopen(path, "rb"))) { fail("file_not_found"); goto out; }
    if (!sums_find(dir_sums, s_file, want)) { fail("no_hash_in_SHA256SUMS"); goto out; }
    const esp_partition_t *slot = esp_ota_get_next_update_partition(NULL);
    if (!slot) { fail("no_update_slot"); goto out; }
    if ((uint32_t)st.st_size > slot->size) { fail("larger_than_the_slot"); goto out; }
    J.total = (uint32_t)st.st_size; J.done = 0; J.t0 = esp_timer_get_time(); J.err[0] = 0; strcpy(J.phase, "write");

    size_t n = fread(buf, 1, CHUNK, f);
    const char *bad = check_header(buf, n);
    if (bad) { fail(bad); goto out; }
    nsn_player_stop();                                         /* flash writes stall the cache: nothing may be decoding or feeding the DAC */
    ESP_LOGI(TAG, "updating %s -> %s (%lu bytes)", s_file, slot->label, (unsigned long)J.total);
    if (esp_ota_begin(slot, OTA_WITH_SEQUENTIAL_WRITES, &h) != ESP_OK) { fail("cannot_start_the_write"); goto out; }
    begun = true;
    if (psa_crypto_init() != PSA_SUCCESS || psa_hash_setup(&sha, PSA_ALG_SHA_256) != PSA_SUCCESS) { fail("no_hash"); goto out; }
    hashing = true;
    while (n) {
        if (J.cancel) { fail("cancelled"); goto out; }
        psa_hash_update(&sha, buf, n);
        if (esp_ota_write(h, buf, n) != ESP_OK) { fail("flash_write_failed"); goto out; }
        J.done += n;
        n = fread(buf, 1, CHUNK, f);
        vTaskDelay(1);                                         /* the other tasks (console, Wi-Fi) get their turn */
    }
    if (J.done != J.total) { fail("short_read"); goto out; }
    strcpy(J.phase, "verify");
    size_t hl = 0; hashing = false;
    if (psa_hash_finish(&sha, got, sizeof got, &hl) != PSA_SUCCESS || hl != 32) { fail("no_hash"); goto out; }
    if (memcmp(got, want, 32)) { fail("hash_mismatch"); goto out; }
    esp_err_t e = esp_ota_end(h); begun = false;
    if (e != ESP_OK) { fail(e == ESP_ERR_OTA_VALIDATE_FAILED ? "image_check_failed" : "end_failed"); goto out; }
    if (esp_ota_set_boot_partition(slot) != ESP_OK) { fail("cannot_switch_slot"); goto out; }
    strcpy(J.phase, "reboot");
    ESP_LOGI(TAG, "update written and checked, restarting into %s", slot->label);
    nsn_event("ota written, restarting");
    vTaskDelay(pdMS_TO_TICKS(2500));                           /* the page sees the phase */
    esp_restart();
out:
    if (begun) esp_ota_abort(h);
    if (f) fclose(f);
    if (hashing) psa_hash_abort(&sha);
    free(buf);
    J.busy = false;
    vTaskDelete(NULL);
}

esp_err_t nsn_ota_card(const char *file)
{
    if (J.busy) return ESP_ERR_INVALID_STATE;
    J.busy = true; J.cancel = false; J.done = J.total = 0; J.err[0] = 0; strcpy(J.phase, "check");
    strlcpy(s_file, file ? file : "", sizeof s_file);
    if (xTaskCreate(job_task, "ota", 6144, NULL, 5, NULL) != pdPASS) { J.busy = false; strcpy(J.phase, "idle"); return ESP_ERR_NO_MEM; }
    return ESP_OK;
}

void nsn_ota_cancel(void) { if (J.busy) J.cancel = true; }

void nsn_ota_job(char *out, size_t n)
{
    int64_t el = esp_timer_get_time() - J.t0;
    unsigned kbps = (J.t0 && el > 0 && !strcmp(J.phase, "write")) ? (unsigned)((uint64_t)J.done * 1000000 / 1024 / el) : 0;
    snprintf(out, n, "job=%s done=%lu total=%lu pct=%u kbps=%u err=%s", J.phase, (unsigned long)J.done, (unsigned long)J.total,
             J.total ? (unsigned)((uint64_t)J.done * 100 / J.total) : 0, kbps, J.err[0] ? J.err : "_");
}

/* ---- from the GitHub release (the box fetches and checks it itself) ---- */
#define RELEASE_URL "https://github.com/JokerCatz/NightStandNano/releases/latest/download/"
static struct { char ver[24], name[80], sha[65]; uint32_t size; bool known, newer; } L;   /* what the last check found */
typedef struct { char *b; size_t n, cap; } sink_t;

static esp_err_t on_http(esp_http_client_event_t *e)
{
    sink_t *k = e->user_data;
    if (e->event_id == HTTP_EVENT_ON_DATA && k && esp_http_client_get_status_code(e->client) == 200 && k->n + e->data_len < k->cap) {
        memcpy(k->b + k->n, e->data, e->data_len); k->n += e->data_len; k->b[k->n] = 0;
    }
    return ESP_OK;
}

static esp_http_client_config_t http_cfg(const char *url, sink_t *k)
{
    esp_http_client_config_t c = { .url = url, .crt_bundle_attach = esp_crt_bundle_attach, .timeout_ms = 10000, .max_redirection_count = 6,
                                   .buffer_size = 2048, .buffer_size_tx = 2048, .event_handler = on_http, .user_data = k, .keep_alive_enable = false };
    return c;
}

/* The network the check needs: Wi-Fi up (started here when it is not, waiting up to 20 s for the connection) and the clock set (the box has no RTC; the HTTPS
 * certificate check needs the date, so a check made before the first time sync failed as "not reachable"). NULL, or an error word. */
static const char *net_ready(void)
{
    if (!nsn_wifi_enabled() && nsn_wifi_start() == ESP_ERR_NOT_FOUND) return "no_wifi_credentials";
    if (!nsn_wifi_ensure(20000)) return "no_wifi";
    for (int i = 0; i < 150 && !nsn_clock_valid(); i++) vTaskDelay(pdMS_TO_TICKS(100));
    return nsn_clock_valid() ? NULL : "clock_not_set";
}

/* manifest.json of the latest release -> L; returns an error word or NULL */
static const char *check_latest(void)
{
    L.known = false; L.newer = false;
    { const char *ne = net_ready(); if (ne) return ne; }
    sink_t k = { calloc(1, 8192), 0, 8192 };
    if (!k.b) return "no_memory";
    esp_http_client_config_t c = http_cfg(RELEASE_URL "manifest.json", &k);
    esp_http_client_handle_t h = esp_http_client_init(&c);
    const char *err = NULL;
    if (!h) err = "no_memory";
    else {
        esp_err_t e = esp_http_client_perform(h);
        int st = esp_http_client_get_status_code(h);
        if (e != ESP_OK) { err = "release_not_reachable"; ESP_LOGW(TAG, "check: %s (http status %d, free internal %u)", esp_err_to_name(e), st, (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL)); }
        else if (st != 200) err = "release_not_found";
        esp_http_client_cleanup(h);
    }
    if (!err) {
        cJSON *j = cJSON_Parse(k.b);
        const cJSON *v = j ? cJSON_GetObjectItemCaseSensitive(j, "version") : NULL, *fs = j ? cJSON_GetObjectItemCaseSensitive(j, "files") : NULL, *f;
        err = "bad_manifest";
        if (cJSON_IsString(v) && cJSON_IsArray(fs)) {
            cJSON_ArrayForEach(f, fs) {
                const cJSON *nm = cJSON_GetObjectItemCaseSensitive(f, "name"), *sh = cJSON_GetObjectItemCaseSensitive(f, "sha256"), *sz = cJSON_GetObjectItemCaseSensitive(f, "size");
                size_t n = cJSON_IsString(nm) ? strlen(nm->valuestring) : 0;
                if (n > 8 && !strcmp(nm->valuestring + n - 8, "-app.bin") && cJSON_IsString(sh) && strlen(sh->valuestring) == 64 && cJSON_IsNumber(sz)) {
                    strlcpy(L.ver, v->valuestring, sizeof L.ver); strlcpy(L.name, nm->valuestring, sizeof L.name);
                    strlcpy(L.sha, sh->valuestring, sizeof L.sha); L.size = (uint32_t)sz->valuedouble;
                    long nv = ver_num(L.ver), cv = ver_num(esp_app_get_description()->version);
                    L.known = true; L.newer = nv > cv && cv >= 0; err = NULL;
                    break;
                }
            }
        }
        cJSON_Delete(j);
    }
    free(k.b);
    return err;
}

static void net_task_run(void *arg);
static void net_task(void *arg)
{
    nsn_wifi_hold(1);                                  /* Wi-Fi stays on while the job runs */
    net_task_run(arg);
    nsn_wifi_hold(-1);
    vTaskDelete(NULL);
}
static void net_task_run(void *arg)
{
    bool get = (bool)arg;
    esp_https_ota_handle_t oh = NULL; uint8_t *buf = NULL; bool hashing = false;
    psa_hash_operation_t sha = PSA_HASH_OPERATION_INIT;
    char url[200];
    const char *e = check_latest();
    if (e) { fail(e); goto out; }
    ESP_LOGI(TAG, "latest release %s (%s), running %s: %s", L.ver, L.name, esp_app_get_description()->version, L.newer ? "newer" : "not newer");
    if (!get) { strcpy(J.phase, "idle"); goto out; }
    if (L.size == 0 || L.size > 0x7F0000) { fail("larger_than_the_slot"); goto out; }
    if (!L.newer) { fail(ver_num(L.ver) == ver_num(esp_app_get_description()->version) ? "same_version" : "older_version"); goto out; }
    snprintf(url, sizeof url, RELEASE_URL "%s", L.name);
    sink_t none = { 0 };
    esp_http_client_config_t hc = http_cfg(url, &none);
    hc.event_handler = NULL; hc.user_data = NULL; hc.keep_alive_enable = true;
    esp_https_ota_config_t oc = { .http_config = &hc };
    J.total = L.size; J.done = 0; J.t0 = esp_timer_get_time(); J.err[0] = 0; strcpy(J.phase, "download");
    nsn_player_stop();
    if (esp_https_ota_begin(&oc, &oh) != ESP_OK) { fail("download_failed"); goto out; }
    esp_app_desc_t d;
    if (esp_https_ota_get_img_desc(oh, &d) != ESP_OK) { fail("no_app_description"); goto out; }
    if (strncmp(d.project_name, esp_app_get_description()->project_name, sizeof d.project_name)) { fail("other_project"); goto out; }
    if (ver_num(d.version) != ver_num(L.ver)) { fail("version_differs_from_manifest"); goto out; }
    esp_err_t r;
    while ((r = esp_https_ota_perform(oh)) == ESP_ERR_HTTPS_OTA_IN_PROGRESS) {
        J.done = (uint32_t)esp_https_ota_get_image_len_read(oh);
        if (J.cancel) { fail("cancelled"); goto out; }
    }
    if (r != ESP_OK || !esp_https_ota_is_complete_data_received(oh)) { fail("download_failed"); goto out; }
    J.done = (uint32_t)esp_https_ota_get_image_len_read(oh);
    if (J.done != L.size) { fail("size_differs_from_manifest"); goto out; }
    /* the hash of what is in the slot now, against the manifest (esp_ota_end, inside finish, only checks the image's own digest) */
    strcpy(J.phase, "verify");
    const esp_partition_t *slot = esp_ota_get_next_update_partition(NULL);
    buf = malloc(CHUNK);
    uint8_t want[32], got[32]; size_t hl = 0;
    if (!buf || !slot || !hex_to_bin(L.sha, want) || psa_crypto_init() != PSA_SUCCESS || psa_hash_setup(&sha, PSA_ALG_SHA_256) != PSA_SUCCESS) { fail("no_hash"); goto out; }
    hashing = true;
    for (uint32_t o = 0; o < L.size; o += CHUNK) {
        size_t n = L.size - o < CHUNK ? L.size - o : CHUNK;
        if (esp_partition_read(slot, o, buf, n) != ESP_OK) { fail("flash_read_failed"); goto out; }
        psa_hash_update(&sha, buf, n);
    }
    hashing = false;
    if (psa_hash_finish(&sha, got, sizeof got, &hl) != PSA_SUCCESS || hl != 32 || memcmp(got, want, 32)) { fail("hash_mismatch"); goto out; }
    esp_err_t fe = esp_https_ota_finish(oh); oh = NULL;
    if (fe != ESP_OK) { fail(fe == ESP_ERR_OTA_VALIDATE_FAILED ? "image_check_failed" : "end_failed"); goto out; }
    strcpy(J.phase, "reboot");
    ESP_LOGI(TAG, "update %s downloaded and checked, restarting", L.ver);
    nsn_event("ota %s written, restarting", L.ver);
    nsn_player_stop();                                  /* a USB DAC stream ends properly before the restart */
    nsn_uac_detach();
    vTaskDelay(pdMS_TO_TICKS(2500));
    esp_restart();
out:
    if (oh) esp_https_ota_abort(oh);
    if (hashing) psa_hash_abort(&sha);
    free(buf);
    J.busy = false;
}

/* check: only asks the release what is the latest; get: and downloads it (only when it is newer) */
esp_err_t nsn_ota_net(bool get)
{
    if (J.busy) return ESP_ERR_INVALID_STATE;
    J.busy = true; J.cancel = false; J.done = J.total = 0; J.t0 = 0; J.err[0] = 0; strcpy(J.phase, "check");
    if (xTaskCreate(net_task, "ota_net", 8192, (void *)get, 5, NULL) != pdPASS) { J.busy = false; strcpy(J.phase, "idle"); return ESP_ERR_NO_MEM; }
    return ESP_OK;
}

void nsn_ota_latest(char *out, size_t n)
{
    if (L.known) snprintf(out, n, "latest=%s avail=%d", L.ver, L.newer ? 1 : 0); else snprintf(out, n, "latest=_ avail=0");
}
