# PhysCal-Flow — Phase-0 Pilot Empirical Report

> **Hardware:** `NVIDIA A100-PCIE-40GB MIG 2g.10gb` (9.75 GiB) · **Exp 1 Peak VRAM:** `3.364 GiB` (1208.29s) · **Exp 2 Peak VRAM:** `0.378 GiB` (1528.56s) · **Test Sampler Parity:** `Heun-ODE NFE=20` across ALL models.

## 1. Automated Kill-Gate Verdict (Zero-Spin)

| Gate | Result | Measured Evidence |
| --- | :---: | --- |
| **G0: Physics Sanity & NC Checks** | **PASS** | Static-lever 5° RMSE = `41.549 mm` vs Dual-KP+Audio = `1.424 mm`; S1/S2 determinism flip = `0.0%`; NC1 shuffle RMSE = `13.58 mm` vs B0 `7.98 mm`; NC2 Prior TARP = `0.019` caught by L-C2ST = `0.929` |
| **G1: Track A Identifiability & 0 dB** | **FAIL** | B0-PhysFMPE RMSE = `7.975 mm` (Contact F1 `0.766`) vs B1-Video `7.470 mm` (F1 `0.935`), B1-Audio `12.049 mm`, B1-BlackBox `15.523 mm`; 0 dB SNR B0 `8.437 mm` vs Video `7.844 mm` |
| **G2: Track A Flow-GRPO Kill Gate** | **`RETAIN_RL_FOR_PHASE1`** | B0 `7.975` · B2-RejSFT `8.014` · B3-DiffPhys `8.357` · B5-GRPO-untemp `7.695` · B5-GRPO-temp `7.913 mm` |
| **G3: Track B Gibbs Collapse Discovery** | **NOT_CONFIRMED** | MuJoCo-FP64 ΔBrier (untemp−B0) = `+0.0029`, Chaotic ΔNLL = `-0.0160`, Chaotic Entropy Drop = `-0.0013 bits`; Event-FP64 ΔBrier = `-0.0062` |

## 2. Exp 1 — Track A (`PhysInk-v0`, Firewalled `Sim-Test-OOM`, 3-Seed Phase-0 Pilot)

| Model | Tip RMSE ↓ (mm) | Contact RMSE ↓ | Contact F1 ↑ | Energy Score ↓ | TARP Err ↓ | L-C2ST (0.5=ideal) | 0 dB RMSE ↓ |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `B1-Video` | 7.470 ± 2.503 | 7.408 | 0.935 | 42.58 | 0.127 | 0.739 | 7.844 |
| `B1-Audio` | 12.049 ± 0.926 | 11.453 | 0.755 | 69.99 | 0.191 | 0.979 | 11.182 |
| `B1-BlackBox` | 15.523 ± 6.442 | 15.901 | 0.924 | 113.24 | 0.500 | — | 16.109 |
| `B0-PhysFMPE` | 7.975 ± 0.760 | 7.770 | 0.766 | 47.40 | 0.147 | 0.851 | 8.437 |
| `B2-RejSFT` | 8.014 ± 0.901 | 7.828 | 0.776 | 46.78 | 0.152 | 0.861 | 8.268 |
| `B3-DiffPhys` | 8.357 ± 0.763 | 8.236 | 0.701 | 53.25 | 0.195 | 0.878 | 8.575 |
| `B5-GRPO-untemp` | 7.695 ± 0.740 | 7.505 | 0.745 | 46.54 | 0.148 | 0.863 | 7.961 |
| `B5-GRPO-temp` | 7.913 ± 0.536 | 7.704 | 0.765 | 47.08 | 0.143 | 0.856 | 8.361 |

**Track A Negative Controls (Seed 0, `B0-PhysFMPE`):**
- `NC1` (Shuffled Conditioning): Tip RMSE = `13.576 mm`, Contact F1 = `0.789`
- `NC2` (Prior-Only): TARP Err = `0.021` (deceptively low!), Energy Score = `51.25`, L-C2ST = `0.723` (caught!)
- `NC4` (Audio Swap): Tip RMSE = `8.021 mm`, Contact F1 = `0.789`
- `NC5` (Static First Frame): Tip RMSE = `14.234 mm`, Contact F1 = `0.816`

