"""E03 preliminary diagnostic. Measure map-only XZ costs and label mismatches."""
import argparse
import hashlib
import json
import lzma
from pathlib import Path

import numpy as np

if __package__:
    from .temporal import masks
else:
    from temporal import masks


def edit_frame(maps, t):
    """Use only original neighbors. Each B needs its own four-neighbor edge."""
    edge, aba, first, flicker = masks(maps, t)
    active = edge & flicker
    edited = maps[t].copy()
    if active.any():
        # For the second B in ABBA, A follows. For the other edits, A precedes.
        left = active & (aba | first)
        right = active & ~left
        edited[left] = maps[t - 1][left]
        edited[right] = maps[t + 1][right]
    return edited, int(np.count_nonzero(active & aba))


def probe(maps):
    if maps.dtype != np.uint8 or maps.ndim != 3 or len(maps) < 3 or not maps.size or maps.max() > 4:
        raise ValueError("Expected uint8 [T,H,W], T >= 3 and labels 0..4")
    old, new = (lzma.LZMACompressor(format=lzma.FORMAT_XZ, preset=3) for _ in range(2))
    before = after = aba = 0
    original_hash, edited_hash = hashlib.sha256(), hashlib.sha256()
    errors = []
    for t, frame in enumerate(maps):
        edited, count = edit_frame(maps, t)
        aba += count
        errors.append(int(np.count_nonzero(edited != frame)))
        raw, changed = frame.tobytes(), edited.tobytes()
        original_hash.update(raw)
        edited_hash.update(changed)
        before += len(old.compress(raw))
        after += len(new.compress(changed))
    before += len(old.flush())
    after += len(new.flush())
    total = sum(errors)
    return {
        "id": "E03", "kind": "preliminary map edit proxy", "maps_shape": list(maps.shape),
        "method": "Simultaneous ABA/ABBA B-to-A edits at original four-neighbor edges. One XZ preset 3 stream per variant, C-order uint8.",
        "maps_sha256": original_hash.hexdigest(), "edited_maps_sha256": edited_hash.hexdigest(),
        "xz_before_bytes": before, "xz_after_bytes": after, "xz_saved_bytes": before - after,
        "aba_label_changes": aba, "abba_label_changes": total - aba,
        "label_mismatches": total, "label_mismatch_fraction": total / maps.size,
        "mismatches_per_map": total / len(maps), "mismatches_by_map": errors,
        "score": None, "segnet": None, "posenet": None, "gate": "unverified",
        "limitations": "No renderer, RGB evaluation or competition archive. Label changes cannot measure SegNet errors. XZ savings cannot certify free bits.",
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
    result = probe(maps)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print(json.dumps({k: v for k, v in result.items() if k != "mismatches_by_map"}))
