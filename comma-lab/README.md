# Dashcam compression experiments

**Best local semantic codec · `semantic_v2_rdo` = 0.67789 on the public clip (193,411 bytes, printed `0.68`).** That is **4.82× better** than the best local HEVC control (`grid` CRF 26 = `3.26643`, 1,228,672 B) and **6.55× better** than the CPU baseline (`4.44069`, printed `4.44`). The semantic decoder under [`submissions/semantic_v1/`](submissions/semantic_v1/) is a self-contained, deterministic, pure-integer-entropy prototype evaluated in a clean decoder-only staging directory without `videos/`, `models/`, or precompiled `.so` files.

**Writeup & showcase:** [Technical report (`writeup/README.md`)](./writeup/README.md) · [Interactive report (`writeup/index.html`)](./writeup/index.html) · [Video script (`writeup/VIDEO_SCRIPT.md`)](./writeup/VIDEO_SCRIPT.md)

[Run instructions and job log](docs/runs.md) · [Semantic experiments](docs/semantic.md) · [Entry checklist](docs/rules.md) · [Saved measurements](results/)

## Semantic codec progression

One A100, DALI ground truth, seed 1234, batch 16, 600 pairs (`original_bytes = 37,545,489`). Lower scores are better. The official evaluator prints two decimals; scores below are reconstructed from eight-decimal distortions and exact ZIP byte counts.

| Run | ZIP bytes | SegNet dist | PoseNet dist | Rate term | Exact score | Inflate s | Eval total s |
|---|---:|---:|---:|---:|---:|---:|---:|
| [`semantic_v1`](results/semantic_v1_eval.json) | 195,569 | 0.00107103 | 0.04320513 | 0.13022 | 0.89463 | 30.42 | 52.72 |
| [`semantic_v2`](results/semantic_v2_eval.json) | 194,642 | 0.00107103 | 0.02485931 | 0.12960 | 0.73530 | 30.20 | 52.34 |
| [**`semantic_v2_rdo`**](results/semantic_v2_rdo_eval.json) | **193,411** | **0.00096963** | **0.02044306** | **0.12878** | **0.67789** | 32.48 | 59.23 |
| [`semantic_v3`](results/semantic_v3_eval.json) | 201,862 | 0.00096963 | 0.17784929 | 0.13441 | 1.56498 | 30.77 | 53.15 |

Exact `semantic_v2_rdo` score terms: `segnet_term = 0.096963` (14.30%), `posenet_term = 0.45214002` (66.70%), `rate_term = 0.12878445` (19.00%), `score_exact = 0.67788747`.

### `semantic_v2_rdo` byte breakdown

From [`results/semantic_v2_rdo_pack.json`](results/semantic_v2_rdo_pack.json) (`archive.zip` SHA-256 `92222ccc67c1e5a7129ccb24c1c81cfe5c8c9d090e070f79843f6e5fefe26576`, `payload.bin` SHA-256 `0e0895817603c46c13f0748c579d564fb515381c4f2e154d2a8b68e97e123d7c`):

| Component | Bytes | Share of ZIP |
|---|---:|---:|
| Semantic map stream (`maps`) | 170,717 | 88.27% |
| Even-frame pose weights (`even_weights`) | 10,580 | 5.47% |
| Per-pair pose codes (`pose_codes`) | 6,328 | 3.27% |
| Renderer weights (`renderer`) | 5,817 | 3.01% |
| Sections sum | 193,442 | — |
| Container header/framing overhead | +112 | — |
| Uncompressed `payload.bin` | 193,554 | — |
| ZIP deflate savings (`zip_overhead_bytes`) | −143 | — |
| **Final `archive.zip`** | **193,411** | **100.00%** |

### Clean-inflate verification (Slurm job `3767`)

