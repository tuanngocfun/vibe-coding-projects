"""Fast CPU unit tests for tools/rdo_maps.py."""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

import numpy as np

SUBMISSION_ROOT = Path(__file__).resolve().parents[1]
if str(SUBMISSION_ROOT) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_ROOT))

from codec.map_coder import decode
from tools.rdo_maps import (
    BITS_PER_SEG_FLIP,
    BYTES_PER_SEG_FLIP,
    ORIG_VIDEO_BYTES,
    TOTAL_SEG_PIXELS,
    Candidate,
    partial_score,
    partition_checkerboard_batches,
    propose_candidates,
    run_rdo,
)


class TestRDOMath(unittest.TestCase):
    def test_lagrangian_constants(self) -> None:
        expected_bytes = (100.0 / 117964800.0) / (25.0 / 37545489.0)
        self.assertAlmostEqual(BYTES_PER_SEG_FLIP, expected_bytes, places=12)
        self.assertAlmostEqual(BYTES_PER_SEG_FLIP, 1.2731082153320312, places=6)
        self.assertAlmostEqual(BITS_PER_SEG_FLIP, 8.0 * expected_bytes, places=12)
        self.assertAlmostEqual(BITS_PER_SEG_FLIP, 10.18486572265625, places=4)

        # Exact marginal equivalence on full 600x384x512 video
        base_dist = 0.01
        base_bytes = 250_000
        s0 = partial_score(base_dist, base_bytes)
        s_one_flip = partial_score(base_dist + 1.0 / TOTAL_SEG_PIXELS, base_bytes)
        s_equiv_bytes = partial_score(base_dist, base_bytes) + 25.0 * (BYTES_PER_SEG_FLIP / ORIG_VIDEO_BYTES)
        self.assertAlmostEqual(s_one_flip - s0, s_equiv_bytes - s0, places=15)


class TestCandidateProposal(unittest.TestCase):
    def test_flicker_and_outlier_detection(self) -> None:
        maps = np.zeros((3, 16, 16), dtype=np.uint8)
        # (a) Temporal A-B-A flicker at t=1, (y=4, x=5): 0 -> 3 -> 0 (even with low bit cost)
        maps[1, 4, 5] = 3
        # (b) Spatial boundary outlier at t=0, (y=8, x=8): class 2 surrounded by 1s
        maps[0, 7:10, 7:10] = 1
        maps[0, 8, 8] = 2
        # (c) Pixel below threshold at t=0, (y=2, x=2): should NOT be proposed
        maps[0, 2, 2] = 4

        bmap = np.full_like(maps, 0.5, dtype=np.float32)
        bmap[1, 4, 5] = 2.0   # flicker eligible even below bit_threshold=3.0
        bmap[0, 8, 8] = 7.5   # high-cost outlier above threshold
        bmap[0, 2, 2] = 2.9   # below threshold -> ignored

        per_frame = propose_candidates(maps, bmap, bit_threshold=3.0, max_candidates_per_frame=128)
        self.assertEqual(len(per_frame), 3)

        # Frame 0: should propose (8, 8) -> class 1 ("outlier"), not (2, 2)
        f0 = {(c.y, c.x): c for c in per_frame[0]}
        self.assertIn((8, 8), f0)
        self.assertNotIn((2, 2), f0)
        self.assertEqual(f0[(8, 8)].kind, "outlier")
        self.assertEqual(f0[(8, 8)].new_class, 1)

        # Frame 1: should detect flicker at (4, 5) -> class 0
        f1 = {(c.y, c.x): c for c in per_frame[1]}
        self.assertIn((4, 5), f1)
        self.assertEqual(f1[(4, 5)].kind, "flicker")
        self.assertEqual(f1[(4, 5)].new_class, 0)

        # Frame 2: no flickers (last frame) and no pixels above threshold
        self.assertEqual(per_frame[2], [])

    def test_outlier_temporal_fallback_and_cap(self) -> None:
        maps = np.zeros((2, 12, 12), dtype=np.uint8)
        # All neighbors of (5, 5) in frame 1 are class 2 (same as center), while frame 0 is class 1
        maps[1, 4:7, 4:7] = 2
        maps[0, 5, 5] = 1
        bmap = np.zeros_like(maps, dtype=np.float32)
        bmap[1, 5, 5] = 8.0
        # Add another high-cost pixel
        maps[1, 1, 1] = 3
        bmap[1, 1, 1] = 9.0

        cands_all = propose_candidates(maps, bmap, bit_threshold=3.0, max_candidates_per_frame=10)
        f1_map = {(c.y, c.x): c for c in cands_all[1]}
        self.assertEqual(f1_map[(5, 5)].new_class, 1)
        self.assertEqual(f1_map[(5, 5)].kind, "outlier")

        cands_cap = propose_candidates(maps, bmap, bit_threshold=3.0, max_candidates_per_frame=1)
        self.assertEqual(len(cands_cap[1]), 1)
        self.assertEqual((cands_cap[1][0].y, cands_cap[1][0].x), (1, 1))


