#!/usr/bin/env python3
"""Shared styling, palette, I/O, and safe-header helpers for comma-lab figures.

Dependencies: matplotlib, numpy, Pillow, and Python stdlib only (no seaborn/cv2/torch).
Zero hardcoded machine-local paths.
"""

from __future__ import annotations

import io
import json
import math
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.colors as mcolors
import matplotlib.pyplot as plt
import numpy as np
from PIL import Image

WRITEUP_DIR = Path(__file__).resolve().parent
DEFAULT_OUT_DIR = WRITEUP_DIR / "assets"
DEFAULT_RESULTS_DIR = WRITEUP_DIR.parent / "results"
DEFAULT_CACHE_PATH = WRITEUP_DIR / "data" / "plot_cache.json"

ORIGINAL_BYTES = 37_545_489

# Warm light publication plate & invariant semantic tokens.
PLATE = "#fafaf8"
AX_BG = "#ffffff"
BORDER = "#d6d3cd"
GRID = "#e7e5e4"
INK = "#1c1917"
MUTED = "#57534e"

SEG = "#0284c7"
SEG_FILL = "#38bdf8"
POSE = "#e11d48"
POSE_FILL = "#f43f5e"
RATE = "#d97706"
RATE_FILL = "#f59e0b"
OK = "#059669"
OK_FILL = "#d1fae5"
HEVC = "#64748b"
DEAD = "#94a3b8"

# 5-class semantic palette (comma2k19 SegNet indices 0..4).
CLASS_NAMES = ["Road (0)", "Lane Mark (1)", "Sky / Bg (2)", "Vehicle (3)", "Ego Hood (4)"]
CLASS_COLORS_HEX = ["#475569", "#facc15", "#93c5fd", "#e11d48", "#1e293b"]
CLASS_LUT = np.array([mcolors.to_rgb(c) for c in CLASS_COLORS_HEX], dtype=np.float32)

REF_158 = {"label": "#158 (board, unrepr.)", "bytes": 113_426, "score": 0.0883}
REF_160 = {"label": "#160 (PR, reported)", "bytes": 96_386, "score": 0.0692}


def apply_plate_style() -> None:
    plt.rcParams.update({
        "figure.dpi": 180,
        "savefig.dpi": 180,
        "font.family": "DejaVu Sans",
        "font.size": 8.4,
        "axes.titlesize": 9.3,
        "axes.titleweight": "bold",
        "axes.titlepad": 7.0,
        "axes.labelsize": 8.2,
        "xtick.labelsize": 7.5,
        "ytick.labelsize": 7.5,
        "legend.fontsize": 7.2,
        "figure.facecolor": PLATE,
        "axes.facecolor": AX_BG,
        "axes.edgecolor": BORDER,
        "axes.linewidth": 0.8,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.grid": True,
        "grid.color": GRID,
        "grid.linewidth": 0.6,
        "axes.axisbelow": True,
        "text.color": INK,
        "axes.labelcolor": INK,
        "xtick.color": MUTED,
        "ytick.color": MUTED,
        "legend.frameon": True,
        "legend.facecolor": AX_BG,
        "legend.edgecolor": BORDER,
        "legend.framealpha": 0.94,
    })


def add_figure_header(
    fig: plt.Figure,
    title: str,
    subtitle: str | None = None,
    *,
    x: float = 0.025,
    title_y: float = 0.962,
    subtitle_y: float = 0.916,
    title_size: float = 11.4,
    subtitle_size: float = 7.9,
) -> None:
    """Place a left-aligned header cleanly inside the reserved top margin."""
    fig.text(
        x, title_y, title,
        ha="left", va="top",
        fontsize=title_size, fontweight="bold", color=INK,
    )
    if subtitle:
        fig.text(
            x, subtitle_y, subtitle,
            ha="left", va="top",
            fontsize=subtitle_size, color=MUTED,
        )


def add_figure_footer(
    fig: plt.Figure,
    text: str,
    *,
    x: float = 0.025,
    y: float = 0.018,
    fontsize: float = 6.9,
) -> None:
    """Place a concise muted source/note line inside the reserved bottom margin."""
    fig.text(x, y, text, ha="left", va="bottom", fontsize=fontsize, color=MUTED)


