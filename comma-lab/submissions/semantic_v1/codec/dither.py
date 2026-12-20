"""Fast vectorized exact 2x2 discrete dithering for (874, 1164) -> (384, 512).

For PyTorch ``F.interpolate(..., size=(384, 512), mode="bilinear", align_corners=False)``
applied to ``(874, 1164)`` input frames:
- Every output pixel ``(oy, ox)`` depends on a completely disjoint 2x2 block
  ``(y0[oy]:y0[oy]+2, x0[ox]:x0[ox]+2)`` with strictly positive weights summing to 1.
- Exactly 106 input rows and 140 input columns have zero weight (dead pixels) and
  are filled smoothly from the nearest active row/column with zero effect on the
  downscaled output.
- Along ``x``, ``W_in / W_out = 1164 / 512 = 291 / 128``, so every column weight is
  ``wx = p / 256`` with **odd** integer ``p in [1, 255]`` (``gcd(p, 256) = 1``).
  Using a precomputed modular inverse LUT (tol = 1/256), interior pixels achieve
  exact quantized reconstruction in O(1) with minimal corner delta and near-zero
  error, while boundary pixels near 0 or 255 use a fast masked 2D lattice fallback.

Decoder-only module: pure PyTorch/NumPy, zero ``tools/`` imports.
"""

from __future__ import annotations

from typing import Dict, Tuple

import numpy as np
import torch

RAW_H = 874
RAW_W = 1164
OUT_H = 384
OUT_W = 512

_GEOM_CACHE: Dict[str, Tuple[torch.Tensor, torch.Tensor, torch.Tensor]] = {}
_AUX_CACHE: Dict[str, Dict[str, torch.Tensor]] = {}


def _device_key(device: torch.device | str) -> str:
    dev = torch.device(device)
    if dev.type == "cuda" and dev.index is None:
        dev = torch.device("cuda", torch.cuda.current_device())
    return str(dev)


