// SPDX-License-Identifier: LGPL-2.1-or-later
// Clicks through the control page in headless Chrome, the way a person would, and checks what it shows.
//   node test-ui/ui.mjs demo         the ?demo fake box (no hardware)
//   node test-ui/ui.mjs uart|ble     the real box: a fake navigator.bluetooth in the page, wired to tools/boxbridge.py (console or BLE)
// Options: --headed (show the window), --keep (leave the browser open at the end), --chrome <path> (default /usr/bin/google-chrome).
// With the real box the bridge's traffic is the oracle: the newest `st` the page polled says what the box is really doing.
// Exit status 1 when a check failed. Uses dist/ (run `npm run build` first). The radio search goes to radio-browser.info for real.
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const HERE = dirname(fileURLToPath(import.meta.url)), DIST = join(HERE, "..", "dist"), ROOT = join(HERE, "..", "..");
const args = process.argv.slice(2), mode = args.find(a => ["demo", "uart", "ble"].includes(a)) || "demo";
const opt = n => args.includes("--" + n), chromePath = args[args.indexOf("--chrome") + 1] && args.includes("--chrome") ? args[args.indexOf("--chrome") + 1] : "/usr/bin/google-chrome";
const BOX = mode !== "demo";
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- a static server for dist/ (localhost is a secure context, as Web Bluetooth wants) ----
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const server = createServer(async (q, r) => {
  const p = decodeURIComponent(new URL(q.url, "http://x").pathname); const f = join(DIST, p === "/" ? "index.html" : p);
  if (!f.startsWith(DIST)) { r.writeHead(403); r.end(); return; }
  try { const b = await readFile(f); r.writeHead(200, { "content-type": TYPES[extname(f)] || "application/octet-stream" }); r.end(b); }
  catch { r.writeHead(404); r.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

// ---- the bridge to the real box, and the oracle ----
let bridge = null, lastSt = null, stAt = 0, notifyChain = Promise.resolve(), page = null;
const evBuf = { b: Buffer.alloc(0) };
function watch(bytes) {                                   // the same stream the page gets: keep the newest status JSON
  evBuf.b = Buffer.concat([evBuf.b, bytes]);
  let i;
  while ((i = evBuf.b.indexOf(10)) >= 0) {
    const line = evBuf.b.subarray(0, i).toString("utf8"); evBuf.b = evBuf.b.subarray(i + 1);
    if (line.startsWith('{"st"')) { try { lastSt = JSON.parse(line); stAt = Date.now(); } catch { /* a cut line: the check that reads it fails instead */ } }
  }
}
async function startBridge() {
  const py = join(ROOT, ".local", "venv", "bin", "python");
  bridge = spawn(py, [join(ROOT, "tools", "boxbridge.py"), mode], { stdio: ["pipe", "pipe", "inherit"] });
  const rl = createInterface({ input: bridge.stdout });
  let ready;
  const isReady = new Promise((res, rej) => { ready = res; bridge.on("exit", c => rej(new Error("bridge exited " + c))); });
  rl.on("line", l => {
    const m = JSON.parse(l);
    if (m.ready) { console.log("bridge: " + m.ready); ready(); }
    else if (m.err) console.log("bridge: " + m.err);
    else if (m.n) {
      const b = Buffer.from(m.n, "base64"); watch(b);
      if (page) notifyChain = notifyChain.then(() => page.evaluate(x => window.__boxNotify(x), m.n)).catch(() => {});
    }
  });
  await isReady;
}

// The fake Web Bluetooth: one device, one service, CMD / EVT / SPEC. Writes go to the bridge; the bridge's notifications come back.
const FAKE_BT = () => {
  const evt = new EventTarget(), spec = new EventTarget();
  evt.startNotifications = spec.startNotifications = async function () { return this; };
  const cmd = { writeValueWithResponse: async v => { const u = v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength); await window.__boxWrite(btoa(String.fromCharCode(...u))); } };
  const svc = { getCharacteristic: async u => u.startsWith("7f2a0002") ? cmd : u.startsWith("7f2a0003") ? evt : spec };
  const dev = new EventTarget(); dev.name = "NightStand Nano"; dev.id = "fake";
  dev.gatt = { connected: false, connect: async () => { dev.gatt.connected = true; return { getPrimaryService: async () => svc }; },
               disconnect: () => { if (dev.gatt.connected) { dev.gatt.connected = false; dev.dispatchEvent(new Event("gattserverdisconnected")); } } };
  Object.defineProperty(navigator, "bluetooth", { value: { requestDevice: async () => dev, getAvailability: async () => true } });
  window.__boxNotify = b64 => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); evt.value = new DataView(u.buffer); evt.dispatchEvent(new Event("characteristicvaluechanged")); };
};

