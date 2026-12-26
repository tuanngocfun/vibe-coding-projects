"""Disjoint glyph stroke generators for Track A (PhysInk).

Enforces strict glyph-family disjointness between training splines and held-out
sharp-corner OOM glyphs (L, T, V, Z, E, M, W, 4, 7) with realistic air lifts
and non-negative normal forces obeying unilateral contact complementarity.
"""

from __future__ import annotations

import numpy as np


# Strictly disjoint glyph pools (zero overlap!)
TRAIN_GLYPHS = ["O", "C", "S", "U", "J", "G", "P", "B", "0", "2", "3", "6", "8", "9"]
OOM_SHARP_GLYPHS = ["L", "T", "V", "Z", "E", "M", "W", "4", "7"]


def _interp_polyline(pts: list[tuple[float, float]], n_steps: int) -> np.ndarray:
    arr = np.asarray(pts, dtype=np.float64)
    if len(arr) == 1:
        return np.repeat(arr, n_steps, axis=0)
    seg = np.linalg.norm(np.diff(arr, axis=0), axis=-1)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    total = max(float(cum[-1]), 1e-6)
    s = np.linspace(0.0, total, n_steps)
    x = np.interp(s, cum, arr[:, 0])
    y = np.interp(s, cum, arr[:, 1])
    return np.stack([x, y], axis=-1)


def _sample_smooth_train_strokes(glyph: str, rng: np.random.Generator) -> list[np.ndarray]:
    """Generate 1-2 smooth parametric strokes in normalized [-1, 1]^2 coordinates."""
    t = np.linspace(0.0, 1.0, 40)
    if glyph in ("O", "0"):
        ang = 2 * np.pi * t + rng.uniform(-0.2, 0.2)
        return [np.stack([0.85 * np.cos(ang), 1.0 * np.sin(ang)], axis=-1)]
    if glyph == "C":
        ang = np.linspace(0.35 * np.pi, 1.65 * np.pi, 40)
        return [np.stack([0.9 * np.cos(ang), 1.0 * np.sin(ang)], axis=-1)]
    if glyph == "S":
        x = 0.75 * np.sin(2 * np.pi * t + 0.3)
        y = 1.0 - 2.0 * t
        return [np.stack([x, y], axis=-1)]
    if glyph == "U":
        ang = np.linspace(np.pi, 2 * np.pi, 24)
        left = np.stack([np.full(10, -0.8), np.linspace(1.0, 0.0, 10)], axis=-1)
        bot = np.stack([0.8 * np.cos(ang), 0.8 * np.sin(ang)], axis=-1)
        right = np.stack([np.full(10, 0.8), np.linspace(0.0, 1.0, 10)], axis=-1)
        return [np.concatenate([left, bot, right], axis=0)]
    if glyph == "J":
        stem = np.stack([np.full(18, 0.4), np.linspace(1.0, -0.4, 18)], axis=-1)
        hook = np.stack([0.4 * np.cos(np.linspace(0, -np.pi, 18)), -0.4 + 0.5 * np.sin(np.linspace(0, -np.pi, 18))], axis=-1)
        return [np.concatenate([stem, hook], axis=0)]
    if glyph == "G":
        ang = np.linspace(0.3 * np.pi, 1.95 * np.pi, 32)
        arc = np.stack([0.85 * np.cos(ang), 0.95 * np.sin(ang)], axis=-1)
        bar = np.stack([np.linspace(0.85, 0.1, 10), np.zeros(10)], axis=-1)
        return [arc, bar]
    if glyph == "P":
        stem = np.stack([np.full(18, -0.6), np.linspace(-1.0, 1.0, 18)], axis=-1)
        ang = np.linspace(0.5 * np.pi, -0.5 * np.pi, 22)
        loop = np.stack([-0.6 + 1.1 * np.cos(ang), 0.5 + 0.5 * np.sin(ang)], axis=-1)
        return [stem, loop]
    if glyph == "B":
        stem = np.stack([np.full(16, -0.6), np.linspace(-1.0, 1.0, 16)], axis=-1)
        ang = np.linspace(0.5 * np.pi, -0.5 * np.pi, 14)
        top = np.stack([-0.6 + 1.0 * np.cos(ang), 0.5 + 0.5 * np.sin(ang)], axis=-1)
        bot = np.stack([-0.6 + 1.1 * np.cos(ang), -0.5 + 0.5 * np.sin(ang)], axis=-1)
        return [stem, np.concatenate([top, bot], axis=0)]
    if glyph == "2":
        ang = np.linspace(0.85 * np.pi, -0.15 * np.pi, 22)
        arc = np.stack([0.7 * np.cos(ang), 0.45 + 0.5 * np.sin(ang)], axis=-1)
        diag = _interp_polyline([(float(arc[-1, 0]), float(arc[-1, 1])), (-0.75, -0.95), (0.8, -0.95)], 20)
        return [np.concatenate([arc, diag], axis=0)]
    if glyph == "3":
        a1 = np.linspace(0.8 * np.pi, -0.5 * np.pi, 18)
        a2 = np.linspace(0.5 * np.pi, -0.8 * np.pi, 18)
        return [np.concatenate([
            np.stack([0.65 * np.cos(a1), 0.5 + 0.48 * np.sin(a1)], axis=-1),
            np.stack([0.72 * np.cos(a2), -0.5 + 0.48 * np.sin(a2)], axis=-1),
        ], axis=0)]
    if glyph == "6":
        ang1 = np.linspace(0.35 * np.pi, 1.5 * np.pi, 20)
        ang2 = np.linspace(-0.5 * np.pi, 1.5 * np.pi, 22)
        return [np.concatenate([
            np.stack([0.75 * np.cos(ang1), 0.25 + 0.75 * np.sin(ang1)], axis=-1),
            np.stack([0.55 * np.cos(ang2), -0.45 + 0.5 * np.sin(ang2)], axis=-1),
        ], axis=0)]
    if glyph == "8":
        ang = 2 * np.pi * t
        return [np.stack([0.65 * np.sin(ang), 0.95 * np.sin(2 * ang) * 0.5 + 0.45 * np.cos(ang)], axis=-1)]
    # "9"
    ang1 = np.linspace(0.0, 2 * np.pi, 22)
    loop = np.stack([0.6 * np.cos(ang1), 0.45 + 0.5 * np.sin(ang1)], axis=-1)
    tail = np.stack([np.full(16, 0.6), np.linspace(0.45, -1.0, 16)], axis=-1)
    return [np.concatenate([loop, tail], axis=0)]


