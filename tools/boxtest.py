#!/usr/bin/env python3
# SPDX-License-Identifier: LGPL-2.1-or-later
"""Box test: drives the box over the wired console (UART) and over Bluetooth (BLE) the way the control page does, with framed commands
("@<id> <cmd>" -> "\\x02<id>", the lines, "\\x03<id> <n>"), and checks the replies, playback of every format found on the card, scenes,
noise, radio and the controls. The same checks run over each transport; replies that must not depend on the transport are compared.

   tools/boxtest.py                   UART (opening the port resets the board), then BLE, then the comparison
   tools/boxtest.py --uart | --ble    one transport only (BLE alone: no serial port; a reboot is then seen from `sys` up time)
   tools/boxtest.py --only proto,ctl  groups: proto core ctl media scene noise radio
   tools/boxtest.py --media-on ble    which transport runs the format matrix (default: the first one); --per-ext N files per format (1)
   tools/boxtest.py --setup           first make the format samples (ffmpeg, 3 s each) and write the missing ones to the card over the
                                      console: /sdcard/_player/test/formats/ (MP3 44.1 / 48 kHz, AAC, M4A, Ogg, Opus, FLAC, WAV, AIFF, TTA, a .lrc)

Needs .local/venv with pyserial and bleak; the phone's Bluetooth off (the box serves one central at a time).
Card: music, _player/test/{chiplib,fm,vgm_cases}, a scene pack, radio.txt with a station, Wi-Fi set (radio needs it).
The box is left stopped; volume, mode, gapless and radio.txt are put back as they were. Exit status 1 when a check failed.
Log of the console and a JSON report: .local/boxtest/<time>.{log,json}."""
import argparse, asyncio, base64, json, os, re, sys, threading, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools"))
UUID = lambda n: f"7f2a000{n}-a1c4-4e53-9a31-6e73616e6f00"
SVC, CMD, EVT = UUID(1), UUID(2), UUID(3)
LOG = re.compile(r"^(\x1b\[[0-9;]*m)?[IWEDV] \(\d+\) ")
CRASH = re.compile(r"Guru Meditation|abort\(\) was called|rst:0x|Backtrace:|Cache error|stack overflow", re.I)
MEDIA_EXT = {".mp3", ".aac", ".ogg", ".oga", ".opus", ".m4a", ".mp4", ".flac", ".wav", ".aif", ".aiff", ".mpc", ".tta", ".ahx", ".hvl", ".sid",
             ".s98", ".ym", ".p8", ".nsf", ".nsfe", ".gbs", ".gym", ".hes", ".kss", ".sap", ".spc", ".vgm", ".vgz", ".ay", ".adx", ".vag",
             ".brstm", ".mod", ".xm", ".s3m", ".it", ".mtm", ".669", ".med", ".rad", ".d00", ".hsc", ".cmf", ".imf", ".dro", ".laa", ".a2m",
             ".sng", ".amd", ".bam", ".raw", ".rol", ".sci", ".xms", ".mid", ".ksm", ".mad", ".sa2", ".dtm", ".mkj", ".jbm", ".got", ".vgm"}
DEAD_URL = "http://httpbin.org/status/404"
FMT_DIR = "/sdcard/_player/test/formats"
TONE = "sine=frequency=440:duration=3:sample_rate={r}[a];sine=frequency=660:duration=3:sample_rate={r}[b];[a][b]amerge=inputs=2[s]"
FORMATS = {   # name: (rate, channels, ffmpeg codec options)
    "t.mp3": (44100, 2, ["-c:a", "libmp3lame", "-b:a", "64k"]), "t48.mp3": (48000, 2, ["-c:a", "libmp3lame", "-b:a", "64k"]),
    "t.aac": (44100, 2, ["-c:a", "aac", "-b:a", "48k", "-f", "adts"]), "t.m4a": (44100, 2, ["-c:a", "aac", "-b:a", "48k"]),
    "t.ogg": (44100, 2, ["-c:a", "libvorbis", "-q:a", "0"]), "t.opus": (48000, 2, ["-c:a", "libopus", "-b:a", "32k"]),
    "t.flac": (16000, 1, ["-c:a", "flac"]), "t.wav": (16000, 1, ["-c:a", "pcm_s16le"]), "t.aiff": (16000, 1, ["-c:a", "pcm_s16be"]),
    "t.tta": (16000, 1, ["-c:a", "tta"]),
    # bit depth (the box keeps 24 bits inside; the USB DAC takes them as 24 bit when it can)
    "d24.flac": (96000, 2, ["-c:a", "flac", "-sample_fmt", "s32"]), "d24.wav": (48000, 2, ["-c:a", "pcm_s24le"]),
    "d32.wav": (48000, 2, ["-c:a", "pcm_s32le"]), "d32f.wav": (48000, 2, ["-c:a", "pcm_f32le"]),
}
LRC = "[ti:boxtest]\n[00:00.00]one\n[00:01.00]two\n[00:02.00]three\n"
MODES = ("folder", "shuffle", "one", "once")          # st "mode" is the index


