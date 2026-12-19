"""E02/E05 float diagnostics. Bits are causal log loss, not coded archive sizes."""
import argparse
import json
from pathlib import Path

import numpy as np


def costs(frame, previous, counts, direction):
    """Scan left to right. Learn from completed 16-row blocks, never future labels."""
    view = frame[::direction]
    padded = np.pad(view.astype(np.int32), ((1, 0), (1, 0)), constant_values=5)
    ctx = (padded[1:, :-1] * 6 + padded[:-1, 1:]) * 6 + padded[:-1, :-1]
    ctx = ctx * 6 + (5 if previous is None else previous[::direction])
    symbols = ctx * 5 + view
    bits = np.empty(view.shape)
    for start in range(0, len(view), 16):
        block = symbols[start:start + 16]
        loss = np.log2(counts.sum(axis=1, keepdims=True) / counts)
        bits[start:start + 16] = loss.ravel()[block]
        counts += np.bincount(block.ravel(), minlength=counts.size).reshape(counts.shape)
    return bits[::direction]


def masks(maps, t):
    """Count ABA and ABBA at the first B. Attribute cost to each interior B once."""
    b = maps[t]
    boundary = np.zeros_like(b, dtype=bool)
    for v, edge in ((b, boundary), (b.T, boundary.T)):
        diff = v[1:] != v[:-1]
        edge[1:] |= diff
        edge[:-1] |= diff
    empty = np.zeros_like(boundary)
    if t == 0 or t == len(maps) - 1:
        return boundary, empty, empty, empty
    a, c = maps[t - 1], maps[t + 1]
    aba = (a != b) & (a == c)
    abba = (a != b) & (b == c) & (a == maps[t + 2]) if t + 2 < len(maps) else empty
    second = (a == b) & (b != c) & (maps[t - 2] == c) if t >= 2 else empty
    return boundary, aba, abba, aba | abba | second


def analyze(maps):
    if maps.dtype != np.uint8 or maps.ndim != 3 or len(maps) < 4 or not maps.size or maps.max() > 4:
        raise ValueError("Expected uint8 [T,H,W], T >= 4 and labels 0..4")
    tables = [np.full((6**4, 5), 0.5) for _ in range(2)]
    top, bottom, stats = [], [], {}
    for t, frame in enumerate(maps):
        prev = maps[t - 1] if t else None
        bits = costs(frame, prev, tables[0], 1)
        top.append(float(bits.sum()))
        bottom.append(float(costs(frame, prev, tables[1], -1).sum()))
        edge, aba, abba, flicker = masks(maps, t)
        groups = dict(boundary=edge, aba=aba, abba_first=abba, flicker=flicker, boundary_flicker=edge & flicker)
        for threshold in (2, 4, 8, 10.185, 12, 16):
            tail = bits >= threshold
            groups[f"bits_ge_{threshold}"] = tail
            groups[f"flicker_bits_ge_{threshold}"] = flicker & tail
        for name, mask in groups.items():
            row = stats.setdefault(name, dict(pixels=0, bits=0.0))
            row["pixels"] += int(np.count_nonzero(mask))
            row["bits"] += float(bits[mask].sum())
    for row in stats.values():
        row.update(pixel_share=row["pixels"] / maps.size, bit_share=row["bits"] / sum(top))
    n = stats["boundary"]["pixels"]
    return {
        "shape": list(maps.shape),
        "model": "Left, prior row, prior-row left, previous map. Sentinel 5, alpha 0.5, counts updated every 16 rows.",
        "E02": {
            "definition": "Four-neighbor edges, both sides. Count ABA and ABBA once per start. Flicker includes every B once. Top-down proxy tails are cumulative.",
            "groups": stats,
            "boundary_flicker_fraction": stats["boundary_flicker"]["pixels"] / n if n else None,
            "flicker_proxy_below_5pct": stats["flicker"]["bit_share"] < 0.05,
        },
        "E05": {
            "top_down_bits_per_map": sum(top) / len(top), "bottom_up_bits_per_map": sum(bottom) / len(bottom),
            "bottom_up_savings_proxy_bytes": (sum(top) - sum(bottom)) / 8,
            "top_down_map_bits": top, "bottom_up_map_bits": bottom,
            "G2": "Unverified. Ideal float log loss excludes packing overhead and is not a comparison with PR #160.",
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--maps", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    maps = np.load(args.maps, mmap_mode="r", allow_pickle=False)
    if getattr(maps, "shape", None) != (600, 384, 512):
        parser.error("Expected a (600, 384, 512) NPY array")
    if args.out.exists() and args.maps.samefile(args.out):
        parser.error("Cannot overwrite input maps")
    result = analyze(maps)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