// ---- checks ----
const results = [], problems = [];
async function check(name, fn) {
  const t0 = Date.now(); let ok = true, detail = "";
  try { detail = (await fn()) || ""; } catch (e) { ok = false; detail = String(e && e.message || e).split("\n")[0]; }
  results.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${mode.padEnd(4)} ${name.padEnd(44)} ${detail.slice(0, 110)}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
const need = (c, m) => { if (!c) throw new Error(m); };
async function until(fn, ms, what) {
  const t0 = Date.now(); let v;
  while (Date.now() - t0 < ms) { v = await fn(); if (v) return v; await sleep(150); }
  throw new Error("timed out: " + what);
}
const st = () => lastSt;
const fresh = async (pred, ms, what) => BOX ? until(() => Date.now() - stAt < 2500 && lastSt && pred(lastSt) && lastSt, ms, what) : true;
const go = async route => { await page.evaluate(r => { location.hash = "#/" + r; }, route); await sleep(300); };
const texts = sel => page.$$eval(sel, els => els.map(e => e.textContent.trim()));
// open a folder of the list and wait for ITS list (the old rows are marked; a long folder takes a while over a slow link)
async function openDir(name) {
  await page.$$eval("#list li", els => els.forEach(e => { e.dataset.old = "1"; }));
  await page.locator(`#list li[data-name="${name}"]`).click();
  await until(async () => !(await page.$("#list li[data-old]")) && (await page.$("#list li")), 20000, "list of " + name);
}
const logText = () => page.$eval("#log", e => e.textContent).catch(() => "");
// the player panel (transport, volume, output, sleep timer) is in the page on #/now and in a sheet behind the mini player's volume button elsewhere
const shown = sel => page.$eval(sel, e => e.getClientRects().length > 0).catch(() => false);
async function inPanel(fn) {
  const sheet = !(await shown("#player"));
  if (sheet) { await page.click("#miniVol"); await page.waitForSelector("#playerSheet:not([hidden])"); }
  try { return await fn(); } finally { if (sheet) { await page.keyboard.press("Escape"); await sleep(250); } }
}
// rows of the visible page / sheet whose items are not on one line, and controls smaller than 40 px (what a finger needs)
const layoutProblems = () => page.evaluate(() => {
  const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const lab = e => (e.id ? "#" + e.id : e.tagName.toLowerCase() + "." + String(e.className).trim().replace(/\s+/g, ".")) + " '" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 12) + "'";
  const bad = [];
  for (const e of document.querySelectorAll(".top,.mini,.row,.pair,.steps,.chips,.seg.eq,.trange,.dt,.fbar,.pl-tr,.pl-vol,.sheet-h,.sheet-f,.rows li,.nav")) {
    if (!vis(e)) continue;
    const lines = [];
    for (const k of e.children) { if (!vis(k) || getComputedStyle(k).position === "absolute") continue; const r = k.getBoundingClientRect(); if (!lines.some(l => r.top < l.b - 4 && r.bottom > l.t + 4)) lines.push({ t: r.top, b: r.bottom }); }
    if (lines.length > 1) bad.push("wraps: " + lab(e));
  }
  for (const e of document.querySelectorAll("button,select,input,summary,a.ent,a.back,a.nav-i,li[tabindex]")) {
    if (!vis(e) || e.closest("#log")) continue;
    const r = (e.matches("input[type=checkbox]") && e.closest("label") ? e.closest("label") : e).getBoundingClientRect();
    if (r.height < 40 || r.width < 40) bad.push(`small: ${lab(e)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    if (r.right > innerWidth + 1 || r.left < -1) bad.push("off screen: " + lab(e));
  }
  if (document.documentElement.scrollWidth > innerWidth) bad.push("the page scrolls sideways");
  return bad;
});

// ---- run ----
if (BOX) await startBridge();
const browser = await chromium.launch({ executablePath: chromePath, headless: !opt("headed") });
const ctx = await browser.newContext({ locale: "zh-TW", viewport: { width: 1200, height: 900 } });
page = await ctx.newPage();
page.on("pageerror", e => problems.push("page error: " + e.message));
page.on("console", m => { if (m.type() === "error" && !/radio-browser|Failed to load resource/.test(m.text())) problems.push("console: " + m.text()); });
if (BOX) {
  await page.exposeFunction("__boxWrite", b64 => { bridge.stdin.write(JSON.stringify({ w: b64 }) + "\n"); });
  await page.addInitScript(FAKE_BT);
}
await page.goto(base + (BOX ? "" : "?demo"));
console.log(`== page ${mode}`);

await check("connect", async () => {
  await page.evaluate(() => { const n = document.getElementById("helpOk"); if (n && !n.closest("[hidden]")) n.click(); });
  if (BOX) await page.click("#btnConnect");
  await page.waitForSelector("#dConn.on", { timeout: 20000 });
  await fresh(() => true, 8000, "first status");
  return BOX ? `st ${st().st}, vol ${st().vol}` : "demo";
});

await check("stop from the player panel", async () => {
  await inPanel(() => page.click("#btnStop")); await fresh(s => s.st === "idle", 8000, "idle"); return BOX ? "idle" : "";
});

await check("music: list, no JSON row", async () => {
  await go("music");
  const rows = await until(async () => { const t = await texts("#list li[data-name]"); return t.length ? t : null; }, 10000, "list");
  need(!rows.some(t => t.includes("{")), "a row holds JSON: " + rows.find(t => t.includes("{")));
  need(!rows.some(t => t.includes("�")), "a name is garbled (a character cut between notifications): " + rows.find(t => t.includes("�")));
  need(!(await texts("#list li")).some(x => x.includes("_player")), "the system folder _player is listed");
  need((await page.textContent("#cwd")) === "/sdcard", "cwd " + await page.textContent("#cwd"));
  return `${rows.length} rows: ${rows.slice(0, 3).join(" ")}`;
});

let folderName = "";
await check("music: double tap a folder opens it once", async () => {
  const dirs = await page.$$eval("#list li[data-name$='/']", els => els.map(e => e.dataset.name));
  need(dirs.length, "no folder");
  folderName = dirs.find(d => d !== "_player/") || dirs[0];
  const li = page.locator(`#list li[data-name="${folderName}"]`);
  await li.dblclick();                       // two quick taps on the same row, before the new list is drawn: still one level
  await sleep(1500);
  const cwd = await page.textContent("#cwd");
  need(cwd === "/sdcard/" + folderName.slice(0, -1), "cwd " + cwd);
  return cwd;
});

await check("music: up", async () => {
  await page.click("#btnUp"); await until(async () => (await page.textContent("#cwd")) === "/sdcard", 5000, "/sdcard"); return "/sdcard";
});

await check("music: tap a file plays it", async () => {
  // go into folders until one lists a file (not _player)
  for (let depth = 0; depth < 4; depth++) {
    const f = await page.$$eval("#list li[data-name]:not([data-name$='/'])", els => els.map(e => e.dataset.name));
    if (f.length) {
      await page.locator(`#list li[data-name="${f[0]}"]`).click();
      await fresh(s => s.st === "playing" && s.file && s.file.endsWith(f[0]), 10000, "playing " + f[0]);
      const msg = await page.textContent("#playMsg");
      need(!msg.trim(), "message: " + msg);
      return f[0];
    }
    const d = await page.$$eval("#list li[data-name$='/']", els => els.map(e => e.dataset.name).filter(n => n !== "_player/"));
    need(d.length, "no file found");
    await openDir(d[0]);
  }
  throw new Error("no file within 4 levels");
});

await check("mini player: one row; play / pause; the volume button opens the player sheet", async () => {
  need(await shown("#mini") && !(await shown("#player")), "on Music the mini player is shown and the panel is not");
  const h = await page.$eval("#mini", e => e.getBoundingClientRect().height); need(h <= 64, "the mini player is " + h + " px high");
  need((await page.textContent("#cbTitle")).trim() !== "—", "no title in the mini player");
  await page.click("#miniPlay"); await fresh(s => s.st === "paused", 6000, "paused");
  await until(async () => (await page.getAttribute("#miniPlay", "aria-label")) === "播放", 4000, "the mini button offers Play while paused");
  await page.click("#miniPlay"); await fresh(s => s.st === "playing", 6000, "playing again");
  await page.focus("#miniVol"); await page.keyboard.press("Enter");
  await page.waitForSelector("#playerSheet:not([hidden])");
  need(await shown("#btnStop") && await shown("#vol") && await shown("#out") && await shown("#timer"), "the sheet lacks transport / volume / output / sleep timer");
  need((await page.getAttribute("#playerSheet", "aria-modal")) === "true" && (await page.getAttribute("#playerSheet", "role")) === "dialog", "not a modal dialog");
  need(await page.$eval("#app", e => e.inert), "the page behind the sheet is not inert");
  need(await page.evaluate(() => document.getElementById("playerSheet").contains(document.activeElement)), "the focus is not in the sheet");
  for (let i = 0; i < 30; i++) { await page.keyboard.press("Tab"); need(await page.evaluate(() => document.getElementById("playerSheet").contains(document.activeElement)), "Tab left the sheet"); }
  await page.keyboard.press("Escape"); await sleep(300);
  need(await page.$eval("#sheets", e => e.hidden) && !(await page.$eval("#app", e => e.inert)), "Esc did not close the sheet");
  need(await page.evaluate(() => document.activeElement.id === "miniVol"), "the focus did not return to the volume button");
  await page.click("#miniVol"); await page.waitForSelector("#playerSheet:not([hidden])");
  await page.mouse.click(5, 5); await sleep(300);                         // the backdrop
  need(await page.$eval("#sheets", e => e.hidden), "a click on the backdrop did not close the sheet");
  await page.click("#miniVol"); await page.waitForSelector("#playerSheet:not([hidden])");
  await page.goBack(); await sleep(300);                                  // the browser's Back closes the sheet and stays on the page
  need(await page.$eval("#sheets", e => e.hidden) && (await page.evaluate(() => location.hash)) === "#/music", "Back did not just close the sheet");
  return h + " px";
});

await check("volume: -5 -1 +1 +5 add up, one `vol N` after the taps stop; the slider sends on release", async () => {
  const cmds = async () => (await logText()).split("\n").filter(l => /^> vol \d+/.test(l));
  return inPanel(async () => {
    const v0 = +(await page.inputValue("#vol")), n0 = (await cmds()).length;
    const up = v0 <= 90;                                                   // stay inside 0..limit
    for (const d of up ? ["1", "1", "5"] : ["-1", "-1", "-5"]) await page.click(`#volSteps [data-vs="${d}"]`);
    const want = v0 + (up ? 7 : -7);
    need((await page.textContent("#volv")).trim() === String(want) && (await page.textContent("#miniVolV")).trim() === String(want), "the number did not follow the taps");
    need((await cmds()).length === n0, "a command went out before the taps stopped");
    await sleep(700);
    const c = await cmds(); need(c.length === n0 + 1 && c[c.length - 1] === "> vol " + want, "expected one `vol " + want + "`, got " + c.slice(n0).join(", "));
    await fresh(s => s.vol === want, 6000, "vol " + want);
    await page.click(`#volSteps [data-vs="${up ? "-5" : "5"}"]`); await page.click(`#volSteps [data-vs="${up ? "-1" : "1"}"]`); await page.click(`#volSteps [data-vs="${up ? "-1" : "1"}"]`);
    await sleep(700); await fresh(s => s.vol === v0, 6000, "vol back to " + v0);
    await page.focus("#vol"); await page.keyboard.press("ArrowRight"); await sleep(400);     // a key on the slider is input + change
    const c2 = await cmds(); need(c2[c2.length - 1] === "> vol " + (v0 + 1), "the slider did not send: " + c2[c2.length - 1]);
    await page.keyboard.press("ArrowLeft"); await sleep(400);
    await page.evaluate(() => document.activeElement.blur());
    return `${v0} -> ${want} -> ${v0}`;
  });
});

await check("output: the choice is in the panel and is sent", async () => {
  return inPanel(async () => {
    need((await page.$$("#out button")).length === 4, "four outputs");
    const was = await page.$eval("#out button.on", e => e.dataset.v).catch(() => "auto");
    await page.click("#out button[data-v='dac']"); await sleep(800);
    need(/> out dac/.test(await logText()), "`out dac` was not sent");
    need(await page.$eval("#out button[data-v='dac']", e => e.classList.contains("on")), "DAC is not marked");
    if (was !== "dac") { await page.click(`#out button[data-v='${was}']`); await sleep(800); }
    return "dac, back to " + was;
  });
});

await check("now: title shows, pause / resume", async () => {
  await go("now");
  need(await shown("#player") && !(await shown("#mini")), "on Now the panel is in the page and the mini player is hidden");
  need((await page.textContent("#topTitle")).trim() === "播放中", "top bar title");
  const title = await until(async () => { const t = (await page.textContent("#file")).trim(); return t && t !== "—" ? t : null; }, 6000, "title");
  await page.click("#btnPlay"); await fresh(s => s.st === "paused", 6000, "paused");
  await page.click("#btnPlay"); await fresh(s => s.st === "playing", 6000, "playing again");
  return title.slice(0, 60);
});

await check("now: sleep timer 15 then off", async () => {
  await page.click("#timer button[data-v='15']"); await fresh(s => s.sleep > 0, 6000, "sleep set");
  await page.click("#timer button[data-v='0']"); await fresh(s => s.sleep === 0, 6000, "sleep off");
  return BOX ? "box sleep set and cleared" : "";
});

await check("radio: favourites listed, tap plays", async () => {
  await go("radio");
  const names = await until(async () => { const t = await texts("#favBox .rmain .rname"); return t.length ? t : null; }, 10000, "favourites");
  await page.locator("#favBox .rmain").first().click();
  await fresh(s => s.st === "playing" && s.fmt === "Radio" && s.pos > 1000, 30000, "radio playing");
  const rs = await page.textContent("#rstate");
  return `${names[0]}; ${rs.trim().slice(0, 50)}`;
});

await check("radio: favourites move up and down and sort by name", async () => {
  await go("radio");
  await until(async () => { const t = await texts("#favBox .rmain .rname"); return t.length >= 3 ? t : null; }, 10000, "favourites");
  need(await page.$eval("#favBox .rrow:first-child .star", e => e.disabled), "the first row can move up");
  await page.locator("#favBox .rrow:nth-child(3) .star").first().click();
  const moved = await until(async () => { const t = await texts("#favBox .rmain .rname"); return /Radio Paradise/.test(t[2]) ? t : null; }, 8000, "moved");
  need(/Salad/.test(moved[0]) && /Radio Paradise/.test(moved[2]) && !/Radio Paradise/.test(moved[1]), "after a move: " + moved.join(" | "));
  await page.click("#favBox .row button:nth-child(3)");
  const sorted = await until(async () => { const t = await texts("#favBox .rmain .rname"); return /Radio Paradise/.test(t[0]) ? t : null; }, 8000, "sorted");
  need(/SomaFM/.test(sorted[1]), "after the sort: " + sorted.join(" | "));
  return sorted.join(" | ").slice(0, 80);
});

await check("radio: search, star saves with feedback, ✕ removes", async () => {
  const before = (await texts("#favBox .rmain .rname")).length;
  await page.fill("#findBox input[type=search]", BOX ? "lofi" : "");    // the demo fakes radio-browser with a few stations
  await page.locator("#findBox button.primary").click();
  await until(async () => (await page.$$("#findBox .rlist .star[aria-pressed=false]")).length, 20000, "search results")
    .catch(async e => { throw new Error(e.message + ": " + (await page.textContent("#findBox [role=status]"))); });
  const name = (await texts("#findBox .rlist li:has(.star[aria-pressed=false]) .rname"))[0];
  await page.locator("#findBox .rlist .star[aria-pressed=false]").first().click();
  // the feedback is the star's own message: "「name」已存到卡上。" (rn.savedOne), or an error in red; not the search's "N 個電台"
  const note = await until(async () => {
    const e = await page.$("#findBox [role=status]"), t = (await e.textContent()).trim(), bad = await e.evaluate(x => x.classList.contains("bad"));
    return /已存到卡上/.test(t) || bad ? (bad ? "ERROR " : "") + t : null;
  }, 10000, "feedback after the star");
  need(!note.startsWith("ERROR"), note);
  const after = await until(async () => { const n = (await texts("#favBox .rmain .rname")).length; return n === before + 1 ? n : null; }, 6000, "one more favourite");
  await page.locator("#favBox .rrow .star").last().click();
  await until(async () => (await texts("#favBox .rmain .rname")).length === before, 8000, "removed again");
  return `"${name}": ${note.slice(0, 50)}; ${before} -> ${after} -> ${before}`;
});

await check("ambient: scenes listed, tap plays", async () => {
  await go("ambient");
  const n = await until(async () => (await page.$$("#scenes li[data-en]")).length, 15000, "scenes");
  await page.locator("#scenes li[data-en]").first().click();
  await fresh(s => s.st === "playing" && s.pos > 500, 10000, "scene playing");
  return `${n} scenes`;
});

await check("ambient: noise plays", async () => {
  await page.locator("#noise button").nth(1).click();
  await fresh(s => s.st === "playing" && /noise|Noise/i.test(s.fmt + s.file), 8000, "noise playing");
  await inPanel(() => page.click("#btnStop")); await fresh(s => s.st === "idle", 8000, "idle");
  return BOX ? `${st().st}` : "";
});

for (const r of ["settings", "settings/output", "settings/card", "settings/wifi", "settings/time", "settings/night", "settings/fx", "settings/keys", "settings/led", "settings/viz", "settings/lang", "settings/diag", "settings/update", "settings/schedule", "now/lyrics"]) {
  await check("page " + r, async () => {
    await go(r); await sleep(1200);
    const vis = await page.$eval(`[data-page="${r}"]`, e => !e.hidden);
    need(vis, "not shown");
    const bad = await page.$$eval(`[data-page="${r}"] *`, els => els.filter(e => !e.children.length && !e.closest("#log") && /\{"st"|�|undefined|NaN/.test(e.textContent)).map(e => e.textContent.slice(0, 60)));
    need(!bad.length, "shows: " + bad[0]);
    const title = (await page.textContent("#topTitle")).trim(); need(title && title === await page.$eval(`[data-page="${r}"]`, e => e.getAttribute("aria-label")), "top bar title: " + title);
    need((await page.$eval("#topBack", e => e.hidden)) === (r === "settings"), "Back arrow");
    return title;
  });
}

await check("schedule: turn on, add a segment in the sheet, switch it, exclude a range, skip today, delete", async () => {
  await go("settings/schedule"); await sleep(1500);
  need(!(await page.$eval("#schOn", e => e.disabled)), "master switch disabled");
  const wasOn = await page.$eval("#schOn", e => e.checked);
  if (BOX) { await page.click("#schOn"); await sleep(1500); need((await page.$eval("#schOn", e => e.checked)) !== wasOn, "the switch did not change"); await page.click("#schOn"); await sleep(1500); return "switch toggled and put back"; }
  need((await page.$$("#schSegs .rowb")).length === 0 && /還沒有時段/.test(await page.textContent("#schSegs")), "an unused box lists no segment");
  await page.click("#schOn"); await sleep(1500);
  need(await page.$eval("#schOn", e => e.checked), "master did not stay on");
  // a new segment: the sheet opens with defaults (every day, 22:30 - 06:30); nothing is sent before Save
  await page.click("#schAdd"); await page.waitForSelector("#schSheet:not([hidden])");
  need((await page.inputValue("#schStart")) === "22:30" && (await page.inputValue("#schEnd")) === "06:30", "defaults not filled");
  need((await page.$$("#schDays button[aria-pressed=true]")).length === 7, "seven days ticked by default");
  need((await page.getAttribute("#schStart", "type")) === "text", "the time box must be a 24-hour text box");
  await page.click("#schDays button:nth-child(6)"); await page.click("#schDays button:nth-child(7)");
  await page.fill("#schEnd", "630"); await page.dispatchEvent("#schEnd", "change");
  need((await page.inputValue("#schEnd")) === "06:30", "630 is not read as 06:30");
  await page.fill("#schEnd", "22:32"); await page.dispatchEvent("#schEnd", "change"); await page.click("#schSave"); await sleep(600);
  need(/至少/.test(await page.textContent("#schMsg")) && !(await page.$eval("#schSheet", e => e.hidden)), "a 2-minute segment is not refused");
  need(!/> sched set/.test(await logText()), "a segment was sent before it could be kept");
  await page.fill("#schEnd", "06:30"); await page.dispatchEvent("#schEnd", "change");
  await page.selectOption("#schSrc", "noise:brown"); await page.click("#schKeep"); await page.click("#schVol [data-vs='5']"); await page.click("#schVol [data-vs='-1']");
  await page.click("#schSave"); await sleep(1500);
  need(await page.$eval("#sheets", e => e.hidden), "the sheet stayed open after Save");
  need(/> sched set 1 1111100 22:30 06:30 noise:brown 44 on/.test(await logText()), "sched set: " + (await logText()).split("\n").filter(l => /> sched/.test(l)).pop());
  const row = (await page.textContent("#schSegs .rowb")).trim();
  need(/週一至週五/.test(row) && /22:30–06:30/.test(row) && /音量 44/.test(row), "summary row: " + row);
  need(/下一次/.test(await page.textContent("#schStatus")), "no next start in the status");
  // the row's switch turns the segment off and on without opening the editor
  await page.click("#schSegs li .sw"); await sleep(1500);
  need(/> sched set 1 1111100 22:30 06:30 noise:brown 44 off/.test(await logText()) && !(await page.$eval("#schSegs li input", e => e.checked)), "the row switch did not turn the segment off");
  await page.click("#schSegs li .sw"); await sleep(1500);
  // edit: the row opens the same sheet with its values; Cancel changes nothing
  await page.click("#schSegs .rowb"); await page.waitForSelector("#schSheet:not([hidden])");
  need((await page.$$("#schDays button[aria-pressed=true]")).length === 5 && (await page.inputValue("#schSrc")) === "noise:brown" && (await page.textContent("#schVolV")).trim() === "44", "the editor does not show the segment");
  await page.click("#schDays button:nth-child(1)"); await page.click("#schSheet [data-close] >> nth=1"); await sleep(1200);
  need(/週一至週五/.test(await page.textContent("#schSegs .rowb")), "Cancel changed the segment");
  // excluded ranges
  await page.click("#schExOpen"); await page.waitForSelector("#schExSheet:not([hidden])");
  await page.click("#schExAdd"); need(/日期/.test(await page.textContent("#schExMsg")), "no date, no message");
  await page.fill("#schD1", "2026-12-02"); await page.fill("#schD2", "2026-12-06"); await page.click("#schExAdd"); await sleep(1500);
  need(/12\/2 ~ 12\/6/.test(await page.$eval("#schEx", e => e.textContent)), "range not listed: " + await page.$eval("#schEx", e => e.textContent));
  await page.click("#schExOpen"); await page.waitForSelector("#schExSheet:not([hidden])");
  await page.fill("#schD1", "2026-12-20"); await page.fill("#schT1", "18:00"); await page.fill("#schD2", "2026-12-21"); await page.fill("#schT2", "09:00"); await page.click("#schExAdd"); await sleep(1500);
  need(/12\/20 18:00 ~ 12\/21 09:00/.test(await page.$eval("#schEx", e => e.textContent)), "range with times not listed");
  await page.click("#schSkip"); await sleep(1500);
  const n = (await page.$$("#schEx li button")).length; need(n === 3, "three ranges expected, " + n);
  await page.click("#schEx li button >> nth=0"); await sleep(1500);
  need((await page.$$("#schEx li button")).length === 2, "delete did not remove one");
  // delete the segment from its sheet
  await page.click("#schSegs .rowb"); await page.waitForSelector("#schSheet:not([hidden])"); await page.click("#schDel"); await sleep(1500);
  need(/> sched del 1/.test(await logText()) && (await page.$$("#schSegs .rowb")).length === 0, "the segment was not deleted");
  return row.replace(/\s+/g, " ");
});

await check("night: 24-hour text boxes set the schedule", async () => {
  if (BOX) return "skipped on the real box";
  await go("settings/night"); await sleep(800);
  need((await page.getAttribute("#nFrom", "type")) === "text", "a locale time input");
  await page.fill("#nFrom", "2315"); await page.dispatchEvent("#nFrom", "change"); await page.fill("#nTo", "7"); await page.dispatchEvent("#nTo", "change");
  need((await page.inputValue("#nFrom")) === "23:15" && (await page.inputValue("#nTo")) === "07:00", "not normalised");
  await page.click("#btnNight"); await sleep(800);
  need(/> night auto 23:15 07:00/.test(await logText()), "night auto was not sent");
  return "night auto 23:15 07:00";
});

await check("music: the play mode is a sheet, its entry shows what is set", async () => {
  if (BOX) return "skipped on the real box";
  await go("music"); await sleep(500);
  await page.click("#modeOpen"); await page.waitForSelector("#modeSheet:not([hidden])");
  await page.click("#mode button[data-v='shuffle']"); await sleep(600);
  need(/> mode shuffle/.test(await logText()), "mode shuffle was not sent");
  await page.keyboard.press("Escape"); await sleep(1500);
  need(/隨機/.test(await page.textContent("#modeSum")), "summary: " + await page.textContent("#modeSum"));
  await page.click("#modeOpen"); await page.click("#mode button[data-v='folder']"); await page.keyboard.press("Escape"); await sleep(300);
  return "";
});

// a phone: nothing wraps, nothing is too small to tap, every sheet fits
for (const [w, h] of [[360, 740], [412, 860]]) {
  await check(`phone ${w} px: rows stay on one line, controls are 40 px or more`, async () => {
    if (BOX) return "skipped on the real box";
    await page.setViewportSize({ width: w, height: h });
    try {
      const all = [];
      for (const r of ["now", "now/lyrics", "music", "radio", "ambient", "settings", "settings/output", "settings/fx", "settings/night", "settings/viz", "settings/wifi", "settings/time", "settings/card", "settings/keys", "settings/led", "settings/lang", "settings/diag", "settings/update", "settings/schedule"]) {
        await go(r); await sleep(r === "settings/schedule" ? 1500 : 500);
        all.push(...(await layoutProblems()).map(x => r + " " + x));
        if (r !== "now") { const m = await page.$eval("#mini", e => e.getBoundingClientRect().height); if (m > 64) all.push(r + " mini player " + m + " px"); }
      }
      // the sheets
      await go("music"); await page.click("#miniVol"); await sleep(300); all.push(...(await layoutProblems()).map(x => "player sheet " + x)); await page.keyboard.press("Escape"); await sleep(250);
      await page.click("#modeOpen"); await sleep(300); all.push(...(await layoutProblems()).map(x => "mode sheet " + x)); await page.keyboard.press("Escape"); await sleep(250);
      await go("settings/schedule"); await sleep(1500);
      await page.click("#schAdd"); await sleep(300); await page.click("#schKeep");
      const tops = await page.$$eval("#schDays button", els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().top)))].length);
      if (tops !== 1 || (await page.$$("#schDays button")).length !== 7) all.push("the seven weekday chips are on " + tops + " lines");
      all.push(...(await layoutProblems()).map(x => "segment sheet " + x)); await page.keyboard.press("Escape"); await sleep(250);
      await page.click("#schExOpen"); await sleep(300); all.push(...(await layoutProblems()).map(x => "range sheet " + x)); await page.keyboard.press("Escape"); await sleep(250);
      need(!all.length, all.length + ": " + all.slice(0, 4).join(" | "));
      return "19 pages, 4 sheets";
    } finally { await page.setViewportSize({ width: 1200, height: 900 }); }
  });
}