def _build_device_tables(device: torch.device) -> Tuple[
    Tuple[torch.Tensor, torch.Tensor, torch.Tensor],
    Dict[str, torch.Tensor],
]:
    """Construct exact bilinear geometry, modular LUT, dead-pixel maps, and lattice ladder."""
    # Match PyTorch ATen align_corners=False float32 source index math
    oy = torch.arange(OUT_H, dtype=torch.float32)
    ox = torch.arange(OUT_W, dtype=torch.float32)
    in_y = ((oy + 0.5) * (RAW_H / OUT_H) - 0.5).clamp(min=0.0)
    in_x = ((ox + 0.5) * (RAW_W / OUT_W) - 0.5).clamp(min=0.0)

    y0 = in_y.floor().to(torch.long)
    x0 = in_x.floor().to(torch.long)
    wy = in_y - y0.to(torch.float32)
    wx = in_x - x0.to(torch.float32)

    w00 = (1.0 - wy)[:, None] * (1.0 - wx)[None, :]
    w01 = (1.0 - wy)[:, None] * wx[None, :]
    w10 = wy[:, None] * (1.0 - wx)[None, :]
    w11 = wy[:, None] * wx[None, :]
    weights_4 = torch.stack([w00, w01, w10, w11], dim=-1).contiguous()  # (384, 512, 4)

    # Dead row/column nearest-active fill maps
    active_rows = torch.zeros(RAW_H, dtype=torch.bool)
    active_rows[y0] = True
    active_rows[y0 + 1] = True
    dead_rows = (~active_rows).nonzero(as_tuple=False).squeeze(-1)
    active_row_idx = active_rows.nonzero(as_tuple=False).squeeze(-1)
    row_dist = (dead_rows[:, None] - active_row_idx[None, :]).abs()
    dead_row_src = active_row_idx[row_dist.argmin(dim=-1)]

    active_cols = torch.zeros(RAW_W, dtype=torch.bool)
    active_cols[x0] = True
    active_cols[x0 + 1] = True
    dead_cols = (~active_cols).nonzero(as_tuple=False).squeeze(-1)
    active_col_idx = active_cols.nonzero(as_tuple=False).squeeze(-1)
    col_dist = (dead_cols[:, None] - active_col_idx[None, :]).abs()
    dead_col_src = active_col_idx[col_dist.argmin(dim=-1)]

    # Exact 1D modular inverse LUT along x: wx = p / 256, odd p in 1..255
    p_vals = ((torch.arange(OUT_W, dtype=torch.int32) * 2 + 1) * 291 - 128) % 256
    p_u, inv_idx = p_vals.unique(return_inverse=True)
    inv_p = torch.tensor([pow(int(p), -1, 256) for p in p_u], dtype=torch.int32)
    r_all = torch.arange(256, dtype=torch.int32)
    kp = (inv_p[:, None] * r_all[None, :]) & 255
    ksigned = torch.where(kp <= 128, kp, kp - 256)

    # Allow +/-1/256 residue tolerance to cut corner amplitude in half while keeping mean_abs_err < 0.004
    tol_q = 1
    best_abs = torch.full((len(p_u), 256), 999, dtype=torch.int32)
    best_k = torch.zeros((len(p_u), 256), dtype=torch.int32)
    best_r = torch.zeros((len(p_u), 256), dtype=torch.int32)
    for dr in range(-tol_q, tol_q + 1):
        rr = (r_all + dr) & 255
        cand_k = ksigned[:, rr]
        imp = cand_k.abs() < best_abs
        best_abs = torch.where(imp, cand_k.abs(), best_abs)
        best_k = torch.where(imp, cand_k, best_k)
        best_r = torch.where(imp, r_all[None, :] + dr, best_r)
    best_d0 = (best_r - p_u[:, None] * best_k) >> 8
    best_d1 = best_d0 + best_k
    d0_lut = best_d0[inv_idx].T.contiguous().to(torch.int16)  # (256, 512)
    d1_lut = best_d1[inv_idx].T.contiguous().to(torch.int16)  # (256, 512)

    # Precompute 3-rung lattice vector ladder in {-1, 0, 1}^4 for rare boundary pixels
    vals = torch.tensor([-1.0, 0.0, 1.0], dtype=torch.float32)
    vecs = torch.cartesian_prod(vals, vals, vals, vals)
    vecs = vecs[vecs.abs().sum(dim=-1) > 0]  # (80, 4)
    steps = torch.einsum("hwc,vc->hwv", weights_4, vecs)

    def _pick_vec(lo: float, hi: float) -> Tuple[torch.Tensor, torch.Tensor]:
        cand = torch.where((steps >= lo) & (steps < hi), steps, torch.full_like(steps, 10.0))
        ms, mi = cand.min(dim=-1)
        valid = ms < 9.0
        if not valid.all():
            # Fallback to nearest positive step >= hi before falling back to tiny steps
            cand_hi = torch.where(steps >= hi, steps, torch.full_like(steps, 10.0))
            ms_hi, mi_hi = cand_hi.min(dim=-1)
            use_hi = (~valid) & (ms_hi < 9.0)
            ms = torch.where(use_hi, ms_hi, ms)
            mi = torch.where(use_hi, mi_hi, mi)
            valid = valid | use_hi
        if not valid.all():
            cand2 = torch.where(steps > 1e-4, steps, torch.full_like(steps, 10.0))
            ms2, mi2 = cand2.min(dim=-1)
            ms = torch.where(valid, ms, ms2)
            mi = torch.where(valid, mi, mi2)
        return ms.contiguous(), vecs[mi].contiguous()

    s_coarse, v_coarse = _pick_vec(0.05, 0.5)
    s_mid, v_mid = _pick_vec(0.003, 0.05)
    s_fine, v_fine = _pick_vec(0.001, 0.01)

    cols = torch.arange(OUT_W, dtype=torch.long)

    geom = (
        y0.to(device),
        x0.to(device),
        weights_4.to(device),
    )
    aux = {
        "wx": wx.to(device),
        "cols": cols.to(device),
        "d0_lut_flat": d0_lut.reshape(-1).to(device),
        "d1_lut_flat": d1_lut.reshape(-1).to(device),
        "dead_rows": dead_rows.to(device),
        "dead_row_src": dead_row_src.to(device),
        "dead_cols": dead_cols.to(device),
        "dead_col_src": dead_col_src.to(device),
        "s_coarse": s_coarse.to(device),
        "v_coarse": v_coarse.to(device),
        "s_mid": s_mid.to(device),
        "v_mid": v_mid.to(device),
        "s_fine": s_fine.to(device),
        "v_fine": v_fine.to(device),
    }
    return geom, aux


