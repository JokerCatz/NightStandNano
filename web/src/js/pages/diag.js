// SPDX-License-Identifier: LGPL-2.1-or-later
// #/settings/diag: status line, sparklines of CPU load and free memory (the last 2 minutes, kept in memory only), build stamp, log.
import { app, $, on, t, setRaw, setT } from "../core/app.js";
import { send, sendQuiet } from "../core/link.js";
import { parseSys, healthRows } from "../lib/health.js";
import { EQ } from "../lib/eq.js";
import { KEY_ACTS } from "./keys.js";
import { describeEvent, skipView } from "../lib/events.js";
import { EV, fetchEvents } from "../core/evfeed.js";
import { openSheet, closeSheet } from "../core/sheet.js";

// the stamp is a content hash of src/ put in by build.mjs (see web/README.md); "dev" when the page runs unbundled
export const BUILD = typeof __BUILD__ === "string" ? __BUILD__ : "dev";

// ---- rolling history for the sparklines (memory only, last 120 polls = 2 minutes) ----
const HIST = { c0: [], c1: [], mem: [] }, HIST_N = 120;
function pushHist(st) {
  const add = (a, v) => { a.push(v); if (a.length > HIST_N) a.shift(); };
  if (Array.isArray(st.cpu) && st.cpu[0] >= 0 && st.cpu[1] >= 0) { add(HIST.c0, st.cpu[0]); add(HIST.c1, st.cpu[1]); }
  if (typeof st.mem === "number") add(HIST.mem, st.mem);
}
export function drawSparks() {
  if (app.route !== "settings/diag") return;
  const rows = [["spc0", HIST.c0, 0, 100, v => Math.round(v) + "%"], ["spc1", HIST.c1, 0, 100, v => Math.round(v) + "%"],
    ["spm", HIST.mem, null, null, v => Math.round(v / 1024) + " KB"]];
  for (const [id, arr, lo, hi, fmt] of rows) {
    const row = $(id); row.hidden = arr.length === 0; if (!arr.length) continue;
    row.lastElementChild.textContent = fmt(arr[arr.length - 1]);
    EQ.drawSpark(row.querySelector("canvas"), arr, lo, hi);
  }
}
function renderSys() {
  const state = app.state; if (!state) return;
  const cpu = Array.isArray(state.cpu) && state.cpu[0] >= 0 && state.cpu[1] >= 0 ? " · " + t("sys.cpu", { a: Math.round(state.cpu[0]), b: Math.round(state.cpu[1]) }) : "";
  setRaw($("sysv"), t("sys.line", { wifi: t(state.wifi ? "sys.wifiOn" : "sys.wifiOff"), kb: Math.round(state.mem / 1024), n: state.und }) + cpu);
}

// ---- the box's health: `sys` (quiet) every 5 s while this page is open, visible and connected, with st and the card page's facts ----
let SYS = null, sysBusy = false;
function renderHost() {
  const box = $("hostBox"); box.textContent = "";
  const rows = app.link === "on" ? healthRows(SYS, app.state, app.ui.card && app.ui.card.info()) : [];
  if (!rows.length) { const s = document.createElement("span"); s.className = "mut"; setT(s, app.link === "on" ? "card.checking" : "card.wait"); box.append(s); return; }
  for (const r of rows) {
    const d = document.createElement("div"), k = document.createElement("span"), v = document.createElement("span");
    d.className = "kv"; k.className = "mut"; v.className = "kvv" + (r.level ? " " + r.level : "");
    setT(k, r.k); if (Array.isArray(r.v)) setT(v, r.v[0], r.v[1]); else v.textContent = r.v;
    d.append(k, v); box.append(d);
  }
}
async function pollSys() {
  if (app.route !== "settings/diag" || app.link !== "on" || document.hidden || app.scanBusy || sysBusy) return;
  sysBusy = true;
  try { const s = parseSys(await sendQuiet("sys")); if (s) SYS = s; } finally { sysBusy = false; renderHost(); }
}

// ---- recent events: `events` / `events <seq>`, polled every 3 s while this page is open, visible and connected; quiet (not in the log pane) ----
const pad = n => String(n).padStart(2, "0");
const clock = ms => { const d = new Date(ms); return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); };
function evAction(a) { return a in KEY_ACTS ? { t: KEY_ACTS[a] } : a === "pause" || a === "ignored" ? { t: "ev.a." + a } : a; }
function evText(text) {
  const d = describeEvent(text);
  if (d.kind === "wired") return t("ev.wired", { b: { t: "keys.btn." + d.b }, g: { t: "keys.g." + d.g }, a: evAction(d.a) });
  if (d.kind === "bt") {
    const k = d.name ? t("ev.k." + d.name) : t("ev.k.code", { code: d.code });
    return t("ev.bt", { k: d.name && d.a === "ignored" ? k + " (" + d.code + ")" : k, a: evAction(d.a) });
  }
  if (d.kind === "skip") { const v = skipView(d, t("list.sep")); return t(v.key, v.p); }
  if (d.kind === "card") return t("ev.card", { x: { t: d.key, p: d.p } });
  return d.text;
}
function renderEvents() {
  const ul = $("evList"); ul.textContent = "";
  for (const e of EV.list) {
    const li = document.createElement("li"), tm = document.createElement("time");
    tm.textContent = clock(e.at); tm.dateTime = new Date(e.at).toISOString();
    li.append(tm, evText(e.text)); ul.appendChild(li);
  }
  $("evEmpty").hidden = EV.list.length > 0;
}
const pollEvents = force => { if (app.route === "settings/diag") fetchEvents(force); };
export function initDiag() {
  // restart: the box answers nothing once it goes down, so the command is sent without waiting for the reply; the page's reconnect loop brings the link back
  $("rbOpen").onclick = () => openSheet("rbSheet");
  $("rbYes").onclick = () => { closeSheet(); send("reboot yes").catch(() => {}); };
  const rbState = () => { $("rbOpen").disabled = app.link !== "on"; };
  on("status", rbState); on("linkoff", rbState); rbState();
  $("evRefresh").onclick = () => pollEvents(true);
  $("evClear").onclick = () => { EV.list.length = 0; renderEvents(); };
  setInterval(pollEvents, 3000);
  setInterval(pollSys, 5000);
  on("route", key => { if (key === "settings/diag") pollSys(); });
  on("lang", renderHost);
  on("linkoff", () => { SYS = null; renderHost(); });
  on("events", renderEvents);   // also after a fetch made for the Music page
  on("route", key => { if (key === "settings/diag") pollEvents(true); });
  on("lang", renderEvents);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) pollEvents(true); });
  renderEvents();
  $("buildStamp").textContent = BUILD;
  on("status", state => { pushHist(state); renderSys(); drawSparks(); if (app.route === "settings/diag") renderHost(); });
  on("lang", renderSys);
  window.addEventListener("resize", drawSparks);
  if (window.matchMedia) window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", drawSparks);
}
