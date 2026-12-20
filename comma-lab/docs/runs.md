# Reproduce the lab

Use a Linux host with Python 3.12, Bash, Git LFS, uv, FFmpeg and FFprobe with libx265, zip and unzip. The benchmark uses Python's Linux memfd support and /proc to keep the 3.66 GB RGB file in memory. Use a separate trusted [challenge checkout](https://github.com/commaai/comma_video_compression_challenge#quickstart) with LFS model weights and the official public video. The runner expects a clean videos directory with only 0.mkv and an absolute REPO path. Check hashes against [the target manifest](../results/dali.json).

## Setup and launch

From a fresh challenge clone, prepare the pinned source and upstream CUDA dependency group. Use the upstream download instructions if the clip is absent. Keep shared datasets read-only.

```bash
git checkout 2c1e5b2cc22e94802a75e233250007b3477af8f3
git lfs pull
uv sync --group cu128
source .venv/bin/activate
export REPO="$PWD"
test -s videos/0.mkv
sha256sum videos/0.mkv models/{segnet,posenet}.safetensors
```

From this branch's comma-lab directory, with the environment still active, run the following. Adjust account and partition for your cluster. The Slurm script requests a full A100 because this path uses DALI hardware video decoding.

```bash
python3 tools/audit.py
bash -n run.sh
sbatch run.sh
# Monitor the assigned job, then open runs/<job-id>/run.log
squeue -u "$USER"
```

On a dedicated machine with the same GPU resources, use `bash run.sh runs/new-trial`. Run directories must be new. To replay a trusted saved GOP 16 ZIP, set `PRIOR_ZIP` to its absolute path before launching. Otherwise the script re-encodes it. Re-encoding can change MKV/ZIP metadata and hashes. Compare frame counts, decoded RGB and distortion terms too.

The combined script is a reproduction path. The recorded run used separate Slurm jobs listed below. In an existing GPU allocation you can run only the winning profile with the following commands.

```bash
export OMP_NUM_THREADS=6 MKL_NUM_THREADS=6 NVIDIA_TF32_OVERRIDE=0
python tools/benchmark.py --repo "$REPO" --profile grid --out runs/example/grid
export OMP_NUM_THREADS=4 MKL_NUM_THREADS=4
python tools/review.py --repo "$REPO" --dest runs/example/final runs/example/grid
```

The benchmark stages the upstream evaluator and baseline scripts, symlinks models and videos, checks frames with FFprobe, and records score components and SHA-256. Use a trusted checkout and local archives only. The original compression script uses a Bash login shell, so FFmpeg must also be on its PATH. The review script packages the best measured control and decodes its archive in a clean directory with frame_utils.py, the test list and Python package initialization. It checks all decoded bytes. Raw files are discarded after verification.

## Actual environment

The measured runs used an A100 PCIe 40 GB, driver 580.178.04, CUDA 12.8, Torch 2.11.0+cu128, torchvision 0.26.0+cu128, NumPy 2.5.5, DALI 1.52.0, PyAV 17.0.0, timm 1.0.22 and segmentation-models-pytorch 0.5.0. The FFmpeg build was n8.1.4-24-ge1b5b997de-20261215. Space was limited, so a separate local Python environment reused installed CUDA libraries read-only. The upstream uv command above is the standard setup path and may resolve different versions. The original CPU comparison used Torch 2.10.0+cpu.

## Job ledger

Elapsed times include process startup. The full-clip table reports subprocess times separately. Each GPU row used one full A100 with 22 GB host memory. The two CPU verification jobs each requested 16 GB.

| Slurm ID | Start UTC | Elapsed | Result |
|---|---|---|---|
| 3744 | Dec 19 18:10:56 | 1m02s | CPU setup failed on DALI import. Fixed the local NVIDIA namespace across package locations. |
| 3745 | Dec 19 18:12:25 | 11s | DALI video decoding failed with CUDA_ERROR_NO_DEVICE. Used a user-local NVDEC library matching driver 580.178.04. |
| 3746 | Dec 19 18:13:06 | 1m07s | PyAV + CUDA fallback and diagnostic probes. |
| 3747 | Dec 19 18:14:13 | 33s | DALI produced 600 maps and poses. Tested 32 pose pairs. |
| 3748 | Dec 19 18:16:04 | 16s | Half resolution, temporal scan, 13 tests. |
| 3749 | Dec 20 00:46:31 | 2m18s | Grid 26 encode and GOP 16 replay, six CPUs. |
| 3750 | Dec 20 00:48:49 | 15s | Loader comparison, parity, edits, 18 tests. |
| 3751 | Dec 20 00:49:10 | 1m15s | Frozen SegNet and renderer loss comparison. |
| 3752 | Dec 20 00:50:25 | 1m17s | Grid 30, four CPUs. |
| 3753 | Dec 20 00:51:42 | 51s | CPU package check and 22 tests passed. |
| 3754 | Dec 20 00:52:33 | 1m25s | Grid 28, four CPUs. |
| 3755 | Dec 20 00:53:59 | 38s | CPU replay of final selection and 22 tests passed. |

Ten local meta-harness loops independently checked that archived JSON matched the Slurm outputs and ran the offline audit. Their elapsed times cover verification only. The original job logs and binary outputs remain in the local experiment directory.

