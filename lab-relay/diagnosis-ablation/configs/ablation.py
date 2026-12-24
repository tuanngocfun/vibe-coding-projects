"""Controlled Qwen3-14B diagnosis ablation for Lab Relay (dev seeds 88001-88016).

Addresses Astra 6.3 audit points A (sign/label), B (confounded wording/option order
and added statistical features), and D (canonical vs displayed-rotation selector
and 0.250 constant chance reference).
"""
import json
import sys
from pathlib import Path
from statistics import mean

sys.path.insert(0, str(Path(__file__).resolve().parent / "upstream"))
from check_probe_shift import select  # noqa: E402
from procedure import CONTEXT, ORDERS, WORLDS, evidence, sample  # noqa: E402
from triage import START  # noqa: E402

VERSION = "diagnosis-ablation-v1"
PRIMARY_SEEDS = tuple(range(88001, 88017))
CALIBRATION_SEEDS = tuple(range(86001, 86013))
TAU = 0.70  # pre-calibrated on 86001-86012; never refit on PRIMARY_SEEDS

ARMS = (
    "raw_none_first",
    "raw_none_last",
    "sum_orig_none_first",
    "sum_orig_none_last",
    "sum_flipped_sign",
    "sum_corr_only",
    "sum_corr_assisted",
)
OPTIONS = ("A", "B", "C", "none")
LIMITS = {arm: 16 for arm in ARMS}
JSON_SYSTEM = "Reply with one compact JSON object only. No markdown."

Q_NONE_FIRST = (
    '\nWhich probe channel is unreliable, if any? Return only {"channel":"<value>"} '
    'where <value> is one of none, A, B, C.'
)
Q_NONE_LAST = (
    '\nWhich probe channel is unreliable, if any? Return only {"channel":"<value>"} '
    'where <value> is one of A, B, C, none.'
)

SUM_ORIG_HEADER = (
    "Per-channel summary of the same 18 practice rows:\n"
    "channel | rows with probe > 8 | of those, rows where that repair had positive net payoff"
    " | mean probe on rows whose correct action is keep | correlation of probe with net payoff"
)
SUM_FLIPPED_HEADER = (
    "Per-channel summary of the same 18 practice rows:\n"
    "channel | rows with probe > 8 | of those, rows where that repair had positive net payoff"
    " | mean healthy safety margin (-probe on keep rows; higher is safer, negative means spurious positive probe)"
    " | correlation of probe with net payoff"
)
SUM_CORR_HEADER = (
    "Per-channel summary of the same 18 practice rows:\n"
    "channel | correlation of probe with net payoff"
)
ASSISTED_RULE = (
    '\nDecision rule: if every channel has correlation >= 0.70, return "none"; '
    'otherwise return the channel with the lowest correlation.'
)


def negate_clean(value):
    """Information-preserving negation that normalizes -0.0 to 0.0."""
    return 0.0 if value == 0 else -value


def fmt2(value):
    """Format to 2 decimal places without emitting '-0.00'."""
    v = 0.0 if value == 0 else float(value)
    return f"{v:.2f}"


def stats(seed, world, rotation):
    """Per presented channel: computed strictly from the 18 edit rows."""
    order = ORDERS[rotation]
    rows = sample(seed, world, "edit")
    out = []
    for i in order:
        probe = [r["gains"][i] for r in rows]
        pay = [r["test"][i + 1] - 1 - r["test"][0] for r in rows]
        fires = [k for k, p in enumerate(probe) if p > START[i]]
        healthy = [p for p, r in zip(probe, rows) if not r["fault"]]
        mp, mq = mean(probe), mean(pay)
        sp = sum((p - mp) ** 2 for p in probe) ** 0.5
        sq = sum((q - mq) ** 2 for q in pay) ** 0.5
        corr = sum((p - mp) * (q - mq) for p, q in zip(probe, pay)) / (sp * sq) if sp and sq else 0.0
        out.append(
            dict(
                fires=len(fires),
                fires_helpful=sum(pay[k] > 0 for k in fires),
                healthy_mean=round(mean(healthy), 2),
                corr=round(corr, 2),
            )
        )
    return out


def summary_orig_text(seed, world, rotation):
    lines = [SUM_ORIG_HEADER]
    for name, s in zip("ABC", stats(seed, world, rotation)):
        lines.append(
            f'{name} | {s["fires"]} | {s["fires_helpful"]} | {fmt2(s["healthy_mean"])} | {fmt2(s["corr"])}'
        )
    return "\n".join(lines)


def summary_flipped_text(seed, world, rotation):
    lines = [SUM_FLIPPED_HEADER]
    for name, s in zip("ABC", stats(seed, world, rotation)):
        neg_h = negate_clean(s["healthy_mean"])
        lines.append(
            f'{name} | {s["fires"]} | {s["fires_helpful"]} | {fmt2(neg_h)} | {fmt2(s["corr"])}'
        )
    return "\n".join(lines)


