// SPDX-License-Identifier: LGPL-2.1-or-later
#include "scene.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include "esp_log.h"
#include "esp_heap_caps.h"
#include "pc/pc_io.h"
#include "pc/pc_loop.h"
#include <sys/stat.h>
#include "cJSON.h"
#include "pc/pc_zip.h"
#include "backend_sdec.h"

static const char *TAG = "scene";
#define MAX_LAYERS 3
#define MAXF 4096
#define MEM_MAX (6u * 1024 * 1024)                /* a layer up to this size is loaded into PSRAM; a bigger one is read from the pack while it plays */
typedef struct { uint32_t local_off, size; float vol; char ext[6]; } layer_ref_t;
typedef struct { char name[64]; char zh[64]; int n; layer_ref_t l[MAX_LAYERS]; } scene_t;
static scene_t *s_sc; static int s_nsc;
static pc_zip_entry_t *s_ents; static int s_nents;
static long s_pack_size; static time_t s_pack_mtime;   /* the pack that s_sc came from (reloaded when either changes) */
static const char *s_pack_path;                         /* which file that was (NULL before the first load): the offsets in s_sc are into it */

static void *ps_malloc(size_t n) { return heap_caps_malloc(n, MALLOC_CAP_SPIRAM); }
static void ps_free(void *p) { heap_caps_free(p); }

/* "<sha>.<ext>" of the pack (or the debug scene's unique prefix of one) -> its stored entry; ogg / mp3 / flac only */
static bool find_sound(const char *sha, layer_ref_t *out)
{
    size_t k = strlen(sha);
    if (k < 8) return false;
    const pc_zip_entry_t *hit = NULL;
    for (int i = 0; i < s_nents; i++) {
        const char *nm = s_ents[i].name, *dot = strrchr(nm, '.');
        if (!dot || strncmp(nm, sha, k) || (dot - nm) < (long)k) continue;
        if (strcasecmp(dot, ".ogg") && strcasecmp(dot, ".mp3") && strcasecmp(dot, ".flac")) continue;
        if (s_ents[i].method != 0) continue;           /* the pack is stored; a compressed sound cannot be read in place */
        if (hit) return false;                          /* a prefix that names two sounds */
        hit = &s_ents[i];
    }
    if (!hit) return false;
    out->local_off = hit->local_off; out->size = hit->usize;
    snprintf(out->ext, sizeof out->ext, "%s", strrchr(hit->name, '.'));
    return true;
}

static void set_str(char *dst, size_t n, const cJSON *o, const char *k)
{
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(o, k);
    snprintf(dst, n, "%s", cJSON_IsString(v) && v->valuestring ? v->valuestring : "");
}

/* default_scenes.json: {"scenes":[{"en_name","zh_tw_name","resolved_sounds":[{"sha256","volume"}...]}...]} -> s_sc (scenes without a playable layer dropped) */
static void parse_scenes(const char *json, uint32_t len)
{
    cJSON_Hooks h = { .malloc_fn = ps_malloc, .free_fn = ps_free };
    cJSON_InitHooks(&h);                                /* thousands of small nodes: PSRAM, never the internal heap */
    cJSON *root = cJSON_ParseWithLength(json, len);
    const cJSON *arr = root ? cJSON_GetObjectItemCaseSensitive(root, "scenes") : NULL;
    int cap = cJSON_IsArray(arr) ? cJSON_GetArraySize(arr) : 0;
    s_sc = cap ? heap_caps_calloc((size_t)cap + 1, sizeof *s_sc, MALLOC_CAP_SPIRAM) : NULL;   /* + 1: room for the debug scene */
    const cJSON *sc;
    if (s_sc) cJSON_ArrayForEach(sc, arr) {
        scene_t *s = &s_sc[s_nsc]; memset(s, 0, sizeof *s);
        set_str(s->name, sizeof s->name, sc, "en_name");
        set_str(s->zh, sizeof s->zh, sc, "zh_tw_name");
        if (!s->name[0]) snprintf(s->name, sizeof s->name, "%s", s->zh[0] ? s->zh : "?");
        const cJSON *res = cJSON_GetObjectItemCaseSensitive(sc, "resolved_sounds"), *snd;
        cJSON_ArrayForEach(snd, res) {
            if (s->n >= MAX_LAYERS) break;
            const cJSON *sha = cJSON_GetObjectItemCaseSensitive(snd, "sha256"), *vol = cJSON_GetObjectItemCaseSensitive(snd, "volume");
            if (!cJSON_IsString(sha) || !find_sound(sha->valuestring, &s->l[s->n])) continue;
            s->l[s->n].vol = cJSON_IsNumber(vol) ? (float)vol->valuedouble : 1.0f;
            s->n++;
        }
        if (s->n) s_nsc++;
    }
    cJSON_Delete(root);
}

