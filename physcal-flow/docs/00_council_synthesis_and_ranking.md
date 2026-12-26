# Multi-Agent Council Synthesis & Adversarial Proposal Ranking

> **Purpose:** Document the complete 2-round, 5-agent adversarial review of the three seed documents in `/home/ngocnt/experiments/research/dice/`, exposing scientific defects, resolving round-1 conflicts, and locking the hardened ranked portfolio (**`PhysCal-Flow`**) ready for audit by **Claude 5.6 Opus (Max)** and **GPT-6.3 Astra (Ultra)**.

## 1. Audited Seed Sources

| Source | Path / Reference | Core Idea Proposed |
| --- | --- | --- |
| **Doc 1 (PINN+RL Data Synthesis)** | `/home/ngocnt/experiments/research/dice/PINN + RL để sinh dữ liệu kiến trúc, flow và các ý tưởng.md` | Generic smooth-PDE Mode A/B synthetic data blueprint inspired by π-Fold (15 candidate ideas, `B0–B4` baseline ladder, explicit Section 9 warning against PINNs for collisions/chaos). |
| **Doc 2 (Physical Side-Channel Proposal)** | `/home/ngocnt/experiments/research/dice/π-Fold Kênh Kề Vật Lý.docx` | `PhysFlow-GRPO` transferring π-Fold + Flow-GRPO + GRPO-Guard + Decoupled KL + ContactNets/DiffMJX + MuJoCo Warp + SVPG-ADR to Inkless Handwriting (*The Unwritten Benchmark*) + Chaotic Dice-in-Cup, plus 2 custom 240 FPS global-shutter IRB lab rigs. |
| **Doc 3 (π-Fold Reference Paper)** | `arXiv:2612.11813v2` (*Plausible Biomolecular Structure Prediction via Physics-informed RL*) | Online GRPO on frozen-trunk diffusion (`Protenix Mini 130M`, 16× H100 × 4 days) with non-differentiable Rosetta + Vina + UFF strain rewards and 200× Decoupled KL (`β_structure=2e-3`, `β_ligand=1e-5`). |

---

## 2. Council Architecture (2 Rounds, 5 Adversarial Roles)

```mermaid
flowchart LR
    S["Seed Docs (Doc 1, Doc 2, Doc 3)"] --> R1A["Physics & Identifiability Auditor"]
    S --> R1B["ML/RL & Flow Methodology Critic"]
    S --> R1C["Systems & Slurm Feasibility Engineer"]
    S --> R1D["Impact & Portfolio Strategy Ranker"]
    R1A --> R2["Round 2: Dual Red-Team Panel (Simulated Opus 5.6 Max + Astra 6.3 Ultra)"]
    R1B --> R2
    R1C --> R2
    R1D --> R2
    R2 --> F["Binding Spec: PhysCal-Flow (Tiers 1-4 + Kill Gates G0-G4)"]
```

---

## 3. Forensic Defects Uncovered in the Seed Documents

Every defect below was independently audited and verified before designing `PhysCal-Flow`. Leaving any of these unfixed would trigger immediate rejection under scientific audit.

### 3.1 Fatal Physics & Mechanics Defects
1. **Passive ContactNets LCP Applied to a Hand-Actuated Pen (Doc 2, Sec. 2.1 & 4.2):**
   - ContactNets enforces *passive* impulse balance $M(v^+ - v^-) = h f_{\text{grav}} + J_n^\top\lambda_n + J_t^\top\lambda_t$. A human-held pen experiences an **unobserved 6-DoF hand wrench** $\tau_{\text{hand}}(t) \sim 0.5\text{–}5\text{ N}$ ($5\times\text{–}50\times$ pen inertia), rendering passive LCP momentum balance completely underdetermined.
   - Worse, Doc 2's handwriting latent state $\mathbf{x}_0$ only contains 2D nib $(x_\tau, y_\tau)$ and omits tip height $z_\tau \ge 0$, so signed distance $\phi$ does not even exist.
   - Inside an opaque dice cup, the 16 mm die's 6-DoF trajectory cannot be AprilTag-tracked to train ContactNets. Also verified live: `https://github.com/DAIRLab/contactnets` returns HTTP 404.
