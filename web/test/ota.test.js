// SPDX-License-Identifier: LGPL-2.1-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOta, jobBusy, parseStart } from "../src/js/lib/ota.js";

test("parseOta: idle, nothing known yet", () => {
  const o = parseOta(["ota slot=ota_0 state=valid other=ota_1 other_ver=_ latest=_ avail=0 job=idle done=0 total=0 pct=0 kbps=0 err=_"]);
  assert.deepEqual(o, { slot: "ota_0", state: "valid", other: "ota_1", otherVer: "", latest: "", avail: false, job: { phase: "idle", done: 0, total: 0, pct: 0, kbps: 0, err: "" } });
  assert.equal(jobBusy(o.job), false);
});
test("parseOta: a download in progress", () => {
  const o = parseOta(["noise", "ota slot=ota_1 state=pending other=ota_0 other_ver=0.2.6 latest=0.2.7 avail=1 job=download done=1048576 total=5119360 pct=20 kbps=118 err=_"]);
  assert.equal(o.latest, "0.2.7"); assert.equal(o.avail, true); assert.equal(o.otherVer, "0.2.6");
  assert.deepEqual(o.job, { phase: "download", done: 1048576, total: 5119360, pct: 20, kbps: 118, err: "" });
  assert.equal(jobBusy(o.job), true);
});
test("parseOta: a failure carries its word; an older firmware gives null", () => {
  const o = parseOta(["ota slot=ota_0 state=valid other=ota_1 other_ver=_ latest=0.2.6 avail=0 job=fail done=0 total=0 pct=0 kbps=0 err=same_version"]);
  assert.equal(o.job.phase, "fail"); assert.equal(o.job.err, "same_version"); assert.equal(jobBusy(o.job), false);
  assert.equal(parseOta(["?"]), null); assert.equal(parseOta([]), null);
});
test("parseStart", () => {
  assert.equal(parseStart(["ota: started"]), "started"); assert.equal(parseStart(["ota: busy"]), "busy");
  assert.equal(parseStart(["ota: needs `ota get yes [force]`"]), "refused"); assert.equal(parseStart([]), "");
});
