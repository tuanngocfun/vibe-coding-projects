# Semantic Video Compression at 193 KB: From 3.27 HEVC to 0.678 on the comma Challenge

*How a 193 KB semantic codec preserved machine perception, why conventional compression struggled, and what prevented us from reaching the leaderboard frontier.*

> [!WARNING]
> **Disclosure & scope:** This is a **coding-agent-assisted research portfolio** with **no official leaderboard score** and **no upstream PR**. Nothing here is submitted upstream; under comma's AI policy, any submission requires full human re-authorship and review. All measurements come from the single public clip (`0.mkv`, 600 frame pairs) on **A100/MIG only**—**not** certified on the GitHub Actions `linux-nvidia-t4` runner. The `3.26643` HEVC control is intentionally not submitted.

```text
+-----------------------------------------------------------------------------+
| semantic_v2_rdo  ·  Public Clip 0.mkv (600 pairs / 1,200 frames, A100/MIG)  |
+-----------------------------------------------------------------------------+
| Reconstructed score : 0.67789  (evaluator prints 0.68)                      |
| Archive size        : 193,411 B  (194.12x vs 37,545,489 B original)         |
| Score breakdown     : PoseNet 0.45214 (66.70%) | Rate 0.12878 (19.00%)      |
|                       SegNet  0.09696 (14.30%) | Sum  0.67789 (100.00%)     |
| Score ratio         : 4.82x vs CRF 26 (3.26643) | 6.55x vs GOP 1 (4.44069)  |
| Clean verify 3767   : PASS  | GPU inflate 36.17 s (38.92 s wall, a100_2g)   |
| C99 map/raw parity  : PASS  | CPU 12.68 s == GPU map SHA (84ccbe8b8583...)  |
| External gap        : 7.70x vs #158 (0.088 board) | 9.80x vs PR #160 (0.069)|
+-----------------------------------------------------------------------------+
```

Quick links: [Interactive report (`index.html`)](./index.html) · [Figure generator (`make_figures.py`)](./make_figures.py) · [Video script (`VIDEO_SCRIPT.md`)](./VIDEO_SCRIPT.md) · [Saved JSON results](../results/) · [Decoder overview](../submissions/semantic_v1/README.md)

## 1. Semantic Coding Cuts Score by 4.82× Where Tuned HEVC Plateaus at 3.27

General-purpose video coding saturates quickly under the challenge objective. Across our x265 sweep (`gop16`, `grid28`, `grid30`, `grid`), varying CRF between 26 and 30 shifts archive size by more than 2× (`603,389 B` to `1,228,672 B`) while total score stays trapped in `[3.26643, 3.38103]`. Moving to a task-specific semantic codec drops both bitrate and downstream model distortion simultaneously: `semantic_v2_rdo` reaches **`0.67789`** at **`193,411 B`**, a **4.82×** score ratio (lower is better) and **6.35×** smaller archive than our best HEVC control (`grid`, CRF 26), and a **6.55×** score ratio versus the CPU `GOP 1` baseline (`4.44069`, printed `4.44`).

All GPU local runs used one A100 with DALI ground truth, `seed=1234`, `batch_size=16`, `NVIDIA_TF32_OVERRIDE=0`, and `original_bytes = 37,545,489`. Every row satisfies `100*seg + sqrt(10*pose) + 25*(bytes/37545489)`.

| Run | Profile / Note | ZIP bytes | SegNet dist (`×100`) | PoseNet dist (`√10p`) | Rate term | Reconstructed score\* |
|---|---|---:|---:|---:|---:|---:|
| [`GOP 1`](../results/gop1_cpu.json) | Upstream CPU baseline (1,200 I-frames) | 2,248,688 | 0.00947028 (`0.94703`) | 0.39854303 (`1.99635`) | 1.49731 | 4.44069 |
| [`gop16`](../results/gop16.json) | x265 ultrafast, CRF 30, 522×392 | 737,999 | 0.01050737 (`1.05074`) | 0.46976197 (`2.16740`) | 0.49140 | 3.70954 |
| [`grid28`](../results/grid28.json) | x265 slow, CRF 28, GOP 120, 512×384 | 821,703 | 0.00679581 (`0.67958`) | 0.46410623 (`2.15431`) | 0.54714 | 3.38103 |
| [`grid30`](../results/grid30.json) | x265 slow, CRF 30, GOP 120, 512×384 | 603,389 | 0.00830288 (`0.83029`) | 0.43376699 (`2.08271`) | 0.40177 | 3.31477 |
| [`grid`](../results/grid.json) | x265 slow, CRF 26, GOP 120, 512×384 | 1,228,672 | 0.00548628 (`0.54863`) | 0.36087921 (`1.89968`) | 0.81812 | 3.26643 |
| [`semantic_v1`](../results/semantic_v1_eval.json) | `w32` + C coder + pose v1 (`d=18, 8b`) | 195,569 | 0.00107103 (`0.10710`) | 0.04320513 (`0.65731`) | 0.13022 | 0.89463 |
| [`semantic_v2`](../results/semantic_v2_eval.json) | + pose v2 (`code_proj, d=8, 12b`) | 194,642 | 0.00107103 (`0.10710`) | 0.02485931 (`0.49859`) | 0.12960 | 0.73530 |
| [`semantic_v2_rdo_frozen_pose`](../results/semantic_v2_rdo_frozen_pose_eval.json) | Ablation: RDO maps + frozen `v2` pose (Job `3770`, `a100_3g.20gb`) | 193,543 | 0.00096963 (`0.09696`) | 0.02903116 (`0.53881`) | 0.12887 | 0.76464 |
| [**`semantic_v2_rdo`**](../results/semantic_v2_rdo_eval.json) | **+ 2-pass exact-cost RDO maps & retrained pose** | **193,411** | **0.00096963 (`0.09696`)** | **0.02044306 (`0.45214`)** | **0.12878** | **0.67789** |
| [`semantic_v3`](../results/semantic_v3_eval.json) | Multi-knob ablation (`code_proj=False, d=18`, etc.) | 201,862 | 0.00096963 (`0.09696`) | 0.17784929 (`1.33360`) | 0.13441 | 1.56498 |

