#!/usr/bin/env bash
#SBATCH --job-name=sem-pose-eval
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100:1
#SBATCH --cpus-per-task=6
#SBATCH --mem=24G
#SBATCH --time=00:30:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job3_pose-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job3_pose-%j.err
set -euo pipefail

cd /home/ngocnt/experiments/2026-12-19_comma-lab
source ./local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export OMP_NUM_THREADS=6 MKL_NUM_THREADS=6 OPENBLAS_NUM_THREADS=1

WORK=/data/ngocnt/comma_v2_work
SUB="$WORK/vibe-coding-projects/comma-lab/submissions/semantic_v1"
MAPS=/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/maps.npy
POSE=/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/pose.npy
REND_WIN="${REND_WIN:-$(python -c 'import json; print(json.load(open("/data/ngocnt/comma_v2_work/runs/renderer/renderer_compare.json"))["winner"])')}"
REND_BIN="$WORK/runs/renderer/$REND_WIN/renderer_weights.bin"
MAPS_BIN="$WORK/runs/map_bench/maps.bin"
OUT="$WORK/runs/semantic_v1"
rm -rf "$OUT"
mkdir -p "$OUT/pose" "$OUT/eval"

echo "[job3] host=$(hostname) start=$(date -u) job=$SLURM_JOB_ID rend=$REND_WIN"
nvidia-smi -L

python -u "$SUB/tools/train_pose_carrier.py" \
  --repo "$REPO" --maps "$MAPS" --pose "$POSE" \
  --renderer-weights "$REND_BIN" --out-dir "$OUT/pose" \
  --hidden "${EVEN_HIDDEN:-24}" --num-basis "${NUM_BASIS:-12}" \
  --stage1-steps "${POSE_S1:-1200}" --stage2-iters "${POSE_S2:-250}" \
  --batch-size 16 --code-bits "${POSE_BITS:-8}" --bits 8 --seed 1234

python -u "$SUB/tools/pack_submission.py" \
  --maps-bin "$MAPS_BIN" \
  --renderer-bin "$REND_BIN" \
  --even-bin "$OUT/pose/even_weights.bin" \
  --pose-bin "$OUT/pose/pose_codes.bin" \
  --out-zip "$OUT/archive.zip" \
  --out-meta "$OUT/pack_meta.json"

python -u "$SUB/tools/eval_submission.py" \
  --repo "$REPO" \
  --archive "$OUT/archive.zip" \
  --out-dir "$OUT/eval" \
  --stage-dir "$WORK/tmp/eval_stage_v1" \
  --name semantic_v1 \
  --device cuda

echo "[job3] done=$(date -u)"
