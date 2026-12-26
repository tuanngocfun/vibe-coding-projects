"""Unified Post-Training Harness implementing B0, B2-RejSFT, B3-DiffPhys,
B4-EnergyCal (Proper Scoring Rule), and B5-FlowGRPO (Untempered & Tempered).

Strictly enforces:
- Frozen conditioning encoder during RL/post-training (matching pi-Fold discipline)
- Identical bounded SDE [0.05, 0.95] + noise-floor-clipped advantage + exact O(dt) KL
- Clean compute/VRAM telemetry per stage.
"""

from __future__ import annotations

import copy
from typing import Callable

import torch
import torch.nn as nn
import torch.nn.functional as F

from models.fmpe_backbone import BaseFlowPolicy, clipped_grpo_advantage, exact_step_kl


def freeze_encoder(policy: BaseFlowPolicy) -> None:
    """Freeze conditioning encoder parameters during post-training (pi-Fold protocol)."""
    if hasattr(policy, "encoder"):
        for p in policy.encoder.parameters():
            p.requires_grad_(False)


def continuous_energy_score_loss(samples: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    """Strictly proper Continuous Energy Score loss (Gneiting & Raftery 2007).

    Args:
        samples: [B, M, D] generated posterior draws (differentiable)
        target:  [B, D] ground-truth latent state
    """
    B, M, D = samples.shape
    flat_s = samples.reshape(B, M, -1)
    flat_t = target.reshape(B, 1, -1)
    term1 = torch.linalg.norm(flat_s - flat_t, dim=-1).mean(dim=-1)  # [B]
    # Pairwise distances among M samples (exclude diagonal)
    pdist = torch.cdist(flat_s, flat_s, p=2)  # [B, M, M]
    eye_mask = 1.0 - torch.eye(M, device=samples.device, dtype=samples.dtype).unsqueeze(0)
    term2 = (pdist * eye_mask).sum(dim=(-1, -2)) / max(M * (M - 1), 1)
    return (term1 - 0.5 * term2).mean()


def run_rejection_sft_step(
    policy: BaseFlowPolicy,
    ref_policy: BaseFlowPolicy,
    optimizer: torch.optim.Optimizer,
    cond: torch.Tensor,
    target_shape: tuple[int, ...],
    reward_fn: Callable[[torch.Tensor, int], torch.Tensor],
    group_size: int = 10,
    top_k: int = 2,
    nfe_rollout: int = 16,
) -> dict[str, float]:
    """B2-RejSFT: Sample G candidates from frozen pi_ref, keep top-k by V_phys, SFT update."""
    B = cond.shape[0]
    with torch.no_grad():
        cands = ref_policy.sample_heun_ode(cond, target_shape, n_samples=group_size, nfe=nfe_rollout)
        flat_cands = cands.reshape(B * group_size, *target_shape)
        rewards = reward_fn(flat_cands, group_size).reshape(B, group_size)
        top_idx = torch.topk(rewards, k=min(top_k, group_size), dim=-1).indices  # [B, top_k]
        gather_idx = top_idx.view(B, -1, *([1] * len(target_shape))).expand(B, -1, *target_shape)
        best_x = torch.gather(cands, dim=1, index=gather_idx).reshape(B * top_idx.shape[1], *target_shape)
        cond_rep = cond.unsqueeze(1).expand(B, top_idx.shape[1], *cond.shape[1:]).reshape(
            B * top_idx.shape[1], *cond.shape[1:]
        )

    optimizer.zero_grad(set_to_none=True)
    loss = policy.fmpe_loss(best_x, cond_rep)
    loss.backward()
    nn.utils.clip_grad_norm_(policy.parameters(), 1.0)
    optimizer.step()
    return {"loss": float(loss.item()), "mean_reward": float(rewards.mean().item())}


def run_diff_physics_step(
    policy: BaseFlowPolicy,
    ref_policy: BaseFlowPolicy,
    optimizer: torch.optim.Optimizer,
    cond: torch.Tensor,
    x1_true: torch.Tensor,
    target_shape: tuple[int, ...],
    diff_loss_fn: Callable[[torch.Tensor], torch.Tensor],
    fmpe_anchor_weight: float = 0.35,
    n_steps: int = 6,
) -> dict[str, float]:
    """B3-DiffPhys: Direct differentiable gradient through smooth V_phys + FMPE anchor."""
    optimizer.zero_grad(set_to_none=True)
    x_hat = policy.sample_diff_midpoint(cond, target_shape, n_steps=n_steps)
    l_phys = diff_loss_fn(x_hat).mean()
    l_anchor = policy.fmpe_loss(x1_true, cond)
    loss = l_phys + fmpe_anchor_weight * l_anchor
    loss.backward()
    nn.utils.clip_grad_norm_(policy.parameters(), 1.0)
    optimizer.step()
    return {"loss": float(loss.item()), "l_phys": float(l_phys.item()), "l_anchor": float(l_anchor.item())}


def run_energy_cal_step(
    policy: BaseFlowPolicy,
    optimizer: torch.optim.Optimizer,
    cond: torch.Tensor,
    x1_true: torch.Tensor,
    target_shape: tuple[int, ...],
    n_draws: int = 6,
    n_steps: int = 6,
    fmpe_anchor_weight: float = 0.25,
) -> dict[str, float]:
    """B4-EnergyCal: Strictly proper Continuous Energy Score + light FMPE anchor."""
    B = cond.shape[0]
    optimizer.zero_grad(set_to_none=True)
    cond_rep = cond.unsqueeze(1).expand(B, n_draws, *cond.shape[1:]).reshape(B * n_draws, *cond.shape[1:])
    draws = policy.sample_diff_midpoint(cond_rep, target_shape, n_steps=n_steps).reshape(B, n_draws, *target_shape)
    l_es = continuous_energy_score_loss(draws, x1_true)
    l_fmpe = policy.fmpe_loss(x1_true, cond)
    loss = l_es + fmpe_anchor_weight * l_fmpe
    loss.backward()
    nn.utils.clip_grad_norm_(policy.parameters(), 1.0)
    optimizer.step()
    return {"loss": float(loss.item()), "l_energy_score": float(l_es.item())}


def run_flow_grpo_step(
    policy: BaseFlowPolicy,
    ref_policy: BaseFlowPolicy,
    optimizer: torch.optim.Optimizer,
    cond: torch.Tensor,
    target_shape: tuple[int, ...],
    reward_fn: Callable[[torch.Tensor, int], torch.Tensor],
    group_size: int = 10,
    sde_steps: int = 10,
    sigma0: float = 0.35,
    t_min: float = 0.05,
    t_max: float = 0.95,
    clip_eps: float = 0.20,
    sigma_floor: float = 0.05,
    beta_kl: float = 1e-3,
    coord_kl_weights: torch.Tensor | None = None,
    n_ppo_epochs: int = 2,
) -> dict[str, float]:
    """B5-FlowGRPO: Bounded SDE rollout + noise-floor-clipped advantage + exact O(dt) KL."""
    B = cond.shape[0]
    BG = B * group_size
    cond_rep = cond.unsqueeze(1).expand(B, group_size, *cond.shape[1:]).reshape(BG, *cond.shape[1:])

    traj = policy.rollout_bounded_sde(
        cond,
        target_shape=target_shape,
        group_size=group_size,
        n_steps=sde_steps,
        sigma0=sigma0,
        t_min=t_min,
        t_max=t_max,
    )
    with torch.no_grad():
        rewards = reward_fn(traj.x_final, group_size).reshape(B, group_size)
        adv = clipped_grpo_advantage(rewards, sigma_floor=sigma_floor).reshape(BG)

    total_pg = 0.0
    total_kl = 0.0
    for _ in range(n_ppo_epochs):
        optimizer.zero_grad(set_to_none=True)
        pg_acc = torch.tensor(0.0, device=cond.device)
        kl_acc = torch.tensor(0.0, device=cond.device)
        for k in range(sde_steps):
            x_k = traj.xs[k]
            x_next = traj.x_nexts[k]
            t_k = traj.ts[k]
            old_lp = traj.log_probs[k]

            new_lp, v_cur = policy.transition_log_prob_and_v(x_k, x_next, t_k, traj.dt, sigma0, cond_rep)
            with torch.no_grad():
                tk_t = torch.full((BG,), t_k, device=cond.device, dtype=cond.dtype)
                v_ref = ref_policy.velocity(x_k, tk_t, cond_rep)

            log_ratio = torch.clamp(new_lp - old_lp, -5.0, 5.0)
            ratio = torch.exp(log_ratio)
            surr1 = ratio * adv
            surr2 = torch.clamp(ratio, 1.0 - clip_eps, 1.0 + clip_eps) * adv
            pg_acc = pg_acc - torch.minimum(surr1, surr2).mean() / sde_steps

            step_kl = exact_step_kl(v_cur, v_ref, tk_t, traj.dt, sigma0, coord_weights=coord_kl_weights)
            kl_acc = kl_acc + step_kl.mean()

        loss = pg_acc + beta_kl * kl_acc
        loss.backward()
        nn.utils.clip_grad_norm_(policy.parameters(), 1.0)
        optimizer.step()
        total_pg = float(pg_acc.item())
        total_kl = float(kl_acc.item())

    return {
        "pg_loss": total_pg,
        "kl": total_kl,
        "mean_reward": float(rewards.mean().item()),
        "reward_std": float(rewards.std(dim=-1).mean().item()),
    }


def clone_frozen_ref(policy: BaseFlowPolicy) -> BaseFlowPolicy:
    ref = copy.deepcopy(policy)
    ref.eval()
    for p in ref.parameters():
        p.requires_grad_(False)
    return ref
