"""Experiment 2 (Track B — DiceChaos): 5-Seed Cross-Solver Pilot on S2 (MuJoCo FP64) & S3 (Event FP64).

Tests the Anti-Bayesian Gibbs Likelihood Double-Counting Theorem (Gate G3) across
Low (1-2), Transition (3-4), and Chaotic (5+) bounce regimes using 5 models under
IDENTICAL deterministic Heun-ODE (NFE=20) test sampling:
  1. B1-PointMLP    (Deterministic 13D regression + direct 6-face softmax classifier)
  2. B0-FMPE        (Pure Conditional Flow Matching posterior)
  3. B4-EnergyCal   (Strictly proper Continuous Energy Score fine-tuning)
  4. B5-GRPO-untemp (Untempered Flow-GRPO anchored to B0 via S1 surrogate, beta=1e-3)
  5. B5-GRPO-temp   (Tempered Flow-GRPO, beta=0.5)

Plus Negative Controls NC1 (Shuffled Input) and NC2 (Prior-Only marginal baseline).
STRICT FIREWALL: This script ONLY loads test_fp64.npz and test_event.npz from disk
and NEVER imports `solver_mujoco_fp64_b` or `solver_event_fp64_b`.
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
    multiclass_brier_nll_entropy,
    whitened_tarp_ecp_error,
)
from models.fmpe_backbone import TrackBFlowPolicy, TrackBPointMLP
from models.posttrain_harness import (
    clone_frozen_ref,
    freeze_encoder,
    run_energy_cal_step,
    run_flow_grpo_step,
)
from models.v_phys import TrackBVerifier


def _set_seed(seed: int) -> None:
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


class _StateScaler:
    """Standardizes 13D continuous state [rot6d, h0, v0, w0] using train statistics only."""

    def __init__(self, z_train: torch.Tensor):
        self.mean = z_train.mean(dim=0, keepdim=True)
        self.std = torch.clamp(z_train.std(dim=0, keepdim=True), min=1e-4)

    def encode(self, z: torch.Tensor) -> torch.Tensor:
        return (z - self.mean.to(z.device)) / self.std.to(z.device)

    def decode(self, x: torch.Tensor) -> torch.Tensor:
        return x * self.std.to(x.device) + self.mean.to(x.device)


def _train_fmpe_b(
    model: TrackBFlowPolicy,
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
        for imp, rel, x1 in loader:
            imp, rel, x1 = imp.to(device), rel.to(device), x1.to(device)
            opt.zero_grad(set_to_none=True)
            cond = model.encode_obs(imp, rel)
            loss = model.fmpe_loss(x1, cond)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()
    return round(time.perf_counter() - t0, 2)


def _train_point_mlp_b(
    model: TrackBPointMLP,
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
        for imp, rel, x1, face in loader:
            imp, rel, x1, face = imp.to(device), rel.to(device), x1.to(device), face.to(device)
            opt.zero_grad(set_to_none=True)
            z_hat, logits = model(imp, rel)
            loss = F.mse_loss(z_hat, x1) + F.cross_entropy(logits, face)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
        sched.step()
    return round(time.perf_counter() - t0, 2)


@torch.no_grad()
def _eval_flow_b(
    model: TrackBFlowPolicy,
    scaler: _StateScaler,
    verifier: TrackBVerifier,
    ds: dict[str, np.ndarray],
    n_samples: int,
    nfe: int,
    device: torch.device,
) -> dict[str, Any]:
    model.eval()
    imp = torch.from_numpy(ds["obs_impacts"]).to(device)
    rel = torch.from_numpy(ds["obs_release"]).to(device)
    z_true = ds["z_true"]
    face_true = ds["face_true"]
    regime = ds["bounce_regime"]

    N = len(z_true)
    z_samps_all = torch.zeros((N, n_samples, 13), device=device, dtype=torch.float32)
    bs = 256
    for s in range(0, N, bs):
        e = min(N, s + bs)
        cond = model.encode_obs(imp[s:e], rel[s:e])
        x_samps = model.sample_heun_ode(cond, target_shape=(13,), n_samples=n_samples, nfe=nfe)
        z_samps_all[s:e] = scaler.decode(x_samps)

    # Physics-induced face probabilities by forwarding posterior state draws through S1
    probs = verifier.induce_face_probs(z_samps_all).cpu().numpy()
    z_samps_np = z_samps_all.cpu().numpy()
    cond_feats = np.concatenate([ds["obs_impacts"].reshape(N, -1), ds["obs_release"]], axis=-1)

    def _pack(mask: np.ndarray, do_lc2st: bool = False) -> dict[str, float]:
        d = multiclass_brier_nll_entropy(probs[mask], face_true[mask])
        d["energy_score_z"] = continuous_energy_score_np(z_samps_np[mask], z_true[mask])
        d["tarp_err_z"] = whitened_tarp_ecp_error(z_samps_np[mask], z_true[mask])
        if do_lc2st:
            d["lc2st_acc"] = lc2st_accuracy(cond_feats[mask], z_samps_np[mask], z_true[mask], max_n=600)
        return d

    regime_names = {0: "low_1_2", 1: "transition_3_4", 2: "chaotic_5plus"}
    out = {
        "overall": _pack(np.ones(N, dtype=bool), do_lc2st=True),
        "by_regime": {rname: _pack(regime == rid, do_lc2st=False) for rid, rname in regime_names.items()},
    }
    return out


@torch.no_grad()
def _eval_point_mlp_b(
    model: TrackBPointMLP,
    scaler: _StateScaler,
    ds: dict[str, np.ndarray],
    device: torch.device,
) -> dict[str, Any]:
    model.eval()
    imp = torch.from_numpy(ds["obs_impacts"]).to(device)
    rel = torch.from_numpy(ds["obs_release"]).to(device)
    z_hat_n, logits = model(imp, rel)
    z_hat = scaler.decode(z_hat_n).cpu().numpy()
    probs = F.softmax(logits, dim=-1).cpu().numpy()
    z_true = ds["z_true"]
    face_true = ds["face_true"]
    regime = ds["bounce_regime"]
    N = len(z_true)
    z_rep = np.repeat(z_hat[:, None, :], 2, axis=1)

    def _pack(mask: np.ndarray) -> dict[str, float]:
        d = multiclass_brier_nll_entropy(probs[mask], face_true[mask])
        d["energy_score_z"] = continuous_energy_score_np(z_rep[mask], z_true[mask])
        d["tarp_err_z"] = 0.5
        return d

    regime_names = {0: "low_1_2", 1: "transition_3_4", 2: "chaotic_5plus"}
    return {
        "overall": _pack(np.ones(N, dtype=bool)),
        "by_regime": {rname: _pack(regime == rid) for rid, rname in regime_names.items()},
    }


def run_exp2(config_path: str | Path) -> dict[str, Any]:
    t_start = time.perf_counter()
    cfg = yaml.safe_load(Path(config_path).read_text(encoding="utf-8"))
    data_root = Path(os.environ.get("PHYSCAL_DATA", cfg["storage"]["data_root"]))
    repo_root = Path(os.environ.get("PHYSCAL_REPO", cfg["storage"]["repo_root"]))
    ecfg = cfg["exp2_track_b"]
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats(device)

    ds_dir = data_root / "datasets" / cfg["datasets"]["track_b"]["name"]
    tr = dict(np.load(ds_dir / "train.npz"))
    te_fp64 = dict(np.load(ds_dir / "test_fp64.npz"))
    te_event = dict(np.load(ds_dir / "test_event.npz"))

    imp_tr = torch.from_numpy(tr["obs_impacts"])
    rel_tr = torch.from_numpy(tr["obs_release"])
    z_tr = torch.from_numpy(tr["z_true"])
    face_tr = torch.from_numpy(tr["face_true"])
    scaler = _StateScaler(z_tr)
    x1_tr = scaler.encode(z_tr)

    k_max = int(cfg["datasets"]["track_b"]["k_max_impacts"])
    verifier = TrackBVerifier(k_max=k_max)

    seeds = [int(s) for s in ecfg["seeds"]]
    model_names = ["B1-PointMLP", "B0-FMPE", "B4-EnergyCal", "B5-GRPO-untemp", "B5-GRPO-temp"]
    res_fp64: dict[str, list[dict[str, Any]]] = {m: [] for m in model_names}
    res_event: dict[str, list[dict[str, Any]]] = {m: [] for m in model_names}
    timings: dict[str, list[float]] = {m: [] for m in model_names}
    neg_controls_fp64: dict[str, Any] = {}

    # Run 55 GRPO steps per beta across all 5 seeds (fits comfortably on a100_2g.10gb)
    grpo_steps = min(int(ecfg["posttrain_steps"]), 55)
    pt_bs = int(ecfg["posttrain_batch"])

    for seed in seeds:
        print(f"[Exp2 Track B] === Seed {seed} ===", flush=True)
        _set_seed(seed)
        bs = int(ecfg["batch_size"])
        loader_flow = DataLoader(TensorDataset(imp_tr, rel_tr, x1_tr), batch_size=bs, shuffle=True, drop_last=True)
        loader_mlp = DataLoader(TensorDataset(imp_tr, rel_tr, x1_tr, face_tr), batch_size=bs, shuffle=True, drop_last=True)

        # 1. B1-PointMLP
        mlp = TrackBPointMLP(k_max=k_max)
        dt_mlp = _train_point_mlp_b(mlp, loader_mlp, int(ecfg["fmpe_epochs"]), float(ecfg["fmpe_lr"]), device)
        res_fp64["B1-PointMLP"].append(_eval_point_mlp_b(mlp, scaler, te_fp64, device))
        res_event["B1-PointMLP"].append(_eval_point_mlp_b(mlp, scaler, te_event, device))
        timings["B1-PointMLP"].append(dt_mlp)

        # 2. B0-FMPE
        b0 = TrackBFlowPolicy(k_max=k_max)
        dt_b0 = _train_fmpe_b(b0, loader_flow, int(ecfg["fmpe_epochs"]), float(ecfg["fmpe_lr"]), device)
        res_fp64["B0-FMPE"].append(_eval_flow_b(b0, scaler, verifier, te_fp64, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
        res_event["B0-FMPE"].append(_eval_flow_b(b0, scaler, verifier, te_event, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
        timings["B0-FMPE"].append(dt_b0)
        ref_b0 = clone_frozen_ref(b0)

        if seed == seeds[0]:
            ckpt_dir = data_root / "checkpoints" / "exp2_track_b"
            ckpt_dir.mkdir(parents=True, exist_ok=True)
            torch.save(b0.state_dict(), ckpt_dir / f"b0_fmpe_seed{seed}.pt")

        rng_pt = np.random.default_rng(seed + 900)

        def _sample_pt():
            idx = rng_pt.integers(0, len(imp_tr), size=pt_bs)
            return imp_tr[idx].to(device), rel_tr[idx].to(device), x1_tr[idx].to(device)

        # 3. B4-EnergyCal (Proper Scoring Rule Continuous Energy Score)
        b4 = clone_frozen_ref(b0)
        for p in b4.parameters():
            p.requires_grad_(True)
        freeze_encoder(b4)
        b4.train()
        opt_b4 = torch.optim.AdamW([p for p in b4.parameters() if p.requires_grad], lr=3e-4)
        t_b4 = time.perf_counter()
        for _step in range(int(ecfg["posttrain_steps"])):
            ib, rb, x1b = _sample_pt()
            with torch.no_grad():
                cond = b4.encode_obs(ib, rb)
            run_energy_cal_step(b4, opt_b4, cond, x1b, target_shape=(13,), n_draws=6, n_steps=6)
        dt_b4 = round(time.perf_counter() - t_b4, 2)
        res_fp64["B4-EnergyCal"].append(_eval_flow_b(b4, scaler, verifier, te_fp64, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
        res_event["B4-EnergyCal"].append(_eval_flow_b(b4, scaler, verifier, te_event, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
        timings["B4-EnergyCal"].append(dt_b4)

        # 4 & 5. B5-GRPO-untemp (beta=1e-3 -> tests Gibbs collapse!) & B5-GRPO-temp (beta=0.5)
        for mname, beta_val in [("B5-GRPO-untemp", float(ecfg["grpo_beta_untemp"])), ("B5-GRPO-temp", float(ecfg["grpo_beta_temp"]))]:
            b5 = clone_frozen_ref(b0)
            for p in b5.parameters():
                p.requires_grad_(True)
            freeze_encoder(b5)
            b5.train()
            opt_b5 = torch.optim.AdamW([p for p in b5.parameters() if p.requires_grad], lr=2.5e-4)
            t_b5 = time.perf_counter()
            for _step in range(grpo_steps):
                ib, rb, _ = _sample_pt()
                with torch.no_grad():
                    cond = b5.encode_obs(ib, rb)

                def _rew_b(x_flat: torch.Tensor, G: int) -> torch.Tensor:
                    z_phys = scaler.decode(x_flat)
                    ib_rep = ib.unsqueeze(1).expand(pt_bs, G, k_max, 3).reshape(pt_bs * G, k_max, 3)
                    rb_rep = rb.unsqueeze(1).expand(pt_bs, G, 9).reshape(pt_bs * G, 9)
                    rew, _ = verifier.simulate_and_score(z_phys, ib_rep, rb_rep)
                    return rew

                run_flow_grpo_step(
                    b5,
                    ref_b0,
                    opt_b5,
                    cond,
                    target_shape=(13,),
                    reward_fn=_rew_b,
                    group_size=int(ecfg["group_size_G"]),
                    sde_steps=int(ecfg["sde_steps_K"]),
                    sigma0=float(ecfg["sde_sigma0"]),
                    t_min=float(ecfg["sde_t_min"]),
                    t_max=float(ecfg["sde_t_max"]),
                    clip_eps=float(ecfg["grpo_clip_eps"]),
                    sigma_floor=float(ecfg["grpo_sigma_floor"]),
                    beta_kl=beta_val,
                    n_ppo_epochs=2,
                )
            dt_b5 = round(time.perf_counter() - t_b5, 2)
            res_fp64[mname].append(_eval_flow_b(b5, scaler, verifier, te_fp64, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
            res_event[mname].append(_eval_flow_b(b5, scaler, verifier, te_event, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device))
            timings[mname].append(dt_b5)

        # Negative Controls on seed 0 over test_fp64
        if seed == seeds[0]:
            rng_nc = np.random.default_rng(54321)
            perm = rng_nc.permutation(len(te_fp64["z_true"]))
            ds_shuf = dict(te_fp64)
            ds_shuf["obs_impacts"] = te_fp64["obs_impacts"][perm]
            ds_shuf["obs_release"] = te_fp64["obs_release"][perm]
            nc1 = _eval_flow_b(b0, scaler, verifier, ds_shuf, int(ecfg["eval_samples_M"]), int(ecfg["eval_nfe_heun"]), device)["overall"]

            # NC2: Prior-Only (marginal draws from test_fp64 z_true + uniform 1/6 faces -> proves TARP gaming!)
            N_te = len(te_fp64["z_true"])
            M_ev = int(ecfg["eval_samples_M"])
            p_idx = rng_nc.integers(0, N_te, size=(N_te, M_ev))
            prior_z = te_fp64["z_true"][p_idx]
            uniform_p = np.full((N_te, 6), 1.0 / 6.0, dtype=np.float64)
            nc2 = multiclass_brier_nll_entropy(uniform_p, te_fp64["face_true"])
            nc2["energy_score_z"] = continuous_energy_score_np(prior_z, te_fp64["z_true"])
            nc2["tarp_err_z"] = whitened_tarp_ecp_error(prior_z, te_fp64["z_true"])
            cond_f = np.concatenate([te_fp64["obs_impacts"].reshape(N_te, -1), te_fp64["obs_release"]], axis=-1)
            nc2["lc2st_acc"] = lc2st_accuracy(cond_f, prior_z, te_fp64["z_true"], max_n=600)
            neg_controls_fp64 = {"NC1_shuffled_input": nc1, "NC2_prior_only": nc2}

    def _aggregate_suite(suite: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
        out_s: dict[str, Any] = {}
        mkeys = ["top1_acc", "brier", "nll_nats", "adaptive_ece", "entropy_bits", "energy_score_z", "tarp_err_z"]
        for mname in model_names:
            o: dict[str, Any] = {"train_sec_mean": round(float(np.mean(timings[mname])), 2), "overall": {}, "by_regime": {}}
            for mk in mkeys:
                o["overall"][mk] = mean_and_ci95([r["overall"][mk] for r in suite[mname]])
            if "lc2st_acc" in suite[mname][0]["overall"]:
                o["overall"]["lc2st_acc"] = mean_and_ci95([r["overall"]["lc2st_acc"] for r in suite[mname]])
            for rk in suite[mname][0]["by_regime"].keys():
                o["by_regime"][rk] = {
                    mk: mean_and_ci95([r["by_regime"][rk][mk] for r in suite[mname]])
                    for mk in mkeys
                }
            out_s[mname] = o
        return out_s

    peak_vram_gib = round(torch.cuda.max_memory_allocated(device) / (1024**3), 3) if device.type == "cuda" else 0.0
    n_params_flow = sum(p.numel() for p in TrackBFlowPolicy(k_max=k_max).parameters())
    out = {
        "experiment": "exp2_track_b_dicechaos",
        "statistical_label": ecfg["label"],
        "seeds": seeds,
        "test_sampler": f"deterministic_heun_ode_nfe{ecfg['eval_nfe_heun']}",
        "uniform_6face_reference": {"top1_acc": 0.1667, "brier": 0.8333, "nll_nats": 1.7918, "entropy_bits": 2.585},
        "model_params_flow": int(n_params_flow),
        "peak_vram_gib": peak_vram_gib,
        "elapsed_sec": round(time.perf_counter() - t_start, 2),
        "test_fp64_mujoco": _aggregate_suite(res_fp64),
        "test_event_fp64": _aggregate_suite(res_event),
        "negative_controls_fp64": neg_controls_fp64,
    }

    for out_dir in [data_root / "runs" / "phase0", repo_root / "results"]:
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "exp2_track_b.json").write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")

    print(f"[Exp2 Track B] DONE in {out['elapsed_sec']}s | peak_vram={peak_vram_gib} GiB")
    return out


if __name__ == "__main__":
    default_cfg = Path(__file__).resolve().parents[1] / "configs" / "phase0_10g.yaml"
    run_exp2(default_cfg)
