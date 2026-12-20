#!/usr/bin/env bash
#SBATCH --job-name=sem-render
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100:1
#SBATCH --cpus-per-task=6
#SBATCH --mem=24G
#SBATCH --time=00:30:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job2_render-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job2_render-%j.err
set -euo pipefail

cd /home/ngocnt/experiments/2026-12-19_comma-lab
source ./local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export OMP_NUM_THREADS=6 MKL_NUM_THREADS=6 OPENBLAS_NUM_THREADS=1

WORK=/data/ngocnt/comma_v2_work
SUB="$WORK/vibe-coding-projects/comma-lab/submissions/semantic_v1"
MAPS=/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/maps.npy
OUT="$WORK/runs/renderer"
rm -rf "$OUT"
mkdir -p "$OUT/w32" "$OUT/w48"

echo "[job2] host=$(hostname) start=$(date -u) job=$SLURM_JOB_ID"
nvidia-smi -L

echo "=== Training SemanticRenderer width=32 bits=8 ==="
python -u "$SUB/tools/train_renderer.py" \
  --repo "$REPO" --maps "$MAPS" --out-dir "$OUT/w32" \
  --width 32 --dilations 1,2,4 --steps 1800 --qat-steps 400 --bits 8 --batch-size 8 --lr 4e-3 --seed 1234

echo "=== Training SemanticRenderer width=48 bits=8 ==="
python -u "$SUB/tools/train_renderer.py" \
  --repo "$REPO" --maps "$MAPS" --out-dir "$OUT/w48" \
  --width 48 --dilations 1,2,4 --steps 2000 --qat-steps 500 --bits 8 --batch-size 8 --lr 4e-3 --seed 1234

python -u - <<'EOF'
import json
from pathlib import Path
out = Path("/data/ngocnt/comma_v2_work/runs/renderer")
w32 = json.loads((out / "w32/renderer_meta.json").read_text())
w48 = json.loads((out / "w48/renderer_meta.json").read_text())
def obj(m):
    return 100.0 * m["segnet_dist"] + 25.0 * (m["weight_bytes"] / 37545489.0)
summary = {"w32": w32, "w48": w48, "w32_partial_score": obj(w32), "w48_partial_score": obj(w48)}
summary["winner"] = "w32" if obj(w32) <= obj(w48) else "w48"
(out / "renderer_compare.json").write_text(json.dumps(summary, indent=2) + "\n")
print("WINNER:", summary["winner"], "w32=", obj(w32), "w48=", obj(w48))
EOF
echo "[job2] done=$(date -u)"