static char s_dbg_scene[200];                    /* UART test scene (RAM only): appended after the pack's */
void nsn_scene_debug_add(const char *spec) { snprintf(s_dbg_scene, sizeof s_dbg_scene, "%s", spec); s_pack_size = -1; }

/* "name|<sha prefix>:vol|..." -> one more scene */
static void add_debug_scene(void)
{
    if (!s_dbg_scene[0] || !s_sc) return;
    char line[sizeof s_dbg_scene]; snprintf(line, sizeof line, "%s", s_dbg_scene);
    scene_t *s = &s_sc[s_nsc]; memset(s, 0, sizeof *s);
    char *sv, *t = strtok_r(line, "|", &sv);
    if (!t) return;
    snprintf(s->name, sizeof s->name, "%s", t);
    while ((t = strtok_r(NULL, "|", &sv)) && s->n < MAX_LAYERS) {
        char *c = strrchr(t, ':');
        float v = c ? (float)atof(c + 1) : 1.0f;
        if (c) *c = 0;
        if (!find_sound(t, &s->l[s->n])) { ESP_LOGW(TAG, "debug scene: no single sound %s in the pack", t); continue; }
        s->l[s->n++].vol = v;
    }
    if (s->n) s_nsc++;
}

static void drop_all(void)
{
    heap_caps_free(s_sc); s_sc = NULL; s_nsc = 0;
    if (s_ents) pc_zip_free(s_ents, s_nents);
    s_ents = NULL; s_nents = 0;
}

const char *nsn_scene_pack(void)
{
    struct stat st;
    if (stat(NSN_SCENE_PACK_NANO, &st) == 0) return NSN_SCENE_PACK_NANO;
    if (stat(NSN_SCENE_PACK, &st) == 0) return NSN_SCENE_PACK;
    return NULL;
}

int nsn_scene_load(void)
{
    struct stat st;
    const char *path = nsn_scene_pack();
    if (!path || stat(path, &st) != 0) { drop_all(); s_pack_size = 0; return 0; }
    if (s_sc && path == s_pack_path && st.st_size == s_pack_size && st.st_mtime == s_pack_mtime) return s_nsc;
    drop_all();
    s_pack_path = path; s_pack_size = st.st_size; s_pack_mtime = st.st_mtime;
    FILE *f = fopen(path, "rb");
    pc_reader_t r;
    if (!f || pc_reader_file(&r, f) != 0) { if (f) fclose(f); ESP_LOGW(TAG, "cannot open %s", path); return 0; }
    uint8_t *json = NULL; uint32_t len = 0;
    if (pc_zip_open(&r, &s_ents, &s_nents) != 0) { s_ents = NULL; s_nents = 0; ESP_LOGW(TAG, "%s is not a zip", path); }
    const pc_zip_entry_t *e = s_ents ? pc_zip_find(s_ents, s_nents, "default_scenes.json") : NULL;
    if (e && pc_zip_extract(&r, e, &json, &len) == 0) parse_scenes((const char *)json, len);
    else if (s_ents) ESP_LOGW(TAG, "no default_scenes.json in the pack");
    free(json);
    fclose(f);
    if (!s_sc && s_dbg_scene[0]) s_sc = heap_caps_calloc(1, sizeof *s_sc, MALLOC_CAP_SPIRAM);
    add_debug_scene();
    ESP_LOGI(TAG, "pack: %d entries, %d scene(s)", s_nents, s_nsc);
    return s_nsc;
}
const char *nsn_scene_name(int i) { return i >= 0 && i < s_nsc ? s_sc[i].name : NULL; }
const char *nsn_scene_name_zh(int i) { return i >= 0 && i < s_nsc ? s_sc[i].zh : NULL; }

/* Each layer loops through JukeDial's pc_loop: the output runs a crossfade behind the decoder and the end of a pass is blended into the start of the next
 * one, so the seam is a short equal-power crossfade instead of a cut. A small sound is in PSRAM, so "starting over" is an open from memory at offset 0; a big one
 * is read from the pack (its own FILE per scene, only the audio thread reads it).
 * Two ways to get the next pass, chosen by s_spare:
 *   rewind (default): the ended decoder is closed and reopened in place; one decoder per layer exists at any time (no extra internal RAM).
 *   spare: pc_loop keeps a second decoder open around the seam and swaps (no open on the audio thread at the seam, but two decoders per layer). */
