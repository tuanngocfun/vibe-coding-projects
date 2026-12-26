# General Plan: Vision, Scientific Positioning & Claim Boundaries

## 1. Core Scientific Vision

Frontier multimodal models fail dramatically on hidden physical processes (*The Unwritten Benchmark*, CVPR 2026: all MLLMs `< 10.1%` OLA and suffer **Paradoxical Multimodal Fusion**, where adding audio degrades video accuracy) while simultaneously inviting hype when viral agent demos claim to infer chaotic outcomes (dice under a cup) beyond physical predictability limits. Meanwhile, physics-informed RL for generative models (**π-Fold**, `arXiv:2612.11813v2`) has sparked interest in combining Flow Matching / Diffusion with black-box physics verifiers — yet naïve transfer to inverse physics exposes two deep scientific failure modes:

1. **Differentiability Collapse:** When the inverse verifier is smooth and differentiable (piecewise-smooth contact kinematics & acoustics), zeroth-order policy gradient RL (`Flow-GRPO`) must justify its variance and compute overhead against direct differentiable physics backprop (`B3`) and compute-matched filtered SFT (`B2`).
2. **Anti-Bayesian Gibbs Double-Counting:** When a flow model is pretrained as a Simulation-Based Inference posterior (`FMPE`, $\pi_{\text{ref}}(z\mid y) \approx p(z\mid y)$), applying KL-regularized RL with observation-consistency reward $R(z, y)$ at small $\beta$ yields $\pi^*(z\mid y) \propto p(z)\,p(y\mid z)^{1 + 1/\beta}$, collapsing calibrated uncertainty into an overconfident MAP spike — disastrous past the **Lyapunov chaos horizon** under cross-solver mismatch.

**`PhysCal-Flow`** unites these insights into a single, falsifiable, method-neutral research program:

> **Core Falsifiable Thesis:** *Encoding multimodal observations into a shared, manifold-safe physical latent bottleneck via Conditional Flow Matching (`FMPE`) resolves Paradoxical Multimodal Fusion in linearly identifiable contact regimes (`Regime I: PhysInk`), whereas naive physics-verifier RL (`Flow-GRPO`) exhibits a sharp **Verification–Calibration Trade-Off**: (a) on smooth inverse verifiers, direct differentiable physics (`B3`) and rejection-SFT (`B2`) tightly bound or beat zeroth-order RL (`Gate G2`); and (b) across the Lyapunov chaos horizon (`Regime II: DiceChaos`), untempered verifier RL (`β << 1`) catastrophically breaks cross-solver Bayesian calibration (Brier, NLL, Energy Score, Adaptive ECE, L-C2ST) relative to pure FMPE and proper-scoring-rule Energy training (`Gate G3`).*

---

## 2. Why This Framing Is High-Impact, Creative & Audit-Proof

1. **Win-Win Scientific Outcome (Zero Advocacy Bias):** Unlike proposals that collapse if RL fails to beat SFT, `PhysCal-Flow` is structured so *either* outcome of Gate `G2` advances the field:
   - If `B5-FlowGRPO` beats both `B2` and `B3` on cross-physics OOM generalization without breaking calibration, we establish clean conditions where amortized RL outperforms differentiable guidance.
   - If `B3` or `B2` matches/beats `B5` on smooth Track A while `B5-untemp` collapses calibration on chaotic Track B (`G3`), we deliver a landmark methodological caution against blindly porting π-Fold-style RL to calibrated inverse physics — backed by both proof and cross-solver evidence.
2. **Unifies Two Viral Physical Benchmarks Under One Law:** Connects *linear geometric error amplification* (3D dynamic-slant lever + acoustic contact breaking degeneracy) with *exponential Lyapunov divergence* (multi-bounce rigid-body chaos) under one coherent mathematical framework.
3. **Zero-Hardware-First Execution:** Eliminates the multi-month IRB / global-shutter lab deadlock by combining (a) a statically firewalled 3-Way Cross-Physics OOM benchmark (Track A), (b) an independent 3-Solver Cross-Physics Chaos benchmark (Track B), and (c) real public audio-video evaluation on HuggingFace `RiRi-y/unwritten-benchmark` + `PenReader` in Phase 1.

---

## 3. Honest Claim Boundaries (Zero-Hardware-First)

| What We **CAN** Claim Honestly After Phase 0–1 | What We **CANNOT** Claim Without Dedicated Real-Lab Capture |
| --- | --- |
| Exact empirical verification of 3D dynamic-slant error vs. dual-keypoint + acoustic observability (`Probe A`) and 3-solver cross-physics Lyapunov divergence (`Probe B`). | Sub-millimeter real-world pen-tip RMSE against Wacom/Neo Smartpen hardware ground truth (requires real stylus capture). |
| Non-circular cross-physics generalization (`Sim-Train → Sim-Test-OOM`) and cross-solver calibration (`S1 → MuJoCo FP64 RK4 & Event-Driven FP64`) with automated `NC1–NC6` negative controls. | 20–30 unseen human writer / multi-room Sim-to-Real transfer (`The Unwritten Benchmark` contains 3 writers). |
| Resolution of Paradoxical Fusion on real dry-pen video/audio (`RiRi-y/unwritten-benchmark`, reporting 309 Live Continuous separately from 10,491 Spliced clips) in Phase 1. | Real-world physical dice-in-cup accuracy or pre-registered physical dice statistical power ($N = 148\text{–}336$ real shakes). |
| Proof + empirical demonstration of the Anti-Bayesian Gibbs Likelihood Double-Counting collapse and the Verification–Calibration Pareto frontier across `B0–B5`. | Empirically verified physical privacy defenses on real tables/microphones (simulation-derived bounds only until hardware tests run). |

---

## 4. Dual-Use Ethics & Venue Trajectory

- **Dual-Use Discipline:** Physical side-channel research follows responsible disclosure standards (Menlo Report / NeurIPS / ACM CCS): Phase 0–1 uses synthetic glyphs and public MIT-licensed benign benchmark words (`The Unwritten Benchmark`, zero PII), and Phase 2 explicitly prioritizes **quantitative physical-layer defenses** (`P6`: occlusion geometry, friction-band acoustic masking, damping pads) rather than brittle model-level refusals.
- **Publication Trajectory:**
  - **Primary Target (NeurIPS / ICLR):** Full 2-regime methodological + calibration paper (*"PhysCal-Flow: The Verification–Calibration Trade-Off in Physics-Guided Flow Matching Across Smooth Contact and Lyapunov Chaos"*).
  - **Focused Alternative (CVPR / ACM CCS):** Standalone Track A (`PhysInk-Cal`) solving Paradoxical Fusion on *The Unwritten Benchmark* + Physical Defense Countermeasures (`P6`).