await check("library: the entry shows the count, search finds by title / artist / CJK, a result plays, Rescan, Shuffle everything", async () => {
  await go("music"); await sleep(1200);
  need(!(await page.$eval("#libOpen", e => e.hidden)), "no library entry");
  need(/6 首歌/.test(await page.textContent("#libSum")), "summary: " + await page.textContent("#libSum"));
  await page.click("#libOpen"); await sleep(500);
  await page.fill("#libQ", "radiohead"); await sleep(900);
  need((await page.$$("#libRes li")).length === 2, "radiohead: " + (await page.$$("#libRes li")).length);
  await page.fill("#libQ", "夜曲"); await sleep(900);
  need(/周杰倫/.test(await page.textContent("#libRes")), "CJK search");
  await page.fill("#libQ", "zzzz"); await sleep(900);
  need(/找不到/.test(await page.textContent("#libRes")), "empty result");
  await page.fill("#libQ", "moon"); await sleep(900);
  await page.click("#libRes li"); await sleep(600);
  need(/play \/sdcard\/Jazz\/moon\.mp3/.test(await page.$eval("#log", e => e.textContent)), "the result did not play");
  await page.click("#libScan"); await sleep(600);
  need(/> lib scan/.test(await page.$eval("#log", e => e.textContent)), "no scan command");
  await page.click("#libShuffle"); await sleep(600);
  const lg = await page.$eval("#log", e => e.textContent);
  need(/> mode shuffle/.test(lg) && /> play \/sdcard(\n|$)/.test(lg), "shuffle everything");
  await page.click("#libSheet [data-close].sheet-x"); await sleep(300);
  return "ok";
});

