"""CPU headroom evaluation for Lab Relay v5 across 24 fresh dev seeds.

Strictly separates practice, validation, and test splits:
  - practice (24 rows): perception + policy fitting
  - validation (24 rows): validation guards / model selection
  - test (240 rows): final held-out evaluation only
  - privileged_pool (1,200 rows): ONLY for privileged_family_ceiling reference
"""
from __future__ import annotations

from itertools import product
import json
from pathlib import Path
from random import Random
from statistics import mean
from typing import Any, Mapping, Sequence

import numpy as np

from families import (
    ALL_FAMILIES,
    DEV_SEEDS,
    DRIFT_FAMILIES,
    RETENTION_FAMILIES,
    SPLIT_SIZES,
    family_cost,
    get_split,
    true_family_params,
)
from perception import diagnose, infer_cost
from policy_dsl import (
    BIAS_BOUNDS,
    BLIND_CONSERVATIVE_POLICY,
    MARGIN_BOUNDS,
    SCALE_BOUNDS,
    START_POLICY,
    THRESH_BOUNDS,
    Policy,
    choose_action,
    evaluate_rows,
    policy_complexity,
    utility_only,
    validate_policy,
)

V4_LEVELS = (0, 4, 8, 12, 17, 21, 25, 30, 34, 42, 100)
RLS_BUDGET = 64
RESULTS_PATH = Path(__file__).resolve().parent.parent / "results" / "v5-headroom.json"


def _clip(v: float, bounds: tuple[float, float]) -> float:
    return max(bounds[0], min(bounds[1], float(v)))


def _v4_independent_grid() -> list[tuple[int, int, int]]:
    return sorted(
        product(V4_LEVELS, repeat=3),
        key=lambda p: sum(abs(V4_LEVELS.index(x) - 2) for x in p),
    )


V4_INDEP_GRID = _v4_independent_grid()


def fit_v4_simple_selector(practice_rows: Sequence[Mapping[str, Any]]) -> Policy:
    """Starter or disable one channel, maximizing exact-action accuracy on practice."""
    candidates = [
        START_POLICY,
        Policy(thresh=(100.0, 8.0, 8.0)),
        Policy(thresh=(8.0, 100.0, 8.0)),
        Policy(thresh=(8.0, 8.0, 100.0)),
    ]
    return max(
        candidates,
        key=lambda p: sum(choose_action(r["gains"], p) == r["fault"] for r in practice_rows),
    )


def fit_v4_independent_payoff(practice_rows: Sequence[Mapping[str, Any]]) -> Policy:
    """3 independent thresholds from v4's 11-level grid maximizing net payoff on practice."""
    cost = infer_cost(practice_rows)
    grid = np.asarray(V4_INDEP_GRID, dtype=np.float64)  # (1331, 3)
    gains = np.array([r["gains"] for r in practice_rows], dtype=np.float64)  # (N, 3)
    choices = np.where(gains[None, :, :] > grid[:, None, :], gains[None, :, :], -1.0)
    actions = np.where(choices.max(axis=2) > 0.0, choices.argmax(axis=2) + 1, 0)
    pay = np.array([r["test"] for r in practice_rows], dtype=np.float64) - np.array([0.0, cost, cost, cost])
    scores = pay[np.arange(len(practice_rows))[None, :], actions].sum(axis=1)
    best = V4_INDEP_GRID[int(scores.argmax())]
    return validate_policy(Policy(thresh=(float(best[0]), float(best[1]), float(best[2]))))