class Fail(Exception): pass


def need(cond, msg):
    if not cond: raise Fail(msg)


# ---------------------------------------------------------------- transports
class Link:
    name = "?"

    def __init__(self):
        self.id, self.cur, self.stray, self.lines = 0, 0, [], []
        self.lock = threading.Lock()

    def push(self, text):
        with self.lock: self.lines.append(text)

    def take(self):
        with self.lock: out, self.lines = self.lines, []
        return out

    async def cmd(self, c, timeout=8.0):
        """one framed command -> (lines, ms). Fail when the end mark does not come or the line count is wrong."""
        self.id = self.id % 999999 + 1
        my, t0, got, n = self.id, time.monotonic(), [], None
        await self.write(f"@{my} {c}")
        while n is None:
            if time.monotonic() - t0 > timeout: raise Fail(f"`{c}`: no end mark in {timeout:.0f} s ({len(got)} line(s): {got[:2]})")
            await asyncio.sleep(0.01)
            for t in self.take():
                if t.startswith("\x02") and t[1:].isdigit(): self.cur = int(t[1:]); continue
                m = re.match(r"^\x03(\d+) (\d+)$", t)
                if m:
                    if int(m[1]) == my: n = int(m[2])
                    self.cur = 0; continue
                if self.name == "uart" and (self.cur == 0 or LOG.match(t)): continue    # console log, not a reply
                if self.cur == my: got.append(t)
                else: self.stray.append((self.cur, t))
        ms = (time.monotonic() - t0) * 1000
        if n != len(got): raise Fail(f"`{c}`: end mark says {n} line(s), {len(got)} arrived")
        return got, ms


class Uart(Link):
    name = "uart"

    def __init__(self, port, logpath):
        super().__init__()
        import serial
        self.ser = serial.Serial(port, 115200, timeout=0.05)
        self.log, self.crash, self.seen = open(logpath, "w", encoding="utf-8"), None, []
        threading.Thread(target=self._rx, daemon=True).start()

    def _rx(self):
        buf = b""
        while True:
            try: b = self.ser.read(4096)
            except Exception: return
            if not b: continue
            buf += b
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                t = raw.decode("utf-8", "replace").rstrip("\r")
                self.log.write(t + "\n"); self.log.flush()
                if CRASH.search(t) and not self.crash: self.crash = t
                self.seen.append(t); del self.seen[:-400]
                self.push(t)

    async def write(self, text): self.ser.write((text + "\n").encode())

    async def open(self):
        t0 = time.time()
        while time.time() - t0 < 25:                          # opening the port reset the board: wait for its console
            await asyncio.sleep(0.5)
            if any("advertising" in t for t in self.seen): break
        for _ in range(20):
            try: await self.cmd("ver", 2); return
            except Fail: await asyncio.sleep(0.5)
        raise SystemExit("boxtest: the board does not answer on " + self.ser.port)


