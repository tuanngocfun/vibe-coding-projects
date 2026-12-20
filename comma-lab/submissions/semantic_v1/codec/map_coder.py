"""Python ctypes wrapper around the deterministic integer-only C99 map coder."""

from __future__ import annotations

import ctypes
import hashlib
import os
import subprocess
import threading
from pathlib import Path

import numpy as np

_HERE = Path(__file__).resolve().parent
_SRC_PATH = _HERE / "map_coder.c"
_DEFAULT_SO_PATH = _HERE / "libmap_coder.so"
_FREQ_TOTAL = 65536.0

_ERR_MESSAGES = {
    -1: "invalid argument",
    -2: "invalid or corrupted map stream header",
    -3: "out of memory",
    -4: "truncated or corrupted map bitstream",
    -5: "pixel value out of range (expected 0..4)",
}

_LIB_LOCK = threading.Lock()
_LIB: ctypes.CDLL | None = None
_LIB_SRC_MTIME_NS: int | None = None


def _select_so_path() -> Path:
    if os.access(_HERE, os.W_OK):
        return _DEFAULT_SO_PATH
    tmp_root = Path(os.environ.get("TMPDIR", "/data/ngocnt/comma_v2_work/tmp"))
    tmp_root.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(str(_SRC_PATH).encode("utf-8")).hexdigest()[:12]
    return tmp_root / f"semantic_v1_libmap_coder_{digest}.so"


def _compile_shared_lib(src: Path, dst: Path) -> None:
    tmp_dst = dst.with_name(f".{dst.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    cmd = [
        "gcc",
        "-O3",
        "-std=c99",
        "-shared",
        "-fPIC",
        "-Wall",
        "-Wextra",
        "-Werror",
        "-o",
        str(tmp_dst),
        str(src),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if proc.returncode != 0:
            raise RuntimeError(
                f"Failed to compile {src}:\nstdout:\n{proc.stdout}\nstderr:\n{proc.stderr}"
            )
        os.replace(tmp_dst, dst)
    finally:
        if tmp_dst.exists():
            try:
                tmp_dst.unlink()
            except OSError:
                pass


def _configure_lib(lib: ctypes.CDLL) -> ctypes.CDLL:
    lib.mc_encode.argtypes = [
        ctypes.POINTER(ctypes.c_uint8),
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.POINTER(ctypes.POINTER(ctypes.c_uint8)),
        ctypes.POINTER(ctypes.c_size_t),
    ]
    lib.mc_encode.restype = ctypes.c_int

    lib.mc_decode_header.argtypes = [
        ctypes.POINTER(ctypes.c_uint8),
        ctypes.c_size_t,
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
    ]
    lib.mc_decode_header.restype = ctypes.c_int

    lib.mc_decode.argtypes = [
        ctypes.POINTER(ctypes.c_uint8),
        ctypes.c_size_t,
        ctypes.POINTER(ctypes.c_uint8),
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int),
    ]
    lib.mc_decode.restype = ctypes.c_int

    lib.mc_bit_cost.argtypes = [
        ctypes.POINTER(ctypes.c_uint8),
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.POINTER(ctypes.c_uint32),
    ]
    lib.mc_bit_cost.restype = ctypes.c_int

    lib.mc_free.argtypes = [ctypes.c_void_p]
    lib.mc_free.restype = None
    return lib


def _load_lib() -> ctypes.CDLL:
    global _LIB, _LIB_SRC_MTIME_NS
    with _LIB_LOCK:
        src_stat = _SRC_PATH.stat()
        src_mtime_ns = src_stat.st_mtime_ns
        if _LIB is not None and _LIB_SRC_MTIME_NS == src_mtime_ns:
            return _LIB

        so_path = _select_so_path()
        needs_build = (not so_path.exists()) or (so_path.stat().st_mtime_ns < src_mtime_ns)
        if needs_build:
            _compile_shared_lib(_SRC_PATH, so_path)

        lib = _configure_lib(ctypes.CDLL(str(so_path)))
        _LIB = lib
        _LIB_SRC_MTIME_NS = src_mtime_ns
        return lib


def _check_rc(rc: int, context: str) -> None:
    if rc != 0:
        msg = _ERR_MESSAGES.get(rc, f"error code {rc}")
        raise ValueError(f"map_coder {context} failed: {msg}")


