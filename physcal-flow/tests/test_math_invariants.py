"""Unit tests for locked mathematical & physical invariants in PhysCal-Flow.

Verifies:
1. Bounded SDE coefficients are strictly finite on [0.05, 0.95] (no t->0 singularity)
2. Exact O(dt) scaling of closed-form KL across step refinements
3. Noise-floor-clipped GRPO advantage never explodes when std(R) == 0
4. Continuous 6D SO(3) Gram-Schmidt maps arbitrary R^6 vectors to orthonormal det=+1 matrices
5. Fischer-Burmeister complementarity is zero iff (z >= 0, f >= 0, z * f == 0)
6. Continuous Energy Score & Whitened TARP catch unconditional prior (NC2) TARP gaming
"""

from __future__ import annotations

import numpy as np
import torch

from eval.metrics import continuous_energy_score_np, whitened_tarp_ecp_error
from models.fmpe_backbone import bounded_sde_coefficients, clipped_grpo_advantage, exact_step_kl
from models.v_phys import decode_track_a_state, fischer_burmeister_loss
from physics.so3_utils import mat_to_quat_wxyz_np, quat_wxyz_to_mat_np, rot6d_to_mat_np, rot6d_to_mat_torch


def test_quat_rotation_roundtrip() -> None:
    rng = np.random.default_rng(19)
    R = rot6d_to_mat_np(rng.normal(size=(64, 6)))
    for i in range(64):
        q = mat_to_quat_wxyz_np(R[i])
        R2 = quat_wxyz_to_mat_np(q)
        assert np.max(np.abs(R[i] - R2)) < 1e-6


def test_bounded_sde_finite_and_exact_odt_kl() -> None:
    t_grid = torch.linspace(0.05, 0.95, 50)
    sigma_t, c_v, c_x = bounded_sde_coefficients(t_grid, sigma0=0.35)
    assert torch.isfinite(sigma_t).all() and (sigma_t > 0.05).all()
    assert torch.isfinite(c_v).all() and torch.isfinite(c_x).all()

    v1 = torch.randn(16, 13)
    v2 = torch.randn(16, 13)
    t_mid = torch.full((16,), 0.45)
    kl_dt1 = exact_step_kl(v1, v2, t_mid, dt=0.10, sigma0=0.35)
    kl_dt2 = exact_step_kl(v1, v2, t_mid, dt=0.05, sigma0=0.35)
    assert torch.allclose(kl_dt1, 2.0 * kl_dt2, rtol=1e-5, atol=1e-6)
    assert torch.allclose(exact_step_kl(v1, v1, t_mid, dt=0.10, sigma0=0.35), torch.zeros(16))


def test_noise_floor_clipped_grpo_advantage_stable() -> None:
    # Identical rewards (pure flat chaos): std == 0 -> advantage must be exact 0, not NaN/inf
    flat_r = torch.full((8, 12), -3.5)
    adv_flat = clipped_grpo_advantage(flat_r, sigma_floor=0.05)
    assert torch.isfinite(adv_flat).all()
    assert torch.allclose(adv_flat, torch.zeros_like(adv_flat))

    # Tiny noise rewards (std = 1e-4 << sigma_floor=0.05): advantage must stay O(1e-3), NOT O(1)!
    tiny_r = torch.randn(8, 12) * 1e-4
    adv_tiny = clipped_grpo_advantage(tiny_r, sigma_floor=0.05)
    assert float(adv_tiny.abs().max()) < 0.05


def test_so3_6d_orthonormality_and_det_plus_one() -> None:
    rng = np.random.default_rng(7)
    r6_np = rng.normal(size=(64, 6))
    R_np = rot6d_to_mat_np(r6_np)
    eye = np.broadcast_to(np.eye(3), R_np.shape)
    assert np.max(np.abs(np.swapaxes(R_np, -1, -2) @ R_np - eye)) < 1e-6
    assert np.allclose(np.linalg.det(R_np), 1.0, atol=1e-6)

    r6_t = torch.from_numpy(r6_np.astype(np.float32))
    R_t = rot6d_to_mat_torch(r6_t)
    assert float(torch.max(torch.abs(R_t.transpose(-1, -2) @ R_t - torch.eye(3)))) < 1e-5
    assert torch.allclose(torch.linalg.det(R_t), torch.ones(64), atol=1e-5)


def test_fischer_burmeister_and_manifold_decoder() -> None:
    # Complementarity satisfied: z=0, f>0 OR z>0, f=0
    z_ok = torch.tensor([[0.0, 0.0, 2.5, 4.0]])
    f_ok = torch.tensor([[1.2, 0.8, 0.0, 0.0]])
    assert float(fischer_burmeister_loss(z_ok, f_ok, eps=1e-10)) < 1e-8

    # Complementarity violated: both z>0 and f>0 simultaneously
    z_bad = torch.tensor([[2.0, 3.0, 1.5, 2.5]])
    f_bad = torch.tensor([[1.0, 1.2, 0.9, 1.1]])
    assert float(fischer_burmeister_loss(z_bad, f_bad)) > 0.5

    # Unconstrained decoder strictly enforces z >= 0, force >= 0, alpha in [35, 75] deg
    raw = torch.randn(12, 32, 6) * 5.0
    phys = decode_track_a_state(raw)
    assert (phys[..., 2] >= 0.0).all()
    assert (phys[..., 3] >= 0.0).all()
    assert (phys[..., 4] >= np.deg2rad(35.0) - 1e-5).all()
    assert (phys[..., 4] <= np.deg2rad(75.0) + 1e-5).all()


def test_energy_score_distinguishes_sharp_posterior_from_prior() -> None:
    rng = np.random.default_rng(123)
    N, M, D = 300, 24, 4
    truth = rng.normal(0.0, 1.0, size=(N, D))
    # True sharp posterior samples near truth
    good_samps = truth[:, None, :] + rng.normal(0.0, 0.15, size=(N, M, D))
    # Unconditional prior samples (NC2 TARP-gaming baseline!)
    prior_samps = rng.normal(0.0, 1.0, size=(N, M, D))

    tarp_prior = whitened_tarp_ecp_error(prior_samps, truth)
    es_good = continuous_energy_score_np(good_samps, truth)
    es_prior = continuous_energy_score_np(prior_samps, truth)
    assert tarp_prior < 0.08, "Prior baseline should achieve small marginal TARP error (why TARP alone is gameable)"
    assert es_good < es_prior * 0.35, "Energy Score must strongly penalize unconditional prior"
