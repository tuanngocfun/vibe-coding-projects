#!/usr/bin/env bash
#SBATCH --job-name=sem-verify-win
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100_2g.10gb:1
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --time=00:15:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job6_verify-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job6_verify-%j.err
set -euo pipefail

cd /home/ngocnt/experiments/2026-12-19_comma-lab
source ./local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export PYTHONDONTWRITEBYTECODE=1
export OMP_NUM_THREADS=4 MKL_NUM_THREADS=4 OPENBLAS_NUM_THREADS=1

mkdir -p "$TMPDIR"

WORK=/data/ngocnt/comma_v2_work
SUB="$WORK/vibe-coding-projects/comma-lab/submissions/semantic_v1"
ARCHIVE_ZIP="$WORK/runs/semantic_v2_rdo/archive.zip"
REF_MAPS="$WORK/runs/rdo_w32/rdo_maps.npy"
STAGE="$TMPDIR/clean_verify"
RESULTS_DIR="$WORK/vibe-coding-projects/comma-lab/results"
OUT_JSON="$RESULTS_DIR/semantic_winner_verify.json"

EXPECTED_ARCHIVE_BYTES=193411
EXPECTED_ARCHIVE_SHA256="92222ccc67c1e5a7129ccb24c1c81cfe5c8c9d090e070f79843f6e5fefe26576"
EXPECTED_RAW_BYTES=3662409600
EXPECTED_RAW_SHA256="7716924225c5b3a63ba62d93c1b754b400f13028a5753d46df272a555780a4c2"
EXPECTED_MAPS_SHA256="84ccbe8b8583d57605a7fa2aad005234219b0c6749af8020b4e81e829408bb40"

cleanup() {
  if [ -e "$STAGE" ]; then
    rm -rf "$STAGE"
  fi
}
trap cleanup EXIT

echo "[job6] host=$(hostname) start=$(date -u) job=${SLURM_JOB_ID:-local}"
nvidia-smi -L
echo "[job6] python=$(which python3) gcc=$(which gcc)"

python3 -u - <<PY
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

sub_dir = Path("${SUB}")
archive_zip = Path("${ARCHIVE_ZIP}")
ref_maps_path = Path("${REF_MAPS}")
stage = Path("${STAGE}")
out_json = Path("${OUT_JSON}")
tmp_dir = Path("${TMPDIR}")

expected_archive_bytes = int("${EXPECTED_ARCHIVE_BYTES}")
expected_archive_sha = "${EXPECTED_ARCHIVE_SHA256}"
expected_raw_bytes = int("${EXPECTED_RAW_BYTES}")
expected_raw_sha = "${EXPECTED_RAW_SHA256}"
expected_maps_sha = "${EXPECTED_MAPS_SHA256}"

# 0. Check archive metadata
archive_bytes = archive_zip.stat().st_size
archive_sha = hashlib.sha256(archive_zip.read_bytes()).hexdigest()
archive_bytes_match = (archive_bytes == expected_archive_bytes)
archive_sha_match = (archive_sha == expected_archive_sha)
print(f"[job6] archive bytes={archive_bytes} (match={archive_bytes_match}) sha256={archive_sha} (match={archive_sha_match})")

# 1. Stage brand-new isolated decoder-only directory
if stage.exists():
    shutil.rmtree(stage)
stage.mkdir(parents=True, exist_ok=False)

for fname in ("__init__.py", "inflate.py", "inflate.sh"):
    shutil.copy2(sub_dir / fname, stage / fname)

dst_codec = stage / "codec"
dst_codec.mkdir(parents=True, exist_ok=False)
for p in sorted((sub_dir / "codec").iterdir()):
    if p.is_file() and p.suffix in (".py", ".c", ".h"):
        shutil.copy2(p, dst_codec / p.name)

staged_files_before = sorted(str(p.relative_to(stage)) for p in stage.rglob("*") if p.is_file())
forbidden_names = {"videos", "models", "tools", "tests"}
top_entries = {p.name for p in stage.iterdir()}
no_forbidden_dirs = top_entries.isdisjoint(forbidden_names)
no_precompiled_so = all(not f.endswith(".so") for f in staged_files_before)
print(f"[job6] staged_files_before={staged_files_before}")
print(f"[job6] no_forbidden_dirs={no_forbidden_dirs} no_precompiled_so={no_precompiled_so}")
assert no_forbidden_dirs, f"Forbidden entries in stage: {top_entries & forbidden_names}"
assert no_precompiled_so, f"Precompiled .so found in stage: {staged_files_before}"

# 2. Unzip archive.zip into $STAGE/archive
archive_dir = stage / "archive"
archive_dir.mkdir(parents=True, exist_ok=False)
with zipfile.ZipFile(archive_zip, "r") as zf:
    archive_members = sorted(zf.namelist())
    zf.extractall(archive_dir)
print(f"[job6] extracted archive members={archive_members}")

# 3. Write videos.txt and out dir
videos_txt = stage / "videos.txt"
videos_txt.write_text("0.mkv\n")
out_dir = stage / "out"
out_dir.mkdir(parents=True, exist_ok=False)
raw_path = out_dir / "0.raw"