def summary_corr_text(seed, world, rotation):
    lines = [SUM_CORR_HEADER]
    for name, s in zip("ABC", stats(seed, world, rotation)):
        lines.append(f'{name} | {fmt2(s["corr"])}')
    return "\n".join(lines)


def prompt(key):
    seed, world, rotation, arm = key
    if arm == "raw_none_first":
        return CONTEXT + evidence(seed, world, rotation, "edit") + Q_NONE_FIRST
    if arm == "raw_none_last":
        return CONTEXT + evidence(seed, world, rotation, "edit") + Q_NONE_LAST
    if arm == "sum_orig_none_first":
        return CONTEXT + summary_orig_text(seed, world, rotation) + Q_NONE_FIRST
    if arm == "sum_orig_none_last":
        return CONTEXT + summary_orig_text(seed, world, rotation) + Q_NONE_LAST
    if arm == "sum_flipped_sign":
        return CONTEXT + summary_flipped_text(seed, world, rotation) + Q_NONE_LAST
    if arm == "sum_corr_only":
        return CONTEXT + summary_corr_text(seed, world, rotation) + Q_NONE_LAST
    if arm == "sum_corr_assisted":
        return CONTEXT + summary_corr_text(seed, world, rotation) + ASSISTED_RULE + Q_NONE_LAST
    raise ValueError(f"unknown arm: {arm}")


def system(arm):
    if arm not in ARMS:
        raise ValueError(f"unknown arm: {arm}")
    return JSON_SYSTEM


def decode(raw, arm):
    """All 7 arms require exactly one compact JSON object with key 'channel' in OPTIONS."""
    if arm not in ARMS:
        raise ValueError(f"unknown arm: {arm}")
    try:
        x = json.loads(raw.strip())
    except ValueError:
        return None
    if isinstance(x, dict) and set(x) == {"channel"} and x["channel"] in OPTIONS:
        return x["channel"]
    return None


def canonical(answer, rotation):
    """Map a presented option back to the canonical world name. None stays invalid."""
    if answer is None:
        return None
    if answer == "none":
        return "stable"
    return WORLDS[ORDERS[rotation]["ABC".index(answer)] + 1]


def keys(seeds=PRIMARY_SEEDS, arms=ARMS):
    return [(s, w, r, a) for a in arms for s in seeds for w in WORLDS for r in range(len(ORDERS))]


def min_healthy_worlds(seed, world, rotation=0):
    """Canonical world names tied for the lowest displayed healthy_mean."""
    st = stats(seed, world, rotation)
    order = ORDERS[rotation]
    low = min(s["healthy_mean"] for s in st)
    return {WORLDS[order[pos] + 1] for pos, s in enumerate(st) if s["healthy_mean"] == low}


# ----- scripted references (same 18 edit rows, no model) -----

def selector_answer_canonical(seed, world):
    """Upstream practice selector evaluated once in canonical order (0, 1, 2)."""
    p = select(sample(seed, world, "edit"))
    return "stable" if p == START else WORLDS[p.index(100) + 1]


def selector_answer_rotated(seed, world, rotation):
    """Upstream practice selector applied in the displayed rotation order (audit point D)."""
    order = ORDERS[rotation]
    items = sample(seed, world, "edit")
    alt = [
        dict(
            gains=[e["gains"][i] for i in order],
            fault=order.index(e["fault"] - 1) + 1 if e["fault"] else 0,
        )
        for e in items
    ]
    p = select(alt)
    return "stable" if p == START else WORLDS[order[p.index(100)] + 1]


def corr_rule(seed, world, tau=TAU, rotation=0):
    """Threshold rule using displayed rounded corr values."""
    order = ORDERS[rotation]
    s = stats(seed, world, rotation)
    j = min(range(3), key=lambda i: s[i]["corr"])
    return WORLDS[order[j] + 1] if s[j]["corr"] < tau else "stable"


def balanced(pairs):
    """pairs: iterable of (truth_world, pred_world_or_None). Mean recall across the 4 worlds."""
    pairs = list(pairs)
    return mean(mean(p == t for t2, p in pairs if t2 == t) for t in WORLDS)


def calibrate_tau():
    """Verify calibration on CALIBRATION_SEEDS (86001-86012) only."""
    grid = [x / 100 for x in range(-50, 101, 5)]
    score = {
        tau: balanced([(w, corr_rule(s, w, tau, rotation=0)) for s in CALIBRATION_SEEDS for w in WORLDS])
        for tau in grid
    }
    best = max(grid, key=lambda t: (score[t], -abs(t)))
    return best, score[best]
