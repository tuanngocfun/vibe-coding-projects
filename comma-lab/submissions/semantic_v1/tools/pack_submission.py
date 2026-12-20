#!/usr/bin/env python3
"""Pack encoded semantic codec sections into archive.zip with exact byte accounting."""
import argparse
import hashlib
import json
from pathlib import Path
import sys
import zipfile

SUB_DIR = Path(__file__).resolve().parent.parent
if str(SUB_DIR) not in sys.path:
    sys.path.insert(0, str(SUB_DIR))

from codec.archive import pack_sections


def build_zip(payload: bytes, out_zip: Path) -> tuple[int, str]:
    """Write payload.bin into out_zip using whichever ZIP mode is smaller."""
    out_zip.parent.mkdir(parents=True, exist_ok=True)
    candidates = []
    for mode, label in ((zipfile.ZIP_STORED, "stored"), (zipfile.ZIP_DEFLATED, "deflated")):
        tmp = out_zip.with_suffix(f".{label}.tmp.zip")
        kwargs = {"compresslevel": 9} if mode == zipfile.ZIP_DEFLATED else {}
        with zipfile.ZipFile(tmp, "w", compression=mode, **kwargs) as zf:
            zi = zipfile.ZipInfo("payload.bin", date_time=(2026, 1, 1, 0, 0, 0))
            zi.compress_type = mode
            zf.writestr(zi, payload)
        candidates.append((tmp.stat().st_size, label, tmp))
    candidates.sort(key=lambda item: item[0])
    best_size, best_label, best_tmp = candidates[0]
    best_tmp.replace(out_zip)
    for _, _, tmp in candidates[1:]:
        tmp.unlink(missing_ok=True)
    return best_size, best_label


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--maps-bin", type=Path, required=True)
    ap.add_argument("--renderer-bin", type=Path, required=True)
    ap.add_argument("--even-bin", type=Path, required=True)
    ap.add_argument("--pose-bin", type=Path, required=True)
    ap.add_argument("--out-zip", type=Path, required=True)
    ap.add_argument("--out-meta", type=Path, required=True)
    args = ap.parse_args()

    sections = {
        "maps": args.maps_bin.read_bytes(),
        "renderer": args.renderer_bin.read_bytes(),
        "even_weights": args.even_bin.read_bytes(),
        "pose_codes": args.pose_bin.read_bytes(),
    }
    payload = pack_sections(sections)
    zip_bytes, zip_mode = build_zip(payload, args.out_zip)
    zip_sha256 = hashlib.sha256(args.out_zip.read_bytes()).hexdigest()

    raw_sum = sum(len(v) for v in sections.values())
    meta = {
        "maps_bytes": len(sections["maps"]),
        "renderer_bytes": len(sections["renderer"]),
        "even_weights_bytes": len(sections["even_weights"]),
        "pose_codes_bytes": len(sections["pose_codes"]),
        "sections_sum_bytes": raw_sum,
        "container_overhead_bytes": len(payload) - raw_sum,
        "payload_bytes": len(payload),
        "zip_bytes": zip_bytes,
        "zip_overhead_bytes": zip_bytes - len(payload),
        "zip_mode": zip_mode,
        "zip_sha256": zip_sha256,
        "payload_sha256": hashlib.sha256(payload).hexdigest(),
    }
    args.out_meta.parent.mkdir(parents=True, exist_ok=True)
    args.out_meta.write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
