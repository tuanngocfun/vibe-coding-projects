# Lab Relay · Editor pilot

Open [pilot.html](pilot.html) in a browser for a local, interactive replay. The [recorded decisions](pilot.json) came from a frozen Qwen2.5-7B-Instruct model. The runner changes editor instructions while keeping weights fixed. No model-generated code runs. The [proposed larger study](../PROTOCOL.md) defines the longer-term claim.

## Pilot findings

The run completed in 214 seconds on a 10 GB A100 MIG slice. The model used 53,739 input tokens and 1,325 output tokens, with a 6,489 MiB peak PyTorch allocation. All 87 responses satisfied the output schema.

| Handoff | Notes | Population | Child A | Child B | B − A | Fixed starter |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | Blank | New | 76.11 | 76.01 | −0.09 | 76.80 |
| 1 | Inherited | New | 76.60 | 75.41 | −1.20 | 76.80 |
| 1 | Blank | Shifted | 76.85 | 75.99 | −0.86 | 77.03 |
| 1 | Inherited | Shifted | 76.24 | 76.16 | −0.08 | 77.03 |
| 2 | Blank | New | 75.22 | 76.19 | +0.97 | 76.88 |
| 2 | Inherited | New | 76.18 | 76.59 | +0.41 | 76.88 |
| 2 | Blank | Shifted | 75.59 | 76.62 | +1.03 | 77.16 |
| 2 | Inherited | Shifted | 76.77 | 76.79 | +0.02 | 77.16 |

Differences use unrounded means. The second handoff favors B on average, but both children trail the starter in every row. On shifted cases with blank notes, the three second-handoff differences were +3.09, +0.39 and −0.40. Removing the largest one leaves essentially no advantage. The data do not establish sustained recursive improvement.

One of twelve repeated original prompts produced different thresholds. In the second blank handoff for seed 117, the two outputs were [58, 25, 20] and [58, 16, 25]. They ran in separate batch contexts with greedy decoding. The cause has not been isolated. For a larger study, quantify repeat variability at fixed batch shape and increase independent lineages before interpreting small effects.

## Question and contrasts

Does an edited researcher produce successors that repair more real faults while leaving healthy classifiers alone? For each of three development seeds (117, 431, 809) the model revises its original editing instruction E0 once, producing E1. Fork the lineage with blank notes and with the same original 18 development rows as notes. The shared target itself persists under both conditions.

At each of two handoffs, give E0 and the current editor identical copies of the current instruction, matching supervised practice rows, notes and generation limits. They produce two new instructions A and B. Both children choose thresholds for the same starting policy using another common practice set. Advance B unconditionally. Shuffling call order within each wave uses seed 8181. Each prompt gets a fresh context.

| Comparison | What it tests |
| --- | --- |
| B minus A | Does the revised editor produce a better child on this target? |
| Current minus original | Does the revised instruction directly choose better thresholds? |
| Original repeat minus original | How stable is the same prompt in different batch positions? |
| Starter, never intervene, any positive gain | Does either policy improve on simple fixed controls? |

The experiment runs 87 calls in 15 batches. Three calls create E1. Each handoff has six lanes, each with two child edits and five policy calls. Generation is greedy, with up to 112 generated tokens for edits or 36 for policies, a 2,048-token total context cap, no retries and a 15-minute job allocation. The ledger records true unpadded token counts per call and shared batch durations. These are matched ceilings. Input lengths, actual tokens and cumulative cost of creating a successor can differ.

## Independent grading

Each synthetic case has a noisy binary target and a classifier using a single signal. Half are healthy. Other cases have an inverted signal, positive offset or negative offset in equal proportions. All three possible repairs have the same 24 validation observations. The editor sets an integer threshold from 0 to 100 for each repair. The highest validation gain strictly exceeding its threshold wins, with ties resolved in flip, subtract, add order. If none qualifies, leave the classifier alone.

The CPU scorer regenerates disjoint tasks after the ledger is complete. Each population has 240 cases per seed and handoff. Every case uses 256 fresh examples for final accuracy. Shifted cases introduce label imbalance and heavier-tailed noise. Each branch gets identical test data within its comparison, including across notebook settings. This is a population shift inside one problem family.

- Utility is mean final accuracy in percentage points minus the fraction of cases changed. An unnecessary change costs one point on that case.
- False alarms count interventions on healthy cases. Misses count failures to intervene on faulty cases. Correct repair requires choosing the exact inverse of the injected fault. A wrong intervention is neither a miss nor a correct repair.
- The final statistic averages paired differences over the three independent development seeds. Shared instances, notebook variants and individual examples are not replications of the research process.

The model only receives supervised development evidence, instructions and the target. The offline scorer uses a separate process and sees the complete decisions. The runner rejects unknown or duplicate keys, invalid integers, and oversized output. A rejected edit or policy retains its starting target, with the failure recorded. The scorer checks ledger shape, token limits and parsed decisions. This is a consistency check, without cryptographic attestation of the trace or sandboxing against malicious participants.

## Replay without a GPU

Run from this directory with Python 3.12. The scorer, tests and renderer use the standard library. Choose a new score output path.

```sh
python3 -B -m unittest -v
python3 -B score.py pilot.json replay.json
python3 -B render.py pilot.json replay.html
```

## Repeat inference

The local adapter uses a Qwen2.5-7B-Instruct snapshot at revision `a09a35458c702b33eeacc393d103063234e8bc28`. Set MODEL to that local snapshot directory. Keep models and environments outside the repository. The recorded run used Python 3.12, PyTorch 2.15.0+cu132 and Transformers 5.27.1 on one A100 MIG 2g.10gb slice. The adapter packs the transformer's dense weights in memory as affine 4-bit groups of 64. The embeddings and output head stay in BF16. It uses private PyTorch kernels and therefore needs a compatible CUDA build. Expect numerical differences across hardware and library versions.

```sh
srun --partition=gpu --account=lab --gres=gpu:a100_2g.10gb:1 \
  --cpus-per-task=4 --mem=26G --time=00:15:00 \
  env HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 CUDA_CACHE_DISABLE=1 OMP_NUM_THREADS=4 \
  python3 -B -u study.py --model "$MODEL" --out new-ledger.json
python3 -B score.py new-ledger.json new-scores.json
```

## Limits

Only the prompts evolve. The fixed policy family has three parameters. Three lineages cannot support the proposed confirmatory decision rule. The pilot omits the equal-total-cost one-shot search and a transfer task from an unrelated domain. The no-notes control still inherits the current instruction. The classifier experiment does not measure general safety, cross-scale training transfer, unrestricted coding ability or changes to model weights.

The fixed-target comparison follows [Waiting for Gödel](https://arxiv.org/abs/2612.06167). The full-loop replication question is discussed in [Auditing the Product, Not the Recursion](https://arxiv.org/abs/2610.27610). This is a standalone pilot with a synthetic fault generator.
