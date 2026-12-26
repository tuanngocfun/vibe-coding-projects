"""FIREWALLED Held-Out Oracle S2: MuJoCo CPU FP64 RK4 Rigid-Die Solver.

STRICT FIREWALL RULE: models/ and models/v_phys.py MUST NEVER import this module.
Verified statically by tests/test_firewall.py.

Uses exact real MuJoCo (CPU double precision FP64, RK4 integrator, Newton solver,
dt = 0.5 ms, tolerance = 1e-10) with soft convexified contact impedance — completely
distinct from both S1 (Batched FP32 Surrogate) and S3 (Event-Driven Hard-Impulse FP64).
"""

from __future__ import annotations

import mujoco
import numpy as np

from physics.so3_utils import mat_to_quat_wxyz_np, quat_wxyz_to_mat_np, rot6d_to_mat_np, top_face_from_mat_np


DIE_HALF_M = 0.008
DIE_MASS_KG = 0.005

# MuJoCo XML: 16 mm casino cube on flat table z=0, RK4 dt=0.5ms, Newton tol=1e-10
# Positive solref=(timeconst=0.0025s, dampratio=0.22) scales automatically with die mass
# to yield physical restitution e ~ 0.50 without over-damping a 5-gram cube.
_DIE_XML = f"""
<mujoco model="dice_fp64_oracle">
  <option timestep="0.0005" gravity="0 0 -9.81" integrator="RK4" solver="Newton"
          tolerance="1e-10" iterations="60" cone="elliptic"/>
  <worldbody>
    <geom name="table" type="plane" size="2 2 0.1" friction="0.34 0.005 0.0005"
          solref="0.0025 0.22" solimp="0.95 0.99 0.0003"/>
    <body name="die" pos="0 0 0.05">
      <freejoint name="die_free"/>
      <geom name="die_box" type="box" size="{DIE_HALF_M} {DIE_HALF_M} {DIE_HALF_M}"
            mass="{DIE_MASS_KG}" friction="0.34 0.005 0.0005"
            solref="0.0025 0.22" solimp="0.95 0.99 0.0003"/>
    </body>
  </worldbody>
</mujoco>
"""


def rollout_mujoco_fp64_single(
    z_state: np.ndarray,
    k_max: int = 8,
    duration_s: float = 0.95,
    model: mujoco.MjModel | None = None,
    data: mujoco.MjData | None = None,
) -> tuple[np.ndarray, int, int]:
    """Run one deterministic FP64 RK4 MuJoCo rollout for z_state [13]."""
    if model is None:
        model = mujoco.MjModel.from_xml_string(_DIE_XML)
    if data is None:
        data = mujoco.MjData(model)

    mujoco.mj_resetData(model, data)
    R0 = rot6d_to_mat_np(z_state[0:6].astype(np.float64))
    q0 = mat_to_quat_wxyz_np(R0)
    h0 = float(np.clip(z_state[6], DIE_HALF_M * 1.45, 0.50))

    data.qpos[0:3] = [0.0, 0.0, h0]
    data.qpos[3:7] = q0
    data.qvel[0:3] = z_state[7:10].astype(np.float64)
    data.qvel[3:6] = z_state[10:13].astype(np.float64)
    mujoco.mj_forward(model, data)

    dt = float(model.opt.timestep)
    n_steps = int(round(duration_s / dt))
    impacts = np.zeros((k_max, 3), dtype=np.float32)
    ev_ptr = 0
    bounce_count = 0
    last_ev_t = -1.0
    prev_vz = float(data.qvel[2])

    for step in range(n_steps):
        mujoco.mj_step(model, data)
        vz = float(data.qvel[2])
        t_now = (step + 1) * dt
        # Detect upward velocity jump caused by floor impact impulse
        dvz = vz - prev_vz + 9.81 * dt
        if data.ncon > 0 and dvz > 0.045 and (t_now - last_ev_t) >= 0.018:
            bounce_count += 1
            last_ev_t = t_now
            jn_est = DIE_MASS_KG * dvz
            if ev_ptr < k_max:
                impacts[ev_ptr, 0] = t_now
                impacts[ev_ptr, 1] = float(np.log(jn_est * 1e3 + 1e-2))
                impacts[ev_ptr, 2] = 1.0
                ev_ptr += 1
        prev_vz = vz

        # Early stop when die has settled calmly on table
        if step > 500 and step % 50 == 0:
            speed = float(np.linalg.norm(data.qvel[0:3]))
            ang_speed = float(np.linalg.norm(data.qvel[3:6]))
            if data.qpos[2] < 0.012 and speed < 0.008 and ang_speed < 0.08:
                break

    R_final = quat_wxyz_to_mat_np(np.array(data.qpos[3:7], dtype=np.float64))
    face = int(top_face_from_mat_np(R_final))
    return impacts, face, bounce_count


def rollout_mujoco_fp64_batch(z_states: np.ndarray, k_max: int = 8) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Run deterministic FP64 RK4 MuJoCo rollouts for [N, 13] states."""
    model = mujoco.MjModel.from_xml_string(_DIE_XML)
    data = mujoco.MjData(model)
    n = len(z_states)
    impacts = np.zeros((n, k_max, 3), dtype=np.float32)
    faces = np.zeros(n, dtype=np.int64)
    bounces = np.zeros(n, dtype=np.int32)
    for i in range(n):
        imp, f, b = rollout_mujoco_fp64_single(z_states[i], k_max=k_max, model=model, data=data)
        impacts[i] = imp
        faces[i] = f
        bounces[i] = b
    return impacts, faces, bounces
