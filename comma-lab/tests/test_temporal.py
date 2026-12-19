"""Small synthetic fixtures only. No target maps, network or accelerator needed."""
import json
import math
import unittest

import numpy as np

from tools.temporal import analyze, costs


class TemporalTest(unittest.TestCase):
    def test_flicker_attribution(self):
        maps = np.zeros((6, 1, 2), dtype=np.uint8)
        maps[:, 0, 0] = [0, 1, 0, 2, 2, 0]
        result = analyze(maps)
        groups = result["E02"]["groups"]
        self.assertEqual(groups["aba"]["pixels"], 1)
        self.assertEqual(groups["abba_first"]["pixels"], 1)
        self.assertEqual(groups["flicker"]["pixels"], 3)
        self.assertEqual(groups["boundary"]["pixels"], 6)
        self.assertEqual(result["E02"]["boundary_flicker_fraction"], 0.5)
        # Eight cold predictions, two first misses and two matches after one observation.
        total = 8 * math.log2(5) + 2 * math.log2(7) + 2 * math.log2(7 / 3)
        flicker = 2 * math.log2(5) + math.log2(7)
        self.assertAlmostEqual(groups["flicker"]["bit_share"], flicker / total)
        self.assertEqual(groups["flicker_bits_ge_2"]["pixels"], 3)
        self.assertEqual(groups["bits_ge_4"]["pixels"], 0)
        self.assertAlmostEqual(result["E05"]["top_down_bits_per_map"], total / 6)
        json.dumps(result, allow_nan=False)

    def test_only_aba_or_abba(self):
        for seq, count in [([0, 1, 0, 1, 0], 3), ([2, 4, 4, 4, 2], 0), ([1, 2, 2, 3], 0)]:
            result = analyze(np.array(seq, dtype=np.uint8)[:, None, None])["E02"]
            self.assertEqual(result["groups"]["flicker"]["pixels"], count)
            self.assertIsNone(result["boundary_flicker_fraction"])

    def test_causal_cost_and_adaptation(self):
        frame = np.zeros((33, 4), dtype=np.uint8)
        for direction in [1, -1]:
            def ordered(values):
                counts = np.full((6**4, 5), 0.5)
                return costs(values, None, counts, direction)[::direction]
            bits = ordered(frame)
            np.testing.assert_allclose(bits[:16], math.log2(5))
            self.assertAlmostEqual(bits[16, 1], math.log2((45 + 2.5) / (45 + 0.5)))
            changed = frame.copy()
            changed[::direction][18:, 2:] = 4
            np.testing.assert_array_equal(ordered(changed).ravel()[:74], bits.ravel()[:74])

    def test_vertical_flip_exchanges_orders(self):
        maps = np.random.default_rng(1).integers(5, size=(7, 37, 23), dtype=np.uint8)
        a = analyze(maps)["E05"]
        b = analyze(maps[:, ::-1])["E05"]
        np.testing.assert_allclose(a["bottom_up_map_bits"], b["top_down_map_bits"])
        self.assertNotAlmostEqual(a["bottom_up_savings_proxy_bytes"], 0)
        self.assertAlmostEqual(a["bottom_up_savings_proxy_bytes"], -b["bottom_up_savings_proxy_bytes"])

    def test_invalid_input(self):
        for maps in (np.zeros((4, 2, 2)), np.zeros((4, 2), np.uint8), np.full((4, 2, 2), 5, np.uint8)):
            with self.assertRaises(ValueError):
                analyze(maps)


if __name__ == "__main__":
    unittest.main()