def _validate_maps(maps: np.ndarray) -> np.ndarray:
    arr = np.asarray(maps)
    if arr.ndim != 3:
        raise ValueError(f"maps must be 3D (N, H, W), got shape {arr.shape}")
    if arr.dtype != np.uint8:
        raise ValueError(f"maps must have dtype uint8, got {arr.dtype}")
    if arr.shape[0] <= 0 or arr.shape[1] <= 0 or arr.shape[2] <= 0:
        raise ValueError(f"maps dimensions must be positive, got shape {arr.shape}")
    arr = np.ascontiguousarray(arr)
    if int(arr.max()) > 4:
        raise ValueError(f"maps values must be in 0..4, got max {int(arr.max())}")
    return arr


def _blob_to_c_buffer(blob: bytes | bytearray | memoryview) -> tuple[bytes, ctypes.POINTER(ctypes.c_uint8), int]:
    if not isinstance(blob, (bytes, bytearray, memoryview)):
        raise ValueError(f"blob must be bytes-like, got {type(blob).__name__}")
    raw = bytes(blob)
    if not raw:
        raise ValueError("blob is empty")
    arr = np.frombuffer(raw, dtype=np.uint8)
    ptr = arr.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8))
    return raw, ptr, len(raw)


def decode_header(blob: bytes | bytearray | memoryview) -> tuple[int, int, int, bool]:
    """Decode the header of an encoded semantic map stream.

    Returns (n, h, w, bottom_up).
    """
    lib = _load_lib()
    raw, ptr, length = _blob_to_c_buffer(blob)
    n = ctypes.c_int()
    h = ctypes.c_int()
    w = ctypes.c_int()
    bottom_up = ctypes.c_int()
    rc = lib.mc_decode_header(
        ptr,
        ctypes.c_size_t(length),
        ctypes.byref(n),
        ctypes.byref(h),
        ctypes.byref(w),
        ctypes.byref(bottom_up),
    )
    del raw  # keep alive until after C call
    _check_rc(rc, "decode_header")
    return (int(n.value), int(h.value), int(w.value), bool(bottom_up.value))


def encode(maps: np.ndarray, bottom_up: bool = True) -> bytes:
    """Losslessly encode uint8 semantic maps of shape (N, H, W) with values 0..4."""
    lib = _load_lib()
    arr = _validate_maps(maps)
    n, h, w = arr.shape
    out_ptr = ctypes.POINTER(ctypes.c_uint8)()
    out_len = ctypes.c_size_t()
    in_ptr = arr.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8))

    rc = lib.mc_encode(
        in_ptr,
        ctypes.c_int(n),
        ctypes.c_int(h),
        ctypes.c_int(w),
        ctypes.c_int(1 if bottom_up else 0),
        ctypes.byref(out_ptr),
        ctypes.byref(out_len),
    )
    _check_rc(rc, "encode")
    try:
        return ctypes.string_at(out_ptr, out_len.value)
    finally:
        if out_ptr:
            lib.mc_free(out_ptr)


def decode(blob: bytes | bytearray | memoryview) -> np.ndarray:
    """Losslessly decode semantic maps encoded by :func:`encode`."""
    lib = _load_lib()
    raw, ptr, length = _blob_to_c_buffer(blob)
    n, h, w, _bottom_up = decode_header(raw)
    out = np.empty((n, h, w), dtype=np.uint8)
    out_ptr = out.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8))

    rc = lib.mc_decode(
        ptr,
        ctypes.c_size_t(length),
        out_ptr,
        None,
        None,
        None,
        None,
    )
    del raw  # keep alive until after C call
    _check_rc(rc, "decode")
    return out


def bit_cost_map(maps: np.ndarray, bottom_up: bool = True) -> np.ndarray:
    """Return exact per-pixel coder bit cost -log2(p) as float32 array (N, H, W)."""
    lib = _load_lib()
    arr = _validate_maps(maps)
    n, h, w = arr.shape
    freq_hit = np.empty((n, h, w), dtype=np.uint32)
    in_ptr = arr.ctypes.data_as(ctypes.POINTER(ctypes.c_uint8))
    out_ptr = freq_hit.ctypes.data_as(ctypes.POINTER(ctypes.c_uint32))

    rc = lib.mc_bit_cost(
        in_ptr,
        ctypes.c_int(n),
        ctypes.c_int(h),
        ctypes.c_int(w),
        ctypes.c_int(1 if bottom_up else 0),
        out_ptr,
    )
    _check_rc(rc, "bit_cost")
    return (-np.log2(freq_hit.astype(np.float64) / _FREQ_TOTAL)).astype(np.float32)