class Ble(Link):
    name = "ble"

    async def open(self):
        from bleak import BleakClient, BleakScanner
        dev = await BleakScanner.find_device_by_filter(
            lambda d, ad: SVC in [u.lower() for u in (ad.service_uuids or [])] or d.name == "NightStand Nano", timeout=25)
        if not dev: raise SystemExit("boxtest: the box is not advertising (is a phone connected to it?)")
        self.c, self.buf = BleakClient(dev), b""
        await self.c.connect()
        await self.c.start_notify(EVT, self._on)
        self.mtu = self.c.mtu_size

    def _on(self, _, data):
        self.buf += bytes(data)
        while b"\n" in self.buf:
            raw, self.buf = self.buf.split(b"\n", 1)
            self.push(raw.decode("utf-8", "replace"))

    async def write(self, text): await self.c.write_gatt_char(CMD, text.encode(), response=True)

    async def close(self):
        try: await self.c.disconnect()
        except Exception: pass


# ---------------------------------------------------------------- helpers
class Box:
    def __init__(self, link, uart):
        self.L, self.uart, self.up = link, uart, None

    async def one(self, c, timeout=8.0):
        lines, _ = await self.L.cmd(c, timeout)
        return lines

    async def st(self):
        lines = await self.one("st")
        need(len(lines) == 1, f"`st`: {len(lines)} lines")
        return json.loads(lines[0])

    async def sys(self):
        return json.loads((await self.one("sys"))[0])

    async def alive(self):
        """the box did not crash: no panic on the console, up time did not go back"""
        if self.uart and self.uart.crash: c, self.uart.crash = self.uart.crash, None; raise Fail("CRASH: " + c)
        up = (await self.sys())["up"]
        if self.up is not None and up < self.up: self.up = up; raise Fail(f"the box restarted (up {up} s)")
        self.up = up

    async def wait(self, pred, timeout, every=0.4):
        t0, s = time.monotonic(), None
        while time.monotonic() - t0 < timeout:
            s = await self.st()
            if pred(s): return s
            await asyncio.sleep(every)
        return None

    async def playing(self, timeout=8.0, gain=300):
        """playing, and the position moved by `gain` ms: really playing, not just started"""
        s = await self.wait(lambda s: s["st"] == "playing", timeout)
        if not s: return None
        p0, t0 = s["pos"], time.monotonic()
        while time.monotonic() - t0 < 4:
            await asyncio.sleep(0.4)
            s = await self.st()
            if s["st"] != "playing": return None
            if s["pos"] - p0 >= gain or (s["pos"] < p0 and s["pos"] > 0): return s       # (a short file looped)
        return None

    async def stop(self):
        await self.one("stop")
        return await self.wait(lambda s: s["st"] == "idle", 5)


class Run:
    def __init__(self):
        self.res, self.replies = [], {}

    async def check(self, link, group, name, fn, box):
        t0 = time.monotonic()
        try:
            detail = await fn(box) or ""
            await box.alive(); ok = True
        except Fail as e: ok, detail = False, str(e)
        except (json.JSONDecodeError, KeyError, IndexError) as e: ok, detail = False, f"bad reply: {e!r}"
        ms = (time.monotonic() - t0) * 1000
        self.res.append({"link": link.name, "group": group, "name": name, "ok": ok, "detail": detail, "ms": round(ms)})
        print(f"  {'PASS' if ok else 'FAIL'}  {link.name:4} {group:6} {name:38} {detail[:110]}  ({ms / 1000:.1f} s)", flush=True)
        if not ok:
            try: await box.stop()
            except Fail: pass
        return ok


# ---------------------------------------------------------------- the card
async def setup(uart):
    """make the format samples and write those the card does not have (over the console: putx is not allowed over BLE)"""
    import subprocess
    work = os.path.join(ROOT, ".local", "boxtest", "formats"); os.makedirs(work, exist_ok=True)
    for name, (rate, ch, opts) in FORMATS.items():
        dst = os.path.join(work, name)
        if os.path.exists(dst): continue
        filt = TONE.format(r=rate) + (";[s]pan=mono|c0=0.5*c0+0.5*c1[o]" if ch == 1 else ";[s]anull[o]")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-filter_complex", filt, "-map", "[o]", "-ar", str(rate), *opts, dst], check=True)
    open(os.path.join(work, "t.lrc"), "w").write(LRC)
    box = Box(uart, uart)
    have = set(await box.one("ls " + FMT_DIR))
    if "ls: cannot open" in have: await box.one("mkdir /sdcard/_player/test"); await box.one("mkdir " + FMT_DIR)
    for name in sorted(os.listdir(work)):
        if name in have: continue
        data = open(os.path.join(work, name), "rb").read(); t0 = time.monotonic()
        for i in range(0, len(data), 150):
            l = await box.one(("putx! " if i == 0 else "putx ") + f"{FMT_DIR}/{name} " + data[i:i + 150].hex(), 5)
            need(l and l[0].startswith("ok "), f"putx {name}: {l}")
        print(f"  put {name} ({len(data)} bytes, {time.monotonic() - t0:.0f} s)", flush=True)



