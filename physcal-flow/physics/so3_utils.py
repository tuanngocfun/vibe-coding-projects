"""Manifold-safe SO(3) 6D rotation representation and rigid-die geometry utilities.

Avoids raw quaternion antipodal double-cover (q ~ -q) and unit-norm drift in
Euclidean flow matching by parameterizing SO(3) via Zhou et al. (CVPR 2019)
continuous 6D vectors mapped through Gram-Schmidt orthonormalization.
"""

from __future__ import annotations

import numpy as np
import torch


# Standard Western die face normals in body frame (opposite faces sum to 7):
# index 0..5 -> die faces 1..6
FACE_NORMALS_NP = np.array(
    [
        [0.0, 0.0, 1.0],   # face 1 (+z)
        [1.0, 0.0, 0.0],   # face 2 (+x)
        [0.0, 1.0, 0.0],   # face 3 (+y)
        [0.0, -1.0, 0.0],  # face 4 (-y)
        [-1.0, 0.0, 0.0],  # face 5 (-x)
        [0.0, 0.0, -1.0],  # face 6 (-z)
    ],
    dtype=np.float64,
)

CUBE_CORNERS_UNIT_NP = np.array(
    [[sx, sy, sz] for sx in (-1.0, 1.0) for sy in (-1.0, 1.0) for sz in (-1.0, 1.0)],
    dtype=np.float64,
)


def rot6d_to_mat_np(rot6d: np.ndarray) -> np.ndarray:
    """Map [..., 6] continuous 6D vectors -> [..., 3, 3] proper rotation matrices in SO(3)."""
    a1 = rot6d[..., :3]
    a2 = rot6d[..., 3:6]
    b1 = a1 / np.clip(np.linalg.norm(a1, axis=-1, keepdims=True), 1e-9, None)
    proj = np.sum(b1 * a2, axis=-1, keepdims=True) * b1
    b2_raw = a2 - proj
    b2 = b2_raw / np.clip(np.linalg.norm(b2_raw, axis=-1, keepdims=True), 1e-9, None)
    b3 = np.cross(b1, b2)
    return np.stack([b1, b2, b3], axis=-1)


def mat_to_rot6d_np(R: np.ndarray) -> np.ndarray:
    """Extract first two columns [..., 3, 3] -> [..., 6]."""
    return np.concatenate([R[..., :, 0], R[..., :, 1]], axis=-1)


def rot6d_to_mat_torch(rot6d: torch.Tensor) -> torch.Tensor:
    """Differentiable PyTorch Gram-Schmidt map [..., 6] -> [..., 3, 3] in SO(3)."""
    a1 = rot6d[..., :3]
    a2 = rot6d[..., 3:6]
    b1 = a1 / torch.clamp(torch.linalg.norm(a1, dim=-1, keepdim=True), min=1e-7)
    b2_raw = a2 - (b1 * a2).sum(dim=-1, keepdim=True) * b1
    b2 = b2_raw / torch.clamp(torch.linalg.norm(b2_raw, dim=-1, keepdim=True), min=1e-7)
    b3 = torch.cross(b1, b2, dim=-1)
    return torch.stack([b1, b2, b3], dim=-1)


def mat_to_quat_wxyz_np(R: np.ndarray) -> np.ndarray:
    """Convert single [3, 3] rotation matrix to MuJoCo [w, x, y, z] unit quaternion."""
    tr = float(R[0, 0] + R[1, 1] + R[2, 2])
    if tr > 0.0:
        s = 2.0 * np.sqrt(tr + 1.0)
        q = np.array([0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s])
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = 2.0 * np.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2])
        q = np.array([(R[2, 1] - R[1, 2]) / s, 0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s])
    elif R[1, 1] > R[2, 2]:
        s = 2.0 * np.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2])
        q = np.array([(R[0, 2] - R[2, 0]) / s, (R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s])
    else:
        s = 2.0 * np.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1])
        q = np.array([(R[1, 0] - R[0, 1]) / s, (R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s])
    return q / np.linalg.norm(q)


def quat_wxyz_to_mat_np(q: np.ndarray) -> np.ndarray:
    """Convert [..., 4] MuJoCo [w, x, y, z] quaternion to [..., 3, 3] rotation matrix."""
    q = q / np.clip(np.linalg.norm(q, axis=-1, keepdims=True), 1e-12, None)
    w, x, y, z = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    return np.stack(
        [
            np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], axis=-1),
            np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], axis=-1),
            np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], axis=-1),
        ],
        axis=-2,
    )


def random_so3_np(rng: np.random.Generator, n: int) -> np.ndarray:
    """Uniform Haar-measure random rotation matrices [n, 3, 3] via QR with sign fix."""
    M = rng.normal(size=(n, 3, 3))
    out = np.empty((n, 3, 3), dtype=np.float64)
    for i in range(n):
        Q, R = np.linalg.qr(M[i])
        d = np.sign(np.diag(R))
        d[d == 0] = 1.0
        Q = Q * d[None, :]
        if np.linalg.det(Q) < 0:
            Q[:, 0] *= -1.0
        out[i] = Q
    return out


def perturb_so3_np(R: np.ndarray, axis_unit: np.ndarray, angle_rad: np.ndarray | float) -> np.ndarray:
    """Left-multiply rotation matrix R by Rodrigues rotation exp([angle * axis]_x)."""
    ax = axis_unit / np.clip(np.linalg.norm(axis_unit, axis=-1, keepdims=True), 1e-12, None)
    ang = np.asarray(angle_rad, dtype=np.float64)
    c = np.cos(ang)[..., None, None]
    s = np.sin(ang)[..., None, None]
    kx, ky, kz = ax[..., 0], ax[..., 1], ax[..., 2]
    z = np.zeros_like(kx)
    K = np.stack(
        [
            np.stack([z, -kz, ky], axis=-1),
            np.stack([kz, z, -kx], axis=-1),
            np.stack([-ky, kx, z], axis=-1),
        ],
        axis=-2,
    )
    I = np.broadcast_to(np.eye(3, dtype=np.float64), K.shape)
    dR = I + s * K + (1.0 - c) * (K @ K)
    return dR @ R


def top_face_from_mat_np(R: np.ndarray) -> np.ndarray:
    """Return top face index 0..5 whose world-space normal has maximum +z component."""
    # World z-component of body normal n is (R @ n)_z = R[..., 2, :] . n
    z_dots = np.einsum("...j,fj->...f", R[..., 2, :], FACE_NORMALS_NP)
    return np.argmax(z_dots, axis=-1).astype(np.int64)


def top_face_from_mat_torch(R: torch.Tensor) -> torch.Tensor:
    """Differentiable/batched top-face index 0..5 from [..., 3, 3] rotation matrices."""
    normals = torch.tensor(FACE_NORMALS_NP, device=R.device, dtype=R.dtype)
    z_dots = torch.einsum("...j,fj->...f", R[..., 2, :], normals)
    return torch.argmax(z_dots, dim=-1)


def geodesic_angle_rad_np(R1: np.ndarray, R2: np.ndarray) -> np.ndarray:
    """Geodesic angle in radians between [..., 3, 3] rotation matrices."""
    rel = np.swapaxes(R1, -1, -2) @ R2
    tr = rel[..., 0, 0] + rel[..., 1, 1] + rel[..., 2, 2]
    return np.arccos(np.clip(0.5 * (tr - 1.0), -1.0, 1.0))