def get_bilinear_geometry(
    device: torch.device | str = "cpu",
) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Return cached ``(y0, x0, weights_4)`` for ``(874, 1164) -> (384, 512)`` bilinear resize.

    - ``y0``: ``(384,)`` int64 top row indices of each disjoint 2x2 block.
    - ``x0``: ``(512,)`` int64 left col indices of each disjoint 2x2 block.
    - ``weights_4``: ``(384, 512, 4)`` float32 weights ordered ``(w00, w01, w10, w11)``.
    """
    key = _device_key(device)
    if key not in _GEOM_CACHE:
        geom, aux = _build_device_tables(torch.device(key))
        _GEOM_CACHE[key] = geom
        _AUX_CACHE[key] = aux
    return _GEOM_CACHE[key]


def _get_aux(device: torch.device | str) -> Dict[str, torch.Tensor]:
    key = _device_key(device)
    if key not in _AUX_CACHE:
        get_bilinear_geometry(device)
    return _AUX_CACHE[key]


def _apply_lattice_step(
    u: torch.Tensor,
    bt: torch.Tensor,
    bw: torch.Tensor,
    bs: torch.Tensor,
    bv: torch.Tensor,
) -> torch.Tensor:
    r = bt - (u * bw).sum(dim=-1)
    k = torch.round(r / bs)
    k_hi = torch.where(
        bv > 0,
        255.0 - u,
        torch.where(bv < 0, u, torch.full_like(u, 1000.0)),
    ).min(dim=-1).values
    k_lo = torch.where(
        bv > 0,
        -u,
        torch.where(bv < 0, u - 255.0, torch.full_like(u, -1000.0)),
    ).max(dim=-1).values
    k = torch.maximum(torch.minimum(k, k_hi), k_lo)
    return u + k[:, None] * bv


@torch.no_grad()
def _dither_corners(
    target_384x512: torch.Tensor,
) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor, torch.Tensor]:
    """Compute exact 4 uint8 corners ``(u00, u01, u10, u11)`` for each output pixel."""
    if target_384x512.ndim != 4 or target_384x512.shape[-2:] != (OUT_H, OUT_W):
        raise ValueError(
            f"Expected (B, C, {OUT_H}, {OUT_W}) tensor, got {tuple(target_384x512.shape)}"
        )

    device = target_384x512.device
    _, _, weights_4 = get_bilinear_geometry(device)
    aux = _get_aux(device)
    wx = aux["wx"]
    cols = aux["cols"].view(1, 1, 1, OUT_W)
    d0_lut_flat = aux["d0_lut_flat"]
    d1_lut_flat = aux["d1_lut_flat"]

    t = target_384x512.detach().to(torch.float32).clamp(0.0, 255.0)
    base = torch.floor(t).to(torch.int32)
    q = torch.round((t - base.to(torch.float32)) * 256.0).to(torch.int32)
    carry = q == 256
    if carry.any():
        base = torch.where(carry, base + 1, base)
        q = torch.where(carry, torch.zeros_like(q), q)

    flat_idx = (q * OUT_W + cols).to(torch.long)
    u0 = base + d0_lut_flat[flat_idx].to(torch.int32)
    u1 = base + d1_lut_flat[flat_idx].to(torch.int32)

    ok = (u0 >= 0) & (u0 <= 255) & (u1 >= 0) & (u1 <= 255)
    wx_b = wx.view(1, 1, 1, OUT_W)
    omwx_b = 1.0 - wx_b

    if not ok.all():
        br = torch.round(t).clamp(0.0, 255.0).to(torch.int32)
        u0 = torch.where(ok, u0, br)
        u1 = torch.where(ok, u1, br)
        best_e = ((u0.to(torch.float32) * omwx_b + u1.to(torch.float32) * wx_b) - t).abs()

        zeros = torch.zeros_like(t)
        full = torch.full_like(t, 255.0)
        cands = (
            (zeros, torch.round(t / wx_b).clamp(0.0, 255.0)),
            (torch.round(t / omwx_b).clamp(0.0, 255.0), zeros),
            (full, torch.round((t - 255.0 * omwx_b) / wx_b).clamp(0.0, 255.0)),
            (torch.round((t - 255.0 * wx_b) / omwx_b).clamp(0.0, 255.0), full),
        )
        for c_u0, c_u1 in cands:
            ce = ((c_u0 * omwx_b + c_u1 * wx_b) - t).abs()
            imp = (~ok) & (ce < best_e)
            u0 = torch.where(imp, c_u0.to(torch.int32), u0)
            u1 = torch.where(imp, c_u1.to(torch.int32), u1)
            best_e = torch.where(imp, ce, best_e)

    # Separate copies so masked 2D updates never alias across rows
    u00 = u0
    u01 = u1
    u10 = u0.clone()
    u11 = u1.clone()

    cur = u0.to(torch.float32) * omwx_b + u1.to(torch.float32) * wx_b
    bad = (cur - t).abs() > 0.02
    if bad.any():
        b_idx = bad.nonzero(as_tuple=False)
        by, bx = b_idx[:, 2], b_idx[:, 3]
        bt = t[bad]
        bw = weights_4[by, bx]
        bu = torch.stack([u00[bad], u01[bad], u10[bad], u11[bad]], dim=-1).to(torch.float32)

        # Candidate A: rounded target + 3-rung lattice ladder
        u_mid = torch.round(bt).clamp(0.0, 255.0)[:, None].expand_as(bu).clone()
        # Candidate C: rounded target + fine lattice directly (avoids hitting walls on coarse step)
        u_dir = u_mid.clone()
        bs_f = aux["s_fine"][by, bx]
        bv_f = aux["v_fine"][by, bx]
        u_dir = _apply_lattice_step(u_dir, bt, bw, bs_f, bv_f)
        # Candidate B: greedy from 0 (low values) or 255 (high values) + ladder
        u_ext = torch.where((bt < 128.0)[:, None], torch.zeros_like(bu), torch.full_like(bu, 255.0))
        r_e = bt - (u_ext * bw).sum(dim=-1)
        order = torch.argsort(bw, dim=-1, descending=True)
        for k in range(4):
            ci = order[:, k]
            wk = bw.gather(-1, ci[:, None]).squeeze(-1)
            uk = u_ext.gather(-1, ci[:, None]).squeeze(-1)
            dk = torch.trunc(r_e / wk) if k < 3 else torch.round(r_e / wk)
            uk_new = (uk + dk).clamp(0.0, 255.0)
            r_e = r_e - wk * (uk_new - uk)
            u_ext.scatter_(-1, ci[:, None], uk_new[:, None])

        for s_key, v_key in (
            ("s_coarse", "v_coarse"),
            ("s_mid", "v_mid"),
            ("s_fine", "v_fine"),
        ):
            bs = aux[s_key][by, bx]
            bv = aux[v_key][by, bx]
            u_mid = _apply_lattice_step(u_mid, bt, bw, bs, bv)
            u_ext = _apply_lattice_step(u_ext, bt, bw, bs, bv)

        # Also apply fine polish on u_mid, u_ext, and direct-from-u_dir via mid/fine
        bs_m = aux["s_mid"][by, bx]
        bv_m = aux["v_mid"][by, bx]
        u_mid = _apply_lattice_step(u_mid, bt, bw, bs_f, bv_f)
        u_ext = _apply_lattice_step(u_ext, bt, bw, bs_f, bv_f)
        u_dir = _apply_lattice_step(u_dir, bt, bw, bs_m, bv_m)
        u_dir = _apply_lattice_step(u_dir, bt, bw, bs_f, bv_f)

        e_best = ((bu * bw).sum(dim=-1) - bt).abs()
        for cand in (u_mid, u_dir, u_ext):
            ec = ((cand * bw).sum(dim=-1) - bt).abs()
            imp = ec < e_best
            bu = torch.where(imp[:, None], cand, bu)
            e_best = torch.where(imp, ec, e_best)

        # One final fine + single-corner polish on the winning quadruple
        still_bad = e_best > 0.02
        if still_bad.any():
            bu_s = bu[still_bad]
            bt_s = bt[still_bad]
            bw_s = bw[still_bad]
            bs_s = bs_f[still_bad]
            bv_s = bv_f[still_bad]
            # Try adjusting each corner +/- 1..20 followed by fine lattice step
            for ci in range(4):
                r_s = bt_s - (bu_s * bw_s).sum(dim=-1)
                dk = torch.round(r_s / bw_s[:, ci])
                cand_s = bu_s.clone()
                cand_s[:, ci] = (cand_s[:, ci] + dk).clamp(0.0, 255.0)
                cand_s = _apply_lattice_step(cand_s, bt_s, bw_s, bs_s, bv_s)
                ec_s = ((cand_s * bw_s).sum(dim=-1) - bt_s).abs()
                eb_s = ((bu_s * bw_s).sum(dim=-1) - bt_s).abs()
                bu_s = torch.where((ec_s < eb_s)[:, None], cand_s, bu_s)
            bu[still_bad] = bu_s

        u00[bad] = bu[:, 0].to(torch.int32)
        u01[bad] = bu[:, 1].to(torch.int32)
        u10[bad] = bu[:, 2].to(torch.int32)
        u11[bad] = bu[:, 3].to(torch.int32)

    return (
        u00.to(torch.uint8),
        u01.to(torch.uint8),
        u10.to(torch.uint8),
        u11.to(torch.uint8),
    )


@torch.no_grad()
def dither_to_raw(target_384x512: torch.Tensor) -> torch.Tensor:
    """Dither ``(B, 3, 384, 512)`` float32 in ``[0, 255]`` to ``(B, 3, 874, 1164)`` uint8."""
    u00, u01, u10, u11 = _dither_corners(target_384x512)
    B, C, _, _ = u00.shape
    device = u00.device
    y0, x0, _ = get_bilinear_geometry(device)
    aux = _get_aux(device)

    raw = torch.empty((B, C, RAW_H, RAW_W), dtype=torch.uint8, device=device)
    y0g = y0[:, None]
    x0g = x0[None, :]
    raw[:, :, y0g, x0g] = u00
    raw[:, :, y0g, x0g + 1] = u01
    raw[:, :, y0g + 1, x0g] = u10
    raw[:, :, y0g + 1, x0g + 1] = u11

    # Smoothly fill dead rows/columns (zero effect on F.interpolate output)
    dead_cols = aux["dead_cols"]
    dead_col_src = aux["dead_col_src"]
    raw[:, :, :, dead_cols] = raw[:, :, :, dead_col_src]
    dead_rows = aux["dead_rows"]
    dead_row_src = aux["dead_row_src"]
    raw[:, :, dead_rows, :] = raw[:, :, dead_row_src, :]
    return raw


def dither_frame_np(target_hwc: np.ndarray) -> np.ndarray:
    """NumPy wrapper: ``(384, 512, 3)`` float32 -> ``(874, 1164, 3)`` uint8."""
    arr = np.asarray(target_hwc, dtype=np.float32)
    if arr.shape != (OUT_H, OUT_W, 3):
        raise ValueError(f"Expected ({OUT_H}, {OUT_W}, 3) array, got {arr.shape}")
    t = torch.from_numpy(np.ascontiguousarray(arr.transpose(2, 0, 1))).unsqueeze(0)
    raw = dither_to_raw(t)[0].permute(1, 2, 0).cpu().numpy()
    return np.ascontiguousarray(raw, dtype=np.uint8)


class _BilinearRoundtripSTE(torch.autograd.Function):
    @staticmethod
    def forward(ctx, target_384x512: torch.Tensor) -> torch.Tensor:
        u00, u01, u10, u11 = _dither_corners(target_384x512)
        _, _, weights_4 = get_bilinear_geometry(target_384x512.device)
        out = (
            u00.to(torch.float32) * weights_4[..., 0]
            + u01.to(torch.float32) * weights_4[..., 1]
            + u10.to(torch.float32) * weights_4[..., 2]
            + u11.to(torch.float32) * weights_4[..., 3]
        )
        return out.to(target_384x512.dtype)

    @staticmethod
    def backward(ctx, grad_output: torch.Tensor) -> torch.Tensor:
        return grad_output


def bilinear_roundtrip_ste(target_384x512: torch.Tensor) -> torch.Tensor:
    """Exact discrete 2x2 bilinear roundtrip in forward, straight-through in backward."""
    return _BilinearRoundtripSTE.apply(target_384x512)