#define XFADE_MS 50
static volatile int s_xfade_ms = XFADE_MS;       /* debug: 0 = a hard cut (what the old close-and-reopen did), to compare */
void nsn_scene_debug_xfade(int ms) { s_xfade_ms = ms >= 0 ? ms : XFADE_MS; }
typedef struct { uint8_t *mem; size_t len; const pc_backend_t *be; pc_reader_t r, pack; uint32_t base; float vol; pc_loop_t *loop; int seams, dead; } layer_t;
typedef struct { void *h; layer_t *l; uint32_t rate; uint64_t played; } dec_t;
typedef struct { int n; uint32_t rate; uint64_t frames; layer_t l[MAX_LAYERS]; float *tmp; FILE *pack; } mix_t;

/* a big layer: its bytes are [base, base + len) of the pack */
static int pack_read(void *u, uint32_t off, void *buf, uint32_t n)
{
    layer_t *l = u;
    if (off >= l->len) return 0;
    if (n > l->len - off) n = (uint32_t)(l->len - off);
    return l->pack.read(l->pack.u, l->base + off, buf, n);
}
static volatile int s_looplen_ms;               /* debug: a pass ends after this long (0 = at the end of the file) */
static volatile bool s_spare;                   /* debug: use pc_loop's second decoder instead of the rewind */
void nsn_scene_debug_looplen(int ms) { s_looplen_ms = ms > 0 ? ms : 0; }
void nsn_scene_debug_spare(bool on) { s_spare = on; }

static int dec_open(dec_t *d)
{
    d->played = 0;
    if (d->l->be->open(&d->h, &d->l->r, 0) != 0) { d->h = NULL; return -1; }
    d->rate = d->l->be->rate(d->h);
    return 0;
}
static int src_open(void *ctx, void **dec, uint32_t *rate)
{
    dec_t *d = heap_caps_calloc(1, sizeof *d, MALLOC_CAP_SPIRAM);
    if (!d) return -1;
    d->l = ctx;
    if (dec_open(d) != 0) { heap_caps_free(d); return -1; }
    *rate = d->rate; *dec = d;
    return 0;
}
static int src_read(void *dec, float *stereo, int frames)
{
    dec_t *d = dec;
    if (s_looplen_ms > 0) {
        int64_t left = (int64_t)s_looplen_ms * d->rate / 1000 - (int64_t)d->played;
        if (left <= 0) return 0;
        if (frames > left) frames = (int)left;
    }
    int n = d->l->be->render(d->h, stereo, frames);
    if (n <= 0) return 0;
    d->played += (uint64_t)n;
    return n;
}
static void src_close(void *dec)
{
    dec_t *d = dec;
    if (d->h) d->l->be->close(d->h);
    heap_caps_free(d);
}
static int src_rewind(void *dec)
{
    dec_t *d = dec;
    ESP_LOGI(TAG, "layer pass ended after %.1f s", (double)d->played / (d->rate ? d->rate : 1));
    d->l->be->close(d->h); d->h = NULL;
    return dec_open(d);
}

