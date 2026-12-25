# Arcade Trio

Three classic browser games — **Tetris**, **Alien Shooter**, and **Chess** — unified in a single retro-modern arcade hub and served from a lightweight **Cloudflare Worker** with static asset hosting.

- Zero frontend build step (native ES modules, HTML5 Canvas, and CSS)
- Hub cabinets that play live demos on the real game engines
- Synthesized Web Audio effects and original adaptive music, with a persistent mute toggle
- Saved settings: music, effects and screen-shake levels, softer flashes, less motion, Tetris symbols, scanlines and control hints
- 12 tokens to earn across the three games
- Automatic high-score and match-record persistence via `localStorage` on the current browser and origin (not accounts, cloud sync, or a shared leaderboard)
- SPA deep-linking (`/`, `/play/tetris`, `/play/alien-shooter`, `/play/chess`) with security headers and JSON API endpoints (`/api/health`, `/api/games`)
- Responsive desktop and mobile layouts

## Play online

**[Launch Arcade Trio](https://arcade-trio.tuanngoccs50.workers.dev/)** — the public production release is hosted on Cloudflare Workers. No installation or account is required.

- [Tetris](https://arcade-trio.tuanngoccs50.workers.dev/play/tetris)
- [Alien Shooter](https://arcade-trio.tuanngoccs50.workers.dev/play/alien-shooter)
- [Chess](https://arcade-trio.tuanngoccs50.workers.dev/play/chess)

High scores and match records are stored in your browser, not a shared online leaderboard.

## Games

### 1. Tetris (`/play/tetris`)

Classic falling-block puzzle game built on a deterministic engine.

- **Features**: 7-bag randomizer, SRS rotation with wall kicks, ghost piece preview, 500 ms lock delay, hold slot (1 hold per turn), next-3 queue, combo multipliers, 1.5× back-to-back bonus, level acceleration, pause/resume, and local high score / best lines tracking.
- **Modes**: Marathon, or Sprint 40 (clear 40 lines as fast as possible, with its own best time).
- **Controls**:
  - `←` / `→` or `A` / `D` — Move left / right
  - `↑` / `X` — Rotate clockwise · `Z` — Rotate counter-clockwise
  - `↓` / `S` — Soft drop
  - `Space` — Hard drop (`+2` pts/cell)
  - `C` / `Shift` — Hold piece
  - `P` — Pause / Resume · `R` — Restart

### 2. Alien Shooter (`/play/alien-shooter`)

Fast-paced vertical arcade shooter against escalating alien waves. Simulation steps are clamped (`MAX_DT = 0.05s`) and subdivided (`MAX_SUBSTEP = 1/120s`) with swept circle collision (`sweptCirclesOverlap`) to prevent high-speed tunneling between steps; on slow or suspended tabs, gameplay time still advances slower than wall-clock time.

- **Features**: Kill chains up to a 3× multiplier, a chargeable Nova blast, multi-HP strikers, diving hunters from wave 4 with a lock-on warning, Mothership Boss encounters every 3rd wave with three volley patterns, a flawless-wave bonus, power-up pickups (`spread` 3-bolt shot, `shield` hit absorption, `multiplier` 2× score), invulnerability frames, particle bursts, and persistent high score / best wave tracking.
- **Controls**:
  - `←` / `→` or `A` / `D` — Move ship (pointer/touch drag also supported; touch steers relative to your thumb)
  - `Space` — Fire plasma cannon
  - `E` / `N` — Release the Nova when charged
  - `P` — Pause / Resume · `R` — Restart

### 3. Chess (`/play/chess`)

Casual 8×8 chess with both local AI and two-player pass-and-play modes. Threefold repetition and the 50-move rule are treated as automatic draws in this implementation rather than requiring a player claim; this is not a tournament adjudicator. Once an AI match result is recorded locally, undo is disabled to prevent recording the same result again; choose New Game to replay.

- **Features**: Complete legal move generation (pins, check, checkmate, stalemate), castling (kingside & queenside), en passant (including horizontal discovered-check pin safety), pawn promotion modal (Q/R/B/N), SAN move history, draw detection (insufficient material, 50-move rule, threefold repetition), FEN round-tripping, undo, hints, autosave and resume, PGN copy, board flip, and local win/draw/loss tracking.
- **Modes & AI**: `vs AI` (Easy depth-1, Medium depth-2, Hard depth-3 with quiescence search, Expert time-limited iterative deepening), all in a background worker, or two players at one board.
- **Controls**: Drag a piece, or click/tap it and then a highlighted square. On a keyboard, move with the arrow keys and select with `Enter` or `Space`.

### Hub Shortcuts

From `/` (the hub), press `1` for Tetris, `2` for Alien Shooter, or `3` for Chess. Use the top bar inside any game to switch titles, toggle sound, open settings, or return to the hub. Opening settings pauses Tetris and Alien Shooter; Chess has no clock, so it carries on.

## Architecture

```text
arcade-trio/
├── public/                     # Static assets served via Cloudflare Workers ASSETS binding
│   ├── index.html              # SPA shell
│   ├── _headers                # Security headers for directly served assets
│   ├── js/
│   │   ├── app.js              # Router, game loader, shared top bar
│   │   ├── hub.js              # Cabinets, records and token tray
│   │   ├── attract.js, bots.js # Live cabinet demos and the players that drive them
│   │   ├── sound.js, music.js  # Web Audio effects, mute preference and adaptive music
│   │   ├── settings.js, settingsPanel.js  # Saved preferences and their dialog
│   │   ├── tokens.js, toast.js, coach.js  # Tokens, notices and control hints
│   │   └── storage.js, persist.js         # localStorage records and safe read/write
│   ├── fonts/                  # Bungee and Barlow Semi Condensed (SIL OFL, licences included)
│   ├── styles/hub.css          # Shared theme, hub and settings dialog
│   └── games/
│       ├── tetris/             # tetrisEngine.js, tetrisView.js, tetrisArt.js, tetris.css
│       ├── alien-shooter/      # alienEngine.js, alienView.js, alienArt.js, alien.css
│       └── chess/              # chessEngine.js, chessAI.js, chessWorker.js, chessBrain.js,
│                               # chessSave.js, chessPieces.js, chessView.js, chess.css
├── src/
│   └── worker.js               # Cloudflare Worker: /api/health, /api/games, 404 API, SPA fallback + headers
├── tests/
│   ├── unit/                   # 72 Node tests (17 Tetris, 23 Alien, 18 Chess, 5 Settings, 4 Storage, 3 demos, 2 E2E readiness)
│   ├── worker.test.js          # 11 Worker route & security-header tests
│   ├── e2e.mjs                 # Modular Playwright Chromium E2E runner against live wrangler dev (39 scenarios)
│   └── e2e/                    # platform.e2e.mjs, tetris.e2e.mjs, alien.e2e.mjs, chess.e2e.mjs, regressions.e2e.mjs
├── wrangler.jsonc              # Cloudflare Workers config
└── package.json
```

Each game strictly separates pure, testable simulation logic (`*Engine.js`, `chessAI.js`) from DOM/Canvas rendering (`*View.js`).

### Worker Routes

| Route | Method | Behavior |
| --- | --- | --- |
| `/api/health` | `GET`, `HEAD` | Returns `200` JSON `{ ok: true, service: "arcade-trio", games, timestamp }` |
| `/api/games` | `GET`, `HEAD` | Returns `200` JSON array of the 3 game metadata objects |
| `/api/*` | Any | Returns `404` JSON `{ error: "Not Found" }` |
| Static assets | `GET`, `HEAD` | Served directly from `public/` by Workers Static Assets, with headers set via `public/_headers` |
| `/`, `/play`, the three named game routes (with optional trailing slash) | `GET`, `HEAD` | Serves the SPA shell with `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` |
| Unknown page or missing asset | `GET`, `HEAD` | Returns `404` instead of the HTML shell |
| Non-API routes | Other (`POST`, etc.) | Returns `405 Method Not Allowed` with `Allow: GET, HEAD` |

## Local Development

Prerequisites: Node.js **22.19.0 or newer** and npm (required by the pinned Wrangler version). For Cloudflare Builds, the default Node.js 24 runtime is suitable.

```bash
cd arcade-trio
npm ci
npm run dev
```

Open `http://127.0.0.1:8787`.

> **Note**: In environments where the global `npx` shim is broken, invoke Wrangler directly via `./node_modules/.bin/wrangler` or `npm exec -- wrangler` (all `npm run` scripts already resolve local binaries automatically).

## Testing

```bash
cd arcade-trio
npm run test:unit     # 72 unit/mock tests
npm run test:worker   # 11 Worker route & security-header tests
npm run test:e2e      # 39 Playwright Chromium E2E scenarios against live wrangler dev
npm test              # Runs unit, worker, and E2E suites sequentially
```

Verify Cloudflare Workers bundling without deploying:

```bash
./node_modules/.bin/wrangler deploy --dry-run
```

If using a preinstalled Chromium binary for Playwright E2E, set `CHROMIUM_PATH` (and `LD_LIBRARY_PATH` if needed) before running `npm run test:e2e`. The modular E2E suite (`tests/e2e.mjs` + `tests/e2e/{platform,tetris,alien,chess,regressions}.e2e.mjs`) starts a live local Wrangler server on an OS-assigned port, waits for readiness from its spawned child process, and covers desktop (`1280×800`), emulated touch mobile portrait (`390×844`) and landscape (`844×390`), accessibility, storage recovery, module retry/XSS safety, animation-loop/interval leak checks, and live `wrangler dev` routes; mobile checks use Chromium touch emulation rather than physical-device certification.

**Earlier verification (24 December 2026).** The counts in this section describe the suites before the UX update. The authoring-agent report for revision `e9eacd89d61a77d8f8587640d2c79212e5757b73` records successful clean verification on gpu-a240 (Chrome for Testing 159.0.8154.6, Wrangler 4.177.0): 41/41 unit tests, 11/11 Worker mocks, dry-run bundling, and 17/17 Chromium E2E scenarios. This is historical reported evidence for that revision, not an independent browser replay of the subsequent review fixes.

The subsequent review added a single-activation touch regression mock, an explicit **Reload Page** recovery option for failed nested module imports (entry-only Retry cannot clear an already cached dependency failure), and child-specific E2E readiness guards. At that point the suite contained 44 unit/mock tests, 11 Worker mocks and 18 E2E scenarios. Independent re-audit of the amended source and test runner reproduced **44/44** unit/mock tests, **11/11** Worker mocks, dry-run bundling, **20/20** additional local Wrangler HTTP probes, and **18/18** full Chromium E2E scenarios (Chromium 158.0.8127.0, Wrangler 4.177.0). This includes the newly added nested-module reload scenario and exact single hard-drop assertion for a native emulated touch tap. Browser rAF cadence is not a game-render FPS measurement. No production Cloudflare deployment was performed during verification; smoke-test the live URL after deploying.

## Free Cloudflare Workers Deployment Guide

Arcade Trio fits comfortably within the **Cloudflare Workers Free plan**, which includes **unlimited static asset requests** and **100,000 Worker requests/day** on a free `*.workers.dev` subdomain.

### Option A — Deploy via CLI

```bash
cd arcade-trio
npm ci
./node_modules/.bin/wrangler login   # or: npx wrangler login
npm run deploy
```

Wrangler reads `wrangler.jsonc`, uploads the static files in `./public`, deploys `src/worker.js`, and prints your live `https://arcade-trio.<your-subdomain>.workers.dev` URL.

### Option B — Deploy via GitHub CI / Cloudflare Dashboard

1. In the **Cloudflare Dashboard**, go to **Workers & Pages → Create → Import a repository**.
2. Connect `tuanngocfun/vibe-coding-projects`.
3. Select branch `projects` (after merging) or `arcade-trio`.
4. Configure the build settings:
   - **Root Directory**: `arcade-trio`
   - **Project name**: `arcade-trio` (matches the Wrangler configuration)
   - **Build command**: leave empty (there is no frontend compilation step; dependencies are installed automatically)
   - **Deploy command**: `npm run deploy`
5. Click **Save and Deploy**. Every push to the selected branch will automatically redeploy Arcade Trio.
