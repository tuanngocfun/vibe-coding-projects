#!/usr/bin/env python3
"""Part 3 flagship figures for comma-lab (fig11 & fig12).

Exports:
  render_part3(results_dir, cache, frames_dir, out_dir)

Dependencies: matplotlib, numpy, Pillow, Python stdlib only.
Zero hardcoded machine-local paths.
"""

from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.gridspec as gridspec
import matplotlib.patches as mpatches
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image

from fig_common import (
    AX_BG,
    BORDER,
    DEFAULT_CACHE_PATH,
    DEFAULT_OUT_DIR,
    DEFAULT_RESULTS_DIR,
    HEVC,
    INK,
    MUTED,
    OK,
    ORIGINAL_BYTES,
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
    draw_placeholder,
    load_json,
    save_jpg_progressive,
    save_png_quantized,
    score_terms_from_any,
)

# Coral mismatch overlay token (consistent with brief & palette).
MISMATCH_HEX = "#fb7185"
MISMATCH_RGB = np.array([251.0, 113.0, 133.0], dtype=np.float32)


def _format_size_mb_kb(n_bytes: int | float) -> str:
    if n_bytes >= 1_000_000:
        return f"{n_bytes / 1_000_000:.2f} MB"
    return f"{n_bytes / 1_000:.0f} KB"


def _load_rgb(path: Path) -> np.ndarray | None:
    if not path.is_file():
        return None
    return np.asarray(Image.open(path).convert("RGB"), dtype=np.float32)


def _load_npy(path: Path) -> np.ndarray | None:
    if not path.is_file():
        return None
    return np.load(path)


def _resize_mask_nearest(mask: np.ndarray, target_hw: tuple[int, int]) -> np.ndarray:
    th, tw = target_hw
    if mask.shape == (th, tw):
        return mask.astype(bool)
    pil_m = Image.fromarray(mask.astype(np.uint8) * 255)
    resized = pil_m.resize((tw, th), resample=Image.Resampling.NEAREST)
    return np.asarray(resized) > 127


def _overlay_seg_mismatch(
    rgb: np.ndarray,
    gt_map: np.ndarray | None,
    pred_map: np.ndarray | None,
    *,
    fill_alpha: float = 0.50,
    edge_alpha: float = 0.92,
) -> np.ndarray:
    """Blend semi-transparent coral mismatch pixels + 1px contour onto RGB."""
    out = rgb.copy()
    if gt_map is None or pred_map is None:
        return np.clip(out, 0, 255).astype(np.uint8)
    mask = gt_map != pred_map
    mask = _resize_mask_nearest(mask, rgb.shape[:2])
    if not np.any(mask):
        return np.clip(out, 0, 255).astype(np.uint8)

    # 4-neighbor interior erosion to isolate crisp boundary pixels (no cv2/scipy).
    padded = np.pad(mask, 1, mode="constant", constant_values=False)
    interior = (
        mask
        & padded[:-2, 1:-1]
        & padded[2:, 1:-1]
        & padded[1:-1, :-2]
        & padded[1:-1, 2:]
    )
    edge = mask & ~interior

    out[interior] = (1.0 - fill_alpha) * out[interior] + fill_alpha * MISMATCH_RGB
    out[edge] = (1.0 - edge_alpha) * out[edge] + edge_alpha * MISMATCH_RGB
    return np.clip(out, 0, 255).astype(np.uint8)


def _add_badge(
    ax: plt.Axes,
    text: str,
    *,
    border_color: str = "#ffffff",
    text_color: str = "#ffffff",
    bg_color: str = "#1c1917",
    bg_alpha: float = 0.80,
    fontsize: float = 6.9,
    x: float = 0.025,
    y: float = 0.042,
) -> None:
    ax.text(
        x, y, text,
        transform=ax.transAxes,
        ha="left", va="bottom",
        fontsize=fontsize, fontweight="bold", color=text_color,
        bbox=dict(
            boxstyle="round,pad=0.28,rounding_size=0.14",
            facecolor=bg_color, edgecolor=border_color,
            linewidth=0.85, alpha=bg_alpha,
        ),
        zorder=10,
    )


