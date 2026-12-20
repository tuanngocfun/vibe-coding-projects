# Dashcam compression experiments

**Best local control · 3.26643 on the public clip, 1,228,672 bytes.** This directory contains experimental components, results and reproduction instructions for the [comma video compression challenge](https://github.com/commaai/comma_video_compression_challenge). The official HEVC baseline decoder produced all four scored videos. The semantic experiments are separate and do not produce an end-to-end entry.

[Run instructions and job log](docs/runs.md) · [Semantic experiments](docs/semantic.md) · [Entry checklist](docs/rules.md) · [Saved measurements](results/)

## Full-clip results

One A100, CUDA/DALI, seed 1234, batch 16, 600 pairs. Lower scores are better. The evaluator prints two decimals. Scores below are reconstructed from eight-decimal distortions and exact byte counts.

| Profile | ZIP bytes | SegNet | PoseNet | Score | Encode s | Unzip + inflate + score s |
|---|---:|---:|---:|---:|---:|---:|
| [GOP 16 replay](results/gop16.json) | 737,999 | 0.01050737 | 0.46976197 | 3.70954 | — | 48.46 |
| [Grid CRF 26](results/grid.json) | 1,228,672 | 0.00548628 | 0.36087921 | **3.26643** | 26.02 | 50.80 |
| [Grid CRF 28](results/grid28.json) | 821,703 | 0.00679581 | 0.46410623 | 3.38103 | 25.75 | 53.19 |
| [Grid CRF 30](results/grid30.json) | 603,389 | 0.00830288 | 0.43376699 | 3.31477 | 21.65 | 49.60 |

The CRF 26 profile spent 490,673 more bytes than GOP 16. Its segmentation and pose terms fell enough to improve the total by 0.44311 points (11.9%). The comparison changes multiple knobs. Among the three grid commands only CRF varies. CPU allocations and thread counts for the timing runs differed. Each score is a single observation.

The control uses upstream `baseline_fast` with 522 × 392 Lanczos scaling, ultrafast CRF 30, GOP 16 and no B frames. The grid profiles use 512 × 384 Lanczos scaling, slow x265, GOP 120, scene cuts off and up to three consecutive B frames. The name refers to the SegNet input size. Only encoder options changed. All four decodes yielded 1,200 RGB frames and 3,662,409,600 bytes. The [clean CPU replay](results/replay.json) matched the winning RGB SHA-256 after unpacking the review bundle without the input video or weights.

## What to use

- Run `python3 tools/audit.py` to check the recorded metrics with the standard library. Pass `--payload /path/to/archive.zip` to verify the exact recorded ZIP.
- A fresh [Slurm run](docs/runs.md) writes the scored payload to `final/archive.zip` inside the run directory. The separate `final/control-review.zip` includes the upstream license, adapted compression script, original inflater, payload and score summary. The E04 ZIP is a label experiment only.
- The [leaderboard](https://comma.ai/leaderboard) displayed 0.088 on 20 December 2026. This control is far behind that result. The most useful next test is to measure small groups of boundary edits against a stronger, entrant-authored renderer and the exact map coder. Reject any change whose full score rises.

This lab was built with coding agents. It has no official score or upstream PR. Review the [authorship and novelty requirements](docs/rules.md) before considering a submission. No input clips, neural weights, generated video archives or private machine logs are committed here.