static int scene_open(void **h, const pc_reader_t *r, uint32_t off)
{
    int idx = (int)(intptr_t)r->u;
    if (!s_nsc) nsn_scene_load();
    if (idx < 0 || idx >= s_nsc) return -1;
    mix_t *m = heap_caps_calloc(1, sizeof *m, MALLOC_CAP_SPIRAM);
    if (!m) return -1;
    m->tmp = heap_caps_malloc(MAXF * 2 * sizeof(float), MALLOC_CAP_SPIRAM);
    scene_t *s = &s_sc[idx];
    pc_reader_t pack;
    m->pack = s_pack_path ? fopen(s_pack_path, "rb") : NULL;
    if (!m->pack || pc_reader_file(&pack, m->pack) != 0) { ESP_LOGW(TAG, "cannot open %s", s_pack_path); if (m->pack) fclose(m->pack); heap_caps_free(m->tmp); heap_caps_free(m); return -1; }
    for (int i = 0; i < s->n && m->tmp; i++) {
        layer_t *l = &m->l[m->n]; memset(l, 0, sizeof *l);
        const layer_ref_t *ref = &s->l[i];
        pc_zip_entry_t ze = { .local_off = ref->local_off, .csize = ref->size, .usize = ref->size };
        uint32_t base;
        if (pc_zip_data_offset(&pack, &ze, &base) != 0) { ESP_LOGW(TAG, "layer %d: bad entry in the pack", i); continue; }
        l->be = !strcasecmp(ref->ext, ".mp3") ? &pc_backend_mp3 : !strcasecmp(ref->ext, ".flac") ? &pc_backend_flac : &backend_ogg;
        l->len = ref->size; l->base = base; l->pack = pack;
        if (ref->size <= MEM_MAX && (l->mem = heap_caps_malloc(ref->size ? ref->size : 1, MALLOC_CAP_SPIRAM))) {
            if (pack.read(pack.u, base, l->mem, ref->size) != (int)ref->size) { ESP_LOGW(TAG, "layer %d: read failed", i); heap_caps_free(l->mem); l->mem = NULL; continue; }
            pc_reader_mem(&l->r, l->mem, ref->size);
        } else {
            l->r = (pc_reader_t){ .read = pack_read, .size = ref->size, .u = l };   /* bigger than MEM_MAX (or no PSRAM): straight from the pack */
        }
        pc_reader_set_ext(&l->r, ref->ext);
        l->vol = ref->vol;
        pc_layer_src_t src = { .open = src_open, .read = src_read, .close = src_close, .rewind = s_spare ? NULL : src_rewind, .ctx = l };
        l->loop = pc_loop_create(&src, (uint32_t)s_xfade_ms);
        if (!l->loop) { ESP_LOGW(TAG, "layer %d (%s, %lu bytes): cannot decode", i, ref->ext, (unsigned long)ref->size); heap_caps_free(l->mem); l->mem = NULL; continue; }
        uint32_t rt = pc_loop_rate(l->loop);
        if (!m->rate) m->rate = rt;
        if (rt != m->rate) { ESP_LOGW(TAG, "layer %d is %lu Hz, scene is %lu Hz: skipped", i, (unsigned long)rt, (unsigned long)m->rate); pc_loop_destroy(l->loop); l->loop = NULL; heap_caps_free(l->mem); l->mem = NULL; continue; }
        ESP_LOGI(TAG, "layer %d: %s %lu bytes %s, vol %.2f", i, ref->ext, (unsigned long)ref->size, l->mem ? "in PSRAM" : "from the pack", (double)l->vol);
        m->n++;
    }
    if (!m->n) { fclose(m->pack); heap_caps_free(m->tmp); heap_caps_free(m); return -1; }
    ESP_LOGI(TAG, "scene \"%s\": %d layer(s) at %lu Hz, %s", s->name, m->n, (unsigned long)m->rate, s_spare ? "spare decoder" : "rewind");
    *h = m;
    return 0;
}

static int scene_render(void *h, float *out, int frames)
{
    mix_t *m = h;
    if (frames > MAXF) frames = MAXF;
    memset(out, 0, (size_t)frames * 2 * sizeof(float));
    for (int i = 0; i < m->n; i++) {
        layer_t *l = &m->l[i];
        if (l->dead) continue;
        if (pc_loop_render(l->loop, m->tmp, frames) < frames) { ESP_LOGW(TAG, "layer %d cannot go on", i); l->dead = 1; continue; }
        for (int k = 0; k < frames * 2; k++) out[k] += m->tmp[k] * l->vol;
        if (pc_loop_seams(l->loop) != l->seams) { l->seams = pc_loop_seams(l->loop); ESP_LOGI(TAG, "layer %d: seam %d", i, l->seams); }
    }
    for (int k = 0; k < frames * 2; k++) { if (out[k] > 1.0f) out[k] = 1.0f; else if (out[k] < -1.0f) out[k] = -1.0f; }
    m->frames += (uint64_t)frames;
    return frames;
}
static uint32_t scene_rate(void *h) { return ((mix_t *)h)->rate; }
static int32_t scene_len(void *h) { return -1; }
static int32_t scene_pos(void *h) { mix_t *m = h; return (int32_t)(m->frames * 1000 / m->rate); }
static void scene_close(void *h)
{
    mix_t *m = h;
    for (int i = 0; i < m->n; i++) { pc_loop_destroy(m->l[i].loop); heap_caps_free(m->l[i].mem); }
    if (m->pack) fclose(m->pack);
    heap_caps_free(m->tmp); heap_caps_free(m);
}
const pc_backend_t nsn_scene_backend = { .open = scene_open, .render = scene_render, .rate = scene_rate, .length_ms = scene_len, .position_ms = scene_pos, .close = scene_close, .name = "Scene" };
