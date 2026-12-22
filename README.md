# Vibe Coding Projects

A collection of independent software experiments and portfolio projects. Each project keeps its source code, dependencies, tests, and documentation in its own directory.

| Project | Description | Documentation |
| --- | --- | --- |
| [Harness Atlas](harness-atlas/) | Interactive 3D engineering catalog for wire-harness protection systems | [Setup and usage](harness-atlas/README.md) |
| [Comma Lab](comma-lab/) | Semantic dashcam compression and experiments for the comma.ai video compression challenge | [Lab overview](comma-lab/README.md) · [Technical write-up](comma-lab/writeup/README.md) |
| [Lab Relay](lab-relay/) | Play against two scripted research strategies and inspect how each successor was built | [Run the demo](lab-relay/README.md) · [LLM study design](lab-relay/PROTOCOL.md) |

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
