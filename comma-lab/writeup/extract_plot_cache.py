#!/usr/bin/env python3
"""Extract compact real-data diagnostics and optional frame crops for writeup figures.

Zero hardcoded machine-local paths: repo paths resolve via __file__, external data
paths are supplied through CLI flags.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

WRITEUP_DIR = Path(__file__).resolve().parent
LAB_DIR = WRITEUP_DIR.parent
CODEC_PKG_DIR = LAB_DIR / "submissions" / "semantic_v1"
RESULTS_DIR = LAB_DIR / "results"


def _round_list(arr: np.ndarray, sig: int = 5) -> list[float]:
    out: list[float] = []
    for x in arr.tolist():
        if x == 0.0:
            out.append(0.0)
        else:
            out.append(float(f"{x:.{sig}g}"))
    return out


def _round_fixed(arr: np.ndarray, decimals: int = 4) -> list[float]:
    return [round(float(x), decimals) for x in arr.tolist()]


def _compute_bit_cost_stats(bit_cost: np.ndarray, maps: np.ndarray) -> tuple[dict[str, Any], list[float], list[float]]:
    n_frames, h, w = bit_cost.shape
    total_pixels = int(n_frames * h * w)

    bytes_per_frame = np.empty(n_frames, dtype=np.float64)
    bits_per_row = np.zeros(h, dtype=np.float64)
    total_bits = 0.0
    pixels_gt_1 = 0
    bits_gt_1 = 0.0
    pixels_gt_3 = 0
    bits_gt_3 = 0.0
    boundary_pixels = 0
    boundary_bits = 0.0
    max_bc = 0.0

    # Fine fixed histogram for accurate Lorenz/CDF without sorting 118M floats in RAM.
    hist_max = 32.0
    n_bins = 3200
    bin_w = hist_max / n_bins
    hist_counts = np.zeros(n_bins + 1, dtype=np.int64)
    hist_bits = np.zeros(n_bins + 1, dtype=np.float64)

    for i in range(n_frames):
        bc = np.asarray(bit_cost[i], dtype=np.float32)
        m = np.asarray(maps[i], dtype=np.uint8)
        f_sum = float(bc.sum(dtype=np.float64))
        bytes_per_frame[i] = f_sum / 8.0
        total_bits += f_sum
        bits_per_row += bc.sum(axis=1, dtype=np.float64)
        f_max = float(bc.max())
        if f_max > max_bc:
            max_bc = f_max

        gt1 = bc > 1.0
        pixels_gt_1 += int(gt1.sum())
        bits_gt_1 += float(bc[gt1].sum(dtype=np.float64))

        gt3 = bc > 3.0
        pixels_gt_3 += int(gt3.sum())
        bits_gt_3 += float(bc[gt3].sum(dtype=np.float64))

        # 4-neighbor boundary (both sides), matching E02 definition.
        bnd = np.zeros((h, w), dtype=bool)
        diff_h = m[:, :-1] != m[:, 1:]
        bnd[:, :-1] |= diff_h
        bnd[:, 1:] |= diff_h
        diff_v = m[:-1, :] != m[1:, :]
        bnd[:-1, :] |= diff_v
        bnd[1:, :] |= diff_v
        boundary_pixels += int(bnd.sum())
        boundary_bits += float(bc[bnd].sum(dtype=np.float64))

        idx = np.clip((bc / bin_w).astype(np.int64), 0, n_bins)
        hist_counts += np.bincount(idx.ravel(), minlength=n_bins + 1)
        hist_bits += np.bincount(idx.ravel(), weights=bc.ravel().astype(np.float64), minlength=n_bins + 1)

    total_bytes_est = total_bits / 8.0
    cum_px = np.cumsum(hist_counts)
    cum_bits = np.cumsum(hist_bits)

    # Build ~200 Lorenz curve points sorted from LOWEST to HIGHEST bit cost.
    # Also include exact tail zoomed points for top 5% of pixels.
    px_frac_full = cum_px / float(total_pixels)
    bit_frac_full = cum_bits / max(total_bits, 1e-12)
    thresholds_full = np.concatenate([(np.arange(n_bins) + 1) * bin_w, [max_bc]])

    targets = np.unique(
        np.concatenate([
            np.linspace(0.0, 0.95, 60),
            np.linspace(0.95, 0.995, 60),
            np.linspace(0.995, 1.0, 80),
        ])
    )
    lorenz_points: list[list[float]] = [[0.0, 0.0, 0.0]]
    p99_bit_cost = 0.0
    for q in targets[1:]:
        j = int(np.searchsorted(px_frac_full, q, side="left"))
        j = min(j, n_bins)
        lorenz_points.append([
            round(float(px_frac_full[j]), 6),
            round(float(bit_frac_full[j]), 6),
            round(float(thresholds_full[j]), 3),
        ])
    j99 = min(int(np.searchsorted(px_frac_full, 0.99, side="left")), n_bins)
    p99_bit_cost = float(thresholds_full[j99])

    stats = {
        "total_pixels": total_pixels,
        "total_bits": round(total_bits, 2),
        "total_bytes_est": round(total_bytes_est, 3),
        "mean_bytes_per_frame": round(float(bytes_per_frame.mean()), 3),
        "max_bytes_per_frame": round(float(bytes_per_frame.max()), 3),
        "max_bytes_frame_idx": int(bytes_per_frame.argmax()),
        "min_bytes_per_frame": round(float(bytes_per_frame.min()), 3),
        "min_bytes_frame_idx": int(bytes_per_frame.argmin()),
        "pixels_gt_1bit": pixels_gt_1,
        "pct_gt_1bit": round(100.0 * pixels_gt_1 / total_pixels, 4),
        "bits_gt_1bit": round(bits_gt_1, 2),
        "bits_gt_1bit_pct": round(100.0 * bits_gt_1 / total_bits, 4),
        "pixels_gt_3bit": pixels_gt_3,
        "pct_gt_3bit": round(100.0 * pixels_gt_3 / total_pixels, 4),
        "bits_gt_3bit": round(bits_gt_3, 2),
        "bits_gt_3bit_pct": round(100.0 * bits_gt_3 / total_bits, 4),
        "boundary_pixels": boundary_pixels,
        "boundary_px_pct": round(100.0 * boundary_pixels / total_pixels, 4),
        "boundary_bits": round(boundary_bits, 2),
        "boundary_bits_pct": round(100.0 * boundary_bits / total_bits, 4),
        "max_bit_cost": round(max_bc, 3),
        "p99_bit_cost": round(p99_bit_cost, 3),
        "lorenz_points": lorenz_points,
    }
    return stats, _round_fixed(bytes_per_frame, 2), _round_fixed(bits_per_row, 2)


def _compute_rdo_stats(maps: np.ndarray, rdo_maps: np.ndarray, pre_errors: np.ndarray) -> tuple[dict[str, Any], int]:
    diff = np.asarray(rdo_maps) != np.asarray(maps)
    per_frame = diff.sum(axis=(1, 2))
    total_flips = int(per_frame.sum())
    horizon_flips = int(diff[:, 120:240, :].sum())
    top_idx = np.argsort(-per_frame)

    # Pick representative frame: high RDO edits, rich road/vehicle diversity (class 3 >= 3000),
    # and near-typical renderer error so it illustrates both codec quality and edits clearly.
    rep_frame = int(top_idx[0])
    for cand in top_idx[:30]:
        c = int(cand)
        cls3 = int((maps[c] == 3).sum())
        cls1 = int((maps[c] == 1).sum())
        if cls3 >= 3000 and cls1 >= 800 and 150 <= int(pre_errors[c]) <= 320:
            rep_frame = c
            break

    stats = {
        "total_changed_pixels": total_flips,
        "flips_per_frame_min": int(per_frame.min()),
        "flips_per_frame_median": float(np.median(per_frame)),
        "flips_per_frame_mean": round(float(per_frame.mean()), 3),
        "flips_per_frame_max": int(per_frame.max()),
        "flips_per_frame_max_idx": int(per_frame.argmax()),
        "horizon_y0": 120,
        "horizon_y1": 240,
        "horizon_flips": horizon_flips,
        "horizon_frac": round(horizon_flips / max(total_flips, 1), 6),
        "top_edit_frames": [[int(i), int(per_frame[i])] for i in top_idx[:10]],
        "rep_frame": rep_frame,
        "rep_frame_edits": int(per_frame[rep_frame]),
    }
    return stats, rep_frame


def _read_video_odd_frames(video_path: Path, frame_indices: list[int]) -> dict[int, np.ndarray]:
    """Read selected odd RGB frames (2*pair_idx + 1) from 0.mkv using PyAV."""
    import av

    wanted_raw = {2 * i + 1: i for i in frame_indices}
    max_raw = max(wanted_raw.keys())
    out: dict[int, np.ndarray] = {}
    with av.open(str(video_path)) as container:
        for raw_idx, frame in enumerate(container.decode(video=0)):
            if raw_idx in wanted_raw:
                out[wanted_raw[raw_idx]] = frame.to_ndarray(format="rgb24")
                if len(out) == len(wanted_raw):
                    break
            if raw_idx >= max_raw:
                break
    return out


def _decode_frame_nvdec(frame, yuv420_to_rgb, target_hw: tuple[int, int] = (874, 1164)):
    """Decode a PyAV YUV420 frame to uint8 (H, W, 3) RGB matching upstream inflate.py."""
    import torch
    import torch.nn.functional as F

    t = yuv420_to_rgb(frame)
    h, w, _ = t.shape
    target_h, target_w = target_hw
    if h != target_h or w != target_w:
        x = t.permute(2, 0, 1).unsqueeze(0).float()
        x = F.interpolate(x, size=(target_h, target_w), mode="bicubic", align_corners=False)
        t = x.clamp(0, 255).squeeze(0).permute(1, 2, 0).round().to(torch.uint8)
    return t


def _read_video_raw_frames_nvdec(
    video_path: Path,
    raw_indices: set[int],
    yuv420_to_rgb,
    target_hw: tuple[int, int] = (874, 1164),
) -> dict[int, np.ndarray]:
    """Read selected raw 0-indexed frames using NVDEC-matched yuv420_to_rgb + bicubic resize."""
    import av

    max_raw = max(raw_indices)
    out: dict[int, np.ndarray] = {}
    with av.open(str(video_path)) as container:
        for raw_idx, frame in enumerate(container.decode(video=0)):
            if raw_idx in raw_indices:
                out[raw_idx] = _decode_frame_nvdec(frame, yuv420_to_rgb, target_hw).numpy()
                if len(out) == len(raw_indices):
                    break
            if raw_idx >= max_raw:
                break
    return out


def _save_indexed_map_png(arr: np.ndarray, path: Path) -> None:
    """Save uint8 class map (0..4) as palette PNG preserving exact pixel class indices."""
    palette = [
        44, 62, 80,     # 0: road/background (dark slate)
        231, 76, 60,    # 1: lane/marking (crimson)
        46, 204, 113,   # 2: undrivable/edge (emerald)
        52, 152, 219,   # 3: movable/vehicle (blue)
        155, 89, 182,   # 4: my car/hood (violet)
    ] + [0] * (256 * 3 - 15)
    img = Image.fromarray(np.asarray(arr, dtype=np.uint8), mode="P")
    img.putpalette(palette)
    img.save(path)


def _eval_hevc_zip(
    hevc_zip: Path,
    pose_gt_t,
    maps_gt_np: np.ndarray,
    distortion_net,
    yuv420_to_rgb,
    device,
    batch_size: int = 16,
    capture_pairs: set[int] | None = None,
) -> dict[str, Any]:
    """Decode HEVC archive.zip with upstream inflate.py parity and score per pair."""
    import av
    import torch
    import torch.nn.functional as F

    n_pairs = int(maps_gt_np.shape[0])
    pose_mse = np.empty(n_pairs, dtype=np.float64)
    seg_err_vs_gt = np.empty(n_pairs, dtype=np.int64)
    captured: dict[int, dict[str, np.ndarray]] = {}
    cap_set = capture_pairs or set()

    with tempfile.TemporaryDirectory(prefix="hevc_eval_") as tmp_dir:
        with zipfile.ZipFile(hevc_zip, "r") as zf:
            members = [n for n in zf.namelist() if not n.endswith("/")]
            if "0.mkv" in members:
                vid_name = "0.mkv"
            else:
                vids = [n for n in members if Path(n).suffix.lower() in (".mkv", ".hevc", ".mp4")]
                if not vids:
                    raise ValueError(f"No video stream found inside {hevc_zip}: {members}")
                vid_name = vids[0]
            vid_path = Path(zf.extract(vid_name, path=tmp_dir))

        fmt = "hevc" if vid_path.suffix.lower() == ".hevc" else None
        pair_buf = []
        pair_indices: list[int] = []
        seq_buf = []
        pair_idx = 0

        def _flush() -> None:
            nonlocal pair_buf, pair_indices
            if not pair_buf:
                return
            batch_u8 = torch.stack(pair_buf, dim=0)  # (B, 2, 874, 1164, 3)
            b_idx = pair_indices
            start_i, end_i = b_idx[0], b_idx[-1] + 1
            pair_f = batch_u8.to(device=device, dtype=torch.float32).permute(0, 1, 4, 2, 3)
            with torch.inference_mode():
                posenet_in = distortion_net.posenet.preprocess_input(pair_f)
                pose_pred = distortion_net.posenet(posenet_in)["pose"][..., :6]
                mse_b = (pose_pred - pose_gt_t[start_i:end_i]).pow(2).mean(dim=1)
                pose_mse[start_i:end_i] = mse_b.cpu().numpy().astype(np.float64)

                seg_in = distortion_net.segnet.preprocess_input(pair_f)
                pred_cls = distortion_net.segnet(seg_in).argmax(dim=1).cpu().numpy().astype(np.uint8)
                seg_err_vs_gt[start_i:end_i] = (pred_cls != maps_gt_np[start_i:end_i]).sum(axis=(1, 2))

                for local_j, pi in enumerate(b_idx):
                    if pi in cap_set:
                        even_384 = F.interpolate(pair_f[local_j:local_j + 1, 0], size=(384, 512), mode="bilinear")[0]
                        odd_384 = F.interpolate(pair_f[local_j:local_j + 1, 1], size=(384, 512), mode="bilinear")[0]
                        captured[pi] = {
                            "even_rgb": torch.clamp(torch.round(even_384), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy(),
                            "odd_rgb": torch.clamp(torch.round(odd_384), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy(),
                            "pred_map": pred_cls[local_j],
                        }
            pair_buf = []
            pair_indices = []

        with av.open(str(vid_path), format=fmt) as container:
            stream = container.streams.video[0]
            for frame in container.decode(stream):
                rgb = _decode_frame_nvdec(frame, yuv420_to_rgb, (874, 1164))
                seq_buf.append(rgb)
                if len(seq_buf) == 2:
                    if pair_idx >= n_pairs:
                        break
                    pair_buf.append(torch.stack(seq_buf, dim=0))
                    pair_indices.append(pair_idx)
                    seq_buf = []
                    pair_idx += 1
                    if len(pair_buf) == batch_size:
                        _flush()
        _flush()

    if pair_idx != n_pairs:
        raise RuntimeError(f"Expected {n_pairs} pairs from {hevc_zip}, decoded {pair_idx}")

    return {
        "archive_bytes": int(hevc_zip.stat().st_size),
        "pose_mse": pose_mse,
        "seg_err_vs_gt": seg_err_vs_gt,
        "captured": captured,
    }


def _unpack_archive(archive_zip: Path, unpack_sections, decode_maps, load_renderer_weights, load_even_weights, unpack_pose_codes, device):
    with zipfile.ZipFile(archive_zip, "r") as zf:
        names = zf.namelist()
        payload_name = "payload.bin" if "payload.bin" in names else names[0]
        payload = zf.read(payload_name)
    sections = unpack_sections(payload)
    maps = np.ascontiguousarray(decode_maps(sections["maps"]))
    renderer = load_renderer_weights(sections["renderer"], device=device).eval().requires_grad_(False)
    even_gen = load_even_weights(sections["even_weights"], device=device).eval().requires_grad_(False)
    pose_codes = unpack_pose_codes(sections["pose_codes"])
    return maps, renderer, even_gen, pose_codes


def _eval_archive_per_pair(
    archive_zip: Path,
    pose_gt_t,
    maps_gt_np: np.ndarray | None,
    rdo_maps_np: np.ndarray | None,
    distortion_net,
    codec_fns: dict[str, Any],
    device,
    batch_size: int = 16,
    capture_frames: set[int] | None = None,
    compute_seg: bool = False,
    compute_dither: bool = False,
) -> dict[str, Any]:
    import torch
    import torch.nn.functional as F

    maps_dec, renderer, even_gen, pose_codes = _unpack_archive(
        archive_zip,
        codec_fns["unpack_sections"],
        codec_fns["decode_maps"],
        codec_fns["load_renderer_weights"],
        codec_fns["load_even_weights"],
        codec_fns["unpack_pose_codes"],
        device,
    )
    n_pairs = int(maps_dec.shape[0])
    pose_mse = np.empty(n_pairs, dtype=np.float64)
    seg_err_vs_gt = np.empty(n_pairs, dtype=np.int64) if (compute_seg and maps_gt_np is not None) else None
    seg_err_vs_rdo = np.empty(n_pairs, dtype=np.int64) if (compute_seg and rdo_maps_np is not None) else None
    captured: dict[int, dict[str, np.ndarray]] = {}

    dither_sample_set = set(np.linspace(0, n_pairs - 1, 16, dtype=int).tolist())
    if capture_frames:
        dither_sample_set.update(capture_frames)
    rt_errs: list[np.ndarray] = []
    naive_errs: list[np.ndarray] = []

    dither_to_raw = codec_fns["dither_to_raw"]

    with torch.inference_mode():
        for start in range(0, n_pairs, batch_size):
            end = min(n_pairs, start + batch_size)
            m_t = torch.from_numpy(maps_dec[start:end]).to(device=device, dtype=torch.long)
            c_t = torch.from_numpy(pose_codes[start:end]).to(device=device, dtype=torch.float32)

            odd_384 = renderer(m_t)
            even_384 = even_gen(odd_384, c_t)

            odd_raw = dither_to_raw(odd_384)    # (B, 3, 874, 1164) uint8
            even_raw = dither_to_raw(even_384)  # (B, 3, 874, 1164) uint8

            pair_f = torch.stack([even_raw, odd_raw], dim=1).float()  # (B, 2, 3, 874, 1164)
            posenet_in = distortion_net.posenet.preprocess_input(pair_f)
            pose_pred = distortion_net.posenet(posenet_in)["pose"][..., :6]
            mse_b = (pose_pred - pose_gt_t[start:end]).pow(2).mean(dim=1)
            pose_mse[start:end] = mse_b.cpu().numpy().astype(np.float64)

            if compute_seg:
                seg_in = distortion_net.segnet.preprocess_input(pair_f)
                pred_cls = distortion_net.segnet(seg_in).argmax(dim=1).cpu().numpy().astype(np.uint8)
                if seg_err_vs_gt is not None and maps_gt_np is not None:
                    seg_err_vs_gt[start:end] = (pred_cls != maps_gt_np[start:end]).sum(axis=(1, 2))
                if seg_err_vs_rdo is not None and rdo_maps_np is not None:
                    seg_err_vs_rdo[start:end] = (pred_cls != rdo_maps_np[start:end]).sum(axis=(1, 2))

            if capture_frames:
                for local_j, pair_i in enumerate(range(start, end)):
                    if pair_i in capture_frames:
                        synth_u8 = torch.clamp(torch.round(odd_384[local_j]), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy()
                        dither_rt = F.interpolate(odd_raw[local_j:local_j + 1].float(), size=(384, 512), mode="bilinear")[0]
                        dither_rt_u8 = torch.clamp(torch.round(dither_rt), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy()
                        even_rt = F.interpolate(even_raw[local_j:local_j + 1].float(), size=(384, 512), mode="bilinear")[0]
                        even_rt_u8 = torch.clamp(torch.round(even_rt), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy()
                        item: dict[str, np.ndarray] = {
                            "synth_rgb": synth_u8,
                            "dither_rt_rgb": dither_rt_u8,
                            "even_rt_rgb": even_rt_u8,
                        }
                        if compute_seg:
                            item["pred_map"] = pred_cls[local_j]
                        captured[pair_i] = item

            if compute_dither:
                for local_j, pair_i in enumerate(range(start, end)):
                    if pair_i in dither_sample_set:
                        tgt = odd_384[local_j:local_j + 1]
                        rt = F.interpolate(odd_raw[local_j:local_j + 1].float(), size=(384, 512), mode="bilinear")
                        naive_u8 = torch.clamp(torch.round(tgt), 0, 255)
                        rt_errs.append((rt - tgt).abs().cpu().numpy().ravel())
                        naive_errs.append((naive_u8 - tgt).abs().cpu().numpy().ravel())

    dither_stats = None
    if compute_dither and rt_errs:
        ae_rt = np.concatenate(rt_errs)
        ae_nv = np.concatenate(naive_errs)
        dither_stats = {
            "n_frames_sampled": len(rt_errs),
            "disjoint_2x2_rt": {
                "mean_abs": round(float(ae_rt.mean()), 5),
                "p50": round(float(np.percentile(ae_rt, 50)), 5),
                "p95": round(float(np.percentile(ae_rt, 95)), 5),
                "p99": round(float(np.percentile(ae_rt, 99)), 5),
                "max_abs": round(float(ae_rt.max()), 5),
                "mse": round(float(np.mean(ae_rt ** 2)), 6),
            },
            "naive_uint8_round": {
                "mean_abs": round(float(ae_nv.mean()), 5),
                "p50": round(float(np.percentile(ae_nv, 50)), 5),
                "p95": round(float(np.percentile(ae_nv, 95)), 5),
                "p99": round(float(np.percentile(ae_nv, 99)), 5),
                "max_abs": round(float(ae_nv.max()), 5),
                "mse": round(float(np.mean(ae_nv ** 2)), 6),
            },
        }

    return {
        "pose_mse": pose_mse,
        "seg_err_vs_gt": seg_err_vs_gt,
        "seg_err_vs_rdo": seg_err_vs_rdo,
        "captured": captured,
        "dither_stats": dither_stats,
    }


def _summarize_pose(arr: np.ndarray) -> dict[str, Any]:
    total = float(arr.sum())
    order = np.argsort(-arr)
    sorted_vals = arr[order]
    cum = np.cumsum(sorted_vals) / max(total, 1e-12)
    return {
        "mean": round(float(arr.mean()), 8),
        "p50": round(float(np.percentile(arr, 50)), 8),
        "p90": round(float(np.percentile(arr, 90)), 8),
        "p99": round(float(np.percentile(arr, 99)), 8),
        "max": round(float(arr.max()), 8),
        "argmax": int(order[0]),
        "top_1_share": round(float(cum[0]), 6),
        "top_5_share": round(float(cum[4]), 6),
        "top_10_share": round(float(cum[9]), 6),
        "top_50_share": round(float(cum[49]), 6),
        "top_10_pairs": [[int(order[k]), round(float(sorted_vals[k]), 6)] for k in range(10)],
    }


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--upstream-repo", type=Path, default=None, help="Path to upstream challenge checkout")
    p.add_argument("--maps-dir", type=Path, required=True, help="Dir containing maps.npy and pose.npy")
    p.add_argument("--runs-dir", type=Path, required=True, help="Dir containing map_bench, rdo_w32, semantic_v1..v3")
    p.add_argument("--hevc-zip", type=Path, default=None, help="Optional HEVC archive.zip for three-way comparison")
    p.add_argument("--out-json", type=Path, default=WRITEUP_DIR / "data" / "plot_cache.json")
    p.add_argument("--out-frames-dir", type=Path, default=None, help="Optional dir for raster frame caches")
    p.add_argument("--batch-size", type=int, default=16)
    p.add_argument("--device", type=str, default=None)
    return p.parse_args()


def main() -> None:
    args = parse_args()

    maps = np.load(args.maps_dir / "maps.npy", mmap_mode="r")
    pose_gt = np.load(args.maps_dir / "pose.npy").astype(np.float32)
    rdo_maps = np.load(args.runs_dir / "rdo_w32" / "rdo_maps.npy", mmap_mode="r")
    bit_cost = np.load(args.runs_dir / "map_bench" / "bit_cost_map.npy", mmap_mode="r")

    w32_meta = json.loads((RESULTS_DIR / "semantic_v1_renderer_w32.json").read_text())
    seg_err_pre_arr = np.asarray(w32_meta["errors_per_map"], dtype=np.int64)
    worst_pre_frame = int(seg_err_pre_arr.argmax())

    print("[cache] Computing bit-cost map statistics & Lorenz curve...", flush=True)
    bit_cost_cdf, map_bytes_per_frame, map_bits_per_row = _compute_bit_cost_stats(bit_cost, maps)
    print(
        f"[cache]   total_bytes_est={bit_cost_cdf['total_bytes_est']}, "
        f"bnd_px={bit_cost_cdf['boundary_px_pct']}%, bnd_bits={bit_cost_cdf['boundary_bits_pct']}%, "
        f">1b={bit_cost_cdf['bits_gt_1bit_pct']}%, >3b={bit_cost_cdf['bits_gt_3bit_pct']}%",
        flush=True,
    )

    print("[cache] Computing RDO edit statistics...", flush=True)
    rdo_edit_stats, rep_frame = _compute_rdo_stats(maps, rdo_maps, seg_err_pre_arr)
    print(
        f"[cache]   unique_flips={rdo_edit_stats['total_changed_pixels']}, "
        f"horizon={rdo_edit_stats['horizon_frac']:.4%}, rep_frame={rep_frame}",
        flush=True,
    )

    # Set up deterministic torch evaluation.
    import torch
    import torch.nn.functional as F

    torch.backends.cuda.matmul.allow_tf32 = False
    torch.backends.cudnn.allow_tf32 = False
    torch.backends.cudnn.deterministic = True
    torch.backends.cudnn.benchmark = False

    if args.device is not None:
        device = torch.device(args.device)
    else:
        device = torch.device("cuda:0" if torch.cuda.is_available() else "cpu")

    if args.upstream_repo is None:
        raise ValueError("--upstream-repo is required for GPU PoseNet/SegNet extraction")

    sys.path.insert(0, str(args.upstream_repo.resolve()))
    sys.path.insert(0, str(CODEC_PKG_DIR.resolve()))

    from modules import DistortionNet, posenet_sd_path, segnet_sd_path
    from frame_utils import yuv420_to_rgb
    from codec.archive import unpack_sections
    from codec.dither import dither_to_raw
    from codec.even_frames import load_even_weights, unpack_pose_codes
    from codec.map_coder import decode as decode_maps
    from codec.renderer import load_weights as load_renderer_weights

    codec_fns = {
        "unpack_sections": unpack_sections,
        "decode_maps": decode_maps,
        "load_renderer_weights": load_renderer_weights,
        "load_even_weights": load_even_weights,
        "unpack_pose_codes": unpack_pose_codes,
        "dither_to_raw": dither_to_raw,
    }

    print(f"[cache] Loading DistortionNet on {device}...", flush=True)
    distortion_net = DistortionNet().eval().to(device)
    distortion_net.load_state_dicts(posenet_sd_path, segnet_sd_path, device)
    pose_gt_t = torch.from_numpy(pose_gt).to(device)

    maps_gt_mem = np.asarray(maps, dtype=np.uint8)
    rdo_maps_mem = np.asarray(rdo_maps, dtype=np.uint8)
    capture_set = {rep_frame, worst_pre_frame}

    results: dict[str, dict[str, Any]] = {}
    for run_name in ("semantic_v2", "semantic_v2_rdo", "semantic_v3"):
        arch = args.runs_dir / run_name / "archive.zip"
        print(f"[cache] Evaluating {run_name} from {arch.name}...", flush=True)
        is_win = run_name == "semantic_v2_rdo"
        res = _eval_archive_per_pair(
            arch,
            pose_gt_t=pose_gt_t,
            maps_gt_np=maps_gt_mem if is_win else None,
            rdo_maps_np=rdo_maps_mem if is_win else None,
            distortion_net=distortion_net,
            codec_fns=codec_fns,
            device=device,
            batch_size=args.batch_size,
            capture_frames=capture_set if is_win else None,
            compute_seg=is_win,
            compute_dither=is_win,
        )
        results[run_name] = res
        p_sum = _summarize_pose(res["pose_mse"])
        print(
            f"[cache]   {run_name}: pose_mean={p_sum['mean']:.8f}, p50={p_sum['p50']:.6f}, "
            f"p90={p_sum['p90']:.6f}, p99={p_sum['p99']:.6f}, max={p_sum['max']:.6f} (@{p_sum['argmax']}), "
            f"top1={p_sum['top_1_share']:.4%}, top10={p_sum['top_10_share']:.4%}, top50={p_sum['top_50_share']:.4%}",
            flush=True,
        )

    win_res = results["semantic_v2_rdo"]
    seg_post_gt = win_res["seg_err_vs_gt"]
    seg_post_rdo = win_res["seg_err_vs_rdo"]
    worst_post_frame = int(seg_post_gt.argmax())
    print(
        f"[cache]   w32 post-RDO seg errors: vs_gt={int(seg_post_gt.sum())} (max {int(seg_post_gt.max())} @{worst_post_frame}), "
        f"vs_rdo={int(seg_post_rdo.sum())}",
        flush=True,
    )

    # Ensure frames dir captures worst_post_frame if it differs from worst_pre_frame.
    worst_frame = worst_post_frame
    if worst_frame not in win_res["captured"]:
        capture_set.add(worst_frame)
        # Re-run tiny single-frame capture not needed if equal; handle just in case.
        if worst_pre_frame in win_res["captured"]:
            worst_frame = worst_pre_frame

    rdo_edit_stats["rep_frame_bit_bytes"] = float(map_bytes_per_frame[rep_frame])
    rdo_edit_stats["rep_frame_seg_err_pre"] = int(seg_err_pre_arr[rep_frame])
    rdo_edit_stats["rep_frame_seg_err_post"] = int(seg_post_gt[rep_frame])
    rdo_edit_stats["worst_frame"] = worst_frame
    rdo_edit_stats["worst_frame_edits"] = int((rdo_maps_mem[worst_frame] != maps_gt_mem[worst_frame]).sum())
    rdo_edit_stats["worst_frame_bit_bytes"] = float(map_bytes_per_frame[worst_frame])
    rdo_edit_stats["worst_frame_seg_err_pre"] = int(seg_err_pre_arr[worst_frame])
    rdo_edit_stats["worst_frame_seg_err_post"] = int(seg_post_gt[worst_frame])

    # Cross-check against recorded results JSONs.
    recorded_checks = {}
    for run_name, rjson in [
        ("semantic_v2", RESULTS_DIR / "semantic_v2_eval.json"),
        ("semantic_v2_rdo", RESULTS_DIR / "semantic_v2_rdo_eval.json"),
        ("semantic_v3", RESULTS_DIR / "semantic_v3_eval.json"),
    ]:
        rec = json.loads(rjson.read_text())
        live_mean = float(results[run_name]["pose_mse"].mean())
        recorded_checks[run_name] = {
            "recorded_pose_mse": rec["posenet_distortion"],
            "live_pose_mse": round(live_mean, 8),
            "abs_diff": round(abs(live_mean - rec["posenet_distortion"]), 8),
        }
        if run_name == "semantic_v2_rdo":
            live_seg = float(seg_post_gt.sum()) / (600 * 384 * 512)
            recorded_checks[run_name]["recorded_seg_dist"] = rec["segnet_distortion"]
            recorded_checks[run_name]["live_seg_dist_vs_gt"] = round(live_seg, 8)
            recorded_checks[run_name]["live_seg_errors_vs_gt"] = int(seg_post_gt.sum())
            recorded_checks[run_name]["live_seg_errors_vs_rdo"] = int(seg_post_rdo.sum())

    # Compute counterfactual scores for zeroing out top-k worst PoseNet pairs on semantic_v2_rdo.
    v2rdo_rec = json.loads((RESULTS_DIR / "semantic_v2_rdo_eval.json").read_text())
    v2rdo_rate = float(v2rdo_rec["archive_bytes"]) / float(v2rdo_rec["original_bytes"])
    v2rdo_seg_live = float(seg_post_gt.sum()) / float(maps_gt_mem.size)
    v2rdo_pose_f64 = win_res["pose_mse"]
    v2rdo_order_desc = np.argsort(-v2rdo_pose_f64)
    counterfactuals = []
    for top_k in (0, 1, 10, 50, int(v2rdo_pose_f64.shape[0])):
        p_mod = v2rdo_pose_f64.copy()
        if top_k > 0:
            p_mod[v2rdo_order_desc[:top_k]] = 0.0
        pm = float(p_mod.mean())
        s_term = 100.0 * v2rdo_seg_live
        p_term = math.sqrt(10.0 * pm)
        r_term = 25.0 * v2rdo_rate
        counterfactuals.append({
            "top_k_zeroed": int(top_k),
            "pose_mse": round(pm, 8),
            "seg_term": round(s_term, 6),
            "pose_term": round(p_term, 6),
            "rate_term": round(r_term, 6),
            "score": round(s_term + p_term + r_term, 6),
        })

    win_pose_sum = _summarize_pose(win_res["pose_mse"])
    worst_pose_pair = int(win_pose_sum["argmax"])

    # Ensure v2_rdo captured dict also holds the worst PoseNet pair (even + odd).
    if worst_pose_pair not in win_res["captured"]:
        maps_dec_w, renderer_w, even_gen_w, pose_codes_w = _unpack_archive(
            args.runs_dir / "semantic_v2_rdo" / "archive.zip",
            codec_fns["unpack_sections"],
            codec_fns["decode_maps"],
            codec_fns["load_renderer_weights"],
            codec_fns["load_even_weights"],
            codec_fns["unpack_pose_codes"],
            device,
        )
        dither_to_raw = codec_fns["dither_to_raw"]
        with torch.inference_mode():
            m_t = torch.from_numpy(maps_dec_w[worst_pose_pair:worst_pose_pair + 1]).to(device=device, dtype=torch.long)
            c_t = torch.from_numpy(pose_codes_w[worst_pose_pair:worst_pose_pair + 1]).to(device=device, dtype=torch.float32)
            odd_384 = renderer_w(m_t)
            even_384 = even_gen_w(odd_384, c_t)
            odd_raw = dither_to_raw(odd_384)
            even_raw = dither_to_raw(even_384)
            pair_f = torch.stack([even_raw, odd_raw], dim=1).float()
            seg_in = distortion_net.segnet.preprocess_input(pair_f)
            pred_cls_p = distortion_net.segnet(seg_in).argmax(dim=1).cpu().numpy().astype(np.uint8)[0]
            odd_rt = F.interpolate(odd_raw.float(), size=(384, 512), mode="bilinear")[0]
            even_rt = F.interpolate(even_raw.float(), size=(384, 512), mode="bilinear")[0]
            win_res["captured"][worst_pose_pair] = {
                "dither_rt_rgb": torch.clamp(torch.round(odd_rt), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy(),
                "even_rt_rgb": torch.clamp(torch.round(even_rt), 0, 255).to(torch.uint8).permute(1, 2, 0).cpu().numpy(),
                "pred_map": pred_cls_p,
            }

    three_way_stats: dict[str, Any] | None = None
    hevc_res: dict[str, Any] | None = None
    if args.hevc_zip is not None:
        tw_pairs = {rep_frame, worst_frame, worst_pose_pair}
        print(f"[cache] Evaluating HEVC archive {args.hevc_zip.name} for pairs {sorted(tw_pairs)}...", flush=True)
        hevc_res = _eval_hevc_zip(
            args.hevc_zip,
            pose_gt_t=pose_gt_t,
            maps_gt_np=maps_gt_mem,
            distortion_net=distortion_net,
            yuv420_to_rgb=yuv420_to_rgb,
            device=device,
            batch_size=args.batch_size,
            capture_pairs=tw_pairs,
        )
        hevc_pose_mean = float(hevc_res["pose_mse"].mean())
        hevc_seg_total = int(hevc_res["seg_err_vs_gt"].sum())
        hevc_seg_mean = float(hevc_seg_total) / float(maps_gt_mem.size)
        hevc_check: dict[str, Any] = {
            "archive_bytes": hevc_res["archive_bytes"],
            "live_pose_mse": round(hevc_pose_mean, 8),
            "live_seg_dist": round(hevc_seg_mean, 8),
            "live_seg_errors": hevc_seg_total,
        }
        grid_json = RESULTS_DIR / "grid.json"
        if grid_json.exists():
            grid_rec = json.loads(grid_json.read_text())
            hevc_check["recorded_pose_mse"] = grid_rec["pose"]
            hevc_check["pose_abs_diff"] = round(abs(hevc_pose_mean - grid_rec["pose"]), 8)
            hevc_check["recorded_seg_dist"] = grid_rec["seg"]
            hevc_check["seg_abs_diff"] = round(abs(hevc_seg_mean - grid_rec["seg"]), 8)

        def _pair_stats(pi: int) -> dict[str, Any]:
            return {
                "pair_idx": int(pi),
                "raw_even_idx": int(2 * pi),
                "raw_odd_idx": int(2 * pi + 1),
                "hevc_seg_errors": int(hevc_res["seg_err_vs_gt"][pi]),
                "v2rdo_seg_errors": int(seg_post_gt[pi]),
                "hevc_pose_mse": round(float(hevc_res["pose_mse"][pi]), 6),
                "v2rdo_pose_mse": round(float(win_res["pose_mse"][pi]), 6),
            }

        three_way_stats = {
            "indexing": "0-based pair i uses raw frames (even=2*i, odd=2*i+1); SegNet evaluates odd=2*i+1",
            "hevc_check": hevc_check,
            "rep_frame": _pair_stats(rep_frame),
            "worst_seg_frame": _pair_stats(worst_frame),
            "worst_pose_pair": _pair_stats(worst_pose_pair),
        }
        print(f"[cache] HEVC check: {json.dumps(hevc_check)}", flush=True)
        print(f"[cache] Three-way stats: {json.dumps(three_way_stats)}", flush=True)

    if args.out_frames_dir is not None:
        args.out_frames_dir.mkdir(parents=True, exist_ok=True)
        video_path = args.upstream_repo / "videos" / "0.mkv"
        raw_frames = _read_video_odd_frames(video_path, [rep_frame, worst_frame])
        for prefix, fidx in (("rep", rep_frame), ("worst", worst_frame)):
            if fidx in raw_frames:
                rgb_full = torch.from_numpy(raw_frames[fidx]).permute(2, 0, 1).unsqueeze(0).float()
                rgb_384 = F.interpolate(rgb_full, size=(384, 512), mode="bilinear")[0]
                rgb_u8 = torch.clamp(torch.round(rgb_384), 0, 255).to(torch.uint8).permute(1, 2, 0).numpy()
                Image.fromarray(rgb_u8).save(args.out_frames_dir / f"{prefix}_rgb.png")
            np.save(args.out_frames_dir / f"{prefix}_map.npy", np.asarray(maps_gt_mem[fidx], dtype=np.uint8))
            np.save(args.out_frames_dir / f"{prefix}_rdo_map.npy", np.asarray(rdo_maps_mem[fidx], dtype=np.uint8))
            np.save(args.out_frames_dir / f"{prefix}_bit_cost.npy", np.asarray(bit_cost[fidx], dtype=np.float32))
            cap = win_res["captured"][fidx]
            Image.fromarray(cap["synth_rgb"]).save(args.out_frames_dir / f"{prefix}_synth_rgb.png")
            Image.fromarray(cap["dither_rt_rgb"]).save(args.out_frames_dir / f"{prefix}_dither_rt_rgb.png")
            np.save(args.out_frames_dir / f"{prefix}_pred_map.npy", cap["pred_map"].astype(np.uint8))
            np.save(args.out_frames_dir / f"{prefix}_mismatch.npy", (cap["pred_map"] != maps_gt_mem[fidx]).astype(np.uint8))

        if hevc_res is not None:
            needed_raw = {
                2 * rep_frame + 1,
                2 * worst_frame + 1,
                2 * worst_pose_pair,
                2 * worst_pose_pair + 1,
            }
            orig_nvdec = _read_video_raw_frames_nvdec(video_path, needed_raw, yuv420_to_rgb, (874, 1164))

            def _to_384(arr_hwc: np.ndarray) -> np.ndarray:
                x = torch.from_numpy(arr_hwc).permute(2, 0, 1).unsqueeze(0).float()
                y = F.interpolate(x, size=(384, 512), mode="bilinear")[0]
                return torch.clamp(torch.round(y), 0, 255).to(torch.uint8).permute(1, 2, 0).numpy()

            for pi, save_gt_png in ((rep_frame, True), (worst_frame, False)):
                tag = f"tw_{pi}"
                Image.fromarray(_to_384(orig_nvdec[2 * pi + 1])).save(args.out_frames_dir / f"{tag}_orig_rgb.png")
                Image.fromarray(hevc_res["captured"][pi]["odd_rgb"]).save(args.out_frames_dir / f"{tag}_hevc_rgb.png")
                Image.fromarray(win_res["captured"][pi]["dither_rt_rgb"]).save(args.out_frames_dir / f"{tag}_v2rdo_rgb.png")
                gt_arr = np.asarray(maps_gt_mem[pi], dtype=np.uint8)
                np.save(args.out_frames_dir / f"{tag}_gt_map.npy", gt_arr)
                if save_gt_png:
                    _save_indexed_map_png(gt_arr, args.out_frames_dir / f"{tag}_gt_map.png")
                np.save(args.out_frames_dir / f"{tag}_hevc_pred.npy", hevc_res["captured"][pi]["pred_map"].astype(np.uint8))
                np.save(args.out_frames_dir / f"{tag}_v2rdo_pred.npy", win_res["captured"][pi]["pred_map"].astype(np.uint8))

            ptag = f"tw_{worst_pose_pair}"
            Image.fromarray(_to_384(orig_nvdec[2 * worst_pose_pair])).save(args.out_frames_dir / f"{ptag}_orig_even.png")
            Image.fromarray(_to_384(orig_nvdec[2 * worst_pose_pair + 1])).save(args.out_frames_dir / f"{ptag}_orig_odd.png")
            Image.fromarray(hevc_res["captured"][worst_pose_pair]["even_rgb"]).save(args.out_frames_dir / f"{ptag}_hevc_even.png")
            Image.fromarray(hevc_res["captured"][worst_pose_pair]["odd_rgb"]).save(args.out_frames_dir / f"{ptag}_hevc_odd.png")
            Image.fromarray(win_res["captured"][worst_pose_pair]["even_rt_rgb"]).save(args.out_frames_dir / f"{ptag}_v2rdo_even.png")
            Image.fromarray(win_res["captured"][worst_pose_pair]["dither_rt_rgb"]).save(args.out_frames_dir / f"{ptag}_v2rdo_odd.png")
            print(
                f"[cache] Saved three-way frames for rep={rep_frame}, worst_seg={worst_frame}, "
                f"worst_pose={worst_pose_pair} -> {args.out_frames_dir}",
                flush=True,
            )

        print(f"[cache] Saved raster caches for rep={rep_frame}, worst={worst_frame} -> {args.out_frames_dir}", flush=True)

    pose_gt_norm = np.linalg.norm(pose_gt, axis=1)
    pose_gt_trans_lat = np.linalg.norm(pose_gt[:, 1:3], axis=1)
    pose_gt_rot_norm = np.linalg.norm(pose_gt[:, 3:6], axis=1)

    payload_out = {
        "meta": {
            "n_pairs": int(maps.shape[0]),
            "height": int(maps.shape[1]),
            "width": int(maps.shape[2]),
            "total_pixels": int(maps.shape[0] * maps.shape[1] * maps.shape[2]),
            "rep_frame": rep_frame,
            "worst_frame": worst_frame,
            "worst_frame_pre_rdo": worst_pre_frame,
            "worst_pose_pair": worst_pose_pair,
            "device": str(device),
            "tf32": False,
        },
        "pose_mse_v2": _round_list(results["semantic_v2"]["pose_mse"], 5),
        "pose_mse_v2_rdo": _round_list(results["semantic_v2_rdo"]["pose_mse"], 5),
        "pose_mse_v3": _round_list(results["semantic_v3"]["pose_mse"], 5),
        "pose_mse_summary": {
            "v2": _summarize_pose(results["semantic_v2"]["pose_mse"]),
            "v2_rdo": win_pose_sum,
            "v3": _summarize_pose(results["semantic_v3"]["pose_mse"]),
        },
        "pose_gt_dof": {
            "d0": _round_fixed(pose_gt[:, 0], 3),
            "d1": _round_fixed(pose_gt[:, 1], 4),
            "d2": _round_fixed(pose_gt[:, 2], 4),
            "d3": _round_fixed(pose_gt[:, 3], 4),
            "d4": _round_fixed(pose_gt[:, 4], 4),
            "d5": _round_fixed(pose_gt[:, 5], 4),
            "norm": _round_fixed(pose_gt_norm, 3),
            "trans_yz_norm": _round_fixed(pose_gt_trans_lat, 4),
            "rot_norm": _round_fixed(pose_gt_rot_norm, 4),
        },
        "seg_errors_pre_rdo": [int(x) for x in seg_err_pre_arr.tolist()],
        "seg_errors_post_rdo": [int(x) for x in seg_post_gt.tolist()],
        "map_bytes_per_frame": map_bytes_per_frame,
        "map_bits_per_row": map_bits_per_row,
        "bit_cost_cdf": bit_cost_cdf,
        "rdo_edit_stats": rdo_edit_stats,
        "dither_stats": win_res["dither_stats"],
        "recorded_checks": recorded_checks,
        "counterfactuals": counterfactuals,
    }
    if three_way_stats is not None:
        payload_out["three_way_stats"] = three_way_stats

    args.out_json.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(payload_out, separators=(",", ":"))
    args.out_json.write_text(text)
    size_kb = len(text.encode("utf-8")) / 1024.0
    print(f"[cache] Wrote {args.out_json} ({size_kb:.1f} KB)", flush=True)
    print(f"[cache] Parity checks: {json.dumps(recorded_checks)}", flush=True)
    print(f"[cache] Dither stats: {json.dumps(win_res['dither_stats'])}", flush=True)


if __name__ == "__main__":
    main()
