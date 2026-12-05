#!/usr/bin/env python3
# SPDX-License-Identifier: LGPL-2.1-or-later
"""Build NightStand Nano's scene pack (library_nano.muk) from sleepmixer's library.muk.

Every sound becomes MP3 at 44.1 kHz, so a scene's layers always share one sample rate (the box's mixer skips a layer whose rate differs
from the first one) and the box decodes them with its own MP3 decoder (cheaper than Vorbis, and no esp_audio_codec Vorbis errors).
  - an MP3 that is already 44.1 kHz is copied as it is (never encoded twice);
  - anything else (Ogg Vorbis, FLAC, M4A, MP3 at another rate) is encoded once with LAME, CBR, keeping its bitrate: the smallest standard
    MPEG-1 Layer III bitrate not below the source's (lossless sources: 320 kbps), and its channel count (mono stays mono);
  - EVERY entry of the source is kept, the sounds no scene uses too: the pack is a library other projects can use as well;
  - sounds are named "<sha256>.<ext>"; the sha256 stays the name of the ORIGINAL sound (not of the MP3). default_scenes.json refers to the
    sha256 only and is copied unchanged; seed.json (one record per sound) gets "ext": ".mp3" and "orig_ext": "<the source's>", its
    "filename" (the original asset name) stays; sleepmixer.json keeps "format" / "version" and gets "variant": "mp3-44100";
  - at the end every source entry must be in the output and every seed.json record must have its "<sha256>.mp3".
The output is a stored zip (no compression: the box reads sounds in place), entries in the source's order, fixed timestamps; the same
input and the same ffmpeg give the same file. Encoded sounds are cached in <cache>/<sha256>.mp3 so a rerun only encodes new sounds.

usage: tools/make_nano_pack.py [library.muk] [-o out.muk] [--cache dir] [-j N]
needs: ffmpeg and ffprobe with libmp3lame
"""
import argparse, json, os, shutil, subprocess, sys, threading, zipfile
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEF_IN = os.path.expanduser("~/self/sleepmixer/dist_build/library.muk")
DEF_OUT = os.path.join(ROOT, ".local", "scenes", "library_nano.muk")
DEF_CACHE = os.path.join(ROOT, ".local", "scenes", "cache")
AUDIO = (".ogg", ".mp3", ".flac", ".m4a", ".wav", ".opus")
RATE = 44100
KBPS = (32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)   # MPEG-1 Layer III
LOSSLESS = ("flac", "alac", "pcm_s16le", "pcm_s24le", "pcm_f32le")


def probe(path):
    j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path],
                                  capture_output=True, text=True, check=True).stdout)
    s = next(x for x in j["streams"] if x["codec_type"] == "audio")
    br = int(s.get("bit_rate") or j["format"].get("bit_rate") or 0)
    return {"codec": s["codec_name"], "rate": int(s["sample_rate"]), "ch": int(s["channels"]), "br": br}


def target_kbps(p):
    if p["codec"] in LOSSLESS or not p["br"]: return 320
    k = p["br"] / 1000
    return next((b for b in KBPS if b >= k * 0.98), 320)   # 0.98: a nominal 128000 reported as 127999 stays 128


def convert(src, dst, p):
    tmp = dst + ".part"
    subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", "-i", src, "-map", "0:a:0", "-map_metadata", "-1", "-bitexact",
                    "-ac", str(min(p["ch"], 2)), "-ar", str(RATE), "-c:a", "libmp3lame", "-b:a", f"{target_kbps(p)}k",
                    "-id3v2_version", "0", "-f", "mp3", tmp], check=True)
    os.replace(tmp, dst)


def meta(name, data):
    """seed.json and sleepmixer.json describe the files: they follow the new extension; every other non-audio entry is copied unchanged"""
    base = os.path.basename(name)
    if base == "seed.json":
        d = json.loads(data)
        for t in d["tracks"]:
            if "ext" in t and t["ext"].lower() in AUDIO: t["orig_ext"] = t["ext"]; t["ext"] = ".mp3"
        return json.dumps(d, ensure_ascii=False).encode()
    if base == "sleepmixer.json":
        d = json.loads(data); d["variant"] = f"mp3-{RATE}"
        return json.dumps(d, ensure_ascii=False).encode()
    return data