def _sample_oom_sharp_strokes(glyph: str) -> list[np.ndarray]:
    """Held-out sharp-corner multi-stroke glyphs (L, T, V, Z, E, M, W, 4, 7)."""
    if glyph == "L":
        return [_interp_polyline([(-0.6, 1.0), (-0.6, -0.95), (0.75, -0.95)], 36)]
    if glyph == "T":
        return [_interp_polyline([(-0.85, 0.95), (0.85, 0.95)], 18), _interp_polyline([(0.0, 0.95), (0.0, -0.95)], 20)]
    if glyph == "V":
        return [_interp_polyline([(-0.8, 0.95), (0.0, -0.95), (0.8, 0.95)], 36)]
    if glyph == "Z":
        return [_interp_polyline([(-0.8, 0.95), (0.8, 0.95), (-0.8, -0.95), (0.8, -0.95)], 42)]
    if glyph == "E":
        return [
            _interp_polyline([(0.7, 0.95), (-0.65, 0.95), (-0.65, -0.95), (0.7, -0.95)], 32),
            _interp_polyline([(-0.65, 0.0), (0.5, 0.0)], 12),
        ]
    if glyph == "M":
        return [_interp_polyline([(-0.85, -0.95), (-0.85, 0.95), (0.0, -0.15), (0.85, 0.95), (0.85, -0.95)], 44)]
    if glyph == "W":
        return [_interp_polyline([(-0.85, 0.95), (-0.42, -0.95), (0.0, 0.15), (0.42, -0.95), (0.85, 0.95)], 44)]
    if glyph == "4":
        return [
            _interp_polyline([(-0.65, 0.95), (-0.65, -0.05), (0.8, -0.05)], 22),
            _interp_polyline([(0.35, 0.95), (0.35, -0.95)], 18),
        ]
    # "7"
    return [_interp_polyline([(-0.8, 0.95), (0.8, 0.95), (-0.25, -0.95)], 36)]


