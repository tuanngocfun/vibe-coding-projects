"""Replay the frozen JSON trace without importing model libraries."""
import json
import sys
from statistics import mean

from study import SEEDS, experiment, unique
from triage import START, cases, evaluate

METRICS = ["utility", "false_alarm", "missed", "repair", "accuracy"]
ARMS = ["base", "current", "A", "B", "placebo"]
CONTROLS = {"unchanged": START, "keep": None, "any_gain": [0, 0, 0]}


def verify(trace):
    if trace["version"] != 1 or trace["seeds"] != SEEDS:
        raise ValueError("unexpected run manifest")
    batches = iter(trace["batches"])

    class Recorded:
        def generate(self, prompts, limit):
            b = next(batches)
            outputs = []
            for c in b["calls"]:
                if not (type(c["input_tokens"]) is int and 0 < c["input_tokens"] <= 2048-limit
                        and type(c["output_tokens"]) is int and 0 < c["output_tokens"] <= limit):
                    raise ValueError("token limit violation")
                outputs.append({k:c[k] for k in ["raw", "input_tokens", "output_tokens"]})
            return outputs, b["seconds"]

    replay = experiment(Recorded(), SEEDS)
    if replay["batches"] != trace["batches"]:
        raise ValueError("ledger mismatch")
    return [call for batch in replay["batches"] for call in batch["calls"]]


def grade(trace, n=240):
    calls = verify(trace)
    policies = {c["key"]: c["decision"] for c in calls}
    results = []
    for gen in (1, 2):
        for family in ["held", "transfer"]:
            groups = {s:cases(s, f"{family}/{gen}", n) for s in SEEDS}
            for notebook in ["blank", "notes"]:
                lineages = []
                for s, rows in groups.items():
                    key = f"{s}/{notebook}/{gen}"
                    arms = {k:policies[key+"/"+k] for k in ARMS}
                    scores = {k:evaluate(rows, v) for k, v in {**arms, **CONTROLS}.items()}
                    scores["seed"] = s
                    lineages.append(scores)
                means = {arm:{m:mean(row[arm][m] for row in lineages) for m in METRICS}
                         for arm in ARMS + list(CONTROLS)}
                pairs = {}
                for effect, left, right in [("descendant", "B", "A"), ("direct", "current", "base"),
                                            ("noise", "placebo", "base")]:
                    values = [r[left]["utility"]-r[right]["utility"] for r in lineages]
                    pairs[effect] = dict(mean=mean(values), by_seed=values)
                results.append(dict(generation=gen, family=family, notebook=notebook,
                                    means=means, effects=pairs, lineages=lineages))
    return dict(cases_per_lineage=n, calls=len(calls), invalid=[c["key"] for c in calls if not c["valid"]],
                input_tokens=sum(c["input_tokens"] for c in calls),
                output_tokens=sum(c["output_tokens"] for c in calls), rows=results)


if __name__ == "__main__":
    with open(sys.argv[1]) as f:
        record = json.load(f, object_pairs_hook=unique)
    report = grade(record)
    with open(sys.argv[2], "x") as f:
        json.dump(report, f, indent=2, allow_nan=False)
        f.write("\n")
    print("calls, invalid, tokens", report["calls"], len(report["invalid"]),
          report["input_tokens"], report["output_tokens"])
    for row in report["rows"]:
        print(row["generation"], row["family"], row["notebook"],
              {k:round(v["mean"], 3) for k,v in row["effects"].items()})