def _mutate_policy(rng: Random, base: Policy) -> Policy:
    route = list(base.route)
    scale = list(base.scale)
    bias = list(base.bias)
    thresh = list(base.thresh)
    margin = base.margin

    n_edits = rng.choice((1, 1, 2))
    for _ in range(n_edits):
        kind = rng.choice(("thresh", "thresh", "margin", "scale", "bias", "route"))
        j = rng.randrange(3)
        if kind == "thresh":
            if rng.random() < 0.15:
                thresh[j] = rng.choice((0.0, 4.0, 8.0, 12.0, 16.0, 22.0, 30.0, 42.0, 100.0))
            else:
                thresh[j] = _clip(round(thresh[j] + rng.gauss(0.0, 8.0), 3), THRESH_BOUNDS)
        elif kind == "margin":
            margin = _clip(round(margin + rng.gauss(0.0, 6.0), 3), MARGIN_BOUNDS)
        elif kind == "scale":
            factor = float(np.exp(rng.gauss(0.0, 0.45)))
            scale[j] = _clip(round(scale[j] * factor, 4), SCALE_BOUNDS)
        elif kind == "bias":
            bias[j] = _clip(round(bias[j] + rng.gauss(0.0, 5.0), 3), BIAS_BOUNDS)
        elif kind == "route":
            r_kind = rng.choice(("swap", "disable", "restore"))
            if r_kind == "swap":
                k = rng.randrange(3)
                route[j], route[k] = route[k], route[j]
            elif r_kind == "disable":
                route[j] = None
            else:
                route[j] = rng.choice((0, 1, 2))

    return validate_policy(Policy(
        route=(route[0], route[1], route[2]),
        scale=(scale[0], scale[1], scale[2]),
        bias=(bias[0], bias[1], bias[2]),
        thresh=(thresh[0], thresh[1], thresh[2]),
        margin=margin,
    ))


def run_random_local_search_guarded(
    start_policy: Policy,
    validation_rows: Sequence[Mapping[str, Any]],
    inferred_cost: float,
    rng_seed: str,
    budget: int = RLS_BUDGET,
) -> tuple[Policy, dict[str, Any]]:
    """Bounded random local search accepting ONLY strict validation improvements."""
    rng = Random(rng_seed)
    current = validate_policy(start_policy)
    current_val = utility_only(validation_rows, current, inferred_cost)
    start_val = current_val
    accepted = 0
    for _ in range(budget):
        cand = _mutate_policy(rng, current)
        cand_val = utility_only(validation_rows, cand, inferred_cost)
        if cand_val > current_val + 1e-12:
            current = cand
            current_val = cand_val
            accepted += 1
    assert current_val >= start_val - 1e-12, "validation guard invariant violated"
    return current, {
        "budget": budget,
        "accepted": accepted,
        "start_val_utility": round(start_val, 4),
        "final_val_utility": round(current_val, 4),
    }


def _fit_uniform_thresh_margin(
    rows: Sequence[Mapping[str, Any]],
    cost: float,
    route: tuple[int | None, int | None, int | None],
    scale: tuple[float, float, float],
    bias: tuple[float, float, float] = (0.0, 0.0, 0.0),
    thresholds: Sequence[float] = (4.0, 8.0, 12.0, 16.0, 20.0, 24.0, 28.0, 32.0, 38.0, 46.0, 55.0, 100.0),
    margins: Sequence[float] = (0.0, 4.0, 8.0, 12.0, 16.0, 20.0, 25.0, 30.0),
) -> Policy:
    best_p = Policy(route=route, scale=scale, bias=bias, thresh=(8.0, 8.0, 8.0), margin=0.0)
    best_u = utility_only(rows, best_p, cost)
    for t in thresholds:
        for m in margins:
            p = Policy(route=route, scale=scale, bias=bias, thresh=(t, t, t), margin=m)
            u = utility_only(rows, p, cost)
            if u > best_u + 1e-9 or (abs(u - best_u) <= 1e-9 and policy_complexity(p) < policy_complexity(best_p)):
                best_u = u
                best_p = p
    return best_p


def _per_channel_affine_vector(
    diag: Mapping[str, Any],
    route: tuple[int | None, int | None, int | None],
) -> tuple[tuple[float, float, float], tuple[float, float, float]] | None:
    """Estimate per-channel affine calibration (scale, bias) strictly from practice OLS diagnostics.

    Requires strong alignment (corr >= 0.45) on at least 2 channels so it never fits spurious
    offsets on unaligned/permuted routes.
    """
    cm = diag["corr_matrix"]
    sm = diag["slope_matrix"]
    im = diag["intercept_matrix"]
    if sum(1 for j in range(3) if route[j] is not None and cm[j][route[j]] >= 0.45) < 2:
        return None

    est_scales: list[float] = []
    est_biases: list[float] = []
    any_shifted = False
    for j in range(3):
        c = route[j]
        if c is None or cm[j][c] < 0.45:
            est_scales.append(1.0)
            est_biases.append(0.0)
            continue
        s_val = float(sm[j][c])
        b_val = float(im[j][c])
        if s_val > 1.8 or (0.0 < s_val < 0.55) or abs(b_val) > 6.0:
            est_scales.append(_clip(round(s_val, 4), SCALE_BOUNDS))
            est_biases.append(_clip(round(b_val, 4), BIAS_BOUNDS))
            any_shifted = True
        else:
            est_scales.append(1.0)
            est_biases.append(0.0)
    if not any_shifted:
        return None
    return (est_scales[0], est_scales[1], est_scales[2]), (est_biases[0], est_biases[1], est_biases[2])


