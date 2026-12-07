// SPDX-License-Identifier: LGPL-2.1-or-later
// #/settings/schedule: the scheduled sleep sound (docs/history/schedule-plan.md). The box keeps the settings and does the work; this page reads
// `sched` (every 5 s while it is open) and sends `sched set / del / ex add / ex del / skip / on / off`.
// The page is a summary: the master switch, one row per segment in use ("Mon–Fri · 22:30–06:30" with its own on / off switch) and one row
// per excluded range. A segment is edited in a sheet (#schSheet) and sent when Save is pressed, and only when it can be kept (a day ticked,
// at least 5 minutes); a range is added in another sheet (#schExSheet). The box has five segment slots: "Add" takes the first free one.
import { app, $, on, t, setT, time24, setTime24 } from "../core/app.js";
import { send, sendQuiet } from "../core/link.js";
import { I18N } from "../core/i18n.js";
import { setIcon } from "../core/icons.js";
import { openSheet, closeSheet, sheetOpen } from "../core/sheet.js";
import { parseSched, segProblem, segLen, setCmd, segEmpty, exText, exAddCmd, exDelCmd, weekdayOf, daysKind } from "../lib/sched.js";

let S = null, busy = false, timer = 0, scenes = [];
let ed = null;                                              // the segment in the editor: { i, isNew, on, days: [7 bool], v }
const NOISE = ["white", "pink", "brown", "blue", "violet", "grey", "green", "velvet"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const ok = r => r.some(l => /^sched: ok/.test(l));

const nextText = n => { if (!n) return ""; const w = weekdayOf(n); return +n.slice(5, 7) + "/" + +n.slice(8, 10) + " " + (w >= 0 ? t("sch.d." + DAYS[w]) + " " : "") + n.slice(11); };
export const schedInfo = () => (S ? { on: S.on, clock: S.clock, next: S.next, nextText: nextText(S.next) } : null);

const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn); else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); } e.append(...kids); return e; };
const icon = name => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("class", "ic chev"); setIcon(s, name); return s; };

async function loadScenes() {
  const r = await sendQuiet("scene");
  scenes = r.map(l => l.match(/^(\d+) ([^|]+)(?:\|(.+))?$/)).filter(Boolean).map(m => ({ n: +m[1], en: m[2], zh: m[3] || "" }));
}
const sceneName = s => (I18N.lang() !== "en" && s.zh ? s.zh : s.en);
// the words of a summary row
function daysText(days) {
  const k = daysKind(days), d = i => t("sch.d." + DAYS[i]);
  return k.k === "none" ? t("sch.days.none") : k.k === "every" ? t("sch.days.every") : k.k === "range" ? t("sch.days.range", { a: d(k.a), b: d(k.b) }) : k.d.map(d).join(t("list.sep"));
}
function srcText(src) {
  if (src.startsWith("noise:")) return t("sch.sum.noise", { c: t("noise." + src.slice(6)) });
  if (src.startsWith("scene:")) { const s = scenes.find(x => x.n === +src.slice(6)); return s ? sceneName(s) : src; }
  return t("sch.src.last");
}

