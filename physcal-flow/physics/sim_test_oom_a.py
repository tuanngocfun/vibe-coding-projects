"""FIREWALLED Held-Out Oracle: Track A Sim-Test-OOM (Rich Out-of-Model Physics).

STRICT FIREWALL RULE: models/ and models/v_phys.py MUST NEVER import this module.
Verified statically by tests/test_firewall.py.

Differences from Sim-Train to break Inverse Crime:
1. Unseen sharp-corner multi-stroke glyphs (L, T, V, Z, E, M, W, 4, 7)
2. Large coupled dynamic wrist slant (+-12 deg) + stationary-tip wrist pivots
3. Unseen randomized pen length L_pen in [130, 160] mm
4. Radial barrel lens distortion (k1 != 0) + rolling-shutter row shear + anisotropic tracker jitter
5. Velocity-warped FM paper micro-grain sin(int 2*pi*v(t)/lambda_grain dt + eta(t))
6. Damped-mode pen-down impact thumps + unseen randomized multi-tap room IRs
7. Explicit SNR sweep across {20, 10, 0} dB (for NC3 Paradoxical Fusion stress-test)
"""

from __future__ import annotations

import numpy as np

from physics.sim_train_a import (
    CAM_FOCAL_PX,
    CAM_POS_MM,
    CAM_SCALE,
    camera_basis,
    extract_ir_invariant_audio_features,
    rod_keypoints_3d_np,
)
from physics.stroke_generator import OOM_SHARP_GLYPHS, build_tip_trajectory


def _project_oom_camera(
    pts_3d_mm: np.ndarray,
    k1_radial: float,
    rolling_shutter_ms: float,
    fps: float,
) -> np.ndarray:
    """Perspective projection with radial distortion + rolling-shutter temporal shear."""
    right, up, fwd = camera_basis()
    rel = pts_3d_mm - CAM_POS_MM
    xc = rel @ right
    yc = rel @ up
    zc = np.clip(rel @ fwd, 20.0, None)
    x_n = xc / zc
    y_n = yc / zc
    r2 = x_n**2 + y_n**2
    dist = 1.0 + k1_radial * r2
    u = (CAM_FOCAL_PX * x_n * dist) * CAM_SCALE
    v = (CAM_FOCAL_PX * y_n * dist) * CAM_SCALE
    uv = np.stack([u, v], axis=-1)

    # Rolling-shutter row-dependent time delay (approximated via velocity * scanline delay)
    vel_uv = np.diff(uv, axis=0, prepend=uv[:1]) * fps
    row_frac = np.clip(0.5 - 0.35 * uv[:, 1], 0.0, 1.0)
    dt_rs = (rolling_shutter_ms * 1e-3) * row_frac[:, None]
    return uv + vel_uv * dt_rs


def _synth_oom_audio(
    xy_mm: np.ndarray,
    z_mm: np.ndarray,
    force_n: np.ndarray,
    fps: float,
    snr_db: float,
    rng: np.random.Generator,
    sr: int = 16000,
) -> np.ndarray:
    """Rich OOM acoustics: velocity-warped FM grain + damped pen-down thumps + unseen RIR."""
    seq_len = len(xy_mm)
    n_samp = int(round(seq_len / fps * sr))
    vel = np.linalg.norm(np.diff(xy_mm, axis=0, prepend=xy_mm[:1]), axis=-1) * fps  # mm/s
    dz = np.diff(z_mm, prepend=z_mm[:1]) * fps

    t_frames = np.linspace(0.0, 1.0, seq_len)
    t_audio = np.linspace(0.0, 1.0, n_samp)
    v_up = np.interp(t_audio, t_frames, vel)
    f_up = np.interp(t_audio, t_frames, force_n)
    c_up = (np.interp(t_audio, t_frames, z_mm) < 0.08).astype(np.float64)

    # Velocity-warped FM paper micro-grain: instantaneous freq f(t) = v(t) / lambda_grain
    lambda_grain_mm = rng.uniform(0.018, 0.042)
    f_inst = np.clip(v_up / lambda_grain_mm + 450.0, 350.0, 5800.0)
    phase = 2.0 * np.pi * np.cumsum(f_inst) / sr + rng.normal(0.0, 0.35, size=n_samp)
    fm_grain = 0.65 * np.sin(phase) + 0.35 * np.sin(2.13 * phase + 0.7) * rng.normal(0.0, 0.5, size=n_samp)

    # Nonlinear stick-slip friction power
    amp = c_up * (np.maximum(v_up, 0.0) ** 0.55) * (np.maximum(f_up, 0.0) ** 0.45)
    sig = amp * fm_grain

    # Damped-mode desk impact thump on pen-down events
    touch_frames = np.where((z_mm[:-1] > 0.08) & (z_mm[1:] <= 0.08))[0] + 1
    f_desk = rng.uniform(220.0, 680.0)
    gamma_desk = rng.uniform(55.0, 140.0)
    for tf in touch_frames:
        idx = int(tf / seq_len * n_samp)
        tap_len = min(380, n_samp - idx)
        if tap_len > 16:
            tt = np.arange(tap_len) / sr
            impact_amp = 1.6 * max(-dz[tf] / 70.0, 0.35)
            sig[idx : idx + tap_len] += impact_amp * np.exp(-gamma_desk * tt) * np.sin(2.0 * np.pi * f_desk * tt)

    # Unseen randomized multi-reflection room impulse response (RIR)
    ir_len = 256
    ir_t = np.arange(ir_len) / sr
    decay = rng.uniform(45.0, 130.0)
    ir = np.exp(-decay * ir_t) * rng.normal(0.0, 1.0, size=ir_len)
    ir[0] = 1.0
    for delay_ms in rng.uniform(2.0, 11.0, size=4):
        d_idx = min(ir_len - 1, int(delay_ms * 1e-3 * sr))
        ir[d_idx] += rng.uniform(0.18, 0.45)
    ir /= np.linalg.norm(ir) + 1e-8
    sig = np.convolve(sig, ir, mode="same")

    # Add colored office/room noise at requested SNR
    sig_pow = float(np.mean(sig**2)) + 1e-8
    noise_pow = sig_pow / (10.0 ** (snr_db / 10.0))
    raw_n = rng.normal(0.0, 1.0, size=n_samp)
    # Mild pink-ish coloring via 1-pole filter
    colored = np.empty_like(raw_n)
    acc = 0.0
    for k in range(n_samp):
        acc = 0.72 * acc + raw_n[k]
        colored[k] = acc
    colored *= np.sqrt(noise_pow / (np.mean(colored**2) + 1e-10))
    wav = sig + colored
    wav /= np.max(np.abs(wav)) + 1e-6
    return wav.astype(np.float32)


