"""Unit tests for the controlled Qwen3-14B diagnosis ablation (CPU only)."""
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ablation  # noqa: E402
import ablation_score  # noqa: E402
from ablation_run import BATCH, plan  # noqa: E402


class TestAblation(unittest.TestCase):
    def test_disjoint_seed_sets(self):
        prior = [
            ("81001-81012", set(range(81001, 81013))),
            ("82000-82012", set(range(82000, 82013))),
            ("83101-83112", set(range(83101, 83113))),
            ("85101-85104", set(range(85101, 85105))),
            ("86001-86012", set(range(86001, 86013))),
            ("87001-87016", set(range(87001, 87017))),
        ]
        primary = set(ablation.PRIMARY_SEEDS)
        self.assertEqual(len(primary), 16)
        self.assertEqual(primary, set(range(88001, 88017)))
        for label, s in prior:
            self.assertFalse(primary & s, f"PRIMARY_SEEDS overlaps {label}")

    def test_no_test_rows_and_shared_context_and_edit_rows(self):
        with self.assertRaises(ValueError):
            ablation.evidence(88001, "add", 0, "test")
        for arm in ablation.ARMS:
            p = ablation.prompt((88001, "add", 2, arm))
            self.assertTrue(p.startswith(ablation.CONTEXT), f"{arm} does not share exact CONTEXT")
            self.assertEqual(ablation.system(arm), ablation.JSON_SYSTEM)
            self.assertEqual(ablation.LIMITS[arm], 16)
        raw_rows = ablation.prompt((88001, "add", 2, "raw_none_first")).split("\n")[2:20]
        self.assertEqual(len(raw_rows), 18)
        raw_last_rows = ablation.prompt((88001, "add", 2, "raw_none_last")).split("\n")[2:20]
        self.assertEqual(raw_rows, raw_last_rows)

    def test_option_order_isolation_exact_wording(self):
        for s in (88001, 88008, 88016):
            for w in ablation.WORLDS:
                for r in range(3):
                    p1 = ablation.prompt((s, w, r, "raw_none_first"))
                    p2 = ablation.prompt((s, w, r, "raw_none_last"))
                    self.assertEqual(p1.replace("none, A, B, C.", "A, B, C, none."), p2)
                    self.assertNotEqual(p1, p2)

                    q1 = ablation.prompt((s, w, r, "sum_orig_none_first"))
                    q2 = ablation.prompt((s, w, r, "sum_orig_none_last"))
                    self.assertEqual(q1.replace("none, A, B, C.", "A, B, C, none."), q2)
                    self.assertNotEqual(q1, q2)

    def test_sign_flip_exact_negation_and_clean_zero(self):
        self.assertEqual(ablation.fmt2(ablation.negate_clean(-0.0)), "0.00")
        self.assertEqual(ablation.fmt2(ablation.negate_clean(0.0)), "0.00")
        self.assertEqual(ablation.fmt2(-0.0), "0.00")
        self.assertEqual(ablation.fmt2(ablation.negate_clean(3.5)), "-3.50")
        self.assertEqual(ablation.fmt2(ablation.negate_clean(-2.25)), "2.25")

        saw_zero_or_pos = False
        for s in ablation.PRIMARY_SEEDS:
            for w in ablation.WORLDS:
                for r in range(3):
                    p_orig = ablation.prompt((s, w, r, "sum_orig_none_last"))
                    p_flip = ablation.prompt((s, w, r, "sum_flipped_sign"))
                    self.assertNotIn("-0.00", p_flip)
                    l_orig = p_orig.splitlines()
                    l_flip = p_flip.splitlines()
                    self.assertEqual(len(l_orig), len(l_flip))
                    # CONTEXT line identical
                    self.assertEqual(l_orig[0], l_flip[0])
                    # Header line 1 identical
                    self.assertEqual(l_orig[1], l_flip[1])
                    # Column header line 2 differs ONLY in column 3 label
                    self.assertEqual(
                        l_orig[2].replace(
                            "mean probe on rows whose correct action is keep",
                            "mean healthy safety margin (-probe on keep rows; higher is safer, negative means spurious positive probe)",
                        ),
                        l_flip[2],
                    )
                    # Data rows (3 channels A, B, C)
                    for row_idx in (3, 4, 5):
                        c_o = [x.strip() for x in l_orig[row_idx].split("|")]
                        c_f = [x.strip() for x in l_flip[row_idx].split("|")]
                        self.assertEqual(c_o[0], c_f[0])
                        self.assertEqual(c_o[1], c_f[1])
                        self.assertEqual(c_o[2], c_f[2])
                        self.assertEqual(c_o[4], c_f[4])
                        vo = float(c_o[3])
                        vf = float(c_f[3])
                        if vo == 0.0:
                            saw_zero_or_pos = True
                            self.assertEqual(c_f[3], "0.00")
                        else:
                            self.assertAlmostEqual(vf, -vo, places=6)
                    # Question line identical
                    self.assertEqual(l_orig[6], l_flip[6])
        self.assertGreater(len(ablation.PRIMARY_SEEDS), 0)

    def test_corr_only_and_assisted_isolation(self):
        for s in (88001, 88010):
            for w in ablation.WORLDS:
                for r in range(3):
                    p_orig = ablation.prompt((s, w, r, "sum_orig_none_last")).splitlines()
                    p_corr = ablation.prompt((s, w, r, "sum_corr_only")).splitlines()
                    p_asst = ablation.prompt((s, w, r, "sum_corr_assisted")).splitlines()
                    # Identical CONTEXT and question
                    self.assertEqual(p_orig[0], p_corr[0])
                    self.assertEqual(p_orig[6], p_corr[6])
                    # Corr column matches 4-col summary exactly
                    for i, row_idx in enumerate((3, 4, 5)):
                        self.assertEqual(
                            p_corr[row_idx],
                            f"{p_orig[row_idx].split('|')[0].strip()} | {p_orig[row_idx].split('|')[4].strip()}",
                        )
                    # Assisted adds ONLY the single decision rule line before the question
                    self.assertEqual(
                        ablation.prompt((s, w, r, "sum_corr_only")).replace(
                            ablation.Q_NONE_LAST,
                            ablation.ASSISTED_RULE + ablation.Q_NONE_LAST,
                        ),
                        ablation.prompt((s, w, r, "sum_corr_assisted")),
                    )
                    self.assertEqual(len(p_asst), len(p_corr) + 1)

    def test_summary_rotates_with_letters(self):
        s0 = ablation.stats(88003, "subtract", 0)
        for r, order in enumerate(ablation.ORDERS):
            self.assertEqual(ablation.stats(88003, "subtract", r), [s0[i] for i in order])

    def test_canonical_and_decode(self):
        for r, order in enumerate(ablation.ORDERS):
            for pos, letter in enumerate("ABC"):
                self.assertEqual(ablation.canonical(letter, r), ablation.WORLDS[order[pos] + 1])
        self.assertEqual(ablation.canonical("none", 2), "stable")
        self.assertIsNone(ablation.canonical(None, 0))
        self.assertEqual(ablation.decode('{"channel":"B"}', "raw_none_first"), "B")
        self.assertEqual(ablation.decode('{"channel":"none"}', "sum_corr_assisted"), "none")
        self.assertIsNone(ablation.decode('{"channel":"D"}', "sum_flipped_sign"))
        self.assertIsNone(ablation.decode('B', "sum_corr_only"))

    def test_constant_answers_score_chance(self):
        for const in ("A", "none"):
            pred = {(s, w, r): ablation.canonical(const, r) for s in (1, 2) for w in ablation.WORLDS for r in range(3)}
            ps = ablation_score.per_seed_balanced(pred, (1, 2))
            self.assertAlmostEqual(sum(ps.values()) / 2, 0.25)

    def test_tau_calibration_matches_86001_86012(self):
        tau, score = ablation.calibrate_tau()
        self.assertAlmostEqual(tau, ablation.TAU, places=6)
        self.assertAlmostEqual(score, 1.0, places=6)

    def test_selector_canonical_vs_rotated_on_prior_audit_case(self):
        # Verify selector_answer_rotated matches Astra audit's exact definition on 87001-87016
        prior_seeds = tuple(range(87001, 87017))
        c_ok = sum(
            ablation.selector_answer_canonical(s, w) == w
            for s in prior_seeds
            for w in ablation.WORLDS
            for r in range(3)
        )
        r_ok = sum(
            ablation.selector_answer_rotated(s, w, r) == w
            for s in prior_seeds
            for w in ablation.WORLDS
            for r in range(3)
        )
        self.assertEqual(c_ok, 168)
        self.assertEqual(r_ok, 164)

    def test_plan_covers_all_1344_keys_once(self):
        blocks = plan()
        flat = [k for b in blocks for k in b]
        self.assertEqual(len(flat), 1344)
        self.assertEqual(len(set(flat)), 1344)
        self.assertEqual(sorted(flat), sorted(ablation.keys()))
        self.assertEqual(len(blocks), 112)
        self.assertTrue(all(len(b) == BATCH for b in blocks))
        self.assertTrue(all(len({k[3] for k in b}) == 1 for b in blocks))

    def test_oracle_ledger_replay_and_corruption_checks(self):
        batches = []
        for block in plan():
            calls = []
            for k in block:
                s, w, r, a = k
                letter = "none" if w == "stable" else "ABC"[ablation.ORDERS[r].index(ablation.WORLDS.index(w) - 1)]
                raw = json.dumps({"channel": letter})
                lp = {o: (0.0 if o == letter else -5.0) for o in ablation.OPTIONS}
                calls.append(
                    dict(
                        key=k,
                        prompt_sha=hashlib.sha256(ablation.prompt(k).encode()).hexdigest(),
                        raw=raw,
                        input_tokens=400,
                        output_tokens=7,
                        logprobs=dict(lp, mass=1.0),
                    )
                )
            batches.append(dict(arm=block[0][3], calls=calls))
        doc = dict(version=ablation.VERSION, batches=batches)
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "oracle.json"
            p.write_text(json.dumps(doc))
            _, calls = ablation_score.load(p)

            # Corrupt prompt digest must fail
            bad = json.loads(json.dumps(doc))
            bad["batches"][0]["calls"][0]["prompt_sha"] = "0" * 64
            pb = Path(d) / "bad.json"
            pb.write_text(json.dumps(bad))
            with self.assertRaises(ValueError):
                ablation_score.load(pb)

        for a in ablation.ARMS:
            m = ablation_score.score_arm(calls, a, ablation.PRIMARY_SEEDS)
            self.assertEqual(m["balanced_accuracy"], 1.0)
            self.assertEqual(m["stable_specificity"], 1.0)
            self.assertEqual(m["rotation_agreement"], 1.0)
            self.assertEqual(m["logprob"]["forced_choice"]["balanced_accuracy"], 1.0)
            self.assertEqual(m["logprob"]["rotation_summed"]["balanced_accuracy"], 1.0)
            self.assertEqual(m["logprob"]["letter_debiased_in_sample"]["balanced_accuracy"], 1.0)


if __name__ == "__main__":
    unittest.main()
