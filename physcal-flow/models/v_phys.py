"""Invariant Training-Time Physics Verifiers (V_phys) for Track A & Track B.

STRICT FIREWALL RULE:
This file MUST NEVER import `sim_test_oom_a`, `solver_mujoco_fp64_b`, or
`solver_event_fp64_b`. Verified statically by `tests/test_firewall.py`.
"""

from __future__ import annotations

import math

import torch
import torch.nn.functional as F

from physics.sim_train_a import CAM_FOCAL_PX, CAM_POS_MM, CAM_SCALE, camera_basis
from physics.so3_utils import rot6d_to_mat_torch
from physics.solver_surrogate_b import rollout_surrogate_s1_torch


# Canonical camera tensors (training pinhole model ONLY; zero distortion/RS leakage)
_RIGHT_NP, _UP_NP, _FWD_NP = camera_basis()


def decode_track_a_state(z_raw: torch.Tensor) -> torch.Tensor:
    """Map unconstrained normalized [..., 6] flow state -> physical [..., 6].

    Physical channels:
      0: x_mm
      1: y_mm
      2: z_height_mm >= 0  (softplus)
      3: force_N >= 0      (softplus)
      4: alpha_rad in [35 deg, 75 deg]
      5: phi_rad in [-pi, pi]
    """
    x_mm = z_raw[..., 0] * 12.0
    y_mm = z_raw[..., 1] * 12.0
    z_mm = F.softplus(z_raw[..., 2] * 2.5 - 1.0) * 1.5
    force = F.softplus(z_raw[..., 3] * 2.0) * 0.8
    alpha_min = math.radians(35.0)
    alpha_max = math.radians(75.0)
    alpha = alpha_min + (alpha_max - alpha_min) * torch.sigmoid(z_raw[..., 4])
    phi = math.pi * torch.tanh(z_raw[..., 5] * 0.7)
    return torch.stack([x_mm, y_mm, z_mm, force, alpha, phi], dim=-1)


def encode_track_a_state(z_phys: torch.Tensor) -> torch.Tensor:
    """Approximate smooth inverse mapping physical [..., 6] -> unconstrained flow target."""
    x_n = z_phys[..., 0] / 12.0
    y_n = z_phys[..., 1] / 12.0
    # Inverse softplus: log(exp(y) - 1)
    z_scaled = torch.clamp(z_phys[..., 2] / 1.5, min=1e-4)
    z_n = (torch.log(torch.expm1(z_scaled)) + 1.0) / 2.5
    f_scaled = torch.clamp(z_phys[..., 3] / 0.8, min=1e-4)
    f_n = torch.log(torch.expm1(f_scaled)) / 2.0
    alpha_min = math.radians(35.0)
    alpha_max = math.radians(75.0)
    a_u = torch.clamp((z_phys[..., 4] - alpha_min) / (alpha_max - alpha_min), 1e-4, 1.0 - 1e-4)
    a_n = torch.log(a_u / (1.0 - a_u))
    p_u = torch.clamp(z_phys[..., 5] / math.pi, -0.995, 0.995)
    p_n = torch.atanh(p_u) / 0.7
    return torch.stack([x_n, y_n, z_n, f_n, a_n, p_n], dim=-1)


def fischer_burmeister_loss(z_height: torch.Tensor, force: torch.Tensor, eps: float = 1e-6) -> torch.Tensor:
    """Smooth unilateral complementarity: zero iff z >= 0, f >= 0, and z * f == 0.

    Returns per-sample mean over time [B].
    """
    fb = torch.sqrt(z_height**2 + force**2 + eps) - z_height - force
    return torch.mean(fb**2, dim=-1)


