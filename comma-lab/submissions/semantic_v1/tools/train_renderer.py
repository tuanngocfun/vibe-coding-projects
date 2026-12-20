#!/usr/bin/env python3
"""Train and quantize the compact coordinate-conditioned SemanticRenderer.

Training schedule:
- Phase 1 (first 40% of ``--steps``): Cross-entropy loss + gentle L1/L2 regularization
  to encourage sparse, lzma-compressible weights.
- Phase 2 (remaining 60% of ``--steps``): Bounded margin loss
  ``(1 + max_rival - target).clamp(0, 6).mean()`` + small CE anchor with cosine LR decay.
- Phase 3 (``--qat-steps``): Quantization-Aware Training with per-tensor symmetric
  ``--bits``-bit fake quantization (STE) on every weight tensor AND
  ``bilinear_roundtrip_ste`` in the forward pass.

Evaluates ALL maps using the actually packed & reloaded weights (``pack_weights`` ->
``load_weights``) and actual ``dither_to_raw`` -> ``F.interpolate`` -> frozen ``SegNet``.
Writes ``renderer_weights.bin``, ``renderer_meta.json``, and ``renderer_ckpt.pt``
into ``--out-dir``.
"""

from __future__ import annotations

import os

os.environ["NVIDIA_TF32_OVERRIDE"] = "0"

import argparse
import json
import math
import random
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

SUBMISSION_ROOT = Path(__file__).resolve().parents[1]
if str(SUBMISSION_ROOT) not in sys.path:
    sys.path.insert(0, str(SUBMISSION_ROOT))

from codec.dither import dither_to_raw, bilinear_roundtrip_ste
from codec.renderer import SemanticRenderer, count_params, load_weights, pack_weights


def _configure_determinism(seed: int) -> None:
    os.environ["NVIDIA_TF32_OVERRIDE"] = "0"
    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def _load_segnet(repo: Path, device: torch.device) -> nn.Module:
    repo_str = str(repo.resolve())
    if repo_str not in sys.path:
        sys.path.insert(0, repo_str)
    import modules  # type: ignore
    from safetensors.torch import load_file  # type: ignore

    segnet_path = repo / "models" / "segnet.safetensors"
    if not segnet_path.is_file():
        raise FileNotFoundError(f"SegNet weights not found at {segnet_path}")

    segnet = modules.SegNet()
    sd = load_file(str(segnet_path), device=str(device))
    segnet.load_state_dict(sd)
    segnet.to(device)
    segnet.eval()
    for p in segnet.parameters():
        p.requires_grad_(False)
    return segnet


def _bounded_margin_loss(logits: torch.Tensor, target: torch.Tensor, margin: float = 1.0, cap: float = 6.0) -> torch.Tensor:
    """Bounded multi-class margin loss directly targeting argmax pixel errors."""
    B, C, H, W = logits.shape
    t = target.to(torch.long)
    target_logit = logits.gather(1, t.unsqueeze(1)).squeeze(1)
    rival_mask = F.one_hot(t, num_classes=C).permute(0, 3, 1, 2).bool()
    rival_logits = logits.masked_fill(rival_mask, -1e9)
    max_rival = rival_logits.max(dim=1).values
    return (margin + max_rival - target_logit).clamp(0.0, cap).mean()


def _l1_penalty(model: nn.Module) -> torch.Tensor:
    total = torch.zeros((), device=next(model.parameters()).device, dtype=torch.float32)
    for p in model.parameters():
        total = total + p.abs().mean()
    return total


def _parse_dilations(raw: str) -> Tuple[int, ...]:
    vals = tuple(int(part.strip()) for part in raw.split(",") if part.strip())
    if not vals or any(v <= 0 for v in vals):
        raise ValueError(f"Invalid --dilations {raw!r}; expected comma-separated positive ints")
    return vals


def _load_init_weights(
    path: Path,
    width: int,
    dilations: Tuple[int, ...],
    device: torch.device,
) -> SemanticRenderer:
    if path.suffix == ".bin":
        blob = path.read_bytes()
        model = load_weights(blob, device=device)
        if model.width != width or model.dilations != dilations:
            raise ValueError(
                f"Init .bin architecture (width={model.width}, dilations={model.dilations}) "
                f"does not match requested (width={width}, dilations={dilations})"
            )
        model.train()
        return model

    ckpt = torch.load(str(path), map_location=device, weights_only=False)
    model = SemanticRenderer(width=width, dilations=dilations).to(device)
    state = ckpt["state_dict"] if isinstance(ckpt, dict) and "state_dict" in ckpt else ckpt
    model.load_state_dict(state)
    model.train()
    return model


