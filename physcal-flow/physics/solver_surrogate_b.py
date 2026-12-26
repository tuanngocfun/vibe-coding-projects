"""Track B Solver S1: Batched Vectorized FP32 Rigid-Cube Surrogate (PyTorch GPU/CPU).

Used strictly for:
1. Generating Track B Sim-Train (train, val_id) datasets
2. Fast batched GPU reward evaluation inside V_phys for Flow-GRPO (B5) without
   violating the 3-Solver Cross-Physics Firewall.

Physically models a 16 mm uniform casino cube (half-size a = 0.008 m, m = 0.005 kg,
I = (2/3) m a^2) falling and bouncing on a rigid table z = 0 using fixed-step
FP32 semi-implicit Euler + sequential 8-corner impulse resolution (dt = 1.0 ms).
Intentionally simpler/coarser than firewalled S2 (MuJoCo FP64 RK4 dt=0.5ms) and
S3 (Event-Driven FP64 exact multi-corner impulse solver) so cross-solver chaos
mismatch is genuine and non-circular.
"""

from __future__ import annotations

import torch

from physics.so3_utils import CUBE_CORNERS_UNIT_NP, rot6d_to_mat_torch, top_face_from_mat_torch


DIE_HALF_M = 0.008
DIE_MASS_KG = 0.005
GRAVITY = 9.81


def _rodrigues_step(R: torch.Tensor, omega: torch.Tensor, dt: float) -> torch.Tensor:
    """Update [B, 3, 3] rotation matrix by angular velocity omega [B, 3] over dt."""
    w_norm = torch.linalg.norm(omega, dim=-1, keepdim=True)  # [B, 1]
    theta = w_norm * dt
    axis = omega / torch.clamp(w_norm, min=1e-7)
    kx, ky, kz = axis[:, 0], axis[:, 1], axis[:, 2]
    z = torch.zeros_like(kx)
    K = torch.stack(
        [
            torch.stack([z, -kz, ky], dim=-1),
            torch.stack([kz, z, -kx], dim=-1),
            torch.stack([-ky, kx, z], dim=-1),
        ],
        dim=-2,
    )
    I = torch.eye(3, device=R.device, dtype=R.dtype).unsqueeze(0)
    sin_t = torch.sin(theta).unsqueeze(-1)
    cos_t = torch.cos(theta).unsqueeze(-1)
    dR = I + sin_t * K + (1.0 - cos_t) * (K @ K)
    return dR @ R


