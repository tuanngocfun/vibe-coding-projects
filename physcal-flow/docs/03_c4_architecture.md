# C4 Architecture Model (`PhysCal-Flow`)

> **Architectural Principle:** **Lean 4-Container Cohesion** (`ops/`, `physics/`, `models/`, `eval/`). Every component earns its place via a falsifiable hypothesis or a safety invariant. Kitchen-sink dependencies (passive ContactNets on hand-held pen, MuJoCo in Track A loop, Day-1 SVPG-ADR, raw quaternions, `Qwen3-Omni-30B`) are explicitly excluded from the core boundary.

---

## Level 1 — System Context Diagram

Shows `PhysCal-Flow` in its real operational environment on shared Slurm cluster `gpu-a240`, separating lightweight git-tracked logic from heavy `/data` storage and external held-out physics/data oracles.

```mermaid
flowchart TB
    Researcher["Researcher / ML Scientist (CLI & Audit Reviews)"]
    Auditor["External Frontier Auditors (Claude 5.6 Opus Max & GPT-6.3 Astra Ultra)"]

    System["PhysCal-Flow System (Physics-Bottleneck Flow Matching & Calibration Suite)"]

    Slurm["Slurm Scheduler on gpu-a240 (1x A100-40GB + MIG 20G / 2x 10G)"]
    DataStore["/data/ngocnt/physcal-flow (952 GB Free: Venv, Datasets, Checkpoints, Caches, Logs)"]
    GitRepo["GitHub: tuanngocfun/vibe-coding-projects (Branch: exp/physcal-flow — Code, Docs, Manifests, Summaries)"]
    PublicData["Public Real Benchmarks — Phase 1 (RiRi-y/unwritten-benchmark, PenReader, BRUSH)"]

    Researcher -- "Submits jobs, reviews gates G0-G4" --> System
    Auditor -- "Audits code, firewall, metrics, negative controls" --> GitRepo
    System -- "Dispatches bounded GPU/CPU batch jobs" --> Slurm
    Slurm -- "Executes Python & physics kernels" --> System
    System -- "Reads/writes heavy shards, checkpoints & caches" --> DataStore
    System -- "Commits code, C4 docs, SHA-256 manifests & compact results" --> GitRepo
    PublicData -. "Phase-1 real-world anchor (Gate G4)" .-> System
```

---

## Level 2 — Container Diagram (Strictly 4 Containers)

```mermaid
flowchart LR
    subgraph OpsC["Container 1: ops/ (Governance & Slurm Guard)"]
        Guard["env_guard.sh (Disk >=20 GB Check & /data Cache Redirection)"]
        Pre["preflight_audit.py (Live MIG/CUDA/MuJoCo/Warp Probe + Env Manifest)"]
        SlurmT["slurm/*.sh (10G MIG, 20G MIG, 40G A100 Templates)"]
    end

    subgraph PhysC["Container 2: physics/ (Cross-Physics Generators & Probes)"]
        SimTr["Training Generators (Sim-Train A, S1 Surrogate B)"]
        Probes["Identifiability & Chaos Probes (probe_slant_a.py, probe_lyapunov_b.py)"]
        Oracles["Firewalled Held-Out Oracles (Sim-Test-OOM A, S2 MuJoCo-FP64, S3 Event-FP64)"]
        Builder["build_datasets_v0.py (Deterministic Shards + SHA-256 Manifests)"]
    end

    subgraph ModC["Container 3: models/ (3-Module Minimal Causal Core)"]
        Backbone["fmpe_backbone.py (1D U-Net Track A ~1.8M; FiLM-ResNet Track B ~0.9M; 6D SO3 Head)"]
        Ver["v_phys.py (Invariant Track A Verifier & S1 Surrogate Verifier)"]
        Harness["posttrain_harness.py (B0, B1, B2-RejSFT, B3-DiffPhys, B4-EnergyCal, B5-FlowGRPO + Heun-ODE NFE=20)"]
    end

    subgraph EvalC["Container 4: eval/ (Calibration, Negative Controls & Gates)"]
        Metrics["metrics.py (Energy Score, Brier, NLL, Whitened TARP, Adaptive ECE, L-C2ST, RMSE, Contact F1)"]
        Neg["neg_controls.py (NC1-NC6 Automated Falsification Suite)"]
        Gates["gate_check.py (Automated G0-G3 Verdict + Cluster Bootstrap CIs)"]
    end

    Data[("/data/ngocnt/physcal-flow")]

    OpsC --> PhysC
    OpsC --> ModC
    PhysC -- "Writes verified shards & manifests" --> Data
    Data -- "Loads train / val_id ONLY" --> ModC
    Data -- "Loads held-out test_oom / test_fp64 / test_event" --> EvalC
    ModC -- "Exports frozen checkpoints & Heun-ODE samples" --> EvalC
    EvalC -- "Writes compact JSON/MD scoreboards" --> OpsC
```