@torch.no_grad()
def evaluate_packed(
    model: SemanticRenderer,
    segnet: nn.Module,
    maps: torch.Tensor,
    bits: int,
    device: torch.device,
    batch_size: int = 16,
) -> Tuple[bytes, Dict[str, object]]:
    """Pack, reload, dither through raw (874, 1164) uint8, and evaluate all maps via SegNet."""
    blob = pack_weights(model, bits=bits)
    reloaded = load_weights(blob, device=device)
    reloaded.eval()

    n_maps = int(maps.shape[0])
    errors_per_map: List[int] = []
    total_pixels = n_maps * int(maps.shape[1]) * int(maps.shape[2])

    for start in range(0, n_maps, batch_size):
        end = min(start + batch_size, n_maps)
        mb = maps[start:end].to(device=device, dtype=torch.long)
        rgb = reloaded(mb)  # (b, 3, 384, 512) float32 in [0, 255]
        raw_u8 = dither_to_raw(rgb)  # (b, 3, 874, 1164) uint8
        seg_in = F.interpolate(
            raw_u8.to(torch.float32),
            size=(384, 512),
            mode="bilinear",
            align_corners=False,
        )
        logits = segnet(seg_in)
        pred = logits.argmax(dim=1)
        errs = (pred != mb).sum(dim=(1, 2)).cpu().tolist()
        errors_per_map.extend(int(e) for e in errs)

    total_errors = int(sum(errors_per_map))
    segnet_dist = float(total_errors) / float(total_pixels) if total_pixels > 0 else 0.0
    stats: Dict[str, object] = {
        "n_maps": n_maps,
        "total_errors": total_errors,
        "total_pixels": total_pixels,
        "segnet_dist": segnet_dist,
        "mean_errors_per_map": float(total_errors) / float(max(n_maps, 1)),
        "max_errors_per_map": int(max(errors_per_map)) if errors_per_map else 0,
        "min_errors_per_map": int(min(errors_per_map)) if errors_per_map else 0,
        "errors_per_map": errors_per_map,
    }
    return blob, stats


@torch.no_grad()
def _save_odd_rgb(
    blob: bytes,
    maps: torch.Tensor,
    out_path: Path,
    device: torch.device,
    batch_size: int = 16,
) -> None:
    reloaded = load_weights(blob, device=device)
    reloaded.eval()
    n, h, w = maps.shape
    out = np.empty((n, 3, h, w), dtype=np.float32)
    for start in range(0, n, batch_size):
        end = min(start + batch_size, n)
        mb = maps[start:end].to(device=device, dtype=torch.long)
        out[start:end] = reloaded(mb).cpu().numpy()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    np.save(str(out_path), out)


