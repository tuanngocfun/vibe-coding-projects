"""Fixed, deterministic perception interface for Lab Relay v5.

Consumes ONLY practice rows (never held-out test rows, never hidden family labels).
Produces clean per-channel and regime diagnostics for policies and LLM editors.
"""
from __future__ import annotations

from itertools import permutations
import math
from statistics import median
from typing import Any, Mapping, Sequence

import numpy as np

from policy_dsl import START_POLICY, evaluate_rows


def _pearson(x: np.ndarray, y: np.ndarray) -> float:
    if len(x) < 2:
        return 0.0
    xs = x - x.mean()
    ys = y - y.mean()
    denom = float(math.sqrt(float(np.dot(xs, xs) * np.dot(ys, ys))))
    if denom <= 1e-12:
        return 0.0
    val = float(np.dot(xs, ys)) / denom
    return max(-1.0, min(1.0, val))


def _ols_slope_intercept(x: np.ndarray, y: np.ndarray) -> tuple[float, float]:
    if len(x) < 2:
        return (0.0, 0.0)
    xm = float(x.mean())
    ym = float(y.mean())
    xs = x - xm
    denom = float(np.dot(xs, xs))
    if denom <= 1e-12:
        return (0.0, ym)
    slope = float(np.dot(xs, y - ym)) / denom
    intercept = ym - slope * xm
    return (slope, intercept)


def infer_cost(practice_rows: Sequence[Mapping[str, Any]]) -> float:
    """Infer intervention cost empirically from practice rows' net_payoff columns."""
    diffs: list[float] = []
    for r in practice_rows:
        if "net_payoff" not in r:
            raise ValueError("practice row missing 'net_payoff' required to infer cost")
        for j in range(3):
            diffs.append(float(r["test"][j + 1]) - float(r["net_payoff"][j + 1]))
    if not diffs:
        raise ValueError("no rows to infer cost")
    return round(float(median(diffs)), 6)


def best_bijective_route(corr_matrix: Sequence[Sequence[float]]) -> tuple[int, int, int]:
    """Return permutation mapping action slot j -> probe channel maximizing sum of correlations."""
    best_perm = (0, 1, 2)
    best_score = sum(float(corr_matrix[j][best_perm[j]]) for j in range(3))
    for perm in permutations((0, 1, 2)):
        score = sum(float(corr_matrix[j][perm[j]]) for j in range(3))
        if score > best_score + 1e-9:
            best_score = score
            best_perm = perm
    return best_perm


