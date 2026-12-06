// SPDX-License-Identifier: LGPL-2.1-or-later
// #/settings/schedule: the scheduled sleep sound (docs/history/schedule-plan.md). The box keeps the settings and does the work; this page reads `sched` (every 5 s while it is open)
// and sends `sched set / del / ex add / ex del / skip / on / off` when something is changed. A segment is only sent when it can be kept (a day ticked, at least 5 minutes).
import { app, $, on, t, setT } from "../core/app.js";
import { send, sendQuiet } from "../core/link.js";
import { I18N } from "../core/i18n.js";
import { normTime, parseSched, segProblem, setCmd, segEmpty, exText, exAddCmd, exDelCmd, weekdayOf, SEGS } from "../lib/sched.js";

let S = null, busy = false, timer = 0, scenes = [], built = false;
const edited = new Set();                                   // segments the user is changing now: the poll does not overwrite them
const NOISE = ["white", "pink", "brown", "blue", "violet", "grey", "green", "velvet"];
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const pad = n => String(n).padStart(2, "0");

const nextText = n => { if (!n) return ""; const w = weekdayOf(n); return +n.slice(5, 7) + "/" + +n.slice(8, 10) + " " + (w >= 0 ? t("sch.d." + DAYS[w]) + " " : "") + n.slice(11); };
export const schedInfo = () => (S ? { on: S.on, clock: S.clock, next: S.next, nextText: nextText(S.next) } : null);

const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn); else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); } e.append(...kids); return e; };

async function loadScenes() {
  const r = await sendQuiet("scene");
  scenes = r.map(l => l.match(/^(\d+) ([^|]+)(?:\|(.+))?$/)).filter(Boolean).map(m => ({ n: +m[1], en: m[2], zh: m[3] || "" }));
}
const sceneName = s => (I18N.lang() !== "en" && s.zh ? s.zh : s.en);

function srcSelect(sel, value) {
  sel.textContent = "";
  sel.append(el("option", { value: "last" }, t("sch.src.last")));
  for (const c of NOISE) sel.append(el("option", { value: "noise:" + c }, t("noise." + c)));
  for (const s of scenes) sel.append(el("option", { value: "scene:" + s.n }, sceneName(s)));
  sel.value = [...sel.options].some(o => o.value === value) ? value : "last";
}

// a 24-hour time box (the browser's time input follows the locale and shows 00:01 as 12:01 AM)
function t24(cls, fn) {
  const e = el("input", { type: "text", className: cls, placeholder: "HH:MM", maxLength: 5, size: 5, inputMode: "numeric", value: "00:00" });
  e.dataset.last = e.value;
  e.addEventListener("change", () => { const v = normTime(e.value); e.value = v || e.dataset.last; if (v) { e.dataset.last = v; fn(); } });
  return e;
}
// ---- the five segment cards ----
const cards = [];
function build() {
  const box = $("schSegs"); box.textContent = ""; cards.length = 0;
  for (let i = 0; i < SEGS; i++) {
    const c = { i };
    c.on = el("input", { type: "checkbox", id: "schOn" + i });
    c.days = DAYS.map((d, k) => el("button", { type: "button", className: "ctl", "aria-pressed": "false", on: { click: () => { c.days[k].setAttribute("aria-pressed", c.days[k].getAttribute("aria-pressed") === "true" ? "false" : "true"); changed(c); } } }, t("sch.dd." + d)));
    c.start = t24("tStart", () => changed(c)); c.end = t24("tEnd", () => changed(c));
    c.src = el("select", { className: "viz-select", on: { change: () => changed(c) } });
    c.keep = el("input", { type: "checkbox", id: "schKeep" + i, on: { change: () => changed(c) } });
    c.v = 40; c.volv = el("output", { className: "volv" }, "40");
    const step = d => el("button", { type: "button", className: "ctl vstep", "aria-label": (d > 0 ? "+" : "") + d, on: { click: () => { c.v = Math.max(0, Math.min(100, c.v + d)); c.keep.checked = false; changed(c); } } }, (d > 0 ? "+" : "−") + Math.abs(d));
    c.vol = el("span", { className: "vbox" }, step(-5), step(-1), c.volv, step(1), step(5));
    c.msg = el("div", { className: "mut", role: "status" });
    c.on.addEventListener("change", () => {
      if (c.on.checked && !c.days.some(b => b.getAttribute("aria-pressed") === "true") && c.start.value === c.end.value) {       // an empty slot gets sensible defaults
        c.days.forEach(b => b.setAttribute("aria-pressed", "true")); c.start.value = "22:30"; c.end.value = "06:30";
      }
      changed(c);
    });
    const card = el("div", { className: "card seg" },
      el("div", { className: "row" }, el("label", { className: "check" }, c.on, el("b", {}, t("sch.seg", { n: i + 1 })))),
      el("div", { className: "days", role: "group", "aria-label": t("sch.days") }, ...c.days),
      el("div", { className: "grid" }, el("label", {}, t("sch.start") + " ", c.start), el("label", {}, t("sch.end") + " ", c.end)),
      el("div", { className: "grid" }, el("label", {}, t("sch.src") + " ", c.src)),
      el("div", { className: "grid" }, el("div", { className: "vrow" }, t("sch.vol") + " ", c.vol), el("label", { className: "check" }, c.keep, t("sch.keep"))),
      c.msg);
    c.card = card; cards.push(c); box.append(card);
  }
  built = true;
}
const read = c => ({ on: c.on.checked, days: c.days.map(b => b.getAttribute("aria-pressed") === "true"), start: c.start.value, end: c.end.value, src: c.src.value || "last", vol: c.keep.checked ? -1 : c.v });
async function changed(c) {
  const s = read(c), p = segProblem(s);
  edited.add(c.i);
  c.volv.textContent = c.keep.checked ? "—" : String(c.v);
  if (!s.days.some(Boolean) && !s.on) {                                   // everything cleared: free the slot
    c.msg.className = "mut"; c.msg.textContent = "";
    await send("sched del " + (c.i + 1)); edited.delete(c.i); return poll();
  }
  if (p) { c.msg.className = "bad"; c.msg.textContent = t("sch.err." + p); return; }
  const r = await send(setCmd(c.i, s));
  const ok = r.some(l => /^sched: ok/.test(l));
  c.msg.className = ok ? "mut" : "bad"; c.msg.textContent = ok ? "" : t("sch.err.refused");
  if (ok) edited.delete(c.i);
  poll();
}
function fillCard(c, s) {
  if (edited.has(c.i)) return;
  c.on.checked = s.on; s.days.forEach((d, k) => c.days[k].setAttribute("aria-pressed", d ? "true" : "false"));
  c.start.value = c.start.dataset.last = s.start; c.end.value = c.end.dataset.last = s.end; srcSelect(c.src, s.src);
  c.keep.checked = s.vol < 0; if (s.vol >= 0) c.v = s.vol; c.volv.textContent = s.vol < 0 ? "—" : String(s.vol);
}