class TrackAVerifier:
    """Differentiable invariant physical verifier for Track A (PhysInk).

    Shared across B2 (Rejection-SFT), B3 (Direct Diff-Physics), and B5 (Flow-GRPO).
    Uses ZERO test-oracle parameters (no lens distortion, no rolling shutter, no
    test room IR, no test pen length).
    """

    def __init__(self, occluder_height_mm: float = 85.0, nominal_pen_length_mm: float = 140.0):
        self.h_occ = float(occluder_height_mm)
        self.l_nom = float(nominal_pen_length_mm)

    def _project_pinhole(self, pts_3d: torch.Tensor) -> torch.Tensor:
        device, dtype = pts_3d.device, pts_3d.dtype
        cam_pos = torch.tensor(CAM_POS_MM, device=device, dtype=dtype)
        right = torch.tensor(_RIGHT_NP, device=device, dtype=dtype)
        up = torch.tensor(_UP_NP, device=device, dtype=dtype)
        fwd = torch.tensor(_FWD_NP, device=device, dtype=dtype)
        rel = pts_3d - cam_pos
        xc = torch.einsum("...i,i->...", rel, right)
        yc = torch.einsum("...i,i->...", rel, up)
        zc = torch.clamp(torch.einsum("...i,i->...", rel, fwd), min=20.0)
        u = (CAM_FOCAL_PX * xc / zc) * CAM_SCALE
        v = (CAM_FOCAL_PX * yc / zc) * CAM_SCALE
        return torch.stack([u, v], dim=-1)

    def terms_per_sample(
        self,
        z_phys: torch.Tensor,
        obs_vis: torch.Tensor,
        obs_aud: torch.Tensor,
    ) -> dict[str, torch.Tensor]:
        """Compute smooth, differentiable physics violation terms per sample [B]."""
        xy = z_phys[..., 0:2]
        z_h = z_phys[..., 2]
        force = z_phys[..., 3]
        alpha = z_phys[..., 4]
        phi = z_phys[..., 5]

        # 1. Dual-keypoint 3D rigid-rod projection residual (offset-invariant to unknown clip L_pen)
        d = torch.stack([torch.cos(alpha) * torch.cos(phi), torch.cos(alpha) * torch.sin(phi), torch.sin(alpha)], dim=-1)
        tip = torch.stack([xy[..., 0], xy[..., 1], z_h], dim=-1)
        s_rim = torch.clamp((self.h_occ - z_h) / torch.clamp(d[..., 2], min=0.25), min=5.0, max=self.l_nom - 5.0)
        p_rim = tip + s_rim.unsqueeze(-1) * d
        p_top = tip + self.l_nom * d

        uv_top_hat = self._project_pinhole(p_top)
        uv_rim_hat = self._project_pinhole(p_rim)

        # Rim projection is strictly invariant to unknown L_pen; cap projection checks temporal delta + centered fit
        err_rim = F.smooth_l1_loss(uv_rim_hat, obs_vis[..., 2:4], reduction="none", beta=0.05).mean(dim=(-1, -2))
        cap_delta_hat = uv_top_hat[:, 1:] - uv_top_hat[:, :-1]
        cap_delta_obs = obs_vis[:, 1:, 0:2] - obs_vis[:, :-1, 0:2]
        err_cap_vel = F.smooth_l1_loss(cap_delta_hat, cap_delta_obs, reduction="none", beta=0.03).mean(dim=(-1, -2))
        err_cap_abs = F.smooth_l1_loss(uv_top_hat, obs_vis[..., 0:2], reduction="none", beta=0.10).mean(dim=(-1, -2))
        l_kin = err_rim + 1.5 * err_cap_vel + 0.35 * err_cap_abs

        # 2. Smooth unilateral complementarity (Fischer-Burmeister)
        l_fb = fischer_burmeister_loss(z_h, force)

        # 3. Contact-gated, curvature-masked jerk smoothness (preserves sharp corners L,T,V,Z,E!)
        v1 = xy[:, 1:] - xy[:, :-1]
        a1 = v1[:, 1:] - v1[:, :-1]
        j1 = a1[:, 1:] - a1[:, :-1]
        speed = torch.linalg.norm(v1[:, :-1], dim=-1) + 1e-3
        cross_va = torch.abs(v1[:, :-1, 0] * a1[:, :, 1] - v1[:, :-1, 1] * a1[:, :, 0])
        kappa = cross_va / (speed**3 + 1e-3)
        # Mask out high-curvature corners & near-stops so sharp glyphs never explode
        w_curv = 1.0 / (1.0 + (kappa[:, :-1] / 0.25) ** 2)
        w_move = torch.sigmoid((speed[:, :-1] - 0.15) * 8.0)
        l_smooth = torch.mean(w_curv * w_move * torch.sum(j1**2, dim=-1), dim=-1) / 25.0

        # 4. IR-invariant acoustic consistency (soft contact gate vs standardized log-RMS + impact onset)
        p_contact = torch.sigmoid((force - 0.8 * z_h - 0.05) * 4.0)
        aud_contact_proxy = torch.sigmoid((obs_aud[..., 0] + 0.15) * 2.2)
        l_aud_env = F.mse_loss(p_contact, aud_contact_proxy, reduction="none").mean(dim=-1)

        dz_down = F.relu(-(z_h[:, 1:] - z_h[:, :-1]))
        onset_hat = torch.tanh(dz_down * 1.5)
        onset_obs = torch.clamp(obs_aud[:, 1:, 1], 0.0, 1.5)
        l_aud_onset = F.smooth_l1_loss(onset_hat, onset_obs, reduction="none", beta=0.2).mean(dim=-1)
        l_aud = l_aud_env + 0.35 * l_aud_onset

        total = 4.0 * l_kin + 0.45 * l_fb + 0.25 * l_smooth + 0.60 * l_aud
        return {
            "total_loss": total,
            "l_kin": l_kin,
            "l_fb": l_fb,
            "l_smooth": l_smooth,
            "l_aud": l_aud,
        }

    def reward_per_sample(
        self,
        z_phys: torch.Tensor,
        obs_vis: torch.Tensor,
        obs_aud: torch.Tensor,
    ) -> torch.Tensor:
        """Bounded physics reward in [-5, 0] for B2-RejSFT & B5-FlowGRPO."""
        loss = self.terms_per_sample(z_phys, obs_vis, obs_aud)["total_loss"]
        return -torch.clamp(loss, 0.0, 5.0)