// ---- the editor sheet ----
const dayBtns = [];
function edRender() {
  dayBtns.forEach((b, k) => b.setAttribute("aria-pressed", String(ed.days[k])));
  const keep = $("schKeep").checked;
  $("schVol").hidden = keep; $("schVolV").textContent = ed.v;
  const a = $("schStart").value, b = $("schEnd").value, n = segLen(a, b);
  $("schLen").textContent = n ? t(b <= a ? "sch.len.next" : "sch.len", { h: Math.floor(n / 60), m: n % 60 }) : "";
}
const edRead = () => ({ on: ed.on, days: ed.days, start: $("schStart").value, end: $("schEnd").value, src: $("schSrc").value || "last", vol: $("schKeep").checked ? -1 : ed.v });
function edOpen(i, isNew) {
  const s = isNew ? { on: true, days: Array(7).fill(true), start: "22:30", end: "06:30", src: "last", vol: -1 } : S.segs[i];   // a new one gets sensible defaults
  ed = { i, isNew, on: s.on, days: [...s.days], v: s.vol < 0 ? 40 : s.vol };
  $("schSheetT").textContent = t("sch.seg", { n: i + 1 });
  setTime24($("schStart"), s.start); setTime24($("schEnd"), s.end);
  const sel = $("schSrc"); sel.textContent = "";
  sel.append(el("option", { value: "last" }, t("sch.src.last")));
  for (const c of NOISE) sel.append(el("option", { value: "noise:" + c }, srcText("noise:" + c)));
  for (const x of scenes) sel.append(el("option", { value: "scene:" + x.n }, sceneName(x)));
  sel.value = [...sel.options].some(o => o.value === s.src) ? s.src : "last";
  $("schKeep").checked = s.vol < 0; $("schMsg").textContent = ""; $("schDel").hidden = isNew;
  edRender();
  openSheet("schSheet", { onClose: () => { ed = null; } });
}
async function edSave() {
  const s = edRead(), p = segProblem(s);
  if (p) { $("schMsg").textContent = t("sch.err." + p); return; }
  $("schSave").disabled = true;
  try {
    if (!ok(await send(setCmd(ed.i, s)))) { $("schMsg").textContent = t("sch.err.refused"); return; }
    closeSheet(); poll();
  } finally { $("schSave").disabled = false; }
}

// ---- the page ----
function segRow(s, i) {
  const sw = el("input", { type: "checkbox", role: "switch", checked: s.on, "aria-label": t("sch.seg.toggle", { n: i + 1 }),
    on: { change: async () => { await send(setCmd(i, { ...s, on: sw.checked })); poll(); } } });
  const b = el("button", { type: "button", className: "rowb" + (s.on ? "" : " off"), "aria-haspopup": "dialog", on: { click: () => edOpen(i, false) } },
    el("span", {}, el("b", {}, daysText(s.days) + " · " + s.start + "–" + s.end),
      el("small", {}, [t("sch.seg", { n: i + 1 }), srcText(s.src), s.vol < 0 ? t("sch.sum.keep") : t("sch.sum.vol", { n: s.vol })].join(" · "))), icon("chev"));
  b.dataset.seg = i + 1;
  return el("li", {}, el("label", { className: "sw" }, sw), b);
}
function render() {
  const on_ = app.link === "on", dis = !on_ || !S;
  const free = S ? S.segs.findIndex(segEmpty) : -1;
  $("schOn").disabled = dis; $("schExOpen").disabled = dis; $("schSkip").disabled = dis; $("schAdd").disabled = dis || free < 0;
  const segs = $("schSegs"), ul = $("schEx"), st = $("schStatus");
  if (!S) { segs.textContent = ""; ul.textContent = ""; st.className = "mut"; setT(st, on_ ? "common.loading" : "card.wait"); return; }
  $("schOn").checked = S.on;
  st.removeAttribute("data-i18n"); st.className = "mut";
  if (!S.clock) { st.className = "bad"; st.textContent = t("sch.noclock"); }
  else {
    const bits = [];
    if (!S.on) bits.push(t("sch.off"));
    else if (S.active > 0 && S.owner) bits.push(t("sch.playing", { n: S.active }));
    else if (S.active > 0) bits.push(t("sch.waiting", { n: S.active }));
    if (S.on && S.next) bits.push(t("sch.next", { t: nextText(S.next) })); else if (S.on) bits.push(t("sch.nonext"));
    bits.push(t("sch.tz", { tz: S.tz }));
    st.textContent = bits.join(" · ");
  }
  // rows are rebuilt, so the focus inside them is put back (the poll runs every 5 s)
  const a = document.activeElement, keepSeg = a && segs.contains(a) ? [a.closest("li") && [...segs.children].indexOf(a.closest("li")), a.tagName] : null;
  segs.textContent = "";
  S.segs.forEach((s, i) => { if (!segEmpty(s)) segs.append(segRow(s, i)); });
  if (!segs.children.length) segs.append(el("li", { className: "mut" }, t("sch.none")));
  if (keepSeg && segs.children[keepSeg[0]]) { const f = segs.children[keepSeg[0]].querySelector(keepSeg[1] === "INPUT" ? "input" : "button"); if (f) f.focus({ preventScroll: true }); }
  ul.textContent = "";
  if (!S.ex.length) ul.append(el("li", { className: "mut" }, t("sch.ex.none")));
  for (const r of S.ex) {
    const x = exText(r);
    ul.append(el("li", {}, el("span", { className: "rowt", title: r.from + " ~ " + r.to }, x.text),
      el("button", { type: "button", className: "rowx", "aria-label": t("sch.ex.del") + " " + x.text, on: { click: async () => { await send(exDelCmd(r)); poll(); } } }, "✕")));
  }
}