async def walk(box, top, max_dirs, out):
    """files under top: [(path, ext)]; directories breadth first, at most max_dirs"""
    q, n = [top], 0
    while q and n < max_dirs:
        d = q.pop(0); n += 1
        for e in await box.one("ls " + d, 15):
            if e == "ls: cannot open": break
            if e.endswith("/"):
                if not e.startswith((".", "System Volume")) and not (d == "/sdcard" and e == "_player/"): q.append(d + "/" + e[:-1])
            else: out.append((d + "/" + e, os.path.splitext(e)[1].lower()))
    return out


async def samples(box, per_ext):
    files = await walk(box, "/sdcard", 400, [])
    pick, by = [], {}
    for p, e in files:
        if e in MEDIA_EXT and len(by.setdefault(e, [])) < per_ext: by[e].append(p); pick.append(("music", p))
    test = await walk(box, "/sdcard/_player/test", 60, [])
    lrc = {p[:-4] for p, e in files + test if e == ".lrc"}
    with_lrc = next((p for p, e in files + test if e in MEDIA_EXT and os.path.splitext(p)[0] in lrc), None)
    folders = {}
    for p, e in files:
        if e in MEDIA_EXT: folders.setdefault(os.path.dirname(p), []).append(p)
    folder = next((d for d, l in folders.items() if len(l) >= 3 and all(x.endswith((".mp3", ".flac")) for x in l)), None)
    alt = {}                              # (folder, ext) -> up to 4 files: a format passes when one of them plays (some variants are
    for p, e in test:                     # known not to: SAP TYPE D, A2M v9-11; docs/en/limits.md), the others are reported
        if "/vgm_cases/" in p: pick.append(("vgm_case", p)); continue
        if e not in MEDIA_EXT: continue
        k = (os.path.dirname(p), e)
        if k not in alt: alt[k] = []; pick.append(("test", alt[k]))
        if len(alt[k]) < 4: alt[k].append(p)
    return {"pick": pick, "lrc": with_lrc, "folder": folder, "mp3": next((p for p, e in files if e == ".mp3"), None),
            "n_files": len(files), "exts": sorted(by)}


# ---------------------------------------------------------------- checks
def proto_checks():
    async def ver(b):
        l = await b.one("ver"); need(len(l) == 1 and l[0].startswith("ver v"), f"{l}"); return l[0]

    async def unknown(b):
        l = await b.one("nosuchcommand"); need(l == ["?"], f"{l}"); return "?"

    async def stj(b):
        s = await b.st()
        for k in ("st", "card", "vol", "mode", "out", "wifi", "pos"): need(k in s, f"no {k}")
        return f"{len(json.dumps(s))} bytes"

    async def burst(b):
        t0 = time.monotonic()
        for _ in range(20): await b.st()
        need(not b.L.stray, f"lines of another reply: {b.L.stray[:2]}")
        return f"20 x st, {(time.monotonic() - t0) * 50:.0f} ms each"

    async def big(b):
        l, ms = await b.L.cmd("scene", 15)
        need(len(l) >= 1 and re.match(r"^\d+ ", l[0]), f"{l[:2]}"); return f"{len(l)} lines in {ms:.0f} ms"

    async def badpath(b):
        l = await b.one("ls /sdcard/no/such/dir"); need(l == ["ls: cannot open"], f"{l}"); return l[0]

    async def longcmd(b):
        name, url = "Boxtest " + "N" * 55, "http://example.com/" + "u" * 220 + ".mp3"
        c = f"radio add {name}|{url}"
        l = await b.one(c); need(len(l) == 1 and l[0].startswith("radio add: "), f"{l}")
        n = l[0].split(": ")[1]
        try:
            lst = await b.one("radio list")
            need(any(x == f"{n} {name} {url}" for x in lst), f"stored differently: {[x[:60] for x in lst]}")
        finally:
            d = await b.one("radio del " + n)
        need(d == ["radio del: ok"], f"{d}")
        return f"{len(c) + 8}-byte command stored whole"

    return [("ver", ver), ("unknown command", unknown), ("st JSON", stj), ("20 commands back to back", burst),
            ("long reply (scene list)", big), ("missing folder", badpath), ("long command (radio add, then del)", longcmd)]


