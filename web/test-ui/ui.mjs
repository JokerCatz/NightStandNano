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

await check("stop from the bar", async () => {
  await page.click("#btnStop"); await fresh(s => s.st === "idle", 8000, "idle"); return BOX ? "idle" : "";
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

await check("now: title shows, pause / resume", async () => {
  await go("now");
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
  await page.click("#btnStop"); await fresh(s => s.st === "idle", 8000, "idle");
  return BOX ? `${st().st}` : "";
});

for (const r of ["settings", "settings/output", "settings/card", "settings/wifi", "settings/time", "settings/night", "settings/fx", "settings/keys", "settings/led", "settings/viz", "settings/lang", "settings/diag", "settings/update", "settings/schedule", "now/lyrics"]) {
  await check("page " + r, async () => {
    await go(r); await sleep(1200);
    const vis = await page.$eval(`[data-page="${r}"]`, e => !e.hidden);
    need(vis, "not shown");
    const bad = await page.$$eval(`[data-page="${r}"] *`, els => els.filter(e => !e.children.length && !e.closest("#log") && /\{"st"|�|undefined|NaN/.test(e.textContent)).map(e => e.textContent.slice(0, 60)));
    need(!bad.length, "shows: " + bad[0]);
    return "";
  });
}

await check("schedule: turn on, set a segment, exclude a range, skip today, delete", async () => {
  await go("settings/schedule"); await sleep(1500);
  need((await page.$$("#schSegs .seg")).length === 5, "five segments");
  need(!(await page.$eval("#schOn", e => e.disabled)), "master switch disabled");
  const wasOn = await page.$eval("#schOn", e => e.checked);
  if (BOX) { await page.click("#schOn"); await sleep(1500); need((await page.$eval("#schOn", e => e.checked)) !== wasOn, "the switch did not change"); await page.click("#schOn"); await sleep(1500); return "switch toggled and put back"; }
  await page.click("#schOn"); await sleep(1500);
  need(await page.$eval("#schOn", e => e.checked), "master did not stay on");
  const seg1 = "#schSegs .seg:nth-child(1)";
  await page.click(seg1 + " input[type=checkbox]"); await sleep(1500);
  need((await page.$eval(seg1 + " .tStart", e => e.value)) === "22:30", "defaults not filled");
  await page.click(seg1 + " .days button:nth-child(6)"); await page.click(seg1 + " .days button:nth-child(7)"); await sleep(1500);
  need(/下一次/.test(await page.$eval("#schStatus", e => e.textContent)), "no next start in the status");
  await page.fill(seg1 + " .tEnd", "22:32"); await page.dispatchEvent(seg1 + " .tEnd", "change"); await sleep(800);
  need(/至少/.test(await page.$eval(seg1 + " [role=status]", e => e.textContent)), "a 2-minute segment is not refused");
  await page.fill(seg1 + " .tEnd", "06:30"); await page.dispatchEvent(seg1 + " .tEnd", "change"); await sleep(1200);
  await page.fill("#schD1", "2026-12-02"); await page.fill("#schD2", "2026-12-06"); await page.click("#schExAdd"); await sleep(1500);
  need(/12\/2 ~ 12\/6/.test(await page.$eval("#schEx", e => e.textContent)), "range not listed: " + await page.$eval("#schEx", e => e.textContent));
  await page.fill("#schD1", "2026-12-20"); await page.fill("#schT1", "18:00"); await page.fill("#schD2", "2026-12-21"); await page.fill("#schT2", "09:00"); await page.click("#schExAdd"); await sleep(1500);
  need(/12\/20 18:00 ~ 12\/21 09:00/.test(await page.$eval("#schEx", e => e.textContent)), "range with times not listed");
  await page.click("#schSkip"); await sleep(1500);
  const n = (await page.$$("#schEx li button")).length; need(n === 3, "three ranges expected, " + n);
  await page.click("#schEx li button >> nth=0"); await sleep(1500);
  need((await page.$$("#schEx li button")).length === 2, "delete did not remove one");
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
