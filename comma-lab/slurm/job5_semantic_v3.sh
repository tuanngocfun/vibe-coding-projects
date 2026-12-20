#!/usr/bin/env bash
#SBATCH --job-name=sem-v3
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100:1
#SBATCH --cpus-per-task=6
#SBATCH --mem=24G
#SBATCH --time=00:35:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job5_v3-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job5_v3-%j.err
set -euo pipefail

cd /home/ngocnt/experiments/2026-12-19_comma-lab
source ./local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export OMP_NUM_THREADS=6 MKL_NUM_THREADS=6 OPENBLAS_NUM_THREADS=1

WORK=/data/ngocnt/comma_v2_work
SUB="$WORK/vibe-coding-projects/comma-lab/submissions/semantic_v1"
POSE=/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/pose.npy
RDO_DIR="$WORK/runs/rdo_w32"
REND_BIN="$WORK/runs/renderer/w32/renderer_weights.bin"
OUT="$WORK/runs/semantic_v3"
rm -rf "$OUT"
mkdir -p "$OUT/pose" "$OUT/eval"

echo "[job5] host=$(hostname) start=$(date -u) job=$SLURM_JOB_ID"
nvidia-smi -L

python -u "$SUB/tools/train_pose_carrier.py" \
  --repo "$REPO" --maps "$RDO_DIR/rdo_maps.npy" --pose "$POSE" \
  --renderer-weights "$REND_BIN" --out-dir "$OUT/pose" \
  --hidden 32 --num-basis 12 --code-dim 18 \
  --warp-scale 0.12 --basis-scale 32.0 --residual-scale 64.0 \
  --stage1-steps 1000 --stage1-joint-steps 800 \
  --stage2-iters 200 --stage2-lr-code 0.03 \
  --polish-top 128 --polish-iters 300 \
  --polish2-top 32 --polish2-iters 600 \
  --scale-mult 3.0 --batch-size 32 --code-bits 12 --bits 8 --code-l2 1e-5 --seed 1234

python -u "$SUB/tools/pack_submission.py" \
  --maps-bin "$RDO_DIR/maps_rdo.bin" \
  --renderer-bin "$REND_BIN" \
  --even-bin "$OUT/pose/even_weights.bin" \
  --pose-bin "$OUT/pose/pose_codes.bin" \
  --out-zip "$OUT/archive.zip" \
  --out-meta "$OUT/pack_meta.json"

python -u "$SUB/tools/eval_submission.py" \
  --repo "$REPO" \
  --archive "$OUT/archive.zip" \
  --out-dir "$OUT/eval" \
  --stage-dir "$WORK/tmp/eval_stage_v3" \
  --name semantic_v3 \
  --device cuda

echo "[job5] done=$(date -u)"
