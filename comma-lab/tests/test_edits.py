"""Synthetic checks for the E03 label-edit diagnostic."""
import hashlib
import json
import lzma
import unittest

import numpy as np

from tools.edits import edit_frame, probe


class TestEdits(unittest.TestCase):
    def test_overlapping_aba_is_non_cascading(self):
        maps = np.array([[[v, 4]] for v in [0, 1, 0, 1, 0]], dtype=np.uint8)
        maps.setflags(write=False)
        edited = np.stack([edit_frame(maps, t)[0] for t in range(len(maps))])
        self.assertEqual(edited[:, 0, 0].tolist(), [0, 0, 1, 0, 0])
        self.assertEqual(maps[:, 0, 0].tolist(), [0, 1, 0, 1, 0])
        report = probe(maps)
        self.assertEqual(report["aba_label_changes"], 3)
        self.assertEqual(report["abba_label_changes"], 0)
        self.assertEqual(report["mismatches_by_map"], [0, 1, 1, 1, 0])

    def test_abba_both_bs_need_a_boundary(self):
        maps = np.array([[[0, 4]], [[2, 4]], [[2, 2]], [[0, 1]]], dtype=np.uint8)
        report = probe(maps)
        self.assertEqual(report["abba_label_changes"], 1)
        self.assertEqual(report["mismatches_by_map"], [0, 1, 0, 0])
        maps[2, 0, 1] = 4
        self.assertEqual(probe(maps)["abba_label_changes"], 2)
        self.assertEqual(edit_frame(maps, 2)[0][0, 0], 0)

    def test_constant_spatial_fields_unchanged(self):
        maps = np.ones((3, 4, 5), dtype=np.uint8)
        maps[1] = 0
        report = probe(maps)
        self.assertEqual(report["label_mismatches"], 0)
        self.assertEqual(report["xz_saved_bytes"], 0)
        self.assertEqual(report["maps_sha256"], report["edited_maps_sha256"])

    def test_stream_sizes_match_independent_compression(self):
        maps = np.random.default_rng(36).integers(5, size=(15, 24, 37), dtype=np.uint8)
        report = probe(maps)
        edited = np.stack([edit_frame(maps, t)[0] for t in range(len(maps))])
        for array, key in [(maps, "before"), (edited, "after")]:
            size = len(lzma.compress(array.tobytes(), format=lzma.FORMAT_XZ, preset=3))
            self.assertEqual(report[f"xz_{key}_bytes"], size)
        self.assertEqual(report["xz_saved_bytes"], report["xz_before_bytes"] - report["xz_after_bytes"])
        self.assertEqual(report["edited_maps_sha256"], hashlib.sha256(edited.tobytes()).hexdigest())
        self.assertEqual(report["label_mismatches"], np.count_nonzero(maps != edited))
        self.assertIsNone(report["score"])
        self.assertEqual(report["gate"], "unverified")
        json.dumps(report, allow_nan=False)

    def test_bad_labels(self):
        with self.assertRaises(ValueError):
            probe(np.full((3, 1, 1), 5, np.uint8))


if __name__ == "__main__":
    unittest.main()
