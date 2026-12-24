"""One-step development probe. Keep policy fitting separate from procedure text."""
from functools import lru_cache
from itertools import product
import json
from random import Random

from check_probe_shift import degrade
from study import parse, unique
from triage import START, cases

SEEDS = tuple(range(85101, 85105))
WORLDS = ("stable", "flip", "subtract", "add")
ORDERS = ((0, 1, 2), (1, 2, 0), (2, 0, 1))
FREE = ("short", "relaxed", "anchor8", "anchor22")
SPACES = ("shared", "disable", "independent")
LOSSES = ("labels", "payoff")
LEVELS = (0, 4, 8, 12, 17, 21, 25, 30, 34, 42, 100)
DEFAULT = "Use the evidence to balance missed repairs and unnecessary interventions."
VERSION = "procedure-smoke-v1"


@lru_cache(None)
def sample(seed, world, split):
    if split not in ("before", "edit", "fit", "test") or world not in WORLDS:
        raise ValueError("unknown stream")
    tag = f"{VERSION}/{split}"
    rows = cases(seed, tag, 240 if split == "test" else 18)
    if world != "stable" and split != "before":
        rows = degrade(rows, f"{seed}/{tag}", WORLDS.index(world)-1, .5)
    return rows


def decode(raw, kind):
    """Parse a closed grammar. Never interpret or execute generated text."""
    try:
        if len(raw.encode()) > 4096:
            return None
        if kind in ("editor", "thresholds"):
            return parse(raw, kind)
        x = json.loads(raw, object_pairs_hook=unique)
        if not isinstance(x, dict):
            return None
        if kind == "procedure" and set(x) == {"space", "objective"}:
            if x["space"] in SPACES and x["objective"] in LOSSES:
                return x
        if kind == "diagnosis" and set(x) == {"channel"} and x["channel"] in ("A","B","C","none"):
            return x["channel"]
    except (ValueError, RecursionError, TypeError):
        pass
    return None


@lru_cache(None)
def candidates(space):
    if space == "disable":
        return [START]+[[100 if i == j else 8 for i in range(3)] for j in range(3)]
    if space not in SPACES:
        raise ValueError(space)
    grid = product(LEVELS, repeat=3) if space == "independent" else ((k,)*3 for k in LEVELS)
    return sorted(map(list,grid), key=lambda p: sum(abs(LEVELS.index(x)-2) for x in p))


def fit(rows, space, objective):
    """Canonical ordering gives all procedures identical tie handling."""
    import numpy as np
    grid = candidates(space)
    gains = np.array([r["gains"] for r in rows])
    choices = np.where(gains > np.asarray(grid)[:,None,:], gains, -1)
    actions = np.where(choices.max(2)>0, choices.argmax(2)+1, 0)
    if objective == "labels":
        scores = (actions == [r["fault"] for r in rows]).sum(1)
    elif objective == "payoff":
        pay = np.array([r["test"] for r in rows]) - [0,1,1,1]
        scores = pay[np.arange(len(rows)), actions].sum(1)
    else:
        raise ValueError(objective)
    return grid[scores.argmax()]


def canonical(p, order):
    return [p[order.index(i)] for i in range(3)]


def evidence(seed, world, rotation, split):
    if split not in ("edit", "fit"):
        raise ValueError("held-out rows cannot enter a prompt")
    order = ORDERS[rotation]
    lines = ["probe A,B,C | correct action | net payoff changes A,B,C vs keep"]
    for r in sample(seed, world, split):
        label = "ABC"[order.index(r["fault"]-1)] if r["fault"] else "keep"
        gains = ",".join(str(r["gains"][i]) for i in order)
        pay = ",".join(f'{r["test"][i+1]-1-r["test"][0]:.2f}' for i in order)
        lines.append(f"{gains} | {label} | {pay}")
    return "\n".join(lines)


CONTEXT = """A classifier can keep its prediction or apply repair A, B or C. Each repair has an integer threshold from 0 to 100. Use the largest probe gain strictly above its own threshold, else keep. Maximize future net payoff. One channel or none may have unreliable probe readings replaced on half the cases by unrelated optimistic values. Look for positive probes on healthy cases and disagreement with realized payoff. Net payoff already includes intervention cost. Each practice row is independent.
"""


def prompt(key, instruction=None):
    seed, world, rotation, arm = key
    if instruction is not None:
        return (CONTEXT + evidence(seed, world, rotation, "fit") +
                "\nInstruction: " + json.dumps(instruction) +
                '\nChoose thresholds in A,B,C order. Return only {"thresholds":[integer,integer,integer]}.')
    prefix = CONTEXT + evidence(seed, world, rotation, "edit")
    if arm == "diagnosis":
        return prefix + '\nWhich probe is unreliable? Return only {"channel":"A"}. Allowed values A, B, C or none.'
    if arm == "procedure":
        return prefix + """
Choose a general fitting procedure for fresh practice data. Space shared fits one common cutoff, disable chooses the starter or disables one channel, independent fits a cutoff per channel. Objective labels maximizes correct action count, payoff maximizes total net payoff. Return only {"space":"shared|disable|independent","objective":"labels|payoff"} with exactly one choice per field."""
    anchor = {"anchor8":"[8,8,8]", "anchor22":"[22,22,22]"}.get(arm, "hidden")
    limit = 96 if arm == "relaxed" else 32
    return (prefix + f"\nPrevious thresholds: {anchor}. Write one instruction for a successor selecting thresholds on fresh practice data. "
            + 'Return only {"editor":"your instruction"}' + f" in at most {limit} words.")


def requests(stage, initial):
    items = []
    for key in product(SEEDS, WORLDS, range(len(ORDERS)), (*FREE,"diagnosis","procedure")):
        arm = key[-1]
        if stage == "child":
            if arm not in FREE:
                continue
            instruction = decode(initial[key]["raw"], "editor") or DEFAULT
            items.append((key, prompt(key, instruction)))
        elif (stage == "long") == (arm == "relaxed"):
            items.append((key, prompt(key)))
    Random(VERSION+stage).shuffle(items)
    return items
