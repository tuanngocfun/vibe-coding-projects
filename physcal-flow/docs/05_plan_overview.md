# Overview Plan: Phased Roadmap, Resource Allocation & Kill-Gates

## 1. Four-Phase Incremental Roadmap (`Zero-Hardware-First`)

| Phase | Objective | Hardware & Time Budget (`gpu-a240`) | Concrete Deliverables | Exit Gate |
| --- | --- | --- | --- | --- |
| **Phase 0 (TODAY — Executable Pilot)** | Verify environment, prove physics probes, synthesize cross-physics audited datasets (`physink_v0`, `dicechaos_v0`), run Track A (3-seed pilot) & Track B (5-seed cross-solver pilot) `B0–B5` + `NC1–NC3` on live MIG slice. | `a100_2g.10gb` (10 GB MIG, 4 CPUs, 16 GB RAM), **~25–35 min total** | Live `env_manifest.json`, `probe_slant_curve.json`, `probe_lyapunov_curve.json`, SHA-256 dataset shards in `/data/ngocnt/physcal-flow/datasets/`, `phase0_summary.json`, `PHASE0_REPORT.md`, full `pytest` + firewall suite. | **`G0`, `G1`, `G2 (Pilot)`, `G3`** |
| **Phase 1 (Scale-Up & Real Public Anchor)** | Upgrade Track A to **5 random seeds** + hierarchical cluster bootstrap; ingest `RiRi-y/unwritten-benchmark` (309 Live Continuous vs. 10,491 Spliced) + `BRUSH` strokes + `nedwalsch/penreader` baseline; extract sparse 10-pt `cotracker3_online` tracks; add `FK-Steering` SMC (`B4-SMC`) on identical `B0` base. | `a100_3g.20gb` (20 GB MIG) + `a100` (40 GB) when free, **~15–25 GPU-hrs** | 5-seed publication tables with paired Holm–Bonferroni CIs, real public video/audio evaluation separating Live vs. Spliced, full `NC1–NC6` matrix, compute-fairness curve vs. SMC (including HPO cost!). | **`G2 (Final 5-Seed)` & `G4`** |
| **Phase 2 (Gated Extensions)** | Unlock **only if G1 & G4 pass**: (a) `P6` Physical Defense & Privacy Countermeasure sweeps (occluder height/angle, acoustic masking SNR, surface damping), (b) `P4` narrow identifiability-verified offline SysID on disjoint calibration split. | `a100_3g.20gb`, **~10–15 GPU-hrs** | Quantitative physical-defense curves & actionable countermeasure bounds; verified sim-to-real gap attribution. | Defense curves verified across seeds |
| **Phase 3 (Optional / Deferred)** | (a) `Qwen2.5-Omni-7B` Thinker-only NF4 QLoRA comparison on whole 40 GB `a100`; (b) optional lean commodity unseen-writer cohort (`P7-Lean`: 8–12 writers, 240 FPS smartphone + stylus, zero-LM random alphanumeric strings) *only* if targeting CVPR/CCS camera-ready; (c) `SVPG-ADR` (`P5`) *only* if Sobol DR saturates. | Whole `a100` (40 GB, 8 CPUs, 32 GB RAM), **~20–30 GPU-hrs** | Final MLLM comparison & unseen-writer generalization appendix. | Camera-ready audit pass |

---

## 2. Hard Falsifiable Kill-Gate Decision Matrix (`G0–G4`)