[`results/semantic_winner_verify.json`](results/semantic_winner_verify.json) confirms `verification_passed: true` on `gpu-a240`:
- Clean staging directory contained only decoder sources (`__init__.py`, `codec/{*.py,map_coder.c}`, `inflate.py`, `inflate.sh`) — no `videos/`, no `models/`, no `tools/`, and no precompiled `libmap_coder.so`.
- Compiled `codec/libmap_coder.so` during `inflate.sh`; GPU inflate produced exact `3,662,409,600` raw RGB bytes (`raw_sha256 = 7716924225c5b3a63ba62d93c1b754b400f13028a5753d46df272a555780a4c2`) in `36.17 s` (`38.9152 s` wall).
- CPU-only map decode (`CUDA_VISIBLE_DEVICES=""`, `12.68 s`) matched GPU `decoded_maps_sha256` bit-for-bit (`84ccbe8b8583d57605a7fa2aad005234219b0c6749af8020b4e81e829408bb40`) and equaled the reference map array (`cpu_maps_array_equal_ref: true`).

### Gap vs. public leaderboard & open PRs

| Reference | ZIP bytes | Score | Comparison vs. `semantic_v2_rdo` |
|---|---:|---:|---|
| `#158` (leaderboard, 20 Dec 2026) | 113,426 | 0.088 | `semantic_v2_rdo` is **7.70×** higher score (`+79,985 B`) |
| PR `#160` (open PR, author-reported) | 96,386 | 0.0692 | `semantic_v2_rdo` is **9.80×** higher score (`+97,025 B`) |

## Historical HEVC/GOP controls

One A100, CUDA/DALI, seed 1234, batch 16, 600 pairs. The official HEVC baseline decoder produced all four scored videos below.

| Profile | ZIP bytes | SegNet | PoseNet | Score | Encode s | Unzip + inflate + score s |
|---|---:|---:|---:|---:|---:|---:|
| [GOP 16 replay](results/gop16.json) | 737,999 | 0.01050737 | 0.46976197 | 3.70954 | — | 48.46 |
| [Grid CRF 26](results/grid.json) | 1,228,672 | 0.00548628 | 0.36087921 | **3.26643** | 26.02 | 50.80 |
| [Grid CRF 28](results/grid28.json) | 821,703 | 0.00679581 | 0.46410623 | 3.38103 | 25.75 | 53.19 |
| [Grid CRF 30](results/grid30.json) | 603,389 | 0.00830288 | 0.43376699 | 3.31477 | 21.65 | 49.60 |

The CRF 26 profile spent 490,673 more bytes than GOP 16. Its segmentation and pose terms fell enough to improve the total by 0.44311 points (11.9%). The comparison changes multiple knobs. Among the three grid commands only CRF varies. CPU allocations and thread counts for the timing runs differed. Each score is a single observation.

The control uses upstream `baseline_fast` with 522 × 392 Lanczos scaling, ultrafast CRF 30, GOP 16 and no B frames. The grid profiles use 512 × 384 Lanczos scaling, slow x265, GOP 120, scene cuts off and up to three consecutive B frames. The name refers to the SegNet input size. Only encoder options changed. All four decodes yielded 1,200 RGB frames and 3,662,409,600 bytes. The [clean CPU replay](results/replay.json) matched the winning RGB SHA-256 after unpacking the review bundle without the input video or weights.

## What to use

- Run `python3 tools/audit.py` to check the recorded historical HEVC metrics with the standard library. Pass `--payload /path/to/archive.zip` to verify the exact recorded HEVC ZIP.
- Compact final deliverables for `semantic_v2_rdo` are staged at `/data/ngocnt/comma_v2_work/final/` and `/home/ngocnt/experiments/2026-12-20_comma-semantic/` (`archive.zip`, `submission-package.zip`, `SHA256SUMS`, `README.md`).
- A fresh [Slurm run](docs/runs.md) writes the HEVC control payload to `final/archive.zip` inside the run directory. The separate `final/control-review.zip` includes the upstream license, adapted compression script, original inflater, payload and score summary. The E04 ZIP is a label experiment only.
- Main remaining levers to close the gap vs. `#158`/`#160`: stronger learned spatial/temporal map context coder (`170,717 B` vs. `#160`'s `83,186 B` map stream) and PoseNet tail-outlier reduction (`posenet_term` is still 66.70% of `semantic_v2_rdo`'s score).

This lab was built with coding agents. It has no official score or upstream PR. Do **not** submit the `3.26643` HEVC control or uncertified agent-built code without human authorship/ownership and T4 runner certification. Review the [authorship and novelty requirements](docs/rules.md) before considering a submission. No input clips, neural weights, generated video archives or private machine logs are committed here.

