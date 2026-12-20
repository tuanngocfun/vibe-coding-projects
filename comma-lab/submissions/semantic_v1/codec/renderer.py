"""Compact coordinate-conditioned semantic-to-RGB renderer and self-contained packer.

Architecture:
- Input: ``(B, 384, 512)`` integer semantic class indices in ``0..4``.
- Converts to 5-channel one-hot inside ``forward``.
- Concatenates/projects 4 static deterministic coordinate planes computed dynamically
  (zero stored bytes): ``xx * 1.75, yy * 1.75, (xx^2 - 1/3) * 3.375, (yy^2 - 1/3) * 3.375``.
- Initial 1x1 semantic mix + 3x3 edge conv on classes 1..4 + 1x1 coordinate proj -> GELU
  -> ``len(dilations)`` depthwise-separable dilated residual blocks -> 3x3 RGB head
  -> ``sigmoid * 255``.
- Self-contained binary serialization with per-tensor symmetric uniform quantization
  (``bits in {4, 6, 8}``) and ``lzma`` preset=9 compression (zero hidden weights).

Decoder-only module: zero ``tools/`` imports.
"""

from __future__ import annotations

import lzma
import struct
from typing import Dict, Iterable, List, Sequence, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

NUM_CLASSES = 5
MAGIC = b"SMRN"
FORMAT_VERSION = 1

_CODEC_RAW_I8 = 0
_CODEC_DELTA_I8 = 1
_CODEC_PACKED_I4 = 2

_COORD_CACHE: Dict[Tuple[int, int, str, torch.dtype], torch.Tensor] = {}


def _qmax_for_bits(bits: int) -> int:
    if bits not in (4, 6, 8):
        raise ValueError(f"Unsupported quantization bit-width: {bits} (expected 4, 6, or 8)")
    return (1 << (bits - 1)) - 1


def _get_coord_planes(
    height: int,
    width: int,
    device: torch.device,
    dtype: torch.dtype,
) -> torch.Tensor:
    """Return cached ``(1, 4, H, W)`` static deterministic coordinate planes."""
    dev_key = str(device)
    if device.type == "cuda" and device.index is None:
        dev_key = str(torch.device("cuda", torch.cuda.current_device()))
    key = (height, width, dev_key, dtype)
    if key not in _COORD_CACHE:
        xs = (torch.arange(width, device=device, dtype=torch.float32) + 0.5) * (2.0 / width) - 1.0
        ys = (torch.arange(height, device=device, dtype=torch.float32) + 0.5) * (2.0 / height) - 1.0
        yy = ys.view(1, 1, height, 1).expand(1, 1, height, width)
        xx = xs.view(1, 1, 1, width).expand(1, 1, height, width)
        planes = torch.cat(
            [
                xx * 1.75,
                yy * 1.75,
                (xx * xx - (1.0 / 3.0)) * 3.375,
                (yy * yy - (1.0 / 3.0)) * 3.375,
            ],
            dim=1,
        ).to(dtype=dtype).contiguous()
        _COORD_CACHE[key] = planes
    return _COORD_CACHE[key]


def fake_quant_ste(t: torch.Tensor, bits: int = 8) -> torch.Tensor:
    """Per-tensor symmetric uniform fake quantization with straight-through gradient."""
    qmax = _qmax_for_bits(bits)
    max_abs = float(t.detach().abs().max().item())
    scale = np.float32(max_abs / qmax if max_abs > 0.0 else 1.0)
    scale_f = float(scale)
    q = torch.clamp(torch.round(t / scale_f), -qmax, qmax)
    t_dq = q * scale_f
    return t + (t_dq - t).detach()


def quantize_tensor_sym(t: torch.Tensor, bits: int = 8) -> Tuple[np.ndarray, np.float32]:
    """Quantize a tensor to signed int8 array in ``[-qmax, qmax]`` with float32 scale."""
    qmax = _qmax_for_bits(bits)
    arr = t.detach().cpu().to(torch.float32).numpy()
    max_abs = float(np.abs(arr).max()) if arr.size > 0 else 0.0
    scale = np.float32(max_abs / qmax if max_abs > 0.0 else 1.0)
    scale_f = float(scale)
    q = np.clip(np.rint(arr / scale_f), -qmax, qmax).astype(np.int8)
    return q, scale


