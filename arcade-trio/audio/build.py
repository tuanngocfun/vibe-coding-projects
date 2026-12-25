#!/usr/bin/env python3
"""Renders the arcade's songs and effects into public/audio/ and writes public/js/audioManifest.js.

Needs a Walzer checkout with its npm packages installed, the `sound-effects` skill
(for effects.py), ffmpeg, NumPy and Node. See README.md beside this file.

  build.py --walzer DIR --sfx-skill DIR --ffmpeg BIN --work DIR [--skip-render]
"""
import argparse
import base64
import hashlib
import html
import json
import re
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / "public"
OUT = PUBLIC / "audio"

# Songs and a loudness trim in dB. The two without a tense layer sit lower, level with the others at rest.
SONGS = {"hub": -4, "tetris": 0, "alien": 0, "chess": 0, "tidewall": 0, "hockey": 0, "signwright": -3.5, "quarter": 0}
TARGET_LUFS = -18.0  # both layers together; leaves the peaks unclipped without a limiter
OVERLAP_S = 0.5  # the loop's start again, after its end
LOOP_START_S = 0.2  # past anything an MP3 decoder adds or eats at the front
LONG_EFFECT_S = 0.3  # shorter effects stay WAV: no decoder delay on frequent sounds


def run(cmd, **kw):
    done = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, **kw)
    if done.returncode:
        sys.exit(f"{' '.join(map(str, cmd))}\n{done.stdout[-2000:]}\n{done.stderr[-2000:]}")
    return done


def read(path):
    with wave.open(str(path)) as w:
        assert w.getsampwidth() == 2, path
        data = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, w.getnchannels())
        return w.getframerate(), data / 32768


def write(path, rate, data):
    peak = float(np.abs(data).max())
    if peak >= 1:
        sys.exit(f"{path.name} would clip (peak {20 * np.log10(peak):.1f} dB)")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(data.shape[1])
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(np.round(data * 32767).astype("<i2").tobytes())


def lufs(ffmpeg, path):
    log = run([ffmpeg, "-hide_banner", "-nostats", "-i", path, "-af", "ebur128", "-f", "null", "-"]).stderr
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])


def mp3(ffmpeg, src, dst, kbps):
    run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src, "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", f"{kbps}k", dst])


def url(path):
    """Content-addressed, so the files can be cached for a year."""
    digest = hashlib.sha256(path.read_bytes()).hexdigest()[:10]
    return f"/{path.relative_to(PUBLIC).as_posix()}?v={digest}"


def build_songs(args, work):
    themes = {}
    for name, trim in SONGS.items():
        source = HERE / "songs" / f"{name}.music.js"
        renders = [args.walzer / "artifacts" / f"arcade-{name}-intensity-{i}-wasm.wav" for i in (0, 1)]
        if not args.skip_render:
            shutil.copy(source, args.walzer / "examples" / f"arcade-{name}.music.js")
            for i in (0, 1):
                run(["node_modules/.bin/tsx", "scripts/render.ts", f"examples/arcade-{name}.music.js", "--wasm", "--loops=2", "--tail=0", f"--intensity={i}"], cwd=args.walzer)
        rate, base = read(renders[0])
        _, full = read(renders[1])
        # The second pass carries the first one's reverb tails, so its end runs into its start.
        period = len(base) // 2
        base, full = base[period:2 * period], full[period:2 * period]
        gain = 10 ** ((TARGET_LUFS + trim - lufs(args.ffmpeg, renders[1])) / 20)
        high = full - base
        wrap = lambda x: np.concatenate([x, x[: int(OVERLAP_S * rate)]]) * gain
        assert np.abs(wrap(full)).max() < 1, f"{name}: both layers together clip"
        files = {}
        for layer, data, kbps in (("base", base, 112), ("high", high, 96)):
            if np.abs(data).max() < 1e-4:
                continue
            wav = work / f"{name}-{layer}.wav"
            write(wav, rate, wrap(data))
            out = OUT / "music" / f"{name}-{layer}.mp3"
            mp3(args.ffmpeg, wav, out, kbps)
            files[layer] = url(out)
        title = re.search(r'title: "([^"]+)"', source.read_text()).group(1)
        themes[name] = {"title": title, **files, "loopStart": LOOP_START_S, "loopEnd": round(LOOP_START_S + period / rate, 6)}
        print(f"  {name:11} {period / rate:6.2f} s  {', '.join(files)}")
    return themes


