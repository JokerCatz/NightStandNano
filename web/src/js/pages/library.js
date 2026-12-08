// SPDX-License-Identifier: LGPL-2.1-or-later
// The music library on the Music page: an entry row ("N songs in M folders") that opens a sheet with search, Rescan and "Shuffle everything".
// The box scans the card by itself (firmware library_svc.c); the page asks `lib` for the state and polls it only while a scan runs or the sheet is
// open. An older firmware does not know `lib`: the entry stays hidden. Playing a folder in the file list already plays everything below it.
import { app, $, on, t, setT, setRaw, emptyLi } from "../core/app.js";
import { send, sendQuiet } from "../core/link.js";
import { refreshStatus } from "../core/status.js";
import { openSheet, sheetOpen } from "../core/sheet.js";
import { parseLib, parseTracks, parseFind, subLine } from "../lib/library.js";

let L = null, timer = 0, qTok = 0, qTimer = 0;
export const libInfo = () => L;

function sum() {
  if (!L) return "";
  if (L.state === "scanning") return t("lib.sum.scanning", { d: L.done });
  return L.tracks ? t("lib.sum.ready", { n: L.tracks, f: L.folders }) : t("lib.sum.none");
}
function render() {
  $("libOpen").hidden = !(app.link === "on" && L);
  setRaw($("libSum"), sum());
  const st = $("libStatus"); st.textContent = sum() + (L && L.skipped ? " · " + t("lib.skipped", { k: L.skipped }) : "");
  $("libScan").disabled = !L || L.state === "scanning";
  $("libShuffle").disabled = !L || !L.tracks;
  if (!$("libQ").value.trim()) { const n = $("libNote"); n.textContent = t("lib.hint"); $("libRes").textContent = ""; }
}

export const loadLib = () => load(true);
async function load(quiet) {
  const r = await (quiet ? sendQuiet : send)("lib");
  L = parseLib(r); render();
  clearTimeout(timer);
  if (L && (L.state === "scanning" || sheetOpen() === "libSheet") && app.link === "on") timer = setTimeout(() => load(true), L.state === "scanning" ? 2000 : 5000);
}

async function search() {
  const q = $("libQ").value.trim(), tok = ++qTok;
  if (!q) { render(); return; }
  const r = await send("lib find " + q);
  if (tok !== qTok) return;
  const rows = parseTracks(r), f = parseFind(r), ul = $("libRes"); ul.textContent = "";
  $("libNote").textContent = f ? t("lib.results", { n: f.n, k: f.shown }) : "";
  if (!rows.length) { ul.appendChild(emptyLi("lib.none")); return; }
  for (const x of rows) {
    const li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("small");
    li.tabIndex = 0; li.dataset.name = x.path; a.className = "lt"; a.textContent = x.title || x.file; b.textContent = subLine(x);
    li.append(a); if (b.textContent) li.append(b);
    li.onclick = async () => { await send("play " + x.path); refreshStatus(); };
    ul.appendChild(li);
  }
}

export function initLibrary() {
  $("libOpen").onclick = () => { openSheet("libSheet", { onClose: () => clearTimeout(timer) }); load(false); };
  $("libQ").oninput = () => { clearTimeout(qTimer); qTimer = setTimeout(search, 300); };
  $("libScan").onclick = async () => {
    const r = await send("lib scan");
    if (r.some(l => /refused/.test(l))) $("libNote").textContent = t("lib.refused");
    await load(false);
  };
  $("libShuffle").onclick = async () => { await send("mode shuffle"); await send("play /sdcard"); refreshStatus(); };
  on("linkoff", () => { L = null; clearTimeout(timer); render(); });
  on("lang", render);
  render();
}