def build_tip_trajectory(
    glyph: str,
    seq_len: int,
    rng: np.random.Generator,
    oom_sharp: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Build [T, 2] xy (mm), [T] z_height (mm >= 0), [T] force (N >= 0), [T] contact uint8.

    Strictly enforces unilateral contact complementarity:
    - when contact == 1: z_height == 0.0 and force > 0
    - when contact == 0: z_height > 0 and force == 0.0
    """
    strokes = _sample_oom_sharp_strokes(glyph) if oom_sharp else _sample_smooth_train_strokes(glyph, rng)
    scale_x = rng.uniform(7.5, 13.5)
    scale_y = rng.uniform(8.5, 14.5)
    offset = rng.uniform(-6.0, 6.0, size=(1, 2))
    rot_ang = rng.uniform(-0.18, 0.18)
    c, s = np.cos(rot_ang), np.sin(rot_ang)
    R2 = np.array([[c, -s], [s, c]], dtype=np.float64)

    transformed = []
    for st in strokes:
        st_mm = (st * np.array([[scale_x, scale_y]])) @ R2.T + offset
        transformed.append(st_mm)

    # Reserve leading touchdown, inter-stroke lifts, and trailing lift-off
    n_strokes = len(transformed)
    lead = int(rng.integers(4, 7))
    tail = int(rng.integers(4, 7))
    lift_len = int(rng.integers(6, 10)) if n_strokes > 1 else 0
    avail = seq_len - lead - tail - lift_len * (n_strokes - 1)
    avail = max(avail, n_strokes * 8)

    lens = [len(st) for st in transformed]
    tot_pts = sum(lens)
    alloc = [max(8, int(round(avail * l / tot_pts))) for l in lens]
    diff = avail - sum(alloc)
    alloc[0] += diff

    xy_parts: list[np.ndarray] = []
    z_parts: list[np.ndarray] = []
    f_parts: list[np.ndarray] = []
    c_parts: list[np.ndarray] = []

    # Leading descent onto paper (creates pen-down impact at frame `lead`)
    p0 = transformed[0][0]
    lead_t = np.linspace(1.0, 0.0, lead)
    lead_h = rng.uniform(3.0, 5.5) * (lead_t**1.4)
    lead_xy = np.repeat(p0[None, :], lead, axis=0) + rng.normal(0.0, 0.08, size=(lead, 2)) * lead_t[:, None]
    xy_parts.append(lead_xy)
    z_parts.append(np.maximum(lead_h, 0.25))
    f_parts.append(np.zeros(lead))
    c_parts.append(np.zeros(lead, dtype=np.uint8))

    base_force = rng.uniform(0.65, 1.65)
    for idx, (st_mm, n_s) in enumerate(zip(transformed, alloc)):
        pts = _interp_polyline([(float(p[0]), float(p[1])) for p in st_mm], n_s)
        tau = np.linspace(0.0, 1.0, n_s)
        f_prof = base_force * (0.75 + 0.35 * np.sin(np.pi * tau) + rng.uniform(-0.08, 0.08, size=n_s))
        f_prof = np.clip(f_prof, 0.2, 2.5)
        xy_parts.append(pts)
        z_parts.append(np.zeros(n_s))
        f_parts.append(f_prof)
        c_parts.append(np.ones(n_s, dtype=np.uint8))

        if idx < n_strokes - 1:
            p_end = pts[-1]
            p_next = transformed[idx + 1][0]
            u = np.linspace(0.0, 1.0, lift_len)
            arc_xy = (1.0 - u[:, None]) * p_end[None, :] + u[:, None] * p_next[None, :]
            arc_z = rng.uniform(2.8, 6.0) * np.sin(np.pi * u)
            arc_z = np.maximum(arc_z, 0.25)
            xy_parts.append(arc_xy)
            z_parts.append(arc_z)
            f_parts.append(np.zeros(lift_len))
            c_parts.append(np.zeros(lift_len, dtype=np.uint8))

    # Trailing lift-off
    p_last = xy_parts[-1][-1]
    tail_t = np.linspace(0.0, 1.0, tail)
    tail_h = np.maximum(rng.uniform(2.5, 5.0) * (tail_t**1.3), 0.25)
    tail_xy = np.repeat(p_last[None, :], tail, axis=0)
    xy_parts.append(tail_xy)
    z_parts.append(tail_h)
    f_parts.append(np.zeros(tail))
    c_parts.append(np.zeros(tail, dtype=np.uint8))

    xy = np.concatenate(xy_parts, axis=0)[:seq_len]
    z = np.concatenate(z_parts, axis=0)[:seq_len]
    f = np.concatenate(f_parts, axis=0)[:seq_len]
    c_mask = np.concatenate(c_parts, axis=0)[:seq_len]

    # Pad if rounding was 1 frame short
    if len(xy) < seq_len:
        pad = seq_len - len(xy)
        xy = np.concatenate([xy, np.repeat(xy[-1:], pad, axis=0)], axis=0)
        z = np.concatenate([z, np.repeat(z[-1:], pad, axis=0)], axis=0)
        f = np.concatenate([f, np.zeros(pad)], axis=0)
        c_mask = np.concatenate([c_mask, np.zeros(pad, dtype=np.uint8)], axis=0)

    return xy.astype(np.float32), z.astype(np.float32), f.astype(np.float32), c_mask
