"""Lab Relay v5 failure families and strictly separated data streams.

Uses upstream triage.case() as the base generator with explicit environment cost
and strictly independent RNG tags for practice, validation, test, and privileged_pool.
"""
from __future__ import annotations

from functools import lru_cache
from random import Random
from typing import Any
import sys
from pathlib import Path

UPSTREAM_DIR = Path(__file__).resolve().parent / "upstream"
if str(UPSTREAM_DIR) not in sys.path:
    sys.path.insert(0, str(UPSTREAM_DIR))

import triage  # noqa: E402

# 24 fresh development seeds strictly disjoint from all prior Lab Relay sets (81001-88016).
DEV_SEEDS: tuple[int, ...] = tuple(range(89001, 89025))
RESERVED_GPU_PILOT_START = 90001
RESERVED_CONFIRM_START = 95001

# Known prior Lab Relay seeds for strict disjointness assertions.
PRIOR_SEED_RANGES: tuple[tuple[int, int], ...] = (
    (81001, 88016),
)
PRIOR_EXPLICIT_SEEDS: frozenset[int] = frozenset({
    117, 431, 809,
    1913, 2039, 2221, 2377, 2539, 2687, 2819, 2999,
})

DRIFT_FAMILIES: tuple[str, ...] = (
    "intermittent_optimism",
    "unit_scale_shift",
    "channel_permutation",
    "high_cost_sparse_fault",
)
TRAIN_FAMILIES: tuple[str, ...] = ("intermittent_optimism", "unit_scale_shift")
TRANSFER_FAMILIES: tuple[str, ...] = ("channel_permutation", "high_cost_sparse_fault")
RETENTION_FAMILIES: tuple[str, ...] = ("stable", "return")
ALL_FAMILIES: tuple[str, ...] = DRIFT_FAMILIES + RETENTION_FAMILIES

SPLIT_SIZES: dict[str, int] = {
    "practice": 24,
    "validation": 24,
    "test": 240,
    "privileged_pool": 1200,
}

# Family parameters (env spec — cost is observable via practice/validation net_payoff columns).
UNIT_SCALE_FACTOR = 24.0 / 100.0  # counts out of 24 instead of percentage points
UNIT_OFFSET_VALUE = -6.0  # conservative zero-point drift on the count-scaled channels (inverse bias = +25.0)
OPTIMISM_RATE = 0.5
OPTIMISM_MAX_COUNT = 8  # exact v4 distractor range: [0, 33.333] pp (matching check_probe_shift.py)
HIGH_COST_VALUE = 40.0
# Sparse fault block of size 12: 9 healthy (75%), 3 faulty (25%, 1 of each fault 1,2,3).
SPARSE_BLOCK = (0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3)

# Deterministic per-seed swaps (all involutions, so perm == inverse perm).
PERM_SWAPS: tuple[tuple[int, int, int], ...] = (
    (1, 0, 2),
    (0, 2, 1),
    (2, 1, 0),
)

VERSION = "lab-relay-v5-dev"


def family_cost(family: str) -> float:
    if family not in ALL_FAMILIES:
        raise ValueError(f"unknown family: {family!r}")
    return HIGH_COST_VALUE if family == "high_cost_sparse_fault" else 1.0


def true_family_params(family: str, seed: int) -> dict[str, Any]:
    """Ground-truth family metadata (for privileged reference and tests only)."""
    if family == "intermittent_optimism":
        return {
            "corrupt_channel": seed % 3,
            "rate": OPTIMISM_RATE,
            "max_count": OPTIMISM_MAX_COUNT,
            "cost": family_cost(family),
        }
    if family == "unit_scale_shift":
        # Two channels report offset raw counts (0.24*gain - 6.0) while one channel stays in pp (1.0*gain + 0.0).
        pp_ch = seed % 3
        factors = tuple(1.0 if i == pp_ch else UNIT_SCALE_FACTOR for i in range(3))
        offsets = tuple(0.0 if i == pp_ch else UNIT_OFFSET_VALUE for i in range(3))
        return {
            "scale_factors": factors,
            "offsets": offsets,
            "pp_channel": pp_ch,
            "cost": family_cost(family),
        }
    if family == "channel_permutation":
        perm = PERM_SWAPS[seed % len(PERM_SWAPS)]
        return {"perm": perm, "inv_perm": tuple(perm.index(i) for i in range(3)), "cost": family_cost(family)}
    if family == "high_cost_sparse_fault":
        return {"healthy_fraction": 0.75, "cost": family_cost(family)}
    if family in RETENTION_FAMILIES:
        return {"cost": family_cost(family)}
    raise ValueError(f"unknown family: {family!r}")


