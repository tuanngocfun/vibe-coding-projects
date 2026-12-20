# Semantic experiments and decisions

All results are from the one public clip. The segmenter evaluates the second frame of each pair. PoseNet uses both frames. The [scoring code](https://github.com/commaai/comma_video_compression_challenge/blob/2c1e5b2cc22e94802a75e233250007b3477af8f3/evaluate.py) weights a segmentation mismatch at about 1.27 compressed bytes, holding pose fixed. A smaller map stream can be expensive if it changes the renderer's predictions.

## E00 and E01 · Reference points

| Source | ZIP bytes checked locally | Reported score | Status at check |
|---|---:|---:|---|
| [#158](https://github.com/commaai/comma_video_compression_challenge/pull/158) | 113,426 | 0.0883 | Listed at 0.088 on the [board](https://comma.ai/leaderboard) |
| [#160](https://github.com/commaai/comma_video_compression_challenge/pull/160) | 96,386 | 0.0692 | Open PR |

The reported scores were not reproduced. We checked the ZIPs as data only. The second ZIP matched its posted SHA-256, `5ccef9a0af8563bbfc533b209c4cdd7f768649a75d52bae31981039af5faeb43`. Its 96,286-byte member has a four-byte length header, 9,322 bytes of renderer data, 3,774 bytes of pose data and 83,186 bytes of map data. The remaining 100 bytes are ZIP overhead. The size term alone contributes about 0.06418.

The same GOP 16 ZIP produced 3.70994 on the earlier CPU evaluation and 3.70954 on CUDA. Identical raw video and a score difference of 0.00040 pass the 0.0005 reproducibility tolerance for this control only. With the same GPU scorer the DALI and PyAV loaders disagreed on [20,672 of 117,964,800 labels](../results/loaders.json). All primary semantic measurements below use [DALI](../results/dali.json).

## E02, E03 and E10 · Temporal edits and training loss

1. Count temporal A-B-A and A-B-B-A changes, where A and B are different labels. Four-neighbor class boundaries cover 2.16% of pixels and account for 88.2% of the [estimated bits](../results/E02-E05.json). Flickering boundary pixels alone account for 46.7%. This passes the 5% screening threshold for investigating edits.
2. Replace the interior B labels at boundaries simultaneously. The [XZ stream](../results/edits.json) shrank from 515,252 to 427,176 bytes while changing 640,495 labels. The renderer's mean SegNet errors rose from 853.45 to 1,476.50 pixels per map. Counting all 88,076 bytes as free would be misleading.
3. Accept a whole edited map only when frozen SegNet sees no increase in error against its original target. Just 2 of 600 maps qualified. The [combined stream](../results/render.json) saved 256 bytes and yielded 853.26 errors per map. This misses the 3,000-byte objective. The experiment uses XZ and a small synthetic renderer. It leaves the proposed exact-cost pixel search and the full-score improvement threshold of 0.003 unverified.
4. Freeze the selected maps. Starting from the same 400-step checkpoint, run 150 more Adam steps on identical batches with either cross-entropy or a margin loss clipped to [0, 6]. Margin reduced errors from 723.49 to 591.19 per map (18.3%), below the proposed 30% threshold. The renderer has 12,428 bytes of FP32 parameters in both runs. Compressed parameter size could differ. These are in-sample results without a pose stream.

## E04 to E08 · Remaining checks

| Experiment | Observation | Decision |
|---|---|---|
| [Half resolution](../results/E04.json) | A 4,263-byte quantized classifier with 192 × 256 XZ anchors recovered missing labels with 687.44 errors/map versus 1,211.57 for nearest neighbor. Total label ZIP measured 237,219 bytes. | Missed both 60 pixels and 75,000 bytes before RGB and pose. |
| [Scan direction](../results/E02-E05.json) | Bottom-up used 3,099.96 ideal bits/map versus 3,173.28 top-down, a 5,499-byte estimated difference. | Both estimates exceed the #160 map budget. No evidence for 8 KB savings against #160. No integer kernel built. |
| [Pose replacement](../results/E06.json) | Six fitted tiles on the first 32 pairs with oracle odd frames gave MSE 7.301 and an extrapolated +8.542 score change assuming removal of 3,774 bytes. | Reject this blend. The full 600-pair carrier comparison remains open. |
| [Label parity](../results/E07.json) | Identical decoded labels on CPU and A100. Four CPU threads took 4.09 s and CUDA took 0.37 s. | Only this E04 artifact was tested. No T4 check. |
| [Inflation](../results/replay.json) | The HEVC control took 30.96 s for unzip and inflation on four cores in the final run. The earlier run took 42.43 s. | Under the 18-minute internal budget for this control. Timing of a competitive semantic decoder and the official runner remains unknown. |

The scan model uses causal neighbor counts updated in blocks of 16 rows. Ideal log loss excludes integer coding and framing. The rendering probe rounds synthetic RGB before the frozen segmenter. It measures neither PoseNet nor total submission bytes. See [E09](rules.md) for the conditions before a public entry.

## Semantic codec campaign (`semantic_v1` → `semantic_v3`)

All four end-to-end runs under `submissions/semantic_v1/` encode the 600-pair public clip using the same pure-integer C99 map coder (`codec/map_coder.c`), quantized `w32` semantic renderer (`6,467` params, `5,817 B`, dilations `[1, 2, 4]`, 8-bit weights), and quantized neural pose carrier. Evaluations ran unmodified `evaluate.sh` on one A100 (`seed=1234`, `batch_size=16`, `NVIDIA_TF32_OVERRIDE=0`, decoder-only staging).

### Progression table

| Run | ZIP bytes | SegNet dist (`term`) | PoseNet dist (`term`) | Rate (`term`) | Exact score | Printed | Inflate s | Eval s | `raw_sha256` (prefix) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| [`semantic_v1`](../results/semantic_v1_eval.json) | 195,569 | 0.00107103 (`0.10710`) | 0.04320513 (`0.65731`) | 0.00520885 (`0.13022`) | 0.89463046 | 0.89 | 30.42 | 52.72 | `4bb37accf2ec` |
| [`semantic_v2`](../results/semantic_v2_eval.json) | 194,642 | 0.00107103 (`0.10710`) | 0.02485931 (`0.49859`) | 0.00518416 (`0.12960`) | 0.73529823 | 0.74 | 30.20 | 52.34 | `6dc4898cc598` |
| [**`semantic_v2_rdo`**](../results/semantic_v2_rdo_eval.json) | **193,411** | **0.00096963** (`0.09696`) | **0.02044306** (`0.45214`) | **0.00515138** (`0.12878`) | **0.67788747** | **0.68** | 32.48 | 59.23 | `7716924225c5` |
| [`semantic_v3`](../results/semantic_v3_eval.json) | 201,862 | 0.00096963 (`0.09696`) | 0.17784929 (`1.33360`) | 0.00537646 (`0.13441`) | 1.56497610 | 1.56 | 30.77 | 53.15 | `cc7c20cefedf` |

Exact `semantic_v2_rdo` delta vs. `semantic_v1`: `-0.21674` points (`-2,158 B`). Delta vs. `semantic_v2`: `-0.05741` points (`-1,231 B`).

### Component byte breakdown

From `results/semantic_*_pack.json` (all archives use deflated single-member `payload.bin` with `112 B` container framing overhead):

| Component | `semantic_v1` | `semantic_v2` | `semantic_v2_rdo` | `semantic_v3` |
|---|---:|---:|---:|---:|
| `maps_bytes` | 171,813 | 171,813 | **170,717** | 170,717 |
| `renderer_bytes` | 5,817 | 5,817 | 5,817 | 5,817 |
| `even_weights_bytes` | 7,464 | 10,692 | 10,580 | 11,654 |
| `pose_codes_bytes` | 10,432 | 6,348 | 6,328 | 13,652 |
| `sections_sum_bytes` | 195,526 | 194,670 | 193,442 | 201,840 |
| `container_overhead_bytes` | 112 | 112 | 112 | 112 |
| `payload_bytes` | 195,638 | 194,782 | 193,554 | 201,952 |
| `zip_overhead_bytes` (deflated) | −69 | −140 | −143 | −90 |
| **`zip_bytes`** | **195,569** | **194,642** | **193,411** | **201,862** |
| `zip_sha256` (prefix) | `94e38bcd11ba` | `71fee41671d7` | `92222ccc67c1` | `a28b078c53dc` |

### Key technical findings

1. **Exact integer map coder ([`semantic_v1_map_bench.json`](../results/semantic_v1_map_bench.json)):** Unlike the causal block-updated ideal-log-loss probe in E05, the implemented pure-integer C99 coder favored **`top_down`** (`171,813 B`, `286.355 B/frame`, `0.01165 bpp`) over `bottom_up` (`172,044 B`, `286.740 B/frame`, `+231 B`). The bit-cost estimator tracked the exact bitstream within `-26.625 B` (`171,786.375 B`). High-cost pixels dominated: `301,311` pixels > 1 bit accounted for `67.75%` of bits; `116,216` pixels > 3 bits accounted for `44.56%`.
2. **Exact-coder RDO map search ([`semantic_v2_rdo_maps.json`](../results/semantic_v2_rdo_maps.json)):** Two passes (`bit_threshold=3.0`, `max_candidates_per_frame=128`, `min_spacing=48`, `76,800` candidates evaluated per pass) reduced map bytes by **`-1,096 B`** (`171,813` → `170,717`), SegNet errors by **`-11,965`** (`126,346` → `114,381`, `segnet_dist` `0.00107105` → `0.00096962`), and partial score by **`-0.01087264`** (`0.22150806` → `0.21063542`). All **`12,885`** accepted edits (`6,898` in pass 1, `5,987` in pass 2; `12,853` unique changed pixels) were zero-distortion (`lossy_edits = 0`). Both passes tested and rejected phase-2 lossy edits (`+52` errors / `-4 B` in pass 1; `+83` errors / `-13 B` in pass 2). Total runtime: `868.38 s`.
3. **Stage-3 renderer fine-tune rollback guard ([`semantic_v2_rdo_rend_compare.json`](../results/semantic_v2_rdo_rend_compare.json)):** Fine-tuning the `w32` renderer on the RDO-edited maps regressed frozen SegNet errors from **`114,382`** (`partial = 0.10083612`, `5,817 B`) to **`121,506`** (`partial = 0.10687521`, `5,817 B`). The automated guard reverted to the original `w32` renderer (`renderer_weights.bin`).
4. **`code_proj` conditioning finding (`v2_rdo` vs. `v3`):** Removing the low-dimensional code projection (`has_code_proj=false`, `code_dim=18`, `hidden=32`, `12,675` params, `scale_mult=3.0`) in [`semantic_v3`](../results/semantic_v3_pose.json) caused severe pose regression: `pose_mse = 0.17784929` (score **`1.56498`**, `201,862 B`, `pose_codes = 13,652 B`, `even_weights = 11,654 B`) vs. [`semantic_v2_rdo`](../results/semantic_v2_rdo_pose.json) with `has_code_proj=true`, `code_dim=8`, `hidden=32`, `11,557` params (`pose_mse = 0.02044306`, score **`0.67789`**, `193,411 B`, `pose_codes = 6,328 B`, `even_weights = 10,580 B`).
5. **PoseNet outlier distribution:** Heavy tails explain why `posenet_term` remains `66.70%` of the total `semantic_v2_rdo` score despite sub-0.001 median error:

| Run | `has_code_proj` | `code_dim` | `code_bits` | `clamp_hits` | `pre_polish` MSE | Final MSE | `p50` | `p90` | `p99` | `max` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| [`semantic_v1`](../results/semantic_v1_pose.json) | — | 18 | 8 | — | — | 0.04320513 | — | — | — | — |
| [`semantic_v2`](../results/semantic_v2_pose.json) | `true` | 8 | 12 | 5 | 0.02746047 | 0.02485936 | 0.00049108 | 0.00298730 | 0.63708069 | 2.37756263 |
| [`semantic_v2_rdo`](../results/semantic_v2_rdo_pose.json) | `true` | 8 | 12 | 3 | 0.02362337 | **0.02044313** | 0.00052991 | 0.01688672 | **0.34740643** | **2.65371432** |
| [`semantic_v3`](../results/semantic_v3_pose.json) | `false` | 18 | 12 | 0 | 0.21664524 | 0.17784932 | 0.00051697 | 0.26658747 | 3.36047848 | 12.83540305 |

6. **Job `3767` clean-inflate & CPU/GPU parity verification ([`semantic_winner_verify.json`](../results/semantic_winner_verify.json)):** Unpacked `archive.zip` (`193,411 B`, single member `payload.bin`, SHA-256 `92222ccc67c1e5a7129ccb24c1c81cfe5c8c9d090e070f79843f6e5fefe26576`) into a clean staging directory with zero forbidden dirs (`no_forbidden_dirs: true`) and zero precompiled `.so` (`no_precompiled_so_at_stage: true`, compiled during run). GPU inflate (`cuda:0`, `36.17 s`, `38.9152 s` wall) matched exact `raw_bytes = 3,662,409,600` and `raw_sha256 = 7716924225c5b3a63ba62d93c1b754b400f13028a5753d46df272a555780a4c2`. CPU-only map decode (`CUDA_VISIBLE_DEVICES=""`, `12.68 s`) matched GPU `decoded_maps_sha256 = 84ccbe8b8583d57605a7fa2aad005234219b0c6749af8020b4e81e829408bb40` and equaled the reference uint8 array (`[600, 384, 512]`, `cpu_maps_array_equal_ref: true`). Note: no T4 runner timing check has been performed yet.

