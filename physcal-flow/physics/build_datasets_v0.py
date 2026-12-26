"""Step 2: Deterministic Cross-Physics Dataset Builder + SHA-256 Provenance Manifests.

Synthesizes into /data/ngocnt/physcal-flow/datasets/:
1. physink_v0/:
   - train.npz (8,000 Sim-Train)
   - val_id.npz (1,000 Sim-Train)
   - test_oom.npz (1,500 Sim-Test-OOM across SNR {20, 10, 0} dB, unseen sharp glyphs)
   - sample_audio/*.wav (qualitative inspection clips)
2. dicechaos_v0/:
   - train.npz (12,000 S1 Surrogate FP32, stratified across 3 bounce regimes)
   - val_id.npz (2,000 S1 Surrogate FP32)
   - test_fp64.npz (2,000 Firewalled S2 MuJoCo CPU FP64 RK4)
   - test_event.npz (2,000 Firewalled S3 Independent Event-Driven FP64)

Writes manifests/dataset_sha256.json to both /data and lightweight repo manifests/.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
import torch
import yaml

from physics.probe_lyapunov_b import sample_stratified_dice_states
from physics.sim_test_oom_a import generate_sim_test_oom_split
from physics.sim_train_a import generate_sim_train_split
from physics.so3_utils import mat_to_rot6d_np, perturb_so3_np, rot6d_to_mat_np
from physics.solver_event_fp64_b import rollout_event_fp64_batch
from physics.solver_mujoco_fp64_b import rollout_mujoco_fp64_batch
from physics.solver_surrogate_b import rollout_surrogate_s1_torch


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _make_noisy_dice_obs(
    z_states: np.ndarray,
    impacts_clean: np.ndarray,
    angle_noise_deg: float,
    seed: int,
) -> tuple[np.ndarray, np.ndarray]:
    """Corrupt release cue & impact timings with realistic camera/mic measurement noise."""
    rng = np.random.default_rng(seed)
    n = len(z_states)

    # Noisy visual release orientation (sigma_theta ~ 2 deg) + height/velocity cue
    R_true = rot6d_to_mat_np(z_states[:, 0:6].astype(np.float64))
    axes = rng.normal(size=(n, 3))
    angles = rng.normal(0.0, np.deg2rad(angle_noise_deg), size=n)
    R_noisy = perturb_so3_np(R_true, axes, angles)
    r6_noisy = mat_to_rot6d_np(R_noisy)
    h_noisy = z_states[:, 6:7] + rng.normal(0.0, 0.004, size=(n, 1))
    vz_noisy = z_states[:, 9:10] + rng.normal(0.0, 0.05, size=(n, 1))
    speed_noisy = np.linalg.norm(z_states[:, 7:10], axis=-1, keepdims=True) + rng.normal(0.0, 0.05, size=(n, 1))
    obs_release = np.concatenate([r6_noisy, h_noisy, vz_noisy, speed_noisy], axis=-1).astype(np.float32)

    # Noisy impact timestamps (+-2.5 ms jitter) & log-energy jitter
    obs_imp = impacts_clean.copy()
    valid = obs_imp[:, :, 2] > 0.5
    obs_imp[:, :, 0] = np.where(valid, np.clip(obs_imp[:, :, 0] + rng.normal(0.0, 0.0025, size=obs_imp[:, :, 0].shape), 0.0, 2.0), 0.0)
    obs_imp[:, :, 1] = np.where(valid, obs_imp[:, :, 1] + rng.normal(0.0, 0.18, size=obs_imp[:, :, 1].shape), 0.0)
    return obs_imp.astype(np.float32), obs_release


def _parallel_batch(fn, z_states: np.ndarray, k_max: int, n_workers: int = 4):
    chunks = np.array_split(z_states, n_workers)
    with ProcessPoolExecutor(max_workers=n_workers) as ex:
        res = list(ex.map(fn, chunks, [k_max] * len(chunks)))
    imp = np.concatenate([r[0] for r in res], axis=0)
    faces = np.concatenate([r[1] for r in res], axis=0)
    bounces = np.concatenate([r[2] for r in res], axis=0)
    return imp, faces, bounces


def build_all_datasets(config_path: str | Path) -> dict[str, Any]:
    t0 = time.perf_counter()
    cfg = yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))
    data_root = Path(os.environ.get("PHYSCAL_DATA", cfg["storage"]["data_root"]))
    repo_root = Path(os.environ.get("PHYSCAL_REPO", cfg["storage"]["repo_root"]))
    seed_base = int(cfg["seed_base"])

    # ---------------- TRACK A: physink_v0 ----------------
    ca = cfg["datasets"]["track_a"]
    dir_a = data_root / "datasets" / ca["name"]
    (dir_a / "sample_audio").mkdir(parents=True, exist_ok=True)

    print("[build_datasets] Generating Track A (physink_v0)...")
    tr_a = generate_sim_train_split(
        n_samples=int(ca["n_train"]),
        seq_len=int(ca["seq_len"]),
        fps=float(ca["fps"]),
        occluder_height_mm=float(ca["occluder_height_mm"]),
        pen_length_mm=float(ca["train_pen_length_mm"]),
        seed=seed_base + 1,
    )
    va_a = generate_sim_train_split(
        n_samples=int(ca["n_val_id"]),
        seq_len=int(ca["seq_len"]),
        fps=float(ca["fps"]),
        occluder_height_mm=float(ca["occluder_height_mm"]),
        pen_length_mm=float(ca["train_pen_length_mm"]),
        seed=seed_base + 2,
    )
    te_a = generate_sim_test_oom_split(
        n_per_snr=int(ca["n_test_oom_per_snr"]),
        snrs_db=[float(s) for s in ca["test_oom_snrs_db"]],
        seq_len=int(ca["seq_len"]),
        fps=float(ca["fps"]),
        occluder_height_mm=float(ca["occluder_height_mm"]),
        pen_length_range_mm=(float(ca["test_pen_length_range_mm"][0]), float(ca["test_pen_length_range_mm"][1])),
        seed=seed_base + 3,
    )

    # Assert strict glyph disjointness between train and test_oom
    overlap = set(tr_a["glyph_id"].tolist()).intersection(set(te_a["glyph_id"].tolist()))
    assert len(overlap) == 0, f"LEAKAGE DETECTED: overlapping glyph IDs {overlap}"

    # Export sample WAVs for qualitative inspection
    for idx in range(min(2, len(tr_a["sample_wavs"]))):
        sf.write(dir_a / "sample_audio" / f"train_sample_{idx}.wav", tr_a["sample_wavs"][idx], 16000)
    for idx in range(min(3, len(te_a["sample_wavs"]))):
        sf.write(dir_a / "sample_audio" / f"test_oom_sample_{idx}.wav", te_a["sample_wavs"][idx], 16000)

    tr_a.pop("sample_wavs", None)
    va_a.pop("sample_wavs", None)
    te_a.pop("sample_wavs", None)

    np.savez_compressed(dir_a / "train.npz", **tr_a)
    np.savez_compressed(dir_a / "val_id.npz", **va_a)
    np.savez_compressed(dir_a / "test_oom.npz", **te_a)

    # ---------------- TRACK B: dicechaos_v0 ----------------
    cb = cfg["datasets"]["track_b"]
    dir_b = data_root / "datasets" / cb["name"]
    dir_b.mkdir(parents=True, exist_ok=True)
    k_max = int(cb["k_max_impacts"])
    ang_noise = float(cb["release_angle_noise_deg"])
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    print("[build_datasets] Generating Track B (dicechaos_v0) across 3 solvers...")
    z_tr, reg_tr = sample_stratified_dice_states(int(cb["n_train"]) // 3, seed=seed_base + 11)
    imp_tr_c, face_tr, b_tr = rollout_surrogate_s1_torch(torch.from_numpy(z_tr).to(device), k_max=k_max)
    imp_tr, rel_tr = _make_noisy_dice_obs(z_tr, imp_tr_c.cpu().numpy(), ang_noise, seed=seed_base + 12)
    np.savez_compressed(
        dir_b / "train.npz",
        z_true=z_tr,
        obs_impacts=imp_tr,
        obs_release=rel_tr,
        face_true=face_tr.cpu().numpy().astype(np.int64),
        bounce_count=b_tr.cpu().numpy().astype(np.int32),
        bounce_regime=reg_tr,
    )

    z_va, reg_va = sample_stratified_dice_states(int(cb["n_val_id"]) // 3, seed=seed_base + 13)
    imp_va_c, face_va, b_va = rollout_surrogate_s1_torch(torch.from_numpy(z_va).to(device), k_max=k_max)
    imp_va, rel_va = _make_noisy_dice_obs(z_va, imp_va_c.cpu().numpy(), ang_noise, seed=seed_base + 14)
    np.savez_compressed(
        dir_b / "val_id.npz",
        z_true=z_va,
        obs_impacts=imp_va,
        obs_release=rel_va,
        face_true=face_va.cpu().numpy().astype(np.int64),
        bounce_count=b_va.cpu().numpy().astype(np.int32),
        bounce_regime=reg_va,
    )

    # Firewalled S2: MuJoCo CPU FP64 RK4
    n_workers = min(4, os.cpu_count() or 2)
    z_fp64, reg_fp64 = sample_stratified_dice_states(int(cb["n_test_fp64"]) // 3, seed=seed_base + 15)
    imp_fp64_c, face_fp64, b_fp64 = _parallel_batch(rollout_mujoco_fp64_batch, z_fp64, k_max, n_workers=n_workers)
    imp_fp64, rel_fp64 = _make_noisy_dice_obs(z_fp64, imp_fp64_c, ang_noise, seed=seed_base + 16)
    np.savez_compressed(
        dir_b / "test_fp64.npz",
        z_true=z_fp64,
        obs_impacts=imp_fp64,
        obs_release=rel_fp64,
        face_true=face_fp64,
        bounce_count=b_fp64,
        bounce_regime=reg_fp64,
    )

    # Firewalled S3: Independent FP64 Event-Driven Hard-Impulse Solver
    z_ev, reg_ev = sample_stratified_dice_states(int(cb["n_test_event"]) // 3, seed=seed_base + 17)
    imp_ev_c, face_ev, b_ev = _parallel_batch(rollout_event_fp64_batch, z_ev, k_max, n_workers=n_workers)
    imp_ev, rel_ev = _make_noisy_dice_obs(z_ev, imp_ev_c, ang_noise, seed=seed_base + 18)
    np.savez_compressed(
        dir_b / "test_event.npz",
        z_true=z_ev,
        obs_impacts=imp_ev,
        obs_release=rel_ev,
        face_true=face_ev,
        bounce_count=b_ev,
        bounce_regime=reg_ev,
    )

    # Build SHA-256 provenance manifest
    shard_paths = [
        dir_a / "train.npz",
        dir_a / "val_id.npz",
        dir_a / "test_oom.npz",
        dir_b / "train.npz",
        dir_b / "val_id.npz",
        dir_b / "test_fp64.npz",
        dir_b / "test_event.npz",
    ]
    files_meta: dict[str, Any] = {}
    for p in shard_paths:
        arr = np.load(p)
        files_meta[str(p.relative_to(data_root))] = {
            "bytes": int(p.stat().st_size),
            "sha256": _sha256(p),
            "n_rows": int(arr["z_true"].shape[0]),
            "keys": list(arr.files),
        }

    manifest = {
        "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "elapsed_sec": round(time.perf_counter() - t0, 2),
        "data_root": str(data_root),
        "track_a_glyph_overlap_count": 0,
        "track_a_train_glyphs": len(set(tr_a["glyph_id"].tolist())),
        "track_a_test_oom_glyphs": len(set(te_a["glyph_id"].tolist())),
        "track_b_solvers": {
            "train_val": "S1_batched_torch_fp32_surrogate",
            "test_fp64": "S2_mujoco_cpu_fp64_rk4_dt0p5ms",
            "test_event": "S3_independent_event_driven_fp64_impulse",
        },
        "files": files_meta,
    }

    for target in [data_root / "manifests" / "dataset_sha256.json", repo_root / "manifests" / "dataset_sha256.json"]:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    print(json.dumps(manifest, indent=2))
    return manifest


if __name__ == "__main__":
    default_cfg = Path(__file__).resolve().parents[1] / "configs" / "phase0_10g.yaml"
    build_all_datasets(default_cfg)