def _add_micro_tag(ax: plt.Axes, text: str, x: float, y: float = 0.945) -> None:
    ax.text(
        x, y, text,
        transform=ax.transAxes,
        ha="left", va="top",
        fontsize=6.2, fontweight="bold", color="#ffffff",
        bbox=dict(
            boxstyle="round,pad=0.20,rounding_size=0.10",
            facecolor="#1c1917", edgecolor="none", alpha=0.68,
        ),
        zorder=9,
    )


def _style_image_ax(ax: plt.Axes, edge_color: str = BORDER, lw: float = 0.9) -> None:
    ax.set_xticks([])
    ax.set_yticks([])
    ax.grid(False)
    for sp in ax.spines.values():
        sp.set_visible(True)
        sp.set_color(edge_color)
        sp.set_linewidth(lw)


def _render_fig11(
    results_dir: Path,
    cache: dict[str, Any],
    frames_dir: Path | None,
    out_dir: Path,
) -> Path:
    grid = load_json(results_dir / "grid.json")
    v2rdo = load_json(results_dir / "semantic_v2_rdo_eval.json")
    _, _, _, grid_score = score_terms_from_any(grid)
    _, _, _, v2rdo_score = score_terms_from_any(v2rdo)

    tw = cache["three_way_stats"]
    rep = tw["rep_frame"]
    wseg = tw["worst_seg_frame"]
    wpose = tw["worst_pose_pair"]

    apply_plate_style()
    fig = plt.figure(figsize=(10.8, 7.6), facecolor=PLATE)

    add_figure_header(
        fig,
        "What the Decoder Actually Sees: Original vs. HEVC CRF 26 vs. Semantic v2 RDO",
        "Synthetic frames discard human texture yet keep SegNet & PoseNet accurate—except on worst pose outlier pair #523.",
        x=0.025, title_y=0.968, subtitle_y=0.927, title_size=11.6, subtitle_size=8.0,
    )

    # Exact aspect math: 3 cols of width ~2.96 in; rows 1-2 are 4:3 (~2.22 in),
    # row 3 is side-by-side even|odd = 8:3 (~1.11 in). Total ~5.55 in + small gaps.
    left, right, top, bottom = 0.132, 0.978, 0.822, 0.068
    gs = gridspec.GridSpec(
        3, 3,
        left=left, right=right, top=top, bottom=bottom,
        wspace=0.032, hspace=0.065,
        height_ratios=[2.0, 2.0, 1.0],
    )

    col_meta = [
        ("Original 0.mkv RGB", f"{_format_size_mb_kb(ORIGINAL_BYTES)} · Reference", INK),
        ("HEVC CRF 26 (x265)", f"{_format_size_mb_kb(grid['archive_bytes'])} · Score {grid_score:.3f}", HEVC),
        ("Semantic v2 RDO (SMVC)", f"{_format_size_mb_kb(v2rdo['archive_bytes'])} · Score {v2rdo_score:.3f}", OK),
    ]

    row_meta = [
        (f"#{rep['pair_idx']}", "Representative", f"odd frame {rep['raw_odd_idx']}", INK),
        (f"#{wseg['pair_idx']}", "Worst SegNet Map", f"odd frame {wseg['raw_odd_idx']}", SEG),
        (f"#{wpose['pair_idx']}", "Worst PoseNet Pair", f"even {wpose['raw_even_idx']} | odd {wpose['raw_odd_idx']}", POSE),
    ]

    has_dir = frames_dir is not None and frames_dir.is_dir()

    # Column headers + accent bars cleanly above row 0.
    for c, (ctitle, csub, accent) in enumerate(col_meta):
        pos = gs[0, c].get_position(fig)
        cx = 0.5 * (pos.x0 + pos.x1)
        fig.text(
            cx, top + 0.049, ctitle,
            ha="center", va="bottom", fontsize=9.2, fontweight="bold", color=INK,
        )
        fig.text(
            cx, top + 0.023, csub,
            ha="center", va="bottom", fontsize=7.6, color=MUTED,
        )
        bar = mpatches.Rectangle(
            (pos.x0, top + 0.011), pos.width, 0.005,
            transform=fig.transFigure, facecolor=accent, edgecolor="none",
        )
        fig.patches.append(bar)

    # Row labels on left gutter (horizontal for instant readability).
    for r, (rid, rlabel, rsub, accent) in enumerate(row_meta):
        pos = gs[r, 0].get_position(fig)
        cy = 0.5 * (pos.y0 + pos.y1)
        # Subtle vertical row accent tick beside label.
        tick = mpatches.Rectangle(
            (left - 0.012, pos.y0 + 0.008), 0.004, pos.height - 0.016,
            transform=fig.transFigure, facecolor=accent, edgecolor="none",
        )
        fig.patches.append(tick)
        fig.text(
            left - 0.020, cy + 0.022, rid,
            ha="right", va="center", fontsize=11.0, fontweight="bold", color=accent,
        )
        fig.text(
            left - 0.020, cy - 0.004, rlabel,
            ha="right", va="center", fontsize=7.6, fontweight="bold", color=INK,
        )
        fig.text(
            left - 0.020, cy - 0.027, rsub,
            ha="right", va="center", fontsize=6.9, color=MUTED,
        )

    # Rows 0 & 1: single odd frame RGB + coral mismatch overlay on HEVC / Semantic.
    for r, info in enumerate([rep, wseg]):
        idx = info["pair_idx"]
        gt_map = _load_npy(frames_dir / f"tw_{idx}_gt_map.npy") if has_dir else None
        panels = [
            (
                "orig_rgb", None,
                "GT ref", "#e7e5e4", "#ffffff", BORDER,
            ),
            (
                "hevc_rgb", "hevc_pred",
                f"{info['hevc_seg_errors']:,} err · MSE {info['hevc_pose_mse']:.3f}",
                "#cbd5e1", "#ffffff", HEVC,
            ),
            (
                "v2rdo_rgb", "v2rdo_pred",
                f"{info['v2rdo_seg_errors']:,} err · MSE {info['v2rdo_pose_mse']:.5f}",
                "#6ee7b7", "#ecfdf5", OK,
            ),
        ]
        for c, (img_key, pred_key, badge_txt, badge_edge, badge_fg, sp_edge) in enumerate(panels):
            ax = fig.add_subplot(gs[r, c])
            rgb = _load_rgb(frames_dir / f"tw_{idx}_{img_key}.png") if has_dir else None
            if rgb is None:
                sub = (
                    f"{badge_txt}\n(frames not supplied)"
                    if pred_key is not None
                    else "Reference frame\n(frames not supplied)"
                )
                draw_placeholder(ax, f"#{idx} · {col_meta[c][0]}", sub)
                _style_image_ax(ax, edge_color=BORDER, lw=0.8)
                continue

            if pred_key is not None:
                pred = _load_npy(frames_dir / f"tw_{idx}_{pred_key}.npy")
                shown = _overlay_seg_mismatch(rgb, gt_map, pred)
            else:
                shown = np.clip(rgb, 0, 255).astype(np.uint8)

            ax.imshow(shown, interpolation="nearest")
            _style_image_ax(ax, edge_color=sp_edge, lw=1.0)
            _add_badge(
                ax, badge_txt,
                border_color=badge_edge, text_color=badge_fg,
                fontsize=7.0, x=0.025, y=0.042,
            )

    # Row 2: #523 consecutive even | odd pair split horizontally with thin white divider.
    pidx = wpose["pair_idx"]
    even_id = wpose["raw_even_idx"]
    odd_id = wpose["raw_odd_idx"]
    ratio_523 = wpose["v2rdo_pose_mse"] / wpose["hevc_pose_mse"]
    row3_specs = [
        ("orig", "GT ref pair", "#e7e5e4", "#ffffff", BORDER, "#1c1917"),
        (
            "hevc",
            f"Seg {wpose['hevc_seg_errors']:,} err · Pose MSE {wpose['hevc_pose_mse']:.3f}",
            "#cbd5e1", "#ffffff", HEVC, "#1c1917",
        ),
        (
            "v2rdo",
            f"Seg {wpose['v2rdo_seg_errors']:,} err (win) · Pose {wpose['v2rdo_pose_mse']:.3f} ({ratio_523:.1f}× worse)",
            MISMATCH_HEX, "#ffe4e6", POSE, "#4c0519",
        ),
    ]
    for c, (key, badge_txt, badge_edge, badge_fg, sp_edge, badge_bg) in enumerate(row3_specs):
        ax = fig.add_subplot(gs[2, c])
        im_e = _load_rgb(frames_dir / f"tw_{pidx}_{key}_even.png") if has_dir else None
        im_o = _load_rgb(frames_dir / f"tw_{pidx}_{key}_odd.png") if has_dir else None
        if im_e is None or im_o is None:
            draw_placeholder(
                ax,
                f"#{pidx} even {even_id} | odd {odd_id}",
                f"{badge_txt}\n(frames not supplied)",
            )
            _style_image_ax(ax, edge_color=sp_edge, lw=1.0)
            continue

        # Join horizontally with a crisp 4 px white divider so aspect is exact 8:3.
        h, w, _ = im_e.shape
        if im_o.shape[:2] != (h, w):
            im_o = np.asarray(
                Image.fromarray(im_o.astype(np.uint8)).resize((w, h), Image.Resampling.BILINEAR),
                dtype=np.float32,
            )
        div = np.full((h, 4, 3), 255.0, dtype=np.float32)
        pair_img = np.clip(np.concatenate([im_e, div, im_o], axis=1), 0, 255).astype(np.uint8)
        ax.imshow(pair_img, interpolation="nearest")
        _style_image_ax(ax, edge_color=sp_edge, lw=1.25 if c == 2 else 1.0)
        _add_micro_tag(ax, f"even {even_id}", x=0.015, y=0.945)
        _add_micro_tag(ax, f"odd {odd_id}", x=0.518, y=0.945)
        _add_badge(
            ax, badge_txt,
            border_color=badge_edge, text_color=badge_fg,
            bg_color=badge_bg, bg_alpha=0.88 if c == 2 else 0.80,
            fontsize=6.45 if c == 2 else 6.75,
            x=0.016, y=0.055,
        )

    # Compact legend chip in footer margin.
    swatch = mpatches.Rectangle(
        (0.025, 0.023), 0.012, 0.016,
        transform=fig.transFigure, facecolor=MISMATCH_HEX, edgecolor=POSE, linewidth=0.7,
    )
    fig.patches.append(swatch)
    fig.text(
        0.042, 0.031,
        "Coral overlay = SegNet pixel mismatch vs. GT maps[i] (rows #317 & #522).   "
        "Pair i = (even 2i, odd 2i+1); SegNet scores odd frame 2i+1, PoseNet scores pair.   "
        "Metrics verified against plot_cache.json.",
        ha="left", va="center", fontsize=6.95, color=MUTED,
    )

    out_path = out_dir / "fig11_original_vs_hevc_vs_semantic.jpg"
    # Save progressive JPEG at q=88, stepping down only if needed to stay safely < 480 KB.
    max_bytes = 470_000
    save_jpg_progressive(fig, out_path, quality=88)
    if out_path.stat().st_size > max_bytes:
        img = Image.open(out_path).convert("RGB")
        for q in (84, 80, 76, 72):
            img.save(out_path, format="JPEG", quality=q, subsampling=0, optimize=True, progressive=True)
            if out_path.stat().st_size <= max_bytes:
                break
        if out_path.stat().st_size > max_bytes:
            img.save(out_path, format="JPEG", quality=82, subsampling=2, optimize=True, progressive=True)

    return out_path


