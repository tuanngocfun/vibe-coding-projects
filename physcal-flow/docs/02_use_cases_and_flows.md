# Use Cases & Operational Execution Flows

This document defines the concrete user/researcher use cases (`UC1–UC7`) and end-to-end operational flows ensuring coherence and cohesion across data synthesis, training, verification, Slurm orchestration, and adversarial auditing.

---

## 1. Actor & Use-Case Catalog

| ID | Actor | Use Case | Trigger / Input | Verified Output & Success Contract |
| --- | --- | --- | --- | --- |
| **UC1** | Researcher / Slurm Worker | **Preflight Environment & Safety Guard** | Any job launch (`ops/env_guard.sh` + `ops/preflight_audit.py`) | Verifies `/home >= 20 GB` free, redirects all caches to `/data/ngocnt/physcal-flow/cache`, probes live CUDA/MIG/`mujoco`/`mujoco-warp`, emits `manifests/env_manifest.json` + `requirements-lock.txt`. |
| **UC2** | Computational Physicist | **Run Physics & Chaos Identifiability Probes** | `probe_slant_a.py` & `probe_lyapunov_b.py` | Empirically quantifies (a) static-lever vs. dynamic-slant 3D error (`>5 mm` at `Δα=5°`), and (b) 3-solver determinism drift, Lyapunov rate $\hat{\lambda}$, and face-flip curve across bounces `1..6+`. |
| **UC3** | Data Synthesis Engineer | **Generate Cross-Physics Audited Datasets** | `build_datasets_v0.py` | Synthesizes `physink_v0` (`Sim-Train`, `val_id`, `Sim-Test-OOM`) and `dicechaos_v0` (`Surrogate`, `val_id`, `MuJoCo-FP64-RK4`, `Event-Driven-FP64`) into `/data/ngocnt/physcal-flow/datasets/` with SHA-256 manifests and zero-leakage split assertions. |
| **UC4** | ML Researcher | **Run Causal Post-Training Ladder (`B0–B5`)** | `run_exp1_track_a.py` & `run_exp2_track_b.py` on `a100_2g.10gb` | Trains & evaluates matched-budget baselines (`B0-FMPE`, `B1-*`, `B2-RejSFT`, `B3-DiffPhys`, `B4-EnergyCal`, `B5-GRPO-untemp`, `B5-GRPO-temp`) under identical Heun-ODE `NFE=20` test sampling, logging peak VRAM and sec/step. |
| **UC5** | Calibration & QA Auditor | **Execute Calibration Audit & Negative Controls (`NC1–NC6`)** | `eval/gate_check.py` + `pytest` | Computes Energy Score, Brier, NLL, TARP, Adaptive ECE, L-C2ST, Trajectory RMSE, Contact F1, cluster-bootstrap CIs, and `NC1–NC6`; enforces static 3-Way Physics Firewall import lint. |
| **UC6** | Principal Investigator / External Auditor (Opus 5.6 / Astra 6.3) | **Evaluate Falsifiable Kill-Gates (`G0–G4`)** | `runs/phase0/phase0_summary.json` | Automatically decides PASS / FAIL / KILL-RL (`G2`) / CONFIRM-GIBBS-COLLAPSE (`G3`) with zero cherry-picking; produces audit-ready scoreboard & report. |
| **UC7** | Phase-1/2 Researcher | **Bridge to Real Public Benchmark & Physical Defenses** | Post-`G1` pass on `RiRi-y/unwritten-benchmark` | Runs Track A inference on 309 Live Continuous + 10,491 Spliced real clips vs. `PenReader`, and sweeps physical countermeasures (occluder height, acoustic masking SNR). |

---

## 2. End-to-End Operational Flows

### 2.1 Master Research Execution & Kill-Gate Flow

```mermaid
flowchart TD
    Start["UC1: env_guard.sh + Live MIG/Package Preflight"] --> Probe["UC2: Physics Probes (Slant A + 3-Solver Lyapunov B)"]
    Probe --> G0{"Gate G0: Physics Sanity & Determinism OK?"}
    G0 -- "Fail" --> FixSim["Stop: Fix Solver/Geometry Before Synthesis"]
    G0 -- "Pass" --> Synth["UC3: Cross-Physics Dataset Synthesis + SHA-256 Manifests"]
    Synth --> Exp1["UC4-A: Exp 1 Track A (B0-B5 + NC1-NC3, 3-Seed Phase-0 Pilot)"]
    Synth --> Exp2["UC4-B: Exp 2 Track B (3-Solver Cross-Physics, 5-Seed Pilot)"]
    Exp1 --> Audit["UC5: Calibration, Negative Controls & Firewall Tests"]
    Exp2 --> Audit
    Audit --> G1{"Gate G1: B0-PhysFMPE Beats Unimodal & Survives 0 dB?"}
    G1 -- "Fail" --> FixRep["Stop RL: Repair Dual-Keypoint / Acoustic Representation"]
    G1 -- "Pass" --> G2{"Gate G2: Does B5-FlowGRPO Beat BOTH B2-RejSFT & B3-DiffPhys?"}
    G2 -- "Yes" --> KeepRL["Retain Flow-GRPO for Phase-1 5-Seed Scale-Up"]
    G2 -- "No" --> KillRL["KILL/DEMOTE Flow-GRPO on Smooth Track A; Publish Honest Winner + Negative RL Finding"]
    Audit --> G3{"Gate G3: Does Untempered GRPO Collapse Calibration vs B0/B4 on Track B?"}
    G3 -- "Yes" --> ConfirmGibbs["Empirical Confirmation of Gibbs Double-Counting Theorem"]
    G3 -- "No" --> InspectB["Inspect Verifier Variance & Cross-Solver Gap"]
    KeepRL --> Phase1["Phase 1: 5-Seed Scale-Up + Real Public unwritten-benchmark (Gate G4)"]
    KillRL --> Phase1
    ConfirmGibbs --> Phase1
```

