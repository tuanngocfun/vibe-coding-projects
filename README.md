# Vibe Coding Projects

A collection of independent software experiments and portfolio projects. Each project keeps its source code, dependencies, tests, and documentation in its own directory.

| Project | Description | Documentation |
| --- | --- | --- |
| [Harness Atlas](harness-atlas/) | Interactive 3D engineering catalog for wire-harness protection systems | [Setup and usage](harness-atlas/README.md) |
| [Comma Lab](comma-lab/) | Semantic dashcam compression and experiments for the comma.ai video compression challenge | [Lab overview](comma-lab/README.md) · [Technical write-up](comma-lab/writeup/README.md) |
| [Lab Relay](lab-relay/) | Play a scripted research race and inspect a frozen Qwen model’s editor handoffs | [Run the demo](lab-relay/README.md) · [Qwen pilot](lab-relay/editors/README.md) |
| [Arcade Trio](arcade-trio/) | Three classic browser games — Tetris, Alien Shooter, and Chess — served from a unified Cloudflare Workers hub | [Play online](https://arcade-trio.tuanngoccs50.workers.dev/) · [Documentation](arcade-trio/README.md) |
| [PhysCal-Flow](physcal-flow/) | Physics-bottleneck Conditional Flow Matching & verification–calibration experiments across smooth contact and Lyapunov chaos | [Overview & C4](physcal-flow/README.md) · [Phase-0 report](physcal-flow/results/PHASE0_REPORT.md) |

## Play Arcade Trio

**[Play online for free](https://arcade-trio.tuanngoccs50.workers.dev/)** — no installation or account required.

To run locally, from this repository's root with Node.js 22.19+ and npm installed:

```bash
cd arcade-trio
npm ci
npm run dev
```

Open http://127.0.0.1:8787 to play Tetris, Alien Shooter, and Chess locally with synthesized sound effects and persistent high scores. See [the Arcade Trio guide](arcade-trio/README.md) for controls, tests, and free Cloudflare Workers deployment.

## Play Lab Relay

Open [lab-relay/index.html](lab-relay/index.html) from a local checkout. Compare two editors across 16 paired challenges, then try to beat them with four validation probes. The demo generates all data locally and needs no install.

## Run Harness Atlas

From this repository's root, with a compatible Node.js version and pnpm installed:

```bash
cd harness-atlas
pnpm install --frozen-lockfile
pnpm run dev
```

Open http://localhost:3000. The website's configuration and quality checks are in its project folder.

## Explore Comma Lab

Open [the experiment report](comma-lab/writeup/README.md) or download the project and open [the interactive write-up](comma-lab/writeup/index.html) in a browser. See [reproduction instructions](comma-lab/docs/runs.md) for the GPU experiments.