class TrackBVerifier:
    """Surrogate S1 Physics Verifier for Track B (DiceChaos).

    Strictly uses ONLY S1 (`rollout_surrogate_s1_torch`) — NEVER S2 (MuJoCo FP64)
    or S3 (Event-Driven FP64). Scores how closely S1's simulated impact arrivals
    and release orientation match the noisy observation y.
    """

    def __init__(self, k_max: int = 8):
        self.k_max = int(k_max)

    @torch.no_grad()
    def simulate_and_score(
        self,
        z_phys: torch.Tensor,
        obs_impacts: torch.Tensor,
        obs_release: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Run batched S1 surrogate on z_phys [B, 13] -> (reward [B], final_face [B])."""
        imp_hat, face_hat, _ = rollout_surrogate_s1_torch(z_phys, k_max=self.k_max, n_steps=750)

        # Impact arrival timing + log-energy consistency against noisy obs_impacts
        valid_obs = obs_impacts[..., 2]
        valid_hat = imp_hat[..., 2]
        t_err = ((imp_hat[..., 0] - obs_impacts[..., 0]) ** 2) * valid_obs
        e_err = ((imp_hat[..., 1] - obs_impacts[..., 1]) ** 2) * valid_obs
        mask_err = (valid_hat - valid_obs) ** 2
        imp_nll = 18.0 * t_err.mean(dim=-1) + 0.35 * e_err.mean(dim=-1) + 0.8 * mask_err.mean(dim=-1)

        # Release cue consistency (geodesic-like 6D Frobenius + height + vz)
        R_hat = rot6d_to_mat_torch(z_phys[:, 0:6])
        R_obs = rot6d_to_mat_torch(obs_release[:, 0:6])
        rot_err = torch.sum((R_hat - R_obs) ** 2, dim=(-1, -2))
        h_err = ((z_phys[:, 6] - obs_release[:, 6]) / 0.01) ** 2
        vz_err = ((z_phys[:, 9] - obs_release[:, 7]) / 0.15) ** 2
        rel_nll = 2.0 * rot_err + 0.25 * h_err + 0.25 * vz_err

        # Surrogate log-likelihood proxy R(z, y)
        reward = -torch.clamp(imp_nll + rel_nll, 0.0, 20.0)
        return reward, face_hat

    @torch.no_grad()
    def induce_face_probs(self, z_samples: torch.Tensor, smooth_eps: float = 1e-3) -> torch.Tensor:
        """Push posterior state draws [N, M, 13] through S1 -> calibrated face probs [N, 6]."""
        N, M, D = z_samples.shape
        flat = z_samples.reshape(N * M, D)
        faces_all = []
        chunk = 16384
        for s in range(0, len(flat), chunk):
            _, f_c, _ = rollout_surrogate_s1_torch(flat[s : s + chunk], k_max=self.k_max, n_steps=750)
            faces_all.append(f_c)
        faces = torch.cat(faces_all, dim=0).reshape(N, M)
        oh = F.one_hot(faces, num_classes=6).float().mean(dim=1)
        probs = (1.0 - smooth_eps) * oh + (smooth_eps / 6.0)
        return probs
