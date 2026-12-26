"""Unified Conditional OT Flow Matching Backbones, Bounded Same-Marginal SDE,
Exact O(dt) Closed-Form KL, and Deterministic Heun-ODE (NFE=20) Test Sampler.

Global convention locked across Track A & Track B:
- t = 0: standard Gaussian noise x_0 ~ N(0, I)
- t = 1: clean latent target x_1 ~ p(z | y)
- OT interpolant: x_t = (1 - t) x_0 + t x_1, target velocity u_t = x_1 - x_0
- Bounded SDE schedule: sigma_t = sigma_0 * sqrt(t * (1 - t)) on t in [0.05, 0.95]
  with exact singularity-free drift mu_theta = (1 + 0.5*sigma_0^2*t^2)*v - 0.5*sigma_0^2*t*x_t
- Exact step KL: (dt / (2 * sigma_t^2)) * (1 + 0.5*sigma_0^2*t^2)^2 * ||v_theta - v_ref||^2
- Test-Sampler Parity: ALL baselines (B0-B5) use identical sample_heun_ode(nfe=20).
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import torch
import torch.nn as nn
import torch.nn.functional as F


def sinusoidal_time_emb(t: torch.Tensor, dim: int) -> torch.Tensor:
    """Map scalar/batch time t [B] in [0, 1] -> [B, dim] sinusoidal embedding."""
    half = dim // 2
    freqs = torch.exp(torch.linspace(0.0, -math.log(1000.0), half, device=t.device, dtype=t.dtype))
    args = t[:, None] * freqs[None, :] * (2.0 * math.pi)
    emb = torch.cat([torch.sin(args), torch.cos(args)], dim=-1)
    if dim % 2 == 1:
        emb = F.pad(emb, (0, 1))
    return emb


def bounded_sde_coefficients(t: torch.Tensor, sigma0: float) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """Exact singularity-free SDE drift & diffusion coefficients for sigma_t = sigma0*sqrt(t*(1-t)).

    Returns:
        sigma_t: diffusion scale sigma_0 * sqrt(t*(1-t))
        c_v: multiplier on velocity v_theta: 1 + 0.5 * sigma_0^2 * t^2
        c_x: multiplier on state x_t: -0.5 * sigma_0^2 * t
    """
    sigma_t = sigma0 * torch.sqrt(torch.clamp(t * (1.0 - t), min=1e-6))
    c_v = 1.0 + 0.5 * (sigma0**2) * (t**2)
    c_x = -0.5 * (sigma0**2) * t
    return sigma_t, c_v, c_x


def exact_step_kl(
    v_theta: torch.Tensor,
    v_ref: torch.Tensor,
    t: torch.Tensor,
    dt: float,
    sigma0: float,
    coord_weights: torch.Tensor | None = None,
) -> torch.Tensor:
    """Exact O(dt) closed-form KL between Euler-Maruyama SDE transitions.

    Returns per-sample KL [B] (summed over latent dimensions, scaled by dt).
    """
    sigma_t, c_v, _ = bounded_sde_coefficients(t, sigma0)
    diff_sq = (v_theta - v_ref) ** 2
    if coord_weights is not None:
        diff_sq = diff_sq * coord_weights
    # Reduce over all non-batch dims
    reduce_dims = tuple(range(1, diff_sq.ndim))
    sq_norm = torch.sum(diff_sq, dim=reduce_dims)
    coeff = (dt / (2.0 * (sigma_t**2))) * (c_v**2)
    return coeff * sq_norm


def clipped_grpo_advantage(rewards: torch.Tensor, sigma_floor: float = 0.05) -> torch.Tensor:
    """Noise-floor-clipped group advantage A_i = (R_i - mean) / max(std, sigma_floor).

    Args:
        rewards: [B, G] group rewards per conditioning context.
    Returns:
        adv: [B, G] group-normalized advantages immune to sigma -> 0 noise blowup.
    """
    mean = rewards.mean(dim=-1, keepdim=True)
    std = rewards.std(dim=-1, unbiased=False, keepdim=True)
    denom = torch.clamp(std, min=sigma_floor)
    return (rewards - mean) / denom


@dataclass
class SDETrajectory:
    xs: list[torch.Tensor]       # length K, each [B*G, ...]
    x_nexts: list[torch.Tensor]  # length K, each [B*G, ...]
    ts: list[float]              # length K
    log_probs: list[torch.Tensor]  # length K, each [B*G]
    x_final: torch.Tensor        # [B*G, ...] after final deterministic ODE step t_max -> 1.0
    dt: float
    sigma0: float


class BaseFlowPolicy(nn.Module):
    """Shared ODE/SDE sampling & OT flow matching interface for Track A and Track B."""

    def velocity(self, x_t: torch.Tensor, t: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        raise NotImplementedError

    def fmpe_loss(self, x_1: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        B = x_1.shape[0]
        t = torch.rand(B, device=x_1.device, dtype=x_1.dtype)
        x_0 = torch.randn_like(x_1)
        t_view = t.view([B] + [1] * (x_1.ndim - 1))
        x_t = (1.0 - t_view) * x_0 + t_view * x_1
        u_t = x_1 - x_0
        v_hat = self.velocity(x_t, t, cond)
        return F.mse_loss(v_hat, u_t)

    @torch.no_grad()
    def sample_heun_ode(
        self,
        cond: torch.Tensor,
        target_shape: tuple[int, ...],
        n_samples: int = 1,
        nfe: int = 20,
    ) -> torch.Tensor:
        """MANDATORY TEST-SAMPLER PARITY: Deterministic 2nd-order Heun (RK2) ODE.

        Uses nfe/2 Heun steps (each = 2 NFE), producing [B, n_samples, *target_shape].
        """
        B = cond.shape[0]
        cond_rep = cond.unsqueeze(1).expand(B, n_samples, *cond.shape[1:]).reshape(B * n_samples, *cond.shape[1:])
        x = torch.randn((B * n_samples, *target_shape), device=cond.device, dtype=cond.dtype)
        n_steps = max(1, nfe // 2)
        dt = 1.0 / n_steps
        for k in range(n_steps):
            t0 = torch.full((B * n_samples,), k * dt, device=cond.device, dtype=cond.dtype)
            t1 = torch.full((B * n_samples,), min(1.0, (k + 1) * dt), device=cond.device, dtype=cond.dtype)
            v0 = self.velocity(x, t0, cond_rep)
            x_euler = x + dt * v0
            v1 = self.velocity(x_euler, t1, cond_rep)
            x = x + 0.5 * dt * (v0 + v1)
        return x.reshape(B, n_samples, *target_shape)

    def sample_diff_midpoint(
        self,
        cond: torch.Tensor,
        target_shape: tuple[int, ...],
        n_steps: int = 6,
    ) -> torch.Tensor:
        """Differentiable midpoint ODE unroll for B3 (Direct Differentiable Physics) & B4 (EnergyCal)."""
        B = cond.shape[0]
        x = torch.randn((B, *target_shape), device=cond.device, dtype=cond.dtype)
        dt = 1.0 / n_steps
        for k in range(n_steps):
            t0 = torch.full((B,), k * dt, device=cond.device, dtype=cond.dtype)
            tm = torch.full((B,), (k + 0.5) * dt, device=cond.device, dtype=cond.dtype)
            v0 = self.velocity(x, t0, cond)
            xm = x + 0.5 * dt * v0
            vm = self.velocity(xm, tm, cond)
            x = x + dt * vm
        return x

    @torch.no_grad()
    def rollout_bounded_sde(
        self,
        cond: torch.Tensor,
        target_shape: tuple[int, ...],
        group_size: int = 10,
        n_steps: int = 10,
        sigma0: float = 0.35,
        t_min: float = 0.05,
        t_max: float = 0.95,
    ) -> SDETrajectory:
        """Roll out G bounded same-marginal SDE trajectories on [t_min, t_max] + deterministic end step."""
        B = cond.shape[0]
        BG = B * group_size
        cond_rep = cond.unsqueeze(1).expand(B, group_size, *cond.shape[1:]).reshape(BG, *cond.shape[1:])
        x = torch.randn((BG, *target_shape), device=cond.device, dtype=cond.dtype)

        # Deterministic warm-start step 0.0 -> t_min
        t0 = torch.zeros(BG, device=cond.device, dtype=cond.dtype)
        x = x + t_min * self.velocity(x, t0, cond_rep)

        dt = (t_max - t_min) / n_steps
        xs, x_nexts, ts, log_probs = [], [], [], []
        reduce_dims = tuple(range(1, x.ndim))
        sqrt_dt = math.sqrt(dt)

        for k in range(n_steps):
            tk_val = t_min + k * dt
            tk = torch.full((BG,), tk_val, device=cond.device, dtype=cond.dtype)
            v = self.velocity(x, tk, cond_rep)
            sigma_t, c_v, c_x = bounded_sde_coefficients(tk, sigma0)
            c_v_v = c_v.view([BG] + [1] * (x.ndim - 1))
            c_x_v = c_x.view([BG] + [1] * (x.ndim - 1))
            sig_v = sigma_t.view([BG] + [1] * (x.ndim - 1))

            mu = c_v_v * v + c_x_v * x
            mean_next = x + dt * mu
            eps = torch.randn_like(x)
            x_next = mean_next + (sig_v * sqrt_dt) * eps

            # Exact Gaussian transition log-prob (up to additive constant independent of theta)
            var = (sigma_t**2) * dt
            lp = -0.5 * torch.sum((x_next - mean_next) ** 2, dim=reduce_dims) / var

            xs.append(x)
            x_nexts.append(x_next)
            ts.append(tk_val)
            log_probs.append(lp)
            x = x_next

        # Deterministic final projection t_max -> 1.0
        t_end = torch.full((BG,), t_max, device=cond.device, dtype=cond.dtype)
        x_final = x + (1.0 - t_max) * self.velocity(x, t_end, cond_rep)
        return SDETrajectory(xs=xs, x_nexts=x_nexts, ts=ts, log_probs=log_probs, x_final=x_final, dt=dt, sigma0=sigma0)

    def transition_log_prob_and_v(
        self,
        x_t: torch.Tensor,
        x_next: torch.Tensor,
        t_val: float,
        dt: float,
        sigma0: float,
        cond_rep: torch.Tensor,
    ) -> tuple[torch.Tensor, torch.Tensor]:
        """Differentiable Gaussian transition log-prob and velocity at SDE step t_val."""
        BG = x_t.shape[0]
        tk = torch.full((BG,), t_val, device=x_t.device, dtype=x_t.dtype)
        v = self.velocity(x_t, tk, cond_rep)
        sigma_t, c_v, c_x = bounded_sde_coefficients(tk, sigma0)
        c_v_v = c_v.view([BG] + [1] * (x_t.ndim - 1))
        c_x_v = c_x.view([BG] + [1] * (x_t.ndim - 1))
        mu = c_v_v * v + c_x_v * x_t
        mean_next = x_t + dt * mu
        var = (sigma_t**2) * dt
        reduce_dims = tuple(range(1, x_t.ndim))
        lp = -0.5 * torch.sum((x_next - mean_next) ** 2, dim=reduce_dims) / var
        return lp, v


# ==================== TRACK A: 1D TEMPORAL U-NET FLOW (~1.8M params) ====================

class _ResBlock1D(nn.Module):
    def __init__(self, ch: int, time_dim: int):
        super().__init__()
        self.norm1 = nn.GroupNorm(8, ch)
        self.conv1 = nn.Conv1d(ch, ch, kernel_size=3, padding=1)
        self.time_proj = nn.Linear(time_dim, ch * 2)
        self.norm2 = nn.GroupNorm(8, ch)
        self.conv2 = nn.Conv1d(ch, ch, kernel_size=3, padding=1)

    def forward(self, x: torch.Tensor, t_emb: torch.Tensor) -> torch.Tensor:
        h = self.conv1(F.silu(self.norm1(x)))
        scale, shift = self.time_proj(t_emb).chunk(2, dim=-1)
        h = self.norm2(h) * (1.0 + scale[:, :, None]) + shift[:, :, None]
        h = self.conv2(F.silu(h))
        return x + h


class TrackACondEncoder(nn.Module):
    """Noise-aware gated multimodal temporal encoder for Track A.

    Uses modality gating so noisy/0 dB audio cannot corrupt clean vision tracks.
    """

    def __init__(self, hidden: int = 96, mode: str = "multimodal"):
        super().__init__()
        self.mode = mode
        self.vis_net = nn.Sequential(
            nn.Conv1d(4, hidden, kernel_size=5, padding=2),
            nn.SiLU(),
            nn.Conv1d(hidden, hidden, kernel_size=3, padding=1),
            nn.SiLU(),
        )
        self.aud_net = nn.Sequential(
            nn.Conv1d(4, hidden, kernel_size=5, padding=2),
            nn.SiLU(),
            nn.Conv1d(hidden, hidden, kernel_size=3, padding=1),
            nn.SiLU(),
        )
        # Learnable reliability gate: predicts per-frame audio reliability weight in (0, 1)
        self.aud_gate = nn.Sequential(
            nn.Conv1d(hidden * 2, hidden // 2, kernel_size=3, padding=1),
            nn.SiLU(),
            nn.Conv1d(hidden // 2, hidden, kernel_size=1),
            nn.Sigmoid(),
        )
        self.fuse = nn.Sequential(
            nn.Conv1d(hidden * 2, hidden, kernel_size=3, padding=1),
            nn.SiLU(),
        )

    def forward(self, obs_vis: torch.Tensor, obs_aud: torch.Tensor) -> torch.Tensor:
        # Inputs: [B, T, 4] -> [B, 4, T]
        hv = self.vis_net(obs_vis.transpose(1, 2))
        ha = self.aud_net(obs_aud.transpose(1, 2))
        if self.mode == "video_only":
            ha = torch.zeros_like(ha)
        elif self.mode == "audio_only":
            hv = torch.zeros_like(hv)
        else:
            gate = self.aud_gate(torch.cat([hv, ha], dim=1))
            ha = ha * gate
        return self.fuse(torch.cat([hv, ha], dim=1))  # [B, hidden, T]


class TrackAFlowPolicy(BaseFlowPolicy):
    """~1.8M-parameter 1D Temporal U-Net Conditional Flow Policy for Track A."""

    def __init__(self, mode: str = "multimodal", base_ch: int = 96):
        super().__init__()
        self.mode = mode
        self.time_dim = base_ch * 2
        self.encoder = TrackACondEncoder(hidden=base_ch, mode=mode)
        self.time_mlp = nn.Sequential(
            nn.Linear(self.time_dim, self.time_dim),
            nn.SiLU(),
            nn.Linear(self.time_dim, self.time_dim),
        )
        self.in_proj = nn.Conv1d(6 + base_ch, base_ch, kernel_size=3, padding=1)
        self.down1 = _ResBlock1D(base_ch, self.time_dim)
        self.pool1 = nn.Conv1d(base_ch, base_ch * 2, kernel_size=4, stride=2, padding=1)
        self.down2 = _ResBlock1D(base_ch * 2, self.time_dim)
        self.pool2 = nn.Conv1d(base_ch * 2, base_ch * 2, kernel_size=4, stride=2, padding=1)

        self.mid1 = _ResBlock1D(base_ch * 2, self.time_dim)
        self.mid2 = _ResBlock1D(base_ch * 2, self.time_dim)

        self.up2 = nn.ConvTranspose1d(base_ch * 2, base_ch * 2, kernel_size=4, stride=2, padding=1)
        self.dec2 = _ResBlock1D(base_ch * 2, self.time_dim)
        self.up1 = nn.ConvTranspose1d(base_ch * 2, base_ch, kernel_size=4, stride=2, padding=1)
        self.dec1 = _ResBlock1D(base_ch, self.time_dim)
        self.out_proj = nn.Sequential(nn.GroupNorm(8, base_ch), nn.SiLU(), nn.Conv1d(base_ch, 6, kernel_size=3, padding=1))

    def encode_obs(self, obs_vis: torch.Tensor, obs_aud: torch.Tensor) -> torch.Tensor:
        return self.encoder(obs_vis, obs_aud)

    def velocity(self, x_t: torch.Tensor, t: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        # x_t: [B, T, 6], cond: [B, base_ch, T]
        t_emb = self.time_mlp(sinusoidal_time_emb(t, self.time_dim))
        h0 = self.in_proj(torch.cat([x_t.transpose(1, 2), cond], dim=1))
        d1 = self.down1(h0, t_emb)
        d2 = self.down2(self.pool1(d1), t_emb)
        m = self.mid2(self.mid1(self.pool2(d2), t_emb), t_emb)
        u2 = self.dec2(self.up2(m) + d2, t_emb)
        u1 = self.dec1(self.up1(u2) + d1, t_emb)
        return self.out_proj(u1).transpose(1, 2)


class TrackABlackBoxRegressor(nn.Module):
    """B1-BlackBox baseline: directly regresses (x, y) + contact logit without physical state structure."""

    def __init__(self, base_ch: int = 96):
        super().__init__()
        self.encoder = TrackACondEncoder(hidden=base_ch, mode="multimodal")
        self.head = nn.Sequential(
            nn.Conv1d(base_ch, base_ch, kernel_size=3, padding=1),
            nn.SiLU(),
            nn.Conv1d(base_ch, base_ch, kernel_size=3, padding=1),
            nn.SiLU(),
            nn.Conv1d(base_ch, 3, kernel_size=1),  # x_mm/12, y_mm/12, contact_logit
        )

    def forward(self, obs_vis: torch.Tensor, obs_aud: torch.Tensor) -> torch.Tensor:
        return self.head(self.encoder(obs_vis, obs_aud)).transpose(1, 2)


# ==================== TRACK B: FiLM-ResNet FLOW (~0.9M params) ====================

class _FiLMBlock(nn.Module):
    def __init__(self, dim: int, cond_dim: int):
        super().__init__()
        self.norm = nn.LayerNorm(dim)
        self.fc1 = nn.Linear(dim, dim)
        self.film = nn.Linear(cond_dim, dim * 2)
        self.fc2 = nn.Linear(dim, dim)

    def forward(self, x: torch.Tensor, c: torch.Tensor) -> torch.Tensor:
        h = self.norm(x)
        scale, shift = self.film(c).chunk(2, dim=-1)
        h = F.silu(self.fc1(h)) * (1.0 + scale) + shift
        return x + self.fc2(F.silu(h))


class TrackBCondEncoder(nn.Module):
    """Encodes noisy impact sequence [B, K, 3] + noisy visual release cue [B, 9]."""

    def __init__(self, k_max: int = 8, out_dim: int = 256):
        super().__init__()
        in_dim = k_max * 3 + 9
        self.net = nn.Sequential(
            nn.Linear(in_dim, out_dim),
            nn.SiLU(),
            nn.Linear(out_dim, out_dim),
            nn.SiLU(),
            nn.Linear(out_dim, out_dim),
        )

    def forward(self, obs_impacts: torch.Tensor, obs_release: torch.Tensor) -> torch.Tensor:
        flat_imp = obs_impacts.reshape(obs_impacts.shape[0], -1)
        return self.net(torch.cat([flat_imp, obs_release], dim=-1))


class TrackBFlowPolicy(BaseFlowPolicy):
    """~0.9M-parameter Conditional FiLM-ResNet Flow Policy for Track B (13D 6D-SO3 state)."""

    def __init__(self, k_max: int = 8, hidden: int = 256, n_blocks: int = 5):
        super().__init__()
        self.state_dim = 13
        self.encoder = TrackBCondEncoder(k_max=k_max, out_dim=hidden)
        self.time_mlp = nn.Sequential(
            nn.Linear(hidden, hidden),
            nn.SiLU(),
            nn.Linear(hidden, hidden),
        )
        self.in_proj = nn.Linear(self.state_dim, hidden)
        self.blocks = nn.ModuleList([_FiLMBlock(hidden, hidden) for _ in range(n_blocks)])
        self.out_proj = nn.Sequential(nn.LayerNorm(hidden), nn.SiLU(), nn.Linear(hidden, self.state_dim))

    def encode_obs(self, obs_impacts: torch.Tensor, obs_release: torch.Tensor) -> torch.Tensor:
        return self.encoder(obs_impacts, obs_release)

    def velocity(self, x_t: torch.Tensor, t: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        c = cond + self.time_mlp(sinusoidal_time_emb(t, cond.shape[-1]))
        h = self.in_proj(x_t)
        for blk in self.blocks:
            h = blk(h, c)
        return self.out_proj(h)


class TrackBPointMLP(nn.Module):
    """B1-PointMLP baseline: deterministic 13D regression + direct 6-face softmax classifier."""

    def __init__(self, k_max: int = 8, hidden: int = 256):
        super().__init__()
        self.encoder = TrackBCondEncoder(k_max=k_max, out_dim=hidden)
        self.trunk = nn.Sequential(
            nn.Linear(hidden, hidden),
            nn.SiLU(),
            nn.Linear(hidden, hidden),
            nn.SiLU(),
        )
        self.state_head = nn.Linear(hidden, 13)
        self.face_head = nn.Linear(hidden, 6)

    def forward(self, obs_impacts: torch.Tensor, obs_release: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        h = self.trunk(self.encoder(obs_impacts, obs_release))
        return self.state_head(h), self.face_head(h)
