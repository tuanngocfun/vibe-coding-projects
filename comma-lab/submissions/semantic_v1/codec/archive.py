"""Deterministic binary archive container for semantic_v1.

Binary format (all integers little-endian):
    Header (10 bytes):
        magic:         4 bytes  b"SMVC"
        version:       uint16   1
        section_count: uint32   number of sections
    Repeated section_count times:
        name_len:      uint32   UTF-8 byte length of section name
        payload_len:   uint64   byte length of raw payload
        section_crc32: uint32   CRC32(name_bytes + payload) & 0xFFFFFFFF
        name_bytes:    name_len bytes
        payload:       payload_len bytes
    Footer (4 bytes):
        archive_crc32: uint32   CRC32(header + all sections) & 0xFFFFFFFF
"""

from __future__ import annotations

import struct
import zlib
from collections.abc import Mapping

MAGIC = b"SMVC"
VERSION = 1

_HEADER_STRUCT = struct.Struct("<4sHI")
_SECTION_HEADER_STRUCT = struct.Struct("<IQI")
_FOOTER_STRUCT = struct.Struct("<I")


def _to_bytes_view(data: bytes | bytearray | memoryview, label: str) -> memoryview:
    if isinstance(data, (bytes, bytearray)):
        return memoryview(data)
    if isinstance(data, memoryview):
        return data.cast("B")
    raise ValueError(f"{label} must be bytes-like, got {type(data).__name__}")


def pack_sections(sections: Mapping[str, bytes]) -> bytes:
    """Pack named byte payloads into a checksummed SMVC v1 binary container."""
    if not isinstance(sections, Mapping):
        raise ValueError(f"sections must be a mapping, got {type(sections).__name__}")

    encoded_entries: list[tuple[bytes, bytes]] = []
    for name, payload in sections.items():
        if not isinstance(name, str):
            raise ValueError(f"section name must be str, got {type(name).__name__}")
        if not isinstance(payload, (bytes, bytearray, memoryview)):
            raise ValueError(
                f"section {name!r} payload must be bytes-like, got {type(payload).__name__}"
            )
        name_bytes = name.encode("utf-8")
        payload_bytes = bytes(payload)
        encoded_entries.append((name_bytes, payload_bytes))

    # Canonical ordering for bit-exact determinism across runs.
    encoded_entries.sort(key=lambda item: item[0])

    parts: list[bytes] = [_HEADER_STRUCT.pack(MAGIC, VERSION, len(encoded_entries))]
    archive_crc = zlib.crc32(parts[0]) & 0xFFFFFFFF

    for name_bytes, payload_bytes in encoded_entries:
        sec_crc = zlib.crc32(name_bytes)
        sec_crc = zlib.crc32(payload_bytes, sec_crc) & 0xFFFFFFFF
        sec_hdr = _SECTION_HEADER_STRUCT.pack(len(name_bytes), len(payload_bytes), sec_crc)

        archive_crc = zlib.crc32(sec_hdr, archive_crc)
        archive_crc = zlib.crc32(name_bytes, archive_crc)
        archive_crc = zlib.crc32(payload_bytes, archive_crc) & 0xFFFFFFFF

        parts.append(sec_hdr)
        parts.append(name_bytes)
        parts.append(payload_bytes)

    parts.append(_FOOTER_STRUCT.pack(archive_crc))
    return b"".join(parts)


def unpack_sections(blob: bytes | bytearray | memoryview) -> dict[str, bytes]:
    """Unpack and verify an SMVC v1 binary container."""
    view = _to_bytes_view(blob, "blob")
    total_len = len(view)
    min_len = _HEADER_STRUCT.size + _FOOTER_STRUCT.size
    if total_len < min_len:
        raise ValueError(
            f"archive too short: {total_len} bytes (minimum {min_len})"
        )

    body_len = total_len - _FOOTER_STRUCT.size
    magic, version, section_count = _HEADER_STRUCT.unpack_from(view, 0)
    if magic != MAGIC:
        raise ValueError(f"invalid archive magic: {magic!r} (expected {MAGIC!r})")
    if version != VERSION:
        raise ValueError(f"unsupported archive version: {version} (expected {VERSION})")

    (expected_archive_crc,) = _FOOTER_STRUCT.unpack_from(view, body_len)
    actual_archive_crc = zlib.crc32(view[:body_len]) & 0xFFFFFFFF
    if actual_archive_crc != expected_archive_crc:
        raise ValueError(
            f"archive CRC32 mismatch: expected 0x{expected_archive_crc:08x}, "
            f"got 0x{actual_archive_crc:08x}"
        )

    offset = _HEADER_STRUCT.size
    result: dict[str, bytes] = {}
    for idx in range(section_count):
        if offset + _SECTION_HEADER_STRUCT.size > body_len:
            raise ValueError(f"truncated section header at index {idx}")
        name_len, payload_len, expected_sec_crc = _SECTION_HEADER_STRUCT.unpack_from(
            view, offset
        )
        offset += _SECTION_HEADER_STRUCT.size

        if name_len > body_len - offset:
            raise ValueError(f"truncated section name at index {idx}")
        name_view = view[offset : offset + name_len]
        offset += name_len

        if payload_len > body_len - offset:
            raise ValueError(f"truncated section payload at index {idx}")
        payload_view = view[offset : offset + payload_len]
        offset += payload_len

        actual_sec_crc = zlib.crc32(name_view)
        actual_sec_crc = zlib.crc32(payload_view, actual_sec_crc) & 0xFFFFFFFF
        if actual_sec_crc != expected_sec_crc:
            raise ValueError(
                f"section {idx} CRC32 mismatch: expected 0x{expected_sec_crc:08x}, "
                f"got 0x{actual_sec_crc:08x}"
            )

        try:
            name = name_view.tobytes().decode("utf-8")
        except UnicodeDecodeError as exc:
            raise ValueError(f"section {idx} has invalid UTF-8 name") from exc

        if name in result:
            raise ValueError(f"duplicate section name: {name!r}")
        result[name] = payload_view.tobytes()

    if offset != body_len:
        raise ValueError(
            f"trailing garbage in archive: {body_len - offset} unexpected bytes"
        )

    return result
