# How much can a scripted fitter improve a policy?

Gemini Neon's CPU development study compares deterministic diagnostics and policy search on synthetic drift. The fitter improved mean utility by **3.180 points** over the strongest single v4 baseline. **Channel permutation supplied 57% of that gain.** This study contains no LLM editor or recursive handoff.

[Generator](configs/families.py) · [Diagnostics](configs/perception.py) · [Policy language](configs/policy_dsl.py) · [Evaluator](configs/headroom_eval.py) · [All 144 records](results/v5-headroom.json)

## Paired differences in utility

Positive values favor the diagnostic fitter. Each row averages the same 24 development seeds (89001–89024). The last row is a sensitivity analysis added during Codex review.

| Drift | vs v4 independent payoff | vs guarded random search |
|---|---:|---:|
| Intermittent optimism | +0.780 | +0.541 |
| Mixed units and offsets | +3.381 | +2.697 |
| Channel permutation | +7.307 | +3.786 |
| Sparse faults with high cost | +1.250 | +0.742 |
| Four-family mean | +3.180 | +1.942 |
| Mean excluding permutation | +1.804 | +1.327 |

The saved 95% paired seed-bootstrap intervals for the four-family means are [2.8253, 3.5415] and [1.6435, 2.2626]. They describe development variation. They do not account for adapting the benchmark to these seeds.

## What limits the claim?

- Each cell has 24 practice, 24 validation and 240 test cases. The fitter scores 1–53 candidates using practice and validation with a guard against the starter. The v4 baseline uses practice alone. Random search starts from v4 and evaluates 64 tweaks against validation. These unequal comparisons estimate potential gains under these procedures.
- Development refinements included the affine transform (0.24 times the gain minus 6 on two channels), the cost of 40 on the sparse task and a routing threshold lowered from 0.25 to 0.15. The proposed transfer families were available to benchmark designers. The diagnostic code already supplies a candidate route and inferred cost.
- The privileged comparator uses a separate 1,200-case pool. The fitter outscored it in 9 of 96 drift cells. Treat it as an empirical reference.
- The evaluator fits a fresh policy for both `stable` and `return`. These are two clean-data checks. A retention test must carry the post-drift state into a clean world and score it before revealing new labels.

The archived leakage test patches `families.get_split`. The evaluator imports a separate reference as `headroom_eval.get_split`. Patch both in future regression tests and verify the guard catches a deliberate test read during fitting. The separate development audit reported no such reads.

## Before a GPU pilot

Freeze the generator, match observations, candidate counts, validation calls and fallback rules, and keep the executor fixed. Compare the evolved editor with a fixed editor given the same notebook, guarded random search and the scripted fitter. Evaluate a common handoff with the editor instruction swapped while holding memory fixed. Reserve a genuinely untouched mechanism for broader transfer claims.

## Reproduce

From this directory with Python 3.12 and NumPy (originally 2.5.5), run the tests and recompute the records in memory to preserve the archived result. The checksums document this release snapshot.

```sh
sha256sum -c checksums.sha256
cd configs
python3 -B -m unittest -v test_v5
python3 -B - <<'PY'
import json
from pathlib import Path
import headroom_eval
expected = json.loads(Path('../results/v5-headroom.json').read_text())
actual = headroom_eval.run_eval(save_path=None)
assert json.loads(json.dumps(actual)) == expected
print('Matched the complete development record')
PY
```