def check(src, out, plan):
    """every source entry is in the output (audio as .mp3), every seed.json record has its <sha256>.mp3"""
    names = set(zipfile.ZipFile(out).namelist())
    missing = [o for _, o, _ in plan if o not in names]
    z = zipfile.ZipFile(out)
    seed = next((n for n in names if os.path.basename(n) == "seed.json"), None)
    if seed:
        for t in json.loads(z.read(seed))["tracks"]:
            if t.get("ext") == ".mp3" and not any(n.endswith(t["sha256"] + ".mp3") for n in names): missing.append(t["sha256"] + ".mp3 (seed.json)")
    if missing: sys.exit("make_nano_pack: missing in the output:\n  " + "\n  ".join(missing[:20]))
    if len(names) != len(plan): sys.exit(f"make_nano_pack: {len(plan)} entries in, {len(names)} out")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", nargs="?", default=DEF_IN)
    ap.add_argument("-o", "--out", default=DEF_OUT)
    ap.add_argument("--cache", default=DEF_CACHE)
    ap.add_argument("-j", "--jobs", type=int, default=os.cpu_count() or 4)
    a = ap.parse_args()
    for t in ("ffmpeg", "ffprobe"):
        if not shutil.which(t): sys.exit(f"make_nano_pack: {t} not found")
    os.makedirs(a.cache, exist_ok=True); os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    work = os.path.join(a.cache, "src"); os.makedirs(work, exist_ok=True)

    zin = zipfile.ZipFile(a.src)
    plan = []                      # (source name, output name, kind) in the source's order
    for info in zin.infolist():
        if info.is_dir(): continue
        stem, ext = os.path.splitext(info.filename)
        plan.append((info.filename, stem + ".mp3" if ext.lower() in AUDIO else info.filename, ext.lower() in AUDIO))

    stats = {"copied": 0, "cached": 0, "encoded": 0, "failed": []}
    lock = threading.Lock()

    def prepare(item):
        name, outname, audio = item
        if not audio: return
        stem = os.path.splitext(os.path.basename(name))[0]
        cached = os.path.join(a.cache, stem + ".mp3")
        if os.path.exists(cached):
            with lock: stats["cached"] += 1
            return
        src = os.path.join(work, os.path.basename(name))
        with lock: data = zin.read(name)                 # one zip handle: reads one at a time, the encoding runs in parallel
        with open(src, "wb") as o: o.write(data)
        try:
            p = probe(src)
            if p["codec"] == "mp3" and p["rate"] == RATE: shutil.copyfile(src, cached); kind = "copied"
            else: convert(src, cached, p); kind = "encoded"
            with lock: stats[kind] += 1
        except (subprocess.CalledProcessError, StopIteration) as e:
            with lock: stats["failed"].append(f"{name}: {e}")
        finally:
            os.remove(src)

    with ThreadPoolExecutor(max_workers=a.jobs) as ex:
        for i, _ in enumerate(ex.map(prepare, plan), 1):
            if i % 50 == 0: print(f"  {i}/{len(plan)}", file=sys.stderr)
    if stats["failed"]:
        print("failed:\n  " + "\n  ".join(stats["failed"]), file=sys.stderr); sys.exit(1)

    tmp = a.out + ".part"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as zout:
        for name, outname, audio in plan:
            zi = zipfile.ZipInfo(outname, date_time=(1980, 1, 1, 0, 0, 0)); zi.compress_type = zipfile.ZIP_STORED; zi.external_attr = 0o644 << 16
            if audio:
                with open(os.path.join(a.cache, os.path.splitext(os.path.basename(name))[0] + ".mp3"), "rb") as f: zout.writestr(zi, f.read())
            else:
                zout.writestr(zi, meta(name, zin.read(name)))
    check(a.src, tmp, plan)
    os.replace(tmp, a.out)
    n_audio = sum(1 for p in plan if p[2])
    print(f"{a.out}: {os.path.getsize(a.out) / 1e6:.1f} MB, {n_audio} sounds (copied {stats['copied']}, encoded {stats['encoded']}, "
          f"already in the cache {stats['cached']}), {len(plan) - n_audio} other files")


if __name__ == "__main__":
    main()
