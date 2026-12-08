// SPDX-License-Identifier: LGPL-2.1-or-later
#pragma once
/* The music library of the card (components/player_core pc_library): a tree index with ID3 titles, kept in PSRAM and in /sdcard/_player/index/library.bin.
 * Loaded at boot; a missing or damaged index with music on the card starts a scan in the background (a task with its stack in PSRAM). A scan builds
 * a new library next to the old one and swaps it in, so the old one stays usable meanwhile. Readers take the lock (nsn_lib_lock) for as long as they hold
 * pointers into the library. The player plays a folder as the range of tracks the index stores for it (nsn_lib_range), and the shuffle is weighted. */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "pc/pc_library.h"
#include "pc/pc_shuffle.h"

void nsn_lib_start(void);                                  /* after the card mount: load the index, or scan when there is none */
bool nsn_lib_ready(void);                                  /* an index is loaded (it may be replaced by a scan in progress) */
bool nsn_lib_scanning(void);
bool nsn_lib_rescan(void);                                 /* false: no card or already scanning */
unsigned nsn_lib_gen(void);                                /* counts every swap of the library */
void nsn_lib_lock(void);
void nsn_lib_unlock(void);
const pc_library_t *nsn_lib(void);                         /* the library (hold the lock while using it) */

/* the folder at `path` ("/sdcard" is the whole card): the range of its tracks (own songs and everything below). false: not in the index */
bool nsn_lib_range(const char *path, int *first, int *count);
/* track `i` (an absolute index) -> its path; false when out of range or the path does not fit */
bool nsn_lib_track_path(int i, char *out, size_t n);
/* the track number of this exact path inside [first, first + count); -1 none */
int  nsn_lib_find_in(const char *path, int first, int count);
/* weighted random pick inside [first, first + count) that avoids the tracks in `recent` (absolute indices); -1 when empty */
int  nsn_lib_pick(int first, int count, const pc_recent_t *recent);

typedef void (*nsn_lib_emit_t)(void *ctx, const char *line);
/* `lib` command: status, `scan`, `ls [path] [offset] [limit]`, `find <words>` (see docs/commands.md) */
void nsn_lib_cmd(char *args, nsn_lib_emit_t emit, void *ctx);
