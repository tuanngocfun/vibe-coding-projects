# PhysCal-Flow

**Physics-Bottleneck Conditional Flow Matching & The Verification–Calibration Trade-Off Across Piecewise-Smooth Contact and Lyapunov Chaos**

> **Branch:** `exp/physcal-flow` (off `projects`) · **Hardware Verified:** `NVIDIA A100-PCIE-40GB MIG 2g.10gb` (`gpu-a240`) · **Status:** Phase-0 Pilot Complete (Measured, Audited, Zero-Spin)

`PhysCal-Flow` is a method-neutral, falsifiable research framework and synthetic-data/benchmarking engine forged through a 2-round, 5-agent adversarial council auditing [π-Fold (`arXiv:2612.11813v2`)](https://arxiv.org/abs/2612.11813), physical side-channel inference (*The Unwritten Benchmark* & chaotic dice-in-cup), and PINN+RL data synthesis. It replaces over-engineered, physically inconsistent proposals with a **lean 4-container C4 architecture** (`ops/`, `physics/`, `models/`, `eval/`), a statically enforced **3-Way Anti-Inverse-Crime Physics Firewall**, and **automated falsifiable kill-gates (`G0–G4`)**.

---

## Documentation & Architecture Index

| Document | Contents |
| --- | --- |
| [00_council_synthesis_and_ranking.md](docs/00_council_synthesis_and_ranking.md) | Complete 2-round, 5-agent adversarial debate, 12 forensic defects caught in seed ideas, Round 2 score adjudication, and Tier 1–4 ranked portfolio (with explicit demotions & rejections). |
| [01_domain_logics_and_math.md](docs/01_domain_logics_and_math.md) | Locked OT Flow Matching convention, singularity-free bounded SDE ($\sigma_t = \sigma_0\sqrt{t(1-t)}$), exact $O(\Delta t)$ closed-form KL, noise-floor-clipped GRPO advantage, Anti-Bayesian Gibbs Double-Counting theorem, Track A 3D dynamic-slant + Fischer–Burmeister complementarity, Track B 6D $SO(3)$ + 3-solver chaos stack. |
| [02_use_cases_and_flows.md](docs/02_use_cases_and_flows.md) | Concrete actors, Use Cases `UC1–UC7`, and Mermaid operational/sequence flows (master kill-gate flow, 3-way firewall flow, causal ladder parity flow, Slurm storage-guard flow). |
| [03_c4_architecture.md](docs/03_c4_architecture.md) | Complete 4-Level C4 Model (Level 1 System Context, Level 2 Container, Level 3 Component, Level 4 Code/Data-Contract Class Diagrams) + static AST firewall spec. |
| [04_plan_general.md](docs/04_plan_general.md) | **General Plan:** Vision, core falsifiable thesis, honest Zero-Hardware-First claim boundaries, dual-use ethics, and venue trajectory. |
| [05_plan_overview.md](docs/05_plan_overview.md) | **Overview Plan:** Phase 0 → Phase 3 incremental roadmap, `gpu-a240` Slurm resource profiles, Kill-Gate Matrix `G0–G4`, and engineering risk register. |
| [06_plan_detailed.md](docs/06_plan_detailed.md) | **Detailed Plan:** Exact dataset schemas, model specs (`B0–B5`), negative controls (`NC1–NC6`), calibration/statistical protocol, Slurm commands, and Opus 5.6 / Astra 6.3 pre-audit checklist. |
| [PHASE0_REPORT.md](results/PHASE0_REPORT.md) | **Measured Phase-0 Empirical Report:** Live MIG telemetry, Probes A & B, Exp 1 (Track A, 3-seed pilot), Exp 2 (Track B, 5-seed cross-solver pilot), negative controls, diagnostic figures, and unspun gate verdicts. |

---

## Phase-0 Measured Scoreboard (Zero-Spin Summary)

Executed via Slurm Jobs `4407` & `4419` on `NVIDIA A100-PCIE-40GB MIG 2g.10gb` (`9.75 GiB`, `28 SMs`). All baselines evaluated with **identical deterministic Heun-ODE (`NFE=20`)** test sampling. Heavy datasets (`physink_v0`: `10,500` clips; `dicechaos_v0`: `17,000` rollouts across 3 solvers) and checkpoints reside exclusively under `/data/ngocnt/physcal-flow/` with SHA-256 provenance in [manifests/dataset_sha256.json](manifests/dataset_sha256.json).

| Gate | Automated Verdict | Key Measured Evidence (Real GPU Slurm Runs) |
| --- | :---: | --- |
| **`G0`: Physics Sanity & Negative Controls** | **PASS** | Probe A static-lever 5° RMSE = `41.55 mm` vs. Dual-KP+Audio `1.42 mm` (`29×` reduction); Probe B `0.0%` determinism flip on `S1`/`S2` and monotonic 3-solver divergence (`73.8%–83.3%` Low → `14.3%–21.4%` Chaotic); `NC1` shuffle collapses RMSE (`7.98 → 13.58 mm`); `NC2` Prior-Only gets deceptive `0.019` TARP error caught cleanly by `L-C2ST = 0.929` & `Energy Score`. |
| **`G1`: Track A Identifiability & 0 dB Paradox** | **FAIL** *(Honest Diagnosis)* | Causal physical latent space halves OOM RMSE vs. `B1-BlackBox` (`7.98 mm` vs. `15.52 mm`), **but** `B0-PhysFMPE` (`7.98 mm`, Contact F1 `0.766`) trailed `B1-Video` (`7.47 mm`, F1 `0.935`) on firewalled `Sim-Test-OOM` because unseen FM-grain + room-IR audio shifted log-RMS distributions inside the encoder — reproducing **Paradoxical Fusion** live and proving frozen-trunk RL cannot repair encoder-level acoustic shift. |
| **`G2`: Track A Flow-GRPO Kill Gate** | **PROVISIONAL RETAIN** *(3-seed CIs overlap)* | `B5-GRPO-untemp` (`7.695 ± 0.740 mm`, Energy Score `46.54`, Comp Viol `0.00022`) beat `B0` (`7.975`), `B2-RejSFT` (`8.014`), and `B3-DiffPhys` (`8.357` — suffered direct-grad proxy over-optimization!). Requires Phase-1 **5-seed paired bootstrap** after fixing `G1` acoustic shift before claiming superiority. |
| **`G3`: Track B Gibbs Calibration Discovery** | **PARTIAL / NOT_CONFIRMED on Face Entropy** | Untempered Flow-GRPO (`β=1e-3`) **nearly doubled continuous-state TARP error** (`0.023 → 0.042` on `MuJoCo-FP64`; `0.015 → 0.027` on `Event-FP64`), degraded continuous `Energy Score` (`5.711 → 5.824` / `5.609 → 5.716`), and worsened `MuJoCo` `Adaptive ECE` (`0.091 → 0.104`) and `NLL` (`1.676 → 1.706`), while `B5-GRPO-temp` (`β=0.5`) and `B4-EnergyCal` restored full calibration (`Brier 0.689`, `TARP 0.023–0.025`). However, chaotic 5+ bounce forward dynamics physically re-randomized discrete face entropy (`2.468` vs `2.467 bits`), preventing the pre-registered chaotic-face threshold from firing. |

- **Measured Resource Footprint:** Exp 1 Peak VRAM = **`3.364 GiB`** (`1208 s`, 3 seeds × 8 models); Exp 2 Peak VRAM = **`0.378 GiB`** (`1529 s`, 5 seeds × 5 models × 2 FP64 cross-solvers); `mujoco_warp 4.2.0` live MIG probe = **PASS (`25.7 s`)**.

---

## Reproducing & Auditing Locally (`gpu-a240`)

```bash
# 1. Verify static 3-Way Physics Firewall AST lint + locked math invariants (CPU, ~3s)
source physcal-flow/ops/env_guard.sh
/data/ngocnt/physcal-flow/venv/bin/pytest -v physcal-flow/tests/

# 2. Reproduce full Phase-0 pipeline on a 10 GB MIG slice (Slurm)
sbatch physcal-flow/slurm/phase0_pilot_10g.sh

# 3. Or reproduce Exp 2 (5-seed Track B) + Gate Check only
sbatch physcal-flow/slurm/phase0_exp2_10g.sh
```

### Storage Separation Policy
- **Git Repo (`/home/ngocnt/experiments/2026-12-26_physcal-flow/vibe-coding-projects/physcal-flow/`):** Source code, C4/plan docs, YAML configs, unit tests, SHA-256 manifests, and compact results (`< 5 MB`).
- **Data Volume (`/data/ngocnt/physcal-flow/`):** `venv/`, `datasets/{physink_v0,dicechaos_v0}`, `checkpoints/`, `runs/phase0/`, `cache/{warp_kernels,xdg,tmp,mpl}`, `logs/`. Enforced by [ops/env_guard.sh](ops/env_guard.sh).
