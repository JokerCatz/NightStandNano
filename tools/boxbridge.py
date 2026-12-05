#!/usr/bin/env python3
# SPDX-License-Identifier: LGPL-2.1-or-later
"""Bridge between the control page under test (web/test-ui/ui.mjs, a fake navigator.bluetooth) and the real box.
   boxbridge.py uart|ble
stdin, one JSON per line:  {"w": "<base64>"}   bytes the page wrote to the CMD characteristic (a framed command)
stdout, one JSON per line: {"ready": "<what>"}, {"n": "<base64>"} one EVT notification, {"err": "..."}
UART: the console also prints the log; only the framed replies ("\\x02<id>" ... "\\x03<id> <n>") are passed on, cut into 20-byte pieces as BLE
at the smallest MTU would (so the page's stream decoding is exercised too). BLE: the notifications as they come."""
import asyncio, base64, json, os, re, sys, threading, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
LOG = re.compile(r"^(\x1b\[[0-9;]*m)?[IWEDV] \(\d+\) ")
out_lock = threading.Lock()


def emit(**k):
    with out_lock:
        sys.stdout.write(json.dumps(k) + "\n"); sys.stdout.flush()


def note(data): emit(n=base64.b64encode(data).decode())


def uart():
    import serial
    from nsn_port import find_port
    s = serial.Serial(find_port(), 115200, timeout=0.05)
    seen = []

    def rx():
        buf, inside = b"", False
        while True:
            b = s.read(4096)
            if not b: continue
            buf += b
            while b"\n" in buf:
                raw, buf = buf.split(b"\n", 1)
                raw = raw.rstrip(b"\r"); t = raw.decode("utf-8", "replace")
                seen.append(t); del seen[:-200]
                if t.startswith("\x02") and t[1:].isdigit(): inside = True
                elif not inside or LOG.match(t): continue
                if re.match(r"^\x03\d+ \d+$", t): inside = False
                line = raw + b"\n"
                for i in range(0, len(line), 20): note(line[i:i + 20])
    threading.Thread(target=rx, daemon=True).start()
    t0 = time.time()                                    # opening the port reset the board: wait for it
    while time.time() - t0 < 25 and not any("advertising" in x for x in seen): time.sleep(0.3)
    time.sleep(1)
    emit(ready="uart")
    for line in sys.stdin:
        s.write(base64.b64decode(json.loads(line)["w"]) + b"\n")


async def ble():
    from bleak import BleakClient, BleakScanner
    SVC = "7f2a0001-a1c4-4e53-9a31-6e73616e6f00"; CMD = SVC.replace("0001", "0002", 1); EVT = SVC.replace("0001", "0003", 1)
    dev = await BleakScanner.find_device_by_filter(lambda d, ad: SVC in [u.lower() for u in (ad.service_uuids or [])], timeout=25)
    if not dev: emit(err="the box is not advertising (a phone connected?)"); return
    async with BleakClient(dev) as c:
        await c.start_notify(EVT, lambda _, d: note(bytes(d)))
        emit(ready=f"ble mtu {c.mtu_size}")
        loop = asyncio.get_running_loop()
        while True:
            line = await loop.run_in_executor(None, sys.stdin.readline)
            if not line: break
            await c.write_gatt_char(CMD, base64.b64decode(json.loads(line)["w"]), response=True)


if __name__ == "__main__":
    import warnings; warnings.filterwarnings("ignore")
    if sys.argv[1:] == ["uart"]: uart()
    elif sys.argv[1:] == ["ble"]: asyncio.run(ble())
    else: sys.exit(__doc__)
