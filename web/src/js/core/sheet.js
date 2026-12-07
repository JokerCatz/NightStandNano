// SPDX-License-Identifier: LGPL-2.1-or-later
// Sheets: the page's one modal pattern. A sheet is a <section class="sheet" role="dialog" aria-modal="true" hidden> inside #sheets (index.html);
// CSS shows it as a bottom sheet on a phone and as a centred dialog from 720 px. One sheet is open at a time.
//   openSheet(id, { onClose })   closeSheet()   sheetOpen() -> the id of the open sheet, or ""
// While a sheet is open the rest of the page is inert, Tab stays inside it, Esc / the backdrop / a [data-close] button / the browser's Back
// close it, and the focus returns to the control that opened it. Back works through one history entry that is pushed on open and taken
// back on close; a change of route closes the sheet too.
import { $, on } from "./app.js";

let cur = null;        // { el, opener, onClose }
let skipPop = 0;       // popstate events caused by our own history.back()
const mine = () => !!(history.state && history.state.nsnSheet);
const focusables = el => [...el.querySelectorAll("button,[href],input,select,textarea,summary,[tabindex]:not([tabindex='-1'])")].filter(e => !e.disabled && e.getClientRects().length);

export const sheetOpen = () => (cur ? cur.el.id : "");

export function openSheet(id, { onClose } = {}) {
  const el = $(id), opener = cur ? cur.opener : document.activeElement;
  if (cur) { cur.el.hidden = true; if (cur.onClose) cur.onClose(); }          // swapping: the history entry is reused
  else history.pushState({ nsnSheet: 1 }, "");
  cur = { el, opener, onClose };
  $("app").inert = true; $("sheets").hidden = false; el.hidden = false;
  el.querySelector(".sheet-b").scrollTop = 0;
  el.focus({ preventScroll: true });
}

function close(viaHistory) {
  if (!cur) return;
  const c = cur; cur = null;
  c.el.hidden = true; $("sheets").hidden = true; $("app").inert = false;
  if (!viaHistory && mine()) { skipPop++; history.back(); }
  const o = c.opener;
  if (o && o.isConnected && !o.disabled && o.getClientRects().length) o.focus({ preventScroll: true }); else $("topTitle").focus({ preventScroll: true });
  if (c.onClose) c.onClose();
}
export const closeSheet = () => close(false);

export function initSheets() {
  const root = $("sheets");
  if (mine()) history.replaceState(null, "");                                  // a reload while a sheet was open
  root.addEventListener("click", e => { if (e.target === root || e.target.closest("[data-close]")) close(false); });
  document.addEventListener("keydown", e => {
    if (!cur) return;
    if (e.key === "Escape") { e.preventDefault(); close(false); return; }
    if (e.key !== "Tab") return;
    const f = focusables(cur.el); if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (e.shiftKey && (a === first || a === cur.el)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
    else if (!cur.el.contains(a)) { e.preventDefault(); first.focus(); }
  });
  window.addEventListener("popstate", () => { if (skipPop) { skipPop--; return; } close(true); });
  on("route", () => close(true));                                              // (after a real navigation the current entry is not ours: nothing to take back)
}
