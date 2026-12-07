// SPDX-License-Identifier: LGPL-2.1-or-later
// Presence: the heartbeat to the box and the idle disconnect (the rules and the times are lib/idle.js).
//   - A real user action is a pointer / touch / key / click event on the page. The page's own polling is not one.
//   - While the user is present (an action within the limit, or the page is visible on the now-playing route) and the page is visible,
//     `hb` goes to the box: once after a connect, then every HB_EVERY_MS, and at once on an action (at most one per HB_MIN_GAP_MS).
//     A hidden or frozen page sends none.
//   - After IDLE_LIMIT_MS without the user the page disconnects, the way the Disconnect button does (no reconnect loop follows), and shows
//     a notice with a Connect button. The times are Date.now() values compared in an interval AND whenever the tab comes back
//     (visibilitychange, pageshow, focus), so a tab the browser froze lets go as soon as it runs again.
import { app, $, on, DEMO, setT } from "./app.js";
import { disconnect, sendQuiet, log } from "./link.js";
import { present, watching, hbDue, idleExpired, idleTimes } from "../lib/idle.js";

const T = idleTimes(new URLSearchParams(location.search).get("idle"), DEMO);
let lastAct = Date.now(), lastSeen = 0, lastHb = 0;
const visible = () => document.visibilityState === "visible";
function beat(now) { lastHb = now; if (!app.scanBusy) sendQuiet("hb"); }     // (the box answers nothing while it scans for Wi-Fi)

function tick() {
  if (app.link === "off") return;
  const now = Date.now(), vis = visible();
  // first the verdict on the time that has passed, then "is looking now": a tab that was frozen for an hour on the Now page lets go
  if (idleExpired(now, Math.max(lastAct, lastSeen), T.limit, true)) {
    log("idle: nobody for " + Math.round(T.limit / 1000) + " s, disconnecting");
    disconnect();
    setT($("idleText"), "idle.notice", { m: Math.round(T.limit / 6000) / 10 });
    $("idleNotice").hidden = false;
    return;
  }
  if (watching(vis, app.route)) lastSeen = now;
  if (app.link === "on" && hbDue(now, lastHb, vis, present(now, lastAct, vis, app.route, T.limit), T.every)) beat(now);
}
function act() {
  const now = Date.now(); lastAct = now;
  if (app.link === "on" && hbDue(now, lastHb, visible(), true, T.gap)) beat(now);
}

export function initIdle() {
  for (const ev of ["pointerdown", "touchstart", "keydown", "click"]) document.addEventListener(ev, act, { capture: true, passive: true });
  setInterval(tick, Math.max(200, Math.min(5000, T.every / 4)));
  document.addEventListener("visibilitychange", tick);
  window.addEventListener("pageshow", tick); window.addEventListener("focus", tick);
  $("idleConnect").onclick = () => $("btnConnect").click();
  let was = "off";
  on("linkui", () => {
    if (app.link !== "off") $("idleNotice").hidden = true;
    if (app.link === "on" && was !== "on") { lastHb = 0; tick(); }           // the first heartbeat of this connection
    was = app.link;
  });
}
