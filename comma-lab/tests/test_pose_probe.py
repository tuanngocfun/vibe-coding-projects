import math
import unittest

from tools.pose_probe import budget, probe_batch

try:
    import torch
except ImportError:
    torch = None


class PoseBudgetTests(unittest.TestCase):
    def test_non_linear_cost_and_replacement(self):
        result = budget(1e-8, 1800, 37545489, 7e-8, 2000)
        change = math.sqrt(1e-7) - math.sqrt(7e-7)
        self.assertAlmostEqual(result["additive_delta"], change + 25 * 1800 / 37545489)
        self.assertAlmostEqual(result["replacement_delta"], change - 25 * 200 / 37545489)
        self.assertGreater(result["additive_delta"], 0)
        self.assertLess(result["replacement_delta"], 0)

    def test_unknown_replacement_and_strict_improvement(self):
        result = budget(0, 0, 100, 0)
        self.assertIsNone(result["replacement_delta"])
        self.assertEqual(result["min_removed_bytes_to_improve"], 1)
        for value in (float("nan"), float("inf"), -1):
            with self.assertRaises(ValueError):
                budget(value, 0, 100, 0)


@unittest.skipIf(torch is None, "torch unavailable")
class PoseBasisTests(unittest.TestCase):
    def test_first_odd_and_cross_batch_carry(self):
        pairs = torch.zeros((3, 2, 3, 5, 3), dtype=torch.uint8)
        pairs[1, 1] = 255
        pairs[1, 0, :1] = 255
        pairs[2, 0] = 128
        before = pairs.clone()

        def measure(frames, previous):
            def error(even):
                self.assertEqual(even.dtype, torch.uint8)
                return (frames[:, 0].float() - even.float()).square().mean((1, 2, 3))
            return probe_batch(frames, previous, error)

        full, _ = measure(pairs, None)
        first, previous = measure(pairs[:2], None)
        last, _ = measure(pairs[2:], previous)
        for key in full:
            self.assertTrue(torch.equal(full[key], torch.cat([first[key], last[key]])))
        self.assertEqual(full["six_tile_fit"].sum().item(), 0)
        self.assertGreater(full["copy_odd"][1].item(), 0)
        self.assertEqual(full["midpoint"][2].item(), 0)
        self.assertTrue(torch.equal(before, pairs))
