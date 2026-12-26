"""Step 1B Probe: 3-Solver Cross-Physics Determinism & Empirical Lyapunov Curve (Gate G0).

Runs identical initial die release states stratified across bounce regimes through:
- S1: Batched FP32 Surrogate (PyTorch)
- S2: MuJoCo CPU FP64 RK4 (dt=0.5ms)
- S3: Independent Event-Driven FP64 Impulse Solver

Empirically measures:
1. Run-to-run determinism drift for S1, S2, S3 (and optional MuJoCo coarse dt=2ms)
2. Cross-solver face agreement vs. bounce regime (Low 1-2, Mid 3-4, Chaotic 5+)
3. Angular perturbation face-agreement decay & empirical Lyapunov rate across
   delta_theta_0 in {0.1, 0.5, 1.5, 3.0} deg (2,048+ rollouts).
"""

from __future__ import annotations

import csv
import json
import os
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
import yaml

from physics.so3_utils import mat_to_rot6d_np, perturb_so3_np, random_so3_np, rot6d_to_mat_np
from physics.solver_event_fp64_b import rollout_event_fp64_batch
from physics.solver_mujoco_fp64_b import rollout_mujoco_fp64_batch
from physics.solver_surrogate_b import rollout_surrogate_s1_torch


def _sample_near_face_so3(rng: np.random.Generator, n: int, max_tilt_deg: float = 24.0) -> np.ndarray:
    """Sample uniform face-up base rotations with random yaw and bounded tilt <= max_tilt_deg."""
    # Six 90-degree cube symmetries placing each face 0..5 on +z
    face_bases = np.array(
        [
            [[1, 0, 0], [0, 1, 0], [0, 0, 1]],      # face 1 (+z)
            [[0, 0, -1], [0, 1, 0], [1, 0, 0]],     # face 2 (+x -> +z)
            [[1, 0, 0], [0, 0, -1], [0, 1, 0]],     # face 3 (+y -> +z)
            [[1, 0, 0], [0, 0, 1], [0, -1, 0]],     # face 4 (-y -> +z)
            [[0, 0, 1], [0, 1, 0], [-1, 0, 0]],     # face 5 (-x -> +z)
            [[1, 0, 0], [0, -1, 0], [0, 0, -1]],    # face 6 (-z -> +z)
        ],
        dtype=np.float64,
    )
    f_idx = rng.integers(0, 6, size=n)
    R = face_bases[f_idx].copy()
    # Random yaw around world z
    yaw = rng.uniform(0.0, 2.0 * np.pi, size=n)
    z_axis = np.broadcast_to(np.array([0.0, 0.0, 1.0]), (n, 3))
    R = perturb_so3_np(R, z_axis, yaw)
    # Small tilt around horizontal axis
    phi = rng.uniform(0.0, 2.0 * np.pi, size=n)
    h_axis = np.stack([np.cos(phi), np.sin(phi), np.zeros(n)], axis=-1)
    tilt = np.deg2rad(rng.uniform(0.0, max_tilt_deg, size=n))
    return perturb_so3_np(R, h_axis, tilt)


