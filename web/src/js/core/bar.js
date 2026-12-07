// SPDX-License-Identifier: LGPL-2.1-or-later
// The player: one panel (#player: previous / play-pause / next / stop, THE volume slider with -5 -1 +1 +5, the output choice, the sleep
// timer) and the mini player (#mini: title, play / pause, a volume button). On #/now the panel is part of the page and the mini player is
// hidden; on every other page the mini player is the one row above the navigation and its volume button opens the panel in a sheet.
// There is one panel element: it is moved between the two places, so every control exists once.
// Volume and the volume limit are one thing: the slider stops at the limit (the limit's own slider is on #/settings/output).
import { app, $, on, known, t, setT, setRaw } from "../core/app.js";
import { send } from "./link.js";
import { refreshStatus } from "./status.js";
import { flashHint } from "../pages/now.js";
import { setIcon } from "./icons.js";
import { openSheet } from "./sheet.js";

const setAria = (el, key) => { el.setAttribute("data-i18n-aria", key); el.setAttribute("aria-label", t(key)); };
const wide = matchMedia("(min-width:1000px)");               // there the Now page and the lyrics are shown together
const inPage = () => app.route === "now" || (app.route === "now/lyrics" && wide.matches);
function placePlayer() {
  const home = inPage() ? $("playerHome") : $("playerSheetB");
  if ($("player").parentNode !== home) home.append($("player"));
  document.body.dataset.player = inPage() ? "inline" : "sheet";
}

let volHold = 0;                                             // after the user's own change a poll that was in flight must not move the volume back
export function showVol(n) { $("vol").value = n; $("volv").textContent = n; $("miniVolV").textContent = n; }

// which output the volume belongs to: the one in use, or the selected one while nothing plays on it
export function renderVolFor() {
  const outs = ["dac", "bt", "cast"], state = app.state;
  const k = state && outs.includes(state.out) ? state.out : outs.includes(app.selOut) ? app.selOut : "";
  setT($("volFor"), k && app.link === "on" ? "vol.for." + k : "vol.label");
}
// volume (the output in use has its own), the volume limit (it also caps the main slider) and gapless. After the user's own change the
// controls ignore the polled values for a moment, so a poll that was already in flight cannot move them back.
export function renderVolume() {
  const state = app.state;
  if (!state) return;
  if (typeof state.vmax === "number" && Date.now() > app.vmaxUntil) { $("vol").max = state.vmax; $("vmax").value = state.vmax; $("vmaxv").textContent = state.vmax; }
  if (document.activeElement !== $("vol") && Date.now() > volHold) showVol(state.vol);
  if (typeof state.gapless === "number" && Date.now() > app.gapUntil) $("gapless").checked = !!state.gapless;
  renderVolFor();
}
function renderTitle() {
  const state = app.state;
  if (!state) { setRaw($("cbTitle"), "—"); setT($("cbSub"), "meta.off"); $("miniProg").style.width = "0"; return; }
  $("cbTitle").textContent = state.title || state.file || "—";
  setRaw($("cbSub"), [known("st.", state.st), state.artist].filter(Boolean).join(" · "));
  $("miniProg").style.width = state.len > 0 ? Math.min(100, 100 * state.pos / state.len) + "%" : "0";
}
function renderPlay() {
  const playing = !!app.state && app.state.st === "playing";
  for (const b of document.querySelectorAll("[data-play]")) {
    setIcon(b.firstElementChild, playing ? "pause" : "play");
    setAria(b, app.state ? (playing ? "tr.pauseOnly" : "tr.playOnly") : "tr.play");
  }
}
// playing -> pause; paused -> resume; idle with a bookmark (a card file stopped part-way) -> resume continues from it; idle without -> a hint
async function playPause() {
  const state = app.state;
  if (!state) return;
  if (state.st === "playing") await send("pause");
  else if (state.st === "paused") await send("resume");
  else if (state.st === "idle") {
    if (!state.bm) { flashHint(); return; }
    const r = await send("resume");
    if (r.some(l => /nothing to resume/i.test(l))) flashHint();
  } else return;
  refreshStatus();
}

export function initBar() {
  for (const b of document.querySelectorAll("[data-play]")) b.onclick = playPause;
  $("btnStop").onclick = async () => { await send("stop"); refreshStatus(); };
  $("btnNext").onclick = async () => { await send("next"); refreshStatus(); };
  $("btnPrev").onclick = async () => { await send("prev"); refreshStatus(); };
  $("vol").oninput = () => { volHold = Date.now() + 1500; showVol($("vol").value); };
  $("vol").onchange = () => { volHold = Date.now() + 1500; send("vol " + $("vol").value); };
  let vsT = 0;                                                       // -5 -1 +1 +5: taps add up, the box is told once the taps stop
  for (const b of $("volSteps").children) b.onclick = () => {
    const v = $("vol"), n = Math.max(0, Math.min(+v.max, +v.value + +b.dataset.vs));
    showVol(n); volHold = Date.now() + 1500; clearTimeout(vsT); vsT = setTimeout(() => send("vol " + n).then(refreshStatus), 250);
  };
  $("miniVol").onclick = () => openSheet("playerSheet");
  wide.addEventListener("change", placePlayer);
  on("route", placePlayer);
  on("status", () => { renderTitle(); renderPlay(); });
  on("status", () => renderVolume());
  on("linkoff", () => { renderTitle(); renderPlay(); renderVolFor(); });
  on("lang", () => { renderTitle(); renderVolFor(); });
}
