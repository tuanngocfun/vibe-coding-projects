"""Deterministic even-frame pose carrier generator and serialization.

Decoder-only module: never imports tools/, never reads videos/ or models/.
All learned weights and per-pair pose codes are explicitly serialized by
pack_even_weights / pack_pose_codes and stored inside archive.zip.
"""
from __future__ import annotations

import json
import lzma
import math
import struct
from typing import Dict, List, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

EVEN_WEIGHTS_MAGIC = b"EVFW"
EVEN_WEIGHTS_VERSION = 1

POSE_CODES_MAGIC = b"PCSD"
POSE_CODES_VERSION = 1
_DTYPE_INT8 = 1
_DTYPE_INT16 = 2

DEFAULT_HEIGHT = 384
DEFAULT_WIDTH = 512


def build_analytic_basis(
    height: int,
    width: int,
    num_basis: int,
    device: torch.device | str = "cpu",
    dtype: torch.dtype = torch.float32,
) -> torch.Tensor:
    """Compute zero-byte deterministic 2D smooth spatial basis maps (M, H, W)."""
    if num_basis <= 0:
        return torch.zeros((0, height, width), device=device, dtype=dtype)

    # Pixel-center normalized coordinates in (-1, 1) matching align_corners=False.
    ys = (torch.arange(height, device=device, dtype=dtype) + 0.5) * (2.0 / height) - 1.0
    xs = (torch.arange(width, device=device, dtype=dtype) + 0.5) * (2.0 / width) - 1.0
    yy, xx = torch.meshgrid(ys, xs, indexing="ij")

    pi = math.pi
    cx1 = torch.cos(pi * xx)
    sx1 = torch.sin(pi * xx)
    cy1 = torch.cos(pi * yy)
    sy1 = torch.sin(pi * yy)
    cx2 = torch.cos(2.0 * pi * xx)
    sx2 = torch.sin(2.0 * pi * xx)
    cy2 = torch.cos(2.0 * pi * yy)
    sy2 = torch.sin(2.0 * pi * yy)

    candidates = [
        torch.ones_like(xx),
        xx,
        yy,
        xx * xx,
        yy * yy,
        xx * yy,
        cx1,
        sx1,
        cy1,
        sy1,
        cx2 * yy,
        sx1 * cy1,
        # Deterministic extensions if num_basis > 12.
        sx2,
        cy2,
        sy2,
        cx1 * cy1,
        sx1 * sy1,
        cx1 * sy1,
        cx2 * cy1,
        sx2 * sy1,
        xx * xx * xx,
        yy * yy * yy,
        xx * xx * yy,
        xx * yy * yy,
    ]
    if num_basis <= len(candidates):
        return torch.stack(candidates[:num_basis], dim=0)

    # General higher-order trigonometric fallback for arbitrarily large num_basis.
    basis = list(candidates)
    order = 3
    while len(basis) < num_basis:
        for fy in range(order + 1):
            fx = order - fy
            basis.append(torch.cos(fx * pi * xx) * torch.cos(fy * pi * yy))
            if len(basis) == num_basis:
                break
            basis.append(torch.sin(fx * pi * xx) * torch.cos(fy * pi * yy))
            if len(basis) == num_basis:
                break
            basis.append(torch.cos(fx * pi * xx) * torch.sin(fy * pi * yy))
            if len(basis) == num_basis:
                break
            basis.append(torch.sin(fx * pi * xx) * torch.sin(fy * pi * yy))
            if len(basis) == num_basis:
                break
        order += 1
    return torch.stack(basis[:num_basis], dim=0)