def _per_channel_scale_vector(
    practice_rows: Sequence[Mapping[str, Any]],
    diag: Mapping[str, Any],
    route: tuple[int | None, int | None, int | None],
) -> tuple[float, float, float] | None:
    """Estimate per-channel scale inversion factors strictly from practice diagnostics.

    Only proposes scale inversion on a route where channels have strong positive correlation
    (prevents fitting spurious scales on unaligned/permuted or corrupted channels).
    Uses zero-intercept regression of delta_pay on gain over non-confounded rows (healthy or
    matching fault) for high SNR on small 24-row practice splits.
    """
    cm = diag["corr_matrix"]
    # Require the route itself to align meaningfully across at least 2 channels.
    if sum(1 for j in range(3) if route[j] is not None and cm[j][route[j]] >= 0.45) < 2:
        return None

    gains = np.array([r["gains"] for r in practice_rows], dtype=np.float64)
    faults = np.array([int(r["fault"]) for r in practice_rows], dtype=np.int64)
    pay = np.array([r["test"] for r in practice_rows], dtype=np.float64)
    delta_pay = pay[:, 1:] - pay[:, :1]

    est_scales: list[float] = []
    any_shifted = False
    for j in range(3):
        c = route[j]
        if c is None or cm[j][c] < 0.45:
            est_scales.append(1.0)
            continue
        # Through-the-origin OLS on matching-fault and healthy rows (delta_pay == 0 in expectation when gain == 0).
        rel = (faults == 0) | (faults == (j + 1))
        g_vec = gains[rel, c]
        d_vec = delta_pay[rel, j]
        denom = float(np.dot(g_vec, g_vec))
        if int(rel.sum()) >= 6 and denom > 1e-6:
            s_val = float(np.dot(g_vec, d_vec)) / denom
        else:
            s_val = float(diag["slope_matrix"][j][c])
        # Only invert scale when clearly shifted away from unity (prevents fitting noise on stable/return).
        if s_val > 1.8 or (0.0 < s_val < 0.55):
            est_scales.append(_clip(round(s_val, 4), SCALE_BOUNDS))
            any_shifted = True
        else:
            est_scales.append(1.0)
    if not any_shifted:
        return None
    return (est_scales[0], est_scales[1], est_scales[2])