*\*Reconstructed score = computed from the evaluator's 8-decimal SegNet/PoseNet distortion outputs plus the exact ZIP byte rate term. The official CLI prints rounded two-decimal totals (`0.68`, `4.44`).*

*External references (not reproduced locally; reported for scale only):*

| Reference | Status | ZIP bytes | Reported score |
|---|---|---:|---:|
| `#158` | Public leaderboard (board displays `0.088`; PR reports `0.0883`) | 113,426 | 0.0883 |
| PR `#160` | Open PR, author-reported; ZIP inspected locally as bytes only | 96,386 | 0.0692 |

Arithmetic check on `gop16`: `0.01050737 × 100 = 1.05074`, which sums cleanly with `2.16740 + 0.49140 = 3.70954`. The PyAV and DALI loaders disagreed on `20,672 / 117,964,800` labels ([`loaders.json`](../results/loaders.json)); all semantic runs standardize on DALI ([`dali.json`](../results/dali.json)).

![Score progression from HEVC controls to semantic_v2_rdo and external references](./assets/fig01_score_progression.png)

## 2. The Metric Taxes 1.27 Bytes per SegNet Flip—and 66.7% of Our Score Is Pose

The official evaluation formula scores 600 frame pairs (`117,964,800` SegNet pixels total) against `original_bytes = 37,545,489`:

$$\text{score} = 100 \cdot \text{segnet\_dist} + \sqrt{10 \cdot \text{posenet\_dist}} + 25 \cdot \frac{\text{zip\_bytes}}{37{,}545{,}489}$$

Holding PoseNet fixed, one SegNet pixel flip costs $100 / 117{,}964{,}800$ score units. Equating that to the rate term yields the exact marginal exchange rate:

$$\lambda = \frac{100 / 117{,}964{,}800}{25 / 37{,}545{,}489} = \mathbf{1.2731\text{ B/flip}} \;(\mathbf{10.1849\text{ bits/flip}})$$

That exchange rate explains why dropping pixels blindly loses. More importantly, comparing our **byte budget** against our **score budget** reveals a stark inversion in `semantic_v2_rdo`:

- **Maps** consume **88.27%** of ZIP bytes (`170,717 B`), yet **SegNet** accounts for only **14.30%** of the score (`0.09696`).
- **Pose carrier** (`even_weights` + `pose_codes`) consumes **8.74%** of ZIP bytes (`16,908 B`), yet **PoseNet** drives **66.70%** of the score (`0.45214`) because of the square-root penalty.
- **Renderer** consumes **3.01%** of ZIP bytes (`5,817 B`).

```text
+-----------------------------------------------------------------------------+
| SMVC v1 Container Byte Layout  (semantic_v2_rdo_pack.json)                  |
+-----------------------------------------------------------------------------+
| maps          : 170,717 B  (88.27% of ZIP)   [pure-int C99 range stream]    |
| even_weights  :  10,580 B  ( 5.47% of ZIP)   [8-bit LZMA EvenFrameGen]      |
| pose_codes    :   6,328 B  ( 3.27% of ZIP)   [12-bit quantized codes]       |
| renderer      :   5,817 B  ( 3.01% of ZIP)   [8-bit LZMA w32 convnet]       |
+-----------------------------------------------------------------------------+
| Sections sum  : 193,442 B                                                   |
| SMVC header   : +   112 B  (10 B hdr + 4x16 B rec + 34 B names + 4 B CRC)   |
| payload.bin   : 193,554 B                                                   |
| ZIP deflate   : -   143 B                                                   |
| archive.zip   : 193,411 B  (100.00%)                                        |
+-----------------------------------------------------------------------------+
```

![Byte budget vs score budget inversion in semantic_v2_rdo](./assets/fig02_byte_vs_score_budget.png)

