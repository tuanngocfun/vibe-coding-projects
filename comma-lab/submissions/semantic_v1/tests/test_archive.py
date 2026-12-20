"""Unit tests for codec.archive."""

from __future__ import annotations

import struct
import unittest
import zlib

from codec.archive import MAGIC, VERSION, pack_sections, unpack_sections


class TestArchive(unittest.TestCase):
    def test_round_trip_basic(self) -> None:
        sections = {
            "meta.json": b'{"version": 1, "frames": 600}',
            "maps": b"\x00\x01\x02\x03\x04" * 100,
            "weights": bytes(range(256)),
        }
        blob = pack_sections(sections)
        self.assertTrue(blob.startswith(MAGIC))
        unpacked = unpack_sections(blob)
        self.assertEqual(unpacked, sections)

    def test_deterministic_key_ordering(self) -> None:
        a = pack_sections({"b": b"222", "a": b"111", "c": b"333"})
        b = pack_sections({"c": b"333", "a": b"111", "b": b"222"})
        self.assertEqual(a, b)

    def test_empty_sections_container(self) -> None:
        blob = pack_sections({})
        self.assertEqual(unpack_sections(blob), {})

    def test_empty_payload_section(self) -> None:
        sections = {"empty": b"", "nonempty": b"abc"}
        blob = pack_sections(sections)
        self.assertEqual(unpack_sections(blob), sections)

    def test_unicode_keys(self) -> None:
        sections = {
            "mô_hình/bản_đồ": b"semantic-map-bytes",
            "日本語キー": b"\x01\x02\x03",
            "🚀_meta": b"rocket",
        }
        blob = pack_sections(sections)
        self.assertEqual(unpack_sections(blob), sections)

    def test_bad_magic_rejected(self) -> None:
        blob = bytearray(pack_sections({"a": b"hello"}))
        blob[0] = ord("X")
        with self.assertRaises(ValueError):
            unpack_sections(bytes(blob))

    def test_bad_version_rejected(self) -> None:
        blob = bytearray(pack_sections({"a": b"hello"}))
        struct.pack_into("<H", blob, 4, VERSION + 1)
        # Recompute archive CRC so we specifically hit the version check.
        body = bytes(blob[:-4])
        struct.pack_into("<I", blob, len(blob) - 4, zlib.crc32(body) & 0xFFFFFFFF)
        with self.assertRaises(ValueError):
            unpack_sections(bytes(blob))

    def test_archive_crc_failure_rejected(self) -> None:
        blob = bytearray(pack_sections({"a": b"hello world"}))
        blob[-1] ^= 0x01
        with self.assertRaises(ValueError):
            unpack_sections(bytes(blob))

    def test_payload_bitflip_rejected(self) -> None:
        blob = bytearray(pack_sections({"a": b"hello world"}))
        blob[len(blob) // 2] ^= 0x80
        with self.assertRaises(ValueError):
            unpack_sections(bytes(blob))

    def test_section_crc_failure_even_with_valid_archive_crc(self) -> None:
        blob = bytearray(pack_sections({"a": b"hello world"}))
        # Flip one payload byte and update footer archive CRC so section CRC catches it.
        blob[-5] ^= 0x01
        body = bytes(blob[:-4])
        struct.pack_into("<I", blob, len(blob) - 4, zlib.crc32(body) & 0xFFFFFFFF)
        with self.assertRaises(ValueError):
            unpack_sections(bytes(blob))

    def test_truncation_rejected(self) -> None:
        blob = pack_sections({"alpha": b"0123456789", "beta": b"abcdef"})
        for cut in (0, 1, 4, 10, len(blob) // 2, len(blob) - 1):
            with self.assertRaises(ValueError):
                unpack_sections(blob[:cut])

    def test_trailing_garbage_rejected(self) -> None:
        blob = bytearray(pack_sections({"a": b"xyz"}))
        body = bytes(blob[:-4]) + b"\x00"
        crc = zlib.crc32(body) & 0xFFFFFFFF
        corrupted = body + struct.pack("<I", crc)
        with self.assertRaises(ValueError):
            unpack_sections(corrupted)

    def test_invalid_pack_inputs(self) -> None:
        with self.assertRaises(ValueError):
            pack_sections({123: b"bad"})  # type: ignore[dict-item]
        with self.assertRaises(ValueError):
            pack_sections({"ok": "not-bytes"})  # type: ignore[dict-item]


if __name__ == "__main__":
    unittest.main()
