// SPDX-License-Identifier: LGPL-2.1-or-later
// Presence, the heartbeat and the idle disconnect: the rules (pure, unit-tested in test/idle.test.js; core/idle.js applies them).
// A Bluetooth LE link that a forgotten tab holds keeps every other client out of the box, and the page's own polling makes a forgotten
// tab look alive to the box. So the page tells the box that somebody is there with the command `hb` (answer: `hb ok`), only while
// somebody is, and lets go of the link itself after IDLE_LIMIT_MS without anybody. The box closes a link whose heartbeat stopped for as long.
export const IDLE_LIMIT_MS = 20 * 60 * 1000;   // THE time: no user this long -> disconnect
export const HB_EVERY_MS = 30 * 1000;          // a heartbeat this often while the user is present
export const HB_MIN_GAP_MS = 5 * 1000;         // a user action sends one at once, but not more often than this

// the routes on which just looking counts (the visualizer / the lyrics move by themselves)
export const watching = (visible, route) => !!visible && (route === "now" || route === "now/lyrics");
// present = a real user action within the limit, or the page is visible and shows what is playing
export function present(now, lastAction, visible, route, limitMs) { return now - lastAction < limitMs || watching(visible, route); }
// a heartbeat is due: the page is visible (a hidden / frozen page sends nothing), the user is present, and the last one is old enough
export function hbDue(now, lastHb, visible, isPresent, everyMs) { return !!visible && !!isPresent && now - lastHb >= everyMs; }
// lastPresent: the latest moment the user was present (an action, or a look at the watching page); linkOn: the page holds the link or is
// trying to get it back
export function idleExpired(now, lastPresent, limitMs, linkOn) { return !!linkOn && limitMs > 0 && now - lastPresent >= limitMs; }

// ?idle=<seconds> (with ?demo only, for the UI test) shortens the limit, and the heartbeat times with it -> { limit, every, gap } in ms
export function idleTimes(param, demo) {
  const s = Number(param);
  if (!demo || param === null || param === "" || !(s > 0)) return { limit: IDLE_LIMIT_MS, every: HB_EVERY_MS, gap: HB_MIN_GAP_MS };
  const limit = Math.round(s * 1000);
  return { limit, every: Math.min(HB_EVERY_MS, Math.round(limit / 3)), gap: Math.min(HB_MIN_GAP_MS, Math.round(limit / 6)) };
}
