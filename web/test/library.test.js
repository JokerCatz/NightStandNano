// SPDX-License-Identifier: LGPL-2.1-or-later
import test from "node:test";
import assert from "node:assert";
import { parseLib, parseTracks, parseFind, subLine } from "../src/js/lib/library.js";

test("parseLib: the state line, or null from an older firmware", () => {
  assert.deepEqual(parseLib(["noise", "lib state=ready tracks=1234 folders=56 done=1234 gen=2 skipped=3"]), { state: "ready", tracks: 1234, folders: 56, done: 1234, gen: 2, skipped: 3 });
  assert.equal(parseLib(["lib state=scanning tracks=0 folders=0 done=320 gen=0 skipped=0"]).state, "scanning");
  assert.equal(parseLib(["?"]), null);
  assert.equal(parseLib([]), null);
});

test("parseTracks: tab separated; a short or foreign line is skipped; names may hold spaces and CJK", () => {
  const r = parseTracks(["lib find n=2 shown=2", "lib t\t7\ta b.mp3\tMoon River\tAudrey\tBreakfast\t/sdcard/Jazz/a b.mp3", "lib t\t8\t夜曲.flac\t夜曲\t周杰倫\t\t/sdcard/夜曲.flac", "lib t\t9\tbroken", "?"]);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { idx: 7, file: "a b.mp3", title: "Moon River", artist: "Audrey", album: "Breakfast", path: "/sdcard/Jazz/a b.mp3" });
  assert.equal(r[1].album, ""); assert.equal(r[1].path, "/sdcard/夜曲.flac");
});

test("parseFind and subLine", () => {
  assert.deepEqual(parseFind(["lib find n=120 shown=50"]), { n: 120, shown: 50 });
  assert.equal(parseFind(["lib: refused what to look for"]), null);
  assert.equal(subLine({ artist: "A", album: "B" }), "A · B"); assert.equal(subLine({ artist: "", album: "B" }), "B"); assert.equal(subLine({ artist: "", album: "" }), "");
});
