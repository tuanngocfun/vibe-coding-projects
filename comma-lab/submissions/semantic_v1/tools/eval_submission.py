#!/usr/bin/env python3
"""Run unmodified official evaluate.sh in a clean isolated staging dir (decoder-only)."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

SUB_DIR = Path(__file__).resolve().parent.parent
EXPECTED_RAW_BYTES = 1200 * 874 * 1164 * 3


def stage_decoder_only(dst_sub: Path) -> None:
    """Copy ONLY decoder files (never tools/ or tests/) to enforce invariant I5."""
    dst_sub.mkdir(parents=True, exist_ok=True)
    for fname in ("__init__.py", "inflate.py", "inflate.sh"):
        shutil.copy2(SUB_DIR / fname, dst_sub / fname)
    dst_codec = dst_sub / "codec"
    dst_codec.mkdir(parents=True, exist_ok=True)
    for p in (SUB_DIR / "codec").iterdir():
        if p.is_file() and p.suffix in (".py", ".c", ".h"):
            shutil.copy2(p, dst_codec / p.name)


def run_eval(args: argparse.Namespace) -> None:
    repo = args.repo.resolve()
    stage = args.stage_dir.resolve()
    if stage.exists():
        shutil.rmtree(stage)
    stage.mkdir(parents=True)

    try:
        for name in ("videos", "models"):
            (stage / name).symlink_to(repo / name, target_is_directory=True)
        for name in ("evaluate.sh", "evaluate.py", "frame_utils.py", "modules.py", "public_test_video_names.txt"):
            shutil.copy2(repo / name, stage / name)

        rel = Path("submissions") / args.name
        sub = stage / rel
        (stage / "submissions").mkdir(exist_ok=True)
        (stage / "submissions" / "__init__.py").touch()
        stage_decoder_only(sub)

        archive_dst = sub / "archive.zip"
        shutil.copy2(args.archive.resolve(), archive_dst)
        (sub / "inflated").mkdir()
        raw = sub / "inflated" / "0.raw"

        env = os.environ.copy()
        env["NVIDIA_TF32_OVERRIDE"] = "0"
        env["PYTHONDONTWRITEBYTECODE"] = "1"

        with os.fdopen(os.memfd_create("semantic_v1_rgb"), "w+b") as mem_f:
            raw.symlink_to(f"/proc/self/fd/{mem_f.fileno()}")
            t0 = time.monotonic()
            proc = subprocess.run(
                ["bash", "evaluate.sh", "--submission-dir", str(rel), "--device", args.device],
                cwd=stage,
                env=env,
                pass_fds=(mem_f.fileno(),),
                capture_output=True,
                text=True,
            )
            elapsed_s = time.monotonic() - t0
            if proc.returncode != 0:
                print("STDOUT:\n", proc.stdout)
                print("STDERR:\n", proc.stderr)
                raise RuntimeError(f"evaluate.sh failed with code {proc.returncode}")

            raw_bytes = raw.stat().st_size
            if raw_bytes != EXPECTED_RAW_BYTES:
                raise ValueError(f"Expected {EXPECTED_RAW_BYTES} raw bytes, got {raw_bytes}")
            with raw.open("rb") as rf:
                raw_sha256 = hashlib.file_digest(rf, "sha256").hexdigest()
            raw.unlink(missing_ok=True)

        report_text = (sub / "report.txt").read_text()
        if "over 600 samples" not in report_text:
            raise ValueError(f"Incomplete evaluation report:\n{report_text}")

        pose_m = re.search(r"Average PoseNet Distortion:\s*([0-9.eE+-]+)", report_text)
        seg_m = re.search(r"Average SegNet Distortion:\s*([0-9.eE+-]+)", report_text)
        size_m = re.search(r"Submission file size:\s*([0-9,]+)\s*bytes", report_text)
        orig_m = re.search(r"Original uncompressed size:\s*([0-9,]+)\s*bytes", report_text)
        if not (pose_m and seg_m and size_m and orig_m):
            raise ValueError(f"Could not parse report:\n{report_text}")

        pose = float(pose_m.group(1))
        seg = float(seg_m.group(1))
        zip_bytes = int(size_m.group(1).replace(",", ""))
        orig_bytes = int(orig_m.group(1).replace(",", ""))
        rate = zip_bytes / orig_bytes
        score = 100.0 * seg + math.sqrt(10.0 * pose) + 25.0 * rate

        maps_sha_m = re.search(r"maps_sha256=([0-9a-f]{64})", proc.stdout + "\n" + proc.stderr)
        inflate_s_m = re.search(r"elapsed=([0-9.]+)s", proc.stdout + "\n" + proc.stderr)

        out_dir = args.out_dir.resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "report.txt").write_text(report_text)
        (out_dir / "eval_stdout.log").write_text(proc.stdout + "\n--- STDERR ---\n" + proc.stderr)

        metrics = {
            "name": args.name,
            "device": args.device,
            "samples": 600,
            "archive_bytes": zip_bytes,
            "original_bytes": orig_bytes,
            "compression_rate": rate,
            "segnet_distortion": seg,
            "posenet_distortion": pose,
            "segnet_term": 100.0 * seg,
            "posenet_term": math.sqrt(10.0 * pose),
            "rate_term": 25.0 * rate,
            "score_exact": score,
            "raw_bytes": raw_bytes,
            "raw_sha256": raw_sha256,
            "archive_sha256": hashlib.sha256(args.archive.read_bytes()).hexdigest(),
            "decoded_maps_sha256": maps_sha_m.group(1) if maps_sha_m else None,
            "inflate_seconds": float(inflate_s_m.group(1)) if inflate_s_m else None,
            "evaluate_total_seconds": elapsed_s,
            "decoder_only_staged": True,
        }
        (out_dir / "eval_metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")
        print(json.dumps(metrics, indent=2))
    finally:
        if not args.keep_stage and stage.exists():
            shutil.rmtree(stage, ignore_errors=True)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--repo", type=Path, required=True)
    ap.add_argument("--archive", type=Path, required=True)
    ap.add_argument("--out-dir", type=Path, required=True)
    ap.add_argument("--stage-dir", type=Path, default=Path("/data/ngocnt/comma_v2_work/tmp/eval_stage"))
    ap.add_argument("--name", default="semantic_v1")
    ap.add_argument("--device", choices=("cuda", "cpu"), default="cuda")
    ap.add_argument("--keep-stage", action="store_true")
    run_eval(ap.parse_args())


if __name__ == "__main__":
    main()