def core_checks():
    out = []
    for c, ok in (("card", r"^card state=mounted"), ("wifi", r"^wifi "), ("time", r"."), ("sys", r'^\{"sys":1'), ("cardcheck", r"^cardcheck state"),
                  ("keys", r"."), ("fx state", r"."), ("fx params", r"."), ("bt", r"."), ("cast", r"."), ("gapless", r"^gapless"),
                  ("radio list", r"^\d+ "), ("mode", r"^mode: "), ("ls /sdcard", r".")):
        async def f(b, c=c, ok=ok):
            l = await b.one(c, 10)
            need(l and l != ["?"] and re.search(ok, l[0]), f"{l[:2]}")
            return f"{len(l)} line(s): {l[0][:70]}"
        out.append((c, f))

    async def wifi_on(b):
        s = await b.st(); need(s["wifi"], f"wifi {s['wifi']}"); return f"wifi {s['wifi']}"
    out.append(("Wi-Fi connected (st)", wifi_on))
    return out


def ctl_checks(S):
    async def vol(b):
        v0 = (await b.st())["vol"]; v1 = 20 if v0 != 20 else 22
        await b.one(f"vol {v1}"); need((await b.st())["vol"] == v1, "vol not set")
        await b.one(f"vol {v0}"); need((await b.st())["vol"] == v0, "vol not restored"); return f"{v0} -> {v1} -> {v0}"

    async def mode(b):
        m0 = (await b.st())["mode"]
        for m in ("once", "one", "shuffle", "folder"):
            l = await b.one("mode " + m); need(l == ["mode: " + m] and (await b.st())["mode"] == MODES.index(m), f"mode {m}: {l}")
        await b.one("mode " + MODES[m0]); return f"4 modes, back to {MODES[m0]}"

    async def gapless(b):
        g0 = (await b.one("gapless"))[0]
        on = " on" in g0 or g0.endswith("on")
        await b.one("gapless " + ("off" if on else "on")); g1 = (await b.one("gapless"))[0]
        await b.one("gapless " + ("on" if on else "off")); need(g1 != g0, f"{g0} / {g1}"); return f"{g0} -> {g1} -> back"

    async def pause(b):
        need(S["mp3"], "no .mp3 on the card")
        l = await b.one("play " + S["mp3"]); need(l == ["play: ESP_OK"], f"{l}")
        need(await b.playing(), "does not play")
        await b.one("pause"); s1 = await b.wait(lambda s: s["st"] == "paused", 3); need(s1, "not paused")
        await asyncio.sleep(1); s2 = await b.st(); need(s2["pos"] - s1["pos"] < 200, f"position moves while paused ({s1['pos']} -> {s2['pos']})")
        await b.one("resume"); need(await b.playing(), "does not resume")
        need(await b.stop(), "does not stop"); return "play, pause, resume, stop"

    async def nextprev(b):
        need(S["folder"], "no folder with 3 or more mp3/flac")
        m0 = (await b.st())["mode"]; await b.one("mode folder")
        try:
            await b.one("play " + S["folder"]); s = await b.playing(); need(s, "folder does not play"); f0 = s["file"]
            await b.one("next"); s = await b.wait(lambda s: s["st"] == "playing" and s["file"] != f0, 6); need(s, "next: same file"); f1 = s["file"]
            await b.one("prev"); s = await b.wait(lambda s: s["st"] == "playing" and s["file"] != f1, 6); need(s, "prev: same file")
        finally:
            await b.one("mode " + MODES[m0]); await b.stop()
        return f"{os.path.basename(f0)} -> {os.path.basename(f1)} -> back"

    async def timer(b):
        await b.one("timer 5"); s = await b.st(); need(s["sleep"] > 0, f"sleep {s['sleep']}")
        await b.one("timer 0"); s2 = await b.st(); need(s2["sleep"] == 0, f"sleep {s2['sleep']} after timer 0"); return f"sleep {s['sleep']} -> 0"

    async def lrc(b):
        need(S["lrc"], "no track with a .lrc next to it")
        await b.one("play " + S["lrc"]); need(await b.playing(), "does not play")
        l = await b.one("lrc", 15); await b.stop()
        need(l and l[0].startswith("lrc begin ") and l[-1] == "lrc end", f"{l[:1]} ... {l[-1:]}")
        n = int(l[0].split()[2]); data = base64.b64decode("".join(x[5:] for x in l[1:-1]))
        need(len(data) == n, f"{len(data)} bytes decoded, {n} announced"); return f"{n} bytes in {len(l) - 2} lines"

    async def badfile(b):
        l = await b.one("play /sdcard/no/such/file.mp3"); need(l and l != ["play: ESP_OK"], f"{l}"); return l[0]

    return [("volume", vol), ("mode", mode), ("gapless", gapless), ("play / pause / resume / stop", pause), ("folder next / prev", nextprev),
            ("sleep timer", timer), ("lyrics (lrc)", lrc), ("missing file", badfile)]


