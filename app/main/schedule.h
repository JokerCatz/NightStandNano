/* SPDX-License-Identifier: LGPL-2.1-or-later */
/* Scheduled sleep sound (docs/history/schedule-plan.md): up to 5 repeating segments (days, start, end, a noise colour or scene) and 10 excluded ranges.
 * The time logic is sched_logic.h (host-tested); this file keeps the settings in NVS and runs the schedule against the player. */
#pragma once
#include <stddef.h>
#include <stdbool.h>
#include <stdint.h>

void nsn_sched_start(void);                       /* boot: load the settings, start the task */
/* one line each into `emit` (a reply line): `sched` with no argument; the setters answer with one line */
typedef void (*nsn_sched_emit_t)(void *ctx, const char *line);
void nsn_sched_status(nsn_sched_emit_t emit, void *ctx);
/* args of `sched ...` (without the word sched); the answer is emitted as lines */
void nsn_sched_cmd(const char *args, nsn_sched_emit_t emit, void *ctx);