## 3. A Self-Contained 193 KB Codec: Pure-Integer Maps, 5.8 KB Renderer, Warped Even Frames

The decoder under [`submissions/semantic_v1/`](../submissions/semantic_v1/README.md) is completely self-contained. At inflate time it unpacks `payload.bin` from `archive.zip` and never reads `videos/`, `models/`, or `tools/`. No precompiled `.so` ships in the staging directory; `codec/map_coder.c` compiles cleanly to `libmap_coder.so` during evaluation.

Four components execute in sequence:

1. **Map decoder (`codec/map_coder.c`):** Pure-integer C99 (zero `float`, `double`, or `<math.h>`), 7 causal spatial-temporal probability tables (~7.3 MB L3-friendly state), 16-bit CDF (`TOTAL = 65536`), and a 64-bit carry-safe LZMA-style range coder. Guarantees bit-exact probability parity across encoder, decoder, bit-cost estimator, and every CPU execution environment.
2. **Odd-frame renderer (`codec/renderer.py`):** Decodes 5-class `(384, 512)` semantic maps plus 4 zero-byte analytic coordinate planes through a `5,817 B` quantized ConvNet (`w32`) to synthesize odd frames (scored by SegNet and used as anchors for PoseNet).
3. **Even-frame pose carrier (`codec/even_frames.py`):** Predicts each even frame by applying an affine warp, 12 zero-byte analytic 2D spatial basis planes, and a tiny FiLM-conditioned ConvNet residual to the odd frame, driven by a compact per-pair pose code (`code_dim=8`, 12-bit quantized).
4. **Exact 2×2 bilinear dithering (`codec/dither.py`):** The evaluator resizes `(874, 1164)` RGB frames down to `(384, 512)` with `F.interpolate(..., mode="bilinear", align_corners=False)`. Each output pixel depends on a **strictly disjoint** `2×2` input block, leaving 106 dead rows and 140 dead columns. Using an exact modular-inverse LUT along `x` (`wx = p / 256`, odd `p`) plus a 3-rung lattice fallback near `0`/`255`, our `uint8` dithering achieves **57.8× lower mean error** (`0.00400` vs `0.23124` in 18 sampled frames) than naive `uint8` rounding while preserving exact determinism.

![Self-contained semantic codec architecture diagram](./assets/fig03_codec_architecture.png)

## 4. What the Decoder Actually Sees

Visualizing the decoded RGB outputs side-by-side clarifies why a 193 KB semantic stream beats a 1.23 MB HEVC encode on SegNet and almost all PoseNet pairs—and exposes the exact frame where semantic synthesis fails. Frame indexing follows the evaluator strictly: **0-based `pair i` uses raw frames `(even = 2i, odd = 2i+1)`, and SegNet evaluates `odd = 2i+1`**.

| Frame / Pair | Original `0.mkv` (`37,545,489 B`) | HEVC CRF 26 (`1,228,672 B`, `3.26643`) | `semantic_v2_rdo` (`193,411 B`, `0.67789`) |
|---|---|---|---|
| **Map `#317`** (even `634`, odd `635` SegNet target) | Reference | `1,160` SegNet err / `0.5973` pose MSE | `178` SegNet err / `0.00056` pose MSE |
| **Worst SegNet map `#522`** (even `1044`, odd `1045`) | Reference | `3,020` SegNet err / `0.8948` pose MSE | `1,797` SegNet err / `0.00070` pose MSE |
| **Worst PoseNet pair `#523`** (even `1046` + odd `1047`) | Reference | `1,640` SegNet err / **`1.0474`** pose MSE | `271` SegNet err / **`2.6537`** pose MSE |

On representative map `#317`, `semantic_v2_rdo` cuts SegNet errors by **6.5×** and PoseNet MSE by **>1,000×** while using **6.35× fewer bytes**. Even on its worst SegNet frame (`#522`), it still beats HEVC on both metrics. Pair **`#523`** is the reversal: the semantic decoder keeps SegNet sharp (`271` vs `1,640` errors), yet **loses PoseNet to HEVC by `2.53×`** (`2.6537` vs `1.0474` MSE). Because PoseNet scores frame-to-frame motion between synthetic odd and even frames under a square-root penalty, a single poorly conditioned pair erases hundreds of clean predictions.

![Three-way visual comparison of Original 0.mkv, HEVC CRF 26, and semantic_v2_rdo](./assets/fig11_original_vs_hevc_vs_semantic.jpg)

## 5. Where Every Score Improvement Came From

To separate the contribution of RDO map edits from pose-carrier retraining, we ran a controlled follow-up ablation (**Slurm Job `3770`**, `sem-rdo-fp`, `a100_3g.20gb`, `64 s`) that swaps the RDO maps onto the **frozen `semantic_v2` pose carrier** without retraining (`193,543 B`, [`semantic_v2_rdo_frozen_pose_pack.json`](../results/semantic_v2_rdo_frozen_pose_pack.json), [`semantic_v2_rdo_frozen_pose_eval.json`](../results/semantic_v2_rdo_frozen_pose_eval.json)).