> **Static Firewall Invariant:** `tests/test_firewall.py` parses the AST of every file in `models/` and `v_phys.py` and asserts **zero imports** from `sim_test_oom_a.py`, `solver_mujoco_fp64_b.py`, or `solver_event_fp64_b.py`.

---

## Level 3 — Component Diagrams

### 3.1 Inside Container 2 (`physics/` — 3-Way Anti-Inverse-Crime Split)

```mermaid
flowchart TB
    subgraph TrackA_Phys["Track A: PhysInk (Zero MuJoCo, Zero Passive ContactNets)"]
        A_Traj["stroke_generator.py (Smooth Train Glyphs vs Unseen Sharp-Corner Glyphs L,T,V,Z,E,M,W,4,7)"]
        A_Train["sim_train_a.py (Pinhole, Mild Slant +-4 deg, L=140mm, Stationary Scratch)"]
        A_OOM["sim_test_oom_a.py (Dynamic Slant +-12 deg + Pivots, Unseen L, Rolling Shutter, Radial Distortion, FM Grain + Impact Thumps, Unseen RIR, SNR 20/10/0 dB)"]
        A_Probe["probe_slant_a.py (Static-Lever vs Dual-Keypoint Error Curve)"]
        A_Traj --> A_Train
        A_Traj --> A_OOM
    end

    subgraph TrackB_Phys["Track B: DiceChaos (3-Solver Cross-Physics Impact Stack)"]
        B_Rot["so3_utils.py (Continuous 6D Rotation <-> SO3 Gram-Schmidt + Face Classifier)"]
        B_S1["solver_surrogate_b.py (S1: Batched GPU PyTorch FP32 / MIG-Probed MuJoCo-Warp FP32)"]
        B_S2["solver_mujoco_fp64_b.py (S2: MuJoCo CPU FP64 RK4 Newton dt=0.5ms)"]
        B_S3["solver_event_fp64_b.py (S3: Independent FP64 Event-Driven 8-Vertex Impulse Solver)"]
        B_Probe["probe_lyapunov_b.py (Determinism Delta, Empirical Lyapunov Rate, Face-Flip Curve)"]
        B_Rot --> B_S1
        B_Rot --> B_S2
        B_Rot --> B_S3
        B_S1 --> B_Probe
        B_S2 --> B_Probe
        B_S3 --> B_Probe
    end

    Build["build_datasets_v0.py (Zero-Leakage Split Hasher & SHA-256 Writer)"]
    A_Train --> Build
    A_OOM --> Build
    B_S1 --> Build
    B_S2 --> Build
    B_S3 --> Build
```

### 3.2 Inside Container 3 (`models/` — 3-Module Minimal Causal Core)

```mermaid
flowchart LR
    subgraph Enc["Synchronized Conditioning Encoders"]
        EA["Track A Dual-Stream Encoder (Dual-Keypoint Vision + Audio Envelope/Flux + Modality Gating)"]
        EB["Track B Impact-Sequence Encoder (Impact Arrival/Energy Tokens + Noisy Release Cue)"]
    end

    subgraph Flow["Conditional OT Velocity Networks"]
        UNet["TemporalUNet1D (~1.8M params, Sinusoidal Time Emb, Track A)"]
        FiLM["FiLMResNet (~0.9M params, 6D SO3 Output Head, Track B)"]
    end

    subgraph Integrators["Unified Samplers"]
        Heun["Deterministic Heun-ODE (NFE=20) — MANDATORY TEST PARITY"]
        SDE["Bounded Same-Marginal SDE (sigma_t = sigma_0 sqrt(t(1-t)), t in [0.05, 0.95]) — RL Rollout ONLY"]
    end

    subgraph Trainers["Compute-Matched Causal Ladder"]
        B0["B0: FMPE Pretrainer (OT Flow Matching)"]
        B2["B2: Rejection-SFT (Filter Top-k via V_phys)"]
        B3["B3: Direct Diff-Physics (Backprop Through Smooth V_phys)"]
        B4["B4: EnergyCal (Proper Continuous Energy Score)"]
        B5["B5: Flow-GRPO (Clipped Advantage + Exact O(dt) KL: Untempered vs Tempered)"]
    end

    VPhys["v_phys.py (Dual-Keypoint Proj, Fischer-Burmeister, Curvature-Masked Jerk, IR-Invariant Onset / S1 Rollout)"]

    Enc --> Flow
    Flow --> B0
    B0 -- "Frozen pi_ref" --> B2
    B0 -- "Frozen pi_ref" --> B3
    B0 -- "Frozen pi_ref" --> B4
    B0 -- "Frozen pi_ref" --> B5
    VPhys --> B2
    VPhys --> B3
    VPhys --> B5
    SDE --> B5
    Flow --> Heun
```

