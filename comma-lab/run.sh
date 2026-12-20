#!/usr/bin/env bash
#SBATCH --account=lab
#SBATCH --partition=gpu
#SBATCH --gres=gpu:a100:1
#SBATCH --cpus-per-task=6
#SBATCH --mem=22G
#SBATCH --time=00:30:00
#SBATCH --job-name=comma-lab
set -euo pipefail
: "${REPO:?Set REPO to the absolute path of the trusted challenge checkout}"
cd "${SLURM_SUBMIT_DIR:-$(dirname "$0")}"
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=6 MKL_NUM_THREADS=6
r="${1:-runs/${SLURM_JOB_ID:-local}}"
mkdir -p "$(dirname "$r")"
mkdir "$r"
exec > >(tee "$r/run.log") 2>&1
set -x
date -u
git -C "$REPO" rev-parse HEAD
ffmpeg -version | head -n1
python -B -m unittest discover -s tests -v
for loader in dali av-cuda; do
  python tools/targets.py --repo "$REPO" --out "$r/$loader" --loader "$loader"
done
m="$r/dali/maps.npy"
python tools/loaders.py "$r/dali" "$r/av-cuda" --out "$r/loaders.json"
python tools/temporal.py --maps "$m" --out "$r/E02-E05.json"
python tools/halfres.py --maps "$m" --out "$r/E04.json" --artifact "$r/E04.zip" --device cuda --steps 500
python tools/pose_probe.py --repo "$REPO" --out "$r/E06.json" --device cuda --pairs 32 --batch-size 4 --loader dali --carrier-bytes 3774
python tools/edits.py --maps "$m" --out "$r/edits.json"
python tools/parity.py --artifact "$r/E04.zip" --maps "$m" --out "$r/E07.json"
python tools/render_probe.py --maps "$m" --repo "$REPO" --out "$r/render.json"
export NVIDIA_TF32_OVERRIDE=0
for profile in gop16 grid grid28 grid30; do
  replay=()
  if [[ "$profile" == gop16 && -n "${PRIOR_ZIP:-}" ]]; then replay=(--replay "$PRIOR_ZIP"); fi
  python tools/benchmark.py --repo "$REPO" --out "$r/$profile" --profile "$profile" "${replay[@]}"
done
export OMP_NUM_THREADS=4 MKL_NUM_THREADS=4
python tools/review.py --repo "$REPO" --dest "$r/final" "$r"/{gop16,grid,grid28,grid30}
date -u
