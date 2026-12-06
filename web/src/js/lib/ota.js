// SPDX-License-Identifier: LGPL-2.1-or-later
// The firmware's update state, from the `ota` reply. Pure function (no DOM), unit-tested in test/ota.test.js.
//   ota slot=ota_0 state=valid other=ota_1 other_ver=0.2.6 latest=0.2.7 avail=1 job=download done=1048576 total=5119360 pct=20 kbps=118 err=_
// -> { slot, state, other, otherVer, latest, avail, job: { phase, done, total, pct, kbps, err } } | null (an older firmware has no `ota`)
export function parseOta(lines) {
  for (const l of lines || []) {
    if (!/^ota slot=/.test(l)) continue;
    const o = {};
    for (const m of l.matchAll(/(\w+)=(\S*)/g)) o[m[1]] = m[2];
    const us = v => (v === undefined || v === "_" ? "" : v);
    return {
      slot: us(o.slot), state: us(o.state), other: us(o.other), otherVer: us(o.other_ver),
      latest: us(o.latest), avail: o.avail === "1",
      job: { phase: us(o.job) || "idle", done: +o.done || 0, total: +o.total || 0, pct: +o.pct || 0, kbps: +o.kbps || 0, err: us(o.err) },
    };
  }
  return null;
}
// is a job running (the page keeps polling and shows the bar)?
export const jobBusy = j => !!j && ["check", "download", "write", "verify", "reboot"].includes(j.phase);
// the replies of `ota check` / `ota get yes` / `ota card yes`: "started" | "busy" | "needs yes" | other
export function parseStart(lines) {
  for (const l of lines || []) {
    if (/^ota: started/.test(l)) return "started";
    if (/^ota: busy/.test(l)) return "busy";
    if (/^ota: /.test(l)) return "refused";
  }
  return "";
}
