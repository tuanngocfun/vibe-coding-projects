#!/usr/bin/env python3
"""Two-stage deterministic trainer for the EvenFrameGenerator pose carrier (v2).

Stage 1: Smooth bijective conditioning — train EvenFrameGenerator weights on fixed
         standardized pose codes (no free unconstrained codes) against frozen
         PoseNet using exact precomputed odd frames rendered from maps.npy.
Stage 2: Quantize & reload EvenFrameGenerator (pack_even_weights -> load_even_weights),
         freeze weights, and steer per-pair codes with generous headroom scale and
         quantization STE through bilinear_roundtrip_ste, followed by adaptive
         outlier polish on the worst pairs. Finally quantize on the exact same
         scale grid, delta-encode with lzma, and evaluate ALL pairs through actual
         dither_to_raw -> PoseNet.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

os.environ.setdefault("NVIDIA_TF32_OVERRIDE", "0")

import numpy as np
import torch
import torch.nn.functional as F

SUBMISSION_DIR = Path(__file__).resolve().parents[1]
if str(SUBMISSION_DIR) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_DIR))

from codec.dither import bilinear_roundtrip_ste, dither_to_raw
from codec.even_frames import (
    EvenFrameGenerator,
    load_even_weights,
    pack_even_weights,
    pack_pose_codes,
    quantize_pose_codes,
    unpack_pose_codes,
)
from codec.renderer import load_weights as load_renderer_weights


def set_deterministic(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False


def rgb_to_yuv6_diff(rgb_chw: torch.Tensor) -> torch.Tensor:
    """Differentiable clone of frame_utils.rgb_to_yuv6 (exact coefficients, no in-place)."""
    h, w = rgb_chw.shape[-2], rgb_chw.shape[-1]
    h2, w2 = h // 2, w // 2
    rgb = rgb_chw[..., :, : 2 * h2, : 2 * w2]

    r = rgb[..., 0, :, :]
    g = rgb[..., 1, :, :]
    b = rgb[..., 2, :, :]

    y = (r * 0.299 + g * 0.587 + b * 0.114).clamp(0.0, 255.0)
    u = ((b - y) / 1.772 + 128.0).clamp(0.0, 255.0)
    v = ((r - y) / 1.402 + 128.0).clamp(0.0, 255.0)

    u_sub = (
        u[..., 0::2, 0::2] + u[..., 1::2, 0::2] + u[..., 0::2, 1::2] + u[..., 1::2, 1::2]
    ) * 0.25
    v_sub = (
        v[..., 0::2, 0::2] + v[..., 1::2, 0::2] + v[..., 0::2, 1::2] + v[..., 1::2, 1::2]
    ) * 0.25

    y00 = y[..., 0::2, 0::2]
    y10 = y[..., 1::2, 0::2]
    y01 = y[..., 0::2, 1::2]
    y11 = y[..., 1::2, 1::2]
    return torch.stack([y00, y10, y01, y11, u_sub, v_sub], dim=-3)


def posenet_forward_384(posenet: torch.nn.Module, even_384: torch.Tensor, odd_384: torch.Tensor) -> torch.Tensor:
    """Run PoseNet on (even_384, odd_384) float32 tensors in [0, 255] -> (B, 6)."""
    even_yuv = rgb_to_yuv6_diff(even_384)
    odd_yuv = rgb_to_yuv6_diff(odd_384)
    x = torch.cat([even_yuv, odd_yuv], dim=1)  # (B, 12, 192, 256)
    return posenet(x)["pose"][..., :6]


def quant_ste(x: torch.Tensor, scale: torch.Tensor, qmax: int) -> torch.Tensor:
    """Symmetric per-dim quantization straight-through estimator matching pack_pose_codes."""
    x_scaled = x / scale.unsqueeze(0)
    x_q = torch.clamp(torch.round(x_scaled), -qmax, qmax)
    x_deq = x_q * scale.unsqueeze(0)
    return x + (x_deq - x).detach()


def load_posenet(repo: Path, device: torch.device) -> torch.nn.Module:
    repo_str = str(repo.resolve())
    if repo_str not in sys.path:
        sys.path.insert(0, repo_str)
    from safetensors.torch import load_file
    from modules import PoseNet, posenet_sd_path

    model = PoseNet()
    model.load_state_dict(load_file(str(posenet_sd_path)))
    model.to(device).eval().requires_grad_(False)
    return model


@torch.no_grad()
def precompute_odd_frames(
    renderer: torch.nn.Module,
    maps: np.ndarray,
    batch_size: int,
    device: torch.device,
) -> torch.Tensor:
    """Render all odd frames pre-dither (exact match to inflate.py; CPU float32, <1.5 GB)."""
    n_frames = maps.shape[0]
    odd_all = torch.empty((n_frames, 3, 384, 512), dtype=torch.float32, device="cpu")
    for start in range(0, n_frames, batch_size):
        end = min(n_frames, start + batch_size)
        m = torch.from_numpy(maps[start:end]).to(device=device, dtype=torch.long)
        odd_pred = renderer(m)
        odd_all[start:end].copy_(odd_pred.detach().to(device="cpu", dtype=torch.float32))
    return odd_all


@torch.no_grad()
def eval_exact_dither_posenet(
    model: EvenFrameGenerator,
    posenet: torch.nn.Module,
    odd_raw_src: torch.Tensor,
    codes_f32: np.ndarray,
    target_pose: np.ndarray,
    batch_size: int,
    device: torch.device,
) -> tuple[float, np.ndarray]:
    """Evaluate all pairs with actual dither_to_raw -> PoseNet.preprocess_input -> PoseNet."""
    n_frames = odd_raw_src.shape[0]
    preds = np.empty((n_frames, 6), dtype=np.float32)

    for start in range(0, n_frames, batch_size):
        end = min(n_frames, start + batch_size)
        odd_384 = odd_raw_src[start:end].to(device=device, dtype=torch.float32)
        c = torch.from_numpy(codes_f32[start:end]).to(device=device, dtype=torch.float32)
        even_384 = model(odd_384, c)

        even_raw = dither_to_raw(even_384)
        odd_raw = dither_to_raw(odd_384)

        if isinstance(even_raw, np.ndarray):
            even_t = torch.from_numpy(even_raw).to(device=device)
            odd_t = torch.from_numpy(odd_raw).to(device=device)
        else:
            even_t = even_raw.to(device=device)
            odd_t = odd_raw.to(device=device)

        # dither_to_raw returns (B, 3, 874, 1164) NCHW uint8; handle NHWC defensively.
        if even_t.ndim == 4 and even_t.shape[-1] == 3:
            even_chw = even_t.permute(0, 3, 1, 2).float()
            odd_chw = odd_t.permute(0, 3, 1, 2).float()
        else:
            even_chw = even_t.float()
            odd_chw = odd_t.float()

        pair = torch.stack([even_chw, odd_chw], dim=1)
        x = posenet.preprocess_input(pair)
        out = posenet(x)["pose"][..., :6]
        preds[start:end] = out.detach().cpu().numpy().astype(np.float32)

    mse = float(np.mean((preds - target_pose) ** 2, dtype=np.float64))
    return mse, preds


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, required=True, help="Challenge repo path (contains modules.py, models/)")
    parser.add_argument("--maps", type=Path, required=True, help="Path to maps.npy (N, 384, 512) uint8")
    parser.add_argument("--renderer-weights", type=Path, required=True, help="Path to packed renderer weights .bin")
    parser.add_argument("--pose", type=Path, required=True, help="Path to pose.npy (N, 6) or (N, 12) float32")
    parser.add_argument("--out-dir", type=Path, required=True, help="Output directory for even_weights.bin, pose_codes.bin, pose_meta.json")
    parser.add_argument("--hidden", type=int, default=32)
    parser.add_argument("--num-basis", type=int, default=12)
    parser.add_argument("--code-dim", type=int, default=8)
    parser.add_argument("--no-conv", action="store_true", help="Disable FiLM ConvNet residual")
    parser.add_argument("--warp-scale", type=float, default=0.12)
    parser.add_argument("--basis-scale", type=float, default=32.0)
    parser.add_argument("--residual-scale", type=float, default=64.0)
    parser.add_argument("--stage1-steps", type=int, default=1500)
    parser.add_argument("--stage1-joint-steps", type=int, default=0, help="Optional Stage 1b joint (model, codes) steps")
    parser.add_argument("--stage2-iters", type=int, default=180)
    parser.add_argument("--polish-top", type=int, default=64, help="Number of worst pairs to polish after Stage 2")
    parser.add_argument("--polish-iters", type=int, default=300, help="Extra steering iters on worst outlier pairs")
    parser.add_argument("--polish2-top", type=int, default=0, help="Optional Round-2 outlier polish count (zero anchor)")
    parser.add_argument("--polish2-iters", type=int, default=0, help="Optional Round-2 outlier polish iters")
    parser.add_argument("--scale-mult", type=float, default=2.5, help="Headroom multiplier for Stage-2 fixed pose code scale")
    parser.add_argument("--code-l2", type=float, default=1e-5, help="L2 anchor regularization weight toward norm_pose in Stage 2")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--stage1-lr-net", type=float, default=3e-3)
    parser.add_argument("--stage1-lr-code", type=float, default=2e-2, help="Unused in v2 (Stage 1 uses fixed standardized pose)")
    parser.add_argument("--stage2-lr-code", type=float, default=2e-2)
    parser.add_argument("--bits", type=int, choices=[8, 16], default=8, help="Weight quantization bit depth")
    parser.add_argument("--code-bits", type=int, choices=[8, 10, 12, 16], default=12, help="Per-pair pose code quantization bit depth")
    parser.add_argument("--seed", type=int, default=1234)
    parser.add_argument("--device", type=str, default=None, help="cuda or cpu (default: auto)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    t0 = time.monotonic()
    set_deterministic(args.seed)

    device_str = args.device if args.device is not None else ("cuda" if torch.cuda.is_available() else "cpu")
    device = torch.device(device_str)
    code_dim = int(args.code_dim)

    maps = np.load(args.maps)
    if maps.ndim != 3:
        raise ValueError(f"Expected maps (N, H, W), got {maps.shape}")
    pose = np.load(args.pose).astype(np.float32)
    if pose.ndim != 2 or pose.shape[0] != maps.shape[0] or pose.shape[1] < 6:
        raise ValueError(f"Expected pose ({maps.shape[0]}, >=6), got {pose.shape}")
    pose = np.ascontiguousarray(pose[:, :6])
    n_pairs = maps.shape[0]

    print(f"[pose] device={device} pairs={n_pairs} hidden={args.hidden} num_basis={args.num_basis} "
          f"code_dim={code_dim} use_conv={not args.no_conv} bits={args.bits} code_bits={args.code_bits} "
          f"polish_top={args.polish_top} polish_iters={args.polish_iters} code_l2={args.code_l2}",
          flush=True)

    renderer_blob = args.renderer_weights.read_bytes()
    renderer = load_renderer_weights(renderer_blob, device=device)
    renderer.eval().requires_grad_(False)

    posenet = load_posenet(args.repo, device=device)

    print("[pose] precomputing pre-dither odd frames (exact inflate.py parity)...", flush=True)
    t_pre = time.monotonic()
    odd_all_cpu = precompute_odd_frames(renderer, maps, batch_size=args.batch_size, device=device)
    del renderer
    if device.type == "cuda":
        torch.cuda.empty_cache()
    print(f"[pose] odd frames precomputed: shape={tuple(odd_all_cpu.shape)} ({time.monotonic() - t_pre:.1f}s)", flush=True)

    pose_mean = pose.mean(axis=0, keepdims=True)
    pose_std = np.maximum(pose.std(axis=0, keepdims=True), 1e-6)
    norm_pose_np = np.zeros((n_pairs, code_dim), dtype=np.float32)
    copy_dims = min(6, code_dim)
    norm_pose_np[:, :copy_dims] = np.clip((pose[:, :copy_dims] - pose_mean[:, :copy_dims]) / pose_std[:, :copy_dims], -4.0, 4.0)

    model = EvenFrameGenerator(
        hidden=args.hidden,
        num_basis=args.num_basis,
        code_dim=code_dim,
        use_conv=not args.no_conv,
        warp_scale=args.warp_scale,
        basis_scale=args.basis_scale,
        residual_scale=args.residual_scale,
    ).to(device)
    num_params = sum(p.numel() for p in model.parameters())
    print(f"[pose] EvenFrameGenerator params={num_params} has_code_proj={model.has_code_proj}", flush=True)

    norm_pose_t = torch.from_numpy(norm_pose_np).to(device)
    pose_t = torch.from_numpy(pose).to(device)

    # ---------------- Stage 1: Smooth bijective conditioning (fixed standardized pose) ----------------
    ste_steps = min(500, args.stage1_steps // 2)
    ste_start = args.stage1_steps - ste_steps
    rng = np.random.default_rng(args.seed)

    if num_params > 0 and args.stage1_steps > 0:
        opt1 = torch.optim.AdamW(list(model.parameters()), lr=args.stage1_lr_net)
        sched1 = torch.optim.lr_scheduler.CosineAnnealingLR(opt1, T_max=max(1, args.stage1_steps))
        model.train()

        for step in range(1, args.stage1_steps + 1):
            idx_np = rng.integers(0, n_pairs, size=min(args.batch_size, n_pairs))
            idx = torch.from_numpy(idx_np).to(device=device, dtype=torch.long)

            odd_b = odd_all_cpu[idx_np].to(device=device, dtype=torch.float32)
            c_b = norm_pose_t[idx]
            tgt_b = pose_t[idx]

            even_b = model(odd_b, c_b)
            odd_eval_b = odd_b
            use_ste = step > ste_start
            if use_ste:
                even_b = bilinear_roundtrip_ste(even_b)
                odd_eval_b = bilinear_roundtrip_ste(odd_b)

            pred_b = posenet_forward_384(posenet, even_b, odd_eval_b)
            loss = F.mse_loss(pred_b, tgt_b)

            opt1.zero_grad(set_to_none=True)
            loss.backward()
            opt1.step()
            sched1.step()

            if step == 1 or step % 200 == 0 or step == args.stage1_steps:
                print(f"[stage1] step {step:4d}/{args.stage1_steps} mse={loss.item():.6e} "
                      f"ste={int(use_ste)}", flush=True)
    else:
        print(f"[stage1] skipped (num_params={num_params}, stage1_steps={args.stage1_steps})", flush=True)

    # ---------------- Stage 1b: Optional joint (model, codes) conditioning ----------------
    codes_init_np = norm_pose_np.copy()
    if num_params > 0 and args.stage1_joint_steps > 0:
        joint_codes = torch.nn.Parameter(norm_pose_t.clone())
        opt1b = torch.optim.AdamW([
            {"params": list(model.parameters()), "lr": 1e-3},
            {"params": [joint_codes], "lr": 5e-3},
        ])
        sched1b = torch.optim.lr_scheduler.CosineAnnealingLR(opt1b, T_max=max(1, args.stage1_joint_steps))
        model.train()
        for step in range(1, args.stage1_joint_steps + 1):
            idx_np = rng.integers(0, n_pairs, size=min(args.batch_size, n_pairs))
            idx = torch.from_numpy(idx_np).to(device=device, dtype=torch.long)

            odd_b = odd_all_cpu[idx_np].to(device=device, dtype=torch.float32)
            c_b = joint_codes[idx]
            tgt_b = pose_t[idx]
            anchor_b = norm_pose_t[idx]

            even_b = bilinear_roundtrip_ste(model(odd_b, c_b))
            odd_eval_b = bilinear_roundtrip_ste(odd_b)
            pred_b = posenet_forward_384(posenet, even_b, odd_eval_b)
            mse_loss = F.mse_loss(pred_b, tgt_b)
            loss = mse_loss + 1e-4 * F.mse_loss(c_b, anchor_b)

            opt1b.zero_grad(set_to_none=True)
            loss.backward()
            opt1b.step()
            sched1b.step()

            if step == 1 or step % 200 == 0 or step == args.stage1_joint_steps:
                print(f"[stage1b] step {step:4d}/{args.stage1_joint_steps} mse={mse_loss.item():.6e}", flush=True)
        codes_init_np = joint_codes.detach().cpu().numpy().astype(np.float32)

    # Pack & reload quantized EvenFrameGenerator weights for Stage 2.
    even_blob = pack_even_weights(model, bits=args.bits)
    model_q = load_even_weights(even_blob, device=device)
    model_q.eval().requires_grad_(False)
    print(f"[pose] packed even_weights.bin = {len(even_blob)} bytes (bits={args.bits})", flush=True)

    # ---------------- Stage 2: High-precision per-pair steering ----------------
    qmax = (1 << (args.code_bits - 1)) - 1
    fixed_scale_np = (
        float(args.scale_mult) * np.maximum(np.abs(codes_init_np).max(axis=0), 1.0).astype(np.float32) / float(qmax)
    ).astype(np.float32)
    fixed_scale_t = torch.from_numpy(fixed_scale_np).to(device=device, dtype=torch.float32)
    clamp_limit_t = fixed_scale_t * float(qmax)

    codes_s2_np = codes_init_np.copy()

    print(f"[stage2] steering {n_pairs} pairs ({args.stage2_iters} iters/batch, "
          f"code_bits={args.code_bits}, qmax={qmax})...", flush=True)
    for start in range(0, n_pairs, args.batch_size):
        end = min(n_pairs, start + args.batch_size)
        odd_b = odd_all_cpu[start:end].to(device=device, dtype=torch.float32)
        tgt_b = pose_t[start:end]
        anchor_b = norm_pose_t[start:end]
        init_c_b = torch.from_numpy(codes_init_np[start:end]).to(device=device, dtype=torch.float32)
        c_b = torch.nn.Parameter(init_c_b.clone())
        opt2 = torch.optim.Adam([c_b], lr=args.stage2_lr_code)
        sched2 = torch.optim.lr_scheduler.CosineAnnealingLR(opt2, T_max=max(1, args.stage2_iters))
        odd_dith_b = bilinear_roundtrip_ste(odd_b).detach()

        last_mse = 0.0
        for it in range(1, args.stage2_iters + 1):
            c_q = quant_ste(c_b, fixed_scale_t, qmax)
            even_b = bilinear_roundtrip_ste(model_q(odd_b, c_q))
            pred_b = posenet_forward_384(posenet, even_b, odd_dith_b)
            mse_loss = F.mse_loss(pred_b, tgt_b)
            reg_loss = F.mse_loss(c_b, anchor_b)
            loss = mse_loss + args.code_l2 * reg_loss

            opt2.zero_grad(set_to_none=True)
            loss.backward()
            opt2.step()
            with torch.no_grad():
                c_b.clamp_(-clamp_limit_t, clamp_limit_t)
            sched2.step()
            last_mse = float(mse_loss.item())

        codes_s2_np[start:end] = c_b.detach().cpu().numpy().astype(np.float32)
        if start == 0 or end == n_pairs or ((start // args.batch_size) + 1) % 10 == 0:
            print(f"[stage2] pairs {start:3d}..{end:3d}/{n_pairs} last_mse={last_mse:.6e}", flush=True)

    # ---------------- Adaptive outlier polish ----------------
    codes_q_pre, _ = quantize_pose_codes(codes_s2_np, bits=args.code_bits, scales=fixed_scale_np)
    codes_deq_pre = (codes_q_pre.astype(np.float32) * fixed_scale_np[None, :]).copy()
    pre_polish_mse, pre_preds = eval_exact_dither_posenet(
        model=model_q,
        posenet=posenet,
        odd_raw_src=odd_all_cpu,
        codes_f32=codes_deq_pre,
        target_pose=pose,
        batch_size=args.batch_size,
        device=device,
    )
    pre_per_pair_mse = np.mean((pre_preds - pose) ** 2, axis=1, dtype=np.float64)
    print(f"[stage2] pre-polish exact mse={pre_polish_mse:.6e} "
          f"p50={np.percentile(pre_per_pair_mse, 50):.6e} "
          f"p90={np.percentile(pre_per_pair_mse, 90):.6e} "
          f"p99={np.percentile(pre_per_pair_mse, 99):.6e} "
          f"max={np.max(pre_per_pair_mse):.6e}", flush=True)

    top_k = min(max(0, int(args.polish_top)), n_pairs)
    if top_k > 0 and args.polish_iters > 0:
        worst_idx = np.argsort(pre_per_pair_mse)[::-1][:top_k]
        polish_lr = args.stage2_lr_code * 0.5
        polish_bs = max(1, min(args.batch_size, top_k))
        print(f"[polish] polishing worst {top_k} pairs ({args.polish_iters} iters, lr={polish_lr:.4g}, bs={polish_bs})...",
              flush=True)
        for p_start in range(0, top_k, polish_bs):
            p_end = min(top_k, p_start + polish_bs)
            b_idx_np = np.ascontiguousarray(worst_idx[p_start:p_end])
            b_idx_t = torch.from_numpy(b_idx_np).to(device=device, dtype=torch.long)

            odd_b = odd_all_cpu[b_idx_np].to(device=device, dtype=torch.float32)
            tgt_b = pose_t[b_idx_t]
            anchor_b = norm_pose_t[b_idx_t]
            init_c = torch.from_numpy(codes_s2_np[b_idx_np]).to(device=device, dtype=torch.float32)
            c_b = torch.nn.Parameter(init_c.clone())

            opt_p = torch.optim.Adam([c_b], lr=polish_lr)
            sched_p = torch.optim.lr_scheduler.CosineAnnealingLR(opt_p, T_max=max(1, args.polish_iters))
            odd_dith_b = bilinear_roundtrip_ste(odd_b).detach()

            best_c = init_c.clone()
            with torch.no_grad():
                c_q0 = quant_ste(c_b, fixed_scale_t, qmax)
                pred0 = posenet_forward_384(posenet, bilinear_roundtrip_ste(model_q(odd_b, c_q0)), odd_dith_b)
                best_pair_mse = (pred0 - tgt_b).pow(2).mean(dim=1)

            for it in range(1, args.polish_iters + 1):
                c_q = quant_ste(c_b, fixed_scale_t, qmax)
                even_b = bilinear_roundtrip_ste(model_q(odd_b, c_q))
                pred_b = posenet_forward_384(posenet, even_b, odd_dith_b)
                pair_mse = (pred_b - tgt_b).pow(2).mean(dim=1)
                loss = pair_mse.mean() + args.code_l2 * F.mse_loss(c_b, anchor_b)

                with torch.no_grad():
                    improved = pair_mse < best_pair_mse
                    if improved.any():
                        best_pair_mse = torch.where(improved, pair_mse, best_pair_mse)
                        best_c[improved] = c_b[improved]

                opt_p.zero_grad(set_to_none=True)
                loss.backward()
                opt_p.step()
                with torch.no_grad():
                    c_b.clamp_(-clamp_limit_t, clamp_limit_t)
                sched_p.step()

            # Check final step as well.
            with torch.no_grad():
                c_q_f = quant_ste(c_b, fixed_scale_t, qmax)
                pred_f = posenet_forward_384(posenet, bilinear_roundtrip_ste(model_q(odd_b, c_q_f)), odd_dith_b)
                pair_mse_f = (pred_f - tgt_b).pow(2).mean(dim=1)
                improved_f = pair_mse_f < best_pair_mse
                if improved_f.any():
                    best_c[improved_f] = c_b[improved_f]
                    best_pair_mse = torch.where(improved_f, pair_mse_f, best_pair_mse)

            codes_s2_np[b_idx_np] = best_c.detach().cpu().numpy().astype(np.float32)
            print(f"[polish] chunk {p_start:3d}..{p_end:3d}/{top_k} mean_ste_mse={float(best_pair_mse.mean()):.6e} "
                  f"max_ste_mse={float(best_pair_mse.max()):.6e}", flush=True)

    # ---------------- Optional Polish Round 2 (zero anchor resistance) ----------------
    top_k2 = min(max(0, int(args.polish2_top)), n_pairs)
    if top_k2 > 0 and args.polish2_iters > 0:
        cq_r1, _ = quantize_pose_codes(codes_s2_np, bits=args.code_bits, scales=fixed_scale_np)
        deq_r1 = (cq_r1.astype(np.float32) * fixed_scale_np[None, :]).copy()
        r1_mse, r1_preds = eval_exact_dither_posenet(
            model=model_q, posenet=posenet, odd_raw_src=odd_all_cpu,
            codes_f32=deq_r1, target_pose=pose, batch_size=args.batch_size, device=device,
        )
        r1_per_pair = np.mean((r1_preds - pose) ** 2, axis=1, dtype=np.float64)
        print(f"[polish2] pre-r2 exact mse={r1_mse:.6e} p99={np.percentile(r1_per_pair, 99):.6e} "
              f"max={np.max(r1_per_pair):.6e}", flush=True)
        worst2 = np.argsort(r1_per_pair)[::-1][:top_k2]
        bs2 = max(1, min(args.batch_size, top_k2))
        for p_start in range(0, top_k2, bs2):
            p_end = min(top_k2, p_start + bs2)
            b_idx_np = np.ascontiguousarray(worst2[p_start:p_end])
            b_idx_t = torch.from_numpy(b_idx_np).to(device=device, dtype=torch.long)
            odd_b = odd_all_cpu[b_idx_np].to(device=device, dtype=torch.float32)
            tgt_b = pose_t[b_idx_t]
            init_c = torch.from_numpy(codes_s2_np[b_idx_np]).to(device=device, dtype=torch.float32)
            c_b = torch.nn.Parameter(init_c.clone())
            opt_p2 = torch.optim.Adam([c_b], lr=0.015)
            sched_p2 = torch.optim.lr_scheduler.CosineAnnealingLR(opt_p2, T_max=max(1, args.polish2_iters))
            odd_dith_b = bilinear_roundtrip_ste(odd_b).detach()

            best_c = init_c.clone()
            with torch.no_grad():
                pred0 = posenet_forward_384(posenet, bilinear_roundtrip_ste(model_q(odd_b, quant_ste(c_b, fixed_scale_t, qmax))), odd_dith_b)
                best_pair_mse = (pred0 - tgt_b).pow(2).mean(dim=1)
            for _ in range(args.polish2_iters):
                c_q = quant_ste(c_b, fixed_scale_t, qmax)
                pred_b = posenet_forward_384(posenet, bilinear_roundtrip_ste(model_q(odd_b, c_q)), odd_dith_b)
                pair_mse = (pred_b - tgt_b).pow(2).mean(dim=1)
                with torch.no_grad():
                    imp = pair_mse < best_pair_mse
                    if imp.any():
                        best_pair_mse = torch.where(imp, pair_mse, best_pair_mse)
                        best_c[imp] = c_b[imp]
                opt_p2.zero_grad(set_to_none=True)
                pair_mse.mean().backward()
                opt_p2.step()
                with torch.no_grad():
                    c_b.clamp_(-clamp_limit_t, clamp_limit_t)
                sched_p2.step()
            with torch.no_grad():
                pred_f = posenet_forward_384(posenet, bilinear_roundtrip_ste(model_q(odd_b, quant_ste(c_b, fixed_scale_t, qmax))), odd_dith_b)
                pair_mse_f = (pred_f - tgt_b).pow(2).mean(dim=1)
                imp_f = pair_mse_f < best_pair_mse
                if imp_f.any():
                    best_c[imp_f] = c_b[imp_f]
                    best_pair_mse = torch.where(imp_f, pair_mse_f, best_pair_mse)
            codes_s2_np[b_idx_np] = best_c.detach().cpu().numpy().astype(np.float32)
            print(f"[polish2] chunk {p_start:3d}..{p_end:3d}/{top_k2} mean_ste_mse={float(best_pair_mse.mean()):.6e} "
                  f"max_ste_mse={float(best_pair_mse.max()):.6e}", flush=True)

    # Exact quantization on the shared fixed_scale grid + delta-coding + lzma round-trip.
    codes_q, scales = quantize_pose_codes(codes_s2_np, bits=args.code_bits, scales=fixed_scale_np)
    clamp_hits = int(np.sum(np.abs(codes_q.astype(np.int32)) >= qmax))
    pose_blob = pack_pose_codes(codes_q, scales)
    codes_rt = unpack_pose_codes(pose_blob)

    print("[pose] running exact dither_to_raw -> PoseNet evaluation on all pairs...", flush=True)
    pose_mse, preds = eval_exact_dither_posenet(
        model=model_q,
        posenet=posenet,
        odd_raw_src=odd_all_cpu,
        codes_f32=codes_rt,
        target_pose=pose,
        batch_size=args.batch_size,
        device=device,
    )
    per_pair_mse = np.mean((preds - pose) ** 2, axis=1, dtype=np.float64)
    pose_p50 = float(np.percentile(per_pair_mse, 50))
    pose_p90 = float(np.percentile(per_pair_mse, 90))
    pose_p99 = float(np.percentile(per_pair_mse, 99))
    pose_max = float(np.max(per_pair_mse))
    pose_term = math.sqrt(10.0 * pose_mse)

    print(f"[pose] exact final mse={pose_mse:.6e} term={pose_term:.6f} "
          f"p50={pose_p50:.6e} p90={pose_p90:.6e} p99={pose_p99:.6e} max={pose_max:.6e} "
          f"clamp_hits={clamp_hits}", flush=True)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "even_weights.bin").write_bytes(even_blob)
    (args.out_dir / "pose_codes.bin").write_bytes(pose_blob)

    elapsed_s = time.monotonic() - t0
    meta = {
        "pairs": int(n_pairs),
        "hidden": int(args.hidden),
        "num_basis": int(args.num_basis),
        "code_dim": int(code_dim),
        "has_code_proj": bool(model_q.has_code_proj),
        "use_conv": bool(not args.no_conv),
        "warp_scale": float(args.warp_scale),
        "basis_scale": float(args.basis_scale),
        "residual_scale": float(args.residual_scale),
        "num_params": int(num_params),
        "weight_bits": int(args.bits),
        "code_bits": int(args.code_bits),
        "stage1_steps": int(args.stage1_steps),
        "stage1_joint_steps": int(args.stage1_joint_steps),
        "stage2_iters": int(args.stage2_iters),
        "polish_top": int(top_k),
        "polish_iters": int(args.polish_iters),
        "polish2_top": int(top_k2),
        "polish2_iters": int(args.polish2_iters),
        "scale_mult": float(args.scale_mult),
        "code_l2": float(args.code_l2),
        "batch_size": int(args.batch_size),
        "seed": int(args.seed),
        "device": str(device),
        "even_weights_bytes": len(even_blob),
        "pose_codes_bytes": len(pose_blob),
        "total_pose_bytes": len(even_blob) + len(pose_blob),
        "clamp_hits": int(clamp_hits),
        "pre_polish_pose_mse": float(pre_polish_mse),
        "pose_mse": pose_mse,
        "pose_p50": pose_p50,
        "pose_p90": pose_p90,
        "pose_p99": pose_p99,
        "pose_max": pose_max,
        "pose_term": pose_term,
        "elapsed_seconds": elapsed_s,
    }
    (args.out_dir / "pose_meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps(meta, indent=2), flush=True)


if __name__ == "__main__":
    main()