function render() {
  const on_ = app.link === "on", dis = !on_ || !S;
  $("schOn").disabled = dis; $("schExAdd").disabled = dis; $("schSkip").disabled = dis;
  if (!built) build();
  if (S) {
    $("schOn").checked = S.on;
    S.segs.forEach((s, i) => fillCard(cards[i], s));
    const st = $("schStatus"); st.className = "mut";
    if (!S.clock) { st.className = "bad"; st.textContent = t("sch.noclock"); }
    else {
      const bits = [t("sch.tz", { tz: S.tz })];
      if (!S.on) bits.push(t("sch.off"));
      else if (S.active > 0 && S.owner) bits.push(t("sch.playing", { n: S.active }));
      else if (S.active > 0) bits.push(t("sch.waiting", { n: S.active }));
      if (S.on && S.next) bits.push(t("sch.next", { t: nextText(S.next) })); else if (S.on) bits.push(t("sch.nonext"));
      st.textContent = bits.join(" · ");
    }
    const ul = $("schEx"); ul.textContent = "";
    if (!S.ex.length) { const li = el("li", { className: "mut" }, t("sch.ex.none")); li.style.cursor = "default"; ul.append(li); }
    for (const r of S.ex) {
      const x = exText(r), li = el("li", {}, el("span", { title: r.from + " ~ " + r.to }, x.text), " ",
        el("button", { type: "button", className: "ctl", "aria-label": t("sch.ex.del") + " " + x.text, on: { click: async () => { await send(exDelCmd(r)); poll(); } } }, "✕"));
      li.style.cursor = "default"; ul.append(li);
    }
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
  $("schExAdd").onclick = async () => {
    const d1 = $("schD1").value; if (!d1) { $("schExMsg").textContent = t("sch.ex.needdate"); return; }
    const r = await send(exAddCmd(d1, $("schT1").value, $("schD2").value, $("schT2").value));
    const ok = r.some(l => /^sched: ok/.test(l));
    $("schExMsg").textContent = ok ? "" : t("sch.ex.refused");
    if (ok) { $("schD1").value = ""; $("schD2").value = ""; $("schT1").value = $("schT1").dataset.last = "00:00"; $("schT2").value = $("schT2").dataset.last = "23:59"; }
    poll();
  };
  $("schSkip").onclick = async () => { const r = await send("sched skip"); $("schExMsg").textContent = r.some(l => /^sched: ok/.test(l)) ? "" : t("sch.ex.refused"); poll(); };
  for (const id of ["schT1", "schT2"]) { const e = $(id); e.dataset.last = e.value; e.addEventListener("change", () => { const v = normTime(e.value); e.value = v || e.dataset.last; if (v) e.dataset.last = v; }); }
  on("route", async key => { if (key === "settings/schedule") { edited.clear(); await loadScenes(); built = false; loop(); } else clearInterval(timer); });
  on("linkoff", () => { S = null; render(); });
  on("lang", () => { built = false; render(); });
  on("status", () => { if (app.route === "settings") render(); });
  render();
}
