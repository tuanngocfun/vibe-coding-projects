#!/usr/bin/env bash
#SBATCH --job-name=sem-v2-rdo
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100_3g.20gb:1
#SBATCH --cpus-per-task=6
#SBATCH --mem=24G
#SBATCH --time=00:40:00
#SBATCH --output=/data/ngocnt/comma_v2_work/runs/logs/job4b_rdo_eval-%j.out
#SBATCH --error=/data/ngocnt/comma_v2_work/runs/logs/job4b_rdo_eval-%j.err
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
REND_BIN="$WORK/runs/renderer/w32/renderer_weights.bin"
REND_META="$WORK/runs/renderer/w32/renderer_meta.json"
RDO_DIR="$WORK/runs/rdo_w32"
WIDTH="$(python -c "import json; print(json.load(open('$REND_META'))['width'])")"
DILATIONS="$(python -c "import json; print(','.join(map(str, json.load(open('$REND_META'))['dilations'])))")"
BITS="$(python -c "import json; print(json.load(open('$REND_META'))['bits'])")"

OUT="$WORK/runs/semantic_v2_rdo"
rm -rf "$OUT"
mkdir -p "$OUT/renderer" "$OUT/pose" "$OUT/eval"

echo "[job4b] host=$(hostname) start=$(date -u) job=$SLURM_JOB_ID"
nvidia-smi -L

echo "=== Phase 1: Stage-3 Zero-Bit Margin Fine-Tune (input=rdo_maps, truth=orig DALI maps) ==="
python -u "$SUB/tools/train_renderer.py" \
  --repo "$REPO" --maps "$RDO_DIR/rdo_maps.npy" --target-maps "$MAPS" --out-dir "$OUT/renderer" \
  --init-weights "$REND_BIN" \
  --width "$WIDTH" --dilations "$DILATIONS" \
  --steps 200 --qat-steps 200 --bits "$BITS" --batch-size 8 --lr 1e-3 --seed 1235

echo "=== Selecting better renderer weights against ORIGINAL DALI maps ==="
python -u - <<EOF
import json, sys
from pathlib import Path
import numpy as np, torch, torch.nn.functional as F
sys.path.insert(0, "$REPO")
sys.path.insert(0, "$SUB")
from modules import SegNet, segnet_sd_path
from safetensors.torch import load_file
from codec.renderer import load_weights
from codec.dither import dither_to_raw

torch.backends.cuda.matmul.allow_tf32 = torch.backends.cudnn.allow_tf32 = False
seg = SegNet(); seg.load_state_dict(load_file(segnet_sd_path)); seg = seg.eval().cuda().requires_grad_(False)
orig = np.load("$MAPS", allow_pickle=False)
rdo = np.load("$RDO_DIR/rdo_maps.npy", allow_pickle=False)

def score_w(wpath):
    m = load_weights(Path(wpath).read_bytes(), device="cuda").eval()
    errs = 0
    with torch.inference_mode():
        for i in range(0, len(orig), 8):
            sl = slice(i, i + 8)
            rgb = m(torch.from_numpy(rdo[sl]).long().cuda())
            raw = dither_to_raw(rgb)
            raw_chw = raw.permute(0, 3, 1, 2).float() if (raw.ndim == 4 and raw.shape[-1] == 3) else raw.float()
            pred = seg(F.interpolate(raw_chw, (384, 512), mode="bilinear", align_corners=False)).argmax(1)
            errs += int((pred != torch.from_numpy(orig[sl]).cuda()).sum().item())
    wb = Path(wpath).stat().st_size
    ps = 100.0 * (errs / orig.size) + 25.0 * (wb / 37545489.0)
    return errs, wb, ps

e0, b0, s0 = score_w("$REND_BIN")
e1, b1, s1 = score_w("$OUT/renderer/renderer_weights.bin")
chosen = "$OUT/renderer/renderer_weights.bin" if s1 < s0 else "$REND_BIN"
res = {"orig_rend": {"errors": e0, "bytes": b0, "partial": s0}, "ft_rend": {"errors": e1, "bytes": b1, "partial": s1}, "chosen": chosen}
Path("$OUT/renderer/compare_vs_orig.json").write_text(json.dumps(res, indent=2) + "\n")
Path("$OUT/renderer/chosen.txt").write_text(chosen + "\n")
print("COMPARE:", json.dumps(res))
EOF
USE_REND="$(cat "$OUT/renderer/chosen.txt")"
echo "Chosen renderer: $USE_REND"

echo "=== Phase 2: Re-lock EvenFrame Pose Carrier v2 ==="
python -u "$SUB/tools/train_pose_carrier.py" \
  --repo "$REPO" --maps "$RDO_DIR/rdo_maps.npy" --pose "$POSE" \
  --renderer-weights "$USE_REND" --out-dir "$OUT/pose" \
  --hidden 32 --num-basis 12 --code-dim 8 \
  --warp-scale 0.12 --basis-scale 32.0 --residual-scale 64.0 \
  --stage1-steps 1500 --stage2-iters 180 \
  --polish-top 128 --polish-iters 400 \
  --batch-size 32 --code-bits 12 --bits 8 --code-l2 1e-5 --seed 1234

echo "=== Phase 3: Pack & Official evaluate.sh ==="
python -u "$SUB/tools/pack_submission.py" \
  --maps-bin "$RDO_DIR/maps_rdo.bin" \
  --renderer-bin "$USE_REND" \
  --even-bin "$OUT/pose/even_weights.bin" \
  --pose-bin "$OUT/pose/pose_codes.bin" \
  --out-zip "$OUT/archive.zip" \
  --out-meta "$OUT/pack_meta.json"

python -u "$SUB/tools/eval_submission.py" \
  --repo "$REPO" \
  --archive "$OUT/archive.zip" \
  --out-dir "$OUT/eval" \
  --stage-dir "$WORK/tmp/eval_stage_v2_rdo" \
  --name semantic_v2_rdo \
  --device cuda

echo "[job4b] done=$(date -u)"
