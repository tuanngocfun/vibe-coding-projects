#!/usr/bin/env python3
"""Generate all 12 technical write-up figures for comma-lab.

Dispatches to fig_part1 (fig01..fig05), fig_part2 (fig06..fig10), and
fig_part3 (fig11..fig12) using shared tokens from fig_common.py.

Dependencies: matplotlib, numpy, Pillow, and Python stdlib only.
Zero hardcoded machine-local paths: paths resolve via __file__ and CLI flags.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from fig_common import (
    DEFAULT_CACHE_PATH,
    DEFAULT_OUT_DIR,
    DEFAULT_RESULTS_DIR,
    load_json,
)
from fig_part1 import render_part1
from fig_part2 import render_part2
from fig_part3 import render_part3


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--results", type=Path, default=DEFAULT_RESULTS_DIR, help="Path to comma-lab/results/")
    ap.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH, help="Path to writeup/data/plot_cache.json")
    ap.add_argument("--frames-dir", type=Path, default=None, help="Optional dir with cached raster frames for fig04/06/07/11")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for fig01..fig12")
    return ap.parse_args()


def main() -> None:
    args = parse_args()
    cache = load_json(args.cache)
    args.out.mkdir(parents=True, exist_ok=True)
    render_part1(args.results, cache, args.frames_dir, args.out)
    render_part2(args.results, cache, args.frames_dir, args.out)
    render_part3(args.results, cache, args.frames_dir, args.out)
    files = sorted(args.out.glob("fig*"))
    total = sum(p.stat().st_size for p in files)
    print(f"Generated {len(files)} figures in {args.out} ({total:,} bytes / {total / 1024:.1f} KiB)")


if __name__ == "__main__":
    main()
