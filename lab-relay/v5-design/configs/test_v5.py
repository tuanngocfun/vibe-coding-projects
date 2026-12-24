"""Comprehensive CPU unit tests for Lab Relay v5 benchmark."""
from __future__ import annotations

import ast
import json
import math
from pathlib import Path
from random import Random
import sys
import unittest

CONFIGS_DIR = Path(__file__).resolve().parent
UPSTREAM_DIR = CONFIGS_DIR / "upstream"
for p in (str(CONFIGS_DIR), str(UPSTREAM_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import triage  # noqa: E402
import families  # noqa: E402
import perception  # noqa: E402
import policy_dsl  # noqa: E402
import headroom_eval  # noqa: E402


class TestSeedsAndSplits(unittest.TestCase):
    def test_seed_disjointness_and_reservations(self):
        dev = set(families.DEV_SEEDS)
        self.assertEqual(len(dev), 24)
        self.assertEqual(min(dev), 89001)
        self.assertEqual(max(dev), 89024)
        for lo, hi in families.PRIOR_SEED_RANGES:
            self.assertTrue(dev.isdisjoint(range(lo, hi + 1)), f"overlap with {lo}-{hi}")
        self.assertTrue(dev.isdisjoint(families.PRIOR_EXPLICIT_SEEDS))
        self.assertLess(max(dev), families.RESERVED_GPU_PILOT_START)
        self.assertLess(families.RESERVED_GPU_PILOT_START, families.RESERVED_CONFIRM_START)

    def test_split_sizes_and_balance(self):
        seed = families.DEV_SEEDS[0]
        for fam in families.ALL_FAMILIES:
            for split, expected_n in (("practice", 24), ("validation", 24), ("test", 240)):
                rows = families.get_split(seed, fam, split)
                self.assertEqual(len(rows), expected_n)
                counts = [sum(1 for r in rows if r["fault"] == k) for k in range(4)]
                if fam == "high_cost_sparse_fault":
                    self.assertEqual(counts[0], int(0.75 * expected_n))
                    self.assertEqual(counts[1], counts[2])
                    self.assertEqual(counts[2], counts[3])
                else:
                    self.assertEqual(counts[0], expected_n // 2)
                    self.assertEqual(counts[1], expected_n // 6)
                    self.assertEqual(counts[2], expected_n // 6)
                    self.assertEqual(counts[3], expected_n // 6)

    def test_streams_are_independent(self):
        seed = families.DEV_SEEDS[1]
        for fam in families.ALL_FAMILIES:
            prac = families.get_split(seed, fam, "practice")
            val = families.get_split(seed, fam, "validation")
            test = families.get_split(seed, fam, "test")
            self.assertNotEqual([r["gains"] for r in prac], [r["gains"] for r in val])
            self.assertNotEqual([r["test"] for r in prac], [r["test"] for r in test[:24]])

    def test_cost_in_env_spec_matches_net_payoff(self):
        seed = families.DEV_SEEDS[2]
        for fam in families.ALL_FAMILIES:
            expected_cost = families.env_spec(fam)["cost"]
            prac = families.get_split(seed, fam, "practice")
            val = families.get_split(seed, fam, "validation")
            self.assertAlmostEqual(perception.infer_cost(prac), expected_cost, places=6)
            self.assertAlmostEqual(perception.infer_cost(val), expected_cost, places=6)


class TestPolicyDSLSafetyAndSemantics(unittest.TestCase):
    def test_no_eval_exec_or_dynamic_imports_in_configs(self):
        forbidden = {"eval", "exec", "compile", "__import__"}
        for py_file in sorted(CONFIGS_DIR.glob("*.py")):
            tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
                    self.assertNotIn(
                        node.func.id,
                        forbidden,
                        f"Forbidden call {node.func.id} in {py_file.name}",
                    )

    def test_start_policy_matches_triage_start_identically(self):
        rng = Random(42)
        for _ in range(500):
            gains = [round(rng.uniform(-20.0, 50.0), 3) for _ in range(3)]
            a_dsl = policy_dsl.choose_action(gains, policy_dsl.START_POLICY)
            a_up = triage.choose(gains, triage.START)
            self.assertEqual(a_dsl, a_up, f"mismatch on gains={gains}")
        # Explicit tie cases
        for gains in ([10.0, 10.0, 10.0], [8.0, 8.0, 8.0], [8.0, 12.0, 12.0], [0.0, 0.0, 0.0]):
            self.assertEqual(
                policy_dsl.choose_action(gains, policy_dsl.START_POLICY),
                triage.choose(gains, triage.START),
            )

    def test_route_scale_bias_margin_semantics(self):
        # Permutation swap (1, 0, 2)
        p_perm = policy_dsl.Policy(route=(1, 0, 2))
        self.assertEqual(policy_dsl.choose_action([2.0, 20.0, 1.0], p_perm), 1)
        self.assertEqual(policy_dsl.choose_action([20.0, 2.0, 1.0], p_perm), 2)
        # Disabling channel 0
        p_dis = policy_dsl.Policy(route=(None, 1, 2))
        self.assertEqual(policy_dsl.choose_action([50.0, 2.0, 1.0], p_dis), 0)
        # Single eligible margin rule: eff[best] - thresh[best] >= margin
        p_m1 = policy_dsl.Policy(thresh=(8.0, 8.0, 8.0), margin=5.0)
        self.assertEqual(policy_dsl.choose_action([12.9, 0.0, 0.0], p_m1), 0)
        self.assertEqual(policy_dsl.choose_action([13.0, 0.0, 0.0], p_m1), 1)
        # Multiple eligible margin rule: eff[best] - eff[runner_up] >= margin
        self.assertEqual(policy_dsl.choose_action([20.0, 16.0, 0.0], p_m1), 0)
        self.assertEqual(policy_dsl.choose_action([20.0, 15.0, 0.0], p_m1), 1)
        # Scale + bias
        p_sb = policy_dsl.Policy(scale=(4.0, 1.0, 1.0), bias=(-2.0, 0.0, 0.0), thresh=(8.0, 8.0, 8.0))
        self.assertEqual(policy_dsl.choose_action([2.4, 0.0, 0.0], p_sb), 0)  # 4*2.4 - 2 = 7.6 <= 8
        self.assertEqual(policy_dsl.choose_action([2.6, 0.0, 0.0], p_sb), 1)  # 4*2.6 - 2 = 8.4 > 8

    def test_validation_rejects_bad_policies(self):
        good = policy_dsl.START_POLICY.to_dict()
        self.assertEqual(policy_dsl.validate_policy(good), policy_dsl.START_POLICY)
        self.assertEqual(policy_dsl.policy_from_json(policy_dsl.START_POLICY.to_json()), policy_dsl.START_POLICY)

        bad_cases = [
            {**good, "extra": 1},
            {k: v for k, v in good.items() if k != "margin"},
            {**good, "route": [0, 1, 3]},
            {**good, "route": [True, 1, 2]},
            {**good, "route": [0, 1]},
            {**good, "scale": [0.05, 1.0, 1.0]},
            {**good, "scale": [10.5, 1.0, 1.0]},
            {**good, "scale": [float("nan"), 1.0, 1.0]},
            {**good, "bias": [-51.0, 0.0, 0.0]},
            {**good, "bias": [51.0, 0.0, 0.0]},
            {**good, "thresh": [-0.1, 8.0, 8.0]},
            {**good, "thresh": [101.0, 8.0, 8.0]},
            {**good, "margin": -1.0},
            {**good, "margin": 51.0},
            {**good, "margin": True},
        ]
        for bad in bad_cases:
            with self.assertRaises(ValueError, msg=f"should reject {bad}"):
                policy_dsl.validate_policy(bad)

        # Duplicate JSON key and oversized JSON
        dup_json = '{"route":[0,1,2],"route":[0,1,2],"scale":[1,1,1],"bias":[0,0,0],"thresh":[8,8,8],"margin":0}'
        with self.assertRaises(ValueError):
            policy_dsl.policy_from_json(dup_json)
        with self.assertRaises(ValueError):
            policy_dsl.policy_from_json(" " * (policy_dsl.MAX_JSON_BYTES + 10))

    def test_complexity_and_distance(self):
        self.assertEqual(policy_dsl.policy_complexity(policy_dsl.START_POLICY), 0)
        self.assertEqual(policy_dsl.policy_distance(policy_dsl.START_POLICY, policy_dsl.START_POLICY), 0.0)
        p = policy_dsl.Policy(route=(1, 0, 2), margin=5.0)
        self.assertEqual(policy_dsl.policy_complexity(p), 3)
        self.assertGreater(policy_dsl.policy_distance(policy_dsl.START_POLICY, p), 2.0)


class TestZeroTestLeakage(unittest.TestCase):
    def test_perception_and_fitters_never_touch_test(self):
        seed = families.DEV_SEEDS[3]
        for fam in families.ALL_FAMILIES:
            prac = families.get_split(seed, fam, "practice")
            val = families.get_split(seed, fam, "validation")
            # Reference outputs computed before scrambling/patching get_split
            ref_diag = perception.diagnose(prac)
            ref_v4s = headroom_eval.fit_v4_simple_selector(prac)
            ref_v4i = headroom_eval.fit_v4_independent_payoff(prac)
            ref_rls, _ = headroom_eval.run_random_local_search_guarded(
                ref_v4i, val, perception.infer_cost(prac), f"leak/{seed}/{fam}", budget=16
            )
            ref_df, _ = headroom_eval.fit_diagnostic_informed(prac, val)

            # Monkeypatch get_split to explode if 'test' is ever requested!
            orig_get_split = families.get_split

            def guarded_get_split(s, f, sp):
                if sp == "test":
                    raise AssertionError("test split accessed during perception/fitting!")
                return orig_get_split(s, f, sp)

            families.get_split = guarded_get_split
            try:
                self.assertEqual(perception.diagnose(prac), ref_diag)
                self.assertEqual(headroom_eval.fit_v4_simple_selector(prac), ref_v4s)
                self.assertEqual(headroom_eval.fit_v4_independent_payoff(prac), ref_v4i)
                rls2, _ = headroom_eval.run_random_local_search_guarded(
                    ref_v4i, val, perception.infer_cost(prac), f"leak/{seed}/{fam}", budget=16
                )
                df2, _ = headroom_eval.fit_diagnostic_informed(prac, val)
                self.assertEqual(rls2, ref_rls)
                self.assertEqual(df2, ref_df)
            finally:
                families.get_split = orig_get_split


class TestPerceptionAccuracy(unittest.TestCase):
    def test_permutation_detection(self):
        exact = 0
        for seed in families.DEV_SEEDS:
            prac = families.get_split(seed, "channel_permutation", "practice")
            diag = perception.diagnose(prac)
            inv = list(families.true_family_params("channel_permutation", seed)["inv_perm"])
            if diag["best_bijective_route"] == inv:
                exact += 1
        self.assertGreaterEqual(exact, 22, f"expected >=22/24 exact permutation recoveries, got {exact}/24")

    def test_unit_scale_detection(self):
        correct_pp_min_slope = 0
        for seed in families.DEV_SEEDS:
            prac = families.get_split(seed, "unit_scale_shift", "practice")
            diag = perception.diagnose(prac)
            pp_ch = families.true_family_params("unit_scale_shift", seed)["pp_channel"]
            slopes = diag["diag_slope"]
            if slopes[pp_ch] < min(slopes[j] for j in range(3) if j != pp_ch):
                correct_pp_min_slope += 1
        self.assertGreaterEqual(correct_pp_min_slope, 22, f"expected >=22/24, got {correct_pp_min_slope}/24")

    def test_optimism_detection(self):
        flagged = 0
        for seed in families.DEV_SEEDS:
            prac = families.get_split(seed, "intermittent_optimism", "practice")
            diag = perception.diagnose(prac)
            ch = families.true_family_params("intermittent_optimism", seed)["corrupt_channel"]
            spur = diag["healthy_spur_fire_rate_8"]
            if spur[ch] >= max(spur) and spur[ch] > 0.15:
                flagged += 1
        self.assertGreaterEqual(flagged, 20, f"expected >=20/24 optimism flags, got {flagged}/24")

    def test_high_cost_sparse_detection(self):
        for seed in families.DEV_SEEDS:
            prac = families.get_split(seed, "high_cost_sparse_fault", "practice")
            diag = perception.diagnose(prac)
            self.assertAlmostEqual(diag["inferred_cost"], families.HIGH_COST_VALUE, places=6)
            self.assertAlmostEqual(diag["fault_prevalence"], 0.25, places=4)

    def test_stable_and_return_diagnostics(self):
        exact_id = 0
        for fam in ("stable", "return"):
            for seed in families.DEV_SEEDS:
                prac = families.get_split(seed, fam, "practice")
                diag = perception.diagnose(prac)
                self.assertAlmostEqual(diag["inferred_cost"], 1.0, places=6)
                self.assertAlmostEqual(diag["fault_prevalence"], 0.5, places=4)
                if diag["best_bijective_route"] == [0, 1, 2]:
                    exact_id += 1
        self.assertEqual(exact_id, 2 * len(families.DEV_SEEDS))


class TestGuardsAndHeadroomInvariants(unittest.TestCase):
    def test_rls_guard_never_degrades_validation(self):
        for seed in families.DEV_SEEDS[:6]:
            for fam in families.ALL_FAMILIES:
                prac = families.get_split(seed, fam, "practice")
                val = families.get_split(seed, fam, "validation")
                cost = perception.infer_cost(prac)
                start_p = headroom_eval.fit_v4_independent_payoff(prac)
                final_p, meta = headroom_eval.run_random_local_search_guarded(
                    start_p, val, cost, f"guard-test/{seed}/{fam}", budget=64
                )
                u_start = policy_dsl.utility_only(val, start_p, cost)
                u_final = policy_dsl.utility_only(val, final_p, cost)
                self.assertGreaterEqual(u_final, u_start - 1e-12)
                self.assertAlmostEqual(meta["final_val_utility"], round(u_final, 4), places=4)

    def test_diagnostic_fitter_never_degrades_validation_vs_start(self):
        for seed in families.DEV_SEEDS[:8]:
            for fam in families.ALL_FAMILIES:
                prac = families.get_split(seed, fam, "practice")
                val = families.get_split(seed, fam, "validation")
                cost = perception.infer_cost(prac)
                p, _ = headroom_eval.fit_diagnostic_informed(prac, val)
                self.assertGreaterEqual(
                    policy_dsl.utility_only(val, p, cost),
                    policy_dsl.utility_only(val, policy_dsl.START_POLICY, cost) - 1e-9,
                )

    def test_headroom_json_if_present(self):
        path = headroom_eval.RESULTS_PATH
        if not path.exists():
            self.skipTest("v5-headroom.json not generated yet")
        data = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(data["n_seeds"], 24)
        self.assertEqual(set(data["families"]), set(families.ALL_FAMILIES))
        self.assertEqual(len(data["records"]), 24 * 6)
        checks = data["checks"]
        self.assertTrue(checks["no_single_v4_dominates_all_4_families"])
        self.assertTrue(checks["diag_beats_best_v4_by_ge_3"])
        self.assertTrue(checks["diag_positive_every_drift_family"])
        self.assertTrue(checks["retention_within_1p5_of_start"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