await check("restart: the button asks first, Cancel sends nothing, Restart sends `reboot yes`", async () => {
  await go("settings/diag"); await sleep(800);
  need(!(await page.$eval("#rbOpen", e => e.disabled)), "the button is disabled while connected");
  await page.click("#rbOpen"); await sleep(300);
  need(!(await page.$eval("#rbSheet", e => e.hidden)), "no confirmation sheet");
  await page.click("#rbSheet footer [data-close]"); await sleep(300);
  need(!/> reboot/.test(await page.$eval("#log", e => e.textContent)), "reboot sent after Cancel");
  if (BOX) return "skipped on the real box (it would restart)";
  await page.click("#rbOpen"); await sleep(300); await page.click("#rbYes"); await sleep(600);
  need(/> reboot yes/.test(await page.$eval("#log", e => e.textContent)), "no `reboot yes`");
  return "ok";
});

await check("wifi: the auto-off setting is shown and changes with `wifi auto`", async () => {
  await go("settings/wifi"); await sleep(1500);
  need(!(await page.$eval("#wifiBox select", e => e.closest("label").hidden)), "no auto-off setting");
  need((await page.$eval("#wifiBox select", e => e.value)) === "5", "default is not 5 minutes");
  if (BOX) return "shown (not changed on the real box)";
  await page.selectOption("#wifiBox select", "15"); await sleep(800);
  need(/> wifi auto 15/.test(await page.$eval("#log", e => e.textContent)), "no `wifi auto 15`");
  await page.selectOption("#wifiBox select", "0"); await sleep(800);
  need(/> wifi auto off/.test(await page.$eval("#log", e => e.textContent)), "no `wifi auto off`");
  return "ok";
});

