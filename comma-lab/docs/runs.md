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

## Semantic codec reproduction (`submissions/semantic_v1/`)

All semantic runs enforce deterministic math (`NVIDIA_TF32_OVERRIDE=0`, `allow_tf32 = False`, pure integer C99 probability math in `codec/map_coder.c`) and keep temp/scratch files under `/data/ngocnt/comma_v2_work/tmp/`.

### Environment and unit tests

```bash
source /home/ngocnt/experiments/2026-12-19_comma-lab/local.sh
export TMPDIR=/data/ngocnt/comma_v2_work/tmp
export NVIDIA_TF32_OVERRIDE=0
export PYTHONDONTWRITEBYTECODE=1

cd /data/ngocnt/comma_v2_work/vibe-coding-projects/comma-lab/submissions/semantic_v1
python3 -m unittest discover -s tests
```

### Slurm campaign scripts (`slurm/job1..job6`)

From `/data/ngocnt/comma_v2_work/vibe-coding-projects/comma-lab/`:

```bash
sbatch slurm/job1_map_bench.sh            # Exact integer map coder benchmark (top_down vs bottom_up)
sbatch slurm/job2_train_renderer.sh       # Train w32 renderer (completes); w48 timed out at 30m
sbatch slurm/job2b_w48.sh                 # Retry w48 renderer (timed out at 45m before QAT)
sbatch slurm/job3_train_pose_and_eval.sh  # Train semantic_v1 pose carrier, pack, eval
sbatch slurm/job4a_rdo_only.sh            # 2-pass exact-coder RDO map search on w32 renderer
sbatch slurm/job3b_pose_v2_eval.sh        # Train semantic_v2 pose carrier (code_proj), pack, eval
sbatch slurm/job4b_rdo_eval_fast.sh       # Stage-3 fine-tune guard + semantic_v2_rdo pose, pack, eval
sbatch slurm/job5_semantic_v3.sh          # semantic_v3 ablation (no code_proj), pack, eval
sbatch slurm/job6_verify_winner.sh        # Clean-inflate + CPU/GPU parity check on semantic_v2_rdo
```

(`slurm/job4_rdo_and_eval.sh` was an earlier combined draft superseded by `job4a_rdo_only.sh` + `job4b_rdo_eval_fast.sh`.)

### Direct CLI (`compress.sh` and `eval_submission.py`)

```bash
# End-to-end encode (set REPO, MAPS, POSE, OUT_DIR; override WIDTH/EVEN_HIDDEN/etc. as needed)
REPO=/path/to/comma_video_compression_challenge \
MAPS=/path/to/dali/maps.npy \
POSE=/path/to/dali/pose.npy \
OUT_DIR=/data/ngocnt/comma_v2_work/runs/manual_trial \
bash submissions/semantic_v1/compress.sh

# Isolated decoder-only evaluation (stages ONLY codec/{*.py,*.c,*.h}, inflate.py, inflate.sh)
python3 submissions/semantic_v1/tools/eval_submission.py \
  --repo /path/to/comma_video_compression_challenge \
  --archive /data/ngocnt/comma_v2_work/runs/semantic_v2_rdo/archive.zip \
  --out-dir /data/ngocnt/comma_v2_work/runs/manual_eval \
  --stage-dir /data/ngocnt/comma_v2_work/tmp/eval_stage \
  --name semantic_v2_rdo \
  --device cuda
```

## Semantic campaign Slurm job ledger (`3758`–`3767`)

Source: [`results/semantic_campaign_slurm_ledger.json`](../results/semantic_campaign_slurm_ledger.json) (`sacct`, 10 jobs, `12,334 s` total elapsed on node `gpu-a240`, partition `gpu`, account `lab`).

| Slurm ID | Job name | GPU / CPU / Mem | Start UTC | Elapsed (s) | State (Exit) | Result |
|---|---|---|---|---:|---|---|
| 3758 | `sem-mapbench` | `a100_3g.20gb`, 4c, 16G | 2026-12-20 04:54:28 | 00:01:04 (64) | COMPLETED (`0:0`) | Exact integer map coder: `top_down` `171,813 B` vs `bottom_up` `172,044 B` (`+231 B`). |
| 3759 | `sem-render` | `a100`, 6c, 24G | 2026-12-20 04:28:55 | 00:30:12 (1,812) | TIMEOUT (`0:0`) | `w32` renderer completed (`5,817 B`, `126,346` errors, `579.58 s`); timed out during `w48` step 800/2000. |
| 3760 | `sem-pose-eval` | `a100`, 6c, 24G | 2026-12-20 04:59:47 | 00:22:55 (1,375) | COMPLETED (`0:0`) | `semantic_v1` pose carrier + pack + eval: `195,569 B`, `0.89463`. |
| 3761 | `sem-rend-w48` | `a100_3g.20gb`, 6c, 20G | 2026-12-20 04:59:47 | 00:45:20 (2,720) | TIMEOUT (`0:0`) | `w48` renderer reached step 1800/2000 (`err=0.00088`) before hitting 45m limit. |
| 3762 | `sem-pose-v2` | `a100`, 6c, 24G | 2026-12-20 06:07:08 | 00:13:54 (834) | FAILED (`1:0`) | Failed on negative numpy stride passed to `torch.tensor` in `train_pose_carrier.py` line 386. |
| 3763 | `sem-rdo-maps` | `a100_3g.20gb`, 4c, 16G | 2026-12-20 06:07:28 | 00:14:36 (876) | COMPLETED (`0:0`) | 2-pass exact-coder RDO: `171,813 → 170,717 B` (`-1,096 B`), `126,346 → 114,381` errors (`lossy=0`). |
| 3764 | `sem-pose-v2` | `a100`, 6c, 24G | 2026-12-20 06:34:39 | 00:19:15 (1,155) | COMPLETED (`0:0`) | `semantic_v2` pose carrier + pack + eval: `194,642 B`, `0.73530`. |
| 3765 | `sem-v2-rdo` | `a100_3g.20gb`, 6c, 24G | 2026-12-20 06:34:39 | 00:35:22 (2,122) | COMPLETED (`0:0`) | Stage-3 fine-tune rejected (`121,506` vs `114,382`); `semantic_v2_rdo` scored **`0.67789`** (`193,411 B`). |
| 3766 | `sem-v3` | `a100`, 6c, 24G | 2026-12-20 07:12:43 | 00:21:58 (1,318) | COMPLETED (`0:0`) | `semantic_v3` ablation (`has_code_proj=false`): `201,862 B`, `1.56498` (rejected). |
| 3767 | `sem-verify-win` | `a100_2g.10gb`, 4c, 16G | 2026-12-20 07:36:24 | 00:00:58 (58) | COMPLETED (`0:0`) | Clean-inflate + CPU/GPU parity check passed on `semantic_v2_rdo` (`raw_sha256` & `maps_sha256` exact). |