class _DilatedSepResBlock(nn.Module):
    def __init__(self, width: int, dilation: int) -> None:
        super().__init__()
        self.dilation = int(dilation)
        self.dw = nn.Conv2d(
            width,
            width,
            kernel_size=3,
            padding=self.dilation,
            dilation=self.dilation,
            groups=width,
            bias=True,
        )
        self.pw = nn.Conv2d(width, width, kernel_size=1, bias=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = self.dw(x)
        h = self.pw(h)
        h = F.gelu(h)
        return x + h

    def forward_with_weights(
        self,
        x: torch.Tensor,
        dw_w: torch.Tensor,
        dw_b: torch.Tensor,
        pw_w: torch.Tensor,
        pw_b: torch.Tensor,
    ) -> torch.Tensor:
        h = F.conv2d(
            x,
            dw_w,
            dw_b,
            padding=self.dilation,
            dilation=self.dilation,
            groups=x.shape[1],
        )
        h = F.conv2d(h, pw_w, pw_b)
        h = F.gelu(h)
        return x + h


class SemanticRenderer(nn.Module):
    """Coordinate-conditioned depthwise-separable dilated residual renderer."""

    def __init__(
        self,
        width: int = 32,
        dilations: Sequence[int] = (1, 2, 4),
    ) -> None:
        super().__init__()
        self.width = int(width)
        self.dilations = tuple(int(d) for d in dilations)
        if self.width <= 0:
            raise ValueError(f"width must be positive, got {self.width}")
        if len(self.dilations) == 0 or any(d <= 0 for d in self.dilations):
            raise ValueError(f"dilations must be non-empty positive ints, got {self.dilations}")

        self.stem_mix = nn.Conv2d(NUM_CLASSES, self.width, kernel_size=1, bias=True)
        self.edge_conv = nn.Conv2d(NUM_CLASSES - 1, self.width, kernel_size=3, padding=1, bias=False)
        self.coord_conv = nn.Conv2d(4, self.width, kernel_size=1, bias=False)
        self.blocks = nn.ModuleList(
            [_DilatedSepResBlock(self.width, d) for d in self.dilations]
        )
        self.head = nn.Conv2d(self.width, 3, kernel_size=3, padding=1, bias=True)
        self._init_weights()

    def _init_weights(self) -> None:
        # Compact deterministic initialization suitable for semantic-to-RGB rendering
        for m in self.modules():
            if isinstance(m, nn.Conv2d):
                nn.init.kaiming_normal_(m.weight, nonlinearity="relu")
                m.weight.data.mul_(0.5)
                if m.bias is not None:
                    nn.init.zeros_(m.bias)
        nn.init.normal_(self.head.weight, mean=0.0, std=0.05)
        nn.init.zeros_(self.head.bias)

    @staticmethod
    def _maps_to_onehot(maps: torch.Tensor, dtype: torch.dtype) -> torch.Tensor:
        if maps.ndim == 2:
            maps = maps.unsqueeze(0)
        if maps.ndim != 3:
            raise ValueError(f"Expected (B, H, W) integer class maps, got {tuple(maps.shape)}")
        oh = F.one_hot(maps.to(torch.long), num_classes=NUM_CLASSES)
        return oh.permute(0, 3, 1, 2).to(dtype=dtype).contiguous()

    def forward(self, maps: torch.Tensor) -> torch.Tensor:
        """Render ``(B, H, W)`` class indices ``0..4`` to ``(B, 3, H, W)`` float32 in ``[0, 255]``."""
        dtype = self.stem_mix.weight.dtype
        oh = self._maps_to_onehot(maps, dtype=dtype)
        B, _, H, W = oh.shape
        coords = _get_coord_planes(H, W, oh.device, dtype).expand(B, -1, -1, -1)

        x = self.stem_mix(oh) + self.edge_conv(oh[:, 1:, :, :]) + self.coord_conv(coords)
        x = F.gelu(x)
        for blk in self.blocks:
            x = blk(x)
        out = self.head(x)
        return torch.sigmoid(out) * 255.0

    def forward_quantized(self, maps: torch.Tensor, bits: int = 8) -> torch.Tensor:
        """Forward pass using per-tensor symmetric ``bits``-bit fake quantization (STE)."""
        q = lambda p: fake_quant_ste(p, bits=bits)
        dtype = self.stem_mix.weight.dtype
        oh = self._maps_to_onehot(maps, dtype=dtype)
        B, _, H, W = oh.shape
        coords = _get_coord_planes(H, W, oh.device, dtype).expand(B, -1, -1, -1)

        x = (
            F.conv2d(oh, q(self.stem_mix.weight), q(self.stem_mix.bias))
            + F.conv2d(oh[:, 1:, :, :], q(self.edge_conv.weight), None, padding=1)
            + F.conv2d(coords, q(self.coord_conv.weight), None)
        )
        x = F.gelu(x)
        for blk in self.blocks:
            x = blk.forward_with_weights(
                x,
                q(blk.dw.weight),
                q(blk.dw.bias),
                q(blk.pw.weight),
                q(blk.pw.bias),
            )
        out = F.conv2d(x, q(self.head.weight), q(self.head.bias), padding=1)
        return torch.sigmoid(out) * 255.0


def count_params(model: nn.Module) -> int:
    """Return total number of parameters in ``model``."""
    return sum(int(p.numel()) for p in model.parameters())


def _pack_i4(raw_i8: np.ndarray) -> bytes:
    """Pack signed int8 values in ``[-7, 7]`` two nibbles per byte (low nibble first)."""
    u = (raw_i8.astype(np.int16) + 8).astype(np.uint8)
    if u.size % 2 == 1:
        u = np.concatenate([u, np.zeros(1, dtype=np.uint8)])
    packed = (u[0::2] & 0x0F) | ((u[1::2] & 0x0F) << 4)
    return packed.tobytes()


def _unpack_i4(data: bytes, n_elems: int) -> np.ndarray:
    u = np.frombuffer(data, dtype=np.uint8)
    lo = u & 0x0F
    hi = (u >> 4) & 0x0F
    out = np.empty(u.size * 2, dtype=np.uint8)
    out[0::2] = lo
    out[1::2] = hi
    return (out[:n_elems].astype(np.int16) - 8).astype(np.int8)


def _compress_payload(flat_q: np.ndarray, bits: int) -> Tuple[int, bytes]:
    """Try candidate lossless encodings + lzma preset=9, return ``(codec_mode, payload)``."""
    candidates: List[Tuple[int, bytes]] = []

    raw_bytes = flat_q.tobytes()
    candidates.append(
        (_CODEC_RAW_I8, lzma.compress(raw_bytes, format=lzma.FORMAT_ALONE, preset=9))
    )

    u8 = flat_q.view(np.uint8)
    delta = np.empty_like(u8)
    if u8.size > 0:
        delta[0] = u8[0]
        if u8.size > 1:
            delta[1:] = (u8[1:].astype(np.int16) - u8[:-1].astype(np.int16)).astype(np.uint8)
    candidates.append(
        (_CODEC_DELTA_I8, lzma.compress(delta.tobytes(), format=lzma.FORMAT_ALONE, preset=9))
    )

    if bits == 4:
        p4 = _pack_i4(flat_q)
        candidates.append(
            (_CODEC_PACKED_I4, lzma.compress(p4, format=lzma.FORMAT_ALONE, preset=9))
        )

    return min(candidates, key=lambda item: len(item[1]))


def pack_weights(model: SemanticRenderer, bits: int = 8) -> bytes:
    """Serialize ``model`` into a self-contained quantized ``lzma``-compressed byte blob."""
    _qmax_for_bits(bits)
    state = list(model.state_dict().items())
    if len(state) != len(list(model.named_parameters())):
        raise ValueError("SemanticRenderer state_dict contains unexpected non-parameter buffers")

    q_arrays: List[np.ndarray] = []
    scales: List[float] = []
    for _, tensor in state:
        q, scale = quantize_tensor_sym(tensor, bits=bits)
        q_arrays.append(q.reshape(-1))
        scales.append(float(scale))

    flat_q = np.concatenate(q_arrays, axis=0).astype(np.int8)
    codec_mode, payload = _compress_payload(flat_q, bits=bits)

    num_dil = len(model.dilations)
    header = struct.pack(
        "<4sBBBBH",
        MAGIC,
        FORMAT_VERSION,
        int(bits),
        int(codec_mode),
        int(num_dil),
        int(model.width),
    )
    header += struct.pack(f"<{num_dil}H", *model.dilations)
    header += struct.pack("<H", len(scales))
    header += struct.pack(f"<{len(scales)}f", *scales)
    header += struct.pack("<I", len(payload))
    return header + payload


def load_weights(blob: bytes, device: torch.device | str = "cpu") -> SemanticRenderer:
    """Reconstruct a dequantized ``SemanticRenderer`` in ``eval()`` mode from ``blob``."""
    off = 0
    hdr_sz = struct.calcsize("<4sBBBBH")
    if len(blob) < hdr_sz:
        raise ValueError("Truncated SemanticRenderer weight blob header")
    magic, version, bits, codec_mode, num_dil, width = struct.unpack_from("<4sBBBBH", blob, off)
    off += hdr_sz
    if magic != MAGIC:
        raise ValueError(f"Invalid magic {magic!r}, expected {MAGIC!r}")
    if version != FORMAT_VERSION:
        raise ValueError(f"Unsupported format version {version}, expected {FORMAT_VERSION}")
    _qmax_for_bits(bits)

    dil_sz = struct.calcsize(f"<{num_dil}H")
    dilations = struct.unpack_from(f"<{num_dil}H", blob, off)
    off += dil_sz

    (num_tensors,) = struct.unpack_from("<H", blob, off)
    off += 2

    scales_sz = struct.calcsize(f"<{num_tensors}f")
    scales = struct.unpack_from(f"<{num_tensors}f", blob, off)
    off += scales_sz

    (payload_len,) = struct.unpack_from("<I", blob, off)
    off += 4
    if off + payload_len > len(blob):
        raise ValueError("Truncated SemanticRenderer weight payload")
    payload = blob[off : off + payload_len]

    model = SemanticRenderer(width=width, dilations=dilations)
    params = list(model.named_parameters())
    if len(params) != num_tensors:
        raise ValueError(
            f"Tensor count mismatch: blob has {num_tensors}, model expects {len(params)}"
        )
    total_elems = sum(int(p.numel()) for _, p in params)

    decomp = lzma.decompress(payload, format=lzma.FORMAT_ALONE)
    if codec_mode == _CODEC_RAW_I8:
        flat_q = np.frombuffer(decomp, dtype=np.int8)
        if flat_q.size != total_elems:
            raise ValueError(f"Expected {total_elems} quantized values, got {flat_q.size}")
    elif codec_mode == _CODEC_DELTA_I8:
        delta = np.frombuffer(decomp, dtype=np.uint8)
        if delta.size != total_elems:
            raise ValueError(f"Expected {total_elems} delta values, got {delta.size}")
        u8 = np.cumsum(delta.astype(np.uint64), axis=0).astype(np.uint8)
        flat_q = u8.view(np.int8)
    elif codec_mode == _CODEC_PACKED_I4:
        flat_q = _unpack_i4(decomp, total_elems)
    else:
        raise ValueError(f"Unknown payload codec_mode: {codec_mode}")

    cursor = 0
    with torch.no_grad():
        for (_, param), scale in zip(params, scales):
            n = int(param.numel())
            q_slice = flat_q[cursor : cursor + n].reshape(tuple(param.shape))
            cursor += n
            dq = q_slice.astype(np.float32) * np.float32(scale)
            param.copy_(torch.from_numpy(dq))

    model.to(device)
    model.eval()
    return model
