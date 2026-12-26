#!/bin/bash
#SBATCH --job-name=physcal-phase0-10g
#SBATCH --partition=gpu
#SBATCH --account=lab
#SBATCH --qos=normal
#SBATCH --nodes=1
#SBATCH --ntasks=1
#SBATCH --cpus-per-task=4
#SBATCH --mem=16G
#SBATCH --time=01:15:00
#SBATCH --gres=gpu:a100_2g.10gb:1
#SBATCH --output=/data/ngocnt/physcal-flow/logs/%x-%j.out
#SBATCH --error=/data/ngocnt/physcal-flow/logs/%x-%j.err

set -euo pipefail
export PYTHONUNBUFFERED=1

REPO="/home/ngocnt/experiments/2026-12-26_physcal-flow/vibe-coding-projects/physcal-flow"
source "${REPO}/ops/env_guard.sh"
source "${PHYSCAL_DATA}/venv/bin/activate"
cd "${REPO}"

echo "=== Job ${SLURM_JOB_ID:-local} on $(hostname) started at $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
nvidia-smi -L

echo "--- Step 0: Preflight Live Env & MIG Audit ---"
python ops/preflight_audit.py

echo "--- Step 1A: Probe A (Dynamic-Slant Identifiability) ---"
python physics/probe_slant_a.py

echo "--- Step 1B: Probe B (3-Solver Cross-Physics Lyapunov Curve) ---"
python physics/probe_lyapunov_b.py

echo "--- Step 2: Cross-Physics Audited Dataset Synthesis ---"
python physics/build_datasets_v0.py

echo "--- Step 3A: Exp 1 Track A (3-Seed Phase-0 Pilot) ---"
python models/run_exp1_track_a.py

echo "--- Step 3B: Exp 2 Track B (5-Seed Cross-Solver Pilot) ---"
python models/run_exp2_track_b.py

echo "--- Step 4: Automated Kill-Gate Check (G0-G3) & Report ---"
python eval/gate_check.py

echo "=== Finished at $(date -u +%Y-%m-%dT%H:%M:%SZ) ==="