await check("update: check shows the latest version; the update waits for the agreement, shows progress", async () => {
  await go("settings/update"); await sleep(1500);
  need(!(await page.$eval("#otaCheck", e => e.disabled)), "check button disabled");
  need(/\d+\.\d+/.test(await page.$eval("#otaInfo", e => e.textContent)), "no version in the info");
  await page.click("#otaCheck");
  await page.waitForFunction(() => /已是最新版|有新版本|查詢|沒有更新/.test(document.getElementById("otaState").textContent), null, { timeout: 15000 });
  await page.waitForFunction(() => /已是最新版|有新版本|沒有更新/.test(document.getElementById("otaState").textContent), null, { timeout: 20000 });
  const line = await page.$eval("#otaState", e => e.textContent);
  if (BOX) return line;                                      // a real box is never updated by the test
  need(/有新版本/.test(line), "no new version offered: " + line);
  need(await page.$eval("#otaAsk", e => e.hidden), "the agreement is shown before the click");
  await page.click("#otaGo");
  need(!(await page.$eval("#otaAsk", e => e.hidden)), "no agreement asked");
  await page.click("#otaNo");
  need(await page.$eval("#otaAsk", e => e.hidden) && !(await page.$eval("#otaGo", e => e.hidden)), "cancel did not go back");
  await page.click("#otaGo"); await page.click("#otaYes");
  await page.waitForFunction(() => !document.getElementById("otaProg").hidden, null, { timeout: 8000 });
  await page.waitForFunction(() => document.getElementById("otaBar").value > 10, null, { timeout: 10000 });
  const txt = await page.$eval("#otaBarText", e => e.textContent);
  need(/MB/.test(txt) && /%/.test(txt), "progress text: " + txt);
  await page.waitForFunction(() => !document.getElementById("otaRestart").hidden, null, { timeout: 15000 });
  return line + " | " + txt;
});

