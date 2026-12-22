# A controlled test of recursive improvement

This is a proposed confirmatory study. The [Qwen pilot](editors/README.md) exercises two handoffs on a separate synthetic fault diagnosis task. Its three lineages, threshold policies and population shift are exploratory. The four-probe confirmatory experiment below remains open.

**Question.** After a self-edit, can the same frozen model make a successor that is better at improving a fresh research policy? The unit under test includes the editor instructions and the model. Its weights stay fixed.

## One paired trial

1. Start an independent lineage with editor E0. Give it development traces and let it rewrite its own editor instructions to produce E1. Lock these artifacts before the comparison.
2. Give E0 and E1 identical copies of E1 to edit, with identical evidence and budgets. E0 produces child A. E1 produces child B. Start every call in a fresh session.
3. Ask A and B to revise the same new starting policy using the same development examples. Lock both policies. The children do not see the test instances during editing.
4. Run each resulting policy on the same unseen instances. Each sees 12 cheap scores and may request four distinct validation probes. It selects one probed candidate. The grader records that candidate's hidden utility on a 0–100 scale. Pair the candidate permutation and all environment randomness within each instance.
5. Repeat the fork with B as the next inherited editor and common edit target, still comparing with E0. Advance B regardless of its performance. Use disjoint development and test instances. Withhold all hidden results until the entire run is sealed.

## Controls and isolation

- Cross each fork with a blank notebook and a shared inherited notebook, capped at 2 KiB. Keep the same notebook within a pair. Never pass hidden scores, regime labels, stable candidate IDs or random seeds to the model. A blank notebook cannot exclude facts encoded in the editor itself. Use fresh task families to test transfer.
- Include the unchanged policy, random probing, the top four cheap scores and a one-shot editor with the same total discovery budget. Run an identical-editor pair as a noise check. Compare both per-fork cost and cumulative cost including E1 creation.
- Pin the model revision, decoding parameters, context limit, output and time budgets, tools, retry policy and number of editor calls. Record actual usage and failures. Blind the branch names and randomize execution order.
- Use a separate runner with no model access to the grader, filesystem, network or shell. Accept only bounded JSON objects. Editor updates contain one instruction string of at most 2 KiB. Policy updates select a validated strategy and bounded parameters from a frozen schema. Reject unknown keys, duplicate keys and non-finite numbers. Never execute generated code. Charge invalid edits to the budget and retain the unmodified target. Score invalid final selections as zero.

## Decision rule

Before collecting test results, freeze the task families, split manifest, two handoffs, minimum useful effect, failure handling and number of independent lineages. Size the run using separate pilot lineages. Stop at the registered count and report every lineage. If resources run out early, label the run incomplete.

For each handoff, compute **B minus A** in hidden utility per paired instance, average within family, then weight families equally within each lineage. Bootstrap whole independent lineages together with their nested pairs. Keep repeated probes out of the sample count. Report means, intervals, failures, costs and family-level regressions for both notebook settings.

As a proposed primary criterion, require the one-sided 95% lower bound to exceed **one utility point** at each handoff with blank notebooks. Require both handoffs to pass. A gain confined to inherited notes supports knowledge transfer. A disappearing or reversed advantage fails the recursive-improvement criterion. Even a pass would support a bounded effect of the tested agent system, leaving changes in model weights and long-run acceleration untested.
