#!/usr/bin/env python3
"""Two-stage deterministic trainer for the EvenFrameGenerator pose carrier.

Stage 1: Jointly optimize EvenFrameGenerator weights + per-pair pose codes
         against frozen PoseNet on (even_k, odd_k) pairs using exact precomputed
         odd frames rendered from maps.npy via the frozen SemanticRenderer.
Stage 2: Quantize & reload EvenFrameGenerator (pack_even_weights -> load_even_weights),
         freeze weights, and optimize per-pair codes with int8/int16 quantization STE
         through bilinear_roundtrip_ste. Finally quantize codes, delta-encode with lzma,
         and evaluate ALL pairs through actual dither_to_raw -> PoseNet.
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
    """Render and pass all odd frames through bilinear_roundtrip_ste (CPU float32, <1.5 GB)."""
    n_frames = maps.shape[0]
    odd_all = torch.empty((n_frames, 3, 384, 512), dtype=torch.float32, device="cpu")
    for start in range(0, n_frames, batch_size):
        end = min(n_frames, start + batch_size)
        m = torch.from_numpy(maps[start:end]).to(device=device, dtype=torch.long)
        odd_pred = renderer(m)
        odd_rt = bilinear_roundtrip_ste(odd_pred)
        odd_all[start:end].copy_(odd_rt.detach().to(device="cpu", dtype=torch.float32))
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

        # Expect (B, 874, 1164, 3) uint8 -> (B, 2, 3, 874, 1164) float32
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
    parser.add_argument("--hidden", type=int, default=24)
    parser.add_argument("--num-basis", type=int, default=12)
    parser.add_argument("--code-dim", type=int, default=None, help="Defaults to 6 + num_basis")
    parser.add_argument("--no-conv", action="store_true", help="Disable FiLM ConvNet residual")
    parser.add_argument("--warp-scale", type=float, default=0.06)
    parser.add_argument("--basis-scale", type=float, default=20.0)
    parser.add_argument("--residual-scale", type=float, default=48.0)
    parser.add_argument("--stage1-steps", type=int, default=1200)
    parser.add_argument("--stage2-iters", type=int, default=250)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--stage1-lr-net", type=float, default=3e-3)
    parser.add_argument("--stage1-lr-code", type=float, default=2e-2)
    parser.add_argument("--stage2-lr-code", type=float, default=2e-2)
    parser.add_argument("--bits", type=int, choices=[8, 16], default=8, help="Weight quantization bit depth")
    parser.add_argument("--code-bits", type=int, choices=[8, 16], default=8, help="Per-pair pose code quantization bit depth")
    parser.add_argument("--seed", type=int, default=1234)
    parser.add_argument("--device", type=str, default=None, help="cuda or cpu (default: auto)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    t0 = time.monotonic()
    set_deterministic(args.seed)

    device_str = args.device if args.device is not None else ("cuda" if torch.cuda.is_available() else "cpu")
    device = torch.device(device_str)
    code_dim = args.code_dim if args.code_dim is not None else (6 + args.num_basis)

    maps = np.load(args.maps)
    if maps.ndim != 3:
        raise ValueError(f"Expected maps (N, H, W), got {maps.shape}")
    pose = np.load(args.pose).astype(np.float32)
    if pose.ndim != 2 or pose.shape[0] != maps.shape[0] or pose.shape[1] < 6:
        raise ValueError(f"Expected pose ({maps.shape[0]}, >=6), got {pose.shape}")
    pose = np.ascontiguousarray(pose[:, :6])
    n_pairs = maps.shape[0]

    print(f"[pose] device={device} pairs={n_pairs} hidden={args.hidden} num_basis={args.num_basis} "
          f"code_dim={code_dim} use_conv={not args.no_conv} bits={args.bits} code_bits={args.code_bits}",
          flush=True)

    renderer_blob = args.renderer_weights.read_bytes()
    renderer = load_renderer_weights(renderer_blob, device=device)
    renderer.eval().requires_grad_(False)

    posenet = load_posenet(args.repo, device=device)

    print("[pose] precomputing quantized odd frames...", flush=True)
    t_pre = time.monotonic()
    odd_all_cpu = precompute_odd_frames(renderer, maps, batch_size=args.batch_size, device=device)
    del renderer
    if device.type == "cuda":
        torch.cuda.empty_cache()
    print(f"[pose] odd frames precomputed: shape={tuple(odd_all_cpu.shape)} ({time.monotonic() - t_pre:.1f}s)", flush=True)

    pose_mean = pose.mean(axis=0, keepdims=True)
    pose_std = np.maximum(pose.std(axis=0, keepdims=True), 1e-6)
    init_codes = np.zeros((n_pairs, code_dim), dtype=np.float32)
    init_codes[:, :6] = np.clip((pose - pose_mean) / pose_std, -3.0, 3.0) * 0.25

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
    print(f"[pose] EvenFrameGenerator params={num_params}", flush=True)

    codes = torch.nn.Parameter(torch.from_numpy(init_codes).to(device))
    pose_t = torch.from_numpy(pose).to(device)

    # ---------------- Stage 1: Joint training ----------------
    param_groups = [{"params": [codes], "lr": args.stage1_lr_code}]
    if num_params > 0:
        param_groups.append({"params": list(model.parameters()), "lr": args.stage1_lr_net})
    opt1 = torch.optim.Adam(param_groups)
    sched1 = torch.optim.lr_scheduler.CosineAnnealingLR(opt1, T_max=max(1, args.stage1_steps))

    rng = np.random.default_rng(args.seed)
    half_steps = args.stage1_steps // 2
    model.train()

    for step in range(1, args.stage1_steps + 1):
        idx_np = rng.integers(0, n_pairs, size=min(args.batch_size, n_pairs))
        idx = torch.from_numpy(idx_np).to(device=device, dtype=torch.long)

        odd_b = odd_all_cpu[idx_np].to(device=device, dtype=torch.float32)
        c_b = codes[idx]
        tgt_b = pose_t[idx]

        even_b = model(odd_b, c_b)
        if step > half_steps:
            even_b = bilinear_roundtrip_ste(even_b)

        pred_b = posenet_forward_384(posenet, even_b, odd_b)
        loss = F.mse_loss(pred_b, tgt_b)

        opt1.zero_grad(set_to_none=True)
        loss.backward()
        opt1.step()
        sched1.step()

        if step == 1 or step % 200 == 0 or step == args.stage1_steps:
            print(f"[stage1] step {step:4d}/{args.stage1_steps} mse={loss.item():.6e} "
                  f"ste={int(step > half_steps)}", flush=True)

    # Pack & reload quantized EvenFrameGenerator weights for Stage 2.
    even_blob = pack_even_weights(model, bits=args.bits)
    model_q = load_even_weights(even_blob, device=device)
    model_q.eval().requires_grad_(False)
    print(f"[pose] packed even_weights.bin = {len(even_blob)} bytes (bits={args.bits})", flush=True)

    # ---------------- Stage 2: Per-pair steering with code quant STE ----------------
    qmax = (1 << (args.code_bits - 1)) - 1
    codes_s2_np = np.empty((n_pairs, code_dim), dtype=np.float32)

    with torch.no_grad():
        init_scale = codes.detach().abs().amax(dim=0).clamp(min=1e-4) / float(qmax)

    print(f"[stage2] steering {n_pairs} pairs ({args.stage2_iters} iters/batch, code_bits={args.code_bits})...",
          flush=True)
    for start in range(0, n_pairs, args.batch_size):
        end = min(n_pairs, start + args.batch_size)
        odd_b = odd_all_cpu[start:end].to(device=device, dtype=torch.float32)
        tgt_b = pose_t[start:end]
        c_b = torch.nn.Parameter(codes.detach()[start:end].clone())
        opt2 = torch.optim.Adam([c_b], lr=args.stage2_lr_code)
        sched2 = torch.optim.lr_scheduler.CosineAnnealingLR(opt2, T_max=max(1, args.stage2_iters))
        scale_b = init_scale.clone()

        for it in range(1, args.stage2_iters + 1):
            if it % 50 == 1:
                # Keep scale tied conservatively to global scale + local batch peak.
                with torch.no_grad():
                    local_scale = c_b.detach().abs().amax(dim=0).clamp(min=1e-4) / float(qmax)
                    scale_b = torch.maximum(init_scale, local_scale)

            c_q = quant_ste(c_b, scale_b, qmax)
            even_b = bilinear_roundtrip_ste(model_q(odd_b, c_q))
            pred_b = posenet_forward_384(posenet, even_b, odd_b)
            loss = F.mse_loss(pred_b, tgt_b)

            opt2.zero_grad(set_to_none=True)
            loss.backward()
            opt2.step()
            sched2.step()

        codes_s2_np[start:end] = c_b.detach().cpu().numpy().astype(np.float32)
        if start == 0 or end == n_pairs or ((start // args.batch_size) + 1) % 10 == 0:
            print(f"[stage2] pairs {start:3d}..{end:3d}/{n_pairs} last_mse={loss.item():.6e}", flush=True)

    # Exact quantization + delta-coding + lzma round-trip.
    codes_q, scales = quantize_pose_codes(codes_s2_np, bits=args.code_bits)
    pose_blob = pack_pose_codes(codes_q, scales)
    codes_rt = unpack_pose_codes(pose_blob)

    print("[pose] running exact dither_to_raw -> PoseNet evaluation on all pairs...", flush=True)
    pose_mse, _ = eval_exact_dither_posenet(
        model=model_q,
        posenet=posenet,
        odd_raw_src=odd_all_cpu,
        codes_f32=codes_rt,
        target_pose=pose,
        batch_size=args.batch_size,
        device=device,
    )
    pose_term = math.sqrt(10.0 * pose_mse)

    args.out_dir.mkdir(parents=True, exist_ok=True)
    (args.out_dir / "even_weights.bin").write_bytes(even_blob)
    (args.out_dir / "pose_codes.bin").write_bytes(pose_blob)

    elapsed_s = time.monotonic() - t0
    meta = {
        "pairs": int(n_pairs),
        "hidden": int(args.hidden),
        "num_basis": int(args.num_basis),
        "code_dim": int(code_dim),
        "use_conv": bool(not args.no_conv),
        "warp_scale": float(args.warp_scale),
        "basis_scale": float(args.basis_scale),
        "residual_scale": float(args.residual_scale),
        "num_params": int(num_params),
        "weight_bits": int(args.bits),
        "code_bits": int(args.code_bits),
        "stage1_steps": int(args.stage1_steps),
        "stage2_iters": int(args.stage2_iters),
        "batch_size": int(args.batch_size),
        "seed": int(args.seed),
        "device": str(device),
        "even_weights_bytes": len(even_blob),
        "pose_codes_bytes": len(pose_blob),
        "total_pose_bytes": len(even_blob) + len(pose_blob),
        "pose_mse": pose_mse,
        "pose_term": pose_term,
        "elapsed_seconds": elapsed_s,
    }
    (args.out_dir / "pose_meta.json").write_text(json.dumps(meta, indent=2) + "\n")
    print(json.dumps(meta, indent=2), flush=True)


if __name__ == "__main__":
    main()
