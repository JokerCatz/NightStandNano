// SPDX-License-Identifier: LGPL-2.1-or-later
#pragma once
/* PCM sample formats. Inside the player the ring holds "left-justified int32": a 24-bit sample in the top 24 bits (a 16-bit source is shifted up
 * by 16, so it comes out of a 16-bit output unchanged). Each output takes what it needs from the top: the USB DAC writes 24 bits (or 32, the low byte
 * zero), Bluetooth / Auracast get 16 bits through nsn_s32_to_s16() (rounded; TPDF dither when the sample has bits below the 16th). Pure, header only
 * (tested on the PC by tools/hosttest/pcm_test.c). Same scheme as JukeDial's pc_f32_to_s32 / pc_f32_to_s16_tpdf. */
#include <stdint.h>

/* float (full scale +-1.0, already multiplied by the gain) -> left-justified 24-bit in an int32: x 2^23, rounded, clipped, shifted up 8 */
static inline int32_t nsn_f32_to_s24l(float v)
{
    v *= 8388608.0f;
    int32_t i = v >= 8388607.0f ? 8388607 : v <= -8388608.0f ? -8388608 : (int32_t)(v + (v >= 0 ? 0.5f : -0.5f));
    return i * 256;
}

/* left-justified int32 -> int16. A sample whose low 16 bits are zero (every 16-bit source, digital silence) is exact; others get TPDF dither
 * (two uniform 16-bit values, triangular +-1 LSB of the 16-bit output) so the truncation error is noise, not distortion. *rng: xorshift32 state, never 0. */
static inline int16_t nsn_s32_to_s16(int32_t v, uint32_t *rng)
{
    int64_t x = v;
    if (v & 0xFFFF) {
        uint32_t r = *rng; r ^= r << 13; r ^= r >> 17; r ^= r << 5; *rng = r;
        x += (int64_t)(r & 0xFFFF) + (int64_t)(r >> 16) - 65536;
    }
    x = (x + 0x8000) >> 16;
    return x > 32767 ? 32767 : x < -32768 ? -32768 : (int16_t)x;
}
