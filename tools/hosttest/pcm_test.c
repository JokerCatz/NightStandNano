// SPDX-License-Identifier: LGPL-2.1-or-later
// Host test of app/main/pcm.h:  cc -O1 -I app/main tools/hosttest/pcm_test.c -o /tmp/pcm_test && /tmp/pcm_test
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include "pcm.h"
static int fails;
#define CHECK(c, ...) do { if (!(c)) { fails++; printf("FAIL line %d: ", __LINE__); printf(__VA_ARGS__); printf("\n"); } } while (0)
int main(void)
{
    uint32_t rng = 1;
    /* every 16-bit source value survives: float s/32768 -> s24l -> s16, bit for bit, no dither */
    for (int s = -32768; s <= 32767; s++) {
        int32_t l = nsn_f32_to_s24l((float)s / 32768.0f);
        CHECK(l == s * 65536, "s24l of %d is %d", s, l);
        CHECK(nsn_s32_to_s16(l, &rng) == s, "round trip %d", s);
    }
    CHECK(nsn_f32_to_s24l(1.0f) == 8388607 * 256, "+1.0 clips to full scale");
    CHECK(nsn_f32_to_s24l(-1.0f) == -8388608 * 256, "-1.0");
    CHECK(nsn_f32_to_s24l(5.0f) == 8388607 * 256 && nsn_f32_to_s24l(-5.0f) == -8388608 * 256, "clip");
    CHECK(nsn_f32_to_s24l(0.0f) == 0, "zero");
    /* 24-bit value: the left-justified sample keeps all 24 bits */
    CHECK(nsn_f32_to_s24l(1.0f / 8388608.0f) == 256, "1 LSB of 24 bit");
    /* silence stays silent, an extreme never wraps */
    for (int i = 0; i < 1000; i++) CHECK(nsn_s32_to_s16(0, &rng) == 0, "silence");
    for (int i = 0; i < 100000; i++) { int16_t o = nsn_s32_to_s16(0x7FFFFFFF, &rng); CHECK(o == 32767, "max %d", o); o = nsn_s32_to_s16(INT32_MIN, &rng); CHECK(o == -32768, "min %d", o); }
    /* dither: a constant half-way value comes out as 0/1 with mean = the value (not stuck on one side) */
    double sum = 0; const int N = 200000;
    for (int i = 0; i < N; i++) sum += nsn_s32_to_s16(0x00004000, &rng);       /* 0.25 LSB of 16 bit */
    double mean = sum / N;
    CHECK(fabs(mean - 0.25) < 0.01, "dithered mean of 0.25 LSB is %.4f", mean);
    printf(fails ? "pcm_test: %d FAILED\n" : "pcm_test: all passed\n", fails);
    return fails != 0;
}
