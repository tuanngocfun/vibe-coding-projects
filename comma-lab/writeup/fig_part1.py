#!/usr/bin/env python3
"""Render Figures 1–5 for the comma-lab technical writeup.

Figures:
  fig01_score_progression.png       (10.5 x 5.0 in, quantized PNG)
  fig02_byte_vs_score_budget.png    (10.0 x 4.3 in, quantized PNG)
  fig03_codec_architecture.png      (10.5 x 4.2 in, quantized PNG)
  fig04_bit_cost_spatial_map.jpg    (10.5 x 5.5 in, progressive JPG q=88)
  fig05_map_coder_diagnostics.png   (10.0 x 4.4 in, quantized PNG)

Dependencies: matplotlib, numpy, Pillow, stdlib only. Zero hardcoded local paths.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
import matplotlib.ticker as mticker
from matplotlib.gridspec import GridSpec
import numpy as np

try:
    from .fig_common import (
        AX_BG,
        BORDER,
        CLASS_COLORS_HEX,
        CLASS_NAMES,
        DEAD,
        DEFAULT_CACHE_PATH,
        DEFAULT_OUT_DIR,
        DEFAULT_RESULTS_DIR,
        GRID,
        HEVC,
        INK,
        MUTED,
        OK,
        OK_FILL,
        PLATE,
        POSE,
        POSE_FILL,
        RATE,
        RATE_FILL,
        REF_158,
        REF_160,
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
        score_terms_from_any,
    )
except ImportError:
    from fig_common import (
        AX_BG,
        BORDER,
        CLASS_COLORS_HEX,
        CLASS_NAMES,
        DEAD,
        DEFAULT_CACHE_PATH,
        DEFAULT_OUT_DIR,
        DEFAULT_RESULTS_DIR,
        GRID,
        HEVC,
        INK,
        MUTED,
        OK,
        OK_FILL,
        PLATE,
        POSE,
        POSE_FILL,
        RATE,
        RATE_FILL,
        REF_158,
        REF_160,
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
        score_terms_from_any,
    )

ABLATION_COLOR = "#b45309"
ABLATION_FILL = "#fef3c7"


# ---------------------------------------------------------------------------
# Fig 01: Score progression + Archive KB vs Score Pareto
# ---------------------------------------------------------------------------
def make_fig01(results_dir: Path, out_dir: Path) -> None:
    gop1 = load_json(results_dir / "gop1_cpu.json")
    gop16 = load_json(results_dir / "gop16.json")
    grid28 = load_json(results_dir / "grid28.json")
    grid30 = load_json(results_dir / "grid30.json")
    grid26 = load_json(results_dir / "grid.json")
    v1 = load_json(results_dir / "semantic_v1_eval.json")
    v2 = load_json(results_dir / "semantic_v2_eval.json")
    v2r_fp = load_json(results_dir / "semantic_v2_rdo_frozen_pose_eval.json")
    v2r = load_json(results_dir / "semantic_v2_rdo_eval.json")
    v3 = load_json(results_dir / "semantic_v3_eval.json")

    g1_s, g1_p, g1_r, g1_tot = score_terms_from_any(gop1)
    g16_s, g16_p, g16_r, g16_tot = score_terms_from_any(gop16)
    g28_s, g28_p, g28_r, g28_tot = score_terms_from_any(grid28)
    g30_s, g30_p, g30_r, g30_tot = score_terms_from_any(grid30)
    g26_s, g26_p, g26_r, g26_tot = score_terms_from_any(grid26)
    v1_s, v1_p, v1_r, v1_tot = score_terms_from_any(v1)
    v2_s, v2_p, v2_r, v2_tot = score_terms_from_any(v2)
    fp_s, fp_p, fp_r, fp_tot = score_terms_from_any(v2r_fp)
    vr_s, vr_p, vr_r, vr_tot = score_terms_from_any(v2r)
    v3_s, v3_p, v3_r, v3_tot = score_terms_from_any(v3)

    rows = [
        ("GOP 1 (CPU ref)", g1_s, g1_p, g1_r, g1_tot, gop1["archive_bytes"], "hevc"),
        ("GOP 16 (HEVC)", g16_s, g16_p, g16_r, g16_tot, gop16["archive_bytes"], "hevc"),
        ("CRF 28 (HEVC)", g28_s, g28_p, g28_r, g28_tot, grid28["archive_bytes"], "hevc"),
        ("CRF 30 (HEVC)", g30_s, g30_p, g30_r, g30_tot, grid30["archive_bytes"], "hevc"),
        ("CRF 26 (HEVC)", g26_s, g26_p, g26_r, g26_tot, grid26["archive_bytes"], "hevc"),
        ("semantic_v1", v1_s, v1_p, v1_r, v1_tot, v1["archive_bytes"], "sem"),
        ("semantic_v2", v2_s, v2_p, v2_r, v2_tot, v2["archive_bytes"], "sem"),
        ("v2_rdo + frozen pose", fp_s, fp_p, fp_r, fp_tot, v2r_fp["archive_bytes"], "ablation"),
        ("semantic_v2_rdo ★", vr_s, vr_p, vr_r, vr_tot, v2r["archive_bytes"], "win"),
        ("semantic_v3", v3_s, v3_p, v3_r, v3_tot, v3["archive_bytes"], "reg"),
        (REF_158["label"], 0.0, 0.0, 0.0, REF_158["score"], REF_158["bytes"], "ext"),
        (REF_160["label"], 0.0, 0.0, 0.0, REF_160["score"], REF_160["bytes"], "ext"),
    ]

    r_crf = g26_tot / vr_tot
    r_gop1 = g1_tot / vr_tot

    fig = plt.figure(figsize=(10.5, 5.0))
    gs = GridSpec(1, 2, figure=fig, width_ratios=[1.34, 1.0])
    fig.subplots_adjust(left=0.165, right=0.975, top=0.805, bottom=0.145, wspace=0.22)
    ax = fig.add_subplot(gs[0, 0])
    ax_p = fig.add_subplot(gs[0, 1])

    y_pos = np.arange(len(rows))[::-1].astype(float)
    y_pos[-2:] -= 0.48
    bar_h = 0.66

    win_idx = next(i for i, r in enumerate(rows) if r[6] == "win")
    sep_y = (y_pos[-3] + y_pos[-2]) / 2.0
    ax.axhspan(y_pos[win_idx] - 0.46, y_pos[win_idx] + 0.46, color=OK_FILL, alpha=0.55, zorder=0)
    ax.axhline(sep_y, color=BORDER, linestyle="--", linewidth=0.9, zorder=1)
    ax.text(5.48, sep_y - 0.14, "external references (not reproduced locally)",
            ha="right", va="top", fontsize=6.2, color=MUTED, style="italic")

    for i, (_label, seg_t, pose_t, rate_t, tot, _b, kind) in enumerate(rows):
        y = y_pos[i]
        if kind == "ext":
            ax.barh(y, tot, height=bar_h * 0.72, facecolor="none", edgecolor=OK,
                    linestyle="--", linewidth=1.2, zorder=3)
            ax.text(tot + 0.08, y, f"{tot:.4f}", va="center", ha="left",
                    fontsize=7.0, color=OK, fontweight="bold")
        else:
            ec = (
                OK if kind == "win"
                else (POSE if kind == "reg" else (ABLATION_COLOR if kind == "ablation" else "white"))
            )
            ls = "--" if kind in ("reg", "ablation") else "-"
            lw = 1.4 if kind == "win" else (1.1 if kind in ("reg", "ablation") else 0.5)
            ax.barh(y, seg_t, height=bar_h, color=SEG, edgecolor="white", linewidth=0.35, zorder=3)
            ax.barh(y, pose_t, left=seg_t, height=bar_h, color=POSE, edgecolor="white", linewidth=0.35, zorder=3)
            ax.barh(y, rate_t, left=seg_t + pose_t, height=bar_h, color=RATE, edgecolor="white", linewidth=0.35, zorder=3)
            if kind in ("win", "reg", "ablation"):
                ax.barh(y, tot, height=bar_h + 0.03, facecolor="none", edgecolor=ec,
                        linestyle=ls, linewidth=lw, zorder=4)
            fw = "bold" if kind in ("win", "reg") else "normal"
            col = (
                OK if kind == "win"
                else (POSE if kind == "reg" else (ABLATION_COLOR if kind == "ablation" else INK))
            )
            extra = (
                "  (best)" if kind == "win"
                else ("  (multi-knob)" if kind == "reg"
                      else ("  (RDO maps + v2 pose)" if kind == "ablation" else ""))
            )
            ax.text(tot + 0.08, y, f"{tot:.3f}{extra}", va="center", ha="left",
                    fontsize=6.9, fontweight=fw, color=col)

    ax.set_yticks(y_pos)
    ax.set_yticklabels([r[0] for r in rows], fontsize=7.4)
    for idx_lbl, tick_lbl in enumerate(ax.get_yticklabels()):
        kind = rows[idx_lbl][6]
        if kind == "win":
            tick_lbl.set_fontweight("bold")
            tick_lbl.set_color(OK)
        elif kind == "reg":
            tick_lbl.set_color(POSE)
        elif kind == "ablation":
            tick_lbl.set_color(ABLATION_COLOR)
    ax.set_xlim(0, 5.55)
    ax.set_ylim(y_pos[-1] - 0.65, y_pos[0] + 0.68)
    ax.set_xlabel("Reconstructed score  (100·SegNet + √(10·PoseNet) + 25·Rate; lower is better)")
    ax.set_title("A. Reconstructed Score Breakdown", loc="left", pad=8)
    ax.grid(axis="y", visible=False)
    ax.legend(
        handles=[
            mpatches.Patch(color=SEG, label="SegNet term"),
            mpatches.Patch(color=POSE, label="PoseNet term"),
            mpatches.Patch(color=RATE, label="Rate term"),
            mpatches.Patch(facecolor="none", edgecolor=ABLATION_COLOR, linestyle="--", linewidth=1.1, label="Controlled ablation"),
            mpatches.Patch(facecolor="none", edgecolor=OK, linestyle="--", linewidth=1.1, label="External ref"),
        ],
        loc="center right", bbox_to_anchor=(0.985, 0.39), ncol=1, fontsize=6.6,
    )

    # Right panel: Log-log Pareto Archive KB vs Reconstructed Score
    hevc_pts = [
        ("GOP 1", gop1["archive_bytes"] / 1000.0, g1_tot),
        ("CRF 26", grid26["archive_bytes"] / 1000.0, g26_tot),
        ("CRF 28", grid28["archive_bytes"] / 1000.0, g28_tot),
        ("GOP 16", gop16["archive_bytes"] / 1000.0, g16_tot),
        ("CRF 30", grid30["archive_bytes"] / 1000.0, g30_tot),
    ]
    sem_pts = [
        ("v1", v1["archive_bytes"] / 1000.0, v1_tot),
        ("v2", v2["archive_bytes"] / 1000.0, v2_tot),
        ("v2_rdo", v2r["archive_bytes"] / 1000.0, vr_tot),
    ]
    fp_pt = (v2r_fp["archive_bytes"] / 1000.0, fp_tot)
    v3_pt = (v3["archive_bytes"] / 1000.0, v3_tot)

    ax_p.plot([p[1] for p in sem_pts], [p[2] for p in sem_pts], color=OK, linewidth=1.5, zorder=2, alpha=0.85)
    ax_p.plot([sem_pts[-1][1], v3_pt[0]], [sem_pts[-1][2], v3_pt[1]], color=POSE, linewidth=1.1, linestyle="--", zorder=2)

    hevc_offsets = {
        "GOP 1": (-6, 8, "right"),
        "CRF 26": (0, 9, "center"),
        "CRF 28": (4, -14, "left"),
        "GOP 16": (0, 8, "center"),
        "CRF 30": (-4, -14, "center"),
    }
    for nm, kb, sc in hevc_pts:
        ax_p.scatter(kb, sc, s=50, color=HEVC, edgecolor="white", linewidth=0.8, zorder=4)
        ox, oy, ha = hevc_offsets[nm]
        ax_p.annotate(nm, (kb, sc), xytext=(ox, oy), textcoords="offset points",
                      fontsize=6.7, color=HEVC, ha=ha, fontweight="bold" if nm in ("CRF 26", "GOP 1") else "normal")

    for nm, kb, sc in sem_pts[:-1]:
        ax_p.scatter(kb, sc, s=52, color=SEG, edgecolor="white", linewidth=0.8, zorder=4)
        ox, oy, ha = (-10, 4, "right") if nm == "v1" else (-10, -4, "right")
        ax_p.annotate(nm, (kb, sc), xytext=(ox, oy), textcoords="offset points",
                      ha=ha, va="center", fontsize=6.9, color=SEG, fontweight="bold")

    ax_p.scatter(fp_pt[0], fp_pt[1], s=48, marker="s", color=ABLATION_FILL, edgecolor=ABLATION_COLOR,
                 linewidth=1.1, zorder=5)
    ax_p.annotate("v2_rdo\nfrozen pose", fp_pt, xytext=(14, 3), textcoords="offset points",
                  ha="left", va="center", fontsize=6.3, color=ABLATION_COLOR, fontweight="bold",
                  arrowprops=dict(arrowstyle="-", color=ABLATION_COLOR, lw=0.7))

    ax_p.scatter(sem_pts[-1][1], sem_pts[-1][2], s=145, marker="*", color=OK, edgecolor=INK, linewidth=0.7, zorder=6)
    ax_p.annotate(f"v2_rdo ★\n{vr_tot:.3f} ({v2r['archive_bytes']/1000:.1f} KB)",
                  (sem_pts[-1][1], sem_pts[-1][2]),
                  xytext=(14, -30), textcoords="offset points", fontsize=6.9, fontweight="bold", color=OK,
                  bbox=dict(boxstyle="round,pad=0.25", facecolor=OK_FILL, edgecolor=OK, lw=0.7),
                  arrowprops=dict(arrowstyle="->", color=OK, lw=0.8))

    ax_p.scatter(v3_pt[0], v3_pt[1], s=56, marker="X", color=POSE, edgecolor="white", linewidth=0.7, zorder=5)
    ax_p.annotate("v3 (reg.)", v3_pt, xytext=(9, 3), textcoords="offset points",
                  fontsize=6.8, color=POSE, fontweight="bold")

    for ref, off in ((REF_158, (8, 4)), (REF_160, (8, -9))):
        ax_p.scatter(ref["bytes"] / 1000.0, ref["score"], s=44, marker="D", facecolor="none",
                     edgecolor=OK, linewidth=1.2, zorder=4)
        short = ref["label"].split()[0]
        ax_p.annotate(f"{short} ({ref['score']:.3f})", (ref["bytes"] / 1000.0, ref["score"]),
                      xytext=off, textcoords="offset points", fontsize=6.5, color=OK)

    ax_p.annotate(
        f"{r_crf:.2f}× score ratio vs CRF 26\n{r_gop1:.2f}× score ratio vs GOP 1",
        xy=(sem_pts[-1][1], sem_pts[-1][2]),
        xytext=(0.03, 0.855), textcoords="axes fraction",
        fontsize=6.5, fontweight="bold", color=INK,
        bbox=dict(boxstyle="round,pad=0.28", facecolor="#f8fafc", edgecolor=BORDER, lw=0.8),
        arrowprops=dict(arrowstyle="->", color=HEVC, lw=0.85, connectionstyle="arc3,rad=0.14", shrinkB=8),
    )

    ax_p.set_xscale("log")
    ax_p.set_yscale("log")
    ax_p.set_xlim(70, 3200)
    ax_p.set_ylim(0.045, 7.2)
    ax_p.set_xticks([100, 200, 500, 1000, 2000])
    ax_p.get_xaxis().set_major_formatter(mticker.ScalarFormatter())
    ax_p.set_yticks([0.1, 0.5, 1.0, 3.0, 5.0])
    ax_p.get_yaxis().set_major_formatter(mticker.ScalarFormatter())
    ax_p.grid(True, which="both", color=GRID, linewidth=0.5)
    ax_p.set_xlabel("Archive Size (KB, decimal, log scale)")
    ax_p.set_ylabel("Reconstructed score (log scale, lower is better)")
    ax_p.set_title("B. Rate–Score Pareto Frontier", loc="left", pad=8)

    add_figure_header(
        fig,
        f"Semantic Codec Reaches {r_crf:.2f}× Score Ratio Below Best Local HEVC (CRF 26)",
        f"Reconstructed score breakdown (gop1_cpu.json included) and controlled RDO+frozen-pose ablation (0.765 vs 0.678)",
        title_size=11.4,
        subtitle_size=7.9,
    )
    add_figure_footer(
        fig,
        "Sources: gop1_cpu.json (Seg 0.94703, Pose 1.99635, Rate 1.49731), gop16.json, grid*.json, "
        "semantic_{v1,v2,v2_rdo,v2_rdo_frozen_pose,v3}_eval.json. Ratios are reconstructed score ratios (higher = larger reduction).",
        fontsize=6.6,
    )
    save_png_quantized(fig, out_dir / "fig01_score_progression.png")


# ---------------------------------------------------------------------------
# Fig 02: Byte vs Score budget inversion
# ---------------------------------------------------------------------------
def make_fig02(results_dir: Path, out_dir: Path) -> None:
    pack = load_json(results_dir / "semantic_v2_rdo_pack.json")
    ev = load_json(results_dir / "semantic_v2_rdo_eval.json")

    zip_b = int(pack["zip_bytes"])
    sec_sum = int(pack["sections_sum_bytes"])
    hdr_b = int(pack["container_overhead_bytes"])
    zip_sav = int(pack["zip_overhead_bytes"])

    byte_parts = [
        ("maps", int(pack["maps_bytes"]), RATE_FILL, INK),
        ("even_weights", int(pack["even_weights_bytes"]), POSE, "white"),
        ("pose_codes", int(pack["pose_codes_bytes"]), "#fb7185", INK),
        ("renderer", int(pack["renderer_bytes"]), SEG, "white"),
    ]
    byte_total = float(sum(v for _, v, _, _ in byte_parts))

    seg_t, pose_t, rate_t, score_total = score_terms_from_any(ev)
    score_parts = [
        ("PoseNet", pose_t, POSE, "white"),
        ("Rate", rate_t, RATE, "white"),
        ("SegNet", seg_t, SEG, "white"),
    ]

    fig = plt.figure(figsize=(10.0, 4.3))
    fig.subplots_adjust(left=0.035, right=0.965, top=0.825, bottom=0.125)
    ax = fig.add_subplot(111)
    ax.set_xlim(-1.0, 108.5)
    ax.set_ylim(-0.74, 1.84)
    ax.axis("off")

    y_top, y_bot, bh = 1.06, 0.04, 0.44

    maps_pct = 100.0 * pack["maps_bytes"] / byte_total
    pose_bytes = int(pack["even_weights_bytes"]) + int(pack["pose_codes_bytes"])
    pose_bytes_pct = 100.0 * pose_bytes / byte_total
    pose_score_pct = 100.0 * pose_t / score_total
    lev = pose_score_pct / pose_bytes_pct

    ribbon = mpatches.Polygon(
        [
            (maps_pct, y_top - bh / 2),
            (maps_pct + pose_bytes_pct, y_top - bh / 2),
            (pose_score_pct, y_bot + bh / 2),
            (0.0, y_bot + bh / 2),
        ],
        closed=True, facecolor=POSE_FILL, edgecolor=POSE, alpha=0.14, linewidth=1.0, zorder=1,
    )
    ax.add_patch(ribbon)

    zip_sign = "−" if zip_sav < 0 else "+"
    ax.text(
        0.0, y_top + bh / 2 + 0.25,
        f"Archive Bytes — {sec_sum:,} B sections + {hdr_b} B SMVC header {zip_sign} {abs(zip_sav)} B ZIP deflate = {zip_b:,} B",
        fontsize=8.6, fontweight="bold", color=INK, va="bottom",
    )

    left = 0.0
    for nm, val, col, tc in byte_parts:
        pct = 100.0 * val / byte_total
        ax.barh(y_top, pct, left=left, height=bh, color=col, edgecolor="white", linewidth=1.2, zorder=3)
        mid = left + pct / 2.0
        if nm == "maps":
            ax.text(mid, y_top, f"maps\n{val:,} B ({pct:.1f}%)",
                    ha="center", va="center", fontsize=8.1, fontweight="bold", color=tc, zorder=4)
        elif nm == "even_weights":
            ax.annotate(
                f"even_weights\n{val:,} B ({pct:.1f}%)",
                xy=(mid, y_top + bh / 2),
                xytext=(mid - 3.6, y_top + bh / 2 + 0.085),
                ha="center", va="bottom", fontsize=6.6, color=POSE, fontweight="bold",
                arrowprops=dict(arrowstyle="-", color=POSE, lw=0.7),
            )
        elif nm == "pose_codes":
            ax.annotate(
                f"pose_codes {pct:.1f}% ({val:,} B)",
                xy=(mid, y_top - bh / 2),
                xytext=(92.2, y_top - bh / 2 - 0.12),
                ha="center", va="top", fontsize=6.5, color="#be123c", fontweight="bold",
                arrowprops=dict(arrowstyle="-", color="#be123c", lw=0.7),
            )
        elif nm == "renderer":
            ax.text(
                left + pct + 0.65, y_top,
                f"renderer\n{val:,} B\n({pct:.1f}%)",
                ha="left", va="center", fontsize=6.7, color=SEG, fontweight="bold", linespacing=1.25,
            )
        left += pct

    ax.text(
        0.0, y_bot - bh / 2 - 0.12,
        f"Reconstructed Score — {score_total:.5f}  (100·SegNet + √(10·PoseNet) + 25·Rate)",
        fontsize=8.6, fontweight="bold", color=INK, va="top",
    )

    left = 0.0
    for nm, val, col, tc in score_parts:
        pct = 100.0 * val / score_total
        ax.barh(y_bot, pct, left=left, height=bh, color=col, edgecolor="white", linewidth=1.2, zorder=3)
        mid = left + pct / 2.0
        if nm == "PoseNet":
            ax.text(mid, y_bot, f"{nm}\n{val:.4f} ({pct:.1f}%)",
                    ha="center", va="center", fontsize=8.1, fontweight="bold", color=tc, zorder=4)
        else:
            ax.text(mid, y_bot, f"{nm}\n{val:.4f}\n({pct:.1f}%)",
                    ha="center", va="center", fontsize=7.0, fontweight="bold", color=tc,
                    linespacing=1.18, zorder=4)
        left += pct

    ax.text(
        50.0, (y_top + y_bot) / 2.0 + 0.01,
        f"Budget Inversion:  {pose_bytes_pct:.1f}% of bytes ({pose_bytes:,} B)  →  "
        f"{pose_score_pct:.1f}% of score  ({lev:.1f}× leverage)",
        ha="center", va="center", fontsize=8.0, fontweight="bold", color="#9f1239",
        bbox=dict(boxstyle="round,pad=0.36", facecolor="#fff1f2", edgecolor=POSE, lw=1.05),
        zorder=5,
    )

    ax.text(
        53.5, -0.57,
        "Marginal exchange rates in semantic_v2_rdo:  1 SegNet pixel error ≈ 1.27 compressed bytes  ·  "
        "PoseNet enters via √(10·MSE), amplifying rare high-error pairs.\n"
        "Maps consume 88.3% of section bytes (170,717 B) while the entire archive contributes 19.0% of the score via Rate (0.1288).",
        ha="center", va="center", fontsize=6.9, color=MUTED, linespacing=1.35,
        bbox=dict(boxstyle="round,pad=0.34", facecolor="#f8fafc", edgecolor=BORDER, lw=0.75),
    )

    add_figure_header(
        fig,
        "Byte-vs-Score Inversion in semantic_v2_rdo: Pose Carries 66.7% of Score on 8.7% of Bytes",
        "Exact section byte bridge (maps, even_weights, pose_codes, renderer) mapped against reconstructed score share",
        title_size=11.0,
        subtitle_size=7.9,
    )
    add_figure_footer(
        fig,
        "Sources: semantic_v2_rdo_pack.json & semantic_v2_rdo_eval.json (Slurm 3767). "
        "Percentages on top bar are shares of 193,442 B section sum; bottom bar shares sum to 0.67789.",
        fontsize=6.6,
    )
    save_png_quantized(fig, out_dir / "fig02_byte_vs_score_budget.png")


# ---------------------------------------------------------------------------
# Fig 03: Deterministic decoder architecture schematic
# ---------------------------------------------------------------------------
def make_fig03(results_dir: Path, cache: dict[str, Any], out_dir: Path) -> None:
    pack = load_json(results_dir / "semantic_v2_rdo_pack.json")
    ev = load_json(results_dir / "semantic_v2_rdo_eval.json")
    ver = load_json(results_dir / "semantic_winner_verify.json")

    cpu_sec = float(ver["cpu_only_check"]["cpu_decode_seconds"])
    inf_sec = float(ver["inflate_seconds"])
    raw_gb = float(ver["raw_bytes"]) / 1e9
    sec_sum = float(pack["sections_sum_bytes"])
    dith = cache.get("dither_stats") or {}

    fig = plt.figure(figsize=(10.5, 4.2))
    fig.subplots_adjust(left=0.015, right=0.985, top=0.835, bottom=0.035)
    ax = fig.add_subplot(111)
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 42)
    ax.axis("off")

    def box(
        x: float, y: float, w: float, h: float,
        title: str, body: str, fc: str, ec: str, title_c: str = INK,
    ) -> None:
        patch = mpatches.FancyBboxPatch(
            (x, y), w, h, boxstyle="round,pad=0.35,rounding_size=1.1",
            facecolor=fc, edgecolor=ec, linewidth=1.3, zorder=3,
        )
        ax.add_patch(patch)
        ax.text(x + w / 2, y + h - 1.75, title, ha="center", va="top",
                fontsize=7.6, fontweight="bold", color=title_c, zorder=4)
        ax.text(x + w / 2, y + (h - 2.95) / 2, body, ha="center", va="center",
                fontsize=6.45, color=INK, linespacing=1.33, zorder=4)

    def arrow(x1: float, y1: float, x2: float, y2: float, col: str = MUTED) -> None:
        ax.annotate(
            "", xy=(x2, y2), xytext=(x1, y1),
            arrowprops=dict(arrowstyle="-|>,head_length=0.52,head_width=0.30", color=col, lw=1.25),
            zorder=2,
        )

    for cx, label in [
        (10.8, "1. COMPRESSED ARCHIVE"),
        (40.2, "2. DETERMINISTIC DECODER"),
        (67.3, "3. RAW RGB STREAM"),
        (89.0, "4. FROZEN SCORER"),
    ]:
        ax.text(cx, 39.6, label, ha="center", va="center", fontsize=6.9, fontweight="bold", color=MUTED)

    outer = mpatches.FancyBboxPatch(
        (1.6, 7.6), 18.4, 29.5, boxstyle="round,pad=0.35,rounding_size=1.2",
        facecolor="#fffbeb", edgecolor=RATE, linewidth=1.35, zorder=2,
    )
    ax.add_patch(outer)
    ax.text(10.8, 35.8, f"archive.zip\n{pack['zip_bytes']:,} B", ha="center", va="top",
            fontsize=7.9, fontweight="bold", color="#92400e", zorder=4)

    streams = [
        ("maps", f"{pack['maps_bytes']:,} B ({100*pack['maps_bytes']/sec_sum:.1f}%)", 25.4, "#fef3c7", RATE),
        ("renderer", f"{pack['renderer_bytes']:,} B ({100*pack['renderer_bytes']/sec_sum:.1f}%)", 19.9, "#e0f2fe", SEG),
        ("even_weights", f"{pack['even_weights_bytes']:,} B ({100*pack['even_weights_bytes']/sec_sum:.1f}%)", 14.4, "#ffe4e6", POSE),
        ("pose_codes", f"{pack['pose_codes_bytes']:,} B ({100*pack['pose_codes_bytes']/sec_sum:.1f}%)", 8.9, "#ffe4e6", "#be123c"),
    ]
    for sn, sb, sy, sfc, sec in streams:
        p = mpatches.FancyBboxPatch(
            (2.55, sy), 16.5, 4.35, boxstyle="round,pad=0.14,rounding_size=0.6",
            facecolor=sfc, edgecolor=sec, linewidth=1.0, zorder=3,
        )
        ax.add_patch(p)
        ax.text(10.8, sy + 2.18, f"{sn}\n{sb}", ha="center", va="center",
                fontsize=6.3, fontweight="bold", color=INK, linespacing=1.18, zorder=4)

    box(
        25.8, 28.4, 28.8, 8.6,
        "libmap_coder.so  (Pure C99 · CPU-Only)",
        f"Exact integer arithmetic coder (top-down)\n"
        f"Runs on CPU in BOTH GPU & CPU inflate ({cpu_sec:.2f} s)\n"
        f"No floats · bit-exact → 600×384×512 uint8 maps",
        "#fffbeb", RATE, "#92400e",
    )
    box(
        25.8, 17.9, 28.8, 8.4,
        "w32 INT8 Dilated CNN + Dither  (GPU / CPU)",
        "6,467 params · dilations [1, 2, 4] · 8-bit sym.\n"
        "Odd 384×512 → disjoint 2×2 bilinear\n"
        "inversion → 874×1164 uint8 RGB",
        "#e0f2fe", SEG, "#0369a1",
    )
    box(
        25.8, 7.6, 28.8, 8.2,
        "Even-Frame Warp/Basis Decoder  (GPU / CPU)",
        "11,557 params · code_dim=8 · 12-bit codes\n"
        "code_proj enabled · warp + 12 basis + res.\n"
        "→ Even 874×1164 uint8 RGB (from odd)",
        "#ffe4e6", POSE, "#9f1239",
    )

    arrow(20.3, 27.6, 25.3, 32.5, RATE)
    arrow(20.3, 22.1, 25.3, 22.1, SEG)
    arrow(20.3, 16.6, 25.3, 12.6, POSE)
    arrow(20.3, 11.0, 25.3, 10.2, "#be123c")
    arrow(40.2, 28.0, 40.2, 26.6, MUTED)
    arrow(40.2, 17.5, 40.2, 16.1, MUTED)

    box(
        59.3, 14.8, 16.0, 15.8,
        "600 RGB Pairs",
        f"1,200 frames\n874 × 1,164 × 3 uint8\n{raw_gb:.2f} GB raw\n\n"
        f"GPU inflate: {inf_sec:.2f} s\n(incl. CPU C99 maps)\nTF32=0 · deterministic",
        "#ecfdf5", OK, "#047857",
    )
    arrow(55.0, 22.1, 58.9, 24.4, SEG)
    arrow(55.0, 12.0, 58.9, 19.6, POSE)

    box(
        79.8, 24.4, 18.4, 9.8,
        "Frozen SegNet",
        f"Odd frame (384×512)\ndist: {ev['segnet_distortion']:.5f}\nterm: {ev['segnet_term']:.4f} (14.3%)",
        "#f0f9ff", SEG, "#0369a1",
    )
    box(
        79.8, 12.4, 18.4, 9.8,
        "Frozen PoseNet",
        f"Even + Odd pair\ndist: {ev['posenet_distortion']:.5f}\nterm: {ev['posenet_term']:.4f} (66.7%)",
        "#fff1f2", POSE, "#9f1239",
    )
    box(
        79.8, 5.2, 18.4, 5.3,
        f"Score: {ev['score_exact']:.5f}",
        f"rate term: {ev['rate_term']:.4f} (19.0%)",
        "#f8fafc", INK, INK,
    )
    arrow(75.7, 25.0, 79.4, 29.0, SEG)
    arrow(75.7, 20.0, 79.4, 17.5, POSE)

    dith_note = ""
    rt = dith.get("disjoint_2x2_rt")
    nv = dith.get("naive_uint8_round")
    if rt and nv:
        dith_note = f"  |  Dither 2×2 RT MAE {rt['mean_abs']:.3f} vs naive uint8 {nv['mean_abs']:.3f}"
    ax.text(
        50.0, 2.2,
        f"Clean-inflate verified (Slurm {ver['slurm_job_id']}):  SMVC v1 hdr +112 B  ·  "
        f"raw_sha256 {ver['raw_sha256'][:12]}…  ·  "
        f"maps_sha256 {ver['decoded_maps_sha256_gpu'][:12]}… (CPU = GPU exact){dith_note}",
        ha="center", va="center", fontsize=6.4, color=MUTED,
        bbox=dict(boxstyle="round,pad=0.30", facecolor="#ffffff", edgecolor=BORDER, lw=0.75),
    )

    add_figure_header(
        fig,
        "Self-Contained Semantic Decoder Pipeline (Zero Videos or Weights at Inflate)",
        "semantic_v2_rdo in submissions/semantic_v1/ container · libmap_coder.so runs pure C99 on CPU in both GPU and CPU inflate",
        title_size=11.1,
        subtitle_size=7.8,
    )
    save_png_quantized(fig, out_dir / "fig03_codec_architecture.png")


# ---------------------------------------------------------------------------
# Fig 04: Bit-cost spatial map & Lorenz/CDF (JPG)
# ---------------------------------------------------------------------------
def make_fig04(results_dir: Path, cache: dict[str, Any], frames_dir: Path | None, out_dir: Path) -> None:
    bcc = cache["bit_cost_cdf"]
    rep_idx = int(cache["meta"]["rep_frame"])
    bundle = load_frame_bundle(frames_dir, "rep")

    e02_bnd_pct = 100.0 * float(load_json(results_dir / "E02-E05.json")["E02"]["groups"]["boundary"]["bit_share"])
    actual_bnd_px = float(bcc["boundary_px_pct"])
    actual_bnd_bits = float(bcc["boundary_bits_pct"])

    fig = plt.figure(figsize=(10.5, 5.5))
    # Left 56%: top row (a) semantic map + (b) bit-cost heatmap; bottom row (c) wide 3x horizon+vehicle zoom.
    # Right 44%: tall (d) Lorenz curve with generous breathing room for proxy vs C-coder annotations.
    fig.subplots_adjust(left=0.032, right=0.968, top=0.81, bottom=0.105, hspace=0.34, wspace=0.22)
    outer = GridSpec(1, 2, figure=fig, width_ratios=[1.22, 1.0], wspace=0.22)
    left_gs = outer[0, 0].subgridspec(2, 2, hspace=0.30, wspace=0.14)
    ax_a = fig.add_subplot(left_gs[0, 0])
    ax_b = fig.add_subplot(left_gs[0, 1])
    ax_c = fig.add_subplot(left_gs[1, :])
    ax_d = fig.add_subplot(outer[0, 1])

    if bundle is not None:
        lmap = bundle["map"]
        bc = bundle["bit_cost"]
        # Wide horizon + right-vehicle strip for panel (c) so both lanes and vehicle edges show clearly.
        zy0, zy1 = 152, 298
        zx0, zx1 = 56, 504

        ax_a.imshow(colorize_map(lmap), interpolation="nearest")
        ax_a.add_patch(mpatches.Rectangle(
            (zx0, zy0), zx1 - zx0, zy1 - zy0,
            fill=False, edgecolor="white", linewidth=1.35, linestyle="--",
        ))
        ax_a.set_xticks([]); ax_a.set_yticks([]); ax_a.grid(False)
        ax_a.set_title(f"(a) Semantic Map (fr. {rep_idx})", loc="left", fontsize=8.4, pad=5)
        ax_a.legend(
            handles=[
                mpatches.Patch(color=CLASS_COLORS_HEX[k], label=CLASS_NAMES[k].split(" (")[0])
                for k in range(5)
            ],
            loc="lower left", ncol=3, fontsize=5.3, handlelength=0.85,
            borderpad=0.25, columnspacing=0.5, labelspacing=0.25,
        )

        im_b = ax_b.imshow(bc, cmap="magma", vmin=0.0, vmax=6.0, interpolation="nearest")
        ax_b.add_patch(mpatches.Rectangle(
            (zx0, zy0), zx1 - zx0, zy1 - zy0,
            fill=False, edgecolor="#38bdf8", linewidth=1.35, linestyle="--",
        ))
        ax_b.set_xticks([]); ax_b.set_yticks([]); ax_b.grid(False)
        ax_b.set_title(f"(b) Bit Cost ({bc.sum()/8:.1f} B)", loc="left", fontsize=8.4, pad=5)
        cb = fig.colorbar(im_b, ax=ax_b, fraction=0.048, pad=0.03)
        cb.set_label("bits/px [0, 6]", fontsize=6.4)
        cb.ax.tick_params(labelsize=6.0)

        crop_bc = bc[zy0:zy1, zx0:zx1]
        crop_m = colorize_map(lmap[zy0:zy1, zx0:zx1])
        ax_c.imshow(crop_m * 0.42 + 0.08, interpolation="nearest")
        cmap_rgba = plt.cm.magma(np.clip(crop_bc / 5.5, 0.0, 1.0))
        cmap_rgba[..., 3] = np.clip(crop_bc / 3.8, 0.0, 0.96)
        ax_c.imshow(cmap_rgba, interpolation="nearest")
        ax_c.set_xticks([]); ax_c.set_yticks([]); ax_c.grid(False)
        ax_c.set_title(
            f"(c) Horizon & Vehicle Zoom  (y={zy0}–{zy1}, x={zx0}–{zx1}: {crop_bc.sum()/8:.1f} B)",
            loc="left", fontsize=8.4, pad=5,
        )
        ax_c.text(
            0.015, 0.07,
            "Bit cost concentrates strictly on 4-neighbor class boundaries & thin lane edges",
            transform=ax_c.transAxes, fontsize=6.3, color="white",
            bbox=dict(boxstyle="round,pad=0.26", facecolor="#0f172a", edgecolor="none", alpha=0.76),
        )
    else:
        draw_placeholder(ax_a, "(a) Semantic Map", f"Pass --frames-dir for frame {rep_idx}")
        draw_placeholder(ax_b, "(b) Bit Cost Heatmap", "Per-pixel cost from bit_cost_map.npy")
        draw_placeholder(ax_c, "(c) Horizon & Vehicle Zoom", "Shows boundary sparsity along lanes & vehicles")

    pts = np.asarray(bcc["lorenz_points"], dtype=np.float64)
    top_px_pct = 100.0 * (1.0 - pts[:, 0])
    top_bit_pct = 100.0 * (1.0 - pts[:, 1])
    order = np.argsort(top_px_pct)
    x_pct = top_px_pct[order]
    y_pct = top_bit_pct[order]

    ax_d.plot(x_pct, y_pct, color=RATE, linewidth=2.0, zorder=4,
              label="Actual C-coder bit_cost_map.npy (117.96M px)")
    ax_d.fill_between(x_pct, 0, y_pct, color=RATE_FILL, alpha=0.16, zorder=2)
    ax_d.plot([0, 3], [0, 3], color=DEAD, linestyle=":", linewidth=1.0, zorder=1, label="Uniform baseline")

    gt1_px, gt1_b = float(bcc["pct_gt_1bit"]), float(bcc["bits_gt_1bit_pct"])
    gt3_px, gt3_b = float(bcc["pct_gt_3bit"]), float(bcc["bits_gt_3bit_pct"])

    ax_d.scatter([gt3_px, gt1_px], [gt3_b, gt1_b], s=42, color=POSE, edgecolor="white", linewidth=0.8, zorder=5)
    ax_d.annotate(
        f">3 bits/px\n{gt3_px:.2f}% px → {gt3_b:.1f}% bits",
        xy=(gt3_px, gt3_b), xytext=(gt3_px + 0.42, gt3_b - 9.0),
        fontsize=6.9, color=INK, fontweight="bold",
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.8),
    )
    ax_d.annotate(
        f">1 bit/px\n{gt1_px:.2f}% px → {gt1_b:.1f}% bits",
        xy=(gt1_px, gt1_b), xytext=(gt1_px + 0.48, gt1_b - 6.0),
        fontsize=6.9, color=INK, fontweight="bold",
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.8),
    )

    # Actual C-coder boundary point vs E02 ideal proxy (exact y-values; dashed ref + arrow avoid hiding marker)
    ax_d.plot([actual_bnd_px - 0.36, actual_bnd_px + 0.36], [e02_bnd_pct, e02_bnd_pct],
              color=HEVC, linestyle="--", linewidth=1.25, zorder=4,
              label=f"E02 ideal proxy ({e02_bnd_pct:.2f}% at 2.16% px)")
    ax_d.scatter([actual_bnd_px], [actual_bnd_bits], s=46, marker="D", color=SEG,
                 edgecolor="white", linewidth=0.8, zorder=6)
    ax_d.annotate(
        f"E02 ideal proxy: {e02_bnd_pct:.2f}%",
        xy=(actual_bnd_px + 0.14, e02_bnd_pct),
        xytext=(actual_bnd_px + 0.06, 95.6),
        fontsize=6.4, color=HEVC, fontweight="bold", ha="center", va="bottom",
        arrowprops=dict(arrowstyle="->", color=HEVC, lw=0.75),
    )
    ax_d.annotate(
        f"4-neighbor boundaries ({actual_bnd_px:.2f}% px)\n"
        f"Actual C-coder: {actual_bnd_bits:.2f}% of bits\n"
        f"E02 ideal proxy: {e02_bnd_pct:.2f}%  (Δ −{e02_bnd_pct - actual_bnd_bits:.2f} pp)",
        xy=(actual_bnd_px, actual_bnd_bits),
        xytext=(1.78, 43.0),
        fontsize=6.65, color=SEG, fontweight="bold", ha="center",
        bbox=dict(boxstyle="round,pad=0.30", facecolor="#f0f9ff", edgecolor=SEG, lw=0.75),
        arrowprops=dict(arrowstyle="->", color=SEG, lw=0.85),
    )

    ax_d.set_xlim(-0.05, 3.0)
    ax_d.set_ylim(0, 102)
    ax_d.set_xlabel("Top X% Highest-Cost Pixels  (out of 117,964,800 pixels)")
    ax_d.set_ylabel("Share of Total Estimated Bits (%)")
    ax_d.set_title("(d) Tail Bit Concentration (Lorenz, Top 3% Px)", loc="left", fontsize=8.4, pad=5)
    ax_d.legend(loc="lower right", fontsize=6.45)

    add_figure_header(
        fig,
        f"Extreme Sparsity in Semantic Map Coding: {actual_bnd_px:.2f}% Boundary Pixels Carry {actual_bnd_bits:.2f}% of Bits",
        f"Spatial bit cost on frame {rep_idx} (left) vs corpus-wide Lorenz concentration: actual C-coder ({actual_bnd_bits:.2f}%) vs E02 ideal proxy ({e02_bnd_pct:.2f}%)",
        title_size=11.1,
        subtitle_size=7.7,
    )
    add_figure_footer(
        fig,
        "Sources: semantic_v1_map_bench.json / bit_cost_map.npy (actual C99 coder, 117,964,800 px) and E02-E05.json (E02 ideal log-loss proxy). "
        "Boundary = 4-neighbor class transitions (both sides).",
        fontsize=6.6,
    )
    save_jpg_progressive(fig, out_dir / "fig04_bit_cost_spatial_map.jpg", quality=88)


# ---------------------------------------------------------------------------
# Fig 05: Map coder per-frame bytes & empirical scan-direction reversal
# ---------------------------------------------------------------------------
def make_fig05(results_dir: Path, cache: dict[str, Any], out_dir: Path) -> None:
    mb = load_json(results_dir / "semantic_v1_map_bench.json")
    e05 = load_json(results_dir / "E02-E05.json")["E05"]
    bpf = np.asarray(cache["map_bytes_per_frame"], dtype=np.float64)
    frames = np.arange(len(bpf))

    mean_b = float(mb["modes"]["top_down"]["bytes_per_frame"])
    est_b = float(mb["bit_cost_est_bytes"])
    diff_b = float(mb["bit_cost_diff_bytes"])
    td_b = int(mb["modes"]["top_down"]["bytes"])
    bu_b = int(mb["modes"]["bottom_up"]["bytes"])
    actual_delta = bu_b - td_b
    proxy_delta = -float(e05["bottom_up_savings_proxy_bytes"])
    swing = actual_delta - proxy_delta

    fig = plt.figure(figsize=(10.0, 4.4))
    gs = GridSpec(1, 2, figure=fig, width_ratios=[1.34, 1.0])
    fig.subplots_adjust(left=0.068, right=0.972, top=0.80, bottom=0.155, wspace=0.22)
    ax_l = fig.add_subplot(gs[0, 0])
    ax_r = fig.add_subplot(gs[0, 1])

    ax_l.plot(frames, bpf, color=RATE, linewidth=1.05, alpha=0.92, zorder=3,
              label="Estimated bytes / frame (bit_cost_map.npy)")
    ax_l.fill_between(frames, mean_b, bpf, where=(bpf >= mean_b), color=RATE_FILL, alpha=0.18, interpolate=True)
    ax_l.axhline(mean_b, color=INK, linestyle="--", linewidth=1.1, zorder=4,
                 label=f"Mean: {mean_b:.1f} B/frame (exact stream)")

    pk = int(bpf.argmax())
    lo = int(bpf.argmin())
    ax_l.scatter([pk, lo], [bpf[pk], bpf[lo]], s=30, color=[POSE, OK], edgecolor="white", linewidth=0.6, zorder=5)
    ax_l.annotate(
        f"Peak #{pk}: {bpf[pk]:.0f} B",
        xy=(pk, bpf[pk]), xytext=(pk + 24, bpf[pk] - 10),
        fontsize=6.9, color=POSE, fontweight="bold", va="center",
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.8),
    )
    ax_l.annotate(
        f"Min #{lo}: {bpf[lo]:.0f} B",
        xy=(lo, bpf[lo]), xytext=(lo + 52, bpf[lo] - 15),
        fontsize=6.9, color=OK, fontweight="bold", va="center",
        arrowprops=dict(arrowstyle="->", color=OK, lw=0.8),
    )

    ax_l.set_xlim(-8, 608)
    ax_l.set_ylim(162, 505)
    ax_l.set_xlabel("Frame Index  (0..599)")
    ax_l.set_ylabel("Map Bytes per Frame")
    ax_l.set_title("A. Per-Frame Map Bit-Cost Across 600 Frames", loc="left", pad=8)
    ax_l.legend(loc="upper right", fontsize=6.7)

    labels = ["E05 Ideal Probe\n(log-loss proxy)", "Job 3758 C Kernel\n(exact integer coder)"]
    vals = [proxy_delta, actual_delta]
    cols = [DEAD, POSE]
    ax_r.bar([0, 1], vals, width=0.52, color=cols, edgecolor=INK, linewidth=0.75, zorder=3)
    ax_r.axhline(0, color=INK, linewidth=1.0, zorder=2)

    ax_r.text(0, proxy_delta - 220, f"{proxy_delta:,.0f} B\n(predicted gain)", ha="center", va="top",
              fontsize=7.3, fontweight="bold", color=MUTED)
    ax_r.text(1, actual_delta + 180, f"+{actual_delta} B\n(actual: worse)", ha="center", va="bottom",
              fontsize=7.3, fontweight="bold", color=POSE)

    ax_r.annotate(
        f"Reversal!\n+{swing:,.0f} B swing",
        xy=(0.94, actual_delta), xytext=(0.40, 1280),
        ha="center", va="center", fontsize=6.9, fontweight="bold", color=POSE,
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.9),
    )

    ax_r.set_xticks([0, 1])
    ax_r.set_xticklabels(labels, fontsize=7.5)
    ax_r.set_xlim(-0.52, 1.56)
    ax_r.set_ylim(-6950, 2050)
    ax_r.set_ylabel("Δ Bytes  (bottom_up − top_down;  <0 favors bottom_up)")
    ax_r.set_title("B. Scan-Direction Reversal & Parity Check", loc="left", pad=8)

    # Placed cleanly in empty bottom-right whitespace below bar 1 and clear of bar 0's label.
    ax_r.text(
        0.74, 0.35,
        f"Job 3758 C99 coder:\n"
        f"  top_down:  {td_b:,} B\n"
        f"  bottom_up: {bu_b:,} B\n"
        f"  Δ actual:  +{actual_delta} B\n"
        f"Estimator parity:\n"
        f"  est: {est_b:,.1f} B\n"
        f"  diff: {diff_b:+.1f} B",
        transform=ax_r.transAxes, ha="center", va="center", fontsize=6.35, color=INK,
        linespacing=1.32,
        bbox=dict(boxstyle="round,pad=0.34", facecolor="#f8fafc", edgecolor=BORDER, lw=0.8),
        family="DejaVu Sans Mono",
    )

    add_figure_header(
        fig,
        f"Exact Integer Map Coder Diagnostics: Top-Down Wins by {actual_delta} B Despite {proxy_delta:,.0f} B Ideal Proxy",
        "Per-frame bit-cost distribution (bit_cost_map.npy) and exact Job 3758 C99 scan-direction reversal vs E05 log-loss probe",
        title_size=10.8,
        subtitle_size=7.8,
    )
    add_figure_footer(
        fig,
        "Sources: semantic_v1_map_bench.json (Job 3758, exact integer arithmetic coder) & E02-E05.json (E05 proxy).",
        fontsize=6.6,
    )
    save_png_quantized(fig, out_dir / "fig05_map_coder_diagnostics.png")


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
def render_part1(
    results_dir: Path,
    cache: dict[str, Any],
    frames_dir: Path | None,
    out_dir: Path,
) -> None:
    apply_plate_style()
    out_dir.mkdir(parents=True, exist_ok=True)
    make_fig01(results_dir, out_dir)
    make_fig02(results_dir, out_dir)
    make_fig03(results_dir, cache, out_dir)
    make_fig04(results_dir, cache, frames_dir, out_dir)
    make_fig05(results_dir, cache, out_dir)


def main() -> None:
    ap = argparse.ArgumentParser(description="Render comma-lab figures 1–5.")
    ap.add_argument("--results", type=Path, default=DEFAULT_RESULTS_DIR)
    ap.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH)
    ap.add_argument("--frames-dir", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR)
    args = ap.parse_args()

    cache = load_json(args.cache)
    render_part1(args.results, cache, args.frames_dir, args.out)
    print(f"Rendered fig01..fig05 -> {args.out}")


if __name__ == "__main__":
    main()
