# Which evidence helps Qwen3-14B diagnose a fault?

A shorter table containing only correlations gave the biggest improvement that met both development criteria. Adding a decision rule helped the model recognize healthy cases. The script implementing the rule directly still got nine more answers right.

This is a Gemini Neon development experiment on synthetic data, archived after the run with a separate Codex review. [Study plan](configs/PLAN.md) · [Saved answers](results/14b-4132.json) · [Scores and contrasts](results/scores-ablation.json)

## Evidence

Each prompt represents 18 practice examples. Each arm used the same 16 seeds (88001–88016), four equally frequent worlds and three channel rotations. The 1,344 calls are paired across conditions. The unit for the 5,000-draw bootstrap is the seed. Balanced accuracy equals total correct divided by 192 here.

| Input | Correct / 192 | Stable / 48 | Fault / 144 |
|---|---:|---:|---:|
| Raw, none first | 36 | 0 | 36 |
| Raw, none last | 29 | 0 | 29 |
| Summary, none first | 101 | 2 | 99 |
| Summary, none last | 103 | 1 | 102 |
| Sign change and explanation | 129 | 0 | 129 |
| Correlation only | 149 | 16 | 133 |
| Correlation and explicit rule | 165 | 34 | 131 |
| Scripted correlation rule | 174 | 39 | 135 |

- Correlation alone improved balanced accuracy by 23.96 percentage points over the full summary with none last (95% paired interval 17.71 to 30.21). Removing the other columns also shortened the prompt.
- The rule says to pick the lowest correlation below 0.70, otherwise answer none. Providing it added 18 correct stable decisions and lost two fault decisions. The 8.33 point overall gain and 70.83% stable specificity fell short of the planned 15 point gain and 75% specificity.
- The sign arm also explained the polarity. It cannot isolate a sign effect. Zero stable cases were recognized.
- Moving none changed 37 raw and 14 summary answers out of 192 each. Neither net change reached the option-order criterion. This experiment only covers Qwen3-14B.

These are one-step diagnoses. The model never revised its own editor in this study.

## Reproduce

From this directory with Python 3.12, select a fresh output filename. Scoring reconstructs prompt hashes and verifies coverage without model weights.

```sh
sha256sum -c configs/source.sha256
sha256sum -c results.sha256
python3 -B configs/ablation_score.py replay.json --ledger 14b=results/14b-4132.json
cmp replay.json results/scores-ablation.json
```

The original plan refers to a local freeze manifest. This archive preserves its source entries except the machine-specific launch script. The results manifest was built during review. The original GPU job 4132 ran for 6m34s. The runner uses greedy BF16 decoding, thinking disabled, batches of 12 and a 16-token output limit.

The tests import PyTorch. For a new GPU run, set QWEN3_14B to a local Qwen3-14B snapshot at revision `40c069824f4251a91eefaf281ebe4c544efd3e18` and use an empty output directory. The recorded stack used PyTorch 2.15.0+cu132 and Transformers 5.27.1.

```sh
(cd configs && python3 -B -m unittest -v test_ablation)
HF_HUB_OFFLINE=1 python3 -B configs/ablation_run.py "$QWEN3_14B" run/ckpt.jsonl run/ledger.json
python3 -B configs/ablation_score.py run/scores.json --ledger 14b=run/ledger.json
```
