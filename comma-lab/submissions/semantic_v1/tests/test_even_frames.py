"""Unit tests for codec.even_frames and codec.writer."""
from __future__ import annotations

import json
import os
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
import torch

from codec.even_frames import (
    EVEN_WEIGHTS_MAGIC,
    EVEN_WEIGHTS_VERSION,
    EvenFrameGenerator,
    build_analytic_basis,
    load_even_weights,
    pack_even_weights,
    pack_pose_codes,
    quantize_pose_codes,
    unpack_pose_codes,
)
from codec.writer import RawFrameWriter, interleave_pairs

SCRATCH_ROOT = Path("/data/ngocnt/comma_v2_work/tmp")


class TestEvenFrames(unittest.TestCase):
    def setUp(self) -> None:
        torch.manual_seed(42)
        np.random.seed(42)
        torch.backends.cuda.matmul.allow_tf32 = False
        torch.backends.cudnn.allow_tf32 = False

    def test_basis_shapes_and_determinism(self) -> None:
        b1 = build_analytic_basis(48, 64, 12)
        b2 = build_analytic_basis(48, 64, 12)
        self.assertEqual(tuple(b1.shape), (12, 48, 64))
        self.assertTrue(torch.equal(b1, b2))
        self.assertTrue(torch.isfinite(b1).all())

        b_ext = build_analytic_basis(24, 32, 20)
        self.assertEqual(tuple(b_ext.shape), (20, 24, 32))
        self.assertTrue(torch.isfinite(b_ext).all())

        b_zero = build_analytic_basis(24, 32, 0)
        self.assertEqual(tuple(b_zero.shape), (0, 24, 32))

    def test_forward_shape_range_and_determinism_384x512(self) -> None:
        model = EvenFrameGenerator().eval()
        self.assertEqual(model.hidden, 32)
        self.assertEqual(model.num_basis, 12)
        self.assertEqual(model.code_dim, 8)
        self.assertTrue(model.has_code_proj)
        self.assertIsNotNone(model.code_proj)
        self.assertEqual(tuple(model.code_proj.weight.shape), (18, 8))

        odd = torch.rand(1, 3, 384, 512) * 255.0
        code = torch.randn(1, 8) * 0.5
        with torch.no_grad():
            out1 = model(odd, code)
            out2 = model(odd, code)
        self.assertEqual(tuple(out1.shape), (1, 3, 384, 512))
        self.assertGreaterEqual(float(out1.min()), 0.0)
        self.assertLessEqual(float(out1.max()), 255.0)
        self.assertTrue(torch.equal(out1, out2))

        n_params = sum(p.numel() for p in model.parameters())
        self.assertGreater(n_params, 8000)
        self.assertLess(n_params, 16000)

    def test_forward_basis_only_mode(self) -> None:
        model = EvenFrameGenerator(hidden=24, num_basis=12, code_dim=18, use_conv=False).eval()
        self.assertFalse(model.has_code_proj)
        self.assertEqual(sum(p.numel() for p in model.parameters()), 0)
        odd = torch.full((2, 3, 48, 64), 120.0)
        code = torch.zeros(2, 18)
        with torch.no_grad():
            out = model(odd, code)
        self.assertTrue(torch.allclose(out, odd, atol=1e-4))

    def test_gradients_flow_to_odd_and_code(self) -> None:
        model = EvenFrameGenerator(hidden=16, num_basis=12, code_dim=18, use_conv=True)
        odd = (torch.rand(2, 3, 48, 64) * 200.0 + 20.0).requires_grad_(True)
        code = (torch.randn(2, 18) * 0.2).requires_grad_(True)
        out = model(odd, code)
        loss = (out - 128.0).pow(2).mean()
        loss.backward()

        self.assertIsNotNone(odd.grad)
        self.assertIsNotNone(code.grad)
        self.assertGreater(float(odd.grad.abs().sum()), 0.0)
        self.assertGreater(float(code.grad.abs().sum()), 0.0)
        # Verify warp dims (0:6) and basis dims (6:18) both receive non-zero gradients.
        self.assertGreater(float(code.grad[:, :6].abs().sum()), 0.0)
        self.assertGreater(float(code.grad[:, 6:18].abs().sum()), 0.0)

    def test_gradients_flow_through_code_proj(self) -> None:
        model = EvenFrameGenerator(hidden=16, num_basis=12, code_dim=8, use_conv=True)
        self.assertTrue(model.has_code_proj)
        odd = (torch.rand(2, 3, 48, 64) * 200.0 + 20.0).requires_grad_(True)
        code = (torch.randn(2, 8) * 0.2).requires_grad_(True)
        out = model(odd, code)
        loss = (out - 128.0).pow(2).mean()
        loss.backward()

        self.assertIsNotNone(odd.grad)
        self.assertIsNotNone(code.grad)
        self.assertIsNotNone(model.code_proj.weight.grad)
        self.assertIsNotNone(model.code_proj.bias.grad)
        self.assertGreater(float(odd.grad.abs().sum()), 0.0)
        self.assertGreater(float(code.grad.abs().sum()), 0.0)
        self.assertGreater(float(model.code_proj.weight.grad.abs().sum()), 0.0)
        self.assertGreater(float(model.code_proj.bias.grad.abs().sum()), 0.0)
        self.assertTrue(torch.isfinite(model.code_proj.weight.grad).all())
        self.assertTrue(torch.isfinite(model.code_proj.bias.grad).all())

    def test_pack_load_even_weights_roundtrip(self) -> None:
        model = EvenFrameGenerator(hidden=32, num_basis=12, code_dim=8, use_conv=True).eval()
        odd = torch.rand(2, 3, 48, 64) * 255.0
        code = torch.randn(2, 8) * 0.3

        with torch.no_grad():
            ref = model(odd, code)

        for bits, max_mae in ((8, 3.0), (16, 0.05)):
            blob = pack_even_weights(model, bits=bits)
            loaded = load_even_weights(blob, device="cpu")
            self.assertEqual(loaded.config_dict(), model.config_dict())
            self.assertTrue(loaded.has_code_proj)
            with torch.no_grad():
                got = loaded(odd, code)
            mae = float((got - ref).abs().mean())
            self.assertLess(mae, max_mae, f"bits={bits} mae={mae}")
            if bits == 8:
                self.assertLess(len(blob), 14_000)

        # Basis-only model round-trip.
        m_no = EvenFrameGenerator(hidden=24, num_basis=12, code_dim=18, use_conv=False).eval()
        blob_no = pack_even_weights(m_no, bits=8)
        loaded_no = load_even_weights(blob_no, device="cpu")
        self.assertFalse(loaded_no.use_conv)
        self.assertFalse(loaded_no.has_code_proj)
        self.assertLess(len(blob_no), 512)

    def test_load_v1_even_weights_without_has_code_proj(self) -> None:
        model_v1 = EvenFrameGenerator(
            hidden=16, num_basis=12, code_dim=18, use_conv=True, has_code_proj=False
        ).eval()
        blob = pack_even_weights(model_v1, bits=8)
        version, bits, header_len = struct.unpack_from("<BBI", blob, 4)
        header_end = 10 + header_len
        header = json.loads(blob[10:header_end].decode("utf-8"))
        # Strip has_code_proj to simulate an older v1 blob.
        header["config"].pop("has_code_proj", None)
        header_bytes = json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
        v1_blob = (
            EVEN_WEIGHTS_MAGIC
            + struct.pack("<BBI", EVEN_WEIGHTS_VERSION, bits, len(header_bytes))
            + header_bytes
            + blob[header_end:]
        )
        loaded = load_even_weights(v1_blob, device="cpu")
        self.assertFalse(loaded.has_code_proj)
        self.assertEqual(loaded.code_dim, 18)

    def test_quantize_pack_unpack_pose_codes_10_and_12_bits(self) -> None:
        t = np.linspace(0.0, 4.0, 600, dtype=np.float32)[:, None]
        smooth = np.sin(t + np.arange(8, dtype=np.float32)[None, :] * 0.35) * 3.0
        explicit_scales = (np.linspace(0.002, 0.01, 8)).astype(np.float32)

        for bits in (10, 12):
            qmax = (1 << (bits - 1)) - 1
            # Auto scales.
            q_auto, s_auto = quantize_pose_codes(smooth, bits=bits)
            self.assertEqual(q_auto.dtype, np.int16)
            self.assertLessEqual(int(np.max(np.abs(q_auto))), qmax)
            blob_auto = pack_pose_codes(q_auto, s_auto)
            rt_auto = unpack_pose_codes(blob_auto)
            np.testing.assert_allclose(rt_auto, q_auto.astype(np.float32) * s_auto[None, :], rtol=1e-6, atol=1e-6)
            self.assertLess(len(blob_auto), q_auto.nbytes)

            # Explicit scales grid (with deliberate out-of-range sample to verify clamping).
            codes_ext = smooth.copy()
            codes_ext[0, 0] = 1e4
            codes_ext[1, 0] = -1e4
            q_exp, s_exp = quantize_pose_codes(codes_ext, bits=bits, scales=explicit_scales)
            self.assertEqual(q_exp.dtype, np.int16)
            np.testing.assert_array_equal(s_exp, explicit_scales)
            self.assertEqual(int(q_exp[0, 0]), qmax)
            self.assertEqual(int(q_exp[1, 0]), -qmax)
            self.assertLessEqual(int(np.max(np.abs(q_exp))), qmax)
            blob_exp = pack_pose_codes(q_exp, s_exp)
            rt_exp = unpack_pose_codes(blob_exp)
            np.testing.assert_allclose(rt_exp, q_exp.astype(np.float32) * explicit_scales[None, :], rtol=1e-6, atol=1e-6)

    def test_pack_unpack_pose_codes_int8_and_int16(self) -> None:
        n, d = 64, 18
        # Edge-case values to exercise modular two's-complement wraparound in delta coding.
        codes_i8 = np.random.randint(-128, 128, size=(n, d), dtype=np.int8)
        codes_i8[0, 0] = -128
        codes_i8[1, 0] = 127
        codes_i8[2, 0] = -128
        scales = (np.linspace(0.01, 0.25, d)).astype(np.float32)
        zp = (np.linspace(-2.0, 2.0, d)).astype(np.float32)

        for use_zp in (False, True):
            blob = pack_pose_codes(codes_i8, scales, zp if use_zp else None)
            got = unpack_pose_codes(blob)
            z = zp[None, :] if use_zp else 0.0
            expected = (codes_i8.astype(np.float32) - z) * scales[None, :]
            np.testing.assert_allclose(got, expected, rtol=1e-6, atol=1e-6)

        codes_i16 = np.random.randint(-32768, 32768, size=(n, d), dtype=np.int16)
        codes_i16[0, 1] = -32768
        codes_i16[1, 1] = 32767
        codes_i16[2, 1] = -32768

        for use_zp in (False, True):
            blob = pack_pose_codes(codes_i16, scales, zp if use_zp else None)
            got = unpack_pose_codes(blob)
            z = zp[None, :] if use_zp else 0.0
            expected = (codes_i16.astype(np.float32) - z) * scales[None, :]
            np.testing.assert_allclose(got, expected, rtol=1e-5, atol=1e-5)

        # Verify smooth temporal codes compress strongly.
        t = np.linspace(0.0, 4.0, 600, dtype=np.float32)[:, None]
        smooth = np.sin(t + np.arange(18, dtype=np.float32)[None, :] * 0.2)
        q_s, s_s = quantize_pose_codes(smooth, bits=8)
        blob_s = pack_pose_codes(q_s, s_s)
        self.assertLess(len(blob_s), q_s.nbytes)