# 4. Run inflate.sh writing 0.raw into os.memfd_create symlink
inflate_env = {
    "PATH": os.environ["PATH"],
    "HOME": os.environ.get("HOME", ""),
    "LD_LIBRARY_PATH": os.environ.get("LD_LIBRARY_PATH", ""),
    "TMPDIR": str(tmp_dir),
    "NVIDIA_TF32_OVERRIDE": "0",
    "PYTHONDONTWRITEBYTECODE": "1",
    "PYTHONNOUSERSITE": "1",
    "PYTHONPATH": str(stage),
    "OMP_NUM_THREADS": "4",
    "MKL_NUM_THREADS": "4",
    "OPENBLAS_NUM_THREADS": "1",
}
for k in ("CUDA_VISIBLE_DEVICES", "SLURM_JOB_GPUS", "GPU_DEVICE_ORDINAL"):
    if k in os.environ:
        inflate_env[k] = os.environ[k]

with os.fdopen(os.memfd_create("semantic_v2_rdo_clean_verify"), "w+b") as mem_f:
    raw_path.symlink_to(f"/proc/self/fd/{mem_f.fileno()}")
    t0 = time.monotonic()
    proc = subprocess.run(
        ["bash", str(stage / "inflate.sh"), str(archive_dir), str(out_dir), str(videos_txt)],
        cwd=str(stage),
        env=inflate_env,
        pass_fds=(mem_f.fileno(),),
        capture_output=True,
        text=True,
        check=False,
    )
    inflate_wall_seconds = time.monotonic() - t0
    print("[job6] inflate stdout:\n" + proc.stdout.rstrip())
    if proc.stderr.strip():
        print("[job6] inflate stderr:\n" + proc.stderr.rstrip())
    if proc.returncode != 0:
        raise RuntimeError(f"inflate.sh failed with exit code {proc.returncode}")

    raw_bytes = raw_path.stat().st_size
    with raw_path.open("rb") as rf:
        raw_sha = hashlib.file_digest(rf, "sha256").hexdigest()
    raw_path.unlink(missing_ok=True)

combined_out = proc.stdout + "\n" + proc.stderr
maps_sha_m = re.search(r"maps_sha256=([0-9a-f]{64})", combined_out)
inflate_s_m = re.search(r"elapsed=([0-9.]+)s", combined_out)
device_m = re.search(r"device=(\S+)", combined_out)
gpu_maps_sha = maps_sha_m.group(1) if maps_sha_m else None
inflate_reported_seconds = float(inflate_s_m.group(1)) if inflate_s_m else None
inflate_device = device_m.group(1) if device_m else None

raw_bytes_match = (raw_bytes == expected_raw_bytes)
raw_sha_match = (raw_sha == expected_raw_sha)
gpu_maps_sha_match = (gpu_maps_sha == expected_maps_sha)
compiled_so_exists = (dst_codec / "libmap_coder.so").is_file()
print(
    f"[job6] GPU inflate: device={inflate_device} raw_bytes={raw_bytes} (match={raw_bytes_match}) "
    f"raw_sha256={raw_sha} (match={raw_sha_match}) "
    f"decoded_maps_sha256={gpu_maps_sha} (match={gpu_maps_sha_match}) "
    f"inflate_wall={inflate_wall_seconds:.2f}s inflate_reported={inflate_reported_seconds}s "
    f"compiled_so={compiled_so_exists}"
)

# 5. Separate clean CPU-only Python process to unpack payload.bin and decode maps
cpu_code = f"""
import hashlib
import json
import os
import sys
import time
from pathlib import Path
import numpy as np

stage = Path({str(stage)!r})
sys.path.insert(0, str(stage))
from codec.archive import unpack_sections
from codec.map_coder import decode as decode_maps

t0 = time.monotonic()
payload_bytes = (stage / "archive" / "payload.bin").read_bytes()
sections = unpack_sections(payload_bytes)
maps_blob = sections["maps"]
maps = np.ascontiguousarray(decode_maps(maps_blob))
elapsed = time.monotonic() - t0

cpu_maps_sha = hashlib.sha256(maps.tobytes()).hexdigest()
ref = np.load({str(ref_maps_path)!r}, allow_pickle=False)
ref_sha = hashlib.sha256(np.ascontiguousarray(ref).tobytes()).hexdigest()
eq = bool(np.array_equal(maps, ref))

res = {{
    "cuda_visible_devices": os.environ.get("CUDA_VISIBLE_DEVICES"),
    "section_names": sorted(sections.keys()),
    "section_sizes": {{k: len(v) for k, v in sorted(sections.items())}},
    "payload_sha256": hashlib.sha256(payload_bytes).hexdigest(),
    "cpu_decoded_maps_shape": list(maps.shape),
    "cpu_decoded_maps_dtype": str(maps.dtype),
    "cpu_decoded_maps_sha256": cpu_maps_sha,
    "ref_maps_shape": list(ref.shape),
    "ref_maps_dtype": str(ref.dtype),
    "ref_maps_sha256": ref_sha,
    "cpu_maps_array_equal_ref": eq,
    "cpu_decode_seconds": elapsed,
}}
print(json.dumps(res))
"""

