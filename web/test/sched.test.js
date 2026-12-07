// SPDX-License-Identifier: LGPL-2.1-or-later
import { test } from "node:test";
import assert from "node:assert/strict";
import { normTime, parseSched, segLen, segProblem, setCmd, exText, exAddCmd, exDelCmd, weekdayOf, segEmpty } from "../src/js/lib/sched.js";

const seg = i => `sched seg ${i} on=${i === 1 ? 1 : 0} days=${i === 1 ? "1111100" : "0000000"} start=${i === 1 ? "22:30" : "00:00"} end=${i === 1 ? "06:30" : "00:00"} src=${i === 1 ? "noise:brown" : "last"} vol=${i === 1 ? "40" : "keep"}`;
const lines = ["sched on=1 clock=ok tz=CST-8 now=2026-12-07 22:31 active=1 owner=1 next=2026-12-08 22:30", ...[1, 2, 3, 4, 5].map(seg), "sched ex 2026-12-02 00:00 2026-12-06 23:59", "sched ex 2026-12-20 18:00 2026-12-21 09:00"];

test("parseSched: header, five segments, ranges", () => {
  const s = parseSched(lines);
  assert.equal(s.on, true); assert.equal(s.clock, true); assert.equal(s.tz, "CST-8"); assert.equal(s.now, "2026-12-07 22:31"); assert.equal(s.active, 1); assert.equal(s.owner, true); assert.equal(s.next, "2026-12-08 22:30");
  assert.equal(s.segs.length, 5);
  assert.deepEqual(s.segs[0], { on: true, days: [true, true, true, true, true, false, false], start: "22:30", end: "06:30", src: "noise:brown", vol: 40 });
  assert.equal(s.segs[1].vol, -1); assert.equal(segEmpty(s.segs[1]), true); assert.equal(segEmpty(s.segs[0]), false);
  assert.deepEqual(s.ex, [{ from: "2026-12-02 00:00", to: "2026-12-06 23:59" }, { from: "2026-12-20 18:00", to: "2026-12-21 09:00" }]);
});
test("parseSched: no clock, nothing next, an older firmware", () => {
  const s = parseSched(["sched on=0 clock=none tz=CST-8 now=- active=0 owner=0 next=-", ...[1, 2, 3, 4, 5].map(seg)]);
  assert.equal(s.clock, false); assert.equal(s.now, ""); assert.equal(s.next, ""); assert.deepEqual(s.ex, []);
  assert.equal(parseSched(["?"]), null); assert.equal(parseSched(lines.slice(0, 3)), null);
});
test("segment length and the problems that stop a save", () => {
  assert.equal(segLen("22:30", "06:30"), 480); assert.equal(segLen("13:00", "13:05"), 5); assert.equal(segLen("23:58", "00:03"), 5); assert.equal(segLen("10:00", "10:00"), 0);
  const d = [true, false, false, false, false, false, false];
  assert.equal(segProblem({ days: d, start: "22:30", end: "06:30" }), ""); assert.equal(segProblem({ days: d, start: "22:00", end: "22:04" }), "length");
  assert.equal(segProblem({ days: [false, false, false, false, false, false, false], start: "22:30", end: "06:30" }), "days");
});
test("commands", () => {
  assert.equal(setCmd(0, { on: true, days: [true, true, true, true, true, false, false], start: "22:30", end: "06:30", src: "noise:brown", vol: -1 }), "sched set 1 1111100 22:30 06:30 noise:brown keep on");
  assert.equal(setCmd(4, { on: false, days: [false, false, false, false, false, false, true], start: "01:00", end: "02:00", src: "scene:2", vol: 35 }), "sched set 5 0000001 01:00 02:00 scene:2 35 off");
  assert.equal(exAddCmd("2026-12-02", "", "2026-12-06", ""), "sched ex add 2026-12-02 00:00 2026-12-06 23:59");
  assert.equal(exAddCmd("2026-12-02", "18:00", "", "09:00"), "sched ex add 2026-12-02 18:00 2026-12-02 09:00");
  assert.equal(exDelCmd({ from: "2026-12-02 18:00", to: "x" }), "sched ex del 2026-12-02 18:00");
});
test("exText: whole days read as 12/2 ~ 12/6, partial ones carry the times", () => {
  assert.deepEqual(exText({ from: "2026-12-02 00:00", to: "2026-12-06 23:59" }), { text: "12/2 ~ 12/6", whole: true });
  assert.deepEqual(exText({ from: "2026-12-02 00:00", to: "2026-12-02 23:59" }), { text: "12/2", whole: true });
  assert.deepEqual(exText({ from: "2026-12-20 18:00", to: "2026-12-21 09:00" }), { text: "12/20 18:00 ~ 12/21 09:00", whole: false });
});
test("weekdayOf: Monday is 0", () => { assert.equal(weekdayOf("2026-12-07 22:30"), 0); assert.equal(weekdayOf("2026-12-13 01:00"), 6); assert.equal(weekdayOf("x"), -1); });
test("normTime: 24-hour, forgiving", () => {
  assert.equal(normTime("00:01"), "00:01"); assert.equal(normTime("0001"), "00:01"); assert.equal(normTime("6"), "06:00"); assert.equal(normTime("1:5"), "01:05"); assert.equal(normTime("24:00"), ""); assert.equal(normTime("12:61"), ""); assert.equal(normTime("x"), "");
});

test("daysKind: how the ticked days read in a summary row", async () => {
  const { daysKind } = await import("../src/js/lib/sched.js");
  const d = s => [...s].map(c => c === "1");
  assert.deepEqual(daysKind(d("0000000")), { k: "none" });
  assert.deepEqual(daysKind(d("1111111")), { k: "every" });
  assert.deepEqual(daysKind(d("1111100")), { k: "range", a: 0, b: 4 });
  assert.deepEqual(daysKind(d("0000011")), { k: "list", d: [5, 6] });
  assert.deepEqual(daysKind(d("1010100")), { k: "list", d: [0, 2, 4] });
  assert.deepEqual(daysKind(d("0111000")), { k: "range", a: 1, b: 3 });
});