class TestRawFrameWriter(unittest.TestCase):
    def test_streaming_write_pairs_and_size(self) -> None:
        SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        h, w, c = 16, 20, 3
        b1, b2 = 3, 2
        e1 = np.random.randint(0, 256, size=(b1, h, w, c), dtype=np.uint8)
        o1 = np.random.randint(0, 256, size=(b1, h, w, c), dtype=np.uint8)
        e2 = np.random.randint(0, 256, size=(b2, h, w, c), dtype=np.uint8)
        o2 = np.random.randint(0, 256, size=(b2, h, w, c), dtype=np.uint8)

        with tempfile.TemporaryDirectory(dir=str(SCRATCH_ROOT)) as td:
            out_path = Path(td) / "nested" / "0.raw"
            with RawFrameWriter(
                out_path=out_path,
                height=h,
                width=w,
                channels=c,
                expected_frames=2 * (b1 + b2),
            ) as writer:
                writer.write_pairs(e1, o1)
                writer.write_pairs(e2, o2)
                self.assertEqual(writer.frames_written, 2 * (b1 + b2))
                self.assertEqual(writer.bytes_written, 2 * (b1 + b2) * h * w * c)

            expected = np.concatenate([interleave_pairs(e1, o1), interleave_pairs(e2, o2)], axis=0)
            self.assertEqual(out_path.stat().st_size, expected.nbytes)
            disk = np.frombuffer(out_path.read_bytes(), dtype=np.uint8).reshape(expected.shape)
            np.testing.assert_array_equal(disk, expected)

    def test_writer_works_through_memfd_symlink(self) -> None:
        if not hasattr(os, "memfd_create"):
            self.skipTest("memfd_create not available")
        SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        h, w, c = 8, 12, 3
        even = np.full((2, h, w, c), 11, dtype=np.uint8)
        odd = np.full((2, h, w, c), 222, dtype=np.uint8)
        with tempfile.TemporaryDirectory(dir=str(SCRATCH_ROOT)) as td:
            link = Path(td) / "0.raw"
            with os.fdopen(os.memfd_create("test_raw"), "w+b") as mf:
                link.symlink_to(f"/proc/self/fd/{mf.fileno()}")
                with RawFrameWriter(link, height=h, width=w, channels=c, expected_frames=4) as writer:
                    writer.write_pairs(even, odd)
                self.assertTrue(link.is_symlink())
                self.assertEqual(link.stat().st_size, 4 * h * w * c)
                got = np.frombuffer(link.read_bytes(), dtype=np.uint8).reshape(4, h, w, c)
                np.testing.assert_array_equal(got[0::2], even)
                np.testing.assert_array_equal(got[1::2], odd)

    def test_writer_rejects_wrong_frame_count(self) -> None:
        SCRATCH_ROOT.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=str(SCRATCH_ROOT)) as td:
            out_path = Path(td) / "bad.raw"
            with self.assertRaises(ValueError):
                with RawFrameWriter(out_path, height=4, width=4, channels=3, expected_frames=4) as writer:
                    writer.write_frame(np.zeros((4, 4, 3), dtype=np.uint8))


if __name__ == "__main__":
    unittest.main()
