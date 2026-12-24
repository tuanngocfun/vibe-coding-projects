# Arcade Trio

Three classic browser games — **Tetris**, **Alien Shooter**, and **Chess** — unified in a single retro-modern arcade hub and served from a lightweight **Cloudflare Worker** with static asset hosting.

- Zero frontend build step (native ES modules, HTML5 Canvas, and CSS)
- Synthesized Web Audio sound effects with persistent mute toggle
- Automatic local high-score and match-record persistence via `localStorage`
- SPA deep-linking (`/`, `/play/tetris`, `/play/alien-shooter`, `/play/chess`) with security headers and JSON API endpoints (`/api/health`, `/api/games`)
- Responsive desktop and mobile layouts

## Games

### 1. Tetris (`/play/tetris`)

Classic falling-block puzzle game built on a deterministic engine.

- **Features**: 7-bag randomizer, SRS rotation with wall kicks, ghost piece preview, hold slot (1 hold per turn), next-3 queue, combo multipliers, level acceleration, pause/resume, and local high score / best lines tracking.
- **Controls**:
  - `←` / `→` or `A` / `D` — Move left / right
  - `↑` / `X` — Rotate clockwise · `Z` — Rotate counter-clockwise
  - `↓` / `S` — Soft drop
  - `Space` — Hard drop (`+2` pts/cell)
  - `C` / `Shift` — Hold piece
  - `P` — Pause / Resume · `R` — Restart

### 2. Alien Shooter (`/play/alien-shooter`)

Fast-paced vertical arcade shooter against escalating alien waves.

- **Features**: Multi-HP strikers, dive formations, Mothership Boss encounters every 3rd wave, power-up pickups (`spread` 3-bolt shot, `shield` hit absorption, `multiplier` 2× score), invulnerability frames, particle bursts, and persistent high score / best wave tracking.
- **Controls**:
  - `←` / `→` or `A` / `D` — Move ship (pointer/touch drag also supported)
  - `Space` — Fire plasma cannon
  - `P` — Pause / Resume · `R` — Restart

### 3. Chess (`/play/chess`)

Full-rules 8×8 chess with both local AI and two-player pass-and-play modes.

- **Features**: Complete legal move generation (pins, check, checkmate, stalemate), castling (kingside & queenside), en passant (including horizontal discovered-check pin safety), pawn promotion modal (Q/R/B/N), SAN move history, draw detection (insufficient material, 50-move rule, threefold repetition), FEN round-tripping, undo, board flip, and local win/draw/loss tracking.
- **Modes & AI**: `vs AI` (Easy depth-1, Medium depth-2, Hard depth-3 with quiescence search) or `2P Local`.
- **Controls**: Click or tap a piece, then click or tap a highlighted legal target square.

### Hub Shortcuts

From `/` (the hub), press `1` for Tetris, `2` for Alien Shooter, or `3` for Chess. Use the top bar inside any game to switch titles, toggle sound, or return to the hub.

## Architecture

```text
arcade-trio/
├── public/                     # Static assets served via Cloudflare Workers ASSETS binding
│   ├── index.html              # SPA shell
│   ├── js/
│   │   ├── app.js              # Router, hub UI, game loader, shared top bar
│   │   ├── sound.js            # Web Audio synth SFX & mute preference
│   │   └── storage.js          # localStorage wrapper for stats/records
│   ├── styles/hub.css          # Arcade hub theme and responsive layout
│   └── games/
│       ├── tetris/             # tetrisEngine.js, tetrisView.js, tetris.css
│       ├── alien-shooter/      # alienEngine.js, alienView.js, alien.css
│       └── chess/              # chessEngine.js, chessAI.js, chessView.js, chess.css
├── src/
│   └── worker.js               # Cloudflare Worker: /api/health, /api/games, 404 API, SPA fallback + headers
├── tests/
│   ├── unit/                   # 27 Node built-in unit tests (9 per game)
│   ├── worker.test.js          # 6 Worker route & security-header tests
│   └── e2e.mjs                 # Playwright Chromium E2E tests against live wrangler dev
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
| Static assets | `GET`, `HEAD` | Served directly from `public/` by Workers Static Assets |
| `/play/*`, `/` | `GET`, `HEAD` | Falls back to `/index.html` with `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` |
| Non-API routes | Other (`POST`, etc.) | Returns `405 Method Not Allowed` with `Allow: GET, HEAD` |

## Local Development

Prerequisites: Node.js 20+ and npm.

```bash
cd arcade-trio
npm install
npm run dev
```

Open `http://127.0.0.1:8787`.

> **Note**: In environments where the global `npx` shim is broken, invoke Wrangler directly via `./node_modules/.bin/wrangler` or `npm exec -- wrangler` (all `npm run` scripts already resolve local binaries automatically).

## Testing

```bash
cd arcade-trio
npm run test:unit     # 27 unit tests (Tetris, Alien Shooter, Chess)
npm run test:worker   # 6 Worker route & header tests
npm run test:e2e      # Playwright Chromium E2E against live wrangler dev
npm test              # Runs unit, worker, and E2E suites sequentially
```

Verify Cloudflare Workers bundling without deploying:

```bash
./node_modules/.bin/wrangler deploy --dry-run
```

If using a preinstalled Chromium binary for Playwright E2E, set `CHROMIUM_PATH` (and `LD_LIBRARY_PATH` if needed) before running `npm run test:e2e`.

## Free Cloudflare Workers Deployment Guide

Arcade Trio fits comfortably within the **Cloudflare Workers Free plan**, which includes **unlimited static asset requests** and **100,000 Worker requests/day** on a free `*.workers.dev` subdomain.

### Option A — Deploy via CLI

```bash
cd arcade-trio
npm install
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
   - **Build command**: `npm install` (or leave empty if dependencies are installed automatically)
   - **Deploy command**: `npx wrangler deploy`
5. Click **Save and Deploy**. Every push to the selected branch will automatically redeploy Arcade Trio.