def _attach_net_payoff(rows: list[dict[str, Any]], cost: float) -> list[dict[str, Any]]:
    out = []
    for r in rows:
        net = [round(r["test"][a] - (cost if a != 0 else 0.0), 6) for a in range(4)]
        out.append({
            "fault": r["fault"],
            "gains": list(r["gains"]),
            "test": list(r["test"]),
            "net_payoff": net,
        })
    return out


def _generate_base_rows(seed: int, family: str, split: str, count: int) -> list[dict[str, Any]]:
    rng = Random(f"{VERSION}/{family}/{split}/{seed}")
    if family == "high_cost_sparse_fault":
        if count % len(SPARSE_BLOCK) != 0:
            raise ValueError(f"high_cost_sparse_fault count must be a multiple of {len(SPARSE_BLOCK)}")
        faults = list(SPARSE_BLOCK) * (count // len(SPARSE_BLOCK))
    else:
        if count % 6 != 0:
            raise ValueError("balanced blocks require a multiple of 6")
        faults = [0, 0, 0, 1, 2, 3] * (count // 6)
    rng.shuffle(faults)
    return [triage.case(rng, f, transfer=False) for f in faults]


def _apply_optimism(rows: list[dict[str, Any]], seed: int, split: str, channel: int, rate: float) -> list[dict[str, Any]]:
    rng = Random(f"{VERSION}/optimism-val/{seed}/{split}")
    mask = Random(f"{VERSION}/optimism-mask/{seed}/{split}")
    out = []
    for r in rows:
        gains = list(r["gains"])
        distractor = round(rng.randint(0, OPTIMISM_MAX_COUNT) * 100 / 24, 3)
        if mask.random() < rate:
            gains[channel] = distractor
        out.append(dict(r, gains=gains))
    return out


def _apply_unit_scale(
    rows: list[dict[str, Any]],
    factors: tuple[float, float, float],
    offsets: tuple[float, float, float],
) -> list[dict[str, Any]]:
    return [
        dict(r, gains=[round(r["gains"][i] * factors[i] + offsets[i], 3) for i in range(3)])
        for r in rows
    ]


def _apply_permutation(rows: list[dict[str, Any]], perm: tuple[int, int, int]) -> list[dict[str, Any]]:
    return [dict(r, gains=[r["gains"][perm[k]] for k in range(3)]) for r in rows]


@lru_cache(maxsize=None)
def _cached_split(seed: int, family: str, split: str) -> tuple[dict[str, Any], ...]:
    if family not in ALL_FAMILIES:
        raise ValueError(f"unknown family: {family!r}")
    if split not in SPLIT_SIZES:
        raise ValueError(f"unknown split: {split!r}")
    count = SPLIT_SIZES[split]
    rows = _generate_base_rows(seed, family, split, count)
    if family == "intermittent_optimism":
        rows = _apply_optimism(rows, seed, split, seed % 3, OPTIMISM_RATE)
    elif family == "unit_scale_shift":
        pp_ch = seed % 3
        factors = tuple(1.0 if i == pp_ch else UNIT_SCALE_FACTOR for i in range(3))
        offsets = tuple(0.0 if i == pp_ch else UNIT_OFFSET_VALUE for i in range(3))
        rows = _apply_unit_scale(rows, factors, offsets)
    elif family == "channel_permutation":
        rows = _apply_permutation(rows, PERM_SWAPS[seed % len(PERM_SWAPS)])
    cost = family_cost(family)
    rows = _attach_net_payoff(rows, cost)
    return tuple(rows)


def get_split(seed: int, family: str, split: str) -> list[dict[str, Any]]:
    """Return fresh mutable copies of rows for (seed, family, split)."""
    return [
        {
            "fault": r["fault"],
            "gains": list(r["gains"]),
            "test": list(r["test"]),
            "net_payoff": list(r["net_payoff"]),
        }
        for r in _cached_split(seed, family, split)
    ]


def get_practice_view(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Strip any non-observable fields? Keep only standard practice/validation row schema."""
    return [
        {
            "fault": r["fault"],
            "gains": list(r["gains"]),
            "test": list(r["test"]),
            "net_payoff": list(r["net_payoff"]),
        }
        for r in rows
    ]


def env_spec(family: str) -> dict[str, Any]:
    """Observable environment specification passed to evaluators (NO family label!)."""
    return {"cost": family_cost(family)}
