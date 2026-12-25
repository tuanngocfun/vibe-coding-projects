# After Hours Arcade

Seven browser games — **Tetris**, **Alien Shooter**, **Chess**, **Tidewall**, **Glide Hockey**, **Signwright** and **Quarter Turn** — unified in a single retro-modern arcade hub and served from a lightweight **Cloudflare Worker** with static asset hosting.

The project began as *Arcade Trio*. The folder, Worker name, web address, health-check name and saved-data keys keep that name so existing links and records still work.

- Zero frontend build step (native ES modules, HTML5 Canvas, and CSS)
- Hub cabinets that play live demos on the real game engines
- Eight original songs, one for the menu and one per game, six of them with a second layer that joins as the game gets tense; a designed set of sound effects per game; a persistent mute toggle (see [`audio/README.md`](audio/README.md))
- Saved settings: music, effects and screen-shake levels, softer flashes, less motion, Tetris symbols, scanlines and control hints
- 24 tokens to earn across the seven games
- Automatic high-score and match-record persistence via `localStorage` on the current browser and origin (not accounts, cloud sync, or a shared leaderboard)
- SPA deep-linking (`/`, `/play/<game>`) with security headers and JSON API endpoints (`/api/health`, `/api/games`)
- Responsive desktop and mobile layouts

## Play online

