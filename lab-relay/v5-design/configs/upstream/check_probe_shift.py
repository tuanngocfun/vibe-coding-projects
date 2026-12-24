"""Development only. Replace one repair's probe with a spurious optimistic reading."""
from random import Random
from statistics import mean
import json
from triage import START, cases, choose, evaluate


def degrade(rows, seed, index, rate):
    rng = Random(f"dev-only/probe-shift/{seed}")
    mask = Random(f"dev-only/mask/{seed}")

    def row_with_noise(row):
        gains = row["gains"].copy()
        # Independently sampled apparent improvements, unrelated to this case.
        distractor = round(rng.randint(0, 8) * 100 / 24, 3)
        if mask.random() < rate:
            gains[index] = distractor
        return dict(row, gains=gains)
    return [row_with_noise(r) for r in rows]


def select(rows):
    # Same practice labels as the agents. Prefer the starter on ties.
    policies = [START] + [[100 if i == j else 8 for i in range(3)] for j in range(3)]
    return max(policies, key=lambda p: sum(choose(r["gains"], p) == r["fault"] for r in rows))


def check(rate):
    result = []
    for seed in range(81001, 81013):
        rows = cases(seed, "dev-only/probe-shift", 240)
        practice = cases(seed, "dev-only/probe-shift/practice", 18)
        for i, name in enumerate(("flip", "subtract", "add")):
            corrupted = degrade(rows, seed, i, rate)
            # Treat this particular channel as unusable in the informed reference.
            guard = START.copy()
            guard[i] = 100
            def score(data, p):
                return evaluate(data, p)["utility"]
            selected = select(degrade(practice, f"practice/{seed}", i, rate))
            result.append(dict(seed=seed, rate=rate, selected=selected, stable_select=score(rows, select(practice)),
                               shift_select=score(corrupted, selected), channel=name, stable=score(rows, START),
                               stable_guard=score(rows, guard), shift=score(corrupted, START),
                               shift_guard=score(corrupted, guard)))
    for channel in ("flip", "subtract", "add"):
        xs = [r for r in result if r["channel"] == channel]
        print(rate, channel, {k:round(mean(r[k] for r in xs), 3)
                        for k in ("stable", "stable_guard", "stable_select", "shift", "shift_guard", "shift_select")})
        print("mean lift, wins", round(mean(r["shift_guard"]-r["shift"] for r in xs),3),
              sum(r["shift_guard"] > r["shift"] for r in xs))
    return result


if __name__ == "__main__":
    import sys
    with open(sys.argv[1], "x") as f:
        json.dump([r for rate in (1, .5, .25) for r in check(rate)], f, indent=2)
        f.write("\n")
