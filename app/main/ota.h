/* SPDX-License-Identifier: LGPL-2.1-or-later */
/* Over-the-air update: the running slot, its rollback state, the self-check that marks a new image good (docs/ota-plan.md). */
#pragma once
#include <stddef.h>
#include <stdbool.h>
#include "esp_err.h"

/* Start the self-check: 30 s after boot a new image (state "pending verify") is marked valid; a reset before that sends the bootloader back to the old slot. */
void nsn_ota_boot(void);
/* "ota_0" / "ota_1" (the slot that runs), "" when unknown */
const char *nsn_ota_slot(void);
/* "valid" | "pending" | "new" (not yet verified) | "invalid" | "aborted" | "undefined" (first image, written over the wire) */
const char *nsn_ota_state(void);
/* the other slot's app version ("" when it holds no image), its name in `other` */
void nsn_ota_other(char *other, size_t on, char *ver, size_t vn);

/* Update from the SD card: /sdcard/_player/update/<file> (empty name = the first *-app.bin in that folder) with its line in SHA256SUMS next to it.
 * Starts a task and returns at once (ESP_ERR_INVALID_STATE when a job runs); progress with nsn_ota_job(). `force` also takes an equal or older version. */
esp_err_t nsn_ota_card(const char *file, bool force);
void nsn_ota_cancel(void);
/* "job=<idle|write|verify|reboot|done|fail> done=<bytes> total=<bytes> pct=<n> kbps=<n> err=<why>" (err is a single word, "_" for spaces) */
void nsn_ota_job(char *out, size_t n);
/* From the latest GitHub release: get=false only asks which version is the latest (nsn_ota_latest), get=true also downloads, checks and writes it, then restarts. */
esp_err_t nsn_ota_net(bool get, bool force);
/* "latest=<version or _> avail=<0|1>" from the last check */
void nsn_ota_latest(char *out, size_t n);
