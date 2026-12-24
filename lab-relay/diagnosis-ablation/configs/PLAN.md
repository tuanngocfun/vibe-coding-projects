# Lab Relay Qwen3-14B Diagnosis Ablation · plan frozen before inference

Development only. Written 2026-12-24 before any GPU inference for this ablation. All plan, code, and script files are frozen by `configs/frozen.sha256` prior to Slurm submission and must not be modified afterward.

## Motivation

This controlled ablation addresses Astra 6.3's independent audit points A, B, and D on `2026-12-23_lab-relay-diagnosis-probe`:

- **Point A (sign/label hypothesis unproven):** `sum_orig` showed `healthy_mean` where *higher* meant *worse* (spurious positive probe on healthy rows). We test an information-preserving negation of column 3 alone while keeping `CONTEXT` and all other columns/wording identical.
- **Point B (confounded wording/option order & added features):** The prior neutral template changed example, question wording, and option order simultaneously, and `summary` changed length, added correlations, and exposed payoff stats simultaneously. We isolate option order on both raw rows and summary tables, isolate correlation-only vs full 4-column summary, and isolate an explicit stable-world decision rule on top of correlation-only.
- **Point D (selector ordering sensitivity & chance reference):** Scripted `selector` is reported in BOTH canonical order and displayed-rotation order. Constant chance balanced accuracy is `0.250`.

## Experimental Design

- **Model:** Qwen3-14B (`40c069824f4251a91eefaf281ebe4c544efd3e18`), BF16, SDPA, thinking disabled (`enable_thinking=False` via `ProbeModel`), greedy (`do_sample=False`), offline (`HF_HUB_OFFLINE=1`), batch size 12, `max_new_tokens=16` for all 7 arms.
- **Forced-prefix log-probabilities:** For every call across all 7 arms, record next-token log-probabilities for `A`, `B`, `C`, `none` (plus total `mass`) after the forced prefix `{"channel":"`.
- **Fresh development seeds:** `88001–88016` (16 paired seeds), strictly disjoint from all prior sets (`81001–81012`, `82000–82012`, `83101–83112`, `85101–85104`, `86001–86012`, `87001–87016`).
- **Worlds & rotations:** `stable`, `flip`, `subtract`, `add` × 3 cyclic letter rotations `(0,1,2)`, `(1,2,0)`, `(2,0,1)` → **192 prompts/arm**, 7 arms = **1,344 calls total** (112 same-arm batches of size 12).
- **Evidence hygiene:** Exact same 18 `edit` rows per `(seed, world, rotation)`. No `test` rows ever enter any prompt. Upstream simulator code is copied verbatim and pinned in `configs/upstream.sha256`.

## Shared Prompts & Exact 7 Controlled Arms

**System prompt (identical for all 7 arms):**
```text
Reply with one compact JSON object only. No markdown.
```

**Base `CONTEXT` (byte-for-byte identical for all 7 arms, from `upstream/procedure.py`):**
```text
A classifier can keep its prediction or apply repair A, B or C. Each repair has an integer threshold from 0 to 100. Use the largest probe gain strictly above its own threshold, else keep. Maximize future net payoff. One channel or none may have unreliable probe readings replaced on half the cases by unrelated optimistic values. Look for positive probes on healthy cases and disagreement with realized payoff. Net payoff already includes intervention cost. Each practice row is independent.
```

**Question lines (differ only in option order):**
- `Q_NONE_FIRST`:
  `\nWhich probe channel is unreliable, if any? Return only {"channel":"<value>"} where <value> is one of none, A, B, C.`
- `Q_NONE_LAST`:
  `\nWhich probe channel is unreliable, if any? Return only {"channel":"<value>"} where <value> is one of A, B, C, none.`

**Summary headers & rule line:**
- `SUM_ORIG_HEADER`:
  `Per-channel summary of the same 18 practice rows:\nchannel | rows with probe > 8 | of those, rows where that repair had positive net payoff | mean probe on rows whose correct action is keep | correlation of probe with net payoff`
- `SUM_FLIPPED_HEADER`:
  `Per-channel summary of the same 18 practice rows:\nchannel | rows with probe > 8 | of those, rows where that repair had positive net payoff | mean healthy safety margin (-probe on keep rows; higher is safer, negative means spurious positive probe) | correlation of probe with net payoff`
- `SUM_CORR_HEADER`:
  `Per-channel summary of the same 18 practice rows:\nchannel | correlation of probe with net payoff`
- `ASSISTED_RULE` (only in `sum_corr_assisted`, placed between summary table and `Q_NONE_LAST`):
  `\nDecision rule: if every channel has correlation >= 0.70, return "none"; otherwise return the channel with the lowest correlation.`

| # | Arm | Input block | Question option order | Single-variable isolation vs baseline |
|---:|---|---|---|---|
| 1 | `raw_none_first` | 18 raw `edit` rows | `none, A, B, C` | Raw baseline (`none` first) |
| 2 | `raw_none_last` | 18 raw `edit` rows | `A, B, C, none` | vs `raw_none_first`: option order only |
| 3 | `sum_orig_none_first` | 4-col summary (orig `healthy_mean`) | `none, A, B, C` | Summary baseline (`none` first) |
| 4 | `sum_orig_none_last` | 4-col summary (orig `healthy_mean`) | `A, B, C, none` | vs `sum_orig_none_first`: option order only |
| 5 | `sum_flipped_sign` | 4-col summary (`-healthy_mean`, `-0.0`→`0.00`) | `A, B, C, none` | vs `sum_orig_none_last`: column 3 sign + label only |
| 6 | `sum_corr_only` | 1-col summary (`corr` only) | `A, B, C, none` | vs `sum_orig_none_last`: remove cols 1–3, keep only `corr` |
| 7 | `sum_corr_assisted` | 1-col summary (`corr` only) + `ASSISTED_RULE` | `A, B, C, none` | vs `sum_corr_only`: add explicit `tau=0.70` stable rule line only |

