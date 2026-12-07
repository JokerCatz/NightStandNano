// SPDX-License-Identifier: LGPL-2.1-or-later
// #/settings/update: the firmware update. The box does the work (it fetches the latest GitHub release itself, checks its SHA-256, writes the other slot and
// restarts; a new image that does not run for 30 s is dropped by the bootloader). This page asks, shows and agrees:
//   Check for update  -> `ota check` (changes nothing)  ->  the latest version
//   Update to <v>     -> an inline confirmation -> `ota get yes`  (never started without the click on "Update now")
//   progress          -> `ota` polled every second while the page is open (phase, bytes, %, KB/s), Cancel -> `ota cancel`
import { app, $, on, t, setT, setRaw } from "../core/app.js";
import { send, sendQuiet } from "../core/link.js";
import { parseSys } from "../lib/health.js";
import { parseOta, parseStart, jobBusy } from "../lib/ota.js";
import { fmtBytes } from "../lib/card.js";
import { I18N } from "../core/i18n.js";
import { fwVersion } from "./fw.js";

let O = null, SYS = null, busy = false, asked = false, lastPhase = "idle", checked = false, wentDown = false, timer = 0, supported = true;
let autoCheck = false;   // set by the "firmware is old" sheet: the check starts by itself when this page opens
export const checkOnOpen = () => { autoCheck = true; };
export const otaInfo = () => ({ ver: fwVersion() && fwVersion().version, latest: O && O.latest, avail: !!(O && O.avail) });

const MB = n => (n / 1048576).toFixed(1);
const errText = w => (I18N.has("ota.err." + w) ? t("ota.err." + w) : w.replace(/_/g, " "));
function kv(k, v, cls) {
  const d = document.createElement("div"), a = document.createElement("span"), b = document.createElement("span");
  d.className = "kv"; a.className = "mut"; setT(a, k); b.className = "kvv" + (cls ? " " + cls : "");
  if (Array.isArray(v)) setT(b, v[0], v[1]); else b.textContent = v;
  d.append(a, b); return d;
}

function render() {
  const on_ = app.link === "on";
  const box = $("otaInfo"); box.textContent = "";
  if (!on_) { const s = document.createElement("span"); s.className = "mut"; setT(s, "card.wait"); box.append(s); }
  else if (!supported) { const s = document.createElement("span"); s.className = "mut"; setT(s, "ota.unsupported"); box.append(s); }
  else if (O) {
    const v = fwVersion();
    box.append(kv("ota.version", v ? v.version : "—"));
    box.append(kv("ota.slot", O.slot || "—"));
    box.append(kv("ota.state", O.state ? [I18N.has("ota.st." + O.state) ? "ota.st." + O.state : "ota.st.undefined"] : "—", O.state === "pending" ? "warn" : O.state === "invalid" || O.state === "aborted" ? "bad" : ""));
    if (O.otherVer) box.append(kv("ota.other", O.otherVer + " (" + O.other + ")"));
    if (SYS && SYS.app && SYS.apart) box.append(kv("ota.flash", t("ota.flash.v", { a: MB(SYS.app), b: MB(SYS.apart), p: Math.round(SYS.app * 100 / SYS.apart) })));
    const c = app.ui.card && app.ui.card.info();
    if (c && c.state === "mounted" && c.free !== null) box.append(kv("ota.sd", t("ota.sd.v", { free: fmtBytes(c.free), total: c.size !== null ? fmtBytes(c.size) : "?" })));
  }
  const j = O && O.job, running = jobBusy(j);
  // the check line
  let line = "", cls = "mut";
  if (j && j.phase === "check") line = t("ota.checking");
  else if (j && j.phase === "fail") { line = t("ota.failed", { why: errText(j.err) }); cls = "bad"; }
  else if (O && O.latest) line = O.avail ? t("ota.avail", { v: O.latest }) : t("ota.uptodate", { v: O.latest });
  else if (checked && !running) line = t("ota.nolatest");
  const st = $("otaState"); st.className = cls; st.textContent = line;
  // the progress block
  const prog = $("otaProg"); prog.hidden = !(j && ["download", "write", "verify", "reboot"].includes(j.phase));
  if (!prog.hidden) {
    $("otaBar").value = j.phase === "reboot" ? 100 : j.pct;
    $("otaBarText").textContent = t("ota.phase." + j.phase) + (j.phase === "download" || j.phase === "write" ? " · " + MB(j.done) + " / " + MB(j.total) + " MB · " + j.pct + " %" + (j.kbps ? " · " + j.kbps + " KB/s" : "") : "");
  }
  $("otaRestart").hidden = !(j && j.phase === "reboot") && !wentDown;
  // buttons
  $("otaCheck").disabled = !on_ || !supported || running || busy;
  const canUpdate = on_ && supported && O && O.avail && !running && !busy;
  $("otaGo").hidden = !canUpdate || asked; $("otaGo").textContent = t("ota.go", { v: O ? O.latest : "" });
  $("otaAsk").hidden = !(canUpdate && asked);
  $("otaCancel").hidden = !(j && ["download", "write"].includes(j.phase));
}

async function poll() {
  if (app.route !== "settings/update" || app.link !== "on" || document.hidden || busy) return;
  busy = true;
  try {
    const o = parseOta(await sendQuiet("ota"));
    if (!o) supported = false; else { supported = true; O = o; }
    if (O && O.job.phase !== lastPhase) { if (lastPhase === "check" && O.job.phase === "idle") checked = true; lastPhase = O.job.phase; }
    if (!SYS || !jobBusy(O && O.job)) { const s = parseSys(await sendQuiet("sys")); if (s) SYS = s; }
  } finally { busy = false; render(); }
  if (autoCheck && supported && O && !jobBusy(O.job)) { autoCheck = false; asked = false; checked = false; await start("ota check"); }
}
const loop = () => { clearInterval(timer); timer = setInterval(poll, 1000); poll(); };

async function start(cmd) {
  busy = true;
  try { const r = parseStart(await send(cmd)); if (r !== "started") { checked = true; } } finally { busy = false; }
  lastPhase = "check"; await poll();
}

export function initOta() {
  $("otaCheck").onclick = () => { asked = false; checked = false; start("ota check"); };
  $("otaGo").onclick = () => { asked = true; render(); };
  $("otaNo").onclick = () => { asked = false; render(); };
  $("otaYes").onclick = () => { asked = false; wentDown = false; start("ota get yes"); render(); };
  $("otaCancel").onclick = () => send("ota cancel");
  on("route", key => { if (key === "settings/update") { asked = false; loop(); render(); } else clearInterval(timer); });
  on("linkoff", () => { const wasReboot = O && O.job && O.job.phase === "reboot"; if (wasReboot) wentDown = true; O = null; SYS = null; render(); });
  on("status", () => { if (wentDown && app.link === "on") { wentDown = false; } });
  on("lang", render); on("fw", render);
  render();
}