| Transition | `Δ SegNet` | `Δ PoseNet` | `Δ Rate` | `Δ Total` | Pose share of `Δ` |
|---|---:|---:|---:|---:|---:|
| `CRF 26` → `semantic_v1` | −0.44153 | −1.24238 | −0.68790 | −2.37180 | 52.4% |
| `semantic_v1` → `semantic_v2` | +0.00000 | −0.15871 | −0.00062 | −0.15933 | 99.6% |
| `semantic_v2` → `v2_rdo_frozen_pose` *(Job `3770`)* | **−0.01014** | **+0.04021** | **−0.00073** | **+0.02934** | regression |
| `v2_rdo_frozen_pose` → `semantic_v2_rdo` *(retrained pose)* | +0.00000 | **−0.08667** | −0.00009 | **−0.08675** | 99.9% |
| **Net `semantic_v2` → `semantic_v2_rdo`** | **−0.01014** | **−0.04645** | **−0.00082** | **−0.05741** | **80.9%** |

The ablation overturns the naive reading of `semantic_v2_rdo`: **swapping RDO maps onto the frozen `v2` pose carrier actually worsened the total score by `+0.02934` (`0.73530 → 0.76464`)**. SegNet improved (`−0.01014`) and Rate dipped (`−0.00073`), but the frozen pose weights were no longer aligned with the altered odd-frame renders, pushing PoseNet up by **`+0.04021`**. Retraining the pose carrier on the RDO maps drove the full **`−0.08675`** recovery down to `0.67789`, making **PoseNet `80.9%`** of the net `v2 → v2_rdo` gain.

![Score transition waterfall and zero-byte counterfactual ceilings](./assets/fig12_score_waterfall_and_limits.png)

## 6. 88% of Map Entropy Sits on 2.2% of Pixels—and Real Integer Coding Reversed Our Scan Hypothesis

Diagnostic analysis of the 600 DALI maps shows how sharply entropy concentrates along semantic edges. Keeping the two estimators strictly separate matters because proxies misled us once already:

- On the **`2.16%`** four-neighbor class boundary pixels (`2,551,338 / 117,964,800 px`), the **`E02` ideal log-loss proxy** ([`E02-E05.json`](../results/E02-E05.json)) attributes **`88.20%`** of estimated bits (`1,679,228` bits).
- The **actual C99 integer coder** (`bit_cost_map.npy`, `1,374,291.01` total bits) attributes **`87.54%`** of bits (`1,203,115.83` bits) to those same `2.16%` boundary pixels—a `−0.65 pp` gap relative to the ideal proxy.
- The **horizon band** (`y = 120..239`, ~31% of frame height) carries **`78.50%`** of total C99 bit cost.
- In the exact integer coder ([`semantic_v1_map_bench.json`](../results/semantic_v1_map_bench.json)), **`301,311` pixels** (`0.26%`) costing `>1 bit` generate **`67.75%`** of bits; **`116,216` pixels** (`0.10%`) costing `>3 bits` generate **`44.56%`**.

That concentration motivated `E05`: because the sky/road structure simplifies toward the bottom, a float log-loss proxy predicted **`bottom_up`** would save **`5,499 B`** (`3,099.96` vs `3,173.28` ideal bits/map). When implemented in the real integer C99 coder (**Job `3758`**), the result **reversed**:

| Mode (Job `3758`, exact C99 coder) | Bytes | Bytes/frame | bpp | Encode s | Decode s |
|---|---:|---:|---:|---:|---:|
| **`top_down` (winner)** | **171,813** | 286.355 | 0.011652 | 11.75 | 12.60 |
| `bottom_up` | 172,044 | 286.740 | 0.011667 | 11.92 | 12.40 |
| Delta (`bottom_up − top_down`) | **+231 B** | +0.385 | +0.000016 | — | — |

Both directions round-tripped bit-exact. The exact coder's per-pixel bit-cost estimator tracked the true bitstream at `171,786.375 B` (**`−26.625 B`** diff, 0.015%), validating it as a reliable objective for RDO search.

![Spatial distribution of semantic map bit cost](./assets/fig04_bit_cost_spatial_map.jpg)

![Exact integer map coder diagnostics and scan-direction reversal](./assets/fig05_map_coder_diagnostics.png)

## 7. Exact-Cost RDO Saves 1,096 Bytes and Removes 11,965 SegNet Errors Simultaneously

Using the exact integer coder's bit-cost oracle (`bit_threshold=3.0`, `max_candidates_per_frame=128`, `min_spacing=48`), we ran a 2-pass coordinate search (**Job `3763`**, `868.38 s`, [`semantic_v2_rdo_maps.json`](../results/semantic_v2_rdo_maps.json)) evaluating `76,800` candidate flips per pass against the frozen `w32` renderer and ground-truth DALI labels.

Each pass splits candidates into two phases:
- **Phase 1 (zero-distortion / error-fixing):** flips that save bits *and* leave frozen SegNet right (or fix an existing renderer error).
- **Phase 2 (lossy rate-distortion):** flips that save bits at the cost of extra SegNet errors, accepted only if `delta_partial_score < 0`.