def media_checks(S):
    out = []
    for kind, p in S["pick"]:
        files = p if isinstance(p, list) else [p]
        base = os.path.basename(files[0])
        expect = "plays" if kind != "vgm_case" or base.startswith("ok_") else "no crash"

        async def f(b, files=files, expect=expect):
            if expect == "plays":
                miss = []
                for p in files:
                    l = await b.one("play " + p, 15)
                    s = await b.playing(10) if l == ["play: ESP_OK"] else None
                    if s: break
                    miss.append(os.path.basename(p))
                need(s, f"none of {len(files)} plays: {', '.join(miss)}")
                r = f"{s['fmt']} {s['rate']} Hz und {s['und']}" + (f"; did not play: {', '.join(miss)}" if miss else "")
            else:
                l = await b.one("play " + files[0], 15)
                await asyncio.sleep(2.5); s = await b.st()
                r = f"{l[0] if l else '-'}; then {s['st']} {s['fmt']}"
            await b.stop(); return r
        name = f"{os.path.basename(os.path.dirname(files[0]))} {os.path.splitext(base)[1]}" if kind == "test" else base[:30]
        out.append((f"{kind}: {name}", f))
    return out


def scene_checks():
    async def scene(b):
        l = await b.one("scene", 15); need(l and re.match(r"^\d+ ", l[0]), f"{l[:1]}")
        n = len(l); r = []
        for i in sorted({1, n // 2, n}):
            await b.one(f"scene {i}"); s = await b.playing(10); need(s, f"scene {i} does not play")
            r.append(f"{i}: cpu {s['cpu']}% und {s['und']}")
        await b.stop(); return f"{n} scenes; " + ", ".join(r)
    return [("scenes (first, middle, last)", scene)]


def noise_checks():
    async def noise(b):
        for c in ("white", "pink", "brown", "green"):
            await b.one("noise " + c); need(await b.playing(6), f"{c} does not play")
        await b.stop(); return "white pink brown green"
    return [("noise colours", noise)]


def radio_checks():
    async def station(b):
        l = await b.one("radio list"); need(l and re.match(r"^1 ", l[0]), f"no station: {l}")
        w = await b.wait(lambda s: s["wifi"], 20); need(w, "Wi-Fi not connected")
        await b.one("radio 1"); s = await b.playing(25, 1000); need(s, f"station 1 does not play: {(await b.st()).get('rstate')}")
        t = s.get("title", "")
        await b.one(f"play {FMT_DIR}/t.mp3"); s2 = await b.playing(8)          # the station's song title must not stay on a card file
        need(s2 and (not t or s2.get("title") != t), f"a card file shows the radio's title: {s2 and s2.get('title')!r}")
        await b.stop(); return f"{s['fmt']} {s['rate']} Hz, \"{t[:40]}\"; then a card file: title {s2.get('title')!r}"

    async def dead(b):
        await b.one("radio " + DEAD_URL)
        s = await b.wait(lambda s: s["st"] == "idle", 20, 0.5); need(s, "still trying after 20 s")
        return f"stopped: {s.get('rstate')}"
    return [("station 1 plays", station), ("dead address stops", dead)]


# ---------------------------------------------------------------- main
STABLE = ["ver", "radio list", "scene", "ls /sdcard", "ls /sdcard/_player/test/fm", "keys", "fx params", "nosuchcommand"]


async def run_link(R, link, uart, groups, S, media):
    box = Box(link, uart)
    await box.alive()
    s0 = await box.st(); await box.stop()
    print(f"== {link.name}" + (f" (mtu {link.mtu})" if link.name == "ble" else ""), flush=True)
    sets = {"proto": proto_checks(), "core": core_checks(), "ctl": ctl_checks(S) if S else [], "media": media_checks(S) if S and media else [],
            "scene": scene_checks(), "noise": noise_checks(), "radio": radio_checks()}
    for g in ("proto", "core", "ctl", "media", "scene", "noise", "radio"):
        if g in groups:
            for name, fn in sets[g]: await R.check(link, g, name, fn, box)
    R.replies[link.name] = {c: await box.one(c, 15) for c in STABLE}
    await box.one(f"vol {s0['vol']}"); await box.one("mode " + MODES[s0["mode"]]); await box.stop()


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--uart", action="store_true"); ap.add_argument("--ble", action="store_true")
    ap.add_argument("--only", default="proto,core,ctl,media,scene,noise,radio")
    ap.add_argument("--media-on", choices=("uart", "ble")); ap.add_argument("--per-ext", type=int, default=1)
    ap.add_argument("--setup", action="store_true")
    a = ap.parse_args()
    use = [x for x in ("uart", "ble") if getattr(a, x)] or ["uart", "ble"]
    groups = a.only.split(",")
    out = os.path.join(ROOT, ".local", "boxtest"); os.makedirs(out, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    R, uart = Run(), None
    if True:                                   # the console is always opened when there is one: it shows crashes during the BLE run too
        try:
            from nsn_port import find_port
            uart = Uart(find_port(), os.path.join(out, stamp + ".log"))
            if "uart" not in use: print("(console watched for crashes)")
            await uart.open()
        except (ImportError, SystemExit, OSError) as e:
            if "uart" in use: raise
            print(f"(no console: {e}; a reboot is seen from up time only)"); uart = None
    if a.setup:
        if not uart: raise SystemExit("boxtest: --setup needs the console")
        print("format samples ...", flush=True); await setup(uart)
    S = None
    if {"ctl", "media"} & set(groups):
        first = uart if "uart" in use else None
        if first is None:
            ble = Ble(); await ble.open(); first = ble
        print("walking the card ...", flush=True)
        S = await samples(Box(first, uart), a.per_ext)
        print(f"  {S['n_files']} files, formats {' '.join(S['exts'])}; {len(S['pick'])} to play", flush=True)
    media_on = a.media_on or use[0]
    for name in use:
        link = uart if name == "uart" else (first if S and isinstance(first, Ble) else Ble())
        if name == "ble" and not getattr(link, "c", None): await link.open()
        await run_link(R, link, uart if uart else None, groups, S, media_on == name)
        if name == "ble": await link.close()
    if len(R.replies) == 2:
        for c in STABLE:
            u, b = R.replies["uart"][c], R.replies["ble"][c]
            ok = u == b
            R.res.append({"link": "both", "group": "same", "name": c, "ok": ok, "detail": "" if ok else f"uart {len(u)} lines, ble {len(b)}", "ms": 0})
            print(f"  {'PASS' if ok else 'FAIL'}  both same   {c:38} {'same reply' if ok else R.res[-1]['detail']}")
    bad = [r for r in R.res if not r["ok"]]
    json.dump({"when": stamp, "results": R.res, "samples": S}, open(os.path.join(out, stamp + ".json"), "w"), ensure_ascii=False, indent=1)
    print(f"\n{len(R.res) - len(bad)} passed, {len(bad)} failed  (report: .local/boxtest/{stamp}.json)")
    for r in bad: print(f"  FAIL {r['link']} {r['group']} {r['name']}: {r['detail']}")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    asyncio.run(main())
