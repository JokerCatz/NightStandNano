// SPDX-License-Identifier: LGPL-2.1-or-later
#pragma once
/* A cheap look at what is on the TF card, run in the background after every mount (boot, a card put in later, a format). Nothing big is read:
 * the scene pack is checked through its zip directory only, never decoded. It finds what would otherwise fail without a word:
 *   dir      _player/, config/, logs/ or sleep/ missing and cannot be made (a card that does not take writes)
 *   wifi     _player/config/wifi.txt there but without a usable ssid= / pass= (ssid 1-32 bytes, pass empty or 8-63)
 *   radio    _player/config/radio.txt lines the radio list does not take (name|http(s)://...), more than 40 stations, or a file too big to be read whole
 *   scenes   the scene pack (_player/sleep/library_nano.muk, else library.muk) there but not a zip, or without default_scenes.json (no pack at all is fine: no scenes)
 *   rom      _player/roms/ym2608_adpcm_rom.bin there but not 8192 bytes
 * Missing folders are made (as the format does). Problems go to the events list ("card: ..."), to `st` ("cc": count, -1 = not checked) and to `cardcheck`;
 * the LED shows a yellow pulse for a few seconds after a check that found something (the page says what). A card that is there but cannot be read at all
 * is not this module's: that is the LED's 5 red blinks and cardfmt. */
#include <stdbool.h>
#define NSN_CC_MAX 8
void nsn_cardcheck_start(void);                 /* run (again) in the background; a run in progress finishes first */
int  nsn_cardcheck_count(void);                 /* problems of the last finished run; -1 = none finished since the last mount */
const char *nsn_cardcheck_problem(int i);       /* "<kind> <detail>", NULL out of range */
bool nsn_cardcheck_running(void);
bool nsn_cardcheck_led(void);                   /* true while the LED should show the "look at the page" pulse */