| Pass | Phase 1 accepted | `Δ bytes` | `Δ SegNet err` | Phase 2 tested | Phase 2 `Δ partial` | Accepted? |
|---|---:|---:|---:|---:|---:|---|
| 1 | 6,898 | −528 B | −7,865 | 62 (`−4 B`, `+52 err`) | `+4.14e-5` | No |
| 2 | 5,987 | −568 B | −4,100 | 93 (`−13 B`, `+83 err`) | `+6.17e-5` | No |
| **Total** | **12,885** | **−1,096 B** | **−11,965** | **0 lossy** | — | — |

**100% of accepted edits (`12,885`, modifying `12,853` unique pixels, `64.8%` in the horizon band) came from Phase 1**, while Phase 2 was rejected in both passes because the byte savings never cleared the `1.2731 B/flip` threshold. Map bytes fell `171,813 → 170,717 B`, and partial score improved by **`−0.01087264`**.

*Evaluation-stage error count note:* The in-loop RDO script ([`semantic_v2_rdo_maps.json`](../results/semantic_v2_rdo_maps.json)) reports **`114,381`** SegNet errors (`segnet_dist = 0.00096962`). The full `inflate.py` round-trip evaluations ([`semantic_v2_rdo_rend_compare.json`](../results/semantic_v2_rdo_rend_compare.json) and [`semantic_v2_rdo_eval.json`](../results/semantic_v2_rdo_eval.json)) report **`114,382`** SegNet errors (`segnet_dist = 0.00096963`). Both measurements are preserved as logged by their respective stages without asserting an untested root cause for the 1-pixel difference.

![Two-pass exact-cost RDO trajectory](./assets/fig06_rdo_two_pass_trajectory.png)

## 8. A 5,817-Byte Convolutional Renderer Beats Frozen SegNet to 0.00097 Distortion

The `w32` renderer ([`semantic_v1_renderer_w32.json`](../results/semantic_v1_renderer_w32.json)) uses width 32, three depthwise-separable dilated residual blocks (`dilations=[1, 2, 4]`), 4 zero-byte coordinate planes, **`6,467` parameters**, and per-tensor symmetric 8-bit quantization packed with LZMA preset 9 (**`5,817 B`** total). Training runs 720 CE steps, 1,080 clipped-margin steps, and 400 QAT steps (`579.58 s` total).

- **Pre-RDO (`semantic_v1`/`v2`):** `126,346` errors across 600 maps (`mean = 210.6/map`, `min = 116`, `max = 1,822`, `segnet_dist = 0.00107105`).
- **Post-RDO (`semantic_v2_rdo`, full `inflate.py` eval):** `114,382` errors (`mean = 190.6/map`, `max = 1,797`, `segnet_dist = 0.00096963`).

Two tempting upgrades failed:
1. **Stage-3 fine-tuning on RDO maps** ([`semantic_v2_rdo_rend_compare.json`](../results/semantic_v2_rdo_rend_compare.json)): errors jumped from `114,382` (`partial = 0.10084`) to **`121,506`** (`partial = 0.10688`) at the same `5,817 B`, so the automated rollback guard kept the original `w32` weights.
2. **Wider `w48` renderer:** timed out twice—Job `3759` at 30 min (step 800/2000) and Job `3761` at 45 min (step 1800/2000, `err=0.00088` before QAT).

![w32 renderer qualitative output and per-map error distribution](./assets/fig07_renderer_visual_and_errors.jpg)

## 9. PoseNet Tail Outliers Dominate 66.7% of the Score—and Broke semantic_v3

Median PoseNet distortion in `semantic_v2_rdo` is tiny (`p50 = 0.00053`, [`semantic_v2_rdo_pose.json`](../results/semantic_v2_rdo_pose.json)), yet the mean MSE is **`0.02044`** (`38.6×` higher than the median). The distribution is severely heavy-tailed: `p90 = 0.0169`, `p99 = 0.3474`, and `max = 2.6537`. A single pair (**`#523`**) contributes **21.6%** of total squared error; the **top 10 pairs** contribute **56.4%**, and the **top 50 pairs** contribute **94.2%**. *(Footnote: in-loop pose eval reports `0.02044313` vs `0.02044306` in `evaluate.sh`, a `7e-8` delta.)*

| Run | `has_code_proj` | `code_dim` / `bits` | Pose bytes | Pre-polish MSE | Final MSE | `p50` | `p99` | `max` |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| [`semantic_v1`](../results/semantic_v1_pose.json) | — | `18` / `8` | 17,896 | — | 0.04321 | — | — | — |
| [`semantic_v2`](../results/semantic_v2_pose.json) | `true` | `8` / `12` | 17,040 | 0.02746 | 0.02486 | 0.00049 | 0.63708 | 2.37756 |
| [**`semantic_v2_rdo`**](../results/semantic_v2_rdo_pose.json) | `true` | `8` / `12` | **16,908** | 0.02362 | **0.02044** | 0.00053 | **0.34741** | **2.65371** |
| [`semantic_v3`](../results/semantic_v3_pose.json) | `false` | `18` / `12` | 25,306 | 0.21665 | 0.17785 | 0.00052 | 3.36048 | 12.83540 |

