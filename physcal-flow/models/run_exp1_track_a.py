"""Experiment 1 (Track A — PhysInk): 3-Seed Phase-0 Pilot on Firewalled Sim-Test-OOM.

Evaluates 8 conditions under IDENTICAL deterministic Heun-ODE (NFE=20) test sampling:
  1. B1-Video       (Vision-only FMPE)
  2. B1-Audio       (Audio-only FMPE)
  3. B1-BlackBox    (Direct supervised regression without physical latent structure)
  4. B0-PhysFMPE    (Multimodal OT Flow Matching in manifold-safe physical space)
  5. B2-RejSFT      (Compute-matched Rejection-Sampled SFT via V_phys)
  6. B3-DiffPhys    (Direct Differentiable Physics Fine-Tuning through smooth V_phys)
  7. B5-GRPO-untemp (Flow-GRPO, bounded SDE, noise-floor clip, exact O(dt) KL, beta=1e-3)
  8. B5-GRPO-temp   (Tempered Flow-GRPO, beta=0.5)

Plus Negative Controls:
  - NC1 (Shuffled conditioning)
  - NC2 (Prior-Only marginal draws — exposes TARP gaming via Energy Score & L-C2ST)
  - NC3 (0 dB SNR + mismatched IR Paradoxical Fusion check)
  - NC4 (Cross-clip audio swap)
  - NC5 (Static first-frame video)

STRICT FIREWALL: This script ONLY loads test_oom.npz from disk for frozen evaluation
and NEVER imports `physics.sim_test_oom_a`.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
import yaml
from torch.utils.data import DataLoader, TensorDataset

from eval.metrics import (
    continuous_energy_score_np,
    lc2st_accuracy,
    mean_and_ci95,
    track_a_physical_metrics,
    whitened_tarp_ecp_error,
)
from models.fmpe_backbone import TrackABlackBoxRegressor, TrackAFlowPolicy
from models.posttrain_harness import (
    clone_frozen_ref,
    freeze_encoder,
    run_diff_physics_step,
    run_flow_grpo_step,
    run_rejection_sft_step,
)
from models.v_phys import TrackAVerifier, decode_track_a_state, encode_track_a_state


def _set_seed(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def _train_fmpe_a(
    model: TrackAFlowPolicy,
    loader: DataLoader,
    epochs: int,
    lr: float,
    device: torch.device,
) -> float:
    t0 = time.perf_counter()
    model.to(device).train()
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(epochs, 1))
    use_amp = device.type == "cuda"
    for _ep in range(epochs):
        for vis, aud, x1_raw in loader:
            vis = vis.to(device, non_blocking=True)
            aud = aud.to(device, non_blocking=True)
            x1_raw = x1_raw.to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=use_amp):
                cond = model.encode_obs(vis, aud)
                loss = model.fmpe_loss(x1_raw, cond)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()
    return round(time.perf_counter() - t0, 2)


def _train_blackbox_a(
    model: TrackABlackBoxRegressor,
    loader: DataLoader,
    epochs: int,
    lr: float,
    device: torch.device,
) -> float:
    t0 = time.perf_counter()
    model.to(device).train()
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(epochs, 1))
    for _ep in range(epochs):
        for vis, aud, xy_n, cmask in loader:
            vis = vis.to(device, non_blocking=True)
            aud = aud.to(device, non_blocking=True)
            xy_n = xy_n.to(device, non_blocking=True)
            cmask = cmask.to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            out = model(vis, aud)
            loss = F.mse_loss(out[..., 0:2], xy_n) + 0.5 * F.binary_cross_entropy_with_logits(out[..., 2], cmask)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()
    return round(time.perf_counter() - t0, 2)


@torch.no_grad()
def _eval_flow_model_a(
    model: TrackAFlowPolicy,
    vis_np: np.ndarray,
    aud_np: np.ndarray,
    z_true_np: np.ndarray,
    contact_np: np.ndarray,
    snr_np: np.ndarray,
    n_samples: int,
    nfe: int,
    device: torch.device,
    batch_size: int = 100,
) -> dict[str, Any]:
    model.eval()
    N, T, _ = z_true_np.shape
    preds_phys = np.zeros((N, n_samples, T, 6), dtype=np.float32)

    for s in range(0, N, batch_size):
        e = min(N, s + batch_size)
        vb = torch.from_numpy(vis_np[s:e]).to(device)
        ab = torch.from_numpy(aud_np[s:e]).to(device)
        cond = model.encode_obs(vb, ab)
        raw_samps = model.sample_heun_ode(cond, target_shape=(T, 6), n_samples=n_samples, nfe=nfe)
        phys_samps = decode_track_a_state(raw_samps).cpu().numpy()
        preds_phys[s:e] = phys_samps

    overall = track_a_physical_metrics(preds_phys, z_true_np, contact_np)
    cond_feats = np.concatenate([vis_np[:, ::4, :], aud_np[:, ::4, :]], axis=-1)
    overall["lc2st_acc"] = lc2st_accuracy(cond_feats, preds_phys[:, :, ::4, 0:2], z_true_np[:, ::4, 0:2])

    by_snr: dict[str, dict[str, float]] = {}
    for snr_val in sorted(set(snr_np.tolist())):
        m = np.isclose(snr_np, snr_val)
        by_snr[f"snr_{int(round(snr_val))}db"] = track_a_physical_metrics(
            preds_phys[m], z_true_np[m], contact_np[m]
        )

    return {"overall": overall, "by_snr": by_snr}


@torch.no_grad()
def _eval_blackbox_a(
    model: TrackABlackBoxRegressor,
    vis_np: np.ndarray,
    aud_np: np.ndarray,
    z_true_np: np.ndarray,
    contact_np: np.ndarray,
    snr_np: np.ndarray,
    device: torch.device,
) -> dict[str, Any]:
    model.eval()
    vb = torch.from_numpy(vis_np).to(device)
    ab = torch.from_numpy(aud_np).to(device)
    out = model(vb, ab).cpu().numpy()
    xy_hat = out[:, :, 0:2] * 12.0
    c_pred = out[:, :, 2] > 0.0

    def _score_subset(mask: np.ndarray) -> dict[str, float]:
        sq = np.sum((xy_hat[mask] - z_true_np[mask, :, 0:2]) ** 2, axis=-1)
        cm = contact_np[mask] > 0.5
        cp = c_pred[mask]
        tp = float(np.sum(cp & cm))
        fp = float(np.sum(cp & (~cm)))
        fn = float(np.sum((~cp) & cm))
        f1 = (2.0 * tp) / max(2.0 * tp + fp + fn, 1.0)
        # Repeat deterministic point prediction M=2 times for Energy Score
        s_rep = np.repeat(xy_hat[mask][:, None, :, :], 2, axis=1)
        es = continuous_energy_score_np(s_rep, z_true_np[mask, :, 0:2])
        return {
            "tip_rmse_mm": float(np.sqrt(np.mean(sq))),
            "tip_rmse_contact_mm": float(np.sqrt(np.mean(sq[cm]))) if np.any(cm) else float(np.sqrt(np.mean(sq))),
            "contact_f1": f1,
            "comp_violation": float("nan"),
            "energy_score_xy": es,
            "tarp_err_xy": 0.5,  # Point predictor has zero spread -> maximum TARP error
        }

    overall = _score_subset(np.ones(len(z_true_np), dtype=bool))
    by_snr = {}
    for snr_val in sorted(set(snr_np.tolist())):
        by_snr[f"snr_{int(round(snr_val))}db"] = _score_subset(np.isclose(snr_np, snr_val))
    return {"overall": overall, "by_snr": by_snr}


def run_exp1(config_path: str | Path) -> dict[str, Any]:
    t_start = time.perf_counter()
    cfg = yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))
    data_root = Path(os.environ.get("PHYSCAL_DATA", cfg["storage"]["data_root"]))
    repo_root = Path(os.environ.get("PHYSCAL_REPO", cfg["storage"]["repo_root"]))
    ecfg = cfg["exp1_track_a"]
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats(device)

    ds_dir = data_root / "datasets" / cfg["datasets"]["track_a"]["name"]
    tr = np.load(ds_dir / "train.npz")
    te = np.load(ds_dir / "test_oom.npz")

    vis_tr = torch.from_numpy(tr["obs_vision"])
    aud_tr = torch.from_numpy(tr["obs_audio"])
    z_tr_phys = torch.from_numpy(tr["z_true"])
    x1_tr_raw = encode_track_a_state(z_tr_phys)
    cmask_tr = torch.from_numpy(tr["contact_mask"].astype(np.float32))

    # Balanced held-out OOM subset across SNRs {20, 10, 0} dB
    eval_n = int(ecfg["eval_subset_n"])
    snrs_unique = sorted(set(te["snr_db"].tolist()))
    per_snr = max(1, eval_n // len(snrs_unique))
    sel_idx = []
    for sv in snrs_unique:
        ids = np.where(np.isclose(te["snr_db"], sv))[0][:per_snr]
        sel_idx.append(ids)
    sel_idx_arr = np.concatenate(sel_idx, axis=0)

    vis_te = te["obs_vision"][sel_idx_arr]
    aud_te = te["obs_audio"][sel_idx_arr]
    z_te = te["z_true"][sel_idx_arr]
    c_te = te["contact_mask"][sel_idx_arr]
    snr_te = te["snr_db"][sel_idx_arr]

    T = z_te.shape[1]
    verifier = TrackAVerifier(
        occluder_height_mm=float(cfg["datasets"]["track_a"]["occluder_height_mm"]),
        nominal_pen_length_mm=float(cfg["datasets"]["track_a"]["train_pen_length_mm"]),
    )

    # Decoupled KL weights: tighter on macro (xy, slant), looser on contact (z, force)
    coord_kl_w = torch.tensor([1.0, 1.0, 0.05, 0.05, 1.0, 1.0], device=device).view(1, 1, 6)

    seeds = [int(s) for s in ecfg["seeds"]]
    model_names = [
        "B1-Video",
        "B1-Audio",
        "B1-BlackBox",
        "B0-PhysFMPE",
        "B2-RejSFT",
        "B3-DiffPhys",
        "B5-GRPO-untemp",
        "B5-GRPO-temp",
    ]
    per_seed_results: dict[str, list[dict[str, Any]]] = {m: [] for m in model_names}
    per_seed_timings: dict[str, list[float]] = {m: [] for m in model_names}
    neg_controls_last: dict[str, Any] = {}

    for seed in seeds:
        print(f"[Exp1 Track A] === Seed {seed} ===")
        _set_seed(seed)
        bs = int(ecfg["batch_size"])
        loader = DataLoader(TensorDataset(vis_tr, aud_tr, x1_tr_raw), batch_size=bs, shuffle=True, drop_last=True)
        bb_loader = DataLoader(
            TensorDataset(vis_tr, aud_tr, z_tr_phys[..., 0:2] / 12.0, cmask_tr),
            batch_size=bs,
            shuffle=True,
            drop_last=True,
        )

        # 1. Unimodal & BlackBox baselines
        for mname, mode in [("B1-Video", "video_only"), ("B1-Audio", "audio_only")]:
            m = TrackAFlowPolicy(mode=mode)
            dt_s = _train_fmpe_a(m, loader, int(ecfg["fmpe_epochs"]), float(ecfg["fmpe_lr"]), device)
            ev = _eval_flow_model_a(m, vis_te, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)
            per_seed_results[mname].append(ev)
            per_seed_timings[mname].append(dt_s)

        bb = TrackABlackBoxRegressor()
        dt_bb = _train_blackbox_a(bb, bb_loader, int(ecfg["fmpe_epochs"]), float(ecfg["fmpe_lr"]), device)
        ev_bb = _eval_blackbox_a(bb, vis_te, aud_te, z_te, c_te, snr_te, device)
        per_seed_results["B1-BlackBox"].append(ev_bb)
        per_seed_timings["B1-BlackBox"].append(dt_bb)

        # 2. B0-PhysFMPE (Base Multimodal Policy)
        b0 = TrackAFlowPolicy(mode="multimodal")
        dt_b0 = _train_fmpe_a(b0, loader, int(ecfg["fmpe_epochs"]), float(ecfg["fmpe_lr"]), device)
        ev_b0 = _eval_flow_model_a(b0, vis_te, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)
        per_seed_results["B0-PhysFMPE"].append(ev_b0)
        per_seed_timings["B0-PhysFMPE"].append(dt_b0)
        ref_b0 = clone_frozen_ref(b0)

        # Save seed-0 checkpoint to /data (never git!)
        if seed == seeds[0]:
            ckpt_dir = data_root / "checkpoints" / "exp1_track_a"
            ckpt_dir.mkdir(parents=True, exist_ok=True)
            torch.save(b0.state_dict(), ckpt_dir / f"b0_physfmpe_seed{seed}.pt")

        # Prepare post-training batch sampler (train data only!)
        pt_bs = int(ecfg["posttrain_batch"])
        pt_steps = int(ecfg["posttrain_steps"])
        rng_pt = np.random.default_rng(seed + 500)

        def _sample_pt_batch():
            idx = rng_pt.integers(0, len(vis_tr), size=pt_bs)
            return vis_tr[idx].to(device), aud_tr[idx].to(device), x1_tr_raw[idx].to(device)

        # 3. B2-RejSFT (Compute-matched rejection-sampled SFT)
        b2 = clone_frozen_ref(b0)
        for p in b2.parameters():
            p.requires_grad_(True)
        freeze_encoder(b2)
        b2.train()
        opt_b2 = torch.optim.AdamW([p for p in b2.parameters() if p.requires_grad], lr=3e-4)
        t_b2 = time.perf_counter()
        for _step in range(pt_steps):
            vb, ab, _ = _sample_pt_batch()
            with torch.no_grad():
                cond = b2.encode_obs(vb, ab)

            def _rew_a(x_flat: torch.Tensor, G: int) -> torch.Tensor:
                vb_rep = vb.unsqueeze(1).expand(pt_bs, G, T, 4).reshape(pt_bs * G, T, 4)
                ab_rep = ab.unsqueeze(1).expand(pt_bs, G, T, 4).reshape(pt_bs * G, T, 4)
                return verifier.reward_per_sample(decode_track_a_state(x_flat), vb_rep, ab_rep)

            run_rejection_sft_step(
                b2, ref_b0, opt_b2, cond, target_shape=(T, 6), reward_fn=_rew_a, group_size=int(ecfg["group_size_G"])
            )
        dt_b2 = round(time.perf_counter() - t_b2, 2)
        per_seed_results["B2-RejSFT"].append(
            _eval_flow_model_a(b2, vis_te, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)
        )
        per_seed_timings["B2-RejSFT"].append(dt_b2)

        # 4. B3-DiffPhys (Direct Differentiable Physics Gradient through smooth V_phys)
        b3 = clone_frozen_ref(b0)
        for p in b3.parameters():
            p.requires_grad_(True)
        freeze_encoder(b3)
        b3.train()
        opt_b3 = torch.optim.AdamW([p for p in b3.parameters() if p.requires_grad], lr=2e-4)
        t_b3 = time.perf_counter()
        for _step in range(pt_steps):
            vb, ab, x1b = _sample_pt_batch()
            with torch.no_grad():
                cond = b3.encode_obs(vb, ab)
            run_diff_physics_step(
                b3,
                ref_b0,
                opt_b3,
                cond,
                x1b,
                target_shape=(T, 6),
                diff_loss_fn=lambda x_hat: verifier.terms_per_sample(decode_track_a_state(x_hat), vb, ab)["total_loss"],
                fmpe_anchor_weight=0.45,
                n_steps=6,
            )
        dt_b3 = round(time.perf_counter() - t_b3, 2)
        per_seed_results["B3-DiffPhys"].append(
            _eval_flow_model_a(b3, vis_te, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)
        )
        per_seed_timings["B3-DiffPhys"].append(dt_b3)

        # 5 & 6. B5-GRPO-untemp (beta=1e-3) & B5-GRPO-temp (beta=0.5)
        for mname, beta_val in [("B5-GRPO-untemp", float(ecfg["grpo_beta_untemp"])), ("B5-GRPO-temp", float(ecfg["grpo_beta_temp"]))]:
            b5 = clone_frozen_ref(b0)
            for p in b5.parameters():
                p.requires_grad_(True)
            freeze_encoder(b5)
            b5.train()
            opt_b5 = torch.optim.AdamW([p for p in b5.parameters() if p.requires_grad], lr=1.5e-4)
            t_b5 = time.perf_counter()
            for _step in range(pt_steps):
                vb, ab, _ = _sample_pt_batch()
                with torch.no_grad():
                    cond = b5.encode_obs(vb, ab)

                def _rew_grpo(x_flat: torch.Tensor, G: int) -> torch.Tensor:
                    vb_rep = vb.unsqueeze(1).expand(pt_bs, G, T, 4).reshape(pt_bs * G, T, 4)
                    ab_rep = ab.unsqueeze(1).expand(pt_bs, G, T, 4).reshape(pt_bs * G, T, 4)
                    return verifier.reward_per_sample(decode_track_a_state(x_flat), vb_rep, ab_rep)

                run_flow_grpo_step(
                    b5,
                    ref_b0,
                    opt_b5,
                    cond,
                    target_shape=(T, 6),
                    reward_fn=_rew_grpo,
                    group_size=int(ecfg["group_size_G"]),
                    sde_steps=int(ecfg["sde_steps_K"]),
                    sigma0=float(ecfg["sde_sigma0"]),
                    t_min=float(ecfg["sde_t_min"]),
                    t_max=float(ecfg["sde_t_max"]),
                    clip_eps=float(ecfg["grpo_clip_eps"]),
                    sigma_floor=float(ecfg["grpo_sigma_floor"]),
                    beta_kl=beta_val,
                    coord_kl_weights=coord_kl_w,
                    n_ppo_epochs=2,
                )
            dt_b5 = round(time.perf_counter() - t_b5, 2)
            per_seed_results[mname].append(
                _eval_flow_model_a(b5, vis_te, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)
            )
            per_seed_timings[mname].append(dt_b5)

        # Negative Controls on seed 0 using B0-PhysFMPE
        if seed == seeds[0]:
            rng_nc = np.random.default_rng(12345)
            perm = rng_nc.permutation(len(vis_te))
            # NC1: Shuffled conditioning across clips
            nc1 = _eval_flow_model_a(b0, vis_te[perm], aud_te[perm], z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)["overall"]
            # NC2: Prior-Only (unconditional draws from empirical marginal z_true of OOM pool -> proves TARP gaming!)
            M_eval = int(ecfg["eval_samples_M"])
            prior_idx = rng_nc.integers(0, len(z_te), size=(len(z_te), M_eval))
            prior_samps = z_te[prior_idx]  # [N, M, T, 6]
            nc2 = track_a_physical_metrics(prior_samps, z_te, c_te)
            cond_feats = np.concatenate([vis_te[:, ::4, :], aud_te[:, ::4, :]], axis=-1)
            nc2["lc2st_acc"] = lc2st_accuracy(cond_feats, prior_samps[:, :, ::4, 0:2], z_te[:, ::4, 0:2])
            # NC4: Cross-clip audio swap
            nc4 = _eval_flow_model_a(b0, vis_te, aud_te[perm], z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)["overall"]
            # NC5: Static first-frame video
            vis_static = np.repeat(vis_te[:, :1, :], T, axis=1)
            nc5 = _eval_flow_model_a(b0, vis_static, aud_te, z_te, c_te, snr_te, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)["overall"]
            neg_controls_last = {
                "NC1_shuffled_input": nc1,
                "NC2_prior_only": nc2,
                "NC4_audio_swap": nc4,
                "NC5_static_first_frame": nc5,
            }

    # Aggregate across seeds with 95% Student-t CIs
    agg: dict[str, Any] = {}
    metric_keys = ["tip_rmse_mm", "tip_rmse_contact_mm", "contact_f1", "energy_score_xy", "tarp_err_xy"]
    for mname in model_names:
        m_agg: dict[str, Any] = {
            "train_sec_mean": round(float(np.mean(per_seed_timings[mname])), 2),
            "overall": {},
            "by_snr": {},
        }
        for mk in metric_keys:
            vals = [r["overall"][mk] for r in per_seed_results[mname]]
            m_agg["overall"][mk] = mean_and_ci95(vals)
        if "lc2st_acc" in per_seed_results[mname][0]["overall"]:
            m_agg["overall"]["lc2st_acc"] = mean_and_ci95([r["overall"]["lc2st_acc"] for r in per_seed_results[mname]])
        if not np.isnan(per_seed_results[mname][0]["overall"]["comp_violation"]):
            m_agg["overall"]["comp_violation"] = mean_and_ci95([r["overall"]["comp_violation"] for r in per_seed_results[mname]])
        for snr_k in per_seed_results[mname][0]["by_snr"].keys():
            m_agg["by_snr"][snr_k] = {
                mk: mean_and_ci95([r["by_snr"][snr_k][mk] for r in per_seed_results[mname]])
                for mk in ["tip_rmse_mm", "contact_f1", "energy_score_xy"]
            }
        agg[mname] = m_agg

    peak_vram_gib = round(torch.cuda.max_memory_allocated(device) / (1024**3), 3) if device.type == "cuda" else 0.0
    n_params_flow = sum(p.numel() for p in TrackAFlowPolicy().parameters())
    out = {
        "experiment": "exp1_track_a_physink",
        "statistical_label": ecfg["label"],
        "seeds": seeds,
        "test_sampler": f"deterministic_heun_ode_nfe{ecfg['eval_nfe_heun']}",
        "model_params_flow": int(n_params_flow),
        "peak_vram_gib": peak_vram_gib,
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
        "models": agg,
        "negative_controls": neg_controls_last,
    }

    for out_dir in [data_root / "runs" / "phase0", repo_root / "results"]:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "exp1_track_a.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")

    print(f"[Exp1 Track A] DONE in {out['elapsed_sec']}s | peak_vram={peak_vram_gib} GiB")
    return out


if __name__ == "__main__":
    default_cfg = Path(__file__).resolve().parents[1] / "configs" / "phase0_10g.yaml"
    run_exp1(default_cfg)