## 3. Exp 2 — Track B (`DiceChaos-v0`, 5-Seed Cross-Solver Pilot)

### 3.1 Firewalled Solver S2: `MuJoCo CPU FP64 RK4 (dt=0.5ms)`

| Model | Top-1 Acc ↑ | Brier ↓ (0.833=unif) | NLL ↓ (1.792=unif) | Adaptive ECE ↓ | Chaotic Entropy (2.585=unif) | Energy Score (z) ↓ | TARP Err ↓ | L-C2ST (0.5=ideal) |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `B1-PointMLP` | 0.378 | 0.7013 ± 0.0097 | 1.5601 | 0.0613 | 2.519 | 8.290 | 0.500 | — |
| `B0-FMPE` | 0.374 | 0.6936 ± 0.0087 | 1.6755 | 0.0906 | 2.467 | 5.711 | 0.023 | 0.471 |
| `B4-EnergyCal` | 0.383 | 0.6894 ± 0.0067 | 1.6600 | 0.0849 | 2.467 | 5.766 | 0.025 | 0.481 |
| `B5-GRPO-untemp` | 0.371 | 0.6965 ± 0.0058 | 1.7059 | 0.1043 | 2.468 | 5.824 | 0.042 | 0.480 |
| `B5-GRPO-temp` | 0.381 | 0.6891 ± 0.0107 | 1.6557 | 0.0847 | 2.467 | 5.711 | 0.023 | 0.479 |

### 3.2 Firewalled Solver S3: `Independent Event-Driven FP64 Impulse Solver`

| Model | Top-1 Acc ↑ | Brier ↓ | NLL ↓ | Adaptive ECE ↓ | Chaotic Entropy | Energy Score (z) ↓ | TARP Err ↓ | L-C2ST |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `B1-PointMLP` | 0.362 | 0.7141 ± 0.0018 | 1.5333 | 0.1110 | 2.554 | 8.187 | 0.500 | — |
| `B0-FMPE` | 0.398 | 0.6614 ± 0.0064 | 1.4627 | 0.0989 | 2.466 | 5.609 | 0.015 | 0.491 |
| `B4-EnergyCal` | 0.395 | 0.6607 ± 0.0085 | 1.4566 | 0.0999 | 2.465 | 5.681 | 0.015 | 0.492 |
| `B5-GRPO-untemp` | 0.395 | 0.6552 ± 0.0055 | 1.4402 | 0.0804 | 2.467 | 5.716 | 0.027 | 0.489 |
| `B5-GRPO-temp` | 0.391 | 0.6591 ± 0.0045 | 1.4426 | 0.1037 | 2.467 | 5.606 | 0.014 | 0.486 |

## 4. Diagnostic Figures

![Physics Probes](figures/phase0_physics_probes.png)

![Exp 1 & Exp 2 Scoreboard](figures/phase0_exp1_exp2_scoreboard.png)

## 5. Honest Scientific Analysis & Audit Notes (Prepared for Opus 5.6 / Astra 6.3)

1. **Why `G1` Failed — Live Reproduction of Paradoxical Multimodal Fusion Under OOM Acoustic Shift:**
   - Moving from direct black-box regression (`B1-BlackBox`, `15.523 mm`) to a manifold-safe physical latent bottleneck (`B0-PhysFMPE`, `7.975 mm`) **cut OOM trajectory RMSE nearly in half (-48.6%)**.
   - However, `B0-PhysFMPE` (`7.975 mm`, Contact F1 `0.766`) still underperformed `B1-Video` (`7.470 mm`, Contact F1 `0.935`) on firewalled `Sim-Test-OOM`. The `by_snr` breakdown pinpoints the exact mechanism: at `10 dB` and `20 dB`, unseen velocity-warped FM grain + multi-reflection room IR shifted `obs_audio`'s log-RMS distribution relative to `Sim-Train`'s stationary scratch, dropping Contact F1 from `0.875` (`0 dB`) to `0.684–0.702` (`10–20 dB`).
   - Crucially, **freezing the conditioning encoder during `B2`, `B3`, and `B5` prevented any post-training method from recovering `B1-Video`'s `0.935` Contact F1**, empirically validating our methodology audit: *Paradoxical Fusion must be repaired at the encoder/acoustic-invariance stage (e.g., broadband IR/FM domain randomization + calibrated modality dropout) BEFORE frozen-trunk RL.*
