// SPDX-License-Identifier: LGPL-2.1-or-later
// The box's health for the diagnostics page: the `sys` line (firmware cmd.c h_sys) plus what `st` and the card page already know, turned into
// rows { k: label key, v: [key, params] | text, level: "" | "warn" | "bad" }. Pure: no DOM, no link (tested in test/health.test.js).

// `sys` reply lines -> the parsed object, or null
export function parseSys(lines) {
  for (const l of lines || []) {
    if (!/^\{"sys":/.test(l)) continue;
    try { return JSON.parse(l); } catch { return null; }
  }
  return null;
}

const KB = 1024, MB = 1024 * 1024;
const kb = n => Math.round(n / KB);
const mb1 = n => (n / MB).toFixed(1);
const khz = hz => (hz % 1000 ? (hz / 1000).toFixed(1) : String(hz / 1000));
// uptime in seconds -> { d, h, m } parameters of a duration text
export function upParts(s) { s = Math.max(0, Math.floor(s)); return { d: Math.floor(s / 86400), h: Math.floor(s / 3600) % 24, m: Math.floor(s / 60) % 60 }; }
const upText = s => { const p = upParts(s); return p.d ? ["hl.up.d", p] : p.h ? ["hl.up.h", p] : ["hl.up.m", p]; };
// resets that mean something went wrong (a crash, a watchdog, the supply)
const BAD_RESET = new Set(["panic", "int_wdt", "task_wdt", "wdt", "brownout", "cpu_lockup", "pwr_glitch"]);
// thresholds (internal RAM is the box's bottleneck: ~100 KB left with everything on)
export const LIMITS = { iminWarn: 32 * KB, iminBad: 16 * KB, ibigWarn: 16 * KB, nvsWarn: 0.85, appWarn: 0.9 };

// sys + st (+ card facts from the card page: { state, size, free, fs }) -> rows
export function healthRows(sys, st, card) {
  const rows = [];
  if (!sys) return rows;
  // firmware and uptime
  rows.push({ k: "hl.fw", v: ["hl.fw.v", { v: sys.ver, up: { t: upText(sys.up)[0], p: upText(sys.up)[1] } }] });
  const rk = "hl.reset." + (sys.reset || "unknown");
  rows.push({ k: "hl.reset", v: [rk], level: BAD_RESET.has(sys.reset) ? "warn" : "" });
  if (sys.safe) rows.push({ k: "hl.safe", v: ["hl.safe.on"], level: "bad" });
  // outputs
  const d = sys.dac;
  rows.push(d ? { k: "hl.dac", v: [d.rmax ? "hl.dac.on" : "hl.dac.onNoRate", { n: d.name || "USB", r: d.rmax ? khz(d.rmax) : "", b: d.bits, rmin: d.rmin ? khz(d.rmin) : "" }] }
    : { k: "hl.dac", v: ["hl.dac.none"] });
  if (sys.btmode === "speaker") rows.push({ k: "hl.bt", v: [sys.phone ? "hl.bt.phone" : "hl.bt.phoneNone"] });
  else if (sys.bt) rows.push({ k: "hl.bt", v: ["hl.bt.on", { a: sys.bt.addr, c: sys.bt.codec || "?", r: sys.bt.rate ? khz(sys.bt.rate) : "?" }] });
  else rows.push({ k: "hl.bt", v: ["hl.bt.none"] });
  rows.push({ k: "hl.cast", v: [sys.cast ? "hl.cast.on" : "hl.cast.off"] });
  if (!d && !sys.bt && !sys.cast && sys.btmode !== "speaker") rows.push({ k: "hl.out", v: ["hl.out.none"], level: "warn" });
  // memory card
  const c = st && st.card;
  if (c === "none") rows.push({ k: "hl.card", v: ["ent.card.none"], level: "warn" });
  else if (c === "bad") rows.push({ k: "hl.card", v: ["ent.card.bad"], level: "bad" });
  else if (c === "ok") {
    const v = card && card.state === "mounted" && card.size !== null && card.free !== null
      ? ["hl.card.ok", { fs: card.fs || "?", f: (card.free / 1e9).toFixed(1), s: (card.size / 1e9).toFixed(1) }] : ["card.checking"];
    rows.push({ k: "hl.card", v, level: st.cc > 0 ? "warn" : "" });
    if (st.cc > 0) rows.push({ k: "hl.cc", v: ["ent.card.cc", { n: st.cc }], level: "warn" });
  }
  // memory and storage
  const il = sys.imin < LIMITS.iminBad ? "bad" : sys.imin < LIMITS.iminWarn || sys.ibig < LIMITS.ibigWarn ? "warn" : "";
  rows.push({ k: "hl.iram", v: ["hl.iram.v", { f: kb(sys.imem), m: kb(sys.imin), b: kb(sys.ibig) }], level: il });
  rows.push({ k: "hl.psram", v: ["hl.psram.v", { f: mb1(sys.pfree), t: mb1(sys.ptot) }] });
  if (sys.apart) {
    const r = sys.app / sys.apart;
    rows.push({ k: "hl.app", v: ["hl.app.v", { u: mb1(sys.app), t: mb1(sys.apart), p: Math.round(r * 100) }], level: r > LIMITS.appWarn ? "warn" : "" });
  }
  if (Array.isArray(sys.nvs) && sys.nvs[1]) {
    const r = sys.nvs[0] / sys.nvs[1];
    rows.push({ k: "hl.nvs", v: ["hl.nvs.v", { u: sys.nvs[0], t: sys.nvs[1], p: Math.round(r * 100) }], level: r > LIMITS.nvsWarn ? "warn" : "" });
  }
  return rows;
}
