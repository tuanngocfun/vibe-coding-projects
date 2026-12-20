#!/usr/bin/env bash
set -euo pipefail
SUB_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
: "${REPO:?Set REPO to the comma_video_compression_challenge checkout}"
: "${MAPS:?Set MAPS to DALI maps.npy}"
: "${POSE:?Set POSE to DALI pose.npy}"
: "${OUT_DIR:?Set OUT_DIR for artifacts}"

export NVIDIA_TF32_OVERRIDE=0
export PYTHONDONTWRITEBYTECODE=1
mkdir -p "$OUT_DIR"

python "$SUB_DIR/tools/bench_map_coder.py" --maps "$MAPS" --out-dir "$OUT_DIR/map"
python "$SUB_DIR/tools/train_renderer.py" --repo "$REPO" --maps "$MAPS" --out-dir "$OUT_DIR/renderer" \
  --width "${WIDTH:-48}" --dilations "${DILATIONS:-1,2,4}" --steps "${REND_STEPS:-2000}" \
  --qat-steps "${REND_QAT:-500}" --bits "${REND_BITS:-8}" --batch-size "${REND_BS:-8}"
python "$SUB_DIR/tools/train_pose_carrier.py" --repo "$REPO" --maps "$MAPS" --pose "$POSE" \
  --renderer-weights "$OUT_DIR/renderer/renderer_weights.bin" --out-dir "$OUT_DIR/pose" \
  --hidden "${EVEN_HIDDEN:-24}" --num-basis "${NUM_BASIS:-12}" \
  --stage1-steps "${POSE_S1:-1200}" --stage2-iters "${POSE_S2:-250}" --code-bits "${POSE_BITS:-8}"
python "$SUB_DIR/tools/pack_submission.py" \
  --maps-bin "$OUT_DIR/map/maps.bin" \
  --renderer-bin "$OUT_DIR/renderer/renderer_weights.bin" \
  --even-bin "$OUT_DIR/pose/even_weights.bin" \
  --pose-bin "$OUT_DIR/pose/pose_codes.bin" \
  --out-zip "$OUT_DIR/archive.zip" \
  --out-meta "$OUT_DIR/pack_meta.json"
