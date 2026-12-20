#!/usr/bin/env python3
"""Figures 6-10 for the comma-lab writeup (explicit margins, zero collisions).

Exports:
    render_part2(results_dir, cache, frames_dir, out_dir) -> None

Dependencies: matplotlib, numpy, Pillow, and Python stdlib only.
Zero hardcoded machine-local paths.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.colors as mcolors
import matplotlib.dates as mdates
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
import numpy as np
from matplotlib.gridspec import GridSpec

try:
    from fig_common import (
        BORDER,
        DEFAULT_CACHE_PATH,
        DEFAULT_OUT_DIR,
        DEFAULT_RESULTS_DIR,
        GRID,
        HEVC,
        INK,
        MUTED,
        OK,
        PLATE,
        POSE,
        POSE_FILL,
        RATE,
        RATE_FILL,
        SEG,
        SEG_FILL,
        add_figure_footer,
        add_figure_header,
        apply_plate_style,
        colorize_map,
        draw_placeholder,
        load_frame_bundle,
        load_json,
        save_jpg_progressive,
        save_png_quantized,
    )
except ImportError:
    from .fig_common import (
        BORDER,
        DEFAULT_CACHE_PATH,
        DEFAULT_OUT_DIR,
        DEFAULT_RESULTS_DIR,
        GRID,
        HEVC,
        INK,
        MUTED,
        OK,
        PLATE,
        POSE,
        POSE_FILL,
        RATE,
        RATE_FILL,
        SEG,
        SEG_FILL,
        add_figure_footer,
        add_figure_header,
        apply_plate_style,
        colorize_map,
        draw_placeholder,
        load_frame_bundle,
        load_json,
        save_jpg_progressive,
        save_png_quantized,
    )


# ---------------------------------------------------------------------------
# Fig 06: RDO two-pass trajectory + real spatial edit overlay
# ---------------------------------------------------------------------------
def make_fig06(results_dir: Path, cache: dict[str, Any], frames_dir: Path | None, out_dir: Path) -> None:
    rdo_json = load_json(results_dir / "semantic_v2_rdo_maps.json")
    rcmp = load_json(results_dir / "semantic_v2_rdo_rend_compare.json")
    p1 = rdo_json["pass_logs"][0]
    p2 = rdo_json["pass_logs"][1]
    es = cache["rdo_edit_stats"]
    rep_idx = int(cache["meta"]["rep_frame"])
    bundle = load_frame_bundle(frames_dir, "rep")

    acc_x = [0, 1, 3]
    acc_bytes = [rdo_json["before"]["bytes"], p1["phase1"]["cand_bytes"], p2["phase1"]["cand_bytes"]]
    acc_errs = [rdo_json["before"]["total_errors"], p1["phase1"]["cand_errors"], p2["phase1"]["cand_errors"]]
    rej1_x, rej1_b, rej1_e = 2, p1["phase2"]["cand_bytes"], p1["phase2"]["cand_errors"]
    rej2_x, rej2_b, rej2_e = 4, p2["phase2"]["cand_bytes"], p2["phase2"]["cand_errors"]
    step_labels = ["Baseline", "Pass 1\nPh1 (acc.)", "Pass 1\nPh2 (rej.)", "Pass 2\nPh1 (acc.)", "Pass 2\nPh2 (rej.)"]

    eval_errs = int(rcmp["orig_rend"]["errors"])
    inloop_errs = int(rdo_json["after"]["total_errors"])
    delta_b = int(rdo_json["delta_bytes"])
    delta_e = int(rdo_json["delta_errors"])
    total_unique = int(es["total_changed_pixels"])
    horizon_frac = 100.0 * float(es["horizon_frac"])
    horizon_flips = int(es["horizon_flips"])
    accepted_edits = int(rdo_json["accepted_edits"])
    lossy_edits = int(rdo_json["lossy_edits"])

    fig = plt.figure(figsize=(10.5, 4.7))
    gs = GridSpec(
        1, 2, figure=fig,
        left=0.074, right=0.978, top=0.785, bottom=0.145,
        width_ratios=[1.16, 1.00], wspace=0.13,
    )
    gs_l = gs[0, 0].subgridspec(2, 1, hspace=0.16)
    gs_r = gs[0, 1].subgridspec(2, 1, height_ratios=[3.10, 0.85], hspace=0.10)

    ax_b = fig.add_subplot(gs_l[0, 0])
    ax_e = fig.add_subplot(gs_l[1, 0], sharex=ax_b)
    ax_s = fig.add_subplot(gs_r[0, 0])
    ax_info = fig.add_subplot(gs_r[1, 0])

    # Panel A (top): map stream bytes
    ax_b.plot(acc_x, acc_bytes, color=OK, linewidth=2.0, marker="o", markersize=6.2, zorder=4, label="Accepted state")
    ax_b.plot([1, rej1_x], [acc_bytes[1], rej1_b], color=POSE, linestyle="--", linewidth=1.2, zorder=3)
    ax_b.plot([3, rej2_x], [acc_bytes[2], rej2_b], color=POSE, linestyle="--", linewidth=1.2, zorder=3)
    ax_b.scatter([rej1_x, rej2_x], [rej1_b, rej2_b], color=POSE, marker="X", s=60, zorder=5, label="Rejected lossy probe")

    for x, b, lbl in [
        (0, acc_bytes[0], f"{acc_bytes[0]:,} B"),
        (1, acc_bytes[1], f"{acc_bytes[1]:,} B\n({p1['phase1']['delta_bytes']} B)"),
        (3, acc_bytes[2], f"{acc_bytes[2]:,} B\n({p2['phase1']['delta_bytes']} B)"),
    ]:
        ax_b.annotate(
            lbl, (x, b), xytext=(0, 8), textcoords="offset points",
            ha="center", va="bottom", fontsize=6.5, fontweight="bold",
            color=OK if x > 0 else INK,
        )
    ax_b.annotate(
        f"{p1['phase2']['delta_bytes']} B", (rej1_x, rej1_b),
        xytext=(0, 8), textcoords="offset points", ha="center", va="bottom",
        fontsize=6.3, color=POSE, fontweight="bold",
        bbox=dict(boxstyle="square,pad=0.10", facecolor=AX_WHITE, edgecolor="none", alpha=0.88),
    )
    ax_b.annotate(
        f"{p2['phase2']['delta_bytes']} B", (rej2_x, rej2_b),
        xytext=(0, 8), textcoords="offset points", ha="center", va="bottom",
        fontsize=6.3, color=POSE, fontweight="bold",
        bbox=dict(boxstyle="square,pad=0.10", facecolor=AX_WHITE, edgecolor="none", alpha=0.88),
    )

    ax_b.set_ylabel("Map Stream Bytes", fontsize=7.9)
    ax_b.set_ylim(170400, 172320)
    ax_b.tick_params(labelbottom=False)
    ax_b.yaxis.set_major_formatter(mticker.StrMethodFormatter("{x:,.0f}"))
    ax_b.set_title(f"A. Exact-Coder RDO Trajectory  ({delta_b:,} B, {delta_e:,} err)", loc="left", pad=8, fontsize=9.0)
    ax_b.legend(loc="upper right", fontsize=6.6)

    # Panel A (bottom): SegNet errors (in-loop RDO script count)
    ax_e.plot(acc_x, acc_errs, color=OK, linewidth=2.0, marker="o", markersize=6.2, zorder=4)
    ax_e.plot([1, rej1_x], [acc_errs[1], rej1_e], color=POSE, linestyle="--", linewidth=1.2, zorder=3)
    ax_e.plot([3, rej2_x], [acc_errs[2], rej2_e], color=POSE, linestyle="--", linewidth=1.2, zorder=3)
    ax_e.scatter([rej1_x, rej2_x], [rej1_e, rej2_e], color=POSE, marker="X", s=60, zorder=5)

    for x, e, lbl, oy, va in [
        (0, acc_errs[0], f"{acc_errs[0]:,}", 8, "bottom"),
        (1, acc_errs[1], f"{acc_errs[1]:,}\n({p1['phase1']['delta_errors']:,})", 8, "bottom"),
        (3, acc_errs[2], f"{acc_errs[2]:,}*\n({p2['phase1']['delta_errors']:,})", -8, "top"),
    ]:
        ax_e.annotate(
            lbl, (x, e), xytext=(0, oy), textcoords="offset points",
            ha="center", va=va, fontsize=6.5, fontweight="bold",
            color=OK if x > 0 else INK,
        )
    ax_e.annotate(
        f"+{p1['phase2']['delta_errors']} err\n(Δ={p1['phase2']['delta_partial_score']:+.2e})",
        (rej1_x, rej1_e), xytext=(0, 8), textcoords="offset points",
        ha="center", va="bottom", fontsize=5.9, color=POSE, fontweight="bold",
    )
    ax_e.annotate(
        f"+{p2['phase2']['delta_errors']} err\n(Δ={p2['phase2']['delta_partial_score']:+.2e})",
        (rej2_x, rej2_e), xytext=(0, 8), textcoords="offset points",
        ha="center", va="bottom", fontsize=5.9, color=POSE, fontweight="bold",
    )

    ax_e.set_xticks(range(5))
    ax_e.set_xticklabels(step_labels, fontsize=7.0)
    ax_e.set_xlim(-0.46, 4.46)
    ax_e.set_ylim(108800, 131200)
    ax_e.yaxis.set_major_formatter(mticker.StrMethodFormatter("{x:,.0f}"))
    ax_e.set_ylabel("Total SegNet Errors", fontsize=7.9)

    # Panel B: spatial overlay of flips on frame 317 (horizon zoom, stats card outside image)
    if bundle is not None:
        diff = bundle["rdo_map"] != bundle["map"]
        ys, xs = np.where(diff)
        base_img = bundle.get("rgb")
        if base_img is None:
            base_img = (np.clip(colorize_map(bundle["map"]), 0, 1) * 255).astype(np.uint8)
        dim = (base_img.astype(np.float32) * 0.52 + 18.0).astype(np.uint8)

        ax_s.imshow(dim, interpolation="nearest")
        ax_s.axhline(120, color=RATE_FILL, linestyle="--", linewidth=1.0, alpha=0.92)
        ax_s.axhline(240, color=RATE_FILL, linestyle="--", linewidth=1.0, alpha=0.92)
        ax_s.text(8, 114, "horizon band y=120–239", fontsize=6.4, color=RATE_FILL, fontweight="bold", va="bottom")

        ax_s.scatter(
            xs, ys, s=34, facecolor=RATE_FILL, edgecolor=POSE, linewidth=0.85,
            alpha=0.96, zorder=5, label=f"Frame #{rep_idx} flips (n={len(xs)})",
        )
        ax_s.set_ylim(305, 62)
        ax_s.set_xlim(0, 512)
        ax_s.set_xticks([])
        ax_s.set_yticks([])
        ax_s.grid(False)
        for s in ax_s.spines.values():
            s.set_visible(True)
            s.set_color(BORDER)
            s.set_linewidth(0.8)
        ax_s.set_title(f"B. Spatial Flip Overlay  (frame #{rep_idx}, horizon zoom)", loc="left", pad=8, fontsize=9.0)
        leg = ax_s.legend(
            loc="upper right", fontsize=6.5, facecolor="#0f172a",
            edgecolor=BORDER, framealpha=0.88,
        )
        for t in leg.get_texts():
            t.set_color("white")
    else:
        draw_placeholder(
            ax_s,
            "B. Spatial RDO Edit Overlay (frames-dir omitted)",
            f"Total unique flips: {total_unique:,}\n"
            f"Horizon band y=120–239: {horizon_frac:.1f}%\n"
            f"Pass --frames-dir to display frame #{rep_idx}",
        )
        ax_s.set_title(f"B. Spatial Flip Overlay  (frame #{rep_idx})", loc="left", pad=8, fontsize=9.0)

    # Clean stats & provenance card below Panel B (never obscures data points)
    ax_info.set_xlim(0, 1)
    ax_info.set_ylim(0, 1)
    ax_info.axis("off")
    ax_info.add_patch(mpatches.FancyBboxPatch(
        (0.008, 0.06), 0.984, 0.88,
        boxstyle="round,pad=0.0,rounding_size=0.04",
        mutation_aspect=0.28,
        facecolor="#f4f4f1", edgecolor=BORDER, linewidth=0.8,
        clip_on=False,
    ))
    ax_info.text(
        0.035, 0.72,
        f"All 600 frames: {total_unique:,} unique flips  ({accepted_edits:,} accepted; {lossy_edits} lossy edits)",
        fontsize=6.9, fontweight="bold", color=INK, va="center", ha="left",
    )
    ax_info.text(
        0.035, 0.44,
        f"Horizon y=120–239: {horizon_frac:.1f}% ({horizon_flips:,} flips)  ·  frame #{rep_idx} max: {int(es['rep_frame_edits'])} flips",
        fontsize=6.6, color=OK, fontweight="bold", va="center", ha="left",
    )
    ax_info.text(
        0.035, 0.19,
        f"*Total err provenance: {inloop_errs:,} (RDO maps.json) vs {eval_errs:,} (inflate.py eval)",
        fontsize=6.25, color=MUTED, va="center", ha="left",
    )

    add_figure_header(
        fig,
        "Exact-Coder RDO Search: 12,853 Unique Zero-Distortion Flips",
        "Two passes accept only zero-distortion edits (−1,096 B, −11,965 err); both Phase-2 lossy probes are rejected.",
        title_size=11.1, subtitle_size=7.7,
    )
    add_figure_footer(
        fig,
        f"Sources: semantic_v2_rdo_maps.json (*in-loop RDO count: {inloop_errs:,}) · "
        f"semantic_v2_rdo_rend_compare.json / eval.json (full inflate.py count: {eval_errs:,}).",
    )
    save_png_quantized(fig, out_dir / "fig06_rdo_two_pass_trajectory.png")


# ---------------------------------------------------------------------------
# Fig 07: Renderer visual + mismatch mask + 600-frame error curve (JPG)
# ---------------------------------------------------------------------------
def make_fig07(results_dir: Path, cache: dict[str, Any], frames_dir: Path | None, out_dir: Path) -> None:
    rcmp = load_json(results_dir / "semantic_v2_rdo_rend_compare.json")
    pre_err = np.asarray(cache["seg_errors_pre_rdo"], dtype=np.int64)
    post_err = np.asarray(cache["seg_errors_post_rdo"], dtype=np.int64)
    worst_idx = int(cache["meta"]["worst_frame"])
    rep_idx = int(cache["meta"]["rep_frame"])

    vis_bundle = load_frame_bundle(frames_dir, "worst")
    vis_idx = worst_idx
    if vis_bundle is None:
        vis_bundle = load_frame_bundle(frames_dir, "rep")
        vis_idx = rep_idx
    odd_idx = 2 * vis_idx + 1

    fig = plt.figure(figsize=(10.5, 5.9))
    gs = GridSpec(
        2, 3, figure=fig,
        left=0.068, right=0.980, top=0.810, bottom=0.115,
        height_ratios=[1.12, 1.00], hspace=0.38, wspace=0.07,
    )
    ax_m = fig.add_subplot(gs[0, 0])
    ax_rgb = fig.add_subplot(gs[0, 1])
    ax_err_img = fig.add_subplot(gs[0, 2])
    ax_ts = fig.add_subplot(gs[1, :])

    if vis_bundle is not None:
        ax_m.imshow(colorize_map(vis_bundle["map"]), interpolation="nearest")
        ax_m.set_xticks([])
        ax_m.set_yticks([])
        ax_m.grid(False)
        ax_m.set_title(f"Target Map #{vis_idx} (odd {odd_idx})", loc="left", pad=6, fontsize=8.8)

        ax_rgb.imshow(vis_bundle["synth_rgb"], interpolation="nearest")
        ax_rgb.set_xticks([])
        ax_rgb.set_yticks([])
        ax_rgb.grid(False)
        ax_rgb.set_title(f"w32 Synthetic RGB ({int(rcmp['orig_rend']['bytes']):,} B)", loc="left", pad=6, fontsize=8.8)

        dim = (vis_bundle["synth_rgb"].astype(np.float32) * 0.42 + 12.0) / 255.0
        mm = vis_bundle["mismatch"]
        overlay = dim.copy()
        overlay[mm] = mcolors.to_rgb("#fb7185")
        ax_err_img.imshow(overlay, interpolation="nearest")
        ax_err_img.set_xticks([])
        ax_err_img.set_yticks([])
        ax_err_img.grid(False)
        ax_err_img.set_title(f"SegNet Mismatch Mask ({int(mm.sum()):,} px)", loc="left", pad=6, fontsize=8.8)
    else:
        draw_placeholder(ax_m, f"Target Map #{vis_idx} (odd {odd_idx})", "Pass --frames-dir for raster map")
        draw_placeholder(ax_rgb, f"w32 Synthetic RGB ({int(rcmp['orig_rend']['bytes']):,} B)", "INT8 dilated CNN decoder")
        draw_placeholder(ax_err_img, "SegNet Mismatch Mask", f"Peak frame #{worst_idx}: {int(post_err[worst_idx]):,} px")
        ax_m.set_title(f"Target Map #{vis_idx} (odd {odd_idx})", loc="left", pad=6, fontsize=8.8)
        ax_rgb.set_title(f"w32 Synthetic RGB ({int(rcmp['orig_rend']['bytes']):,} B)", loc="left", pad=6, fontsize=8.8)
        ax_err_img.set_title("SegNet Mismatch Mask", loc="left", pad=6, fontsize=8.8)

    xs = np.arange(len(post_err))
    ax_ts.plot(
        xs, pre_err, color=HEVC, linewidth=0.85, linestyle="--", alpha=0.80,
        label=f"Pre-RDO (orig maps): mean {pre_err.mean():.1f}, max {int(pre_err.max()):,}",
    )
    ax_ts.plot(
        xs, post_err, color=SEG, linewidth=1.15, alpha=0.95,
        label=f"Post-RDO (rdo_maps): mean {post_err.mean():.1f}, max {int(post_err.max()):,}",
    )
    ax_ts.fill_between(xs, post_err, pre_err, where=(pre_err >= post_err), color=SEG_FILL, alpha=0.18, interpolate=True)
    ax_ts.axhline(pre_err.mean(), color=HEVC, linestyle=":", linewidth=0.8)
    ax_ts.axhline(post_err.mean(), color=SEG, linestyle=":", linewidth=0.8)

    ax_ts.scatter([worst_idx], [post_err[worst_idx]], s=42, color=POSE, edgecolor="white", linewidth=0.7, zorder=5)
    ax_ts.annotate(
        f"Peak frame #{worst_idx}\npre: {int(pre_err[worst_idx]):,}  ·  post: {int(post_err[worst_idx]):,}",
        xy=(worst_idx, post_err[worst_idx]),
        xytext=(worst_idx - 120, post_err[worst_idx] - 260),
        fontsize=6.9, color=POSE, fontweight="bold", ha="left", va="center",
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.9),
    )

    ax_ts.set_xlim(-5, 605)
    ax_ts.set_ylim(0, max(int(pre_err.max()), int(post_err.max())) * 1.14)
    ax_ts.set_xlabel("Frame Index  (0..599)")
    ax_ts.set_ylabel("Mismatch Pixels / Map")
    ax_ts.set_title("Per-Frame SegNet Reconstruction Error (600 Maps)", loc="left", pad=7, fontsize=9.0)
    ax_ts.legend(loc="upper left", fontsize=6.8)

    ins = ax_ts.inset_axes([0.39, 0.39, 0.22, 0.50])
    orig_e = int(rcmp["orig_rend"]["errors"])
    ft_e = int(rcmp["ft_rend"]["errors"])
    ins.bar([0, 1], [orig_e / 1000.0, ft_e / 1000.0], width=0.56, color=[OK, POSE], edgecolor=INK, linewidth=0.6)
    ins.text(0, orig_e / 1000.0 + 3.0, f"{orig_e:,}\n(kept)", ha="center", va="bottom", fontsize=5.9, color=OK, fontweight="bold")
    ins.text(1, ft_e / 1000.0 + 3.0, f"{ft_e:,}\n(rejected)", ha="center", va="bottom", fontsize=5.9, color=POSE, fontweight="bold")
    ins.set_xticks([0, 1])
    ins.set_xticklabels(["orig_rend", "ft_rend"], fontsize=6.4)
    ins.set_ylim(0, 166)
    ins.set_ylabel("Total err (k)", fontsize=6.2)
    ins.set_title("Stage-3 fine-tune guard", fontsize=6.6, fontweight="bold", pad=3)
    ins.tick_params(labelsize=5.9)
    ins.set_facecolor(PLATE)

    frame_kind = "peak-error" if vis_idx == worst_idx else "representative"
    add_figure_header(
        fig,
        "5,817 B Quantized Renderer (w32) & Stage-3 Rollback Guard",
        f"Qualitative {frame_kind} frame #{vis_idx} (odd {odd_idx}) alongside 600-map error trace and orig_rend vs ft_rend guard.",
        title_size=11.1, subtitle_size=7.7,
    )
    add_figure_footer(
        fig,
        f"Sources: plot_cache.json (errors_per_map; pre mean {pre_err.mean():.1f} → post {post_err.mean():.1f}) · "
        f"semantic_v2_rdo_rend_compare.json (orig_rend {orig_e:,} kept vs ft_rend {ft_e:,} rejected).",
    )
    save_jpg_progressive(fig, out_dir / "fig07_renderer_visual_and_errors.jpg", quality=88)


# ---------------------------------------------------------------------------
# Fig 08: PoseNet tail outliers & cumulative top-K MSE share
# ---------------------------------------------------------------------------
def make_fig08(cache: dict[str, Any], out_dir: Path) -> None:
    m_v2 = np.asarray(cache["pose_mse_v2"], dtype=np.float64)
    m_rdo = np.asarray(cache["pose_mse_v2_rdo"], dtype=np.float64)
    m_v3 = np.asarray(cache["pose_mse_v3"], dtype=np.float64)
    ps = cache["pose_mse_summary"]["v2_rdo"]

    top1_pct = 100.0 * float(ps["top_1_share"])
    top10_pct = 100.0 * float(ps["top_10_share"])
    top50_pct = 100.0 * float(ps["top_50_share"])

    fig = plt.figure(figsize=(10.0, 4.7))
    gs = GridSpec(
        1, 2, figure=fig,
        left=0.078, right=0.976, top=0.790, bottom=0.155,
        width_ratios=[1.10, 1.00], wspace=0.22,
    )
    ax_l = fig.add_subplot(gs[0, 0])
    ax_r = fig.add_subplot(gs[0, 1])

    ranks_asc = np.arange(1, len(m_rdo) + 1)
    ax_l.plot(ranks_asc, np.sort(m_v3), color=POSE, linestyle="--", linewidth=1.4, label="semantic_v3 (multi-knob)")
    ax_l.plot(ranks_asc, np.sort(m_v2), color=SEG, linewidth=1.35, alpha=0.9, label="semantic_v2 (pre-RDO)")
    ax_l.plot(ranks_asc, np.sort(m_rdo), color=OK, linewidth=1.8, label="semantic_v2_rdo ★ (winner)")

    r_sorted = np.sort(m_rdo)
    for idx_q, lbl, ox, oy in [
        (299, f"p50\n{ps['p50']:.5f}", -30, 24),
        (539, f"p90\n{ps['p90']:.4f}", -72, -20),
        (593, f"p99\n{ps['p99']:.3f}", -82, -4),
        (599, f"max #{ps['argmax']}\n{ps['max']:.2f}", -78, -10),
    ]:
        val = float(r_sorted[idx_q])
        ax_l.scatter([idx_q + 1], [val], s=30, color=OK, edgecolor="white", linewidth=0.7, zorder=5)
        ax_l.annotate(
            lbl, xy=(idx_q + 1, val), xytext=(ox, oy), textcoords="offset points",
            fontsize=6.5, color=OK, fontweight="bold",
            arrowprops=dict(arrowstyle="->", color=OK, lw=0.75),
        )

    ax_l.set_yscale("log")
    ax_l.set_xlim(0, 620)
    ax_l.set_ylim(2e-5, 28.0)
    ax_l.set_xlabel("Rank Across 600 Pairs  (low → high MSE)")
    ax_l.set_ylabel("Per-Pair PoseNet MSE  (log scale)")
    ax_l.set_title("A. Rank-Ordered PoseNet MSE", loc="left", pad=8, fontsize=9.1)
    ax_l.legend(loc="upper left", fontsize=6.7)

    for arr, lbl, col, ls in [
        (m_v2, "semantic_v2", SEG, "-"),
        (m_rdo, "semantic_v2_rdo ★", OK, "-"),
        (m_v3, "semantic_v3 (multi-knob)", POSE, "--"),
    ]:
        s = np.sort(arr)[::-1]
        cum_pct = 100.0 * np.cumsum(s) / max(float(s.sum()), 1e-12)
        ax_r.plot(np.arange(1, len(s) + 1), cum_pct, color=col, linestyle=ls, linewidth=1.6, label=lbl)

    # Place callouts in guaranteed open regions (data coordinates on log x-axis)
    callouts = [
        (1, (1.06, 62.0), "left", "center", f"Top 1 (#{ps['argmax']})\n{top1_pct:.1f}%"),
        (10, (20.0, 44.0), "left", "center", f"Top 10\n{top10_pct:.1f}%"),
        (50, (92.0, 74.0), "left", "center", f"Top 50\n{top50_pct:.1f}%"),
    ]
    for k, xy_txt, ha, va, text in callouts:
        sh = 100.0 * float(np.sort(m_rdo)[::-1][:k].sum() / m_rdo.sum())
        ax_r.axvline(k, color=GRID, linestyle=":", linewidth=0.9, zorder=1)
        ax_r.scatter([k], [sh], s=36, color=OK, edgecolor="white", linewidth=0.7, zorder=5)
        ax_r.annotate(
            text, xy=(k, sh), xytext=xy_txt, textcoords="data",
            ha=ha, va=va, fontsize=6.8, fontweight="bold", color=INK,
            bbox=dict(boxstyle="round,pad=0.22", facecolor=AX_WHITE, edgecolor=BORDER, lw=0.6, alpha=0.92),
            arrowprops=dict(arrowstyle="->", color=OK, lw=0.85, shrinkA=2, shrinkB=3),
        )

    ax_r.set_xscale("log")
    ax_r.set_xlim(0.85, 650)
    ax_r.set_ylim(0, 106)
    ax_r.set_xticks([1, 5, 10, 25, 50, 100, 300, 600])
    ax_r.get_xaxis().set_major_formatter(mticker.ScalarFormatter())
    ax_r.set_xlabel("Top-K Worst Pairs  (log scale)")
    ax_r.set_ylabel("Cumulative Share of MSE (%)")
    ax_r.set_title("B. Cumulative Tail Concentration", loc="left", pad=8, fontsize=9.1)
    ax_r.legend(loc="lower right", fontsize=6.6)

    add_figure_header(
        fig,
        f"Heavy-Tail PoseNet Distortion: #{ps['argmax']} = {top1_pct:.1f}%, Top 10 = {top10_pct:.1f}%, Top 50 = {top50_pct:.1f}%",
        "Extreme outlier pairs dominate total PoseNet MSE across all three semantic runs; median pair MSE is 5.3e-4.",
        title_size=10.8, subtitle_size=7.6,
    )
    add_figure_footer(
        fig,
        "Source: plot_cache.json (per-pair PoseNet MSE arrays). semantic_v3 is a coupled multi-knob config (code_proj=F, d=18, joint-s1, scale_mult=3.0).",
    )
    save_png_quantized(fig, out_dir / "fig08_posenet_tail_outliers.png")


AX_WHITE = "#ffffff"


# ---------------------------------------------------------------------------
# Fig 09: 6-DOF pose trajectory + pre/post polish comparison
# ---------------------------------------------------------------------------
def make_fig09(results_dir: Path, cache: dict[str, Any], out_dir: Path) -> None:
    p_v1 = load_json(results_dir / "semantic_v1_pose.json")
    p_v2 = load_json(results_dir / "semantic_v2_pose.json")
    p_v2r = load_json(results_dir / "semantic_v2_rdo_pose.json")
    p_v3 = load_json(results_dir / "semantic_v3_pose.json")

    dof = cache["pose_gt_dof"]
    d0 = np.asarray(dof["d0"], dtype=np.float64)
    tyz = np.asarray(dof["trans_yz_norm"], dtype=np.float64)
    rot = np.asarray(dof["rot_norm"], dtype=np.float64)
    top10 = cache["pose_mse_summary"]["v2_rdo"]["top_10_pairs"]
    worst_pair = int(top10[0][0])
    xs = np.arange(len(d0))

    fig = plt.figure(figsize=(10.5, 4.7))
    gs = GridSpec(
        1, 2, figure=fig,
        left=0.066, right=0.978, top=0.785, bottom=0.165,
        width_ratios=[1.22, 1.00], wspace=0.22,
    )
    gs_l = gs[0, 0].subgridspec(2, 1, hspace=0.16)
    ax_d0 = fig.add_subplot(gs_l[0, 0])
    ax_lat = fig.add_subplot(gs_l[1, 0], sharex=ax_d0)
    ax_bar = fig.add_subplot(gs[0, 1])

    for idx_w, _mse_w in top10:
        ax_d0.axvspan(idx_w - 2.5, idx_w + 2.5, color=POSE_FILL, alpha=0.16, zorder=0)
        ax_lat.axvspan(idx_w - 2.5, idx_w + 2.5, color=POSE_FILL, alpha=0.16, zorder=0)

    ax_d0.plot(xs, d0, color=INK, linewidth=1.05, zorder=3, label="pose[:,0]  (primary fwd DOF)")
    ax_d0.scatter([worst_pair], [d0[worst_pair]], s=38, color=POSE, edgecolor="white", linewidth=0.7, zorder=5)
    ax_d0.annotate(
        f"Worst #{worst_pair}", xy=(worst_pair, d0[worst_pair]),
        xytext=(385, 36.8), textcoords="data",
        fontsize=6.9, color=POSE, fontweight="bold", ha="center", va="center",
        bbox=dict(boxstyle="round,pad=0.20", facecolor=AX_WHITE, edgecolor=POSE, lw=0.65, alpha=0.94),
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.85, shrinkA=2, shrinkB=4),
    )
    ax_d0.set_ylim(21.8, 38.6)
    ax_d0.set_ylabel("pose[:, 0]", fontsize=7.9)
    ax_d0.tick_params(labelbottom=False)
    ax_d0.set_title("A. Ground-Truth 6-DOF Traces  (top-10 outliers shaded)", loc="left", pad=8, fontsize=9.0)
    ax_d0.legend(loc="lower left", fontsize=6.6)

    ax_lat.plot(xs, tyz, color=SEG, linewidth=0.98, zorder=3, label="‖pose[:,1:3]‖  (lat/vert)")
    ax_lat.plot(xs, rot, color=RATE, linewidth=0.95, alpha=0.9, zorder=3, label="‖pose[:,3:6]‖  (rot norm)")
    ax_lat.scatter([worst_pair], [tyz[worst_pair]], s=30, color=POSE, edgecolor="white", linewidth=0.6, zorder=5)
    ax_lat.set_xlim(-6, 606)
    ax_lat.set_xlabel("Pair Index  (0..599)")
    ax_lat.set_ylabel("Magnitude", fontsize=7.9)
    ax_lat.set_ylim(0, max(float(tyz.max()), float(rot.max())) * 1.24)
    ax_lat.legend(loc="upper left", fontsize=6.4, ncol=2)

    runs = [
        "semantic_v2\n(code_proj=T, d=8)",
        "semantic_v2_rdo ★\n(code_proj=T, d=8)",
        "semantic_v3\n(multi-knob*)",
    ]
    pre = [p_v2["pre_polish_pose_mse"], p_v2r["pre_polish_pose_mse"], p_v3["pre_polish_pose_mse"]]
    post = [p_v2["pose_mse"], p_v2r["pose_mse"], p_v3["pose_mse"]]
    tot_b = [p_v2["total_pose_bytes"], p_v2r["total_pose_bytes"], p_v3["total_pose_bytes"]]
    clamps = [p_v2["clamp_hits"], p_v2r["clamp_hits"], p_v3["clamp_hits"]]

    bx = np.arange(len(runs))
    bw = 0.35
    ax_bar.bar(bx - bw / 2, pre, width=bw, color="#94a3b8", edgecolor="white", linewidth=0.7, label="Pre-polish MSE", zorder=3)
    post_cols = [SEG, OK, POSE]
    ax_bar.bar(bx + bw / 2, post, width=bw, color=post_cols, edgecolor="white", linewidth=0.7, label="Post-polish MSE", zorder=3)

    badge_offsets = [0.048, 0.048, 0.036]
    for i in range(len(runs)):
        pct = 100.0 * (post[i] - pre[i]) / pre[i]
        ax_bar.text(
            bx[i] - bw / 2, pre[i] + 0.005, f"{pre[i]:.4f}",
            ha="center", va="bottom", fontsize=5.9, color=MUTED, zorder=6,
            bbox=dict(boxstyle="round,pad=0.08", facecolor=AX_WHITE, edgecolor="none", alpha=0.88),
        )
        ax_bar.text(
            bx[i] + bw / 2, post[i] + 0.005, f"{post[i]:.4f}\n({pct:+.1f}%)",
            ha="center", va="bottom", fontsize=6.0, color=post_cols[i], fontweight="bold", zorder=6,
            bbox=dict(boxstyle="round,pad=0.10", facecolor=AX_WHITE, edgecolor="none", alpha=0.92),
        )
        ax_bar.text(
            bx[i], max(pre[i], post[i]) + badge_offsets[i],
            f"{tot_b[i]:,} B · {clamps[i]} clamp",
            ha="center", va="bottom", fontsize=6.2, color=INK, fontweight="bold", zorder=6,
            bbox=dict(boxstyle="round,pad=0.22", facecolor="#f8fafc", edgecolor=BORDER, lw=0.65),
        )

    ax_bar.axhline(
        p_v1["pose_mse"], color=HEVC, linestyle="--", linewidth=1.0, zorder=2,
        label=f"v1 ref: {p_v1['pose_mse']:.4f} ({p_v1['total_pose_bytes']:,} B)",
    )
    ax_bar.set_xticks(bx)
    ax_bar.set_xticklabels(runs, fontsize=7.0)
    ax_bar.set_ylim(0, 0.305)
    ax_bar.set_ylabel("Mean PoseNet MSE  (lower is better)", fontsize=7.9)
    ax_bar.set_title("B. Outlier Polish & Coupled Conditioning", loc="left", pad=8, fontsize=9.0)
    ax_bar.legend(loc="upper left", fontsize=6.4)

    add_figure_header(
        fig,
        "Pose Carrier Conditioning & Outlier Polish Gains",
        "Top-10 outliers cluster on motion spikes; outlier polish lowers v2_rdo MSE by 13.5% (16,908 B total pose stream).",
        title_size=11.0, subtitle_size=7.6,
    )
    add_figure_footer(
        fig,
        "*semantic_v3 is a coupled multi-knob config (code_proj=False, d=18, joint-s1, scale_mult=3.0, polish2), not solely code_proj=False. "
        "Sources: semantic_v{1,2,2_rdo,3}_pose.json.",
    )
    save_png_quantized(fig, out_dir / "fig09_pose_trajectory_and_polish.png")


# ---------------------------------------------------------------------------
# Fig 10: 8 dead lanes summary + Slurm campaign Gantt timeline
# ---------------------------------------------------------------------------
def make_fig10(results_dir: Path, out_dir: Path) -> None:
    edits = load_json(results_dir / "edits.json")
    rend = load_json(results_dir / "render.json")
    e04 = load_json(results_dir / "E04.json")
    e06 = load_json(results_dir / "E06.json")
    mb = load_json(results_dir / "semantic_v1_map_bench.json")
    rdo_m = load_json(results_dir / "semantic_v2_rdo_maps.json")
    rcmp = load_json(results_dir / "semantic_v2_rdo_rend_compare.json")
    v3 = load_json(results_dir / "semantic_v3_eval.json")
    v2r = load_json(results_dir / "semantic_v2_rdo_eval.json")
    ledger = load_json(results_dir / "semantic_campaign_slurm_ledger.json")

    lanes = [
        ("E02/E03", "All-flicker edits", f"−{edits['xz_saved_bytes']/1000:.1f} KB XZ, err {rend['before_errors_per_map']:.0f}→{rend['all_edits_errors_per_map']:.0f}", "REJECTED", POSE),
        ("E03", "Whole-map XZ filter", f"{rend['selected_maps']}/600 maps, −{rend['xz_saved']} B vs 3 KB", "REJECTED", POSE),
        ("E10", "Margin loss vs CE", f"−{100*rend['reduction_vs_ce']:.1f}% err vs 30% gate", "BELOW GATE", RATE),
        ("E04", "Half-res MLP (192×256)", f"{e04['errors_per_frame']:.0f} err, {e04['archive_bytes']/1000:.1f} KB ZIP", "REJECTED", POSE),
        ("E05", "Bottom-up C kernel", f"+{mb['delta_bottom_up_minus_top_down_bytes']} B worse vs top-down", "REVERSED", RATE),
        ("E06", "6-tile pose replace", f"MSE {e06['results']['six_tile_fit']['pose_mse']:.2f}, +{e06['results']['six_tile_fit']['replacement_delta']:.2f} score", "REJECTED", POSE),
        ("RDO/St3", "Ph2 lossy + ft_rend", f"+{rdo_m['pass_logs'][0]['phase2']['delta_errors']}/+{rdo_m['pass_logs'][1]['phase2']['delta_errors']} err; ft {rcmp['ft_rend']['errors']:,}", "ROLLED BACK", HEVC),
        ("v3", "Multi-knob cfg*", f"score {v3['score_exact']:.3f} vs {v2r['score_exact']:.3f} (+{v3['score_exact']-v2r['score_exact']:.2f})", "REJECTED", POSE),
    ]

    fig = plt.figure(figsize=(10.5, 4.8))
    gs = GridSpec(
        1, 2, figure=fig,
        left=0.018, right=0.980, top=0.785, bottom=0.150,
        width_ratios=[1.02, 1.16], wspace=0.33,
    )
    ax_d = fig.add_subplot(gs[0, 0])
    ax_g = fig.add_subplot(gs[0, 1])

    ax_d.set_xlim(0, 100)
    ax_d.set_ylim(-0.58, len(lanes) - 0.18)
    ax_d.axis("off")
    ax_d.set_title("A. Eight Dead Lanes & Rejected Probes", loc="left", pad=8, fontsize=9.0)

    for i, (code, name, metric, status, scol) in enumerate(lanes):
        y = len(lanes) - 1 - i
        bg = "#ffffff" if i % 2 == 0 else "#f4f4f1"
        ax_d.add_patch(mpatches.FancyBboxPatch(
            (0.6, y - 0.37), 98.4, 0.74,
            boxstyle="round,pad=0.04,rounding_size=0.14",
            facecolor=bg, edgecolor=BORDER, linewidth=0.55,
        ))
        ax_d.text(2.4, y, code, va="center", ha="left", fontsize=6.5, fontweight="bold", color=INK)
        ax_d.text(17.0, y + 0.12, name, va="center", ha="left", fontsize=6.7, fontweight="bold", color=INK)
        ax_d.text(17.0, y - 0.17, metric, va="center", ha="left", fontsize=6.15, color=MUTED)
        ax_d.add_patch(mpatches.FancyBboxPatch(
            (74.8, y - 0.21), 22.6, 0.42,
            boxstyle="round,pad=0.03,rounding_size=0.12",
            facecolor=scol, edgecolor="none", alpha=0.16,
        ))
        ax_d.text(86.1, y, status, va="center", ha="center", fontsize=5.9, fontweight="bold", color=scol)

    jobs = ledger["jobs"]
    total_s = sum(int(j["ElapsedRaw"]) for j in jobs)
    state_color = {"COMPLETED": OK, "TIMEOUT": RATE, "FAILED": POSE}

    def _short_gpu(tres: str) -> str:
        if "a100_2g.10gb" in tres:
            return "2g.10gb"
        if "a100_3g.20gb" in tres:
            return "3g.20gb"
        if "a100" in tres:
            return "A100"
        return "GPU"

    ys = np.arange(len(jobs))[::-1]
    t_right_flip = mdates.date2num(datetime.fromisoformat("2026-12-20T07:08:00"))
    for i, j in enumerate(jobs):
        t0 = datetime.fromisoformat(j["Start"])
        t1 = datetime.fromisoformat(j["End"])
        dur_days = (t1 - t0).total_seconds() / 86400.0
        vis_dur = max(dur_days, 220.0 / 86400.0)
        col = state_color.get(j["State"], HEVC)
        y = ys[i]
        ax_g.barh(y, vis_dur, left=mdates.date2num(t0), height=0.62, color=col, edgecolor="white", linewidth=0.7, zorder=3)
        if j["JobID"] == "3767":
            ax_g.scatter([mdates.date2num(t0) + vis_dur + 0.0028], [y], marker="*", s=74, color=OK, edgecolor=INK, linewidth=0.5, zorder=5)
            txt_x, ha = mdates.date2num(t0) - 0.0022, "right"
        else:
            txt_x, ha = mdates.date2num(t0) + vis_dur + 0.0020, "left"
            if txt_x > t_right_flip:
                txt_x, ha = mdates.date2num(t0) - 0.0020, "right"
        gpu_tag = _short_gpu(j["AllocTRES"])
        el_s = int(j["ElapsedRaw"])
        dur_lbl = f"{el_s}s" if el_s < 120 else f"{el_s/60:.1f}m"
        ax_g.text(txt_x, y, f"{gpu_tag} · {dur_lbl}", va="center", ha=ha, fontsize=6.0, color=INK, fontweight="bold")

    ax_g.set_yticks(ys)
    ax_g.set_yticklabels([f"{j['JobID']} {j['JobName']}" for j in jobs], fontsize=6.6)
    ax_g.xaxis.set_major_formatter(mdates.DateFormatter("%H:%M"))
    ax_g.set_xlim(
        mdates.date2num(datetime.fromisoformat("2026-12-20T04:20:00")),
        mdates.date2num(datetime.fromisoformat("2026-12-20T07:56:00")),
    )
    ax_g.set_xlabel("UTC Time on 2026-12-20  (node: gpu-a240)")
    ax_g.set_title(f"B. Slurm Gantt  (Jobs 3758–3767 · {total_s:,} s)", loc="left", pad=8, fontsize=9.0)
    ax_g.grid(axis="y", visible=False)
    ax_g.legend(
        handles=[
            mpatches.Patch(color=OK, label="COMPLETED (7)"),
            mpatches.Patch(color=RATE, label="TIMEOUT (3759, 3761)"),
            mpatches.Patch(color=POSE, label="FAILED (3762)"),
        ],
        loc="lower left", fontsize=6.3,
    )

    add_figure_header(
        fig,
        f"Negative Results & Compute Ledger: 8 Rejected Paths Across {total_s/3600:.2f} GPU-Hours",
        "Slurm Jobs 3758–3767 on gpu-a240 (★ Job 3767 verifies semantic_v2_rdo winner). Distinct units labeled per lane.",
        title_size=10.9, subtitle_size=7.6,
    )
    add_figure_footer(
        fig,
        "*v3 multi-knob = code_proj=F, d=18, joint-s1, scale_mult=3.0.  "
        "Follow-up controlled ablation: Job 3770 (sem-rdo-fp, a100_3g.20gb, 64 s; frozen-pose score 0.765 vs 0.678).",
    )
    save_png_quantized(fig, out_dir / "fig10_dead_lanes_and_slurm_timeline.png")


def render_part2(results_dir: Path, cache: dict[str, Any], frames_dir: Path | None, out_dir: Path) -> None:
    apply_plate_style()
    out_dir.mkdir(parents=True, exist_ok=True)
    make_fig06(results_dir, cache, frames_dir, out_dir)
    make_fig07(results_dir, cache, frames_dir, out_dir)
    make_fig08(cache, out_dir)
    make_fig09(results_dir, cache, out_dir)
    make_fig10(results_dir, out_dir)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--results", type=Path, default=DEFAULT_RESULTS_DIR, help="Path to comma-lab/results/")
    p.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH, help="Path to plot_cache.json")
    p.add_argument("--frames-dir", type=Path, default=None, help="Optional dir with real raster frame caches")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for figures")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    cache = load_json(args.cache)
    render_part2(args.results, cache, args.frames_dir, args.out)


if __name__ == "__main__":
    main()
