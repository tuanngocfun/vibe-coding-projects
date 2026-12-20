"""Unit tests for codec.renderer."""

from __future__ import annotations

import ast
import sys
import unittest
from pathlib import Path

import numpy as np
import torch

SUBMISSION_ROOT = Path(__file__).resolve().parents[1]
if str(SUBMISSION_ROOT) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_ROOT))

from codec.renderer import (
    NUM_CLASSES,
    SemanticRenderer,
    count_params,
    load_weights,
    pack_weights,
    quantize_tensor_sym,
)


class TestRenderer(unittest.TestCase):
    def _make_maps(self, batch: int = 2, height: int = 384, width: int = 512) -> torch.Tensor:
        gen = torch.Generator().manual_seed(99)
        return torch.randint(0, NUM_CLASSES, (batch, height, width), generator=gen, dtype=torch.uint8)

    def test_forward_shape_range_and_param_count(self) -> None:
        torch.manual_seed(0)
        model = SemanticRenderer(width=32, dilations=(1, 2, 4))
        model.eval()
        n_params = count_params(model)
        self.assertGreater(n_params, 1000)
        self.assertLess(n_params, 25000)

        maps = self._make_maps(batch=2)
        with torch.no_grad():
            rgb = model(maps)
        self.assertEqual(rgb.shape, (2, 3, 384, 512))
        self.assertEqual(rgb.dtype, torch.float32)
        self.assertGreaterEqual(float(rgb.min().item()), 0.0)
        self.assertLessEqual(float(rgb.max().item()), 255.0)

    def test_pack_load_roundtrip_all_bitwidths(self) -> None:
        torch.manual_seed(1234)
        model = SemanticRenderer(width=32, dilations=(1, 2, 4))
        # Use non-trivial diverse parameter values
        with torch.no_grad():
            for p in model.parameters():
                p.normal_(mean=0.0, std=0.25)
        model.eval()

        maps = self._make_maps(batch=1)
        for bits in (8, 6, 4):
            blob = pack_weights(model, bits=bits)
            self.assertIsInstance(blob, bytes)
            self.assertGreater(len(blob), 32)
            # Packed blob should be dramatically smaller than raw float32
            self.assertLess(len(blob), count_params(model) * 2)

            reloaded = load_weights(blob, device="cpu")
            self.assertFalse(reloaded.training)
            self.assertEqual(reloaded.width, model.width)
            self.assertEqual(reloaded.dilations, model.dilations)
            self.assertEqual(count_params(reloaded), count_params(model))

            # Exact parameter match with dequantized weights
            for (name_a, pa), (name_b, pb) in zip(
                model.named_parameters(), reloaded.named_parameters()
            ):
                self.assertEqual(name_a, name_b)
                q, scale = quantize_tensor_sym(pa, bits=bits)
                expected = torch.from_numpy(q.astype(np.float32) * np.float32(scale))
                self.assertTrue(
                    torch.equal(pb.detach().cpu(), expected),
                    msg=f"Mismatch in {name_a} for bits={bits}",
                )

            # forward_quantized matches reloaded forward closely/exactly
            with torch.no_grad():
                out_fq = model.forward_quantized(maps, bits=bits)
                out_rl = reloaded(maps)
            max_diff = (out_fq - out_rl).abs().max().item()
            self.assertLess(max_diff, 1e-3, msg=f"forward_quantized mismatch for bits={bits}")

    def test_pack_load_custom_architecture(self) -> None:
        torch.manual_seed(77)
        model = SemanticRenderer(width=16, dilations=(1, 3, 5, 7))
        model.eval()
        blob = pack_weights(model, bits=8)
        reloaded = load_weights(blob, device="cpu")
        self.assertEqual(reloaded.width, 16)
        self.assertEqual(reloaded.dilations, (1, 3, 5, 7))
        maps = self._make_maps(batch=1, height=64, width=64)
        with torch.no_grad():
            y = reloaded(maps)
        self.assertEqual(y.shape, (1, 3, 64, 64))

    def test_cpu_forward_determinism(self) -> None:
        torch.manual_seed(2026)
        model = SemanticRenderer(width=32, dilations=(1, 2, 4))
        model.eval()
        blob = pack_weights(model, bits=8)
        m1 = load_weights(blob, device="cpu")
        m2 = load_weights(blob, device="cpu")
        maps = self._make_maps(batch=2, height=96, width=128)
        with torch.no_grad():
            y1 = m1(maps)
            y2 = m1(maps)
            y3 = m2(maps)
        self.assertTrue(torch.equal(y1, y2))
        self.assertTrue(torch.equal(y1, y3))

    def test_codec_never_imports_tools(self) -> None:
        for fname in ("dither.py", "renderer.py"):
            src = (SUBMISSION_ROOT / "codec" / fname).read_text()
            tree = ast.parse(src, filename=fname)
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        self.assertFalse(alias.name.startswith("tools"), f"{fname} imports {alias.name}")
                elif isinstance(node, ast.ImportFrom) and node.module:
                    self.assertFalse(node.module.startswith("tools"), f"{fname} imports from {node.module}")


if __name__ == "__main__":
    unittest.main()