def save_png_quantized(fig: plt.Figure, out_path: Path, *, colors: int = 256) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    # Never pass bbox_inches='tight' arbitrarily — use explicit margins so headers stay balanced.
    fig.savefig(buf, format="png", dpi=180, facecolor=PLATE)
    plt.close(fig)
    buf.seek(0)
    img = Image.open(buf).convert("RGB")
    q = img.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    q.save(out_path, format="PNG", optimize=True)


def save_jpg_progressive(fig: plt.Figure, out_path: Path, quality: int = 88) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", dpi=180, facecolor=PLATE)
    plt.close(fig)
    buf.seek(0)
    img = Image.open(buf).convert("RGB")
    img.save(out_path, format="JPEG", quality=quality, subsampling=0, optimize=True, progressive=True)


def load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def score_terms_from_any(d: dict[str, Any]) -> tuple[float, float, float, float]:
    """Return (seg_term, pose_term, rate_term, reconstructed_score) from any result JSON."""
    if "segnet_term" in d and "posenet_term" in d and "rate_term" in d:
        s = float(d["segnet_term"])
        p = float(d["posenet_term"])
        r = float(d["rate_term"])
        return s, p, r, s + p + r
    if "weighted_seg" in d and "weighted_pose" in d and "weighted_rate" in d:
        s = float(d["weighted_seg"])
        p = float(d["weighted_pose"])
        r = float(d["weighted_rate"])
        return s, p, r, s + p + r
    seg_val = float(d.get("seg", d.get("segnet_distortion", 0.0)))
    pose_val = float(d.get("pose", d.get("posenet_distortion", 0.0)))
    arch = float(d.get("archive_bytes", d.get("bytes", 0)))
    orig = float(d.get("original_bytes", ORIGINAL_BYTES))
    s = 100.0 * seg_val
    p = math.sqrt(10.0 * pose_val)
    r = 25.0 * (arch / orig)
    return s, p, r, s + p + r


def draw_placeholder(ax: plt.Axes, title: str, subtitle: str) -> None:
    ax.set_facecolor("#f1f5f9")
    for s in ax.spines.values():
        s.set_visible(True)
        s.set_color(BORDER)
        s.set_linestyle("--")
    ax.set_xticks([])
    ax.set_yticks([])
    ax.grid(False)
    ax.text(0.5, 0.56, title, ha="center", va="center", transform=ax.transAxes,
            fontsize=8.5, fontweight="bold", color=INK)
    ax.text(0.5, 0.41, subtitle, ha="center", va="center", transform=ax.transAxes,
            fontsize=7.1, color=MUTED, linespacing=1.35)


def colorize_map(label_map: np.ndarray) -> np.ndarray:
    idx = np.clip(label_map.astype(np.int32), 0, len(CLASS_LUT) - 1)
    return CLASS_LUT[idx]


def load_frame_bundle(frames_dir: Path | None, prefix: str) -> dict[str, np.ndarray] | None:
    if frames_dir is None or not frames_dir.is_dir():
        return None
    req = {
        "map": frames_dir / f"{prefix}_map.npy",
        "rdo_map": frames_dir / f"{prefix}_rdo_map.npy",
        "bit_cost": frames_dir / f"{prefix}_bit_cost.npy",
        "synth_rgb": frames_dir / f"{prefix}_synth_rgb.png",
        "mismatch": frames_dir / f"{prefix}_mismatch.npy",
    }
    if not all(p.is_file() for p in req.values()):
        return None
    out: dict[str, np.ndarray] = {
        "map": np.load(req["map"]),
        "rdo_map": np.load(req["rdo_map"]),
        "bit_cost": np.load(req["bit_cost"]),
        "synth_rgb": np.asarray(Image.open(req["synth_rgb"]).convert("RGB")),
        "mismatch": np.load(req["mismatch"]).astype(bool),
    }
    rgb_p = frames_dir / f"{prefix}_rgb.png"
    if rgb_p.is_file():
        out["rgb"] = np.asarray(Image.open(rgb_p).convert("RGB"))
    pred_p = frames_dir / f"{prefix}_pred_map.npy"
    if pred_p.is_file():
        out["pred_map"] = np.load(pred_p)
    return out