class EvenFrameGenerator(nn.Module):
    """Generates even RGB frames conditioned on odd RGB frames and pose codes.

    pose_code layout (B, code_dim):
      - When has_code_proj is True (default whenever code_dim != 6 + num_basis),
        a compact linear layer self.code_proj projects pose_code -> (6 + num_basis)
        latent coefficients for the affine warp and analytic basis.
      - Otherwise latent = pose_code directly (backward compatible with v1 blobs).
      - latent[:, 0:6]: global affine warp (dx, dy, scale, rot, shear_x, shear_y)
      - latent[:, 6:6+num_basis]: zero-byte analytic 2D spatial basis coefficients
      - entire pose_code: FiLM conditioning vector for the optional tiny ConvNet residual
    """

    def __init__(
        self,
        hidden: int = 32,
        num_basis: int = 12,
        code_dim: int = 8,
        use_conv: bool = True,
        warp_scale: float = 0.12,
        basis_scale: float = 32.0,
        residual_scale: float = 64.0,
        has_code_proj: Optional[bool] = None,
    ) -> None:
        super().__init__()
        if hidden < 1:
            raise ValueError(f"hidden must be >= 1, got {hidden}")
        if num_basis < 0:
            raise ValueError(f"num_basis must be >= 0, got {num_basis}")
        if code_dim < 1:
            raise ValueError(f"code_dim must be >= 1, got {code_dim}")

        proj_dim = 6 + int(num_basis)
        if has_code_proj is None:
            has_code_proj = (int(code_dim) != proj_dim)
        has_code_proj = bool(has_code_proj)
        if not has_code_proj and int(code_dim) < proj_dim:
            raise ValueError(
                f"code_dim ({code_dim}) must be >= 6 + num_basis ({proj_dim}) when has_code_proj=False"
            )

        self.hidden = int(hidden)
        self.num_basis = int(num_basis)
        self.code_dim = int(code_dim)
        self.proj_dim = proj_dim
        self.use_conv = bool(use_conv)
        self.warp_scale = float(warp_scale)
        self.basis_scale = float(basis_scale)
        self.residual_scale = float(residual_scale)
        self.has_code_proj = has_code_proj

        self._basis_cache: Dict[Tuple[int, int, torch.device, torch.dtype], torch.Tensor] = {}

        if self.has_code_proj:
            self.code_proj = nn.Linear(self.code_dim, self.proj_dim)
            nn.init.normal_(self.code_proj.weight, mean=0.0, std=0.02)
            nn.init.zeros_(self.code_proj.bias)
            with torch.no_grad():
                diag = min(6, self.code_dim, self.proj_dim)
                self.code_proj.weight[:diag, :diag] = torch.eye(diag) * 0.25
        else:
            self.code_proj = None

        if self.use_conv:
            self.conv1 = nn.Conv2d(3, self.hidden, kernel_size=3, padding=1)
            self.film1 = nn.Linear(self.code_dim, 2 * self.hidden)
            self.conv2 = nn.Conv2d(self.hidden, self.hidden, kernel_size=3, padding=1)
            self.film2 = nn.Linear(self.code_dim, 2 * self.hidden)
            self.head = nn.Conv2d(self.hidden, 3, kernel_size=1)
            self._init_conv_weights()

    def _init_conv_weights(self) -> None:
        nn.init.kaiming_normal_(self.conv1.weight, nonlinearity="relu")
        nn.init.zeros_(self.conv1.bias)
        nn.init.kaiming_normal_(self.conv2.weight, nonlinearity="relu")
        nn.init.zeros_(self.conv2.bias)
        # Near-identity start: FiLM shifts near 0, residual head small.
        nn.init.zeros_(self.film1.weight)
        nn.init.zeros_(self.film1.bias)
        nn.init.zeros_(self.film2.weight)
        nn.init.zeros_(self.film2.bias)
        nn.init.normal_(self.head.weight, mean=0.0, std=0.01)
        nn.init.zeros_(self.head.bias)

    def config_dict(self) -> dict:
        return {
            "hidden": self.hidden,
            "num_basis": self.num_basis,
            "code_dim": self.code_dim,
            "use_conv": self.use_conv,
            "warp_scale": self.warp_scale,
            "basis_scale": self.basis_scale,
            "residual_scale": self.residual_scale,
            "has_code_proj": self.has_code_proj,
        }

    def _get_basis(self, height: int, width: int, device: torch.device, dtype: torch.dtype) -> torch.Tensor:
        key = (height, width, device, dtype)
        basis = self._basis_cache.get(key)
        if basis is None:
            basis = build_analytic_basis(height, width, self.num_basis, device=device, dtype=dtype)
            self._basis_cache[key] = basis
        return basis

    def _affine_warp(self, odd_rgb: torch.Tensor, warp_code: torch.Tensor) -> torch.Tensor:
        bsz, _, h, w = odd_rgb.shape
        dx = warp_code[:, 0] * self.warp_scale
        dy = warp_code[:, 1] * self.warp_scale
        sc = 1.0 + warp_code[:, 2] * self.warp_scale
        rot = warp_code[:, 3] * self.warp_scale
        shx = warp_code[:, 4] * self.warp_scale
        shy = warp_code[:, 5] * self.warp_scale

        cos_r = torch.cos(rot)
        sin_r = torch.sin(rot)
        m00 = sc * cos_r - sc * shy * sin_r
        m01 = sc * (shx * cos_r - sin_r)
        m10 = sc * (sin_r + shy * cos_r)
        m11 = sc * (cos_r + shx * sin_r)

        row0 = torch.stack([m00, m01, dx], dim=1)
        row1 = torch.stack([m10, m11, dy], dim=1)
        theta = torch.stack([row0, row1], dim=1)  # (B, 2, 3)

        grid = F.affine_grid(theta, size=(bsz, 3, h, w), align_corners=False)
        return F.grid_sample(
            odd_rgb,
            grid,
            mode="bilinear",
            padding_mode="border",
            align_corners=False,
        )

    def _conv_residual(self, warped_rgb: torch.Tensor, pose_code: torch.Tensor) -> torch.Tensor:
        _, _, h, w = warped_rgb.shape
        h_ds = max(1, h // 4)
        w_ds = max(1, w // 4)

        x = (warped_rgb / 255.0) - 0.5
        if (h_ds, w_ds) != (h, w):
            x = F.interpolate(x, size=(h_ds, w_ds), mode="bilinear", align_corners=False)

        x = self.conv1(x)
        g1, b1 = self.film1(pose_code).chunk(2, dim=1)
        x = F.silu(x * (1.0 + g1[:, :, None, None]) + b1[:, :, None, None])

        x = self.conv2(x)
        g2, b2 = self.film2(pose_code).chunk(2, dim=1)
        x = F.silu(x * (1.0 + g2[:, :, None, None]) + b2[:, :, None, None])

        res_low = torch.tanh(self.head(x)) * self.residual_scale
        if (h_ds, w_ds) != (h, w):
            return F.interpolate(res_low, size=(h, w), mode="bilinear", align_corners=False)
        return res_low

    def forward(self, odd_rgb: torch.Tensor, pose_code: torch.Tensor) -> torch.Tensor:
        if odd_rgb.ndim != 4 or odd_rgb.shape[1] != 3:
            raise ValueError(f"Expected odd_rgb (B, 3, H, W), got {tuple(odd_rgb.shape)}")
        if pose_code.ndim != 2 or pose_code.shape != (odd_rgb.shape[0], self.code_dim):
            raise ValueError(
                f"Expected pose_code ({odd_rgb.shape[0]}, {self.code_dim}), got {tuple(pose_code.shape)}"
            )

        latent = self.code_proj(pose_code) if self.code_proj is not None else pose_code
        out = self._affine_warp(odd_rgb, latent[:, :6])

        if self.num_basis > 0:
            _, _, h, w = odd_rgb.shape
            basis = self._get_basis(h, w, odd_rgb.device, odd_rgb.dtype)
            alpha = latent[:, 6 : 6 + self.num_basis]
            basis_field = torch.einsum("bm,mhw->bhw", alpha, basis).unsqueeze(1)
            out = out + basis_field * self.basis_scale

        if self.use_conv:
            out = out + self._conv_residual(out, pose_code)

        return torch.clamp(out, 0.0, 255.0)


def pack_even_weights(model: EvenFrameGenerator, bits: int = 8) -> bytes:
    """Serialize EvenFrameGenerator config + symmetrically quantized weights (lzma)."""
    if bits not in (8, 16):
        raise ValueError(f"bits must be 8 or 16, got {bits}")

    qmax = (1 << (bits - 1)) - 1
    np_dtype = np.int8 if bits == 8 else np.int16

    state = model.state_dict()
    tensors_meta: List[dict] = []
    scale_bytes = bytearray()
    payload_parts: List[bytes] = []

    for name in sorted(state.keys()):
        arr = state[name].detach().to(device="cpu", dtype=torch.float32).numpy()
        max_abs = float(np.max(np.abs(arr))) if arr.size > 0 else 0.0
        scale = float(np.float32(max_abs / qmax if max_abs > 0.0 else 1.0))
        q = np.clip(np.rint(arr / scale), -qmax, qmax).astype(np_dtype)
        tensors_meta.append({"name": name, "shape": list(arr.shape)})
        scale_bytes.extend(struct.pack("<f", scale))
        payload_parts.append(np.ascontiguousarray(q).tobytes())

    header = {
        "config": model.config_dict(),
        "tensors": tensors_meta,
    }
    header_bytes = json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    raw_payload = bytes(scale_bytes) + b"".join(payload_parts)
    compressed = lzma.compress(raw_payload, format=lzma.FORMAT_XZ, preset=9)

    return (
        EVEN_WEIGHTS_MAGIC
        + struct.pack("<BBI", EVEN_WEIGHTS_VERSION, bits, len(header_bytes))
        + header_bytes
        + compressed
    )


def load_even_weights(blob: bytes, device: str | torch.device = "cpu") -> EvenFrameGenerator:
    """Deserialize EvenFrameGenerator produced by pack_even_weights."""
    if len(blob) < 10 or blob[:4] != EVEN_WEIGHTS_MAGIC:
        raise ValueError("Invalid even weights magic or truncated header")

    version, bits, header_len = struct.unpack_from("<BBI", blob, 4)
    if version != EVEN_WEIGHTS_VERSION:
        raise ValueError(f"Unsupported even weights version: {version}")
    if bits not in (8, 16):
        raise ValueError(f"Unsupported bit depth in even weights: {bits}")

    header_end = 10 + header_len
    if header_end > len(blob):
        raise ValueError("Truncated even weights JSON header")

    header = json.loads(blob[10:header_end].decode("utf-8"))
    raw_payload = lzma.decompress(blob[header_end:], format=lzma.FORMAT_XZ)

    config = dict(header["config"])
    # Backward compatibility with v1 EVFW blobs serialized before has_code_proj existed.
    config.setdefault("has_code_proj", False)
    tensors_meta = header["tensors"]
    np_dtype = np.int8 if bits == 8 else np.int16
    elem_size = np.dtype(np_dtype).itemsize

    num_tensors = len(tensors_meta)
    offset = num_tensors * 4
    if offset > len(raw_payload):
        raise ValueError("Truncated even weights scale table")

    scales = struct.unpack_from(f"<{num_tensors}f", raw_payload, 0)
    state_dict: Dict[str, torch.Tensor] = {}

    for meta, scale in zip(tensors_meta, scales):
        shape = tuple(int(s) for s in meta["shape"])
        count = math.prod(shape)
        nbytes = count * elem_size
        end = offset + nbytes
        if end > len(raw_payload):
            raise ValueError(f"Truncated even weights payload for tensor {meta['name']}")
        q = np.frombuffer(raw_payload, dtype=np_dtype, count=count, offset=offset).reshape(shape)
        offset = end
        val = (q.astype(np.float32) * np.float32(scale)).copy()
        state_dict[meta["name"]] = torch.from_numpy(val)

    if offset != len(raw_payload):
        raise ValueError(f"Trailing bytes in even weights payload: {len(raw_payload) - offset}")

    model = EvenFrameGenerator(**config)
    model.load_state_dict(state_dict, strict=True)
    model.to(device=device, dtype=torch.float32).eval()
    return model


def quantize_pose_codes(
    codes: np.ndarray,
    bits: int = 12,
    scales: Optional[np.ndarray] = None,
) -> Tuple[np.ndarray, np.ndarray]:
    """Per-dimension symmetric quantization of (N, code_dim) float32 pose codes.

    Supports bits in {8, 10, 12, 16}. For bits > 8, values are stored in int16
    and clamped strictly to [-qmax, qmax] where qmax = (1 << (bits - 1)) - 1.
    If scales is provided, quantization uses that exact scale grid.
    """
    codes_f = np.asarray(codes, dtype=np.float32)
    if codes_f.ndim != 2:
        raise ValueError(f"Expected 2D codes (N, code_dim), got {codes_f.shape}")
    if bits not in (8, 10, 12, 16):
        raise ValueError(f"bits must be one of (8, 10, 12, 16), got {bits}")

    qmax = (1 << (bits - 1)) - 1
    np_dtype = np.int8 if bits == 8 else np.int16
    if scales is not None:
        scales_arr = np.broadcast_to(
            np.asarray(scales, dtype=np.float32), (codes_f.shape[1],)
        ).astype(np.float32, copy=True)
        if not np.all(np.isfinite(scales_arr)) or np.any(scales_arr <= 0.0):
            raise ValueError("scales must be finite and strictly positive")
    else:
        max_abs = (
            np.max(np.abs(codes_f), axis=0)
            if codes_f.shape[0] > 0
            else np.zeros(codes_f.shape[1], dtype=np.float32)
        )
        scales_arr = np.where(max_abs > 0.0, max_abs / float(qmax), 1.0).astype(np.float32)
    codes_q = np.clip(np.rint(codes_f / scales_arr[None, :]), -qmax, qmax).astype(np_dtype)
    return codes_q, scales_arr


def pack_pose_codes(
    codes_q: np.ndarray,
    scales: np.ndarray,
    zero_points: Optional[np.ndarray] = None,
) -> bytes:
    """Delta-encode quantized (N, code_dim) pose codes along time and compress with lzma."""
    arr = np.asarray(codes_q)
    if arr.ndim != 2:
        raise ValueError(f"Expected 2D codes_q (N, code_dim), got {arr.shape}")
    if arr.dtype == np.int8:
        dtype_code = _DTYPE_INT8
        u_dtype = np.uint8
        mask = 0xFF
    elif arr.dtype == np.int16:
        dtype_code = _DTYPE_INT16
        u_dtype = np.uint16
        mask = 0xFFFF
    else:
        raise ValueError(f"codes_q dtype must be int8 or int16, got {arr.dtype}")

    n_frames, code_dim = arr.shape
    scales_f = np.broadcast_to(np.asarray(scales, dtype=np.float32), (code_dim,)).astype("<f4", copy=False)

    has_zp = 0
    zp_bytes = b""
    if zero_points is not None:
        zp_f = np.broadcast_to(np.asarray(zero_points, dtype=np.float32), (code_dim,)).astype("<f4", copy=False)
        has_zp = 1
        zp_bytes = zp_f.tobytes()

    # Exact lossless two's-complement modular delta along time axis.
    delta_u = np.empty_like(arr, dtype=u_dtype)
    if n_frames > 0:
        delta_u[0] = (arr[0].astype(np.int32) & mask).astype(u_dtype)
    if n_frames > 1:
        diff = (arr[1:].astype(np.int32) - arr[:-1].astype(np.int32)) & mask
        delta_u[1:] = diff.astype(u_dtype)

    # Transpose to (code_dim, N) so each temporal channel is contiguous for lzma.
    delta_t = np.ascontiguousarray(delta_u.T)
    if dtype_code == _DTYPE_INT16:
        # Byte-plane split (LSBs then MSBs) improves lzma ratio on smooth int16 deltas.
        raw_bytes = delta_t.view(np.uint8).reshape(code_dim, n_frames, 2)
        lsb = np.ascontiguousarray(raw_bytes[:, :, 0])
        msb = np.ascontiguousarray(raw_bytes[:, :, 1])
        payload_raw = lsb.tobytes() + msb.tobytes()
    else:
        payload_raw = delta_t.tobytes()

    compressed = lzma.compress(payload_raw, format=lzma.FORMAT_XZ, preset=9)
    header = struct.pack("<BBBBII", POSE_CODES_VERSION, dtype_code, has_zp, 0, n_frames, code_dim)
    return POSE_CODES_MAGIC + header + scales_f.tobytes() + zp_bytes + compressed


def unpack_pose_codes(blob: bytes) -> np.ndarray:
    """Decompress and dequantize pose codes produced by pack_pose_codes -> (N, code_dim) float32."""
    if len(blob) < 16 or blob[:4] != POSE_CODES_MAGIC:
        raise ValueError("Invalid pose codes magic or truncated header")

    version, dtype_code, has_zp, _, n_frames, code_dim = struct.unpack_from("<BBBBII", blob, 4)
    if version != POSE_CODES_VERSION:
        raise ValueError(f"Unsupported pose codes version: {version}")
    if dtype_code == _DTYPE_INT8:
        s_dtype = np.int8
        u_dtype = np.uint8
        mask = 0xFF
        elem_size = 1
    elif dtype_code == _DTYPE_INT16:
        s_dtype = np.int16
        u_dtype = np.uint16
        mask = 0xFFFF
        elem_size = 2
    else:
        raise ValueError(f"Unsupported pose codes dtype_code: {dtype_code}")

    offset = 16
    scales_end = offset + code_dim * 4
    if scales_end > len(blob):
        raise ValueError("Truncated pose codes scales")
    scales = np.frombuffer(blob, dtype="<f4", count=code_dim, offset=offset).astype(np.float32)
    offset = scales_end

    if has_zp:
        zp_end = offset + code_dim * 4
        if zp_end > len(blob):
            raise ValueError("Truncated pose codes zero_points")
        zero_points = np.frombuffer(blob, dtype="<f4", count=code_dim, offset=offset).astype(np.float32)
        offset = zp_end
    else:
        zero_points = np.zeros(code_dim, dtype=np.float32)

    payload_raw = lzma.decompress(blob[offset:], format=lzma.FORMAT_XZ)
    expected = n_frames * code_dim * elem_size
    if len(payload_raw) != expected:
        raise ValueError(f"Unexpected pose codes payload length: {len(payload_raw)} != {expected}")

    if n_frames == 0 or code_dim == 0:
        return np.zeros((n_frames, code_dim), dtype=np.float32)

    if dtype_code == _DTYPE_INT16:
        half = n_frames * code_dim
        lsb = np.frombuffer(payload_raw, dtype=np.uint8, count=half, offset=0).reshape(code_dim, n_frames)
        msb = np.frombuffer(payload_raw, dtype=np.uint8, count=half, offset=half).reshape(code_dim, n_frames)
        interleaved = np.stack([lsb, msb], axis=2).reshape(code_dim, n_frames * 2)
        delta_t = np.ascontiguousarray(interleaved).view(u_dtype).reshape(code_dim, n_frames)
    else:
        delta_t = np.frombuffer(payload_raw, dtype=u_dtype, count=n_frames * code_dim).reshape(code_dim, n_frames)

    delta_u = np.ascontiguousarray(delta_t.T)
    codes_u = (np.cumsum(delta_u.astype(np.int64), axis=0) & mask).astype(u_dtype)
    codes_q = codes_u.view(s_dtype)
    return ((codes_q.astype(np.float32) - zero_points[None, :]) * scales[None, :]).copy()