def build_effects(args, work):
    project, render = work / "effects.json", work / "effects"
    if not args.skip_render or not render.exists():
        shutil.rmtree(render, ignore_errors=True)
        run([sys.executable, HERE / "effects.py", args.sfx_skill, project])
        run([sys.executable, args.sfx_skill / "scripts" / "sfx.py", "render", project, "--output", render])
    banks = {}
    for wav in sorted((render / "master").glob("*.wav")):
        bank, name, _ = re.fullmatch(r"([a-z]+)_(\w+)_(\d+)", wav.stem).groups()
        with wave.open(str(wav)) as w:
            seconds = w.getnframes() / w.getframerate()
        if seconds > LONG_EFFECT_S:
            out = OUT / "sfx" / f"{wav.stem}.mp3"
            mp3(args.ffmpeg, wav, out, 96)
        else:
            out = OUT / "sfx" / wav.name
            shutil.copy(wav, out)
        banks.setdefault(bank, {}).setdefault(name, []).append(url(out))
    return banks


def audition(themes, banks, path):
    """One self-contained page to listen through everything."""
    def player(u, loop=False):
        file = PUBLIC / u.split("?")[0].lstrip("/")
        kind = "mpeg" if file.suffix == ".mp3" else "wav"
        return f'<audio controls {"loop " if loop else ""}preload="none" src="data:audio/{kind};base64,{base64.b64encode(file.read_bytes()).decode()}"></audio>'
    rows = ["<h2>Music</h2><p>Base plays from the start; high joins as the game gets tense.</p>"]
    for name, t in themes.items():
        rows.append(f"<h3>{html.escape(t['title'])} <small>{name}</small></h3>" + "".join(f"<label>{k} {player(t[k], True)}</label>" for k in ("base", "high") if k in t))
    rows.append("<h2>Effects</h2>")
    for bank, sounds in banks.items():
        rows.append(f"<h3>{bank}</h3>" + "".join(f"<label>{n} {''.join(player(u) for u in us)}</label>" for n, us in sounds.items()))
    path.write_text("<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content='width=device-width'><title>After Hours Arcade: listening page</title>"
                    "<style>body{font:16px/1.5 system-ui;max-width:60rem;margin:2rem auto;padding:0 1rem;background:#14121a;color:#eee}label{display:flex;flex-wrap:wrap;gap:.6rem;align-items:center;margin:.4rem 0}"
                    "audio{height:2rem;width:15rem}small{color:#aaa;font-weight:400}h3{margin:1.4rem 0 .3rem}</style><h1>After Hours Arcade: listening page</h1>" + "".join(rows))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--walzer", type=Path, required=True)
    parser.add_argument("--sfx-skill", type=Path, required=True)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--skip-render", action="store_true", help="encode the renders already in --work and the Walzer checkout")
    args = parser.parse_args()
    args.work.mkdir(parents=True, exist_ok=True)
    for folder in ("music", "sfx"):
        shutil.rmtree(OUT / folder, ignore_errors=True)
        (OUT / folder).mkdir(parents=True)
    themes = build_songs(args, args.work)
    banks = build_effects(args, args.work)
    (PUBLIC / "js" / "audioManifest.js").write_text(
        "// Written by audio/build.py. Do not edit by hand.\n"
        f"export const SONGS = Object.freeze({json.dumps(themes, indent=2)});\n\n"
        f"export const EFFECTS = Object.freeze({json.dumps(banks, indent=2)});\n")
    audition(themes, banks, args.work / "listening-page.html")
    total = sum(f.stat().st_size for f in OUT.rglob("*") if f.is_file())
    print(f"{sum(len(v) for b in banks.values() for v in b.values())} effect files, {total / 1e6:.1f} MB in public/audio")


if __name__ == "__main__":
    main()