cpu_env = {
    "PATH": os.environ["PATH"],
    "HOME": os.environ.get("HOME", ""),
    "LD_LIBRARY_PATH": os.environ.get("LD_LIBRARY_PATH", ""),
    "TMPDIR": str(tmp_dir),
    "CUDA_VISIBLE_DEVICES": "",
    "NVIDIA_TF32_OVERRIDE": "0",
    "PYTHONDONTWRITEBYTECODE": "1",
    "PYTHONNOUSERSITE": "1",
    "PYTHONPATH": str(stage),
    "OMP_NUM_THREADS": "4",
    "MKL_NUM_THREADS": "4",
    "OPENBLAS_NUM_THREADS": "1",
}

cpu_proc = subprocess.run(
    [sys.executable, "-u", "-c", cpu_code],
    cwd=str(stage),
    env=cpu_env,
    capture_output=True,
    text=True,
    check=False,
)
if cpu_proc.stderr.strip():
    print("[job6] cpu_check stderr:\n" + cpu_proc.stderr.rstrip())
if cpu_proc.returncode != 0:
    print("[job6] cpu_check stdout:\n" + cpu_proc.stdout.rstrip())
    raise RuntimeError(f"CPU-only map decode check failed with exit code {cpu_proc.returncode}")

cpu_res = json.loads(cpu_proc.stdout.strip().splitlines()[-1])
cpu_maps_sha = cpu_res["cpu_decoded_maps_sha256"]
cpu_maps_matches_gpu = (cpu_maps_sha == gpu_maps_sha)
cpu_maps_matches_expected = (cpu_maps_sha == expected_maps_sha)
cpu_maps_array_equal_ref = bool(cpu_res["cpu_maps_array_equal_ref"])
print(
    f"[job6] CPU decode: sha256={cpu_maps_sha} "
    f"matches_gpu={cpu_maps_matches_gpu} "
    f"matches_expected={cpu_maps_matches_expected} "
    f"array_equal_ref={cpu_maps_array_equal_ref} "
    f"elapsed={cpu_res['cpu_decode_seconds']:.3f}s"
)

# 6. Snapshot stage contents then remove completely
staged_files_after = sorted(str(p.relative_to(stage)) for p in stage.rglob("*") if p.is_file())
shutil.rmtree(stage)
stage_removed = not stage.exists()
print(f"[job6] clean_verify removed={stage_removed}")

all_passed = all([
    archive_bytes_match,
    archive_sha_match,
    no_forbidden_dirs,
    no_precompiled_so,
    raw_bytes_match,
    raw_sha_match,
    gpu_maps_sha_match,
    cpu_maps_matches_gpu,
    cpu_maps_matches_expected,
    cpu_maps_array_equal_ref,
    stage_removed,
])

result = {
    "verification_passed": all_passed,
    "slurm_job_id": os.environ.get("SLURM_JOB_ID"),
    "hostname": os.uname().nodename,
    "archive_path": str(archive_zip),
    "archive_members": archive_members,
    "archive_bytes": archive_bytes,
    "expected_archive_bytes": expected_archive_bytes,
    "archive_bytes_match": archive_bytes_match,
    "archive_sha256": archive_sha,
    "expected_archive_sha256": expected_archive_sha,
    "archive_sha256_match": archive_sha_match,
    "clean_stage_dir": str(stage),
    "staged_files_before_run": staged_files_before,
    "staged_files_after_run": staged_files_after,
    "no_forbidden_dirs": no_forbidden_dirs,
    "no_precompiled_so_at_stage": no_precompiled_so,
    "compiled_so_during_run": compiled_so_exists,
    "clean_stage_removed": stage_removed,
    "inflate_device": inflate_device,
    "inflate_wall_seconds": round(inflate_wall_seconds, 4),
    "inflate_seconds": inflate_reported_seconds,
    "raw_bytes": raw_bytes,
    "expected_raw_bytes": expected_raw_bytes,
    "raw_bytes_match": raw_bytes_match,
    "raw_sha256": raw_sha,
    "expected_raw_sha256": expected_raw_sha,
    "raw_sha256_match": raw_sha_match,
    "decoded_maps_sha256_gpu": gpu_maps_sha,
    "expected_decoded_maps_sha256": expected_maps_sha,
    "decoded_maps_sha256_gpu_match": gpu_maps_sha_match,
    "cpu_only_check": cpu_res,
    "cpu_maps_matches_gpu": cpu_maps_matches_gpu,
    "cpu_maps_matches_expected": cpu_maps_matches_expected,
    "cpu_maps_array_equal_ref": cpu_maps_array_equal_ref,
}

out_json.parent.mkdir(parents=True, exist_ok=True)
out_json.write_text(json.dumps(result, indent=2) + "\n")
print(json.dumps(result, indent=2))
if not all_passed:
    sys.exit(1)
PY

echo "[job6] done=$(date -u)"