def _render_fig12(
    results_dir: Path,
    cache: dict[str, Any],
    out_dir: Path,
) -> Path:
    grid = load_json(results_dir / "grid.json")
    v1 = load_json(results_dir / "semantic_v1_eval.json")
    v2 = load_json(results_dir / "semantic_v2_eval.json")
    frz = load_json(results_dir / "semantic_v2_rdo_frozen_pose_eval.json")
    rdo = load_json(results_dir / "semantic_v2_rdo_eval.json")

    runs = [
        ("HEVC\nCRF 26", *score_terms_from_any(grid)),
        ("SMVC\nv1", *score_terms_from_any(v1)),
        ("SMVC\nv2", *score_terms_from_any(v2)),
        ("v2 RDO\n(frozen)", *score_terms_from_any(frz)),
        ("v2 RDO\n(retrained)", *score_terms_from_any(rdo)),
    ]

    v2_s, v2_p, v2_r, v2_tot = score_terms_from_any(v2)
    frz_s, frz_p, frz_r, frz_tot = score_terms_from_any(frz)
    rdo_s, rdo_p, rdo_r, rdo_tot = score_terms_from_any(rdo)

    d1_seg = frz_s - v2_s
    d1_rate = frz_r - v2_r
    d1_pose = frz_p - v2_p
    d1_net = frz_tot - v2_tot

    d2_seg = rdo_s - frz_s
    d2_rate = rdo_r - frz_r
    d2_pose = rdo_p - frz_p
    d2_net = rdo_tot - frz_tot

    net_seg = rdo_s - v2_s
    net_pose = rdo_p - v2_p
    net_rate = rdo_r - v2_r
    net_tot = rdo_tot - v2_tot
    pose_share_pct = 100.0 * (net_pose / net_tot) if net_tot != 0 else 0.0

    frz_job = frz.get("slurm_job_id", "3770")

    cfs = sorted(cache["counterfactuals"], key=lambda x: x["top_k_zeroed"])

    apply_plate_style()
    fig = plt.figure(figsize=(10.5, 4.7), facecolor=PLATE)

    add_figure_header(
        fig,
        "Where Every Score Improvement Came From—and PoseNet Square-Root Limits",
        f"Left: component gains incl. controlled frozen-pose ablation (Job {frz_job}). Right: zero-byte counterfactual ceilings.",
        x=0.025, title_y=0.958, subtitle_y=0.905, title_size=11.4, subtitle_size=7.9,
    )

    # Shared compact legend above the axes row.
    legend_handles = [
        mpatches.Patch(facecolor=SEG_FILL, edgecolor=SEG, lw=0.8, label="SegNet term (100 × dist)"),
        mpatches.Patch(facecolor=RATE_FILL, edgecolor=RATE, lw=0.8, label="Rate term (25 × bytes/orig)"),
        mpatches.Patch(facecolor=POSE_FILL, edgecolor=POSE, lw=0.8, label="PoseNet term (√(10 × MSE))"),
        mpatches.Patch(facecolor=OK, edgecolor="#047857", lw=0.8, alpha=0.85, label="Retrained PoseNet recovery"),
    ]
    fig.legend(
        handles=legend_handles,
        loc="upper left", bbox_to_anchor=(0.022, 0.858),
        ncol=4, frameon=True, facecolor=AX_BG, edgecolor=BORDER,
        fontsize=7.1, handlelength=1.2, columnspacing=1.35,
    )

    gs = gridspec.GridSpec(
        1, 3,
        left=0.056, right=0.978, top=0.725, bottom=0.195,
        width_ratios=[0.95, 1.02, 1.05],
        wspace=0.25,
    )

    # ── Panel A: Overall stacked score progression (0 .. 3.65) ──────────────────
    ax_a = fig.add_subplot(gs[0, 0])
    xs = np.arange(len(runs))
    bw = 0.62
    for i, (_, s, p, r, tot) in enumerate(runs):
        ax_a.bar(i, s, width=bw, color=SEG_FILL, edgecolor=SEG, lw=0.7, zorder=3)
        ax_a.bar(i, r, width=bw, bottom=s, color=RATE_FILL, edgecolor=RATE, lw=0.7, zorder=3)
        ax_a.bar(i, p, width=bw, bottom=s + r, color=POSE_FILL, edgecolor=POSE, lw=0.7, zorder=3)
        ax_a.text(
            i, tot + 0.06, f"{tot:.3f}",
            ha="center", va="bottom", fontsize=7.0, fontweight="bold",
            color=OK if i == 4 else INK,
        )

    # Highlight the last 3 bars as the zoomed region in Panel B.
    rect_zoom = mpatches.FancyBboxPatch(
        (1.56, 0.0), 2.88, 0.96,
        boxstyle="round,pad=0.02,rounding_size=0.06",
        facecolor="#fef2f2", edgecolor=BORDER, linestyle="--", linewidth=0.9,
        alpha=0.45, zorder=1,
    )
    ax_a.add_patch(rect_zoom)
    ax_a.text(
        3.0, 1.02, "zoomed in middle →",
        ha="center", va="bottom", fontsize=6.4, color=MUTED, style="italic",
    )

    ax_a.set_title("A. Full Score Progression", loc="left", fontsize=8.9, pad=8)
    ax_a.set_xticks(xs)
    ax_a.set_xticklabels([r[0] for r in runs], fontsize=6.6)
    ax_a.set_ylabel("Reconstructed score (lower is better)", fontsize=7.9)
    ax_a.set_ylim(0, 3.68)
    ax_a.set_yticks([0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5])
    ax_a.grid(axis="x", visible=False)

    # ── Panel B: Zoomed transition waterfall v2 → frozen → v2_rdo ───────────────
    ax_b = fig.add_subplot(gs[0, 1])
    ax_b.set_title(f"B. RDO Ablation Waterfall (v2 → v2 RDO)", loc="left", fontsize=8.9, pad=8)

    # Positions: 0=v2 anchor, 1=+RDO Seg&Rate, 2=+RDO Pose(frozen), 3=frozen total,
    #            4=Retrain Pose, 5=v2_rdo total
    x_pos = np.array([0.0, 1.0, 1.9, 2.9, 3.9, 4.9])
    bw_b = 0.68

    # Anchor bar: v2 total (muted neutral slate so deltas pop)
    ax_b.bar(x_pos[0], v2_tot, width=bw_b, color="#e7e5e4", edgecolor="#a8a29e", lw=0.85, zorder=3)
    ax_b.text(x_pos[0], v2_tot + 0.004, f"{v2_tot:.3f}", ha="center", va="bottom", fontsize=6.8, fontweight="bold")

    # Step 1a: RDO map edit (SegNet -0.0101 + Rate -0.0007 = -0.0109)
    y_after_seg = v2_tot + d1_seg
    y_after_sr = y_after_seg + d1_rate
    ax_b.bar(x_pos[1], abs(d1_seg), width=bw_b, bottom=y_after_seg, color=SEG_FILL, edgecolor=SEG, lw=0.8, zorder=3)
    ax_b.bar(x_pos[1], abs(d1_rate), width=bw_b, bottom=y_after_sr, color=RATE_FILL, edgecolor=RATE, lw=0.8, zorder=3)
    ax_b.text(
        x_pos[1], y_after_sr - 0.005,
        f"Seg {d1_seg:+.3f}",
        ha="center", va="top", fontsize=5.8, color=SEG, fontweight="bold",
    )
    ax_b.text(
        x_pos[1], y_after_sr - 0.0145,
        f"Rate {d1_rate:+.3f}",
        ha="center", va="top", fontsize=5.65, color=RATE, fontweight="bold",
    )

    # Step 1b: Frozen PoseNet penalty (+0.0402)
    ax_b.bar(x_pos[2], d1_pose, width=bw_b, bottom=y_after_sr, color=POSE_FILL, edgecolor=POSE, lw=0.8, zorder=3)
    ax_b.text(
        x_pos[2], frz_tot + 0.004,
        f"{d1_pose:+.3f}",
        ha="center", va="bottom", fontsize=6.5, fontweight="bold", color=POSE,
    )

    # Intermediate total: v2_rdo (frozen pose)
    ax_b.bar(x_pos[3], frz_tot, width=bw_b, color="#fee2e2", edgecolor=POSE, lw=0.85, zorder=3)
    ax_b.text(
        x_pos[3], frz_tot + 0.004,
        f"{frz_tot:.3f}\n({d1_net:+.3f})",
        ha="center", va="bottom", fontsize=6.2, fontweight="bold", color=POSE, linespacing=1.1,
    )

    # Step 2: Retrained PoseNet recovery (-0.0867)
    ax_b.bar(x_pos[4], abs(d2_pose), width=bw_b, bottom=rdo_tot, color=OK, edgecolor="#047857", lw=0.8, alpha=0.82, zorder=3)
    ax_b.text(
        x_pos[4], 0.5 * (frz_tot + rdo_tot),
        f"Pose\n{d2_pose:+.3f}",
        ha="center", va="center", fontsize=6.0, fontweight="bold", color="#ffffff", linespacing=1.1,
    )

    # Final anchor bar: v2_rdo (retrained pose)
    ax_b.bar(x_pos[5], rdo_tot, width=bw_b, color="#d1fae5", edgecolor=OK, lw=0.95, zorder=3)
    ax_b.text(x_pos[5], rdo_tot + 0.004, f"{rdo_tot:.3f}", ha="center", va="bottom", fontsize=6.8, fontweight="bold", color=OK)

    # Crisp connector hairlines between waterfall steps.
    conns = [
        (x_pos[0] + bw_b / 2, x_pos[1] - bw_b / 2, v2_tot),
        (x_pos[1] + bw_b / 2, x_pos[2] - bw_b / 2, y_after_sr),
        (x_pos[2] + bw_b / 2, x_pos[3] - bw_b / 2, frz_tot),
        (x_pos[3] + bw_b / 2, x_pos[4] - bw_b / 2, frz_tot),
        (x_pos[4] + bw_b / 2, x_pos[5] - bw_b / 2, rdo_tot),
    ]
    for x0, x1, y in conns:
        ax_b.plot([x0, x1], [y, y], color=MUTED, lw=0.8, ls=":", zorder=4)

    # Net callout bracket: arrow cleanly above pill (neither covers the other).
    ax_b.annotate(
        "",
        xy=(x_pos[5], 0.654), xytext=(x_pos[0], 0.654),
        arrowprops=dict(arrowstyle="<->", color=INK, lw=0.95),
        zorder=6,
    )
    ax_b.text(
        0.5 * (x_pos[0] + x_pos[5]), 0.642,
        f"Net v2 → v2 RDO: {net_tot:+.3f} ({pose_share_pct:.1f}% PoseNet)",
        ha="center", va="top", fontsize=6.2, fontweight="bold", color=INK,
        bbox=dict(boxstyle="round,pad=0.22", facecolor="#ffffff", edgecolor=BORDER, lw=0.75, alpha=0.96),
        zorder=7,
    )

    ax_b.set_xticks(x_pos)
    ax_b.set_xticklabels(
        ["SMVC\nv2", "RDO\nmap", "Frozen\npose", f"Frozen\nJ{frz_job}", "Retrain\npose", "v2 RDO\nfinal"],
        fontsize=6.3,
    )
    ax_b.set_ylim(0.618, 0.808)
    ax_b.set_yticks([0.65, 0.68, 0.71, 0.74, 0.77, 0.80])
    ax_b.grid(axis="x", visible=False)
    ax_b.tick_params(axis="y", labelsize=7.0)
    # Subtle axis-break cue on left ylabel.
    ax_b.set_ylabel("Zoomed Score (0.618–0.808)", fontsize=7.6, color=MUTED)

    # ── Panel C: Zero-byte counterfactual PoseNet outlier limits ────────────────
    ax_c = fig.add_subplot(gs[0, 2])
    ax_c.set_title("C. Zero-Byte PoseNet Counterfactuals", loc="left", fontsize=8.9, pad=8)

    c_xs = np.arange(len(cfs))
    bw_c = 0.60
    floor_val = cfs[-1]["seg_term"] + cfs[-1]["rate_term"]
    for i, row in enumerate(cfs):
        s = row["seg_term"]
        r = row["rate_term"]
        p = row["pose_term"]
        tot = row["score"]
        ax_c.bar(i, s, width=bw_c, color=SEG_FILL, edgecolor=SEG, lw=0.7, zorder=3)
        ax_c.bar(i, r, width=bw_c, bottom=s, color=RATE_FILL, edgecolor=RATE, lw=0.7, zorder=3)
        if p > 0:
            ax_c.bar(i, p, width=bw_c, bottom=s + r, color=POSE_FILL, edgecolor=POSE, lw=0.7, zorder=3)
        ax_c.text(
            i, tot + 0.014, f"{tot:.3f}",
            ha="center", va="bottom", fontsize=7.0, fontweight="bold",
            color=INK if i < 4 else SEG,
        )

    # Perfect-PoseNet floor line (SegNet + Rate), callout parked cleanly in open upper-right space.
    ax_c.axhline(floor_val, color=INK, ls="--", lw=1.0, zorder=4)
    ax_c.annotate(
        f"{floor_val:.3f} floor\n(perfect PoseNet)\nSeg {cfs[0]['seg_term']:.3f} + Rate {cfs[0]['rate_term']:.3f}",
        xy=(4.0, floor_val + 0.056),
        xytext=(3.78, 0.495),
        ha="center", va="center", fontsize=5.85, fontweight="bold", color=INK,
        linespacing=1.22,
        bbox=dict(boxstyle="round,pad=0.26", facecolor=AX_BG, edgecolor=BORDER, lw=0.75, alpha=0.96),
        arrowprops=dict(arrowstyle="->", color=INK, lw=0.85, shrinkA=2, shrinkB=2),
        zorder=6,
    )

    # Callout on #523 single-pair drop (clear of bar value labels).
    drop_523 = cfs[1]["score"] - cfs[0]["score"]
    ax_c.annotate(
        f"{drop_523:+.3f}\n(#523 alone)",
        xy=(1.02, cfs[1]["score"] + 0.052),
        xytext=(2.15, 0.695),
        ha="center", va="center", fontsize=6.1, fontweight="bold", color=POSE,
        arrowprops=dict(arrowstyle="->", color=POSE, lw=0.85, connectionstyle="arc3,rad=-0.16"),
    )

    # External reference lines (#158 and #160).
    ax_c.axhline(REF_158["score"], color="#475569", ls="-.", lw=0.85, zorder=5)
    ax_c.axhline(REF_160["score"], color="#0f766e", ls="-.", lw=0.85, zorder=5)
    ax_c.text(
        4.44, REF_158["score"] + 0.015,
        f"#158 · {REF_158['score']:.4f} (ext. ref)",
        ha="right", va="bottom", fontsize=5.75, fontweight="bold", color="#334155",
        bbox=dict(boxstyle="round,pad=0.16", facecolor=AX_BG, edgecolor=BORDER, lw=0.5, alpha=0.96),
        zorder=6,
    )
    ax_c.text(
        4.44, REF_160["score"] - 0.015,
        f"#160 · {REF_160['score']:.4f} (ext. ref)",
        ha="right", va="top", fontsize=5.75, fontweight="bold", color="#0f766e",
        bbox=dict(boxstyle="round,pad=0.16", facecolor=AX_BG, edgecolor=BORDER, lw=0.5, alpha=0.96),
        zorder=6,
    )

    c_labels = [
        "0 pairs\n(actual)",
        "Top 1\n(#523)",
        "Top 10\npairs",
        "Top 50\npairs",
        "All 600\n(perfect)",
    ]
    ax_c.set_xticks(c_xs)
    ax_c.set_xticklabels(c_labels, fontsize=6.7)
    ax_c.set_ylim(0, 0.78)
    ax_c.set_yticks([0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7])
    ax_c.set_ylabel("Counterfactual Score (fixed bytes)", fontsize=7.6)
    ax_c.grid(axis="x", visible=False)
    ax_c.tick_params(axis="y", labelsize=7.0)

    add_figure_footer(
        fig,
        f"Sources: grid.json, semantic_v1/v2/v2_rdo_eval.json, semantic_v2_rdo_frozen_pose_eval.json (Job {frz_job}), "
        "and plot_cache.json.  External refs #158/#160 are reported leaderboard/PR scores.",
        x=0.025, y=0.022, fontsize=6.55,
    )

    out_path = out_dir / "fig12_score_waterfall_and_limits.png"
    save_png_quantized(fig, out_path, colors=256)
    return out_path


def render_part3(
    results_dir: Path,
    cache: dict[str, Any],
    frames_dir: Path | None,
    out_dir: Path,
) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    p11 = _render_fig11(results_dir, cache, frames_dir, out_dir)
    p12 = _render_fig12(results_dir, cache, out_dir)
    print(f"Wrote {p11} ({p11.stat().st_size:,} B)")
    print(f"Wrote {p12} ({p12.stat().st_size:,} B)")


def main() -> None:
    parser = argparse.ArgumentParser(description="Render comma-lab part 3 figures (fig11, fig12).")
    parser.add_argument("--results", type=Path, default=DEFAULT_RESULTS_DIR, help="Path to comma-lab/results/")
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH, help="Path to plot_cache.json")
    parser.add_argument("--frames-dir", type=Path, default=None, help="Optional directory containing extracted plot frames")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output directory for figures")
    args = parser.parse_args()

    cache = load_json(args.cache)
    render_part3(args.results, cache, args.frames_dir, args.out)


if __name__ == "__main__":
    main()
