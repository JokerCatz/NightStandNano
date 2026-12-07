// SPDX-License-Identifier: LGPL-2.1-or-later
// The explanations: every page marks its explanations with class "help"; a page shows them while it has class "help-on".
// Global switch (Settings > Language & help) remembered in localStorage "nsn.help" ("1" / "0"); a first visit has no value and shows them,
// with a notice (once) that they can be hidden. The "?" button in the top bar (shown on the pages marked data-help) overrides the switch for
// the current page until the page is reloaded. Explanations inside a sheet follow the switch (body.help-all).
// Warnings about consequences are not marked "help" and are never hidden.
import { app, $, on } from "./app.js";

const KEY = "nsn.help";
const read = () => { try { const v = localStorage.getItem(KEY); return v === "1" ? true : v === "0" ? false : null; } catch { return null; } };
const write = v => { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* not kept */ } };
let all = read() !== false;   // the switch (unset = on)
const over = new Map();       // page key -> true / false: the "?" button of that page, memory only

export const helpAll = () => all;
export function setHelpAll(v) { all = v; write(v); over.clear(); applyAll(); $("helpNotice").hidden = true; const sw = $("helpSw"); if (sw) sw.checked = v; }
const pageOn = key => over.has(key) ? over.get(key) : all;
function applyPage(el) {
  const key = el.dataset.page, onNow = pageOn(key);
  el.classList.toggle("help-on", onNow);
}
const curPage = () => document.querySelector('.page[data-page="' + app.route + '"]');
function applyBtn() { const el = curPage(), b = $("helpBtn"); b.hidden = !el || !el.hasAttribute("data-help"); if (el) b.setAttribute("aria-pressed", String(pageOn(el.dataset.page))); }
function applyAll() { document.body.classList.toggle("help-all", all); for (const el of document.querySelectorAll(".page")) applyPage(el); applyBtn(); }

export function initHelp() {
  applyAll();
  $("helpSw").checked = all;
  $("helpSw").onchange = () => setHelpAll($("helpSw").checked);
  $("helpNotice").hidden = read() !== null;
  $("helpOk").onclick = () => setHelpAll(all);
  $("helpOff").onclick = () => setHelpAll(false);
  $("helpBtn").onclick = () => { const el = curPage(); if (!el) return; over.set(el.dataset.page, !pageOn(el.dataset.page)); applyPage(el); applyBtn(); };
  on("route", applyBtn);
}