async function poll() {
  if (app.route !== "settings/schedule" || app.link !== "on" || document.hidden || busy) return;
  busy = true;
  try { const s = parseSched(await sendQuiet("sched")); if (s) S = s; } finally { busy = false; render(); }
}
const loop = () => { clearInterval(timer); timer = setInterval(poll, 5000); poll(); };

export function initSchedule() {
  $("schOn").onchange = async () => { await send($("schOn").checked ? "sched on" : "sched off"); poll(); };
  $("schAdd").onclick = () => { const i = S ? S.segs.findIndex(segEmpty) : -1; if (i >= 0) edOpen(i, true); };
  // the editor
  DAYS.forEach((d, k) => {
    const b = el("button", { type: "button", "aria-pressed": "false", on: { click: () => { ed.days[k] = !ed.days[k]; edRender(); } } });
    setT(b, "sch.dd." + d); b.setAttribute("data-i18n-aria", "sch.d." + d); b.setAttribute("aria-label", t("sch.d." + d));
    dayBtns.push(b); $("schDays").append(b);
  });
  time24($("schStart"), edRender); time24($("schEnd"), edRender);
  $("schKeep").onchange = edRender;
  for (const b of $("schVol").querySelectorAll("button")) b.onclick = () => { ed.v = Math.max(0, Math.min(100, ed.v + +b.dataset.vs)); edRender(); };
  $("schSave").onclick = edSave;
  $("schDel").onclick = async () => { const i = ed.i; closeSheet(); await send("sched del " + (i + 1)); poll(); };
  // excluded ranges
  time24($("schT1")); time24($("schT2"));
  $("schExOpen").onclick = () => { $("schD1").value = ""; $("schD2").value = ""; setTime24($("schT1"), "00:00"); setTime24($("schT2"), "23:59"); $("schExMsg").textContent = ""; openSheet("schExSheet"); };
  $("schExAdd").onclick = async () => {
    const d1 = $("schD1").value; if (!d1) { $("schExMsg").textContent = t("sch.ex.needdate"); return; }
    if (!ok(await send(exAddCmd(d1, $("schT1").value, $("schD2").value, $("schT2").value)))) { $("schExMsg").textContent = t("sch.ex.refused"); return; }
    closeSheet(); poll();
  };
  $("schSkip").onclick = async () => { const r = await send("sched skip"); $("schSkipMsg").textContent = ok(r) ? "" : t("sch.ex.refused"); poll(); };
  on("route", async key => { if (key === "settings/schedule") { await loadScenes(); loop(); } else clearInterval(timer); });
  on("linkoff", () => { S = null; if (sheetOpen() === "schSheet" || sheetOpen() === "schExSheet") closeSheet(); render(); });
  on("lang", render);
  on("status", () => { if (app.route === "settings") render(); });
  render();
}