def _cosine_lr(base_lr: float, min_lr: float, step: int, total_steps: int) -> float:
    if total_steps <= 1:
        return base_lr
    progress = min(max(step / float(total_steps - 1), 0.0), 1.0)
    return min_lr + 0.5 * (base_lr - min_lr) * (1.0 + math.cos(math.pi * progress))


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train compact SemanticRenderer for comma-lab semantic_v1.")
    p.add_argument("--repo", type=Path, required=True, help="Path to comma_video_compression_challenge repo.")
    p.add_argument("--maps", type=Path, required=True, help="Path to input maps.npy (N, 384, 512) uint8.")
    p.add_argument("--target-maps", type=Path, default=None, help="Optional SegNet truth maps.npy (defaults to --maps).")
    p.add_argument("--out-dir", type=Path, required=True, help="Output directory for weights/meta/ckpt.")
    p.add_argument("--width", type=int, default=32, help="Hidden channel width (default: 32).")
    p.add_argument("--dilations", type=str, default="1,2,4", help="Comma-separated dilation rates (default: 1,2,4).")
    p.add_argument("--steps", type=int, default=1800, help="Phase 1+2 optimization steps (default: 1800).")
    p.add_argument("--qat-steps", type=int, default=400, help="Phase 3 QAT steps (default: 400).")
    p.add_argument("--bits", type=int, default=8, choices=(4, 6, 8), help="Weight quantization bits (default: 8).")
    p.add_argument("--batch-size", type=int, default=8, help="Training batch size (default: 8).")
    p.add_argument("--eval-batch-size", type=int, default=16, help="Evaluation batch size (default: 16).")
    p.add_argument("--lr", type=float, default=4e-3, help="Base learning rate (default: 4e-3).")
    p.add_argument("--weight-decay", type=float, default=1e-4, help="AdamW weight decay (default: 1e-4).")
    p.add_argument("--l1-reg", type=float, default=1e-5, help="Gentle L1 weight penalty for compressibility.")
    p.add_argument("--seed", type=int, default=1234, help="Deterministic RNG seed (default: 1234).")
    p.add_argument("--init-weights", type=Path, default=None, help="Optional .bin or .pt init weights for fine-tuning.")
    p.add_argument("--save-odd-rgb", type=Path, default=None, help="Optional path to save odd RGB float32 (N,3,384,512).")
    p.add_argument("--log-every", type=int, default=100, help="Logging interval in steps (default: 100).")
    p.add_argument("--device", type=str, default=None, help="Override device (default: cuda if available else cpu).")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    _configure_determinism(args.seed)

    device = torch.device(args.device if args.device else ("cuda" if torch.cuda.is_available() else "cpu"))
    dilations = _parse_dilations(args.dilations)
    args.out_dir.mkdir(parents=True, exist_ok=True)

    maps_np = np.load(str(args.maps))
    if maps_np.ndim != 3 or maps_np.shape[1:] != (384, 512) or maps_np.dtype != np.uint8 or int(maps_np.max()) > 4:
        raise ValueError(f"Expected uint8 maps shape (N, 384, 512) in 0..4, got {maps_np.shape} {maps_np.dtype}")
    maps = torch.from_numpy(np.ascontiguousarray(maps_np, dtype=np.uint8))
    if args.target_maps is not None:
        tgt_np = np.load(str(args.target_maps))
        if tgt_np.shape != maps_np.shape or tgt_np.dtype != np.uint8 or int(tgt_np.max()) > 4:
            raise ValueError(f"Expected target maps matching {maps_np.shape} uint8 in 0..4")
        target_maps = torch.from_numpy(np.ascontiguousarray(tgt_np, dtype=np.uint8))
    else:
        target_maps = maps
    n_maps = int(maps.shape[0])

    segnet = _load_segnet(args.repo, device=device)

    if args.init_weights is not None:
        model = _load_init_weights(args.init_weights, args.width, dilations, device)
        print(f"Loaded init weights from {args.init_weights}")
    else:
        model = SemanticRenderer(width=args.width, dilations=dilations).to(device)
        model.train()

    n_params = count_params(model)
    print(
        f"SemanticRenderer width={args.width} dilations={dilations} "
        f"params={n_params} bits={args.bits} maps={n_maps} device={device}"
    )

    optimizer = torch.optim.AdamW(
        model.parameters(),
        lr=args.lr,
        weight_decay=args.weight_decay,
    )
    rng = torch.Generator(device="cpu")
    rng.manual_seed(args.seed)

    phase1_steps = int(round(args.steps * 0.4))
    phase2_steps = args.steps - phase1_steps
    total_start = time.perf_counter()

    # Phase 1 + Phase 2: full-precision training
    for step in range(args.steps):
        in_phase1 = step < phase1_steps
        if in_phase1:
            lr = args.lr
        else:
            lr = _cosine_lr(args.lr, args.lr * 0.1, step - phase1_steps, phase2_steps)
        for pg in optimizer.param_groups:
            pg["lr"] = lr

        idx = torch.randint(0, n_maps, (args.batch_size,), generator=rng)
        mb = maps[idx].to(device=device, dtype=torch.long)
        tb = target_maps[idx].to(device=device, dtype=torch.long)

        optimizer.zero_grad(set_to_none=True)
        rgb = model(mb)
        logits = segnet(rgb)

        ce = F.cross_entropy(logits, tb)
        if in_phase1:
            loss = ce + args.l1_reg * _l1_penalty(model)
            phase_name = "p1_ce"
        else:
            margin = _bounded_margin_loss(logits, tb, margin=1.0, cap=6.0)
            loss = margin + 0.05 * ce + args.l1_reg * _l1_penalty(model)
            phase_name = "p2_margin"

        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=2.0)
        optimizer.step()

        if args.log_every > 0 and ((step + 1) % args.log_every == 0 or step == 0 or step + 1 == args.steps):
            with torch.no_grad():
                err_rate = float((logits.argmax(dim=1) != tb).float().mean().item())
            print(
                f"[{phase_name}] step {step+1:4d}/{args.steps} lr={lr:.2e} "
                f"loss={loss.item():.4f} ce={ce.item():.4f} err={err_rate:.5f}"
            )

    # Phase 3: QAT with fake symmetric weight quantization + bilinear_roundtrip_ste
    qat_base_lr = args.lr * 0.25
    qat_min_lr = args.lr * 0.02
    for qstep in range(args.qat_steps):
        lr = _cosine_lr(qat_base_lr, qat_min_lr, qstep, args.qat_steps)
        for pg in optimizer.param_groups:
            pg["lr"] = lr

        idx = torch.randint(0, n_maps, (args.batch_size,), generator=rng)
        mb = maps[idx].to(device=device, dtype=torch.long)
        tb = target_maps[idx].to(device=device, dtype=torch.long)

        optimizer.zero_grad(set_to_none=True)
        rgb = model.forward_quantized(mb, bits=args.bits)
        rgb_dith = bilinear_roundtrip_ste(rgb)
        logits = segnet(rgb_dith)

        ce = F.cross_entropy(logits, tb)
        margin = _bounded_margin_loss(logits, tb, margin=1.0, cap=6.0)
        loss = margin + 0.05 * ce + args.l1_reg * _l1_penalty(model)

        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), max_norm=2.0)
        optimizer.step()

        if args.log_every > 0 and ((qstep + 1) % args.log_every == 0 or qstep == 0 or qstep + 1 == args.qat_steps):
            with torch.no_grad():
                err_rate = float((logits.argmax(dim=1) != tb).float().mean().item())
            print(
                f"[p3_qat] step {qstep+1:4d}/{args.qat_steps} lr={lr:.2e} "
                f"loss={loss.item():.4f} ce={ce.item():.4f} err={err_rate:.5f}"
            )

    # Pack, reload, and evaluate ALL maps through real dither_to_raw -> SegNet
    model.eval()
    eval_start = time.perf_counter()
    blob, stats = evaluate_packed(
        model,
        segnet,
        maps,
        bits=args.bits,
        device=device,
        batch_size=args.eval_batch_size,
    )
    eval_sec = time.perf_counter() - eval_start
    total_sec = time.perf_counter() - total_start

    weights_path = args.out_dir / "renderer_weights.bin"
    weights_path.write_bytes(blob)

    ckpt_path = args.out_dir / "renderer_ckpt.pt"
    torch.save(
        {
            "width": args.width,
            "dilations": dilations,
            "bits": args.bits,
            "params": n_params,
            "weight_bytes": len(blob),
            "state_dict": {k: v.detach().cpu() for k, v in model.state_dict().items()},
            "args": {k: str(v) if isinstance(v, Path) else v for k, v in vars(args).items()},
        },
        str(ckpt_path),
    )

    meta = {
        "width": args.width,
        "dilations": list(dilations),
        "bits": args.bits,
        "params": n_params,
        "weight_bytes": len(blob),
        "steps": args.steps,
        "phase1_steps": phase1_steps,
        "phase2_steps": phase2_steps,
        "qat_steps": args.qat_steps,
        "batch_size": args.batch_size,
        "lr": args.lr,
        "weight_decay": args.weight_decay,
        "l1_reg": args.l1_reg,
        "seed": args.seed,
        "init_weights": str(args.init_weights) if args.init_weights is not None else None,
        "eval_sec": round(eval_sec, 3),
        "total_sec": round(total_sec, 3),
        **stats,
    }
    meta_path = args.out_dir / "renderer_meta.json"
    meta_path.write_text(json.dumps(meta, indent=2) + "\n")

    if args.save_odd_rgb is not None:
        _save_odd_rgb(blob, maps, args.save_odd_rgb, device=device, batch_size=args.eval_batch_size)
        print(f"Saved odd RGB predictions to {args.save_odd_rgb}")

    print(
        f"DONE: weight_bytes={len(blob)} segnet_dist={stats['segnet_dist']:.6f} "
        f"total_errors={stats['total_errors']} mean_err/map={stats['mean_errors_per_map']:.2f} "
        f"max_err/map={stats['max_errors_per_map']} (eval={eval_sec:.2f}s, total={total_sec:.2f}s)"
    )


if __name__ == "__main__":
    main()