// ---- presence: the heartbeat `hb` and the idle disconnect (core/idle.js), with the 20 minutes shortened by ?demo&idle=<seconds> ----
if (!BOX) {
  const open = async (query, route) => {
    const c = await browser.newContext({ locale: "zh-TW", viewport: { width: 412, height: 860 } }), p = await c.newPage();
    p.on("pageerror", e => problems.push("page error: " + e.message));
    await p.addInitScript(() => { try { localStorage.setItem("nsn.help", "1"); } catch { /* no storage */ } });
    await p.goto(base + "?demo&" + query + "#/" + route);
    await p.waitForSelector("#dConn.on", { timeout: 10000 });
    return p;
  };
  const hb = p => p.evaluate(() => window.NSN_DEMO_HB || 0);
  const linkOn = p => p.$eval("#dConn", e => e.classList.contains("on"));

  await check("keys: the BOOT key row is there with its own map, and hidden for a firmware that does not list it", async () => {
    const p = await open("", "settings/keys");
    try {
      await p.waitForFunction(() => document.querySelector('#keyGrid [data-b="b"]') && !document.querySelector('#keyGrid [data-b="b"]').hidden, null, { timeout: 8000 });
      need(await p.$eval('#keyGrid [data-b="b"] select', e => e.value) === "play", "the BOOT key's single click is not play");
      need(await p.$$eval('#keyGrid .keyrow:not([hidden])', r => r.length) === 4, "not four rows");
    } finally { await p.context().close(); }
    const q = await open("boot=old", "settings/keys");
    try {
      await sleep(1500);
      need(await q.$eval('#keyGrid [data-b="b"]', e => e.hidden), "the BOOT row shows for a firmware without it");
      need(await q.$$eval('#keyGrid .keyrow:not([hidden])', r => r.length) === 3, "not three rows");
    } finally { await q.context().close(); }
    return "ok";
  });

  await check("old firmware: the page offers the update once, 'Later' is remembered, the button leads to the update page", async () => {
    const p = await open("fw=old", "now");
    try {
      await p.waitForSelector("#fwOldSheet:not([hidden])", { timeout: 8000 });
      need(/0\.2\.6/.test(await p.textContent("#fwOldText")), "no version in the text: " + await p.textContent("#fwOldText"));
      await p.click("#fwOldSheet [data-close].sheet-x"); await sleep(400);
      need(await p.$eval("#fwOldSheet", e => e.hidden), "the sheet did not close");
      await p.reload(); await p.waitForSelector("#dConn.on", { timeout: 10000 }); await sleep(1500);
      need(await p.$eval("#fwOldSheet", e => e.hidden), "asked again after 'Later' in the same tab");
      await p.evaluate(() => sessionStorage.clear()); await p.reload(); await p.waitForSelector("#fwOldSheet:not([hidden])", { timeout: 8000 });
      await p.click("#fwOldGo"); await sleep(600);
      need(await p.evaluate(() => location.hash) === "#/settings/update", "not on the update page: " + await p.evaluate(() => location.hash));
      need(await p.$eval("#fwOldSheet", e => e.hidden) && await p.$eval("#app", e => !e.inert), "the sheet or inert state stayed");
      await p.waitForFunction(() => /0\.2\.7/.test(document.getElementById("otaState").textContent), null, { timeout: 8000 });   // the check ran without a click
    } finally { await p.context().close(); }
    const q = await open("", "now");
    try { await sleep(1500); need(await q.$eval("#fwOldSheet", e => e.hidden), "the current firmware was told to update"); } finally { await q.context().close(); }
    return "ok";
  });

  await check("presence: polling alone does not keep the link; notice with Connect; no reconnect by itself", async () => {
    const p = await open("idle=3", "settings");          // no user action from here on; the page polls `st` every second
    try {
      await sleep(600); const first = await hb(p); need(first >= 1, "no heartbeat right after connecting");
      await p.waitForFunction(() => !document.getElementById("dConn").classList.contains("on"), null, { timeout: 8000 });
      const polls = (await p.$eval("#log", e => e.textContent)).split("\n").filter(l => l === "> st").length;
      need(polls >= 2, "the status poll did not run meanwhile (" + polls + ")");
      need(!(await p.$eval("#idleNotice", e => e.hidden)) && /沒有操作/.test(await p.textContent("#idleText")), "no notice: " + await p.textContent("#idleText"));
      need((await p.textContent("#connTxt")).trim() === "未連線" && (await p.textContent("#btnConnect")).trim() === "連線", "not the state the Disconnect button leaves");
      const n = await hb(p); await sleep(2500);
      need(!(await linkOn(p)), "the page connected again by itself"); need((await hb(p)) === n, "a heartbeat was sent while not connected");
      await p.click("#idleConnect"); await p.waitForSelector("#dConn.on", { timeout: 8000 }); await sleep(400);
      need(await p.$eval("#idleNotice", e => e.hidden), "the notice stayed after connecting again");
      need((await hb(p)) > n, "no heartbeat after connecting again");
      return `${first} hb, ${polls} polls, then disconnected; Connect brings it back`;
    } finally { await p.context().close(); }
  });

  await check("presence: watching the now-playing page counts; a hidden page sends no hb and is let go", async () => {
    const p = await open("idle=3", "now");
    try {
      await sleep(7000);                                  // more than twice the limit, not one action
      need(await linkOn(p), "disconnected while the Now page was being watched");
      const n = await hb(p); need(n >= 4, "heartbeats while watching: " + n);
      // the tab goes to the background (the screen turns off)
      await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
      await sleep(700); const h0 = await hb(p);           // (one that was already on its way may still land)
      await sleep(1800); need(await linkOn(p), "let go before the limit");
      need((await hb(p)) === h0, "a heartbeat was sent from a hidden page");
      await p.waitForFunction(() => !document.getElementById("dConn").classList.contains("on"), null, { timeout: 6000 });
      need((await hb(p)) === h0, "a heartbeat was sent from a hidden page");
      return `${n} hb in 7 s of watching; hidden: none, disconnected`;
    } finally { await p.context().close(); }
  });

  await check("presence: a user action sends hb at once, at most one per gap, and keeps the link", async () => {
    let p = await open("idle=3", "settings");
    try {
      for (let i = 0; i < 6; i++) { await sleep(1000); await p.mouse.click(200, 30); }     // twice the limit, with a tap every second
      need(await linkOn(p), "disconnected although the user kept tapping");
    } finally { await p.context().close(); }
    p = await open("idle=30", "settings");               // hb every 10 s, at most one per 5 s
    try {
      await sleep(5400); const a = await hb(p); need(a === 1, "heartbeats 5 s after connecting: " + a);
      await p.keyboard.press("Shift"); await sleep(300); const b = await hb(p); need(b === a + 1, `a key press sent ${b - a} heartbeats`);
      await p.mouse.click(200, 30); await p.mouse.click(200, 30); await sleep(300); need((await hb(p)) === b, "actions inside the gap sent more heartbeats");
      return "tapping keeps the link; hb at once, then none inside the gap";
    } finally { await p.context().close(); }
  });
}

await check("log: no lost or late replies", async () => {
  const l = await logText();
  const bad = l.split("\n").filter(x => /no reply to|lines arrived|write failed/.test(x));
  need(!bad.length, bad.slice(0, 2).join(" | "));
  return `${l.split("\n").length} log lines`;
});

await check("no page errors", async () => { need(!problems.length, problems.slice(0, 2).join(" | ")); return ""; });

if (BOX) { await page.click("#btnStop").catch(() => {}); await sleep(800); }
const bad = results.filter(r => !r.ok);
console.log(`\n${results.length - bad.length} passed, ${bad.length} failed`);
for (const r of bad) console.log(`  FAIL ${r.name}: ${r.detail}`);
if (!opt("keep")) { await browser.close(); server.close(); if (bridge) bridge.kill(); }
process.exit(bad.length ? 1 : 0);