class TestCheckerboardPartition(unittest.TestCase):
    def test_spacing_and_disjoint_patch_invariants(self) -> None:
        min_spacing = 48
        half = min_spacing // 2
        cands = []
        # Dense grid + clustered corner points
        idx = 0
        for y in range(0, 192, 12):
            for x in range(0, 192, 12):
                cands.append(
                    Candidate(t=0, y=y, x=x, new_class=1, bit_cost=float(5 + (idx % 7)), kind="outlier")
                )
                idx += 1

        batches = partition_checkerboard_batches(cands, min_spacing=min_spacing)
        recovered = [c for batch in batches for c in batch]
        self.assertEqual(len(recovered), len(cands))
        self.assertEqual({(c.y, c.x) for c in recovered}, {(c.y, c.x) for c in cands})

        for batch in batches:
            self.assertGreater(len(batch), 0)
            parities = {((c.y // min_spacing) % 2, (c.x // min_spacing) % 2) for c in batch}
            self.assertEqual(len(parities), 1)
            for i in range(len(batch)):
                a = batch[i]
                ay0, ay1 = a.y - half, a.y - half + min_spacing
                ax0, ax1 = a.x - half, a.x - half + min_spacing
                for j in range(i + 1, len(batch)):
                    b = batch[j]
                    cheb = max(abs(a.y - b.y), abs(a.x - b.x))
                    eucl = math.hypot(a.y - b.y, a.x - b.x)
                    self.assertGreaterEqual(cheb, min_spacing)
                    self.assertGreaterEqual(eucl, float(min_spacing))
                    by0, by1 = b.y - half, b.y - half + min_spacing
                    bx0, bx1 = b.x - half, b.x - half + min_spacing
                    disjoint_y = (ay1 <= by0) or (by1 <= ay0)
                    disjoint_x = (ax1 <= bx0) or (bx1 <= ax0)
                    self.assertTrue(disjoint_y or disjoint_x)


class TestRunRDOEndToEnd(unittest.TestCase):
    @staticmethod
    def _make_flicker_volume() -> np.ndarray:
        rng = np.random.default_rng(7)
        maps = np.zeros((6, 64, 64), dtype=np.uint8)
        maps[:, 32:, :] = 1
        # Inject well-spaced A-B-A flicker specks on odd frames
        specks = [(1, 10, 10, 3), (1, 10, 50, 4), (3, 50, 10, 2), (3, 50, 50, 3), (4, 15, 25, 4)]
        for t, y, x, cls_id in specks:
            maps[t, y, x] = cls_id
        # Add mild noise that stays below high-cost flicker specks? Keep clean for determinism.
        _ = rng
        return maps

    def test_accepts_zero_distortion_edits(self) -> None:
        orig = self._make_flicker_volume()
        orig_snapshot = orig.copy()

        # Mocked SegNet always predicts the clean background (0 top half, 1 bottom half),
        # so removing the A-B-A specks produces delta_seg == 0 ("free bits").
        def mock_predict(batch: np.ndarray) -> np.ndarray:
            preds = np.zeros_like(batch, dtype=np.uint8)
            preds[:, 32:, :] = 1
            return preds

        rdo_maps, rdo_blob, meta = run_rdo(
            orig_maps=orig,
            predict_fn=mock_predict,
            bottom_up=True,
            bit_threshold=3.0,
            max_candidates_per_frame=32,
            min_spacing=16,
            passes=2,
            eval_batch_size=8,
            verbose=False,
        )

        # orig_maps never mutated
        np.testing.assert_array_equal(orig, orig_snapshot)
        # Lossless roundtrip
        np.testing.assert_array_equal(decode(rdo_blob), rdo_maps)
        # Strict improvement in bytes and exact partial score
        self.assertLess(meta["after"]["bytes"], meta["before"]["bytes"])
        self.assertLess(meta["after"]["partial_score"], meta["before"]["partial_score"])
        self.assertEqual(meta["after"]["total_errors"], meta["before"]["total_errors"])
        self.assertGreater(meta["zero_dist_edits"], 0)
        self.assertEqual(meta["lossy_edits"], 0)
        self.assertEqual(meta["accepted_edits"], meta["zero_dist_edits"])
        self.assertTrue(meta["pass_logs"][0]["phase1"]["accepted"])

    def test_rollback_when_exact_verification_regresses(self) -> None:
        orig = self._make_flicker_volume()

        # Adversarial mocked SegNet:
        # - During local checkerboard batch evaluation (single-frame/chunk with specks removed),
        #   returns clean background -> delta_seg == 0 so Phase 1 selects edits!
        # - During the whole-volume verification pass (batch_size == orig.shape[0] and specks cleared),
        #   corrupts the entire frame so exact score regresses catastrophically -> MUST roll back!
        def mock_predict_global_regression(batch: np.ndarray) -> np.ndarray:
            preds = np.zeros_like(batch, dtype=np.uint8)
            preds[:, 32:, :] = 1
            if batch.shape[0] == orig.shape[0]:
                # Whole-volume verification call: if any edit was applied, inject massive error
                if not np.array_equal(batch, orig):
                    preds = (preds + 1) % 5
            return preds

        rdo_maps, rdo_blob, meta = run_rdo(
            orig_maps=orig,
            predict_fn=mock_predict_global_regression,
            bottom_up=True,
            bit_threshold=3.0,
            max_candidates_per_frame=32,
            min_spacing=16,
            passes=1,
            eval_batch_size=16,
            verbose=False,
        )

        # Must actually have attempted Phase 1 edits and rolled them back!
        p1 = meta["pass_logs"][0]["phase1"]
        self.assertGreater(p1["selected"], 0)
        self.assertGreater(p1["cand_errors"], meta["before"]["total_errors"])
        self.assertGreater(p1["cand_partial_score"], meta["before"]["partial_score"])
        self.assertFalse(p1["accepted"])

        # State fully rolled back: zero edits accepted, score/bytes unchanged
        np.testing.assert_array_equal(rdo_maps, orig)
        np.testing.assert_array_equal(decode(rdo_blob), orig)
        self.assertEqual(meta["accepted_edits"], 0)
        self.assertEqual(meta["after"]["partial_score"], meta["before"]["partial_score"])
        self.assertEqual(meta["after"]["bytes"], meta["before"]["bytes"])

    def test_lossy_phase2_selection_and_exact_gate(self) -> None:
        orig = self._make_flicker_volume()

        # Identity SegNet: every pixel edit flips exactly 1 pixel vs orig (delta_seg = +1)
        def identity_predict(batch: np.ndarray) -> np.ndarray:
            return batch.copy()

        # Ultra-strict lambda: Phase 2 must NOT select any lossy edits.
        maps_rej, _blob_rej, meta_rej = run_rdo(
            orig_maps=orig,
            predict_fn=identity_predict,
            bottom_up=True,
            bit_threshold=3.0,
            max_candidates_per_frame=32,
            min_spacing=16,
            passes=1,
            bits_per_flip=1e6,
            verbose=False,
        )
        np.testing.assert_array_equal(maps_rej, orig)
        self.assertEqual(meta_rej["pass_logs"][0]["phase2"]["selected"], 0)
        self.assertEqual(meta_rej["lossy_edits"], 0)
        self.assertEqual(meta_rej["zero_dist_edits"], 0)

        # Permissive lambda: Phase 2 MUST select delta_seg = +1 edits, and the exact
        # verification gate runs on the tiny 64x64 map (where 1 flip costs much more than
        # 1 byte under 100/N*H*W), so it safely rolls back without increasing partial_score.
        maps_acc, blob_acc, meta_acc = run_rdo(
            orig_maps=orig,
            predict_fn=identity_predict,
            bottom_up=True,
            bit_threshold=3.0,
            max_candidates_per_frame=32,
            min_spacing=16,
            passes=1,
            bits_per_flip=0.01,
            verbose=False,
        )
        p2 = meta_acc["pass_logs"][0]["phase2"]
        self.assertGreater(p2["selected"], 0)
        self.assertGreater(p2["cand_errors"], meta_acc["before"]["total_errors"])
        self.assertLess(p2["cand_bytes"], meta_acc["before"]["bytes"])
        self.assertFalse(p2["accepted"])
        np.testing.assert_array_equal(decode(blob_acc), maps_acc)
        np.testing.assert_array_equal(maps_acc, orig)
        self.assertLessEqual(meta_acc["after"]["partial_score"], meta_acc["before"]["partial_score"])
        self.assertEqual(meta_acc["zero_dist_edits"], 0)


if __name__ == "__main__":
    unittest.main()
