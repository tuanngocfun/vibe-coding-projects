#!/usr/bin/env python3
"""Benchmark C99 map coder on full 600 DALI maps (bottom-up vs top-down) and dump bit_cost_map."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import time

import numpy as np

SUB_DIR = Path(__file__).resolve().parent.parent
if str(SUB_DIR) not in sys.path:
    sys.path.insert(0, str(SUB_DIR))

from codec.map_coder import bit_cost_map, decode, encode


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--maps", type=Path, required=True)
    ap.add_argument("--out-dir", type=Path, required=True)
    args = ap.parse_args()

    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    maps = np.load(args.maps, allow_pickle=False)
    assert maps.dtype == np.uint8 and maps.ndim == 3 and maps.shape[1:] == (384, 512) and maps.max() <= 4
    maps_sha = hashlib.sha256(maps.tobytes()).hexdigest()

    results = {}
    best_key = None
    best_bytes = None
    best_blob = None
    for bottom_up in (True, False):
        key = "bottom_up" if bottom_up else "top_down"
        t0 = time.monotonic()
        blob = encode(maps, bottom_up=bottom_up)
        enc_s = time.monotonic() - t0

        t1 = time.monotonic()
        dec = decode(blob)
        dec_s = time.monotonic() - t1

        dec_sha = hashlib.sha256(dec.tobytes()).hexdigest()
        if dec_sha != maps_sha or not np.array_equal(dec, maps):
            raise RuntimeError(f"Lossless round-trip FAILED for {key}")

        results[key] = {
            "bottom_up": bottom_up,
            "bytes": len(blob),
            "bytes_per_frame": len(blob) / len(maps),
            "bits_per_pixel": (len(blob) * 8.0) / maps.size,
            "encode_seconds": enc_s,
            "decode_seconds": dec_s,
            "roundtrip_exact": True,
            "blob_sha256": hashlib.sha256(blob).hexdigest(),
        }
        if best_bytes is None or len(blob) < best_bytes:
            best_bytes = len(blob)
            best_key = key
            best_blob = blob

    best_bu = results[best_key]["bottom_up"]
    t2 = time.monotonic()
    bmap = bit_cost_map(maps, bottom_up=best_bu)
    bmap_s = time.monotonic() - t2
    est_bytes = float(bmap.sum() / 8.0)

    (out_dir / "maps.bin").write_bytes(best_blob)
    np.save(out_dir / "bit_cost_map.npy", bmap)

    summary = {
        "frames": int(len(maps)),
        "shape": list(maps.shape),
        "maps_sha256": maps_sha,
        "modes": results,
        "winner": best_key,
        "winner_bytes": int(best_bytes),
        "delta_bottom_up_minus_top_down_bytes": int(results["bottom_up"]["bytes"] - results["top_down"]["bytes"]),
        "bit_cost_est_bytes": est_bytes,
        "bit_cost_diff_bytes": est_bytes - best_bytes,
        "bit_cost_seconds": bmap_s,
        "pixels_gt_1bit": int((bmap > 1.0).sum()),
        "pixels_gt_3bit": int((bmap > 3.0).sum()),
        "bits_from_gt_1bit_share": float(bmap[bmap > 1.0].sum() / bmap.sum()),
        "bits_from_gt_3bit_share": float(bmap[bmap > 3.0].sum() / bmap.sum()),
    }
    (out_dir / "map_bench.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
