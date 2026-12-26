#!/usr/bin/env bash
# Mandatory storage & cache guard sourced by every PhysCal-Flow job.
# Protects shared /home (93% full) by routing ALL caches and heavy artifacts to /data.

set -euo pipefail

export PHYSCAL_REPO="/home/ngocnt/experiments/2026-12-26_physcal-flow/vibe-coding-projects/physcal-flow"
export PHYSCAL_DATA="/data/ngocnt/physcal-flow"
export UV_CACHE_DIR="/data/shared/var/cache/uv"
export HF_HOME="/data/shared/var/cache/huggingface"
export HF_HUB_CACHE="/data/shared/var/cache/huggingface/hub"
export HF_DATASETS_CACHE="/data/shared/var/cache/huggingface/datasets"
export TORCH_HOME="/data/shared/var/cache/torch"
export WARP_CACHE_PATH="${PHYSCAL_DATA}/cache/warp_kernels"
export XDG_CACHE_HOME="${PHYSCAL_DATA}/cache/xdg"
export TMPDIR="${PHYSCAL_DATA}/cache/tmp"
export MPLCONFIGDIR="${PHYSCAL_DATA}/cache/mpl"
export PYTORCH_CUDA_ALLOC_CONF="expandable_segments:True"
export PYTHONPATH="${PHYSCAL_REPO}:${PYTHONPATH:-}"

mkdir -p "${WARP_CACHE_PATH}" "${XDG_CACHE_HOME}" "${TMPDIR}" "${MPLCONFIGDIR}" \
         "${PHYSCAL_DATA}/datasets" "${PHYSCAL_DATA}/checkpoints" \
         "${PHYSCAL_DATA}/runs/phase0" "${PHYSCAL_DATA}/logs" "${PHYSCAL_DATA}/manifests"

HOME_FREE_GB=$(df -BG /home | awk 'NR==2 {gsub("G","",$4); print $4}')
if [ "${HOME_FREE_GB}" -lt 20 ]; then
  echo "ABORT: /home free space (${HOME_FREE_GB} GB) is below 20 GB safety floor!" >&2
  exit 1
fi

case "${PHYSCAL_DATA}" in
  /data/*) ;;
  *)
    echo "ABORT: PHYSCAL_DATA (${PHYSCAL_DATA}) must resolve inside /data!" >&2
    exit 1
    ;;
esac

echo "[env_guard] OK | /home free=${HOME_FREE_GB}GB | PHYSCAL_DATA=${PHYSCAL_DATA}"
