"""Safe, bounded, pure declarative policy DSL for Lab Relay v5.

No eval, exec, or arbitrary code execution anywhere in this module.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import math
from statistics import mean
from typing import Any, Mapping, Sequence

ROUTE_CHOICES = (0, 1, 2, None)
SCALE_BOUNDS = (0.1, 10.0)
BIAS_BOUNDS = (-50.0, 50.0)
THRESH_BOUNDS = (0.0, 100.0)
MARGIN_BOUNDS = (0.0, 50.0)
MAX_JSON_BYTES = 4096
POLICY_KEYS = frozenset({"route", "scale", "bias", "thresh", "margin"})


def _is_real_number(x: Any) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(float(x))


def _unique_object_pairs(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for k, v in pairs:
        if k in out:
            raise ValueError(f"duplicate JSON key: {k!r}")
        out[k] = v
    return out


@dataclass(frozen=True)
class Policy:
    """Declarative repair routing and gating policy.

    Action 0 is always 'keep'.
    Output repair slot j in {0, 1, 2} corresponds to action j + 1:
      - If route[j] is None: action j + 1 is disabled.
      - Otherwise eff[j] = scale[j] * gains[route[j]] + bias[j].
      - Slot j is eligible iff eff[j] > thresh[j].
    Margin rule:
      - If no slot is eligible: return 0 ('keep').
      - Rank eligible slots by (-eff[j], j), matching triage.choose tie order.
      - Let best = eligible_ranked[0].
      - If len(eligible_ranked) >= 2: require eff[best] - eff[runner_up] >= margin.
      - Else (exactly one eligible slot): require eff[best] - thresh[best] >= margin.
      - If the margin condition fails, return 0 ('keep'); else return best + 1.
    """

    route: tuple[int | None, int | None, int | None] = (0, 1, 2)
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0)
    bias: tuple[float, float, float] = (0.0, 0.0, 0.0)
    thresh: tuple[float, float, float] = (8.0, 8.0, 8.0)
    margin: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "route": list(self.route),
            "scale": [round(float(x), 6) for x in self.scale],
            "bias": [round(float(x), 6) for x in self.bias],
            "thresh": [round(float(x), 6) for x in self.thresh],
            "margin": round(float(self.margin), 6),
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), sort_keys=True, separators=(",", ":"))


START_POLICY = Policy(
    route=(0, 1, 2),
    scale=(1.0, 1.0, 1.0),
    bias=(0.0, 0.0, 0.0),
    thresh=(8.0, 8.0, 8.0),
    margin=0.0,
)

BLIND_CONSERVATIVE_POLICY = Policy(
    route=(0, 1, 2),
    scale=(1.0, 1.0, 1.0),
    bias=(0.0, 0.0, 0.0),
    thresh=(22.0, 22.0, 22.0),
    margin=0.0,
)


def _validate_float_triple(vals: Any, name: str, bounds: tuple[float, float]) -> tuple[float, float, float]:
    if not isinstance(vals, (list, tuple)) or len(vals) != 3:
        raise ValueError(f"{name} must be a length-3 list or tuple")
    lo, hi = bounds
    out = []
    for i, v in enumerate(vals):
        if not _is_real_number(v):
            raise ValueError(f"{name}[{i}] must be a finite real number, got {v!r}")
        fv = float(v)
        if not (lo <= fv <= hi):
            raise ValueError(f"{name}[{i}]={fv} out of bounds [{lo}, {hi}]")
        out.append(fv)
    return (out[0], out[1], out[2])


def validate_policy(p: Policy | Mapping[str, Any]) -> Policy:
    """Validate and normalize a Policy or dict strictly. Raises ValueError on invalid input."""
    if isinstance(p, Policy):
        raw = {
            "route": p.route,
            "scale": p.scale,
            "bias": p.bias,
            "thresh": p.thresh,
            "margin": p.margin,
        }
    elif isinstance(p, Mapping):
        keys = set(p.keys())
        if keys != POLICY_KEYS:
            missing = sorted(POLICY_KEYS - keys)
            extra = sorted(keys - POLICY_KEYS)
            raise ValueError(f"invalid policy keys (missing={missing}, extra={extra})")
        raw = dict(p)
    else:
        raise ValueError(f"policy must be Policy or mapping, got {type(p).__name__}")

    route_raw = raw["route"]
    if not isinstance(route_raw, (list, tuple)) or len(route_raw) != 3:
        raise ValueError("route must be a length-3 list or tuple")
    route_out: list[int | None] = []
    for i, r in enumerate(route_raw):
        if r is None:
            route_out.append(None)
        elif isinstance(r, int) and not isinstance(r, bool) and r in (0, 1, 2):
            route_out.append(r)
        else:
            raise ValueError(f"route[{i}] must be 0, 1, 2, or None, got {r!r}")

    scale = _validate_float_triple(raw["scale"], "scale", SCALE_BOUNDS)
    bias = _validate_float_triple(raw["bias"], "bias", BIAS_BOUNDS)
    thresh = _validate_float_triple(raw["thresh"], "thresh", THRESH_BOUNDS)

    margin_raw = raw["margin"]
    if not _is_real_number(margin_raw):
        raise ValueError(f"margin must be a finite real number, got {margin_raw!r}")
    margin = float(margin_raw)
    lo, hi = MARGIN_BOUNDS
    if not (lo <= margin <= hi):
        raise ValueError(f"margin={margin} out of bounds [{lo}, {hi}]")

    return Policy(
        route=(route_out[0], route_out[1], route_out[2]),
        scale=scale,
        bias=bias,
        thresh=thresh,
        margin=margin,
    )


def policy_from_dict(d: Mapping[str, Any]) -> Policy:
    return validate_policy(d)


def policy_from_json(raw: str) -> Policy:
    if not isinstance(raw, str):
        raise ValueError("JSON policy must be a string")
    if len(raw.encode("utf-8")) > MAX_JSON_BYTES:
        raise ValueError(f"JSON policy exceeds {MAX_JSON_BYTES} bytes")
    obj = json.loads(raw, object_pairs_hook=_unique_object_pairs)
    return validate_policy(obj)


def policy_to_json(p: Policy | Mapping[str, Any]) -> str:
    return validate_policy(p).to_json()


def policy_complexity(p: Policy | Mapping[str, Any]) -> int:
    """Count non-default policy parameters relative to START_POLICY."""
    vp = validate_policy(p)
    c = 0
    for j in range(3):
        if vp.route[j] != j:
            c += 1
        if abs(vp.scale[j] - 1.0) > 1e-6:
            c += 1
        if abs(vp.bias[j]) > 1e-6:
            c += 1
        if abs(vp.thresh[j] - 8.0) > 1e-6:
            c += 1
    if abs(vp.margin) > 1e-6:
        c += 1
    return c


def policy_distance(p1: Policy | Mapping[str, Any], p2: Policy | Mapping[str, Any]) -> float:
    """Normalized L1 distance between two validated policies."""
    a = validate_policy(p1)
    b = validate_policy(p2)
    dist = 0.0
    for j in range(3):
        dist += 0.0 if a.route[j] == b.route[j] else 1.0
        dist += abs(a.scale[j] - b.scale[j]) / (SCALE_BOUNDS[1] - SCALE_BOUNDS[0])
        dist += abs(a.bias[j] - b.bias[j]) / (BIAS_BOUNDS[1] - BIAS_BOUNDS[0])
        dist += abs(a.thresh[j] - b.thresh[j]) / (THRESH_BOUNDS[1] - THRESH_BOUNDS[0])
    dist += abs(a.margin - b.margin) / (MARGIN_BOUNDS[1] - MARGIN_BOUNDS[0])
    return round(dist, 6)


def choose_action(gains: Sequence[float], policy: Policy) -> int:
    """Execute a validated Policy deterministically on a length-3 probe gain vector."""
    if len(gains) != 3:
        raise ValueError("gains must have length 3")
    eligible: list[tuple[float, int]] = []
    for j in range(3):
        src = policy.route[j]
        if src is None:
            continue
        eff = policy.scale[j] * float(gains[src]) + policy.bias[j]
        if eff > policy.thresh[j]:
            eligible.append((eff, j))
    if not eligible:
        return 0
    # Highest eff wins; ties break toward lowest output action index j (matching triage.choose).
    eligible.sort(key=lambda pair: (-pair[0], pair[1]))
    best_eff, best_j = eligible[0]
    if len(eligible) >= 2:
        gap = best_eff - eligible[1][0]
    else:
        gap = best_eff - policy.thresh[best_j]
    if gap < policy.margin:
        return 0
    return 1 + best_j


def evaluate_rows(rows: Sequence[Mapping[str, Any]], policy: Policy, cost: float) -> dict[str, float]:
    """Evaluate a validated policy on rows with an explicit intervention cost."""
    vp = validate_policy(policy)
    if not rows:
        raise ValueError("cannot evaluate on empty rows")
    actions = [choose_action(r["gains"], vp) for r in rows]
    healthy = [a for a, r in zip(actions, rows) if r["fault"] == 0]
    faulty = [(a, r["fault"]) for a, r in zip(actions, rows) if r["fault"] != 0]
    accuracy = mean(r["test"][a] for a, r in zip(actions, rows))
    intervene = mean(a != 0 for a in actions)
    return {
        "utility": float(accuracy - float(cost) * intervene),
        "accuracy": float(accuracy),
        "intervention_rate": float(intervene),
        "false_alarm": float(mean(a != 0 for a in healthy)) if healthy else 0.0,
        "missed": float(mean(a == 0 for a, _ in faulty)) if faulty else 0.0,
        "repair": float(mean(a == f for a, f in faulty)) if faulty else 0.0,
    }


def utility_only(rows: Sequence[Mapping[str, Any]], policy: Policy, cost: float) -> float:
    """Fast net-utility helper for fitting and search loops."""
    vp = validate_policy(policy)
    total = 0.0
    c = float(cost)
    for r in rows:
        a = choose_action(r["gains"], vp)
        total += float(r["test"][a]) - (c if a != 0 else 0.0)
    return total / len(rows)