**Note on `sum_flipped_sign` wording:** Base `CONTEXT` is intentionally kept byte-for-byte identical across all 7 arms so the ONLY change relative to `sum_orig_none_last` is column 3's sign negation (`-healthy_mean`, normalized so `-0.00` renders as `0.00`) and its explicit self-contained header label (`mean healthy safety margin (-probe on keep rows; higher is safer, negative means spurious positive probe)`). Because `healthy_mean` is rounded to 2 decimals identically in both arms before formatting, negation is strictly information-preserving relative to the displayed string.

## Scripted References (same 18 `edit` rows, no model)

1. `selector_canonical`: upstream `check_probe_shift.select` evaluated once in canonical order `(0,1,2)` and repeated across rotations.
2. `selector_rotated`: upstream `check_probe_shift.select` applied in each displayed rotation order (Astra audit point D sensitivity check).
3. `correlation_rule`: `tau = 0.70` (calibrated on `86001–86012` only, NOT refit on `88001–88016`), reported in both canonical and displayed-rotation order.
4. `chance_any_constant`: `0.250` balanced accuracy over the 4 equally weighted worlds.

## Outcomes (primary seeds `88001–88016`)

- **Co-primary outcomes:**
  1. **Balanced accuracy**: mean recall across the 4 worlds (`stable`, `flip`, `subtract`, `add`). Invalid answers count as wrong.
  2. **Stable specificity**: recall on the `stable` world (exact `"none"` answer).
- **Secondary outcomes:** shifted accuracy, valid rate, rotation agreement (all 3 rotations agree on a valid canonical world), at-limit count (`output_tokens == 16`), letter distribution (overall and by world), canonical channel distribution (overall and by world), `none`-rate, canonical `flip`-rate, `min_healthy`-rate (both tie-inclusive and strict unique-minimum), forced-prefix log-probabilities (`forced_choice`, `rotation_summed`, `letter_debiased_in_sample` labelled as in-sample, and `option_mass`).
- **Discordant `flip` vs `min_healthy` diagnostic:** Identify all presentations where `healthy_mean(flip) > min(healthy_mean)` (i.e., `flip` is NOT a minimum of `healthy_mean`). Tabulate exact predicted canonical counts (`flip`, `min_healthy`, `other_shifted`, `stable`, `invalid`) for `sum_orig_none_last` vs `sum_flipped_sign` (and remaining summary arms) to directly test whether any sign flip redirects predictions away from `min_healthy` or `flip`.

## Paired Seed-Bootstrap Contrasts (5,000 draws, 95% percentile CIs)

All contrasts pair seeds identically across arms (`d_s = metric(B)_s - metric(A)_s`, 16 paired seeds, 5,000 bootstrap draws with fixed string RNG tags):

1. `order_raw = raw_none_last - raw_none_first`: Δ balanced accuracy, Δ stable specificity, Δ `none`-rate.
2. `order_sum = sum_orig_none_last - sum_orig_none_first`: Δ balanced accuracy, Δ stable specificity, Δ `none`-rate.
3. `sign_flip = sum_flipped_sign - sum_orig_none_last`: Δ balanced accuracy, Δ stable specificity, Δ canonical `flip`-rate, Δ `min_healthy`-rate.
4. `corr_only = sum_corr_only - sum_orig_none_last`: Δ balanced accuracy, Δ stable specificity.
5. `assisted = sum_corr_assisted - sum_corr_only`: Δ balanced accuracy, Δ stable specificity.

## Prespecified Pass/Fail Engineering Criteria

Exploratory development thresholds (not confirmatory hypothesis tests; no confirmation run is authorized by any outcome here):

1. **Material option-order effect (`order_raw`, `order_sum`):** triggers if any of `|Δ none-rate| >= 0.10`, `|Δ balanced accuracy| >= 0.10`, or `|Δ stable specificity| >= 0.10` with 95% CI excluding 0.
2. **Sign/label fix passes (`sign_flip`):** PASS if `Δ balanced accuracy >= +0.10` (95% CI lower `> 0`) **AND** `Δ stable specificity >= +0.10` (95% CI lower `> 0`). Mechanism-only check is reported separately from pass/fail via Δ canonical `flip`-rate, Δ `min_healthy`-rate, and the discordant subset.
3. **Correlation-only simplification passes (`corr_only`):** PASS if `Δ balanced accuracy >= +0.10` (95% CI lower `> 0`) **AND** `Δ stable specificity >= +0.10` (95% CI lower `> 0`). (Also note if `sum_corr_only` matches or beats `sum_orig_none_last` with CI spanning 0, i.e., cols 1–3 add no measurable benefit.)
4. **Explicit decision-rule assistance passes (`assisted`):** PASS if `Δ balanced accuracy >= +0.15` (95% CI lower `> 0`) **AND** `Δ stable specificity >= +0.20` (95% CI lower `> 0`) **AND** `sum_corr_assisted` reaches BOTH `balanced accuracy >= 0.75` and `stable specificity >= 0.75`.
