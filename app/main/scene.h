// SPDX-License-Identifier: LGPL-2.1-or-later
#pragma once
/* White-noise scenes: up to 3 looping sounds mixed with per-layer volume, read straight from a scene pack in /sdcard/_player/sleep/:
 *   library_nano.muk   Nano's pack (tools/make_nano_pack.py: every sound MP3 44.1 kHz, so a scene's layers share one rate); used when it is there
 *   library.muk        sleepmixer's own pack (the same file and path as JukeDial): layers whose rate differs from the first are skipped
 * Both are stored (uncompressed) zips: default_scenes.json (the scenes) and "<sha256>.ogg|.mp3|.flac" (the sounds).
 * Nothing is unpacked onto the card: the zip's directory and the scene list are read when the pack changes, a layer of up to 6 MB is loaded into PSRAM,
 * a bigger one is read from the pack while it plays. A scene keeps its first 3 layers that are in the pack (m4a and missing sounds are skipped).
 * A track path "scene:N" (1-based) plays scene N. */
#include <stdbool.h>
#include "pc/pc_backend.h"
#define NSN_SCENE_PACK_NANO "/sdcard/_player/sleep/library_nano.muk"
#define NSN_SCENE_PACK "/sdcard/_player/sleep/library.muk"
const char *nsn_scene_pack(void);               /* the pack on the card: library_nano.muk, else library.muk; NULL when neither is there */
extern const pc_backend_t nsn_scene_backend;
int nsn_scene_load(void);                       /* scene count (re-reads the pack when its size or time changed; 0 = no pack or no playable scene) */
const char *nsn_scene_name(int i);              /* 0-based, NULL out of range: the English name */
const char *nsn_scene_name_zh(int i);           /* 0-based, NULL out of range: the zh-TW name ("" when the pack has none) */
void nsn_scene_debug_looplen(int ms);           /* UART test: every layer's pass ends after ms (0 = off), to hear / measure seams without waiting minutes */
void nsn_scene_debug_spare(bool on);            /* UART test: pc_loop's second decoder instead of the in-place rewind (applies from the next scene start) */
void nsn_scene_debug_add(const char *spec);     /* UART test: one more scene, "name|<sha prefix>:vol|..." from the pack's sounds (RAM only) */
void nsn_scene_debug_xfade(int ms);            /* UART test: crossfade length of the layer loops (default 50; 0 = a cut), from the next scene start */
