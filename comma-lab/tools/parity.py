"""E07. Compare E04 label recovery on CPU and CUDA using the same ZIP."""
import argparse
import hashlib
import json
from pathlib import Path
import time

import numpy as np
import torch

if __package__:
    from .halfres import FULL_SHAPE, reconstruct
else:
    from halfres import FULL_SHAPE, reconstruct


@torch.inference_mode()
def decode(blob, device):
    """Time recovery from bytes through contiguous host-side labels."""
    cuda = device == "cuda"
    if cuda:
        torch.cuda.synchronize()
    start = time.perf_counter()
    cells, active = reconstruct(blob, device)
    t, h, w, _ = cells.shape
    # Reorder the four labels in each cell to contiguous raster order.
    labels = (cells.reshape(t, h, w, 2, 2).permute(0, 1, 3, 2, 4)
              .reshape(t, 2 * h, 2 * w).contiguous().cpu().numpy())
    if cuda:
        torch.cuda.synchronize()
    elapsed = time.perf_counter() - start
    if labels.dtype != np.uint8 or labels.max() >= 5:
        raise ValueError("invalid decoded labels")
    return labels, {"seconds": elapsed, "active_cells": active,
                    "labels_sha256": hashlib.sha256(labels).hexdigest()}


def differences(a, b):
    if a.shape != b.shape or a.dtype != b.dtype:
        raise ValueError("incompatible label shape or dtype")
    counts = np.count_nonzero(a != b, axis=(1, 2))
    return {"mismatched_pixels": int(counts.sum()),
            "mismatched_frames": int(np.count_nonzero(counts)),
            "max_mismatches_per_frame": int(counts.max())}


def compare(blob, cpu_only=False, targets=None, threads=4):
    torch.set_num_threads(threads)
    torch.set_float32_matmul_precision("highest")
    if not cpu_only:
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable. Use --cpu-only for an incomplete timing probe.")
        torch.backends.cuda.matmul.allow_tf32 = False
        torch.backends.cudnn.allow_tf32 = False
    cpu, cpu_stats = decode(blob, "cpu")
    report = {
        "id": "E07", "kind": "E04 label parity only", "torch": str(torch.__version__),
        "archive_bytes": len(blob), "archive_sha256": hashlib.sha256(blob).hexdigest(),
        "label_shape": list(cpu.shape), "label_layout": "uint8 THW, C order",
        "cpu_threads": torch.get_num_threads(), "cpu": cpu_stats, "cuda": None,
        "cross_device": None, "bit_exact": None,
        "timing": "One decode per device, in-memory ZIP through host labels, excluding hashing and comparison.",
        "limitations": "No RGB output, PoseNet, SegNet or runner time certification.",
    }
    if targets is not None:
        report["target_sha256"] = hashlib.sha256(np.ascontiguousarray(targets)).hexdigest()
        cpu_stats["vs_target"] = differences(cpu, targets)
    if not cpu_only:
        gpu, gpu_stats = decode(blob, "cuda")
        gpu_stats["device_name"] = torch.cuda.get_device_name()
        gpu_stats["cuda_runtime"] = torch.version.cuda
        gpu_stats["tf32"] = False
        if targets is not None:
            gpu_stats["vs_target"] = differences(gpu, targets)
        report["cuda"] = gpu_stats
        report["cross_device"] = differences(cpu, gpu)
        report["bit_exact"] = (report["cross_device"]["mismatched_pixels"] == 0
                               and cpu_stats["labels_sha256"] == gpu_stats["labels_sha256"])
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--threads", type=int, default=4)
    parser.add_argument("--cpu-only", action="store_true", help="Skip parity, report CPU timing only")
    parser.add_argument("--maps", type=Path, help="Optional independent target labels for error counts")
    args = parser.parse_args()
    if args.threads < 1:
        parser.error("--threads must be positive")
    torch.set_num_interop_threads(1)
    targets = np.load(args.maps, allow_pickle=False) if args.maps else None
    report = compare(args.artifact.read_bytes(), args.cpu_only, targets, args.threads)
    if tuple(report["label_shape"]) != FULL_SHAPE:
        parser.error(f"expected full shape {FULL_SHAPE}")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(report, allow_nan=False))


if __name__ == "__main__":
    main()