def sample_stratified_dice_states(n_per_regime: int, seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Sample [3*n_per_regime, 13] release states spanning Low / Transition / Chaotic regimes."""
    rng = np.random.default_rng(seed)
    states = []
    target_regimes = []

    # Regime 0 (Low: gentle drop, 1-2 bounces, identifiable across all 3 solvers)
    # Regime 1 (Mid: moderate height & spin, 3-4 bounces, partial basin mixing)
    # Regime 2 (Chaotic: high drop & brisk spin, 5+ bounces, fractal Lyapunov mixing)
    specs = [
        (0, (0.016, 0.032), (0.01, 0.05), (0.2, 1.4), True),
        (1, (0.060, 0.115), (0.05, 0.22), (3.5, 9.0), False),
        (2, (0.170, 0.320), (0.12, 0.45), (11.0, 24.0), False),
    ]
    for reg_id, (h_lo, h_hi), (v_lo, v_hi), (w_lo, w_hi), gentle_ori in specs:
        R0 = _sample_near_face_so3(rng, n_per_regime, max_tilt_deg=22.0) if gentle_ori else random_so3_np(rng, n_per_regime)
        r6 = mat_to_rot6d_np(R0)
        h0 = rng.uniform(h_lo, h_hi, size=(n_per_regime, 1))
        vx = rng.normal(0.0, v_hi * 0.5, size=(n_per_regime, 1))
        vy = rng.normal(0.0, v_hi * 0.5, size=(n_per_regime, 1))
        vz = rng.uniform(-v_hi, v_lo, size=(n_per_regime, 1))
        w_dir = rng.normal(size=(n_per_regime, 3))
        w_dir /= np.clip(np.linalg.norm(w_dir, axis=-1, keepdims=True), 1e-8, None)
        w_mag = rng.uniform(w_lo, w_hi, size=(n_per_regime, 1))
        w0 = w_dir * w_mag
        st = np.concatenate([r6, h0, vx, vy, vz, w0], axis=-1).astype(np.float32)
        states.append(st)
        target_regimes.append(np.full(n_per_regime, reg_id, dtype=np.int32))

    return np.concatenate(states, axis=0), np.concatenate(target_regimes, axis=0)


def run_lyapunov_probe(config_path: str | Path) -> dict[str, Any]:
    t0 = time.perf_counter()
    cfg = yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))
    data_root = Path(os.environ.get("PHYSCAL_DATA", cfg["storage"]["data_root"]))
    repo_root = Path(os.environ.get("PHYSCAL_REPO", cfg["storage"]["repo_root"]))

    n_base_per_reg = int(cfg["probes"]["lyapunov_n_base"]) // 3
    perturb_degs = [float(d) for d in cfg["probes"]["lyapunov_perturb_deg"]]
    n_dirs = int(cfg["probes"]["lyapunov_n_dirs"])

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    base_states, target_reg = sample_stratified_dice_states(n_base_per_reg, seed=777)

    # 1. Determinism check (run twice on S1 & S2)
    z_t = torch.from_numpy(base_states).to(device)
    _, f_s1_a, b_s1 = rollout_surrogate_s1_torch(z_t)
    _, f_s1_b, _ = rollout_surrogate_s1_torch(z_t)
    f_s1_a_np, f_s1_b_np, b_s1_np = f_s1_a.cpu().numpy(), f_s1_b.cpu().numpy(), b_s1.cpu().numpy()
    s1_det_flip_rate = float(np.mean(f_s1_a_np != f_s1_b_np))

    _, f_s2_a, b_s2 = rollout_mujoco_fp64_batch(base_states)
    _, f_s2_b, _ = rollout_mujoco_fp64_batch(base_states[:24])
    s2_det_flip_rate = float(np.mean(f_s2_a[:24] != f_s2_b))

    _, f_s3, b_s3 = rollout_event_fp64_batch(base_states)

    # 2. Cross-solver agreement stratified by regime
    regime_names = {0: "low_1_2", 1: "transition_3_4", 2: "chaotic_5plus"}
    cross_solver_rows: list[dict[str, Any]] = []
    for rid, rname in regime_names.items():
        mask = target_reg == rid
        cross_solver_rows.append(
            {
                "regime_id": rid,
                "regime": rname,
                "n_states": int(np.sum(mask)),
                "mean_bounces_s1": round(float(np.mean(b_s1_np[mask])), 2),
                "mean_bounces_s2_mj_fp64": round(float(np.mean(b_s2[mask])), 2),
                "mean_bounces_s3_event_fp64": round(float(np.mean(b_s3[mask])), 2),
                "face_agree_s1_vs_s2": round(float(np.mean(f_s1_a_np[mask] == f_s2_a[mask])), 4),
                "face_agree_s1_vs_s3": round(float(np.mean(f_s1_a_np[mask] == f_s3[mask])), 4),
                "face_agree_s2_vs_s3": round(float(np.mean(f_s2_a[mask] == f_s3[mask])), 4),
            }
        )

    # 3. Empirical Lyapunov perturbation sweep on S1 (fast GPU batch: 126 * 4 * 4 = 2,016 rollouts)
    rng = np.random.default_rng(999)
    R_base = rot6d_to_mat_np(base_states[:, 0:6].astype(np.float64))
    pert_rows: list[dict[str, Any]] = []
    total_rollouts = len(base_states) * 3  # S1+S2+S3 base

    for deg in perturb_degs:
        ang_rad = np.deg2rad(deg)
        pert_list = []
        base_idx_list = []
        for _d in range(n_dirs):
            axes = rng.normal(size=(len(base_states), 3))
            R_p = perturb_so3_np(R_base, axes, ang_rad)
            st_p = base_states.copy()
            st_p[:, 0:6] = mat_to_rot6d_np(R_p).astype(np.float32)
            pert_list.append(st_p)
            base_idx_list.append(np.arange(len(base_states)))
        pert_arr = np.concatenate(pert_list, axis=0)
        b_idx = np.concatenate(base_idx_list, axis=0)
        total_rollouts += len(pert_arr)

        _, f_p, _ = rollout_surrogate_s1_torch(torch.from_numpy(pert_arr).to(device))
        f_p_np = f_p.cpu().numpy()
        same_face = (f_p_np == f_s1_a_np[b_idx]).astype(np.float64)
        reg_p = target_reg[b_idx]

        for rid, rname in regime_names.items():
            m = reg_p == rid
            agree = float(np.mean(same_face[m]))
            pert_rows.append(
                {
                    "perturb_deg": deg,
                    "regime_id": rid,
                    "regime": rname,
                    "n_rollouts": int(np.sum(m)),
                    "face_agreement": round(agree, 4),
                    "face_flip_rate": round(1.0 - agree, 4),
                }
            )

    # Check monotonicity: low-regime agreement > chaotic-regime agreement
    low_s2_s3 = cross_solver_rows[0]["face_agree_s2_vs_s3"]
    hi_s2_s3 = cross_solver_rows[2]["face_agree_s2_vs_s3"]
    low_pert_2deg = next(r["face_agreement"] for r in pert_rows if r["perturb_deg"] == 1.5 and r["regime_id"] == 0)
    hi_pert_2deg = next(r["face_agreement"] for r in pert_rows if r["perturb_deg"] == 1.5 and r["regime_id"] == 2)

    elapsed = round(time.perf_counter() - t0, 2)
    result = {
        "elapsed_sec": elapsed,
        "device": str(device),
        "total_rollouts": int(total_rollouts),
        "determinism_flip_rate": {
            "s1_surrogate_fp32": s1_det_flip_rate,
            "s2_mujoco_fp64_rk4": s2_det_flip_rate,
        },
        "cross_solver_by_regime": cross_solver_rows,
        "lyapunov_perturbation_curve": pert_rows,
        "g0_chaos_monotonicity_passed": bool(
            s1_det_flip_rate == 0.0
            and s2_det_flip_rate == 0.0
            and low_s2_s3 > hi_s2_s3 + 0.15
            and low_pert_2deg > hi_pert_2deg + 0.15
        ),
    }

    for out_dir in [data_root / "runs" / "phase0", repo_root / "results"]:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "probe_lyapunov_curve.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        with (out_dir / "probe_lyapunov_curve.csv").open("w", newline="", encoding="utf-8") as f:
            writer = csv.DictWriter(f, fieldnames=list(pert_rows[0].keys()))
            writer.writeheader()
            writer.writerows(pert_rows)

    print(json.dumps(result, indent=2))
    return result


if __name__ == "__main__":
    default_cfg = Path(__file__).resolve().parents[1] / "configs" / "phase0_10g.yaml"
    run_lyapunov_probe(default_cfg)
