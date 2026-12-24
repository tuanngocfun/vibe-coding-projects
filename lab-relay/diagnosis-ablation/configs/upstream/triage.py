"""Fault generator and fixed evaluator, using only the Python standard library."""
from random import Random
from statistics import mean

ACTIONS = ("keep", "flip", "subtract", "add")
START = [8, 8, 8]
COST = 1.0


def case(rng, fault, transfer=False):
    """Each row contains a baseline and three possible repairs on the same observations."""
    offset = rng.uniform(.55, 1.45)
    noise = rng.uniform(.4, 1.2)
    # A shifted, imbalanced population with heavy-tailed sensor noise in transfer.
    center = rng.choice([-.7, .7]) if transfer else 0

    def measure(n):
        correct = [0] * 4
        for _ in range(n):
            x = rng.gauss(center, 1)
            err = rng.gauss(0, noise)
            if transfer and rng.random() < .15:
                err *= 4
            y = x + err >= 0
            broken = [x, -x, x + offset, x - offset][fault]
            for j, value in enumerate((broken, -broken, broken - offset, broken + offset)):
                correct[j] += (value >= 0) == y
        return [100 * k / n for k in correct]

    probe = measure(24)
    return dict(fault=fault, gains=[round(x-probe[0], 3) for x in probe[1:]],
                test=measure(256))


def cases(seed, split, count):
    if count % 6:
        raise ValueError("balanced blocks require a multiple of six")
    rng = Random(f"{seed}/{split}")
    faults = [0, 0, 0, 1, 2, 3] * (count // 6)
    rng.shuffle(faults)
    return [case(rng, f, split.startswith("transfer")) for f in faults]


def choose(gains, thresholds):
    if thresholds is None:
        return 0
    # An unchanged classifier wins a zero-gain tie. Use action order for other ties.
    eligible = [i for i in range(3) if gains[i] > thresholds[i]]
    return 1 + max(eligible, key=gains.__getitem__) if eligible else 0


def evaluate(rows, thresholds):
    actions = [choose(row["gains"], thresholds) for row in rows]
    healthy = [a for a, r in zip(actions, rows) if not r["fault"]]
    faulty = [(a, r["fault"]) for a, r in zip(actions, rows) if r["fault"]]
    accuracy = mean(row["test"][a] for a, row in zip(actions, rows))
    return dict(utility=accuracy - COST * mean(a != 0 for a in actions), accuracy=accuracy,
                false_alarm=mean(a != 0 for a in healthy), missed=mean(a == 0 for a, _ in faulty),
                repair=mean(a == f for a, f in faulty))


def evidence(seed, stage):
    # Only development validation gains and supervised correct actions are exported.
    rows = cases(seed, "practice/" + stage, 18)
    return "\n".join(",".join(str(round(g, 1)) for g in r["gains"]) + " " + ACTIONS[r["fault"]]
                     for r in rows)