**[Launch After Hours Arcade](https://arcade-trio.tuanngoccs50.workers.dev/)** — the public production release is hosted on Cloudflare Workers. No installation or account is required.

- [Tetris](https://arcade-trio.tuanngoccs50.workers.dev/play/tetris)
- [Alien Shooter](https://arcade-trio.tuanngoccs50.workers.dev/play/alien-shooter)
- [Chess](https://arcade-trio.tuanngoccs50.workers.dev/play/chess)
- [Tidewall](https://arcade-trio.tuanngoccs50.workers.dev/play/tidewall)
- [Glide Hockey](https://arcade-trio.tuanngoccs50.workers.dev/play/glide-hockey)
- [Signwright](https://arcade-trio.tuanngoccs50.workers.dev/play/signwright)
- [Quarter Turn](https://arcade-trio.tuanngoccs50.workers.dev/play/quarter-turn)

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

### 4. Tidewall (`/play/tidewall`)

An endless runner. A lighthouse keeper runs along a sea wall with the tide close behind.

- **Features**: three lanes, real corners, crates and gaps to jump, nets to slide under, winches to go round, glass floats to gather, a life buoy that forgives one mistake and a whistle that draws in floats from every lane for eight seconds. A stumble lets the water gain on you. The course always leaves a way through; a test runner checks this over many random courses.
- **Controls**: `←` / `→` change lane or turn at a corner · `↑` / `Space` jump · `↓` slide · `P` pause · `R` restart. On touch, swipe in the same directions.

### 5. Glide Hockey (`/play/glide-hockey`)

Air hockey, first to seven. Eight hits in a row make the puck hot, and a goal with a hot puck counts double. Holding the puck still for three seconds gives it to the other side.

- **Modes**: three AI levels, or two players on one screen. The table lies sideways on wide screens and upright on phones.
- **Controls**: mouse, or drag on your half. Keyboard: `W` `A` `S` `D` for player one, arrow keys for player two (either set works alone) · `P` pause · `R` restart.

### 6. Signwright (`/play/signwright`)

A rule-pushing puzzle in a neon sign workshop. A thing followed by a verb is a rule: `CRATE ROLLS`, `WALL BLOCKS`. Rules read left to right or top to bottom, and only lit signs are true. Push the tiles to change what is true.

- **Verbs**: walks, rolls, blocks, shines (reach it to finish), shorts (burns out with whatever touches it), swaps (step on it to trade kinds everywhere).
- **Levels**: ten, all solved by a breadth-first solver in the unit tests.
- **Controls**: arrow keys or `W` `A` `S` `D`, or swipe · `Z` undo · `R` restart.

### 7. Quarter Turn (`/play/quarter-turn`)

A lamplighter crosses impossible buildings. If two paths look joined, they are joined, so turn the building until they do. Light every lamp, then reach the door. Pale stone marks where you can walk now.

- **Levels**: eight buildings, some with a brass block to ride. Tests prove that each can be finished, that none can be finished without an illusion, and that the turn target shown is the true minimum.
- **Controls**: click or tap pale stone, or use the arrow keys (on touch screens, the four arrow buttons, which also reach tiles hidden behind a wall) · `Q` / `E`, the buttons or a sideways swipe turn the building · `Space` ride the brass block · `Z` undo · `R` restart.

Tidewall, Glide Hockey, Signwright and Quarter Turn are original games in familiar genres, with their own rules text, levels, characters, art and music.

### Accessibility limits

All seven games can be played from the keyboard. Chess, Signwright and Quarter Turn have no clock, and the buttons in the two puzzle games are at least 44 px on touch screens. The playfields of the four newer games are drawn on a canvas: Signwright announces its rules and Quarter Turn shows its lamp and turn counts as text, but where things stand on the board is not available to screen readers.

### Hub Shortcuts

From `/` (the hub), press `1` to `7` to open a game. Use the top bar inside any game to switch titles, toggle sound, open settings, or return to the hub. Opening settings pauses Tetris, Alien Shooter, Tidewall and Glide Hockey; Chess and the two puzzle games have no clock, so they carry on.

## Architecture

```text
arcade-trio/
├── public/                     # Static assets served via Cloudflare Workers ASSETS binding
│   ├── index.html              # SPA shell
│   ├── _headers                # Security headers for directly served assets
│   ├── js/
│   │   ├── app.js              # Router, game loader, shared top bar
│   │   ├── hub.js              # Cabinets, records and token tray
│   │   ├── attract.js, bots.js, demoScripts.js  # Live cabinet demos and what drives them
│   │   ├── stage.js            # Frame shared by the four newer games: sizing, loop, pause, keys, results
│   │   ├── levels.js           # Level buttons shared by the puzzle games
│   │   ├── sound.js, songs.js  # Effects, mute preference, volume and looping songs
│   │   ├── music.js            # Synthesised stand-in score for when a song cannot load
│   │   ├── audioManifest.js    # Generated list of audio files and loop points
│   │   ├── settings.js, settingsPanel.js  # Saved preferences and their dialog
│   │   ├── tokens.js, toast.js, coach.js  # Tokens, notices and control hints
│   │   └── storage.js, persist.js         # localStorage records and safe read/write
│   ├── audio/                  # Songs, effects and their licence notices (built from ../audio)
│   ├── fonts/                  # Bungee and Barlow Semi Condensed (SIL OFL, licences included)
│   ├── styles/                 # hub.css (theme, hub, settings) and stage.css (newer games)
│   └── games/
│       ├── tetris/             # tetrisEngine.js, tetrisView.js, tetrisArt.js, tetris.css
│       ├── alien-shooter/      # alienEngine.js, alienView.js, alienArt.js, alien.css
│       ├── chess/              # chessEngine.js, chessAI.js, chessWorker.js, chessBrain.js,
│       │                       # chessSave.js, chessPieces.js, chessView.js, chess.css
│       ├── tidewall/           # tidewallEngine.js, tidewallView.js, tidewallArt.js, tidewall.css
│       ├── glide-hockey/       # hockeyEngine.js, hockeyView.js, hockeyArt.js, hockey.css
│       ├── signwright/         # signwrightEngine.js, signwrightLevels.js, signwrightView.js, signwrightArt.js
│       └── quarter-turn/       # quarterEngine.js, quarterLevels.js, quarterView.js, quarterArt.js
├── audio/                      # Sources of the music and effects, and the script that renders them
├── src/
│   └── worker.js               # Cloudflare Worker: /api/health, /api/games, 404 API, SPA fallback + headers
├── tests/
│   ├── unit/                   # 128 Node tests: every engine, level and solver, settings, storage, audio, demos and catalogue
│   ├── worker.test.js          # 11 Worker route & security-header tests
│   ├── e2e.mjs                 # Modular Playwright Chromium E2E runner against live wrangler dev (61 scenarios)
│   └── e2e/                    # platform.e2e.mjs, tetris.e2e.mjs, alien.e2e.mjs, chess.e2e.mjs,
│                               # action.e2e.mjs, puzzles.e2e.mjs, audio.e2e.mjs, regressions.e2e.mjs
├── wrangler.jsonc              # Cloudflare Workers config
└── package.json
```

Each game strictly separates pure, testable simulation logic (`*Engine.js`, `chessAI.js`) from DOM/Canvas rendering (`*View.js`).

### Worker Routes

| Route | Method | Behavior |
| --- | --- | --- |
| `/api/health` | `GET`, `HEAD` | Returns `200` JSON `{ ok: true, service: "arcade-trio", games, timestamp }` |
| `/api/games` | `GET`, `HEAD` | Returns `200` JSON array of the 7 game metadata objects |
| `/api/*` | Any | Returns `404` JSON `{ error: "Not Found" }` |
| Static assets | `GET`, `HEAD` | Served directly from `public/` by Workers Static Assets, with headers set via `public/_headers` |
| `/`, `/play`, the seven named game routes (with optional trailing slash) | `GET`, `HEAD` | Serves the SPA shell with `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` |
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
npm run test:unit     # 128 unit/mock tests
npm run test:worker   # 11 Worker route & security-header tests
npm run test:e2e      # 61 Playwright Chromium E2E scenarios against live wrangler dev
npm test              # Runs unit, worker, and E2E suites sequentially
```

Verify Cloudflare Workers bundling without deploying:

```bash
./node_modules/.bin/wrangler deploy --dry-run
```

If using a preinstalled Chromium binary for Playwright E2E, set `CHROMIUM_PATH` (and `LD_LIBRARY_PATH` if needed) before running `npm run test:e2e`. The modular E2E suite (`tests/e2e.mjs` + `tests/e2e/{platform,tetris,alien,chess,action,puzzles,audio,regressions}.e2e.mjs`) starts a live local Wrangler server on an OS-assigned port, waits for readiness from its spawned child process, and covers desktop (`1280×800`), emulated touch mobile portrait (`390×844`) and landscape (`844×390`), accessibility, storage recovery, module retry/XSS safety, animation-loop/interval leak checks, and live `wrangler dev` routes; mobile checks use Chromium touch emulation rather than physical-device certification.

**Earlier verification (24 December 2026).** The counts in this section describe the suites before the UX update. The authoring-agent report for revision `e9eacd89d61a77d8f8587640d2c79212e5757b73` records successful clean verification on gpu-a240 (Chrome for Testing 159.0.8154.6, Wrangler 4.177.0): 41/41 unit tests, 11/11 Worker mocks, dry-run bundling, and 17/17 Chromium E2E scenarios. This is historical reported evidence for that revision, not an independent browser replay of the subsequent review fixes.

The subsequent review added a single-activation touch regression mock, an explicit **Reload Page** recovery option for failed nested module imports (entry-only Retry cannot clear an already cached dependency failure), and child-specific E2E readiness guards. At that point the suite contained 44 unit/mock tests, 11 Worker mocks and 18 E2E scenarios. Independent re-audit of the amended source and test runner reproduced **44/44** unit/mock tests, **11/11** Worker mocks, dry-run bundling, **20/20** additional local Wrangler HTTP probes, and **18/18** full Chromium E2E scenarios (Chromium 158.0.8127.0, Wrangler 4.177.0). This includes the newly added nested-module reload scenario and exact single hard-drop assertion for a native emulated touch tap. Browser rAF cadence is not a game-render FPS measurement. No production Cloudflare deployment was performed during verification; smoke-test the live URL after deploying.

## Free Cloudflare Workers Deployment Guide

After Hours Arcade fits comfortably within the **Cloudflare Workers Free plan**, which includes **unlimited static asset requests** and **100,000 Worker requests/day** on a free `*.workers.dev` subdomain.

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
5. Click **Save and Deploy**. Every push to the selected branch will automatically redeploy the arcade.
