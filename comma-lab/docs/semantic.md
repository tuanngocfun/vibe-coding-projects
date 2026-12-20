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

