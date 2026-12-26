"""FIREWALLED Held-Out Oracle S3: Independent FP64 Event-Driven Rigid-Body Impulse Solver.

STRICT FIREWALL RULE: models/ and models/v_phys.py MUST NEVER import this module.
Verified statically by tests/test_firewall.py.

Mathematically distinct from MuJoCo's soft convex contact impedance (`solref`/`solimp`):
uses exact FP64 sub-stepping with bisection event localization at exact vertex-plane
touchdown z_min(t*) = 0, followed by analytical 3D hard-contact impulse-momentum
equations with exact Newton restitution and Coulomb friction cone across all active
contacting vertices.
"""

from __future__ import annotations

import numpy as np

from physics.so3_utils import CUBE_CORNERS_UNIT_NP, rot6d_to_mat_np, top_face_from_mat_np


DIE_HALF_M = 0.008
DIE_MASS_KG = 0.005
GRAVITY = 9.81
CORNERS_LOCAL = CUBE_CORNERS_UNIT_NP * DIE_HALF_M


def _exp_so3(omega: np.ndarray, dt: float) -> np.ndarray:
    wn = float(np.linalg.norm(omega))
    if wn < 1e-12:
        return np.eye(3, dtype=np.float64)
    th = wn * dt
    k = omega / wn
    K = np.array([[0.0, -k[2], k[1]], [k[2], 0.0, -k[0]], [-k[1], k[0], 0.0]], dtype=np.float64)
    return np.eye(3, dtype=np.float64) + np.sin(th) * K + (1.0 - np.cos(th)) * (K @ K)


