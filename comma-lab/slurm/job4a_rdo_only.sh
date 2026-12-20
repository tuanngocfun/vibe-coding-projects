#!/usr/bin/env bash
#SBATCH --job-name=sem-rdo-maps
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100_3g.20gb:1
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --time=00:25:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job4a_rdo-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job4a_rdo-%j.err
set -euo pipefail

cd /home/ngocnt/experiments/2026-12-19_comma-lab
source ./local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export OMP_NUM_THREADS=4 MKL_NUM_THREADS=4 OPENBLAS_NUM_THREADS=1

WORK=/data/ngocnt/comma_v2_work
SUB="$WORK/vibe-coding-projects/comma-lab/submissions/semantic_v1"
MAPS=/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/maps.npy
REND_BIN="$WORK/runs/renderer/w32/renderer_weights.bin"
OUT="$WORK/runs/rdo_w32"
rm -rf "$OUT"
mkdir -p "$OUT"

echo "[job4a] host=$(hostname) start=$(date -u) job=$SLURM_JOB_ID"
nvidia-smi -L

python -u "$SUB/tools/rdo_maps.py" \
  --repo "$REPO" \
  --maps "$MAPS" \
  --renderer-weights "$REND_BIN" \
  --out-dir "$OUT" \
  --bottom-up 0 \
  --bit-threshold 3.0 \
  --max-candidates-per-frame 128 \
  --min-spacing 48 \
  --passes 2 \
  --device cuda

echo "[job4a] done=$(date -u)"