def diagnose(practice_rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Compute deterministic diagnostics strictly from practice_rows."""
    if not practice_rows:
        raise ValueError("practice_rows must be non-empty")

    cost = infer_cost(practice_rows)
    n = len(practice_rows)
    gains = np.array([r["gains"] for r in practice_rows], dtype=np.float64)
    faults = np.array([int(r["fault"]) for r in practice_rows], dtype=np.int64)
    pay = np.array([r["test"] for r in practice_rows], dtype=np.float64)
    delta_pay = pay[:, 1:] - pay[:, :1]

    # Full 3x3 cross-channel correlation and OLS slope/intercept matrices:
    # Entry [j][c] relates output action slot j (repair j+1) to source probe channel c.
    corr_matrix: list[list[float]] = []
    slope_matrix: list[list[float]] = []
    intercept_matrix: list[list[float]] = []
    for j in range(3):
        c_row = []
        s_row = []
        b_row = []
        for c in range(3):
            c_row.append(round(_pearson(gains[:, c], delta_pay[:, j]), 4))
            sl, ic = _ols_slope_intercept(gains[:, c], delta_pay[:, j])
            s_row.append(round(sl, 4))
            b_row.append(round(ic, 4))
        corr_matrix.append(c_row)
        slope_matrix.append(s_row)
        intercept_matrix.append(b_row)

    diag_corr = [corr_matrix[j][j] for j in range(3)]
    diag_slope = [slope_matrix[j][j] for j in range(3)]
    diag_intercept = [intercept_matrix[j][j] for j in range(3)]
    best_perm = best_bijective_route(corr_matrix)
    routed_corr = [corr_matrix[j][best_perm[j]] for j in range(3)]
    routed_slope = [slope_matrix[j][best_perm[j]] for j in range(3)]
    routed_intercept = [intercept_matrix[j][best_perm[j]] for j in range(3)]
    perm_corr_gain = round(sum(routed_corr) - sum(diag_corr), 4)

    argmax_route = [max(range(3), key=lambda c: corr_matrix[j][c]) for j in range(3)]

    # Healthy-case statistics per probe channel c.
    healthy_mask = faults == 0
    n_healthy = int(healthy_mask.sum())
    if n_healthy > 0:
        hg = gains[healthy_mask]
        healthy_spur_fire_8 = [round(float((hg[:, c] > 8.0).mean()), 4) for c in range(3)]
        healthy_pos_rate = [round(float((hg[:, c] > 0.0).mean()), 4) for c in range(3)]
        healthy_mean_gain = [round(float(hg[:, c].mean()), 4) for c in range(3)]
        healthy_std_gain = [round(float(hg[:, c].std()), 4) for c in range(3)]
    else:
        healthy_spur_fire_8 = [0.0, 0.0, 0.0]
        healthy_pos_rate = [0.0, 0.0, 0.0]
        healthy_mean_gain = [0.0, 0.0, 0.0]
        healthy_std_gain = [0.0, 0.0, 0.0]

    # Per-channel gain scale distribution.
    gain_abs_p90 = [round(float(np.percentile(np.abs(gains[:, c]), 90)), 4) for c in range(3)]
    gain_max = [round(float(gains[:, c].max()), 4) for c in range(3)]
    gain_std = [round(float(gains[:, c].std()), 4) for c in range(3)]

    # Robust median active slope (using routed channel pairing where correlation is strong).
    active_slopes = [routed_slope[j] for j in range(3) if routed_corr[j] >= 0.35 and routed_slope[j] > 0.0]
    median_active_slope = round(float(median(active_slopes)), 4) if active_slopes else 1.0

    # Fault-specific true gain slope proxy: median(delta_pay / gain) on true-fault rows with |gain| > 0.5
    ratio_estimates: list[float] = []
    for j in range(3):
        c = best_perm[j]
        mask = (faults == (j + 1)) & (gains[:, c] > 0.5) & (delta_pay[:, j] > 1.0)
        if mask.any():
            ratio_estimates.extend((delta_pay[mask, j] / gains[mask, c]).tolist())
    median_fault_gain_ratio = round(float(median(ratio_estimates)), 4) if ratio_estimates else median_active_slope

    fault_counts = [int((faults == k).sum()) for k in range(4)]
    fault_prevalence = round(float((faults != 0).mean()), 4)

    baseline = evaluate_rows(practice_rows, START_POLICY, cost)
    baseline_rounded = {k: round(float(v), 4) for k, v in baseline.items()}

    # Purely empirical regime flags (NOT ground-truth labels; useful for summary readability).
    unreliable_channels = [
        j for j in range(3)
        if (healthy_spur_fire_8[best_perm[j]] >= 0.15) or (routed_corr[j] < 0.45)
    ]

    return {
        "n_rows": n,
        "inferred_cost": cost,
        "fault_counts": fault_counts,
        "fault_prevalence": fault_prevalence,
        "healthy_fraction": round(1.0 - fault_prevalence, 4),
        "corr_matrix": corr_matrix,
        "slope_matrix": slope_matrix,
        "intercept_matrix": intercept_matrix,
        "diag_corr": diag_corr,
        "diag_slope": diag_slope,
        "diag_intercept": diag_intercept,
        "best_bijective_route": list(best_perm),
        "argmax_route": argmax_route,
        "routed_corr": routed_corr,
        "routed_slope": routed_slope,
        "routed_intercept": routed_intercept,
        "perm_corr_gain": perm_corr_gain,
        "healthy_spur_fire_rate_8": healthy_spur_fire_8,
        "healthy_pos_rate": healthy_pos_rate,
        "healthy_mean_gain": healthy_mean_gain,
        "healthy_std_gain": healthy_std_gain,
        "gain_abs_p90": gain_abs_p90,
        "gain_max": gain_max,
        "gain_std": gain_std,
        "median_active_slope": median_active_slope,
        "median_fault_gain_ratio": median_fault_gain_ratio,
        "flagged_unreliable_slots": unreliable_channels,
        "baseline_start": baseline_rounded,
    }


def format_diagnostics(diag: Mapping[str, Any]) -> str:
    """Format deterministic diagnostics into a compact prompt-ready text block."""
    cm = diag["corr_matrix"]
    sm = diag["slope_matrix"]
    lines = [
        f"Practice diagnostics (n={diag['n_rows']}, cost={diag['inferred_cost']}, fault_prev={diag['fault_prevalence']:.3f}, fault_counts={diag['fault_counts']}):",
        "Cross-channel corr[action_slot][probe_ch] (rows: flip, sub, add; cols: p0, p1, p2):",
        f"  flip: {cm[0]}  sub: {cm[1]}  add: {cm[2]}",
        f"  best_bijective_route={diag['best_bijective_route']} (corr_gain_vs_diag={diag['perm_corr_gain']:+.4f})",
        "Cross-channel OLS slope[action_slot][probe_ch]:",
        f"  flip: {sm[0]}  sub: {sm[1]}  add: {sm[2]}",
        f"  routed_corr={diag['routed_corr']}, routed_slope={diag['routed_slope']}, routed_intercept={diag['routed_intercept']}",
        f"  median_active_slope={diag['median_active_slope']:.4f}, median_fault_gain_ratio={diag['median_fault_gain_ratio']:.4f}",
        f"Healthy probe stats (p0, p1, p2): spur_fire_gt8={diag['healthy_spur_fire_rate_8']}, mean={diag['healthy_mean_gain']}, std={diag['healthy_std_gain']}",
        f"Probe scale stats (p0, p1, p2): abs_p90={diag['gain_abs_p90']}, max={diag['gain_max']}",
        f"START_POLICY on practice: {diag['baseline_start']}",
    ]
    return "\n".join(lines)