### 3.3 Inside Container 4 (`eval/` — Anti-Circular Calibration & Gate Auditor)

```mermaid
flowchart TB
    Pred["Frozen Model Posterior Draws (Heun-ODE NFE=20, M=32 samples/item)"]
    Truth["Firewalled Held-Out Ground Truth (test_oom, test_fp64, test_event)"]

    Proper["Proper Scoring Rules (Continuous Energy Score, Multi-Class Brier, NLL)"]
    Cal["Calibration Diagnostics (Whitened TARP ECP, Adaptive Equal-Mass ECE, L-C2ST)"]
    PhysM["Independent Physical Metrics (Tip RMSE mm, Contact F1, Complementarity, Face Acc, Entropy H)"]
    NegC["Negative Controls (NC1 Shuffle, NC2 Prior-Only, NC3 0dB Paradox, NC4 Audio-Swap, NC5 Static-Frame, NC6 Sharp-Glyphs)"]
    Boot["Cluster / Seed Bootstrap 95% CIs + Paired Permutation Tests"]
    Gate["gate_check.py (Automated G0, G1, G2-KillRL, G3-GibbsCollapse Verdict)"]

    Pred --> Proper
    Pred --> Cal
    Pred --> PhysM
    Truth --> Proper
    Truth --> Cal
    Truth --> PhysM
    Truth --> NegC
    Pred --> NegC
    Proper --> Boot
    Cal --> Boot
    PhysM --> Boot
    NegC --> Gate
    Boot --> Gate
```

---

## Level 4 — Code Structure & Data-Contract Class Diagram

```mermaid
classDiagram
    class TrackADatasetShard {
        +float32[N, T, 4] obs_vision_dual_kp
        +float32[N, T, 4] obs_audio_feats
        +float32[N, T, 6] z_true_state
        +uint8[N, T] contact_mask
        +int32[N] glyph_id
        +float32[N] snr_db
        +str split_name
        +str physics_engine_tag
    }

    class TrackBDatasetShard {
        +float32[N, K, 3] obs_impacts
        +float32[N, 9] obs_release_noisy
        +float32[N, 13] z_true_state_6d
        +int64[N] face_true
        +int32[N] bounce_count
        +int32[N] bounce_regime
        +str solver_tag
    }

    class FlowPolicy {
        +nn.Module encoder
        +nn.Module velocity_net
        +forward(x_t, t, cond) Tensor
        +sample_heun_ode(cond, n_samples, nfe=20) Tensor
        +rollout_bounded_sde(cond, G, K=10, sigma0=0.35) TrajectoryBatch
        +exact_step_kl(traj, ref_policy, beta_vec) Tensor
    }

    class PhysicsVerifier {
        <<interface>>
        +score_differentiable(z_hat, obs) dict
        +score_reward(z_hat, obs) Tensor
    }

    class TrackAVerifier {
        +dual_keypoint_loss(z_hat, obs_vis) Tensor
        +fischer_burmeister_loss(z_height, force) Tensor
        +curvature_masked_jerk(xy, contact) Tensor
        +ir_invariant_acoustic_loss(z_height, force, vel, obs_aud) Tensor
    }

    class TrackBVerifier {
        +surrogate_rollout_likelihood(z_hat, obs_impacts) Tensor
        +predict_face_distribution(z_samples) Tensor
    }

    class GateReport {
        +bool g0_physics_sanity
        +bool g1_track_a_identifiability
        +bool g2_flow_grpo_beats_b2_and_b3
        +bool g3_untempered_grpo_gibbs_collapse
        +dict metrics_with_ci
        +dict negative_controls
        +dict hardware_telemetry
    }

    PhysicsVerifier <|-- TrackAVerifier
    PhysicsVerifier <|-- TrackBVerifier
    FlowPolicy ..> PhysicsVerifier : evaluated by (B2, B3, B5)
    TrackADatasetShard ..> FlowPolicy : feeds Track A
    TrackBDatasetShard ..> FlowPolicy : feeds Track B
    FlowPolicy ..> GateReport : audited into
```

---

## Storage & Provenance Contract

| Path | Ownership | Policy |
| --- | --- | --- |
| `/home/ngocnt/experiments/2026-12-26_physcal-flow/vibe-coding-projects/physcal-flow/` | Git repo (`exp/physcal-flow`) | Source code, C4/plan docs, YAML configs, unit tests, compact manifests & summary JSON/MD (`< 25 MB` total). **Zero** checkpoints, datasets, or media binaries. |
| `/data/ngocnt/physcal-flow/` | Data volume (`952 GB` free) | `venv/`, `datasets/`, `checkpoints/`, `runs/`, `cache/{warp_kernels,xdg,tmp}`, `logs/`, `manifests/`. |
| `/data/shared/var/cache/{uv,huggingface,torch}` | Shared read/write cache | Reused via `ops/env_guard.sh` so `/home` never fills. |
