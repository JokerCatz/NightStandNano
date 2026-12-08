// SPDX-License-Identifier: LGPL-2.1-or-later
// Host test of the music library (components/player_core pc_library / pc_shuffle): scan a made-up card, the tree ranges, save / load, the shuffle.
//   cc -O1 -Wall -Icomponents/player_core/include tools/hosttest/lib_test.c components/player_core/src/{pc_library,pc_shuffle,pc_id3,pc_io,pc_utf,pc_rg}.c -lm -o /tmp/lib_test && /tmp/lib_test
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "pc/pc_library.h"
#include "pc/pc_shuffle.h"

static int fails, checks;
#define CK(c) do { checks++; if (!(c)) { fails++; printf("FAIL line %d: %s\n", __LINE__, #c); } } while (0)

static char root[128], cmd0[300];
#include <errno.h>
static void put(const char *rel, const char *body)
{
    char p[300], d[300];
    snprintf(p, sizeof p, "%s/%s", root, rel);
    snprintf(d, sizeof d, "%s", p);
    for (char *c = d + strlen(root) + 1; *c; c++) if (*c == '/') { *c = 0; mkdir(d, 0777); *c = '/'; }
    FILE *f = fopen(p, "wb"); assert(f); fputs(body, f); fclose(f);
}

int main(void)
{
    snprintf(root, sizeof root, "/tmp/nsn_libtest_%d", (int)getpid());
    mkdir(root, 0777);
    put("b_root.mp3", "x"); put("a_root.flac", "x"); put("notes.txt", "x");
    put("Rock/z.mp3", "x"); put("Rock/y.mp3", "x"); put("Rock/Live/l1.ogg", "x"); put("Rock/Live/l2.ogg", "x");
    put("Jazz/j.m4a", "x"); put("Jazz/Empty/readme.txt", "x"); put("Empty/none.txt", "x");
    put("_player/index/junk.mp3", "x"); put("System Volume Information/s.mp3", "x"); put("FOUND.000/f.mp3", "x");

    {   // an ID3v2.3 tag: title, artist, album, year
        unsigned char t[512]; size_t n = 10;
        const char *fr[][2] = { { "TIT2", "Moon River" }, { "TPE1", "Audrey" }, { "TALB", "Breakfast" }, { "TYER", "1961" } };
        for (int i = 0; i < 4; i++) {
            size_t l = strlen(fr[i][1]) + 1;
            memcpy(t + n, fr[i][0], 4); t[n + 4] = t[n + 5] = t[n + 6] = 0; t[n + 7] = (unsigned char)l; t[n + 8] = t[n + 9] = 0; t[n + 10] = 0;
            memcpy(t + n + 11, fr[i][1], l - 1); n += 10 + l;
        }
        memcpy(t, "ID3\3\0\0", 6); size_t body = n - 10; t[6] = t[7] = 0; t[8] = (unsigned char)(body >> 7); t[9] = (unsigned char)(body & 127);
        char p2[300]; snprintf(p2, sizeof p2, "%s/tagged.mp3", root); FILE *fp = fopen(p2, "wb"); fwrite(t, 1, n, fp); fwrite("\xff\xfb\x90\x00", 1, 4, fp); fclose(fp);
    }
    pc_library_set_rules(0xBEEF1234u);
    pc_library_t lib;
    CK(pc_library_scan_card(root, &lib, NULL, NULL) == 0);
    // songs: root a_root.flac b_root.mp3 tagged.mp3 | Jazz: j.m4a | Rock: y.mp3 z.mp3, Rock/Live: l1.ogg l2.ogg  (Empty, Jazz/Empty, _player, System Volume Information, FOUND.000 are not in it)
    CK(lib.n == 8);
    CK(lib.root_own == 3);
    CK(lib.root_nchild == 2);                          // Jazz, Rock (a folder without songs is not a folder)
    CK(lib.nfolders == 3);                             // Jazz, Rock, Rock/Live
    int f, c, nc;
    pc_library_level(&lib, -1, &f, &c, &nc); CK(f == 0 && c == 3 && nc == 2);
    int jazz = pc_library_find_folder(&lib, (snprintf(cmd0, sizeof cmd0, "%s/Jazz", root), cmd0));
    CK(jazz == 0);
    int rock = pc_library_find_folder(&lib, (snprintf(cmd0, sizeof cmd0, "%s/Rock", root), cmd0));
    CK(rock == 1);
    int live = pc_library_find_folder(&lib, (snprintf(cmd0, sizeof cmd0, "%s/Rock/Live", root), cmd0));
    CK(live == 2);
    CK(lib.folders[rock].count == 2 && lib.folders[rock].sub_count == 4 && lib.folders[rock].nsub == 2 && lib.folders[rock].nchild == 1);
    CK(lib.folders[live].parent == rock && lib.folders[rock].parent == -1);
    pc_library_scope(&lib, rock, &f, &c); CK(c == 4);
    for (int i = f; i < f + c; i++) CK(strstr(pc_str(&lib, lib.tracks[i].path), "/Rock/") != NULL);       // the sub-tree is ONE range
    pc_library_scope(&lib, -1, &f, &c); CK(f == 0 && c == 8);                                            // the root: the whole card
    CK(pc_library_first_child(&lib, -1) == jazz && pc_library_next_sibling(&lib, jazz, -1) == rock && pc_library_next_sibling(&lib, rock, -1) == -1);
    CK(pc_library_child(&lib, rock, 0) == live && pc_library_child(&lib, rock, 1) == -1);
    CK(strcmp(pc_str(&lib, lib.tracks[0].title), "a_root") == 0);
    { int ti = pc_library_find(&lib, (snprintf(cmd0, sizeof cmd0, "%s/tagged.mp3", root), cmd0)); CK(ti >= 0 && !strcmp(pc_str(&lib, lib.tracks[ti].title), "Moon River") && !strcmp(pc_str(&lib, lib.tracks[ti].artist), "Audrey") && !strcmp(pc_str(&lib, lib.tracks[ti].album), "Breakfast") && lib.tracks[ti].date / 10000 == 1961); }                                        // no tag: the file name is the title
    CK(pc_library_find(&lib, (snprintf(cmd0, sizeof cmd0, "%s/Rock/y.mp3", root), cmd0)) >= 0);
    CK(pc_library_find(&lib, "/nope.mp3") == -1);
    for (int i = 0; i < lib.n; i++) CK(strstr(pc_str(&lib, lib.tracks[i].path), "_player") == NULL && strstr(pc_str(&lib, lib.tracks[i].path), "System Volume") == NULL && strstr(pc_str(&lib, lib.tracks[i].path), "FOUND") == NULL);
    CK(pc_library_skip_top("_PLAYER") && pc_library_skip_top("Android") && pc_library_skip_top("FOUND.012") && !pc_library_skip_top("Music") && !pc_library_skip_top("FOUND.01"));
    CK(pc_library_card_has_music(root));

    // save / load round trip, then damaged files are refused
    char idx[200]; snprintf(idx, sizeof idx, "%s/library.bin", "/tmp");
    snprintf(idx, sizeof idx, "%s.bin", root);
    CK(pc_library_save(&lib, idx) == 0);
    pc_library_t b;
    CK(pc_library_load(&b, idx) == 0);
    CK(b.rules_hash == 0xBEEF1234u && lib.rules_hash == 0xBEEF1234u);                                     // the rules the index was made with come back
    CK(b.n == lib.n && b.nfolders == lib.nfolders && b.root_own == lib.root_own && b.root_nchild == lib.root_nchild && b.pool_len == lib.pool_len);
    CK(memcmp(b.tracks, lib.tracks, sizeof(pc_track_t) * (size_t)b.n) == 0 && memcmp(b.folders, lib.folders, sizeof(pc_folder_t) * (size_t)b.nfolders) == 0);
    pc_library_free(&b);
    { FILE *fp = fopen(idx, "r+b"); fseek(fp, 40, SEEK_SET); fputc(0x55, fp); fclose(fp); }               // a flipped byte inside the folder table / tracks
    int rc = pc_library_load(&b, idx); CK(rc == 0 || rc == -EINVAL); if (!rc) pc_library_free(&b);
    { FILE *fp = fopen(idx, "ab"); fputc(1, fp); fclose(fp); }
    CK(pc_library_load(&b, idx) == -EINVAL);                                                              // size does not match
    CK(pc_library_load(&b, "/tmp/nsn_no_such_index") == -ENOENT);
    remove(idx);

    // shuffle: the weights, the last 20 are never picked while others exist, the scope pick equals the candidate pick
    CK(pc_shuffle_weight(20261201, 20261210) == 4 && pc_shuffle_weight(20261001, 20261210) == 2 && pc_shuffle_weight(20200101, 20261210) == 1 && pc_shuffle_weight(0, 20261210) == 1);
    pc_wscope_t ws; memset(&ws, 0, sizeof ws);
    CK(pc_wscope_build(&ws, &lib, 0, lib.n) == 0 && ws.total == 11 && pc_wscope_fresh(&ws, &lib, 0, lib.n));
    pc_recent_t r; memset(&r, 0, sizeof r);
    int seen[8] = { 0 };
    for (int i = 0; i < 700; i++) { int t = pc_wscope_pick(&ws, &r, (uint32_t)(i * 2654435761u)); CK(t >= 0 && t < 8); seen[t]++; pc_recent_push(&r, t); }
    for (int i = 0; i < 8; i++) CK(seen[i] > 0);
    memset(&r, 0, sizeof r); pc_recent_push(&r, 3); pc_recent_push(&r, 4);
    for (uint32_t k = 0; k < 500; k++) { int t = pc_wscope_pick(&ws, &r, k * 7919u); CK(t != 3 && t != 4); }
    int cand[8]; for (int i = 0; i < 8; i++) cand[i] = i;
    for (uint32_t k = 0; k < 200; k++) CK(pc_wscope_pick(&ws, &r, k * 104729u) == pc_shuffle_pick(&lib, cand, 8, &r, k * 104729u));
    memset(&r, 0, sizeof r); for (int i = 0; i < 8; i++) pc_recent_push(&r, i);                           // all recent: any but the last played
    for (uint32_t k = 0; k < 100; k++) CK(pc_wscope_pick(&ws, &r, k) != 7);
    pc_wscope_free(&ws);
    CK(pc_order_next_range(PC_ORDER_SEQUENTIAL, 2, 3, 4, 0) == 2 && pc_order_next_range(PC_ORDER_SEQUENTIAL, 2, 3, 3, 0) == 4 && pc_order_next_range(PC_ORDER_REPEAT_ONE, 2, 3, 3, 0) == 3);
    pc_library_free(&lib);
    char cmd[200]; snprintf(cmd, sizeof cmd, "rm -rf %s", root); if (system(cmd)) {}
    printf("%d checks, %d failed\n", checks, fails);
    return fails != 0;
}
