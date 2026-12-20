"""Unit tests for codec.map_coder."""

from __future__ import annotations

import hashlib
import re
import time
import unittest
from pathlib import Path

import numpy as np

from codec import map_coder

_REAL_MAPS_PATH = Path("/home/ngocnt/experiments/2026-12-19_comma-lab/results/dali/maps.npy")
_C_SRC_PATH = Path(__file__).resolve().parent.parent / "codec" / "map_coder.c"


def _sha256(arr: np.ndarray) -> str:
    return hashlib.sha256(np.ascontiguousarray(arr).tobytes()).hexdigest()


def _make_lanes_and_moving_box(n: int = 8, h: int = 64, w: int = 96) -> np.ndarray:
    maps = np.zeros((n, h, w), dtype=np.uint8)
    maps[:, : h // 2, :] = 0  # sky
    maps[:, h // 2 :, :] = 1  # road
    # Static perspective lane lines (class 2)
    for y in range(h // 2, h):
        offset = int((y - h // 2) * 0.8)
        lx = max(0, w // 2 - 4 - offset)
        rx = min(w - 1, w // 2 + 4 + offset)
        maps[:, y, lx : min(w, lx + 2)] = 2
        maps[:, y, rx : min(w, rx + 2)] = 2
    # Moving car box (class 3) with windshield (class 4)
    for t in range(n):
        x0 = 10 + t * 5
        y0 = h // 2 - 6 + (t % 3)
        maps[t, y0 : y0 + 18, x0 : x0 + 22] = 3
        maps[t, y0 + 2 : y0 + 7, x0 + 4 : x0 + 18] = 4
    return maps


class TestMapCoder(unittest.TestCase):
    def _assert_round_trip(self, maps: np.ndarray, bottom_up: bool, check_cost: bool = True) -> bytes:
        blob = map_coder.encode(maps, bottom_up=bottom_up)
        blob2 = map_coder.encode(maps, bottom_up=bottom_up)
        self.assertEqual(blob, blob2, "encoder must be deterministic")

        hdr = map_coder.decode_header(blob)
        self.assertEqual(hdr, (maps.shape[0], maps.shape[1], maps.shape[2], bottom_up))

        decoded = map_coder.decode(blob)
        self.assertEqual(decoded.dtype, np.uint8)
        self.assertEqual(decoded.shape, maps.shape)
        self.assertEqual(_sha256(decoded), _sha256(maps))

        if check_cost:
            cost = map_coder.bit_cost_map(maps, bottom_up=bottom_up)
            self.assertEqual(cost.dtype, np.float32)
            self.assertEqual(cost.shape, maps.shape)
            self.assertTrue(np.all(np.isfinite(cost)))
            self.assertTrue(np.all(cost > 0.0))
            est_bytes = float(cost.astype(np.float64).sum() / 8.0) + 25.0
            actual_bytes = float(len(blob))
            # Range coder overhead is tiny (< 1-2% + header/flush)
            self.assertAlmostEqual(
                actual_bytes,
                est_bytes,
                delta=max(16.0, 0.02 * est_bytes),
            )
        return blob

    def test_no_floats_in_c_source(self) -> None:
        src = _C_SRC_PATH.read_text(encoding="utf-8")
        # Strip block and line comments before checking tokens
        src_nc = re.sub(r"/\*.*?\*/", "", src, flags=re.S)
        src_nc = re.sub(r"//[^\n]*", "", src_nc)
        self.assertIsNone(re.search(r"\bfloat\b", src_nc))
        self.assertIsNone(re.search(r"\bdouble\b", src_nc))
        self.assertNotIn("math.h", src_nc)

    def test_constant_maps(self) -> None:
        for val in range(5):
            maps = np.full((4, 32, 48), val, dtype=np.uint8)
            for bu in (True, False):
                blob = self._assert_round_trip(maps, bottom_up=bu)
                self.assertLess(len(blob), 200)

    def test_single_pixel_and_single_frame(self) -> None:
        tiny = np.array([[[3]]], dtype=np.uint8)
        one_frame = _make_lanes_and_moving_box(n=1, h=48, w=64)
        for arr in (tiny, one_frame):
            for bu in (True, False):
                self._assert_round_trip(arr, bottom_up=bu)

    def test_uniform_random(self) -> None:
        rng = np.random.default_rng(12345)
        maps = rng.integers(0, 5, size=(3, 40, 50), dtype=np.uint8)
        for bu in (True, False):
            self._assert_round_trip(maps, bottom_up=bu)

    def test_lanes_and_moving_box(self) -> None:
        maps = _make_lanes_and_moving_box(n=8, h=64, w=96)
        for bu in (True, False):
            blob = self._assert_round_trip(maps, bottom_up=bu)
            # Raw bytes = 8 * 64 * 96 = 49152; coded must be vastly smaller
            self.assertLess(len(blob), 3000)

    def test_scene_cuts(self) -> None:
        rng = np.random.default_rng(999)
        part1 = _make_lanes_and_moving_box(n=3, h=48, w=64)
        part2 = np.full((2, 48, 64), 4, dtype=np.uint8)
        part2[:, 20:, :] = 1
        part3 = rng.integers(0, 5, size=(2, 48, 64), dtype=np.uint8)
        part4 = np.flip(_make_lanes_and_moving_box(n=3, h=48, w=64), axis=2).copy()
        maps = np.concatenate([part1, part2, part3, part4], axis=0)
        for bu in (True, False):
            self._assert_round_trip(maps, bottom_up=bu)

    def test_all_boundary_classes_carry_stress(self) -> None:
        # Alternating extreme classes (0 and 4) exercises range coder carry propagation.
        maps = np.zeros((2, 32, 64), dtype=np.uint8)
        maps[:, :, ::2] = 4
        maps[:, 1::2, :] = 4 - maps[:, 1::2, :]
        for bu in (True, False):
            self._assert_round_trip(maps, bottom_up=bu)

    def test_non_contiguous_input(self) -> None:
        base = _make_lanes_and_moving_box(n=4, h=32, w=48)
        non_contig = base[:, ::2, ::2]
        self.assertFalse(non_contig.flags["C_CONTIGUOUS"])
        self._assert_round_trip(non_contig, bottom_up=True)

    def test_validation_errors(self) -> None:
        with self.assertRaises(ValueError):
            map_coder.encode(np.zeros((4, 4), dtype=np.uint8))
        with self.assertRaises(ValueError):
            map_coder.encode(np.zeros((1, 4, 4), dtype=np.int32))
        with self.assertRaises(ValueError):
            map_coder.encode(np.full((1, 4, 4), 5, dtype=np.uint8))
        with self.assertRaises(ValueError):
            map_coder.encode(np.zeros((0, 4, 4), dtype=np.uint8))
        with self.assertRaises(ValueError):
            map_coder.decode(b"")
        with self.assertRaises(ValueError):
            map_coder.decode(b"BADHEADER01234567890123456")

    @unittest.skipUnless(_REAL_MAPS_PATH.exists(), "real DALI maps.npy not available")
    def test_real_dali_slice_10_frames(self) -> None:
        maps_full = np.load(_REAL_MAPS_PATH, mmap_mode="r")
        slc = np.ascontiguousarray(maps_full[:10], dtype=np.uint8)
        expected_sha = _sha256(slc)

        for bu in (True, False):
            blob = map_coder.encode(slc, bottom_up=bu)
            t0 = time.perf_counter()
            decoded = map_coder.decode(blob)
            dec_s = time.perf_counter() - t0
            self.assertEqual(_sha256(decoded), expected_sha)
            self.assertLess(dec_s, 2.0, f"decode too slow: {dec_s:.3f}s")

            cost = map_coder.bit_cost_map(slc, bottom_up=bu)
            est_bytes = float(cost.astype(np.float64).sum() / 8.0) + 25.0
            actual_bytes = float(len(blob))
            self.assertAlmostEqual(
                actual_bytes,
                est_bytes,
                delta=max(16.0, 0.02 * est_bytes),
            )


if __name__ == "__main__":
    unittest.main()