def rollout_event_fp64_single(
    z_state: np.ndarray,
    k_max: int = 8,
    duration_s: float = 0.90,
    dt_macro: float = 0.001,
    restitution: float = 0.54,
    friction: float = 0.36,
) -> tuple[np.ndarray, int, int]:
    """Run one independent FP64 event-localized hard-impulse rigid-die simulation."""
    R = rot6d_to_mat_np(z_state[0:6].astype(np.float64)).copy()
    pos = np.array([0.0, 0.0, float(np.clip(z_state[6], DIE_HALF_M * 1.45, 0.50))], dtype=np.float64)
    vel = z_state[7:10].astype(np.float64).copy()
    omega = z_state[10:13].astype(np.float64).copy()

    inv_m = 1.0 / DIE_MASS_KG
    inv_I = 1.0 / ((2.0 / 3.0) * DIE_MASS_KG * (DIE_HALF_M**2))
    n_hat = np.array([0.0, 0.0, 1.0], dtype=np.float64)

    impacts = np.zeros((k_max, 3), dtype=np.float32)
    ev_ptr = 0
    bounce_count = 0
    last_ev_t = -1.0
    t_now = 0.0
    n_steps = int(round(duration_s / dt_macro))

    for step in range(n_steps):
        # Predict ballistic step
        pos_next = pos + vel * dt_macro + np.array([0.0, 0.0, -0.5 * GRAVITY * dt_macro * dt_macro])
        vel_next = vel + np.array([0.0, 0.0, -GRAVITY * dt_macro])
        R_next = _exp_so3(omega, dt_macro) @ R

        r_next = (R_next @ CORNERS_LOCAL.T).T
        z_next = pos_next[2] + r_next[:, 2]

        if float(np.min(z_next)) >= 0.0:
            pos, vel, R = pos_next, vel_next, R_next
            t_now += dt_macro
        else:
            # Event bisection to locate exact first touchdown time inside [0, dt_macro]
            lo, hi = 0.0, dt_macro
            r_cur = (R @ CORNERS_LOCAL.T).T
            z_cur = pos[2] + r_cur[:, 2]
            if float(np.min(z_cur)) > 1e-6:
                for _ in range(5):
                    mid = 0.5 * (lo + hi)
                    p_m = pos + vel * mid + np.array([0.0, 0.0, -0.5 * GRAVITY * mid * mid])
                    R_m = _exp_so3(omega, mid) @ R
                    z_m = p_m[2] + (R_m @ CORNERS_LOCAL.T)[2, :]
                    if float(np.min(z_m)) > 0.0:
                        lo = mid
                    else:
                        hi = mid
                dt_hit = lo
            else:
                dt_hit = 0.0

            # Advance to exact impact instant
            if dt_hit > 0.0:
                pos = pos + vel * dt_hit + np.array([0.0, 0.0, -0.5 * GRAVITY * dt_hit * dt_hit])
                vel = vel + np.array([0.0, 0.0, -GRAVITY * dt_hit])
                R = _exp_so3(omega, dt_hit) @ R
                t_now += dt_hit

            # Resolve simultaneous/sequential multi-vertex hard impulses (Gauss-Seidel sweeps)
            r_w = (R @ CORNERS_LOCAL.T).T
            z_w = pos[2] + r_w[:, 2]
            min_z = float(np.min(z_w))
            if min_z < 0.0:
                pos[2] -= min_z
                z_w -= min_z

            active_verts = np.where(z_w <= 2.5e-4)[0]
            total_jn = 0.0
            for _sweep in range(4):
                for vi in active_verts:
                    rc = r_w[vi]
                    vc = vel + np.cross(omega, rc)
                    vn = float(vc[2])
                    if vn >= 0.0:
                        continue
                    rn = np.cross(rc, n_hat)
                    denom_n = inv_m + inv_I * float(np.dot(rn, rn))
                    e_eff = restitution if vn < -0.22 else 0.0
                    jn = -(1.0 + e_eff) * vn / denom_n
                    total_jn += jn

                    vt = np.array([vc[0], vc[1], 0.0], dtype=np.float64)
                    vt_norm = float(np.linalg.norm(vt))
                    if vt_norm > 1e-8:
                        t_hat = vt / vt_norm
                        rt = np.cross(rc, t_hat)
                        denom_t = inv_m + inv_I * float(np.dot(rt, rt))
                        jt = float(np.clip(-vt_norm / denom_t, -friction * jn, friction * jn))
                        J = jn * n_hat + jt * t_hat
                    else:
                        J = jn * n_hat

                    vel = vel + J * inv_m
                    omega = omega + np.cross(rc, J) * inv_I

            if total_jn > 6.5e-4 and (t_now - last_ev_t) >= 0.025:
                bounce_count += 1
                last_ev_t = t_now
                if ev_ptr < k_max:
                    impacts[ev_ptr, 0] = float(t_now)
                    impacts[ev_ptr, 1] = float(np.log(total_jn * 1e3 + 1e-2))
                    impacts[ev_ptr, 2] = 1.0
                    ev_ptr += 1

            # Finish remaining sub-step after impact
            dt_rem = dt_macro - dt_hit
            if dt_rem > 1e-9:
                pos = pos + vel * dt_rem + np.array([0.0, 0.0, -0.5 * GRAVITY * dt_rem * dt_rem])
                vel = vel + np.array([0.0, 0.0, -GRAVITY * dt_rem])
                R = _exp_so3(omega, dt_rem) @ R
                t_now += dt_rem
                z_after = pos[2] + (R @ CORNERS_LOCAL.T)[2, :]
                if float(np.min(z_after)) < 0.0:
                    pos[2] -= float(np.min(z_after))

        # Subtle floor rolling resistance + early rest check
        if pos[2] < 0.012:
            vel *= 0.992
            omega *= 0.988
            if step > 160 and float(np.linalg.norm(vel)) < 0.015 and float(np.linalg.norm(omega)) < 0.12:
                break

        if step > 0 and step % 120 == 0:
            R = rot6d_to_mat_np(np.concatenate([R[:, 0], R[:, 1]]))

    face = int(top_face_from_mat_np(R))
    return impacts, face, bounce_count


def rollout_event_fp64_batch(z_states: np.ndarray, k_max: int = 8) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Run independent FP64 Event-Driven hard-impulse rollouts for [N, 13] states."""
    n = len(z_states)
    impacts = np.zeros((n, k_max, 3), dtype=np.float32)
    faces = np.zeros(n, dtype=np.int64)
    bounces = np.zeros(n, dtype=np.int32)
    for i in range(n):
        imp, f, b = rollout_event_fp64_single(z_states[i], k_max=k_max)
        impacts[i] = imp
        faces[i] = f
        bounces[i] = b
    return impacts, faces, bounces
