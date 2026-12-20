"""Streaming raw RGB frame writer for headerless uint8 0.raw outputs.

Decoder-only module: never imports tools/, never reads videos/ or models/.
Writes sequentially via standard buffered file I/O so it works identically on
both regular files and /proc/self/fd/<memfd> symlinks used by benchmark.py.
"""
from __future__ import annotations

from pathlib import Path
from typing import Optional

import numpy as np

DEFAULT_HEIGHT = 874
DEFAULT_WIDTH = 1164
DEFAULT_CHANNELS = 3
DEFAULT_NUM_FRAMES = 1200


def interleave_pairs(even_frames: np.ndarray, odd_frames: np.ndarray) -> np.ndarray:
    """Interleave (B, H, W, C) even and odd uint8 batches into (2*B, H, W, C)."""
    even = np.asarray(even_frames)
    odd = np.asarray(odd_frames)
    if even.dtype != np.uint8 or odd.dtype != np.uint8:
        raise ValueError(f"Expected uint8 frame batches, got {even.dtype} and {odd.dtype}")
    if even.ndim != 4 or odd.shape != even.shape:
        raise ValueError(f"Expected matching (B, H, W, C) shapes, got {even.shape} and {odd.shape}")
    bsz, h, w, c = even.shape
    out = np.empty((2 * bsz, h, w, c), dtype=np.uint8)
    out[0::2] = even
    out[1::2] = odd
    return out


class RawFrameWriter:
    """Sequential buffered writer for headerless uint8 RGB raw video files."""

    def __init__(
        self,
        out_path: str | Path,
        height: int = DEFAULT_HEIGHT,
        width: int = DEFAULT_WIDTH,
        channels: int = DEFAULT_CHANNELS,
        expected_frames: Optional[int] = DEFAULT_NUM_FRAMES,
        buffer_bytes: int = 16 * 1024 * 1024,
    ) -> None:
        self.out_path = Path(out_path)
        self.height = int(height)
        self.width = int(width)
        self.channels = int(channels)
        self.expected_frames = None if expected_frames is None else int(expected_frames)
        self.buffer_bytes = int(buffer_bytes)
        self.frame_bytes = self.height * self.width * self.channels

        self._file = None
        self._frames_written = 0
        self._bytes_written = 0

    @property
    def frames_written(self) -> int:
        return self._frames_written

    @property
    def bytes_written(self) -> int:
        return self._bytes_written

    def open(self) -> "RawFrameWriter":
        if self._file is not None:
            raise RuntimeError("RawFrameWriter is already open")
        self.out_path.parent.mkdir(parents=True, exist_ok=True)
        # Do not unlink/replace out_path so memfd symlinks remain intact.
        self._file = open(self.out_path, "wb", buffering=self.buffer_bytes)
        return self

    def __enter__(self) -> "RawFrameWriter":
        return self.open()

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        if self._file is None:
            return
        if exc_type is not None:
            try:
                self._file.close()
            finally:
                self._file = None
            return
        self.close()

    def _check_open(self):
        if self._file is None:
            raise RuntimeError("RawFrameWriter is not open")
        return self._file

    def write_frame(self, frame: np.ndarray) -> None:
        f = self._check_open()
        arr = np.asarray(frame)
        if arr.dtype != np.uint8:
            raise ValueError(f"Expected uint8 frame, got {arr.dtype}")
        expected_shape = (self.height, self.width, self.channels)
        if arr.shape != expected_shape:
            raise ValueError(f"Expected frame shape {expected_shape}, got {arr.shape}")
        if not arr.flags.c_contiguous:
            arr = np.ascontiguousarray(arr)
        written = f.write(memoryview(arr))
        if written != self.frame_bytes:
            raise IOError(f"Short write: {written} != {self.frame_bytes}")
        self._frames_written += 1
        self._bytes_written += written

    def write_frames(self, frames: np.ndarray) -> None:
        f = self._check_open()
        arr = np.asarray(frames)
        if arr.dtype != np.uint8:
            raise ValueError(f"Expected uint8 frames, got {arr.dtype}")
        if arr.ndim != 4 or arr.shape[1:] != (self.height, self.width, self.channels):
            raise ValueError(
                f"Expected shape (B, {self.height}, {self.width}, {self.channels}), got {arr.shape}"
            )
        if arr.shape[0] == 0:
            return
        if not arr.flags.c_contiguous:
            arr = np.ascontiguousarray(arr)
        expected_bytes = arr.shape[0] * self.frame_bytes
        written = f.write(memoryview(arr))
        if written != expected_bytes:
            raise IOError(f"Short write: {written} != {expected_bytes}")
        self._frames_written += arr.shape[0]
        self._bytes_written += written

    def write_pairs(self, even_frames: np.ndarray, odd_frames: np.ndarray) -> None:
        interleaved = interleave_pairs(even_frames, odd_frames)
        self.write_frames(interleaved)

    def close(self) -> None:
        if self._file is None:
            return
        try:
            self._file.flush()
        finally:
            self._file.close()
            self._file = None
        if self.expected_frames is not None and self._frames_written != self.expected_frames:
            raise ValueError(
                f"Expected {self.expected_frames} frames in {self.out_path}, wrote {self._frames_written}"
            )
