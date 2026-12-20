#!/usr/bin/env python3
"""Pure decoder for semantic_v1 archive -> raw RGB video output.

Imports ONLY from codec/ (never tools/, never videos/, never models/).
All learned weights and pose codes come strictly from the unpacked archive.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("NVIDIA_TF32_OVERRIDE", "0")

import numpy as np
import torch

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from codec.archive import unpack_sections
from codec.dither import dither_to_raw
from codec.even_frames import load_even_weights, unpack_pose_codes
from codec.map_coder import decode as decode_maps
from codec.renderer import load_weights as load_renderer_weights
from codec.writer import (
    DEFAULT_CHANNELS,
    DEFAULT_HEIGHT,
    DEFAULT_WIDTH,
    RawFrameWriter,
)


def _find_payload(archive_dir: Path) -> Path:
    preferred = archive_dir / "payload.bin"
    if preferred.is_file():
        return preferred
    files = sorted(p for p in archive_dir.iterdir() if p.is_file())
    if len(files) == 1:
        return files[0]
    raise FileNotFoundError(
        f"Expected payload.bin or a single file inside {archive_dir}, found {[p.name for p in files]}"
    )


def _get_section(sections: dict[str, bytes], *names: str) -> bytes:
    for name in names:
        if name in sections:
            return sections[name]
    raise KeyError(f"Missing section (tried {names}); available={sorted(sections.keys())}")


def _to_uint8_hwc(raw: torch.Tensor | np.ndarray) -> np.ndarray:
    if isinstance(raw, torch.Tensor):
        arr = raw.detach().cpu().numpy()
    else:
        arr = np.asarray(raw)
    if arr.dtype != np.uint8:
        arr = np.clip(np.rint(arr), 0, 255).astype(np.uint8)
    if arr.ndim == 4 and arr.shape[1] == 3 and arr.shape[-1] != 3:
        arr = np.transpose(arr, (0, 2, 3, 1))
    return np.ascontiguousarray(arr)


def inflate_clip(
    archive_dir: Path,
    out_path: Path,
    batch_size: int = 16,
    device_name: str | None = None,
) -> dict:
    t0 = time.monotonic()
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False

    if device_name is None:
        device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")
    else:
        device = torch.device(device_name)

    payload_path = _find_payload(archive_dir)
    payload_bytes = payload_path.read_bytes()
    sections = unpack_sections(payload_bytes)

    maps_blob = _get_section(sections, "maps", "maps.bin")
    renderer_blob = _get_section(sections, "renderer", "renderer_weights", "renderer_weights.bin")
    even_blob = _get_section(sections, "even_weights", "even_weights.bin", "even")
    pose_blob = _get_section(sections, "pose_codes", "pose_codes.bin", "pose")

    maps = np.ascontiguousarray(decode_maps(maps_blob))
    maps_sha256 = hashlib.sha256(maps.tobytes()).hexdigest()
    n_pairs = int(maps.shape[0])

    renderer = load_renderer_weights(renderer_blob, device=device)
    renderer.eval().requires_grad_(False)

    even_gen = load_even_weights(even_blob, device=device)
    even_gen.eval().requires_grad_(False)

    pose_codes = unpack_pose_codes(pose_blob)
    if pose_codes.shape[0] != n_pairs:
        raise ValueError(
            f"Pose code count ({pose_codes.shape[0]}) does not match decoded map count ({n_pairs})"
        )

    expected_frames = n_pairs * 2
    with torch.inference_mode():
        with RawFrameWriter(
            out_path=out_path,
            height=DEFAULT_HEIGHT,
            width=DEFAULT_WIDTH,
            channels=DEFAULT_CHANNELS,
            expected_frames=expected_frames,
        ) as writer:
            for start in range(0, n_pairs, batch_size):
                end = min(n_pairs, start + batch_size)
                m_t = torch.from_numpy(maps[start:end]).to(device=device, dtype=torch.long)
                c_t = torch.from_numpy(pose_codes[start:end]).to(device=device, dtype=torch.float32)

                odd_384 = renderer(m_t)
                even_384 = even_gen(odd_384, c_t)

                even_raw = _to_uint8_hwc(dither_to_raw(even_384))
                odd_raw = _to_uint8_hwc(dither_to_raw(odd_384))
                writer.write_pairs(even_raw, odd_raw)

            frames_written = writer.frames_written
            bytes_written = writer.bytes_written

    elapsed_s = time.monotonic() - t0
    stats = {
        "out_path": str(out_path),
        "device": str(device),
        "pairs": n_pairs,
        "frames_written": frames_written,
        "bytes_written": bytes_written,
        "maps_sha256": maps_sha256,
        "elapsed_seconds": elapsed_s,
    }
    print(
        f"[inflate] device={device} pairs={n_pairs} frames={frames_written} "
        f"bytes={bytes_written} maps_sha256={maps_sha256} elapsed={elapsed_s:.2f}s",
        flush=True,
    )
    return stats


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive-dir", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--video-names-file", type=Path, required=True)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--device", type=str, default=None)
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    names = [line.strip() for line in args.video_names_file.read_text().splitlines() if line.strip()]
    if not names:
        raise ValueError(f"No video names found in {args.video_names_file}")
    if len(names) != 1:
        raise ValueError(f"semantic_v1 supports single-clip archives, got {names}")

    base = Path(names[0]).stem
    out_path = args.out_dir / f"{base}.raw"
    args.out_dir.mkdir(parents=True, exist_ok=True)
    inflate_clip(
        archive_dir=args.archive_dir,
        out_path=out_path,
        batch_size=args.batch_size,
        device_name=args.device,
    )


if __name__ == "__main__":
    main()