| Gate | Stage | Quantitative Pass Condition | Action on FAIL (Mandatory — Zero Spin) |
| --- | --- | --- | --- |
| **`G0`** | Physics & Determinism Sanity (Phase 0) | (a) Static-lever tip RMSE exceeds `5.0 mm` at `Δα = 5°` (proving dynamic-slant modeling is necessary); (b) 3-solver Track B probe confirms monotonic divergence & face-flip increase across bounces `1..6+`; (c) `NC1` (shuffled conditioning) collapses accuracy to chance; (d) `NC2` (prior-only) achieves near-perfect marginal TARP while failing Energy Score & L-C2ST. | **HALT.** Fix geometry, solver timestep, or metric implementation before synthesizing datasets or running RL. |
| **`G1`** | Track A Cross-Physics Identifiability (Phase 0 & 1) | On firewalled `Sim-Test-OOM`: `B0-PhysFMPE` beats `B1-Video`, `B1-Audio`, and `B1-BlackBox` on Tip RMSE (mm) & Contact F1, AND at `0 dB SNR` (`NC3`) multimodal accuracy does not drop catastrophically below `B1-Video` (or stays within noise-gated tolerance). | **HALT RL.** Fix dual-keypoint / acoustic representation & modality gating first; frozen-encoder RL cannot fix broken multimodal alignment. |
| **`G2`** | **Track A Flow-GRPO Kill Gate** (Phase 0 Pilot → Phase 1 Final) | Under identical deterministic Heun-ODE (`NFE=20`) test sampling and matched compute budget: `B5-FlowGRPO` beats **BOTH** `B2-RejSFT` AND `B3-DiffPhys` on `Sim-Test-OOM` Tip RMSE & Contact F1 without regressing Energy Score or TARP. | **HONESTLY KILL / DEMOTE Flow-GRPO** on smooth Track A; publish the winning method (`B3-DiffPhys` or `B2-RejSFT`) alongside the rigorous negative RL finding! |
| **`G3`** | **Track B Gibbs Calibration Discovery Gate** (Phase 0 & 1) | Across `MuJoCo-FP64-RK4` and `Event-Driven-FP64` held-out test sets (especially `3–4` and `5+` bounce regimes): `B5-GRPO-untemp` (`β = 1e-3`) degrades Face Brier / NLL / Adaptive ECE / Continuous Energy Score / L-C2ST relative to `B0-FMPE` and `B4-EnergyCal`, while `B4-EnergyCal` / `B0-FMPE` track the uniform entropy ceiling $\log_2 6 \approx 2.585\text{ bits}$ honestly. | Inspect verifier scale, temperature sweep, and solver discrepancy; report exact measured phase diagram without forcing the narrative. |
| **`G4`** | Real Public Anchor Gate (Phase 1) | On `RiRi-y/unwritten-benchmark` (309 Live Continuous clips separated from 10,491 Spliced): `PhysCal-Flow` beats MLLM zero-shot baseline (`<10.1%` OLA) and eliminates Paradoxical Fusion ($\Delta_{\text{PF}} = \text{OLA}_{A+V} - \max(\text{OLA}_A, \text{OLA}_V) > 0$). | Debug CoTracker3 aperture drift and acoustic domain gap before unlocking Phase 2 defenses. |

---

## 3. Cluster Resource Profiles (`gpu-a240` Slurm Policy)

All GPU jobs strictly obey [SLURM-QUICK-GUIDE.md](file:///home/ngocnt/gpu-server-using/SLURM-QUICK-GUIDE.md) (`--partition=gpu --account=lab --qos=normal`, explicit `--mem` and `--time`, explicit GRES type — never bare `--gres=gpu:1`):

| Profile | GRES | CPUs | RAM | Max Walltime | Use Case |
| --- | --- | :---: | :---: | :---: | --- |
| `cpu-synth` | *(none)* | 8 | `16G` | `01:00:00` | CPU FP64 MuJoCo / Event-Driven dataset synthesis & hashing |
| `mig-10g` | `gpu:a100_2g.10gb:1` | 4 | `16G` | `00:45:00` | **Phase-0 Pilot (TODAY)** — `<7.5 GB` peak VRAM, zero queue wait |
| `mig-20g` | `gpu:a100_3g.20gb:1` | 6 | `24G` | `04:00:00` | Phase-1 5-seed runs, CoTracker3 extraction, SMC comparison |
| `full-40g` | `gpu:a100:1` | 8 | `32G` | `12:00:00` | Phase-3 `Qwen2.5-Omni-7B` NF4 QLoRA (Thinker-only) & large ablations |

---

## 4. Top Engineering & Scientific Risk Register

| Risk | Likelihood | Impact | Mitigation / Fallback |
| --- | :---: | :---: | --- |
| `/home` (93% full) fills via Warp/Torch/UV caches | High | Critical | `ops/env_guard.sh` hard-aborts if `/home < 20 GB` and redirects every cache variable to `/data`. |
| `mujoco-warp` CUDA-Graph or MIG quirk on `a100_2g.10gb` | Medium | High | `preflight_audit.py` probes live MIG compatibility; automatic interface-preserving fallback to Batched PyTorch GPU FP32 Rigid-Cube Solver (`S1`) while keeping `MuJoCo` CPU FP64 RK4 (`S2`) and Independent Event-Driven FP64 (`S3`) intact. |
| Inverse crime / accidental oracle import | Medium | Critical | Static AST firewall unit test (`tests/test_firewall.py`) fails CI immediately if `models/` or `v_phys.py` imports any held-out oracle module. |
| TARP gaming (unconditional prior scores 1.0 TARP) | Medium | High | Always pair TARP with Continuous Energy Score, Brier, NLL, Adaptive ECE, L-C2ST, and explicit `NC2` Prior-Only control. |
| Phase-0 3-seed variance misread as final proof | Low | High | Explicitly tag Track A Phase-0 output as `Phase-0 Pilot (3-seed)` and gate publication claims on Phase-1 5-seed runs. |
