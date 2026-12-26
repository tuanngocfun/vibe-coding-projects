"""Track A Sim-Train Generator (Simplified Training Forward Physics).

Generates (obs_vision_dual_kp, obs_audio_feats, z_true) using:
- Ideal pinhole camera projection (no radial distortion, no rolling shutter)
- Fixed pen length L_pen = 140 mm, mild wrist slant drift (+-4 deg)
- Smooth training glyph pool (strictly disjoint from OOM sharp glyphs)
- Simple band-limited scratch audio proportional to sqrt(v * f) convolved with
  a fixed training IR, SNR 12-25 dB.
"""

from __future__ import annotations

import numpy as np
from scipy.signal import butter, filtfilt

from physics.stroke_generator import TRAIN_GLYPHS, build_tip_trajectory


# Fixed canonical pinhole camera parameters (world coords in mm, paper at z=0)
CAM_POS_MM = np.array([0.0, -340.0, 175.0], dtype=np.float64)
CAM_FOCAL_PX = 900.0
CAM_SCALE = 1.0 / 120.0  # Normalize projected pixels to O(1)


def camera_basis() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Orthonormal camera basis (right, up, forward) looking toward [0, 0, 50] mm."""
    target = np.array([0.0, 0.0, 50.0], dtype=np.float64)
    fwd = target - CAM_POS_MM
    fwd /= np.linalg.norm(fwd)
    world_up = np.array([0.0, 0.0, 1.0], dtype=np.float64)
    right = np.cross(fwd, world_up)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    return right, up, fwd


def project_pinhole_np(pts_3d_mm: np.ndarray) -> np.ndarray:
    """Ideal pinhole projection [..., 3] (mm) -> [..., 2] normalized image coords."""
    right, up, fwd = camera_basis()
    rel = pts_3d_mm - CAM_POS_MM
    xc = rel @ right
    yc = rel @ up
    zc = np.clip(rel @ fwd, 20.0, None)
    u = (CAM_FOCAL_PX * xc / zc) * CAM_SCALE
    v = (CAM_FOCAL_PX * yc / zc) * CAM_SCALE
    return np.stack([u, v], axis=-1)


def rod_keypoints_3d_np(
    xy_mm: np.ndarray,
    z_mm: np.ndarray,
    alpha_rad: np.ndarray,
    phi_rad: np.ndarray,
    pen_length_mm: float,
    occluder_height_mm: float,
) -> tuple[np.ndarray, np.ndarray]:
    """Exact 3D pen-cap and occluder-rim exit points from dynamic slant (alpha, phi)."""
    dx = np.cos(alpha_rad) * np.cos(phi_rad)
    dy = np.cos(alpha_rad) * np.sin(phi_rad)
    dz = np.sin(alpha_rad)
    d = np.stack([dx, dy, dz], axis=-1)
    tip = np.stack([xy_mm[:, 0], xy_mm[:, 1], z_mm], axis=-1)
    p_top = tip + pen_length_mm * d
    s_rim = np.clip((occluder_height_mm - z_mm) / np.clip(dz, 0.25, None), 5.0, pen_length_mm - 5.0)
    p_rim = tip + s_rim[:, None] * d
    return p_top, p_rim


def extract_ir_invariant_audio_features(
    wav: np.ndarray,
    sr: int,
    seq_len: int,
) -> np.ndarray:
    """Extract [T, 4] frame-aligned acoustic features from 16 kHz audio waveform.

    Features per frame:
    0: standardized log-RMS energy (tracks contact & scrape power)
    1: positive spectral flux onset (tracks pen-down impact & stroke starts)
    2: normalized spectral centroid (tracks velocity-warped micro-grain pitch)
    3: high-band energy ratio (>2.5 kHz / total)
    """
    n_samp = len(wav)
    hop = max(1, n_samp // seq_len)
    win = max(hop * 2, 256)
    hann = np.hanning(win)
    freqs = np.fft.rfftfreq(win, d=1.0 / sr)
    high_mask = freqs >= 2500.0

    rms = np.zeros(seq_len, dtype=np.float64)
    flux = np.zeros(seq_len, dtype=np.float64)
    cent = np.zeros(seq_len, dtype=np.float64)
    hi_ratio = np.zeros(seq_len, dtype=np.float64)
    prev_mag = None

    for t in range(seq_len):
        center = int((t + 0.5) * n_samp / seq_len)
        start = max(0, center - win // 2)
        seg = wav[start : start + win]
        if len(seg) < win:
            seg = np.pad(seg, (0, win - len(seg)))
        seg_w = seg * hann
        rms[t] = np.sqrt(np.mean(seg_w**2) + 1e-10)
        mag = np.abs(np.fft.rfft(seg_w)) + 1e-8
        power = mag**2
        tot_p = float(np.sum(power)) + 1e-10
        cent[t] = float(np.sum(freqs * power) / tot_p) / (0.5 * sr)
        hi_ratio[t] = float(np.sum(power[high_mask]) / tot_p)
        if prev_mag is not None:
            flux[t] = float(np.mean(np.maximum(np.log(mag) - np.log(prev_mag), 0.0)))
        prev_mag = mag

    log_rms = np.log(rms + 1e-6)
    # Clip-wise soft standardization preserves relative contact contrast regardless of room gain/IR
    log_rms_n = (log_rms - np.median(log_rms)) / (np.std(log_rms) + 0.25)
    flux_n = flux / (np.percentile(flux, 95) + 0.15)
    return np.stack([log_rms_n, flux_n, cent, hi_ratio], axis=-1).astype(np.float32)


def _synth_train_audio(
    xy_mm: np.ndarray,
    z_mm: np.ndarray,
    force_n: np.ndarray,
    fps: float,
    rng: np.random.Generator,
    sr: int = 16000,
) -> tuple[np.ndarray, float]:
    """Simple training audio: stationary band-limited scratch ~ sqrt(v*f) * fixed IR."""
    seq_len = len(xy_mm)
    n_samp = int(round(seq_len / fps * sr))
    vel = np.linalg.norm(np.diff(xy_mm, axis=0, prepend=xy_mm[:1]), axis=-1) * fps  # mm/s
    dz = np.diff(z_mm, prepend=z_mm[:1]) * fps  # mm/s

    t_frames = np.linspace(0.0, 1.0, seq_len)
    t_audio = np.linspace(0.0, 1.0, n_samp)
    v_up = np.interp(t_audio, t_frames, vel)
    f_up = np.interp(t_audio, t_frames, force_n)
    c_up = (np.interp(t_audio, t_frames, z_mm) < 0.08).astype(np.float64)

    amp = c_up * np.sqrt(np.maximum(v_up * f_up, 0.0) + 0.05 * f_up)
    b, a = butter(3, [800.0 / (0.5 * sr), 5200.0 / (0.5 * sr)], btype="bandpass")
    grain = filtfilt(b, a, rng.normal(0.0, 1.0, size=n_samp))
    sig = amp * grain

    # Mild simple touchdown tap in training simulator
    touch_frames = np.where((z_mm[:-1] > 0.08) & (z_mm[1:] <= 0.08))[0] + 1
    for tf in touch_frames:
        idx = int(tf / seq_len * n_samp)
        tap_len = min(220, n_samp - idx)
        if tap_len > 10:
            tt = np.arange(tap_len) / sr
            sig[idx : idx + tap_len] += 0.6 * max(-dz[tf] / 80.0, 0.25) * np.exp(-120.0 * tt) * np.sin(2 * np.pi * 420.0 * tt)

    # Fixed training room IR (short exponential decay)
    ir_t = np.arange(128) / sr
    ir = np.exp(-180.0 * ir_t) * np.cos(2 * np.pi * 900.0 * ir_t)
    ir /= np.linalg.norm(ir) + 1e-8
    sig = np.convolve(sig, ir, mode="same")

    snr_db = float(rng.uniform(12.0, 25.0))
    sig_pow = float(np.mean(sig**2)) + 1e-8
    noise_pow = sig_pow / (10.0 ** (snr_db / 10.0))
    wav = sig + rng.normal(0.0, np.sqrt(noise_pow), size=n_samp)
    wav /= np.max(np.abs(wav)) + 1e-6
    return wav.astype(np.float32), snr_db


def generate_sim_train_split(
    n_samples: int,
    seq_len: int,
    fps: float,
    occluder_height_mm: float,
    pen_length_mm: float,
    seed: int,
) -> dict[str, np.ndarray]:
    """Generate Sim-Train split for Track A (train or val_id)."""
    rng = np.random.default_rng(seed)
    obs_vis = np.zeros((n_samples, seq_len, 4), dtype=np.float32)
    obs_aud = np.zeros((n_samples, seq_len, 4), dtype=np.float32)
    z_true = np.zeros((n_samples, seq_len, 6), dtype=np.float32)
    contact = np.zeros((n_samples, seq_len), dtype=np.uint8)
    glyph_ids = np.zeros(n_samples, dtype=np.int32)
    snr_db = np.zeros(n_samples, dtype=np.float32)
    sample_wavs: list[np.ndarray] = []

    t_norm = np.linspace(0.0, 1.0, seq_len)
    for i in range(n_samples):
        gid = int(rng.integers(0, len(TRAIN_GLYPHS)))
        glyph = TRAIN_GLYPHS[gid]
        xy, z_h, force, c_mask = build_tip_trajectory(glyph, seq_len, rng, oom_sharp=False)

        # Mild slant drift (+-4 deg)
        alpha0 = np.deg2rad(rng.uniform(50.0, 64.0))
        alpha_drift = np.deg2rad(rng.uniform(-4.0, 4.0)) * np.sin(np.pi * t_norm + rng.uniform(0, np.pi))
        alpha = np.clip(alpha0 + alpha_drift, np.deg2rad(38.0), np.deg2rad(73.0))

        phi0 = np.deg2rad(rng.uniform(-55.0, 55.0))
        phi_drift = np.deg2rad(rng.uniform(-6.0, 6.0)) * np.cos(np.pi * t_norm)
        phi = phi0 + phi_drift

        p_top, p_rim = rod_keypoints_3d_np(xy, z_h, alpha, phi, pen_length_mm, occluder_height_mm)
        uv_top = project_pinhole_np(p_top) + rng.normal(0.0, 0.0022, size=(seq_len, 2))
        uv_rim = project_pinhole_np(p_rim) + rng.normal(0.0, 0.0022, size=(seq_len, 2))

        wav, snr = _synth_train_audio(xy, z_h, force, fps, rng)
        aud_f = extract_ir_invariant_audio_features(wav, 16000, seq_len)

        obs_vis[i] = np.concatenate([uv_top, uv_rim], axis=-1).astype(np.float32)
        obs_aud[i] = aud_f
        z_true[i] = np.stack([xy[:, 0], xy[:, 1], z_h, force, alpha, phi], axis=-1).astype(np.float32)
        contact[i] = c_mask
        glyph_ids[i] = gid
        snr_db[i] = snr
        if i < 4:
            sample_wavs.append(wav)

    return {
        "obs_vision": obs_vis,
        "obs_audio": obs_aud,
        "z_true": z_true,
        "contact_mask": contact,
        "glyph_id": glyph_ids,
        "snr_db": snr_db,
        "sample_wavs": np.stack(sample_wavs, axis=0) if sample_wavs else np.zeros((0, 1), dtype=np.float32),
    }