Per-pair outlier polishing (top 128 pairs, 400 iters) reduced MSE by `9.5%` in `semantic_v2` and `13.5%` in `semantic_v2_rdo`.

**`semantic_v3` was a coupled multi-knob regression, not an isolated `code_proj` test.** Compared to `semantic_v2_rdo` ([`slurm/job4b_rdo_eval_fast.sh`](../slurm/job4b_rdo_eval_fast.sh) vs [`slurm/job5_semantic_v3.sh`](../slurm/job5_semantic_v3.sh) and [`semantic_v3_pose.json`](../results/semantic_v3_pose.json)), `semantic_v3` changed **all** of these parameters simultaneously:

- `code_proj`: `True → False`
- `code_dim`: `8 → 18` (`num_params`: `11,557 → 12,675`)
- `stage1_steps`: `1500 → 1000`
- `stage1_joint_steps`: unset → `800`
- `stage2_iters`: `180 → 200` (with `--stage2-lr-code 0.03`)
- `polish_iters`: `400 → 300` (`polish_top=128`)
- `polish2`: none → `polish2_top=32`, `polish2_iters=600`
- `scale_mult`: unset → `3.0`

Across that coupled bundle, PoseNet MSE rose **8.7×** (`0.02044 → 0.17785`), pose bytes expanded (`16,908 → 25,306 B`), and total score rose to **`1.56498`**. That regression is strictly an **observed association** across the entire bundle—an isolated single-knob `code_proj` ablation has **not** been run yet.

![PoseNet heavy-tail outlier distribution](./assets/fig08_posenet_tail_outliers.png)

![Pose carrier optimization trajectory and polish gains](./assets/fig09_pose_trajectory_and_polish.png)

## 10. How Close Can This Architecture Get?

