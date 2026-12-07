// SPDX-License-Identifier: LGPL-2.1-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { present, watching, hbDue, idleExpired, idleTimes, IDLE_LIMIT_MS, HB_EVERY_MS, HB_MIN_GAP_MS } from "../src/js/lib/idle.js";

const L = IDLE_LIMIT_MS, t0 = 1_800_000_000_000;

test("the times", () => { assert.equal(L, 20 * 60 * 1000); assert.equal(HB_EVERY_MS, 30000); assert.equal(HB_MIN_GAP_MS, 5000); });

test("present: an action within the limit, or looking at the now-playing page", () => {
  assert.equal(present(t0 + 1000, t0, false, "settings", L), true);          // acted a second ago, even on a hidden page
  assert.equal(present(t0 + L - 1, t0, true, "settings", L), true);
  assert.equal(present(t0 + L, t0, true, "settings", L), false);             // a visible page that is not the now-playing one does not count
  assert.equal(present(t0 + 5 * L, t0, true, "now", L), true);               // watching the spectrum, no taps
  assert.equal(present(t0 + 5 * L, t0, true, "now/lyrics", L), true);
  assert.equal(present(t0 + 5 * L, t0, false, "now", L), false);             // the Now page in a hidden tab is not being watched
  assert.equal(watching(true, "music"), false);
});

test("hbDue: visible, present, and the last one old enough", () => {
  assert.equal(hbDue(t0 + 30000, t0, true, true, HB_EVERY_MS), true);
  assert.equal(hbDue(t0 + 29999, t0, true, true, HB_EVERY_MS), false);
  assert.equal(hbDue(t0 + 90000, t0, false, true, HB_EVERY_MS), false);      // hidden: nothing is sent
  assert.equal(hbDue(t0 + 90000, t0, true, false, HB_EVERY_MS), false);      // not present: nothing is sent
  assert.equal(hbDue(t0, 0, true, true, HB_EVERY_MS), true);                 // the first one of a connection
  assert.equal(hbDue(t0 + 4999, t0, true, true, HB_MIN_GAP_MS), false);      // an action right after a heartbeat
  assert.equal(hbDue(t0 + 5000, t0, true, true, HB_MIN_GAP_MS), true);
});

test("idleExpired: only a held link, only once the limit has passed", () => {
  assert.equal(idleExpired(t0 + L - 1, t0, L, true), false);
  assert.equal(idleExpired(t0 + L, t0, L, true), true);
  assert.equal(idleExpired(t0 + 9 * L, t0, L, true), true);                  // a tab that was frozen for hours
  assert.equal(idleExpired(t0 + 9 * L, t0, L, false), false);                // nothing to let go of
  assert.equal(idleExpired(t0 - 5000, t0, L, true), false);                  // the clock stepped back
  assert.equal(idleExpired(t0 + L, t0, 0, true), false);                     // no limit
});

test("idleTimes: ?idle=<seconds> shortens everything, in the demo only", () => {
  const def = { limit: L, every: HB_EVERY_MS, gap: HB_MIN_GAP_MS };
  assert.deepEqual(idleTimes(null, true), def);
  assert.deepEqual(idleTimes("3", false), def);
  assert.deepEqual(idleTimes("x", true), def);
  assert.deepEqual(idleTimes("", true), def);
  assert.deepEqual(idleTimes("-2", true), def);
  assert.deepEqual(idleTimes("3", true), { limit: 3000, every: 1000, gap: 500 });
  assert.deepEqual(idleTimes("3600", true), { limit: 3600000, every: 30000, gap: 5000 });
});
