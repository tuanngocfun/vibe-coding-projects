"""Small CPU-only tests for the E04 offline diagnostic."""
import hashlib
import json
import unittest

import numpy as np
import torch

from tools import halfres as e04


class HalfResolutionTests(unittest.TestCase):
    def test_flat_base_preserves_anchor_and_counts_hidden_errors(self):
        maps = np.full((2, 4, 6), 3, dtype=np.uint8)
        maps[0, 1, 1] = 2
        maps[1, 0, 1] = 0
        maps[1, 1, 0] = 1
        report, blob = e04.probe(maps, steps=3)
        self.assertEqual(report["active_cells"], 0)
        self.assertEqual(report["steps_trained"], 0)
        self.assertEqual(report["errors_by_frame"], [1, 2])
        self.assertEqual(report["errors_per_frame"], 1.5)
        self.assertEqual(report["nearest_errors_per_frame"], 1.5)
        self.assertEqual(report["g3"], "unresolved")
        self.assertIsNone(report["score"])
        self.assertEqual(len(blob), sum(report["byte_breakdown"].values()))
        self.assertEqual(report["weights_bytes"], 4239 + 6 * 4)
        self.assertEqual(report["archive_sha256"], hashlib.sha256(blob).hexdigest())
        json.dumps(report, allow_nan=False)

    def test_reconstruct_from_counted_bytes_matches_report(self):
        maps = np.random.default_rng(29).integers(5, size=(4, 8, 10), dtype=np.uint8)
        report, blob = e04.probe(maps, steps=4, batch=32)
        self.assertEqual(report["steps_trained"], 4)
        base, _ = e04.unpack(blob)
        np.testing.assert_array_equal(base, maps[:, ::2, ::2])
        cells, count = e04.reconstruct(blob, "cpu", chunk=7)
        self.assertEqual(count, report["active_cells"])
        pred = cells.numpy().reshape(4, 4, 5, 2, 2).transpose(0, 1, 3, 2, 4).reshape(maps.shape)
        reference = (pred != maps).sum((1, 2)).tolist()
        self.assertEqual(reference, report["errors_by_frame"])
        np.testing.assert_array_equal(pred[:, ::2, ::2], base)

    def test_contexts_replicate_boundaries_and_use_neighbor_frames(self):
        base = np.array([[[0, 1]], [[2, 3]]], dtype=np.uint8)
        patches, active = e04.contexts(base, "cpu")
        self.assertEqual(len(active), 4)
        patch = patches[0, 0, 0]
        self.assertEqual(patch[0].tolist(), [[0, 0, 1]] * 3)
        self.assertEqual(patch[2].tolist(), [[2, 2, 3]] * 3)
        x = e04.features(patches, active, torch.eye(5)).reshape(-1, 27, 5)
        self.assertEqual(x[:, 13].argmax(1).tolist(), [0, 1, 2, 3])

    def test_gate_has_strict_error_limit_and_inclusive_byte_limit(self):
        self.assertEqual(e04.gate(60, 75000)["g3"], "fail")
        self.assertEqual(e04.gate(59.999, 75000)["g3"], "unresolved")
        self.assertEqual(e04.gate(0, 75001)["g3"], "fail")

    def test_invalid_maps(self):
        for data in (np.empty((0, 2, 4), np.uint8), np.zeros((1, 2, 3), np.uint8),
                     np.full((1, 2, 4), 5, np.uint8), np.zeros((1, 2, 4), np.float32)):
            with self.assertRaises(ValueError):
                e04.probe(data, steps=0)


if __name__ == "__main__":
    unittest.main()