def _fit_unreliable_channel_candidates(
    practice_rows: Sequence[Mapping[str, Any]],
    cost: float,
    route: tuple[int | None, int | None, int | None],
    scale: tuple[float, float, float],
    diag: Mapping[str, Any],
    bias: tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> list[Policy]:
    """Generate single-channel disable / high-threshold candidates for unreliable probe channels."""
    cands: list[Policy] = []
    spur = diag["healthy_spur_fire_rate_8"]
    # Rank slots by spurious healthy fire rate minus correlation.
    ranked_slots = sorted(
        (j for j in range(3) if route[j] is not None),
        key=lambda j: (spur[route[j]] if route[j] is not None else -1.0) - diag["corr_matrix"][j][route[j]],
        reverse=True,
    )
    if not ranked_slots:
        return cands

    # For each slot (most suspicious first for j == ranked_slots[0], plus direct single-slot thresholds):
    # Try disabling (route[j]=None) AND raising ONLY that channel's threshold while keeping other channels at 8.0.
    for j in ranked_slots[:1]:
        r_dis = list(route)
        r_dis[j] = None
        rt = (r_dis[0], r_dis[1], r_dis[2])
        cands.append(Policy(route=rt, scale=scale, bias=bias, thresh=(8.0, 8.0, 8.0), margin=0.0))

        # Best single-channel threshold on slot j (keeping clean slots at 8.0).
        best_p = Policy(route=route, scale=scale, bias=bias, thresh=(8.0, 8.0, 8.0), margin=0.0)
        best_u = utility_only(practice_rows, best_p, cost)
        for t_bad in (25.0, 30.0, 34.0, 42.0, 50.0, 100.0):
            th = tuple(t_bad if k == j else 8.0 for k in range(3))
            p = Policy(route=route, scale=scale, bias=bias, thresh=th, margin=0.0)
            u = utility_only(practice_rows, p, cost)
            if u > best_u + 1e-9:
                best_u = u
                best_p = p
        cands.append(best_p)

    # Also test each single channel disabled OR raised to 34.0 / 100.0 (protects against tie/noise in healthy rank).
    for j in range(3):
        if route[j] is None:
            continue
        r_dis = list(route)
        r_dis[j] = None
        cands.append(Policy(route=(r_dis[0], r_dis[1], r_dis[2]), scale=scale, bias=bias, thresh=(8.0, 8.0, 8.0), margin=0.0))
        cands.append(Policy(route=route, scale=scale, bias=bias, thresh=tuple(34.0 if k == j else 8.0 for k in range(3)), margin=0.0))
    return cands


def fit_diagnostic_informed(
    practice_rows: Sequence[Mapping[str, Any]],
    validation_rows: Sequence[Mapping[str, Any]],
) -> tuple[Policy, dict[str, Any]]:
    """Regime-agnostic fitter using ONLY practice diagnostics + practice/validation splits.

    Never sees test rows and never sees the ground-truth family label.
    """
    diag = diagnose(practice_rows)
    cost = float(diag["inferred_cost"])

    # Always include START_POLICY and identity route.
    candidates: list[tuple[str, Policy]] = [("start", START_POLICY)]

    # 1. Routing hypothesis from cross-channel correlation matrix.
    best_perm = tuple(diag["best_bijective_route"])
    routes_to_try: list[tuple[str, tuple[int | None, int | None, int | None]]] = [("id", (0, 1, 2))]
    if best_perm != (0, 1, 2) and diag["perm_corr_gain"] >= 0.15:
        routes_to_try.append(("perm", best_perm))

    # 2. Scale hypotheses from empirical per-channel slopes/ratios (supports mixed units!).
    med_slope = float(diag["median_active_slope"])
    fault_ratio = float(diag["median_fault_gain_ratio"])
    # Include the first-principles break-even threshold from inferred_cost (e.g. cost=40 -> thresh=40).
    cost_thresh = _clip(round(cost, 4), THRESH_BOUNDS)
    unif_thresholds = tuple(sorted({4.0, 8.0, 12.0, 16.0, 20.0, 24.0, 28.0, 32.0, 38.0, 46.0, 55.0, 100.0, cost_thresh}))

    for r_tag, rt in routes_to_try:
        aff_hypotheses: list[tuple[str, tuple[float, float, float], tuple[float, float, float]]] = [
            ("s1", (1.0, 1.0, 1.0), (0.0, 0.0, 0.0)),
        ]
        per_ch = _per_channel_scale_vector(practice_rows, diag, rt)
        if per_ch is not None:
            aff_hypotheses.append(("perch", per_ch, (0.0, 0.0, 0.0)))
        per_aff = _per_channel_affine_vector(diag, rt)
        if per_aff is not None:
            aff_hypotheses.append(("affine", per_aff[0], per_aff[1]))
        if (med_slope > 1.8 or med_slope < 0.55) and sum(1 for j in range(3) if rt[j] is not None and diag["corr_matrix"][j][rt[j]] >= 0.45) >= 2:
            s_clip = _clip(round(med_slope, 4), SCALE_BOUNDS)
            aff_hypotheses.append(("slope", (s_clip, s_clip, s_clip), (0.0, 0.0, 0.0)))
        if (fault_ratio > 1.8 or fault_ratio < 0.55) and abs(fault_ratio - med_slope) > 0.35 and sum(1 for j in range(3) if rt[j] is not None and diag["corr_matrix"][j][rt[j]] >= 0.45) >= 2:
            s_clip = _clip(round(fault_ratio, 4), SCALE_BOUNDS)
            aff_hypotheses.append(("ratio", (s_clip, s_clip, s_clip), (0.0, 0.0, 0.0)))

        # 3. Build structured candidates for each (route, scale, bias) hypothesis on practice.
        for s_tag, sc, bi in aff_hypotheses:
            candidates.append((f"{r_tag}_{s_tag}_base", Policy(route=rt, scale=sc, bias=bi, thresh=(8.0, 8.0, 8.0), margin=0.0)))
            # Explicit break-even threshold from inferred_cost (only matters when cost > 8).
            if cost > 8.0:
                candidates.append((f"{r_tag}_{s_tag}_breakeven", Policy(route=rt, scale=sc, bias=bi, thresh=(cost_thresh, cost_thresh, cost_thresh), margin=0.0)))
            um_p = _fit_uniform_thresh_margin(practice_rows, cost, rt, sc, bias=bi, thresholds=unif_thresholds)
            candidates.append((f"{r_tag}_{s_tag}_unif_margin", um_p))
            um_nom = _fit_uniform_thresh_margin(practice_rows, cost, rt, sc, bias=bi, thresholds=unif_thresholds, margins=(0.0,))
            candidates.append((f"{r_tag}_{s_tag}_unif_nomargin", um_nom))
            # Only add channel-disable / per-channel high-threshold hypotheses if diagnostics flag spurious fires or weak corr.
            if diag["flagged_unreliable_slots"]:
                for idx, dp in enumerate(_fit_unreliable_channel_candidates(practice_rows, cost, rt, sc, diag, bias=bi)):
                    candidates.append((f"{r_tag}_{s_tag}_unrel{idx}", dp))

    # Deduplicate candidates while preserving names.
    seen_json: set[str] = set()
    unique_cands: list[tuple[str, Policy]] = []
    for name, p in candidates:
        vp = validate_policy(p)
        js = vp.to_json()
        if js not in seen_json:
            seen_json.add(js)
            unique_cands.append((name, vp))

    # 4. Select candidate on combined practice + validation net payoff with mild complexity regularization,
    #    guarded to never degrade validation utility relative to START_POLICY.
    start_val_u = utility_only(validation_rows, START_POLICY, cost)
    best_name, best_p = "start", START_POLICY
    best_score = -1e18
    for name, p in unique_cands:
        u_prac = utility_only(practice_rows, p, cost)
        u_val = utility_only(validation_rows, p, cost)
        score = 0.5 * (u_prac + u_val) - 0.12 * policy_complexity(p)
        if score > best_score + 1e-9:
            best_score = score
            best_name = name
            best_p = p

    if utility_only(validation_rows, best_p, cost) < start_val_u - 1e-9:
        best_name, best_p = "start_val_guard", START_POLICY

    return best_p, {
        "chosen_candidate": best_name,
        "n_candidates": len(unique_cands),
        "inferred_cost": cost,
        "best_bijective_route": diag["best_bijective_route"],
        "perm_corr_gain": diag["perm_corr_gain"],
        "median_active_slope": diag["median_active_slope"],
        "median_fault_gain_ratio": diag["median_fault_gain_ratio"],
        "flagged_unreliable_slots": diag["flagged_unreliable_slots"],
    }


def fit_privileged_ceiling(seed: int, family: str) -> Policy:
    """PRIVILEGED REFERENCE ONLY: knows true family params and fits on 1,200-case privileged_pool."""
    pool = get_split(seed, family, "privileged_pool")
    params = true_family_params(family, seed)
    cost = float(params["cost"])

    if family == "channel_permutation":
        inv = params["inv_perm"]
        return _fit_uniform_thresh_margin(
            pool, cost, inv, (1.0, 1.0, 1.0),
            thresholds=(4.0, 6.0, 8.0, 10.0, 12.0, 14.0, 16.0),
            margins=(0.0, 2.0, 4.0, 6.0, 8.0),
        )
    if family == "unit_scale_shift":
        factors = params["scale_factors"]
        offsets = params["offsets"]
        sc = tuple(_clip(round(1.0 / f, 4), SCALE_BOUNDS) for f in factors)
        bi = tuple(_clip(round(-o / f, 4), BIAS_BOUNDS) for o, f in zip(offsets, factors))
        return _fit_uniform_thresh_margin(
            pool, cost, (0, 1, 2), sc, bias=bi,
            thresholds=(4.0, 6.0, 8.0, 10.0, 12.0, 14.0, 16.0),
            margins=(0.0, 2.0, 4.0, 6.0, 8.0),
        )
    if family == "intermittent_optimism":
        ch = int(params["corrupt_channel"])
        route = tuple(None if j == ch else j for j in range(3))
        p_dis = _fit_uniform_thresh_margin(
            pool, cost, route, (1.0, 1.0, 1.0),
            thresholds=(4.0, 6.0, 8.0, 10.0, 12.0, 14.0),
            margins=(0.0, 2.0, 4.0),
        )
        best_p = p_dis
        best_u = utility_only(pool, p_dis, cost)
        for t_bad in (25.0, 30.0, 34.0, 38.0, 42.0, 100.0):
            th = tuple(t_bad if j == ch else 8.0 for j in range(3))
            cand = Policy(route=(0, 1, 2), thresh=th)
            u = utility_only(pool, cand, cost)
            if u > best_u:
                best_u = u
                best_p = cand
        return best_p
    if family == "high_cost_sparse_fault":
        return _fit_uniform_thresh_margin(
            pool, cost, (0, 1, 2), (1.0, 1.0, 1.0),
            thresholds=(4.0, 8.0, 12.0, 16.0, 20.0, 24.0, 28.0, 32.0, 36.0, 40.0, 45.0, 50.0, 55.0, 100.0),
            margins=(0.0, 4.0, 8.0, 12.0, 16.0, 20.0, 25.0, 30.0),
        )
    return _fit_uniform_thresh_margin(
        pool, cost, (0, 1, 2), (1.0, 1.0, 1.0),
        thresholds=(4.0, 6.0, 8.0, 10.0, 12.0, 14.0),
        margins=(0.0, 2.0, 4.0),
    )


def bootstrap_mean_ci(values: Sequence[float], n_boot: int = 10000, seed: int = 20261224) -> dict[str, float]:
    arr = np.asarray(values, dtype=np.float64)
    rng = np.random.default_rng(seed)
    idx = rng.integers(0, len(arr), size=(n_boot, len(arr)))
    means = arr[idx].mean(axis=1)
    lo, hi = np.percentile(means, [2.5, 97.5])
    return {
        "mean": round(float(arr.mean()), 4),
        "ci95_low": round(float(lo), 4),
        "ci95_high": round(float(hi), 4),
    }


def run_eval(save_path: Path | None = RESULTS_PATH) -> dict[str, Any]:
    methods = (
        "unchanged_starter",
        "blind_conservative",
        "v4_simple_selector",
        "v4_independent_payoff",
        "random_local_search_guarded",
        "random_local_search_from_start",
        "diagnostic_informed_fitter",
        "privileged_family_ceiling",
    )
    records: list[dict[str, Any]] = []

    for seed in DEV_SEEDS:
        for family in ALL_FAMILIES:
            practice = get_split(seed, family, "practice")
            validation = get_split(seed, family, "validation")
            test = get_split(seed, family, "test")
            cost = family_cost(family)
            inferred_cost = infer_cost(practice)

            p_start = START_POLICY
            p_blind = BLIND_CONSERVATIVE_POLICY
            p_v4_simp = fit_v4_simple_selector(practice)
            p_v4_indep = fit_v4_independent_payoff(practice)
            p_rls, rls_meta = run_random_local_search_guarded(
                p_v4_indep, validation, inferred_cost, f"v5-rls-v4/{seed}/{family}", budget=RLS_BUDGET
            )
            p_rls_start, rls_start_meta = run_random_local_search_guarded(
                START_POLICY, validation, inferred_cost, f"v5-rls-start/{seed}/{family}", budget=RLS_BUDGET
            )
            p_diag, diag_meta = fit_diagnostic_informed(practice, validation)
            p_priv = fit_privileged_ceiling(seed, family)

            policies = {
                "unchanged_starter": p_start,
                "blind_conservative": p_blind,
                "v4_simple_selector": p_v4_simp,
                "v4_independent_payoff": p_v4_indep,
                "random_local_search_guarded": p_rls,
                "random_local_search_from_start": p_rls_start,
                "diagnostic_informed_fitter": p_diag,
                "privileged_family_ceiling": p_priv,
            }

            row: dict[str, Any] = {
                "seed": seed,
                "family": family,
                "cost": cost,
                "inferred_cost": inferred_cost,
                "diag_meta": diag_meta,
                "rls_meta": rls_meta,
                "rls_start_meta": rls_start_meta,
                "metrics": {},
                "policies": {},
            }
            for m in methods:
                res = evaluate_rows(test, policies[m], cost)
                row["metrics"][m] = {k: round(v, 4) for k, v in res.items()}
                row["policies"][m] = policies[m].to_dict()
            records.append(row)

    # Aggregate per family and overall drift families.
    by_family: dict[str, dict[str, Any]] = {}
    for fam in ALL_FAMILIES:
        fam_rows = [r for r in records if r["family"] == fam]
        by_family[fam] = {}
        for m in methods:
            utils = [r["metrics"][m]["utility"] for r in fam_rows]
            accs = [r["metrics"][m]["accuracy"] for r in fam_rows]
            inter = [r["metrics"][m]["intervention_rate"] for r in fam_rows]
            fa = [r["metrics"][m]["false_alarm"] for r in fam_rows]
            miss = [r["metrics"][m]["missed"] for r in fam_rows]
            rep = [r["metrics"][m]["repair"] for r in fam_rows]
            by_family[fam][m] = {
                **bootstrap_mean_ci(utils),
                "accuracy": round(float(mean(accs)), 4),
                "intervention_rate": round(float(mean(inter)), 4),
                "false_alarm": round(float(mean(fa)), 4),
                "missed": round(float(mean(miss)), 4),
                "repair": round(float(mean(rep)), 4),
            }

    # Per-seed mean across the 4 drift families.
    drift_means: dict[str, list[float]] = {m: [] for m in methods}
    for seed in DEV_SEEDS:
        s_rows = [r for r in records if r["seed"] == seed and r["family"] in DRIFT_FAMILIES]
        for m in methods:
            drift_means[m].append(float(mean(r["metrics"][m]["utility"] for r in s_rows)))

    overall_drift = {m: bootstrap_mean_ci(drift_means[m]) for m in methods}

    # Cross-family dominance check among v4 / fixed baselines.
    v4_baselines = ("unchanged_starter", "blind_conservative", "v4_simple_selector", "v4_independent_payoff")
    family_winners = {
        fam: max(v4_baselines, key=lambda m: by_family[fam][m]["mean"])
        for fam in DRIFT_FAMILIES
    }
    best_single_v4 = max(v4_baselines, key=lambda m: overall_drift[m]["mean"])
    no_single_v4_dominates = len(set(family_winners.values())) > 1

    # Paired contrasts: diagnostic_informed_fitter minus best single v4 baseline (and vs RLS).
    paired_vs_best_v4 = {
        fam: bootstrap_mean_ci([
            r["metrics"]["diagnostic_informed_fitter"]["utility"] - r["metrics"][best_single_v4]["utility"]
            for r in records if r["family"] == fam
        ])
        for fam in ALL_FAMILIES
    }
    paired_vs_best_v4["drift_mean_4fam"] = bootstrap_mean_ci([
        drift_means["diagnostic_informed_fitter"][i] - drift_means[best_single_v4][i]
        for i in range(len(DEV_SEEDS))
    ])

    paired_vs_rls = {
        fam: bootstrap_mean_ci([
            r["metrics"]["diagnostic_informed_fitter"]["utility"] - r["metrics"]["random_local_search_guarded"]["utility"]
            for r in records if r["family"] == fam
        ])
        for fam in ALL_FAMILIES
    }
    paired_vs_rls["drift_mean_4fam"] = bootstrap_mean_ci([
        drift_means["diagnostic_informed_fitter"][i] - drift_means["random_local_search_guarded"][i]
        for i in range(len(DEV_SEEDS))
    ])

    paired_vs_start_retention = {
        fam: bootstrap_mean_ci([
            r["metrics"]["diagnostic_informed_fitter"]["utility"] - r["metrics"]["unchanged_starter"]["utility"]
            for r in records if r["family"] == fam
        ])
        for fam in RETENTION_FAMILIES
    }

    checks = {
        "no_single_v4_dominates_all_4_families": no_single_v4_dominates,
        "v4_family_winners": family_winners,
        "best_single_v4_baseline": best_single_v4,
        "diag_vs_best_v4_drift_mean": paired_vs_best_v4["drift_mean_4fam"]["mean"],
        "diag_beats_best_v4_by_ge_3": paired_vs_best_v4["drift_mean_4fam"]["mean"] >= 3.0,
        "diag_positive_every_drift_family": all(paired_vs_best_v4[f]["mean"] > 0.0 for f in DRIFT_FAMILIES),
        "stable_delta_vs_start": paired_vs_start_retention["stable"]["mean"],
        "return_delta_vs_start": paired_vs_start_retention["return"]["mean"],
        "retention_within_1p5_of_start": (
            paired_vs_start_retention["stable"]["mean"] >= -1.5
            and paired_vs_start_retention["return"]["mean"] >= -1.5
        ),
    }

    summary = {
        "benchmark": "lab-relay-v5-dev",
        "seeds": list(DEV_SEEDS),
        "n_seeds": len(DEV_SEEDS),
        "split_sizes": SPLIT_SIZES,
        "rls_budget": RLS_BUDGET,
        "families": list(ALL_FAMILIES),
        "drift_families": list(DRIFT_FAMILIES),
        "retention_families": list(RETENTION_FAMILIES),
        "overall_drift_4fam": overall_drift,
        "by_family": by_family,
        "paired_diag_minus_best_v4": paired_vs_best_v4,
        "paired_diag_minus_rls_guarded": paired_vs_rls,
        "paired_diag_minus_start_retention": paired_vs_start_retention,
        "checks": checks,
        "records": records,
    }

    if save_path is not None:
        save_path.parent.mkdir(parents=True, exist_ok=True)
        with open(save_path, "w", encoding="utf-8") as f:
            json.dump(summary, f, indent=2)
            f.write("\n")

    return summary


def print_report(summary: Mapping[str, Any]) -> None:
    print(f"=== Lab Relay v5 Headroom Evaluation ({summary['n_seeds']} dev seeds: {summary['seeds'][0]}-{summary['seeds'][-1]}) ===")
    print("\nOverall 4-drift-family mean utility (95% paired seed-bootstrap CI):")
    for m, d in summary["overall_drift_4fam"].items():
        tag = "  [PRIVILEGED REF ONLY]" if m == "privileged_family_ceiling" else ""
        print(f"  {m:32s}: {d['mean']:7.3f}  [{d['ci95_low']:7.3f}, {d['ci95_high']:7.3f}]{tag}")

    print("\nPer-family mean utility:")
    header = f"  {'method':32s}" + "".join(f" {f[:12]:>12s}" for f in summary["families"])
    print(header)
    for m in summary["overall_drift_4fam"].keys():
        row = f"  {m:32s}"
        for fam in summary["families"]:
            row += f" {summary['by_family'][fam][m]['mean']:12.3f}"
        print(row)

    best_v4 = summary["checks"]["best_single_v4_baseline"]
    print(f"\nPaired diagnostic_informed_fitter - {best_v4}:")
    for k, d in summary["paired_diag_minus_best_v4"].items():
        print(f"  {k:24s}: {d['mean']:+7.3f}  [{d['ci95_low']:+7.3f}, {d['ci95_high']:+7.3f}]")

    print("\nPaired diagnostic_informed_fitter - random_local_search_guarded:")
    for k, d in summary["paired_diag_minus_rls_guarded"].items():
        print(f"  {k:24s}: {d['mean']:+7.3f}  [{d['ci95_low']:+7.3f}, {d['ci95_high']:+7.3f}]")

    print("\nHeadroom Checks:")
    for k, v in summary["checks"].items():
        print(f"  {k}: {v}")


if __name__ == "__main__":
    res = run_eval()
    print_report(res)
