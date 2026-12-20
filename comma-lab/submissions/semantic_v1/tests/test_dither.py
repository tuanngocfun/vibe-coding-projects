"""Unit tests for codec.dither."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

SUBMISSION_ROOT = Path(__file__).resolve().parents[1]
if str(SUBMISSION_ROOT) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_ROOT))

from codec.dither import (
    OUT_H,
    OUT_W,
    RAW_H,
    RAW_W,
    bilinear_roundtrip_ste,
    dither_frame_np,
    dither_to_raw,
    get_bilinear_geometry,
)


class TestDither(unittest.TestCase):
    def test_geometry_disjoint_and_dead_counts(self) -> None:
        y0, x0, w4 = get_bilinear_geometry("cpu")
        self.assertEqual(y0.shape, (OUT_H,))
        self.assertEqual(x0.shape, (OUT_W,))
        self.assertEqual(w4.shape, (OUT_H, OUT_W, 4))

        # Strictly disjoint 2x2 blocks
        self.assertTrue((y0[1:] - (y0[:-1] + 1) >= 1).all())
        self.assertTrue((x0[1:] - (x0[:-1] + 1) >= 1).all())
        self.assertGreaterEqual(int(y0.min().item()), 0)
        self.assertLess(int((y0 + 1).max().item()), RAW_H)
        self.assertGreaterEqual(int(x0.min().item()), 0)
        self.assertLess(int((x0 + 1).max().item()), RAW_W)

        # Exactly 106 dead rows and 140 dead columns
        self.assertEqual(RAW_H - 2 * OUT_H, 106)
        self.assertEqual(RAW_W - 2 * OUT_W, 140)

        # Strictly positive weights summing to 1.0
        self.assertTrue((w4 > 0.0).all())
        max_sum_err = (w4.sum(dim=-1) - 1.0).abs().max().item()
        self.assertLess(max_sum_err, 1e-6)

        # Cached per device
        y0_b, x0_b, w4_b = get_bilinear_geometry("cpu")
        self.assertIs(y0, y0_b)
        self.assertIs(x0, x0_b)
        self.assertIs(w4, w4_b)

    def test_dither_accuracy_interior_and_full_range(self) -> None:
        gen = torch.Generator().manual_seed(42)
        # Interior range [16, 239] where exact 2x2 solutions exist everywhere
        target = torch.rand((2, 3, OUT_H, OUT_W), generator=gen, dtype=torch.float32) * 223.0 + 16.0
        raw = dither_to_raw(target)
        self.assertEqual(raw.dtype, torch.uint8)
        self.assertEqual(raw.shape, (2, 3, RAW_H, RAW_W))

        down = F.interpolate(
            raw.to(torch.float32),
            size=(OUT_H, OUT_W),
            mode="bilinear",
            align_corners=False,
        )
        err = (down - target).abs()
        self.assertLess(err.mean().item(), 0.005)
        self.assertLess(err.max().item(), 0.05)

        # Full [0, 255] range: mean error stays < 0.005, 99.9th pct < 0.05
        # (Exact theoretical floor near 0.12 / 254.88 is min_w/2 ~ 0.123 for uint8 in [0, 255].)
        target_full = torch.rand((2, 3, OUT_H, OUT_W), generator=gen, dtype=torch.float32) * 255.0
        raw_full = dither_to_raw(target_full)
        self.assertEqual(raw_full.dtype, torch.uint8)
        self.assertEqual(raw_full.shape, (2, 3, RAW_H, RAW_W))
        down_full = F.interpolate(
            raw_full.to(torch.float32),
            size=(OUT_H, OUT_W),
            mode="bilinear",
            align_corners=False,
        )
        err_full = (down_full - target_full).abs()
        self.assertLess(err_full.mean().item(), 0.005)
        self.assertLess(torch.quantile(err_full.flatten(), 0.999).item(), 0.05)
        self.assertLess(err_full.max().item(), 0.13)

    def test_dither_exact_integers_and_endpoints(self) -> None:
        for val in (0.0, 1.0, 127.0, 254.0, 255.0):
            target = torch.full((1, 3, OUT_H, OUT_W), val, dtype=torch.float32)
            raw = dither_to_raw(target)
            down = F.interpolate(
                raw.to(torch.float32),
                size=(OUT_H, OUT_W),
                mode="bilinear",
                align_corners=False,
            )
            self.assertEqual((down - target).abs().max().item(), 0.0)

    def test_dither_frame_np(self) -> None:
        rng = np.random.default_rng(7)
        target_hwc = rng.uniform(16.0, 239.0, size=(OUT_H, OUT_W, 3)).astype(np.float32)
        raw_hwc = dither_frame_np(target_hwc)
        self.assertEqual(raw_hwc.dtype, np.uint8)
        self.assertEqual(raw_hwc.shape, (RAW_H, RAW_W, 3))

        raw_t = torch.from_numpy(raw_hwc).permute(2, 0, 1).unsqueeze(0).to(torch.float32)
        down_t = F.interpolate(raw_t, size=(OUT_H, OUT_W), mode="bilinear", align_corners=False)
        target_t = torch.from_numpy(target_hwc).permute(2, 0, 1).unsqueeze(0)
        err = (down_t - target_t).abs()
        self.assertLess(err.mean().item(), 0.005)
        self.assertLess(err.max().item(), 0.05)

    def test_bilinear_roundtrip_ste(self) -> None:
        gen = torch.Generator().manual_seed(123)
        base = torch.rand((1, 3, OUT_H, OUT_W), generator=gen, dtype=torch.float32) * 255.0
        target = base.clone().requires_grad_(True)

        out = bilinear_roundtrip_ste(target)
        self.assertEqual(out.shape, target.shape)
        self.assertEqual(out.dtype, target.dtype)

        with torch.no_grad():
            raw = dither_to_raw(base)
            ref = F.interpolate(
                raw.to(torch.float32),
                size=(OUT_H, OUT_W),
                mode="bilinear",
                align_corners=False,
            )
        max_diff = (out.detach() - ref).abs().max().item()
        # Small ATen float32 interpolation rounding difference (~2e-3 when corners span ~200)
        self.assertLess(max_diff, 5e-3)

        # Verify straight-through gradient matches upstream gradient exactly
        weight = torch.randn((1, 3, OUT_H, OUT_W), generator=gen, dtype=torch.float32)
        loss = (out * weight).sum()
        loss.backward()
        self.assertIsNotNone(target.grad)
        self.assertTrue(torch.allclose(target.grad, weight))
        self.assertGreater(target.grad.abs().mean().item(), 0.0)


if __name__ == "__main__":
    unittest.main()