### 2.2 3-Way Anti-Inverse-Crime Firewall & Synthesis Flow (`UC3`)

```mermaid
flowchart LR
    subgraph TrainWorld["Training World (Accessible to Models)"]
        ST["Sim-Train Generator (Pinhole, Mild Slant, Simple Scratch / S1 Surrogate)"]
        DS_TR["/data/.../datasets/*/train + val_id"]
        VP["V_phys Invariant Verifier (Fischer-Burmeister, Dual-Keypoint, Envelope/Onset)"]
        MOD["Models (B0-B5) + Heun-ODE NFE=20"]
        ST --> DS_TR --> MOD
        VP --> MOD
    end

    FW["STATIC IMPORT FIREWALL (pytest enforced)"]

    subgraph OracleWorld["Held-Out Oracle World (Strictly Firewalled)"]
        SO_A["Sim-Test-OOM Track A (Dynamic Slant +-12 deg, Rolling Shutter, FM Grain, Impact Thumps, Unseen RIR, Sharp Glyphs)"]
        SO_B1["S2: MuJoCo CPU FP64 RK4 (dt=0.5ms)"]
        SO_B2["S3: Independent FP64 Event-Driven Impulse Solver"]
        DS_TE["/data/.../datasets/*/test_oom, test_fp64, test_event"]
        SO_A --> DS_TE
        SO_B1 --> DS_TE
        SO_B2 --> DS_TE
    end

    MOD -. "Evaluation Only (Frozen Weights)" .-> EV["eval/ Calibration & Negative Controls (NC1-NC6)"]
    DS_TE --> EV
    TrainWorld --- FW --- OracleWorld
```

### 2.3 Causal Post-Training & Test-Sampler Parity Sequence (`UC4`)

```mermaid
sequenceDiagram
    participant Data as Dataset Shard (/data)
    participant FMPE as B0-FMPE Pretrainer
    participant Ver as V_phys Verifier
    participant Post as Post-Trainer (B2 / B3 / B4 / B5)
    participant Eval as Frozen Heun-ODE (NFE=20) & Auditor

    Data->>FMPE: Load Sim-Train (train, val_id)
    FMPE->>FMPE: Optimize OT Flow Matching Loss (t in [0,1])
    FMPE-->>Post: Freeze pi_ref Checkpoint
    par Compute-Matched Branches
        Post->>Ver: B2 Rejection-SFT (Sample G candidates, filter top-k, SFT)
        Post->>Ver: B3 Direct Diff-Physics (Backprop gradient through smooth V_phys)
        Post->>Data: B4 EnergyCal (Proper Continuous Energy Score fine-tuning)
        Post->>Ver: B5 Flow-GRPO (Bounded SDE [0.05,0.95], Clipped Advantage, Exact O(dt) KL)
    end
    Post-->>Eval: Export All Checkpoints (B0, B1, B2, B3, B4, B5)
    Data->>Eval: Load Firewalled Held-Out Oracles (test_oom, test_fp64, test_event)
    Eval->>Eval: Run Identical Deterministic Heun-ODE (NFE=20) + NC1-NC6
    Eval-->>Eval: Emit phase0_summary.json + Automated Gate Verdict (G0-G3)
```

### 2.4 Slurm Job & Storage Protection Flow (`UC1`)

```mermaid
flowchart TD
    Submit["sbatch slurm/phase0_pilot_10g.sh (gres=gpu:a100_2g.10gb:1, mem=16G)"] --> Guard["source ops/env_guard.sh"]
    Guard --> DiskCheck{"/home free >= 20 GB AND paths inside /data?"}
    DiskCheck -- "No" --> Abort["EXIT 1 Immediately (Protect Shared Node)"]
    DiskCheck -- "Yes" --> Export["Export WARP_CACHE_PATH, UV_CACHE_DIR, HF_HOME, TORCH_HOME, TMPDIR -> /data"]
    Export --> MIG["Probe MIG Slice + CUDA + MuJoCo + Warp (Auto-Fallback if MIG/Warp Quirk)"]
    MIG --> Run["Run Stage -> Write Heavy Outputs to /data/ngocnt/physcal-flow/"]
    Run --> ExportSummary["Copy Compact JSON/CSV/MD Summaries (<2 MB) to Repo results/ & manifests/"]
    ExportSummary --> Seff["Verify squeue Empty + Record seff Telemetry"]
```