Before investing more engineering in outlier patching, we computed **zero-byte PoseNet counterfactuals** on `semantic_v2_rdo` (setting the worst `k` pairs' PoseNet MSE to exactly `0` at zero extra bitrate, from [`writeup/data/plot_cache.json`](./data/plot_cache.json)):

| Worst `k` pairs zeroed (0 extra bytes) | PoseNet MSE | SegNet term | PoseNet term (`√10p`) | Rate term | Counterfactual score |
|---:|---:|---:|---:|---:|---:|
| `0` *(actual `semantic_v2_rdo`)* | 0.020443 | 0.09696 | 0.45214 | 0.12878 | **0.67789** |
| `1` *(`#523` only)* | 0.016020 | 0.09696 | 0.40025 | 0.12878 | 0.62600 |
| `10` | 0.008923 | 0.09696 | 0.29871 | 0.12878 | 0.52445 |
| `50` | 0.001176 | 0.09696 | 0.10846 | 0.12878 | 0.33421 |
| `600` *(perfect PoseNet)* | **0.000000** | 0.09696 | **0.00000** | 0.12878 | **0.22575** |

Two hard limits stand out:
1. **`sqrt(10 × mean_pose)` concavity blunts outlier-only patching.** Zeroing the single worst pair (`#523`, 21.6% of MSE) drops the score by only `0.05189` (`0.67789 → 0.62600`). Even zeroing the top 10 pairs (56.4% of MSE) still leaves **`0.52445`**. Every remaining order of magnitude in PoseNet MSE requires fixing progressively larger slices of the tail.
2. **A `0.22575` architectural floor.** Even with **zero PoseNet error across all 600 pairs** and zero added bytes, `SegNet (0.09696) + Rate (0.12878) = 0.22575`—still **`2.56×` above `#158` (`0.0883`)**. Reaching the leaderboard frontier therefore requires **both** a much smaller map stream and a much tighter PoseNet carrier.

Explore custom bitrate and distortion scenarios with the interactive **What-If Score Calculator** in [`index.html`](./index.html).

## 11. The Dead-Lanes Graveyard: Eight Ideas That Measured Worse

Keeping failed branches visible prevents repeating dead work:

| # | Idea | Primary evidence | Outcome & reason rejected |
|---|---|---|---|
| 1 | Tuned x265 HEVC sweep | [`gop16`](../results/gop16.json), [`grid*`](../results/grid.json) | Plateaued at `3.26643` (`1,228,672 B`); 4.82× worse score ratio than semantic |
| 2 | `E04` half-res + MLP | [`E04.json`](../results/E04.json) | `412,461` errors (`687.4/map`), `237,219 B` label-only ZIP |
| 3 | `E02/E03` flicker edits | [`edits.json`](../results/edits.json), [`render.json`](../results/render.json) | Simultaneous edits hit `1,476.5 err/map`; guarded saved only `256 B` |
| 4 | `E05` bottom-up scan | [`semantic_v1_map_bench.json`](../results/semantic_v1_map_bench.json) | Float proxy promised `−5,499 B`; C coder was **`+231 B` worse** |
| 5 | Phase-2 lossy RDO | [`semantic_v2_rdo_maps.json`](../results/semantic_v2_rdo_maps.json) | Rejected both passes (`+4.14e-5`, `+6.17e-5` partial score) |
| 6 | Post-RDO `w32` fine-tune | [`semantic_v2_rdo_rend_compare.json`](../results/semantic_v2_rdo_rend_compare.json) | Regressed `114,382 → 121,506` errors; rolled back |
| 7 | `w48` renderer / Job `3762` | [`semantic_campaign_slurm_ledger.json`](../results/semantic_campaign_slurm_ledger.json) | `w48` timed out (30m/45m); `3762` crashed on negative NumPy stride |
| 8 | `E06` tile blend & `semantic_v3` | [`E06.json`](../results/E06.json), [`semantic_v3_eval.json`](../results/semantic_v3_eval.json) | `E06` MSE `7.301` (`+8.54` score); `v3` multi-knob bundle hit `1.56498` |

**Slurm compute ledger:** The main campaign ledger (**Jobs `3758–3767`**) ran `10` jobs on `gpu-a240` totaling **`12,334 s`** (3h 25m 34s) across full `a100` (`3759`, `3760`, `3762`, `3764`, `3766`), `a100_3g.20gb` MIG (`3758`, `3761`, `3763`, `3765`), and `a100_2g.10gb` MIG (`3767`): **7 COMPLETED**, **2 TIMEOUT** (`3759`, `3761`), **1 FAILED** (`3762`, fixed by copying contiguous tensor before retry `3764`). Follow-up **Job `3770`** (`sem-rdo-fp`, `a100_3g.20gb`, `64 s`) ran the frozen-pose ablation, and follow-up jobs `3769`/`3771` extracted visualization caches. Full main-campaign timestamps sit in [`semantic_campaign_slurm_ledger.json`](../results/semantic_campaign_slurm_ledger.json).

![Dead lanes summary and Slurm campaign timeline](./assets/fig10_dead_lanes_and_slurm_timeline.png)

## 12. Clean-Room Verification, Reproducibility & Honest Gap to 0.088

Slurm **Job `3767`** ([`semantic_winner_verify.json`](../results/semantic_winner_verify.json)) verified `semantic_v2_rdo` from an isolated decoder-only staging directory containing only `__init__.py`, `codec/{*.py,map_coder.c}`, `inflate.py`, and `inflate.sh`—no `videos/`, no `models/`, no `tools/`, and no precompiled `libmap_coder.so`.

**Parity scope:** `libmap_coder.so` is **pure C99 CPU code in both execution environments** (even when `inflate.sh` runs the neural renderers on CUDA). The verification therefore establishes two distinct properties:
1. **CPU-vs-GPU-run map parity:** standalone CPU-only map decoding (`CUDA_VISIBLE_DEVICES=""`, `12.68 s`) yields the exact same `decoded_maps_sha256` as the CUDA `inflate.sh` run and equals the reference NumPy array (`cpu_maps_array_equal_ref: true`).
2. **Cross-MIG full-output parity:** the full 3.66 GB `raw_sha256` matches bit-for-bit across `a100_3g.20gb` (Job `3765`, [`semantic_v2_rdo_eval.json`](../results/semantic_v2_rdo_eval.json)) and `a100_2g.10gb` (Job `3767`, [`semantic_winner_verify.json`](../results/semantic_winner_verify.json)).

```text
+-----------------------------------------------------------------------------+
| Job 3767 Clean-Room Verification Manifest  (gpu-a240, a100_2g.10gb)         |
+-----------------------------------------------------------------------------+
| Archive members     : ["payload.bin"]   (193,411 B, match=true)             |
| Forbidden dirs      : none              (no_forbidden_dirs=true)            |
| Precompiled .so     : none              (compiled during inflate.sh=true)   |
| GPU inflate         : 36.17 s (38.9152 s wall) | 3,662,409,600 raw B        |
| CPU map decode      : 12.6755 s (CUDA_VISIBLE_DEVICES="")                   |
| Map/raw SHA parity  : true (CPU == GPU-run == ref; Job 3765 == Job 3767)    |
+-----------------------------------------------------------------------------+
```

<details>
<summary>Full SHA-256 verification hashes (Job 3767)</summary>

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| `archive.zip` | 193,411 | `92222ccc67c1e5a7129ccb24c1c81cfe5c8c9d090e070f79843f6e5fefe26576` |
| `payload.bin` | 193,554 | `0e0895817603c46c13f0748c579d564fb515381c4f2e154d2a8b68e97e123d7c` |
| `raw_rgb` (`0.raw`, Jobs `3765` & `3767`) | 3,662,409,600 | `7716924225c5b3a63ba62d93c1b754b400f13028a5753d46df272a555780a4c2` |
| `decoded_maps` (GPU-run = CPU = ref) | 117,964,800 | `84ccbe8b8583d57605a7fa2aad005234219b0c6749af8020b4e81e829408bb40` |

</details>

### Reproduction commands

> [!CAUTION]
> The archived scripts under `slurm/*.sh` are provenance records from our cluster environment: they contain machine-local paths and `rm -rf "$OUT"` resets before writing outputs. Inspect and override paths before submitting on any other cluster. Note that follow-up ablation **Job `3770`** (`sem-rdo-fp`) was submitted outside the original `job1`–`job6` sequence.

**Portable direct CLI commands** (run from `comma-lab/` with `REPO` pointing at `commaai/comma_video_compression_challenge` commit `2c1e5b2`, `OUT_DIR` pointing at a scratch directory, and DALI inputs ready):

```bash
# 1. Unit tests (pure decoder + RDO helpers)
python3 -m unittest discover -s submissions/semantic_v1/tests

# 2. Isolated decoder-only evaluation of a packed archive.zip
python3 submissions/semantic_v1/tools/eval_submission.py \
  --repo "$REPO" --archive "$OUT_DIR/archive.zip" \
  --out-dir "$OUT_DIR/eval" --stage-dir "$OUT_DIR/stage" \
  --name semantic_v2_rdo --device cuda

# 3. Regenerate figures from the committed plot cache (no raw video required)
python3 writeup/make_figures.py --results results --cache writeup/data/plot_cache.json \
  --out writeup/assets

# 4. Regenerate figures including raster panels (fig04/fig06/fig07/fig11)
python3 writeup/make_figures.py --results results --cache writeup/data/plot_cache.json \
  --frames-dir "$FRAMES_DIR" --out writeup/assets
```

**Archived Slurm pipeline chaining** (after editing local paths in `slurm/*.sh`):

```bash
J1=$(sbatch --parsable slurm/job1_map_bench.sh)
J2=$(sbatch --parsable slurm/job2_train_renderer.sh)
J4A=$(sbatch --parsable --dependency=afterok:${J1}:${J2} slurm/job4a_rdo_only.sh)
J4B=$(sbatch --parsable --dependency=afterok:${J4A} slurm/job4b_rdo_eval_fast.sh)
sbatch --dependency=afterok:${J4B} slurm/job6_verify_winner.sh
```

### Honest gap to 0.088 and credits

Despite reaching a `4.82×` score ratio versus tuned HEVC, `semantic_v2_rdo` remains **`7.70×` behind `#158`** (`0.088` board; `7.68×` vs `0.0883` PR) and **`9.80×` behind open PR `#160`** (`0.0692`). Two bottlenecks explain the entire gap:

1. **Map stream size:** our `170,717 B` map stream alone is **1.77× larger than PR `#160`'s entire `96,386 B` archive** (and `2.05×` larger than its `83,186 B` map section).
2. **PoseNet tail outliers:** our `0.45214` pose term alone is **5.12× higher than `#158`'s entire `0.0883` score**.

## 13. Lessons Carried Into the Next Codec

1. **Measure the real integer coder, not entropy proxies.** `E05`'s float log-loss proxy predicted `bottom_up` would save `5,499 B`; the actual C99 range coder (`Job 3758`) measured **`+231 B` worse**. Even boundary shares differed (`88.20%` proxy vs `87.54%` C99 coder).
2. **Isolate coupled components before crediting a win.** `Job 3770` showed that RDO map edits *regressed* the total score by `+0.02934` when paired with frozen `v2` pose weights; retraining the pose carrier supplied `80.9%` of the net `v2 → v2_rdo` improvement. Likewise, `semantic_v3` bundled eight simultaneous hyperparameter changes, so its regression cannot be pinned on `code_proj=False` alone.
3. **Respect `sqrt` concavity and heavy tails when allocating bytes.** Under `sqrt(10 × MSE)`, zeroing pair `#523` (21.6% of MSE) cuts only `0.05189` score points, and perfect PoseNet still hits a `0.22575` floor from `SegNet + Rate`.
4. **Keep automatic rejection gates.** Phase-2 lossy RDO checks rejected harmful edits in both passes, and the renderer rollback guard caught the `114,382 → 121,506` fine-tune regression before it could contaminate the archive.
5. **Highest-leverage next steps:** (a) learned spatial-temporal map context modeling to cut the `170,717 B` map stream toward `80 KB`, (b) adaptive outlier-aware pose residual coding targeting the heavy tail, (c) a single-knob `code_proj` ablation, and (d) T4 runner certification plus multi-clip generalization tests.

**Credits & disclosures:** Built against `commaai/comma_video_compression_challenge` commit `2c1e5b2cc22e94802a75e233250007b3477af8f3` (MIT); external references `#158` (public leaderboard) and open PR `#160` (author-reported, ZIP inspected locally as bytes only). See [`docs/rules.md`](../docs/rules.md) for comma's runner and authorship requirements: this work is a coding-agent-assisted research lab and is not eligible for upstream submission without full human re-authorship, T4 runner verification, and multi-clip validation.