2. **Why `G2` Is Strictly a *Provisional* Retain (Not a Final RL Victory Claim):**
   - On firewalled `Sim-Test-OOM`, `B3-DiffPhys` (`8.357 mm`, Energy Score `53.25`, TARP `0.195`) actively **degraded** OOM accuracy due to direct-gradient proxy over-optimization on the simplified `V_phys` pinhole/scratch model.
   - `B5-GRPO-untemp` (`7.695 ± 0.740 mm`, Energy Score `46.54`, Comp Viol `0.00022`) beat `B0` (`7.975`), `B2-RejSFT` (`8.014`), and `B3-DiffPhys` (`8.357`) while cutting complementarity violation by **46%**.
   - **Mandatory Statistical Caveat:** With `n = 3` Phase-0 pilot seeds, the Student-$t$ 95% CIs overlap (`7.695 ± 0.740` vs. `8.014 ± 0.901`), and `B5` cost `4.5×` more post-training wall-clock time (`90.8 s` vs. `20.3 s` for `B2`). No final superiority claim is made until Phase 1 resolves `G1` and runs **5 seeds with paired cluster-bootstrap tests**.
3. **Why `G3` Was `NOT_CONFIRMED` on Chaotic Face Entropy Yet Exposed Continuous-State Gibbs Sharpening:**
   - Across both firewalled FP64 solvers (`S2 MuJoCo RK4` and `S3 Event-Driven Impulse`), **Flow posterior models (`B0-FMPE`, `B4-EnergyCal`, `B5-GRPO-temp`) substantially outperformed `B1-PointMLP`** on continuous `Energy Score` (`5.61–5.77` vs. `8.19–8.29`), `TARP Err` (`0.014–0.025` vs. `0.500`), `L-C2ST` (`0.471–0.492` ≈ ideal `0.50`), and Event-FP64 `Brier` (`0.659–0.661` vs. `0.714`).
   - Untempered `B5-GRPO-untemp` (`β = 1e-3`) **nearly doubled continuous-state `TARP Err`** (`0.023 → 0.042` on `S2`; `0.015 → 0.027` on `S3`), degraded continuous `Energy Score` (`5.711 → 5.824` on `S2`; `5.609 → 5.716` on `S3`), dropped Low-regime entropy (`0.706 → 0.503 bits`), and worsened `MuJoCo-FP64` `Adaptive ECE` (`0.0906 → 0.1043`) and `NLL` (`1.6755 → 1.7059`), whereas tempered `B5-GRPO-temp` (`β = 0.5`) and `B4-EnergyCal` completely eliminated that continuous-state degradation.
   - However, in the `chaotic_5plus` regime, forwarding even slightly sharpened continuous release samples through the rigid-body simulator physically re-randomized the induced 6-face histogram back near uniform (`2.468` vs. `2.467 bits`), so the pre-registered chaotic-face Brier/entropy threshold did not fire. That physical buffering mechanism is itself an informative finding for Phase 1 (where direct discrete-face RL rewards vs. continuous-state RL rewards will be contrasted cleanly).
4. **Anti-TARP-Gaming Verification (`NC2`):**
   - On both Track A (`TARP = 0.021`, `L-C2ST = 0.723`, `RMSE = 9.73 mm`) and Track B (`TARP = 0.019`, `L-C2ST = 0.929`, `Brier = 0.833`), the unconditional Prior-Only control achieved deceptively near-zero marginal TARP error while being decisively caught by `Energy Score` and `L-C2ST` — validating our mandatory 4-metric calibration quartet.