2. **Monocular 3D Occluder Dynamic-Slant Error (Doc 2, Sec. 3.2 & 4.1):**
   - A physical barrier fixes occluder **height** $H_{\text{occ}}$, not hidden rod length $L_{\text{hid}}$. Because $L_{\text{hid}}(t) = H_{\text{occ}} / \sin\alpha(t)$, a realistic $\Delta\alpha = 5^\circ$ wrist-slant shift ($55^\circ \to 60^\circ$) at $H_{\text{occ}} = 100\text{ mm}$ shifts $L_{\text{hid}}$ by **6.61 mm** and lateral offset by **12.28 mm** ($10\times\text{–}19\times$ Doc 2's claimed `0.64 mm` error). Freezing $\ell_{\text{lever}}$ and $\theta_{\text{slant}}$ as static scalars breaks 3D physics.
3. **Broken Global 2/3 Power-Law Log Penalty (Doc 2, Sec. 4.2):**
   - Penalizing $\|\log v_\tau - (\log K - \frac{1}{3}\log(\kappa_\tau + \varepsilon))\|_2^2$ globally explodes to $-\infty$ at stroke stops ($v_\tau \to 0$) and sharp print corners (`L, T, V, Z, E`), rounding letters into ellipses, while ignoring per-stroke isochrony gain changes $K_s$.
4. **Acoustic Bilinear Ambiguity & Missing Cues (Doc 2, Sec. 2.2 & 4.2):**
   - $A_{\text{scrape}} \propto \sqrt{v F_n} \ast h_{\text{IR}}$ is invariant under $(v, F_n) \mapsto (2v, F_n/2)$ and omits velocity-warped paper-grain frequency modulation ($f_c \approx v/\lambda_{\text{grain}}$) and pen-down vertical impact thumps ($\propto |\dot{z}_{\text{down}}|$).
5. **MuJoCo Warp Non-Determinism vs. Die Size (Doc 2, Sec. 2.2):**
   - Doc 2 itself cites `arXiv:2607.13059` reporting `4.230 ± 0.740 cm` run-to-run drift on GPU (vs. `0.00 cm` in deterministic solvers) and `11.2%–16.6%` deep penetration at `dt=2ms`. For a `1.6 cm` die, `4.23 cm` drift is $2.64\times$ the die diameter; pinning a git commit prevents version drift, not GPU atomic race conditions.

### 3.2 Fatal ML, RL & Statistical Methodology Defects
6. **Differentiability Collapse on Track A (Handwriting):**
   - All five handwriting rewards in Doc 2 Sec. 4.2 are smooth and analytically differentiable in PyTorch. Using zeroth-order Flow-GRPO (and 3D MuJoCo Warp in the inner loop) without beating **Direct Differentiable Physics Fine-Tuning (`B3`)** and **Compute-Matched Rejection-SFT (`B2`)** is mathematically unjustified.
7. **Anti-Bayesian Gibbs Likelihood Double-Counting & Noise Amplification:**
   - Pretraining FMPE learns $\pi_{\text{ref}}(z \mid y) \approx p(z \mid y) \propto p(z) p(y \mid z)$. Applying KL-regularized Flow-GRPO with data-fidelity reward $R(z,y)$ yields $\pi^*(z \mid y) \propto p(z) p(y \mid z) \exp(R(z,y)/\beta)$. At $\beta \in [10^{-5}, 2\times 10^{-3}]$, the inverse temperature $1/\beta \in [500, 10^5]$ **double-counts the likelihood**, collapsing the posterior into an overconfident delta spike and destroying TARP/Brier/ECE calibration.
   - Simultaneously, unclipped GRPO group $z$-scoring $A_i = (R_i - \mu_R)/(\sigma_R + 10^{-6})$ amplifies pure noise into $O(1)$ policy gradients whenever trajectories are physically indistinguishable (high-bounce chaos).
8. **ODE-to-SDE Singularity, $\Delta t^2$ Scaling Bug & Non-Euclidean Flow Targets:**
   - $\sigma_t = a\sqrt{t/(1-t)}$ has singularities at boundaries; mixing $1/\Delta t$ surrogate weights with unscaled KL creates an unintended $\Delta t^2$ scaling distortion.
   - Placing unit quaternions $q_0 \in S^3$, binary pen flags $c_\tau \in \{0,1\}$, positive forces $f_\tau \ge 0$, and redundant impact impulses into one isotropic Euclidean Gaussian SDE violates manifold constraints.
9. **Forensic Audit of π-Fold's Own Evidence (Doc 3 Tables 3, 8, 9, 11):**
   - In Table 8 (8k steps RL vs. Rosetta-relaxed SFT), SFT accounts for **85.7%** of the MolProbity gain (`1.67 → 1.43`, RL `→ 1.39`), with **overlapping 95% CIs on Clashscore** (`[8.12, 9.23]` vs. `[7.05, 8.78]`) and identical rotamer outliers (`0.07` vs. `0.07`).
   - In Table 11, evaluating π-Fold with its own training Euler–Maruyama SDE gives `1.50 / 8.97` — **worse than SFT** until swapped to the AF3 sampler. All our baselines MUST enforce **Test-Sampler Parity** (identical deterministic Heun-ODE `NFE=20`).
   - In Table 9, `Boltz2x` vs. `π-Fold` confounds different base models, cutoffs, and potentials.
10. **Doc 1 Mode A Self-Defeating Reward & Shock Breakdown:**
    - Rewarding an input generator $G_\phi(\theta)$ with low PINN residual $R_{\text{phys}}(\theta)$ favors flat/easy/low-frequency $\theta$ where the surrogate is lazy, directly opposing $R_{\text{task}}$. Even Burgers 1D develops finite-time shocks where strong-form PINN residuals fail entropy conditions.

### 3.3 Real-World Systems & Hardware Feasibility Defects (`gpu-a240`)
11. **Hardware/IRB Phase-1 Deadlock:** Doc 2 gates Weeks 1–3 on IRB approval + 3× NiNOX 240c global-shutter cameras + Wacom/Neo Smartpen + sub-ms LED–audio hardware sync + 20–30 subjects + 360 real dice shakes. No such lab rig exists on hand; blocking Phase 0–1 on it freezes science for months.
12. **40 GB A100 / 10 GB MIG / Disk Reality:** `gpu-a240` has **A100-PCIE-40GB** (no 80 GB HBM2e, no RT cores for OptiX), with `a100_2g.10gb` (10 GB) immediately available and `/home` at **93% capacity**. Doc 2's 32k-env MuJoCo Warp (42 GB), `Qwen3-Omni-30B-A3B` (50.1 GB), and co-resident 9.4–9.9 GiB RL configs OOM on 40 GB or 10 GB MIG. All heavy caches (`WARP_CACHE_PATH`, `UV_CACHE_DIR`, `HF_HOME`, `TORCH_HOME`, `TMPDIR`), venvs, datasets, and checkpoints MUST reside under `/data/ngocnt/physcal-flow/`.

---

## 4. Round 2 Adjudication of Round 1 Disagreements

| Conflict from Round 1 | Round 2 Adversarial Verdict (Opus 5.6 Max × Astra 6.3 Ultra) |
| --- | --- |
| Impact Ranker scored RL-first `VeriPhys-Flow` at `8.94` (Tier 1), while ML/Physics Critics proved Track A is differentiable & Track B suffers Gibbs collapse. | **OVERTURNED.** Downgraded RL-precommitted `VeriPhys-Flow` to `6.85` (Tier 4 Replaced). Replaced with method-neutral, falsifiable **`PhysCal-Flow`** (`8.45`, Tier 1), which directly tests `B0–B5` under kill-gate `G2` and turns Gibbs double-counting into an explicit theoretical & empirical discovery (`G3`). |
| Impact Ranker put Track B (Chaotic Dice) in Tier 3 (`7.36`), below `SVPG-ADR` (`6.91`, Tier 2) and Multi-Fidelity Flywheel (`7.49`, Tier 2). | **REVERSED.** Elevated Track B (`DiceChaos` Cross-Solver Impact SBI) to **Tier 1B Co-Core (`8.05`)** because it is essential to demonstrate the Verification-vs-Calibration phase transition and is 100% auditable today via 3-solver cross-physics checks. Demoted `SVPG-ADR` to **Tier 3 (`5.85`)** and downgraded Multi-Fidelity SysID to **Tier 2 Phase-2 Gated (`6.65`)**. |
| Systems Engineer proposed MuJoCo in Track A + Track B; Physics & ML Critics proved MuJoCo is unnecessary overhead in Track A's inner loop. | **RESOLVED.** Track A uses exact, deterministic 3D dynamic-slant rigid-rod + acoustic physics with a **3-Way Physics Firewall** (`Sim-Train != V_phys != Sim-Test-OOM`). Track B uses genuine rigid-body multi-bounce physics across **3 distinct solvers** (GPU/surrogate FP32, `mujoco` CPU FP64 RK4, and an independent FP64 Event-Driven Rigid-Body Impulse Solver). |

---

## 5. Final Hardened Ranked Portfolio (Rubric & Tiers)

**Rubric Weights:** Scientific Impact (`25%`) · Real-World Feasibility on `1×A100-40GB` Zero-Lab-First (`25%`) · Novelty & Creativity (`20%`) · Practical/Downstream Benefit (`15%`) · Audit Resilience vs. Opus 5.6 & Astra 6.3 (`15%`).  
*(Pre-pilot honest score ceiling: `8.55` until real empirical gates pass.)*

| Rank | Tier | Proposal / Component | R1 Score | **Final Score** | Decision | Rationale / Demotion & Rejection Reason |
| :---: | :---: | --- | :---: | :---: | :---: | --- |
| **1** | **Tier 1 (Execute Now)** | **`PhysCal-Flow`** — Unified 2-Regime Physics-Bottleneck Flow Matching & Verification–Calibration Study (Track A Dynamic-Slant Contact-Gated + Track B Cross-Solver Chaotic Impact + Causal Ladder `B0–B5` + Gibbs Collapse Theorem) | *(New)* | **8.45** | **ADOPT NOW (Phase 0)** | Win-win falsifiable thesis; zero inverse crime (3-Way Firewall + 3-Solver Cross-Physics); zero hardware blocker; fits `<7.5 GB` on `a100_2g.10gb` today. |
| **2** | **Tier 1B (Co-Core)** | **Track B (`DiceChaos` Calibrated Chaotic Impact SBI & 3-Solver Lyapunov Audit)** | 7.36 *(T3)* | **8.05** | **ELEVATED to Co-Core** | Cleanly isolates the Lyapunov chaos boundary and empirically exposes Anti-Bayesian Gibbs collapse of untempered Flow-GRPO across independent solvers. |
| **3** | **Tier 1B (Co-Core / Fallback)** | **Track A (`PhysInk-Cal` Dynamic-Slant Acousto-Kinematic Inference + Public *The Unwritten* Anchor)** | 8.06 | **7.95** | **Co-Core / Standalone Fallback** | Solves monocular slant ambiguity via dual-keypoint + acoustic coupling; bridges directly to public `RiRi-y/unwritten-benchmark` (309 Live + 10,491 Spliced) + `PenReader`. |
| **4** | **Tier 2 (Phase-2 Gated)** | **Physical Defense & Privacy Countermeasure Audit (`P6`)** (occluder height/angle, friction-band acoustic masking, damping mat) | 7.60 | **7.25** | **Gated on G1 + G4** | High practical security payoff *only* after inverse recovery generalizes out-of-physics and onto real public video. |
| **5** | **Tier 2 (Phase-2 Gated)** | **Multi-Fidelity Offline SysID & Solver-Audited Data Flywheel (`P4`)** | 7.49 | **6.65** | **Downgraded; Gated on G4** | Fitting 10+ simulator parameters to 309 clips is underdetermined before proving single-pass invariant generalization first. |
| **6** | **Tier 2 (Phase-3 Gated)** | **VLM Multimodal Baseline (`Qwen2.5-Omni-7B` Thinker NF4 QLoRA)** | *(emb.)* | **6.30** | **Deferred to 40 GB `a100`** | OOM on 10 GB MIG; defer to Phase 3 whole-A100 real-video benchmark comparison. |
| **7** | **Tier 3 (Auxiliary Only)** | **`SVPG-ADR` Active Synthetic Curriculum (`P5` / Mode A)** | 6.91 *(T2)* | **5.85** | **DEMOTED to Tier 3** | **Demoted:** Unjustified extra RL loop & discriminator-hacking/leakage risk before Sobol/Stratified DR shows saturation. |
| **8** | **Tier 4 (Demoted / Replaced)** | **RL-Precommitted `VeriPhys-Flow` (`P1` old framing)** | 8.94 | **6.85** | **REPLACED by #1** | **Replaced:** Over-claims Flow-GRPO superiority despite Track A Differentiability Collapse and Track B Gibbs Double-Counting. |
| **9** | **Tier 4 (Deferred / Out of Scope)** | **`P7-Full` 30-Writer IRB + 3× NiNOX 240c Global-Shutter Rig** | 5.77 | **5.10** | **REJECTED for Phase 0–2** | **Demoted:** Unfeasible multi-month hardware/IRB bottleneck; optional lean commodity cohort (`P7-Lean`) considered strictly post-Gate G4. |
| **10** | **Tier 4 (Rejected)** | **`P10` Toy-PDE Pure PINN+RL (Heat/Burgers) & RL Collocation/Weights** | 4.28 | **3.90** | **REJECTED** | **Rejected:** Finite-time shocks break strong-form PINNs; low-residual reward selects trivial $\theta$; batched FD/spectral solvers dominate. |
| **11** | **Tier 4 (Rejected)** | **`P9` Literal Unedited Doc 2 10-Component Monolith + `Qwen3-Omni-30B`** | 4.05 | **3.20** | **REJECTED** | **Rejected:** Bundles 5 physics/math bugs + dead `DAIRLab/contactnets` URL + guaranteed OOM on A100-40GB + impossible attribution. |
| **12** | **Tier 4 (Rejected)** | **`P8` Biomolecular π-Fold Clone / `P11` Pure PINN-BPTT Impacts / `P12` Beat-Chaos Dice Predictor** | 3.55 / 2.37 / 1.72 | **3.10 / 2.10 / 1.40** | **REJECTED** | **Rejected:** Compute-uncompetitive (`P8`: 1,536 H100-hrs), gradient-exploding (`P11`), and physically impossible past the Lyapunov horizon (`P12`). |

---

## 6. Traceability Matrix (Source Ideas → Final Disposition)

- **Doc 3 (π-Fold) & Doc 1 Ideas 1–5:** Frozen conditioning trunk, Decoupled KL, composite normalized anti-hacking verifiers, real-data anchoring, SDE-train/ODE-eval → **Adopted into Tier 1 (`PhysCal-Flow`), strictly gated via `G2` & `G3` with Test-Sampler Parity.**
- **Doc 1 Ideas 7 & 14:** Direct differentiable reward gradient (`B3`) and inference-time Best-of-N (`B1`) → **Promoted to mandatory Tier 1 baselines (`B0–B5` causal ladder).**
- **Doc 1 Idea 15:** Hard physical bounds by reparameterization/projection → **Adopted into Tier 1 (softplus $z_\tau, f_\tau \ge 0$, 6D Gram-Schmidt $SO(3)$).**
- **Doc 1 Ideas 6, 8, 9:** PINN twin for toy PDEs, RL collocation/loss weighting → **Rejected (Tier 4 `P10`).**
- **Doc 2 Core:** Paradoxical Fusion puzzle, linear vs. Lyapunov identifiability, TARP/ECE/Brier calibration, *The Unwritten Benchmark* → **Adopted into Tier 1 (`PhysCal-Flow`), with physics defects repaired (dual-keypoint dynamic slant, Fischer-Burmeister complementarity, curvature-masked smoothness, velocity-warped acoustics, 3-solver cross-physics).**
- **Doc 2 Bloat / Bugs:** Passive ContactNets on hand-held pen, MuJoCo in Track A loop, global 2/3-law penalty, raw quaternions in Euclidean flow, Phase-1 30-writer NiNOX IRB rig, `Qwen3-Omni-30B`, Day-1 SVPG-ADR → **Cut / Demoted (Tiers 3–4).**