def generate_sim_test_oom_split(
    n_per_snr: int,
    snrs_db: list[float],
    seq_len: int,
    fps: float,
    occluder_height_mm: float,
    pen_length_range_mm: tuple[float, float],
    seed: int,
) -> dict[str, np.ndarray]:
    """Generate firewalled Sim-Test-OOM split across SNR sweep + unseen sharp glyphs."""
    rng = np.random.default_rng(seed)
    n_total = n_per_snr * len(snrs_db)
    obs_vis = np.zeros((n_total, seq_len, 4), dtype=np.float32)
    obs_aud = np.zeros((n_total, seq_len, 4), dtype=np.float32)
    z_true = np.zeros((n_total, seq_len, 6), dtype=np.float32)
    contact = np.zeros((n_total, seq_len), dtype=np.uint8)
    glyph_ids = np.zeros(n_total, dtype=np.int32)
    snr_arr = np.zeros(n_total, dtype=np.float32)
    pen_lengths = np.zeros(n_total, dtype=np.float32)
    sample_wavs: list[np.ndarray] = []

    t_norm = np.linspace(0.0, 1.0, seq_len)
    idx = 0
    for snr in snrs_db:
        for j in range(n_per_snr):
            gid = int(rng.integers(0, len(OOM_SHARP_GLYPHS)))
            glyph = OOM_SHARP_GLYPHS[gid]
            xy, z_h, force, c_mask = build_tip_trajectory(glyph, seq_len, rng, oom_sharp=True)

            # Large dynamic wrist slant (+-12 deg) + stroke-coupled wrist pivot
            vel_x = np.diff(xy[:, 0], prepend=xy[:1, 0])
            alpha0 = np.deg2rad(rng.uniform(46.0, 66.0))
            pivot = np.deg2rad(rng.uniform(-12.0, 12.0)) * np.sin(2.0 * np.pi * t_norm + rng.uniform(0, 2 * np.pi))
            alpha = np.clip(alpha0 + pivot + 0.04 * vel_x, np.deg2rad(36.0), np.deg2rad(74.0))

            phi0 = np.deg2rad(rng.uniform(-65.0, 65.0))
            phi = phi0 + np.deg2rad(rng.uniform(-15.0, 15.0)) * np.cos(1.5 * np.pi * t_norm + rng.uniform(0, np.pi))

            pen_len = float(rng.uniform(pen_length_range_mm[0], pen_length_range_mm[1]))
            p_top, p_rim = rod_keypoints_3d_np(xy, z_h, alpha, phi, pen_len, occluder_height_mm)

            k1 = float(rng.uniform(-0.14, -0.04))
            rs_ms = float(rng.uniform(6.0, 11.0))
            uv_top = _project_oom_camera(p_top, k1, rs_ms, fps)
            uv_rim = _project_oom_camera(p_rim, k1, rs_ms, fps)

            # Anisotropic tracker jitter (higher drift along barrel axis)
            uv_top += rng.normal(0.0, [0.0045, 0.0032], size=(seq_len, 2))
            uv_rim += rng.normal(0.0, [0.0038, 0.0030], size=(seq_len, 2))

            wav = _synth_oom_audio(xy, z_h, force, fps, snr, rng)
            aud_f = extract_ir_invariant_audio_features(wav, 16000, seq_len)

            obs_vis[idx] = np.concatenate([uv_top, uv_rim], axis=-1).astype(np.float32)
            obs_aud[idx] = aud_f
            z_true[idx] = np.stack([xy[:, 0], xy[:, 1], z_h, force, alpha, phi], axis=-1).astype(np.float32)
            contact[idx] = c_mask
            glyph_ids[idx] = 100 + gid  # Disjoint ID space from train (0..13)
            snr_arr[idx] = float(snr)
            pen_lengths[idx] = pen_len
            if j < 2:
                sample_wavs.append(wav)
            idx += 1

    return {
        "obs_vision": obs_vis,
        "obs_audio": obs_aud,
        "z_true": z_true,
        "contact_mask": contact,
        "glyph_id": glyph_ids,
        "snr_db": snr_arr,
        "pen_length_mm": pen_lengths,
        "sample_wavs": np.stack(sample_wavs, axis=0) if sample_wavs else np.zeros((0, 1), dtype=np.float32),
    }