@torch.no_grad()
def rollout_surrogate_s1_torch(
    z_state: torch.Tensor,
    k_max: int = 8,
    dt: float = 0.001,
    n_steps: int = 900,
    restitution: float = 0.52,
    friction: float = 0.34,
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Batched FP32 rigid-cube rollout on GPU/CPU.

    Args:
        z_state: [B, 13] = [rot6d(6), h0(1), v0(3), w0(3)]
    Returns:
        impacts: [B, k_max, 3] = (t_k, log(impulse_k + 1e-4), valid_mask)
        final_face: [B] int64 in 0..5
        bounce_count: [B] int64 total detected major impact events
    """
    device = z_state.device
    dtype = torch.float32
    B = z_state.shape[0]

    R = rot6d_to_mat_torch(z_state[:, 0:6].to(dtype))
    pos = torch.zeros((B, 3), device=device, dtype=dtype)
    pos[:, 2] = torch.clamp(z_state[:, 6].to(dtype), min=DIE_HALF_M * 1.45, max=0.50)
    vel = z_state[:, 7:10].to(dtype).clone()
    omega = z_state[:, 10:13].to(dtype).clone()

    corners_local = torch.tensor(CUBE_CORNERS_UNIT_NP * DIE_HALF_M, device=device, dtype=dtype)  # [8, 3]
    inv_m = 1.0 / DIE_MASS_KG
    inertia = (2.0 / 3.0) * DIE_MASS_KG * (DIE_HALF_M**2)
    inv_I = 1.0 / inertia

    impacts = torch.zeros((B, k_max, 3), device=device, dtype=dtype)
    ev_ptr = torch.zeros(B, device=device, dtype=torch.long)
    last_ev_step = torch.full((B,), -50, device=device, dtype=torch.long)
    bounce_count = torch.zeros(B, device=device, dtype=torch.long)
    n_hat = torch.tensor([0.0, 0.0, 1.0], device=device, dtype=dtype)

    for step in range(n_steps):
        vel[:, 2] -= GRAVITY * dt
        pos = pos + vel * dt
        R = _rodrigues_step(R, omega, dt)

        # World corner coordinates: [B, 8, 3]
        r_world = torch.einsum("bij,kj->bki", R, corners_local)
        z_world = pos[:, 2:3] + r_world[:, :, 2]  # [B, 8]
        min_z, min_idx = torch.min(z_world, dim=1)  # [B]
        penetrating = min_z < 0.0

        if penetrating.any():
            # Positional projection out of floor
            pen_depth = torch.clamp(-min_z, min=0.0)
            pos[:, 2] = pos[:, 2] + pen_depth

            # Pick deepest penetrating corner per batch item
            r_c = r_world[torch.arange(B, device=device), min_idx]  # [B, 3]
            v_c = vel + torch.cross(omega, r_c, dim=-1)  # [B, 3]
            vn = v_c[:, 2]  # normal velocity along +z

            active = penetrating & (vn < 0.0)
            if active.any():
                # Effective normal mass: 1/m + ((r x n) x r)_z / I
                rn = torch.cross(r_c, n_hat.expand_as(r_c), dim=-1)
                denom_n = inv_m + inv_I * torch.sum(rn * rn, dim=-1)
                # Suppress bounce restitution at tiny settling speeds
                e_eff = torch.where(vn < -0.22, torch.full_like(vn, restitution), torch.zeros_like(vn))
                jn = torch.where(active, -(1.0 + e_eff) * vn / denom_n, torch.zeros_like(vn))

                # Tangential Coulomb friction impulse
                vt = v_c.clone()
                vt[:, 2] = 0.0
                vt_norm = torch.linalg.norm(vt, dim=-1, keepdim=True)
                t_hat = vt / torch.clamp(vt_norm, min=1e-7)
                rt = torch.cross(r_c, t_hat, dim=-1)
                denom_t = inv_m + inv_I * torch.sum(rt * rt, dim=-1)
                jt_unc = -vt_norm.squeeze(-1) / denom_t
                jt = torch.clamp(jt_unc, min=-friction * jn, max=friction * jn)

                J = torch.zeros_like(v_c)
                J[:, 2] = jn
                J = J + jt.unsqueeze(-1) * t_hat

                vel = vel + J * inv_m
                omega = omega + torch.cross(r_c, J, dim=-1) * inv_I

                # Record separated acoustic impact events (minimum 25 ms debounce)
                is_event = active & (jn > 6.5e-4) & ((step - last_ev_step) >= 25)
                if is_event.any():
                    ev_ids = torch.nonzero(is_event, as_tuple=False).squeeze(-1)
                    bounce_count[ev_ids] += 1
                    last_ev_step[ev_ids] = step
                    slot = ev_ptr[ev_ids]
                    can_write = slot < k_max
                    if can_write.any():
                        w_ids = ev_ids[can_write]
                        w_slot = slot[can_write]
                        impacts[w_ids, w_slot, 0] = step * dt
                        impacts[w_ids, w_slot, 1] = torch.log(jn[w_ids] * 1e3 + 1e-2)
                        impacts[w_ids, w_slot, 2] = 1.0
                        ev_ptr[w_ids] += 1

        # Mild air + rolling floor damping near rest
        on_floor = min_z <= 0.0008
        vel = torch.where(on_floor.unsqueeze(-1), vel * 0.992, vel * 0.9997)
        omega = torch.where(on_floor.unsqueeze(-1), omega * 0.988, omega * 0.9995)

        if step > 220 and step % 40 == 0:
            # Periodic Gram-Schmidt re-orthonormalization to preserve SO(3) in FP32
            R = rot6d_to_mat_torch(torch.cat([R[:, :, 0], R[:, :, 1]], dim=-1))

    final_face = top_face_from_mat_torch(R)
    return impacts, final_face, bounce_count
