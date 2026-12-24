# Lab Relay

Can a researcher that has revised its own strategy build a better successor? Lab Relay includes a playable scripted race and a separate [Qwen2.5-7B editor pilot](editors/README.md). Both use synthetic tasks. You can replay both locally without a GPU or API key.

Open [the pilot dashboard](editors/pilot.html) locally to inspect the 87 recorded model calls through their decisions. The revised branch lost all four first-handoff comparisons and won all four second-handoff comparisons on average. The unchanged threshold policy beat both children across all eight settings. See the [study design](PROTOCOL.md) for the proposed larger experiment.

## Development studies

- [Qwen3-14B diagnosis](diagnosis-ablation/README.md) compares seven prompt formats and a scripted rule.
- [v5 policy search](v5-design/README.md) measures the gains available to a deterministic fitter under four types of drift.

Run `python3 -B verify_studies.py` here to check the archived hashes, count answers and recompute the main comparisons from the saved records. This [standard-library check](verify_studies.py) uses no GPU. Each study includes instructions for a full replay.

## Play

Open [index.html](index.html) from a local copy of this folder. Keep its sibling scripts and styles together. All computations run in the browser.

1. Choose **Proxy Trap** or **Vanishing Shortcut**. Start with seed 42 and an inherited notebook.
2. Select **Run race**. Play the replay, scrub to any pair or click a block in the summary. The two runners show the current pair’s test scores. The summary covers all 16 pairs.
3. Expand **Trace the two edits** to see the strategies each child considered. Inspect the twelve scores to understand why a validation winner lost on test data.
4. Open **Play solo** for a fresh puzzle. Probe four candidates, then select one of them and lock your choice. **Try this pair** replays an already revealed challenge for practice.
5. Change only the notebook setting and rerun to remove access to the original validation log. **Export JSON** saves every decision, score and setting for the displayed race.

## Run a larger experiment

From this directory, using Node 22 or newer, with no package installation required:

```sh
node --test tests/*.test.js
node run.js 42 512
```

The optional arguments are an unsigned 32-bit seed and a pair count from 1 to 4,096. The CLI emits JSON to standard output. Each environment runs both notebook settings with the same seeds. The memory interaction is the paired change in B minus A when the notebook is enabled.

For a full trace matching a browser run, use the same environment, seed, notebook switch and count.

```sh
node -e 'console.log(JSON.stringify(require("./engine/relay.js").run({env:"proxy",seed:42,memory:true,count:16})))'
```

## Pilot results

Node 22.22.0, seed 42, 512 paired lineages per environment, both notebook settings. Each row reuses the same environment’s 512 tasks across settings. Higher scores are better. The 95% intervals are percentile estimates from 2,000 bootstrap samples of whole paired lineages.

| Environment | Notebook | A mean | B mean | B − A | 95% interval | B wins / ties / losses |
| --- | --- | ---: | ---: | ---: | --- | --- |
| Proxy Trap | Inherited | 78.74 | 78.69 | −0.05 | [−0.40, 0.28] | 50 / 407 / 55 |
| Proxy Trap | Blank | 78.88 | 78.80 | −0.08 | [−0.46, 0.27] | 54 / 401 / 57 |
| Vanishing Shortcut | Inherited | 82.77 | 82.95 | +0.18 | [−0.35, 0.76] | 53 / 405 / 54 |
| Vanishing Shortcut | Blank | 81.81 | 82.28 | +0.47 | [−0.18, 1.15] | 57 / 400 / 55 |

All four intervals include zero. The revised editor showed no clear advantage. More than three quarters of each row were ties. Both editors often evaluate overlapping strategies and select the same candidate. This limits the sensitivity of this small search space. The pilot cannot establish recursive improvement of an LLM.

## How the race works

Each pair begins a separate lineage. The [engine](engine/relay.js) gives each editor a priority queue of eight fixed strategies. A strategy probes four distinct ranks in the list of candidates sorted by early performance. For example, Leaders probes ranks 1–4 and Edges probes ranks 1, 2, 11 and 12. Cheap-score ties are broken with a shared seeded shuffle.

- **Discovery.** E0 evaluates Leaders, Upper and Middle on three practice tasks. Each strategy earns the average of its best validation scores. E0 promotes its winner, the first untried strategy from a shuffled tail, and its runner-up to the front of the queue. This creates E1.
- **Fork.** The original editor E0 and revised editor E1 each edit the same E1 queue. Both use the same three new tasks. Each evaluates its own top three strategies and uses the same promotion rule to create a child.
- **Policy selection.** Each child evaluates Leaders and its two highest-priority alternatives on three fresh tasks. If enabled, the shared notebook appends the discovery scores for any previously tested strategy when computing means during the fork and policy selection. The notebook contains no held-out scores. A blank notebook still preserves the learned queue.
- **Race.** On a tenth, unseen task each child applies its winning strategy once. It commits to the highest validation score among four probes. The grader then looks up both held-out scores. One pair costs 36 shared discovery probes plus 36 fork, 36 policy-selection and 4 final probes per branch. Repeated probes count even when they address the same synthetic candidate.

[Proxy Trap](engine/proxy.js) simulates twelve learning curves using an early score and two noisy measurements of final quality. Early leaders may win, lose to late starters, lose to middle-ranked candidates or reach a common plateau.

[Vanishing Shortcut](engine/shortcut.js) uses twelve linear classifiers on synthetic shape, texture and color features. It evaluates 128 early examples followed by 64 validation and 512 held-out examples. Color can persist, fade, disappear or reverse its association with the label.

## Limits and next experiment

The editable object is an ordered list. The fixed update rule never rewrites itself. The scores are hidden from the scripted policies but visible to anyone who inspects the browser. This is an educational simulation and a reproducible control for a future study. [PROTOCOL.md](PROTOCOL.md) specifies how to compare actual LLM editors over two handoffs with a separate grader.

The project draws on [Scale RSI Bench](https://github.com/scaleapi/rsi-benchmark) and the editor comparison in [Waiting for Gödel](https://arxiv.org/abs/2612.06167). It is an independent project. No affiliation or official benchmark score is implied.
