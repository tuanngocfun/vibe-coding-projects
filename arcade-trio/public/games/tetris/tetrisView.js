import {
  TetrisEngine,
  BOARD_WIDTH,
  BOARD_HEIGHT,
  PIECES,
  SPRINT_GOAL_LINES
} from "./tetrisEngine.js";
import { TILE, drawBlock, drawGhostBlock, drawMiniPiece, drawWell } from "./tetrisArt.js";
import { hasSystemModifier, releasePointerFocus } from "../../js/input.js";
import { createCoach } from "../../js/coach.js";
import { formatSprint } from "../../js/hub.js";

const PREVIEW_COUNT = 3;
/** Rows burst open, hang for a beat, then the stack lands. */
const COLLAPSE_MS = 280;
const COLLAPSE_HANG = 0.5;
const DROP_TRAIL_MS = 180;
const FLOAT_TEXT_MS = 900;
const TOUCH_REPEAT_DELAY_MS = 175;
const TOUCH_REPEAT_INTERVAL_MS = 58;
/** Held keys: wait, then slide. Independent of the operating system's key repeat. */
const DAS_MS = 150;
const ARR_MS = 34;
const SOFT_DROP_MS = 34;
/** Freeze frames per number of lines cleared. */
const HITSTOP_MS = [0, 24, 40, 60, 110];
const CLEAR_NAMES = ["", "Single", "Double", "Triple", "Tetris"];

/** Drawn, not typed: arrow characters turn into emoji on some phones. */
const icon = (path) => `<svg class="tetris-touch-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}" /></svg>`;
const ICONS = {
  left: icon("M15 4 7 12l8 8"),
  right: icon("m9 4 8 8-8 8"),
  down: icon("m4 9 8 8 8-8"),
  drop: icon("M12 3v11m-6-5 6 6 6-6M5 20h14"),
  cw: icon("M19 12a7 7 0 1 1-2.2-5.1M19 3v5h-5"),
  ccw: icon("M5 12a7 7 0 1 0 2.2-5.1M5 3v5h5"),
  hold: icon("M4 8h13m-4-4 4 4-4 4M20 16H7m4-4-4 4 4 4")
};

const COACH_STEPS = [
  { id: "tetris-move", keys: "<kbd>←</kbd><kbd>→</kbd> Move", touch: "Arrows below move the piece" },
  { id: "tetris-rotate", keys: "<kbd>↑</kbd> Rotate", touch: "Tap CW to rotate" },
  { id: "tetris-drop", keys: "<kbd>Space</kbd> Drop", touch: "Tap Drop to slam it down" },
  { id: "tetris-hold", keys: "<kbd>C</kbd> Hold a piece for later", touch: "Hold saves a piece for later" }
];

function safeCall(fn, ...args) {
  if (typeof fn === "function") {
    try {
      return fn(...args);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function isEditableTarget(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function readTetrisHigh(storage) {
  const stats = safeCall(() => storage?.getStats?.());
  return {
    highScore: Number(stats?.tetris?.highScore) || 0,
    bestLines: Number(stats?.tetris?.bestLines) || 0,
    bestSprintMs: Number(stats?.tetris?.bestSprintMs) || 0
  };
}

/** Rows between the floor and the highest settled block. */
function stackHeight(board) {
  const top = board.findIndex((row) => row.some(Boolean));
  return top === -1 ? 0 : BOARD_HEIGHT - top;
}

function configureHiDPICanvas(canvas, cssW, cssH) {
  const dpr = Math.min(2.5, Math.max(1, globalThis.devicePixelRatio || 1));
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  return ctx;
}

export function mount(container, ctx = {}) {
  const sound = ctx?.sound;
  const storage = ctx?.storage;
  const settings = ctx?.settings;
  const tokens = ctx?.tokens;
  const onStatsChange = ctx?.onStatsChange;
  const setting = (name, fallback) => settings?.get(name) ?? fallback;

  const engine = new TetrisEngine();
  let highStats = readTetrisHigh(storage);
  let sessionStartBest = highStats.highScore;
  let newBestAchieved = false;
  let persistedForGameOver = false;
  let shownLevel = 1;

  // Visual effects state
  let collapse = null;
  let hitstop = 0;
  let trauma = 0;
  let particles = [];
  let dropTrails = [];
  let floatingText = null;
  let clock = 0;

  // Held keys per action, repeated by the frame loop. Left and A do the same
  // thing and may overlap, so each is tracked on its own.
  const heldLeft = new Set();
  const heldRight = new Set();
  let slideDir = 0;
  let slideTimer = 0;
  const heldDown = new Set();
  let softTimer = 0;

  // Sizing state
  let boardCssW = 300;
  let boardCssH = 600;
  let cellSize = 30;
  let nextCssW = 108;
  let nextCssH = 216;
  let holdCssW = 108;
  let holdCssH = 72;
  let nextVertical = true;
  let boardCtx = null;
  let holdCtx = null;
  let nextCtx = null;

  // Lifecycle state
  let mounted = true;
  let rafId = 0;
  let lastFrameTime = 0;
  const activeTimers = new Set();

  function trackTimeout(fn, delay) {
    const id = setTimeout(() => {
      activeTimers.delete(id);
      if (mounted) fn();
    }, delay);
    activeTimers.add(id);
    return id;
  }

  function clearTrackedTimeout(id) {
    if (id !== null && id !== undefined) {
      clearTimeout(id);
      activeTimers.delete(id);
    }
  }

  function trackInterval(fn, delay) {
    const id = setInterval(() => {
      if (mounted) fn();
    }, delay);
    activeTimers.add(id);
    return id;
  }

  function clearTrackedInterval(id) {
    if (id !== null && id !== undefined) {
      clearInterval(id);
      activeTimers.delete(id);
    }
  }

  // Build DOM
  container.innerHTML = "";
  const root = document.createElement("div");
  root.className = "tetris-view";
  root.innerHTML = `
    <div class="tetris-layout">
      <aside class="tetris-panel tetris-hold-panel" aria-label="Hold piece">
        <div class="tetris-panel-title">Hold</div>
        <div class="tetris-preview-box">
          <canvas class="tetris-hold-canvas" data-testid="tetris-hold-canvas" aria-label="Held tetromino preview"></canvas>
        </div>
      </aside>

      <section class="tetris-panel tetris-stats-panel" aria-label="Game statistics">
        <div class="tetris-stat">
          <span class="tetris-stat-label">Score</span>
          <span class="tetris-stat-value tetris-stat-accent" data-testid="tetris-score">0</span>
        </div>
        <div class="tetris-stat">
          <span class="tetris-stat-label" data-role="best-label">Best</span>
          <span class="tetris-stat-value" data-testid="tetris-high">${highStats.highScore.toLocaleString()}</span>
        </div>
        <div class="tetris-stat" data-role="level-stat">
          <span class="tetris-stat-label">Level</span>
          <span class="tetris-stat-value" data-testid="tetris-level">1</span>
        </div>
        <div class="tetris-stat" data-role="time-stat" hidden>
          <span class="tetris-stat-label">Time</span>
          <span class="tetris-stat-value tetris-stat-accent" data-testid="tetris-time">0:00.0</span>
        </div>
        <div class="tetris-stat">
          <span class="tetris-stat-label">Lines</span>
          <span class="tetris-stat-value" data-testid="tetris-lines">0</span>
        </div>
        <div class="tetris-combo-badge" data-role="combo-badge" hidden>Combo ×1</div>
      </section>

      <section class="tetris-board-stage" aria-label="Tetris playfield">
        <div class="tetris-board-frame" data-role="board-frame">
          <canvas class="tetris-canvas" data-testid="tetris-canvas" aria-label="Tetris game board"></canvas>

          <div class="tetris-overlay" data-role="pause-overlay" hidden>
            <div class="tetris-overlay-card">
              <h2 class="tetris-overlay-title">Paused</h2>
              <div class="tetris-overlay-actions">
                <button type="button" class="key-btn is-primary" data-action="resume">Resume</button>
                <button type="button" class="key-btn" data-action="restart">Restart</button>
              </div>
            </div>
          </div>

          <div class="tetris-overlay" data-role="gameover-overlay" hidden>
            <div class="tetris-overlay-card">
              <h2 class="tetris-overlay-title" data-role="final-title">Game over</h2>
              <p class="tetris-newbest" data-role="newbest-pill" hidden>New best</p>
              <dl class="tetris-final-grid">
                <div><dt data-role="final-main-label">Score</dt><dd data-role="final-score">0</dd></div>
                <div><dt>Lines</dt><dd data-role="final-lines">0</dd></div>
                <div><dt>Best</dt><dd data-role="final-best">0</dd></div>
              </dl>
              <div class="tetris-overlay-actions">
                <button type="button" class="key-btn is-primary" data-action="restart">Play again</button>
                <button type="button" class="key-btn" data-action="other-mode" data-role="other-mode">Try Sprint</button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <aside class="tetris-panel tetris-next-panel" aria-label="Next pieces">
        <div class="tetris-panel-title">Next</div>
        <div class="tetris-preview-box tetris-next-box">
          <canvas class="tetris-next-canvas" data-testid="tetris-next-canvas" aria-label="Next three tetrominoes"></canvas>
        </div>
      </aside>

      <section class="tetris-panel tetris-actions-panel" aria-label="Game controls">
        <div class="tetris-action-btns">
          <button type="button" class="key-btn is-primary" data-action="pause">Pause</button>
          <button type="button" class="key-btn" data-action="restart">Restart</button>
        </div>
        <div class="tetris-modes" role="group" aria-label="Game mode">
          <button type="button" data-action="mode-marathon" data-mode="marathon" aria-pressed="true">Marathon</button>
          <button type="button" data-action="mode-sprint" data-mode="sprint" aria-pressed="false">Sprint 40</button>
        </div>
        <details class="tetris-legend">
          <summary>Keys</summary>
          <dl>
            <div><dt>Move</dt><dd><kbd class="key">←</kbd><kbd class="key">→</kbd></dd></div>
            <div><dt>Rotate</dt><dd><kbd class="key">↑</kbd><kbd class="key">Z</kbd></dd></div>
            <div><dt>Soft drop</dt><dd><kbd class="key">↓</kbd></dd></div>
            <div><dt>Hard drop</dt><dd><kbd class="key">Space</kbd></dd></div>
            <div><dt>Hold</dt><dd><kbd class="key">C</kbd></dd></div>
            <div><dt>Pause</dt><dd><kbd class="key">P</kbd></dd></div>
            <div><dt>Restart</dt><dd><kbd class="key">R</kbd></dd></div>
          </dl>
        </details>
      </section>

      <div class="tetris-touch-bar" role="group" aria-label="Touch game controls">
        <div class="tetris-touch-row tetris-touch-row-top">
          <button type="button" class="tetris-touch-btn" data-touch="hold" aria-label="Hold piece">
            ${ICONS.hold}
            <span class="tetris-touch-label">Hold</span>
          </button>
          <button type="button" class="tetris-touch-btn" data-touch="rotate-ccw" aria-label="Rotate counter-clockwise">
            ${ICONS.ccw}
            <span class="tetris-touch-label">CCW</span>
          </button>
          <button type="button" class="tetris-touch-btn" data-touch="rotate-cw" aria-label="Rotate clockwise">
            ${ICONS.cw}
            <span class="tetris-touch-label">CW</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-accent" data-touch="hard-drop" aria-label="Hard drop">
            ${ICONS.drop}
            <span class="tetris-touch-label">Drop</span>
          </button>
        </div>
        <div class="tetris-touch-row tetris-touch-row-bottom">
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="left" aria-label="Move left">
            ${ICONS.left}
            <span class="tetris-touch-label">Left</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="soft-drop" aria-label="Soft drop">
            ${ICONS.down}
            <span class="tetris-touch-label">Soft</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="right" aria-label="Move right">
            ${ICONS.right}
            <span class="tetris-touch-label">Right</span>
          </button>
        </div>
      </div>
    </div>
  `;
  container.appendChild(root);

  const mainCanvas = root.querySelector('[data-testid="tetris-canvas"]');
  const holdCanvas = root.querySelector('[data-testid="tetris-hold-canvas"]');
  const nextCanvas = root.querySelector('[data-testid="tetris-next-canvas"]');
  const boardFrame = root.querySelector('[data-role="board-frame"]');

  const scoreEl = root.querySelector('[data-testid="tetris-score"]');
  const highEl = root.querySelector('[data-testid="tetris-high"]');
  const levelEl = root.querySelector('[data-testid="tetris-level"]');
  const linesEl = root.querySelector('[data-testid="tetris-lines"]');
  const comboBadge = root.querySelector('[data-role="combo-badge"]');

  const pauseOverlay = root.querySelector('[data-role="pause-overlay"]');
  const gameoverOverlay = root.querySelector('[data-role="gameover-overlay"]');
  const newBestPill = root.querySelector('[data-role="newbest-pill"]');
  const finalScoreEl = root.querySelector('[data-role="final-score"]');
  const finalLinesEl = root.querySelector('[data-role="final-lines"]');
  const finalBestEl = root.querySelector('[data-role="final-best"]');
  const pauseBtn = root.querySelector('[data-action="pause"]');
  const timeEl = root.querySelector('[data-testid="tetris-time"]');
  const timeStat = root.querySelector('[data-role="time-stat"]');
  const levelStat = root.querySelector('[data-role="level-stat"]');
  const bestLabel = root.querySelector('[data-role="best-label"]');
  const finalTitle = root.querySelector('[data-role="final-title"]');
  const finalMainLabel = root.querySelector('[data-role="final-main-label"]');
  const otherModeBtn = root.querySelector('[data-role="other-mode"]');
  const modeButtons = root.querySelectorAll("[data-mode]");
  const coach = settings ? createCoach(boardFrame, { settings, steps: COACH_STEPS }) : null;

  function playSound(name) {
    safeCall(() => sound?.play?.(name));
  }

  function layoutCanvases() {
    if (!mounted || !mainCanvas || !holdCanvas || !nextCanvas) return;
    const vw = globalThis.innerWidth || 1024;
    const vh = globalThis.innerHeight || 768;
    const isPhone = vw <= 760;
    const isShort = !isPhone && vh <= 480;

    let maxW;
    let maxH;
    if (isPhone) {
      maxW = Math.min(vw - 148, 340);
      maxH = Math.max(300, vh - 356);
    } else if (isShort) {
      maxW = 340;
      maxH = Math.max(260, vh - 92);
    } else {
      maxW = Math.min(340, vw - 380);
      maxH = Math.max(400, Math.min(vh - 118, 720));
    }

    cellSize = Math.max(13, Math.floor(Math.min(maxW / BOARD_WIDTH, maxH / BOARD_HEIGHT)));
    boardCssW = cellSize * BOARD_WIDTH;
    boardCssH = cellSize * BOARD_HEIGHT;
    boardCtx = configureHiDPICanvas(mainCanvas, boardCssW, boardCssH);

    nextVertical = !isShort;
    if (isPhone) {
      [holdCssW, holdCssH, nextCssW, nextCssH] = [54, 44, 54, 132];
    } else if (isShort) {
      [holdCssW, holdCssH, nextCssW, nextCssH] = [66, 42, 168, 42];
    } else {
      [holdCssW, holdCssH, nextCssW, nextCssH] = [108, 72, 108, 216];
    }
    holdCtx = configureHiDPICanvas(holdCanvas, holdCssW, holdCssH);
    nextCtx = configureHiDPICanvas(nextCanvas, nextCssW, nextCssH);
  }

  function say(text, sub = "", color = "#f3ead7") {
    floatingText = { text, sub, color, timer: FLOAT_TEXT_MS };
  }

  function spawnClearEffects(ev) {
    collapse = { rows: ev.rows, cells: ev.clearedCells, timer: COLLAPSE_MS };
    hitstop = HITSTOP_MS[ev.count];
    trauma = Math.min(1, trauma + 0.12 + ev.count * 0.16);

    ev.rows.forEach((row, i) => {
      for (let c = 0; c < BOARD_WIDTH; c += 1) {
        const tile = TILE[ev.clearedCells[i][c]];
        for (let k = 0; k < (ev.count === 4 ? 3 : 2); k += 1) {
          const life = 320 + Math.random() * 300;
          particles.push({
            x: (c + 0.5) * cellSize,
            y: (row + 0.5) * cellSize,
            vx: (c - 4.5) * 24 + (Math.random() - 0.5) * 120,
            vy: -60 - Math.random() * 130,
            size: cellSize * (0.1 + Math.random() * 0.12),
            color: k === 0 ? tile.lit : tile.face,
            life,
            maxLife: life
          });
        }
      }
    });

    const extras = [];
    if (ev.backToBack) extras.push("Back to back");
    if (ev.combo > 0) extras.push(`Combo ×${ev.combo}`);
    say(CLEAR_NAMES[ev.count], extras.join(" · "), ev.count === 4 ? "#ffb648" : "#f3ead7");
  }

  function spawnDropTrail(ev) {
    if (!ev || ev.dropped <= 0) return;
    const tile = TILE[ev.pieceType];
    const matrix = PIECES[ev.pieceType].rotations[ev.rotation];
    let minC = 99;
    let maxC = -1;
    let maxR = -1;
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        if (matrix[r][c]) {
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
          if (r > maxR) maxR = r;
        }
      }
    }
    if (maxC < minC) return;
    dropTrails.push({
      x: (ev.x + minC) * cellSize,
      w: (maxC - minC + 1) * cellSize,
      y1: Math.max(0, ev.startY) * cellSize,
      y2: (ev.endY + maxR + 1) * cellSize,
      color: tile.face,
      timer: DROP_TRAIL_MS,
      duration: DROP_TRAIL_MS
    });
    trauma = Math.min(1, trauma + Math.min(0.3, ev.dropped * 0.02));
  }

  function persistIfNeeded(state, force = false) {
    // Sprint is judged on time alone and must not feed the Marathon records.
    if (state.mode !== "marathon") return;
    const beatScore = state.score > highStats.highScore;
    const beatLines = state.lines > highStats.bestLines;
    if (beatScore || beatLines) {
      if (state.score > sessionStartBest && sessionStartBest > 0) {
        newBestAchieved = true;
      } else if (state.score > 0 && sessionStartBest === 0) {
        newBestAchieved = true;
      }
      highStats = {
        ...highStats,
        highScore: Math.max(highStats.highScore, state.score),
        bestLines: Math.max(highStats.bestLines, state.lines)
      };
    }

    if (force || beatScore || beatLines) {
      const updated = safeCall(() => storage?.updateTetris?.(state.score, state.lines));
      if (updated?.tetris) {
        highStats = {
          ...highStats,
          highScore: Math.max(highStats.highScore, Number(updated.tetris.highScore) || 0),
          bestLines: Math.max(highStats.bestLines, Number(updated.tetris.bestLines) || 0)
        };
      }
      safeCall(() => onStatsChange?.());
    }
  }

  function finishSprint(elapsedMs) {
    newBestAchieved = !highStats.bestSprintMs || elapsedMs < highStats.bestSprintMs;
    safeCall(() => storage?.recordSprint?.(elapsedMs));
    if (newBestAchieved) highStats = { ...highStats, bestSprintMs: Math.floor(elapsedMs) };
    playSound("win");
    tokens?.award("tetris-sprint");
    safeCall(() => onStatsChange?.());
  }

  function handleEngineEvents(events, state) {
    let sawClear = false;
    let hardDropped = false;
    for (const ev of events) {
      if (ev.type === "drop") {
        hardDropped = true;
        spawnDropTrail(ev);
        playSound("drop");
      } else if (ev.type === "lock" && !hardDropped) {
        playSound("lock");
      } else if (ev.type === "clear" || ev.type === "tetris") {
        sawClear = true;
        spawnClearEffects(ev);
        playSound(ev.type);
        if (ev.count === 4) tokens?.award("tetris-four");
        if (ev.backToBack) tokens?.award("tetris-b2b");
        if (state.mode === "marathon" && state.lines >= 50) tokens?.award("tetris-fifty");
        if (ev.level > shownLevel) {
          shownLevel = ev.level;
          say(`Level ${ev.level}`, CLEAR_NAMES[ev.count], "#7fe3d4");
        }
      } else if (ev.type === "complete") {
        persistedForGameOver = true;
        finishSprint(ev.elapsedMs);
      }
    }

    if (sawClear) persistIfNeeded(state, false);
    if (state.gameOver && !persistedForGameOver) {
      persistedForGameOver = true;
      trauma = 0.8;
      playSound("gameover");
      persistIfNeeded(state, true);
    }
  }

  function syncHud(state) {
    const sprint = state.mode === "sprint";
    const best = sprint
      ? (highStats.bestSprintMs ? formatSprint(highStats.bestSprintMs) : "–")
      : Math.max(highStats.highScore, state.score).toLocaleString();

    scoreEl.textContent = state.score.toLocaleString();
    highEl.textContent = best;
    bestLabel.textContent = sprint ? "Best time" : "Best";
    levelEl.textContent = String(state.level);
    linesEl.textContent = sprint ? `${Math.min(state.lines, SPRINT_GOAL_LINES)}/${SPRINT_GOAL_LINES}` : String(state.lines);
    timeEl.textContent = formatSprint(state.elapsedMs);
    timeStat.hidden = !sprint;
    levelStat.hidden = sprint;
    comboBadge.hidden = state.combo <= 0;
    comboBadge.textContent = `Combo ×${state.combo}`;

    if (pauseBtn) {
      pauseBtn.textContent = state.paused ? "Resume" : "Pause";
      pauseBtn.disabled = state.gameOver;
    }
    modeButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-mode") === state.mode));
    });

    // Let the last hit and collapse play out before covering the board.
    const settled = collapse === null && hitstop <= 0;
    gameoverOverlay.hidden = !(state.gameOver && settled);
    pauseOverlay.hidden = !(state.paused && !state.gameOver);
    if (state.gameOver) {
      finalTitle.textContent = state.completed ? "40 lines" : "Game over";
      finalMainLabel.textContent = sprint ? "Time" : "Score";
      finalScoreEl.textContent = sprint ? formatSprint(state.elapsedMs) : state.score.toLocaleString();
      finalLinesEl.textContent = String(state.lines);
      finalBestEl.textContent = best;
      newBestPill.hidden = !newBestAchieved;
      otherModeBtn.textContent = sprint ? "Play Marathon" : "Try Sprint";
    }

    const height = stackHeight(state.board);
    boardFrame.classList.toggle("is-danger", height >= 15 && !state.gameOver);
    boardFrame.classList.toggle("is-gameover", state.gameOver && !state.completed);
    safeCall(() => sound?.setIntensity?.(state.paused || state.gameOver ? 0 : Math.max(height / 18, (state.level - 1) / 12)));
  }

  /** For each row now on the board, how far above its resting place it is drawn. */
  function collapseOffsets() {
    const offsets = Array(BOARD_HEIGHT).fill(0);
    if (!collapse) return offsets;
    const progress = 1 - collapse.timer / COLLAPSE_MS;
    const fall = Math.max(0, (progress - COLLAPSE_HANG) / (1 - COLLAPSE_HANG));
    const remaining = 1 - fall * fall;
    const survivors = [];
    for (let r = 0; r < BOARD_HEIGHT; r += 1) {
      if (!collapse.rows.includes(r)) survivors.push(r);
    }
    const added = collapse.rows.length;
    survivors.forEach((oldRow, i) => {
      offsets[i + added] = (oldRow - (i + added)) * cellSize * remaining;
    });
    return offsets;
  }

  function renderClearedRows(g) {
    const progress = 1 - collapse.timer / COLLAPSE_MS;
    const open = Math.min(1, progress / COLLAPSE_HANG);
    if (open >= 1) return;
    const flash = setting("reduceFlashes", false) ? 0.25 : 0.9;
    collapse.rows.forEach((row, i) => {
      for (let c = 0; c < BOARD_WIDTH; c += 1) {
        // The burst opens from the middle of the row outwards.
        if (Math.abs(c - 4.5) / 5 < open) continue;
        drawBlock(g, c * cellSize, row * cellSize, cellSize, collapse.cells[i][c], {
          lit: flash * (1 - open * 0.6)
        });
      }
    });
  }

  function renderPiece(g, state, symbols) {
    if (!state.current) return;
    const { type, rotation, x, y, cells } = state.current;
    if (state.ghostY !== null && state.ghostY > y && !state.gameOver && !collapse) {
      PIECES[type].rotations[rotation].forEach((row, r) => row.forEach((filled, c) => {
        if (filled && state.ghostY + r >= 0) {
          drawGhostBlock(g, (x + c) * cellSize, (state.ghostY + r) * cellSize, cellSize, type);
        }
      }));
    }
    for (const cell of cells) {
      if (cell.y < 0) continue;
      drawBlock(g, cell.x * cellSize, cell.y * cellSize, cellSize, type, {
        symbols,
        alpha: state.gameOver ? 0.5 : 1,
        lit: state.lockProgress * 0.3
      });
    }
  }

  function renderBoard(state) {
    if (!boardCtx) return;
    const g = boardCtx;
    const w = boardCssW;
    const h = boardCssH;
    const symbols = setting("blockSymbols", false);

    g.save();
    drawWell(g, w, h, cellSize, state.level);

    for (const trail of dropTrails) {
      const gradient = g.createLinearGradient(0, trail.y1, 0, trail.y2);
      gradient.addColorStop(0, "rgba(255, 255, 255, 0)");
      gradient.addColorStop(1, trail.color);
      g.globalAlpha = (trail.timer / trail.duration) * 0.35;
      g.fillStyle = gradient;
      g.fillRect(trail.x, trail.y1, trail.w, Math.max(0, trail.y2 - trail.y1));
    }
    g.globalAlpha = 1;

    const offsets = collapseOffsets();
    state.board.forEach((row, r) => row.forEach((cell, c) => {
      if (cell) drawBlock(g, c * cellSize, r * cellSize + offsets[r], cellSize, cell, { symbols });
    }));
    if (collapse) renderClearedRows(g);
    renderPiece(g, state, symbols);

    for (const p of particles) {
      g.globalAlpha = Math.max(0, p.life / p.maxLife);
      g.fillStyle = p.color;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    g.globalAlpha = 1;

    if (floatingText && gameoverOverlay.hidden) {
      const progress = 1 - floatingText.timer / FLOAT_TEXT_MS;
      const pop = 1 + Math.max(0, 0.12 - progress) * 2;
      g.globalAlpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      const y = h * 0.3 - progress * cellSize * 0.8;
      const lines = [
        [floatingText.text, `${Math.round(cellSize * 1.15 * pop)}px Bungee, "Arial Black", sans-serif`, floatingText.color, y],
        [floatingText.sub, `700 ${Math.max(14, Math.round(cellSize * 0.62))}px "Barlow Semi Condensed", sans-serif`, "#f3ead7", y + cellSize * 1.1]
      ];
      for (const [text, font, color, lineY] of lines) {
        if (!text) continue;
        g.font = font;
        g.lineWidth = Math.max(4, cellSize * 0.24);
        g.strokeStyle = "rgba(6, 13, 12, 0.9)";
        g.strokeText(text, w / 2, lineY);
        g.fillStyle = color;
        g.fillText(text, w / 2, lineY);
      }
      g.globalAlpha = 1;
    }
    g.restore();
  }

  function applyShake() {
    const strength = trauma * trauma * 9 * setting("shake", 0.7);
    boardFrame.style.transform = strength < 0.15
      ? ""
      : `translate(${(Math.sin(clock * 0.071) * strength).toFixed(2)}px, ${(Math.sin(clock * 0.093 + 1.7) * strength).toFixed(2)}px)`;
  }

  function renderHold(state) {
    if (!holdCtx) return;
    holdCtx.clearRect(0, 0, holdCssW, holdCssH);
    if (state.hold) {
      drawMiniPiece(holdCtx, state.hold, 0, 0, holdCssW, holdCssH, {
        alpha: state.canHold ? 1 : 0.35,
        symbols: setting("blockSymbols", false)
      });
    }
  }

  function renderNext(state) {
    if (!nextCtx) return;
    nextCtx.clearRect(0, 0, nextCssW, nextCssH);
    const slotW = nextVertical ? nextCssW : nextCssW / PREVIEW_COUNT;
    const slotH = nextVertical ? nextCssH / PREVIEW_COUNT : nextCssH;
    state.next.slice(0, PREVIEW_COUNT).forEach((type, i) => {
      drawMiniPiece(nextCtx, type, nextVertical ? 0 : i * slotW, nextVertical ? i * slotH : 0, slotW, slotH, {
        alpha: i === 0 ? 1 : 0.7,
        symbols: setting("blockSymbols", false)
      });
    });
  }

  function renderAll() {
    if (!mounted) return;
    const state = engine.getState();
    syncHud(state);
    renderBoard(state);
    renderHold(state);
    renderNext(state);
  }

  function updateEffects(dtMs) {
    clock += dtMs;
    if (collapse) {
      collapse.timer -= dtMs;
      if (collapse.timer <= 0) {
        collapse = null;
        trauma = Math.min(1, trauma + 0.12);
      }
    }
    trauma = Math.max(0, trauma - dtMs / 620);
    if (floatingText) {
      floatingText.timer -= dtMs;
      if (floatingText.timer <= 0) floatingText = null;
    }
    if (dropTrails.length > 0) {
      for (let i = dropTrails.length - 1; i >= 0; i -= 1) {
        dropTrails[i].timer -= dtMs;
        if (dropTrails[i].timer <= 0) dropTrails.splice(i, 1);
      }
    }
    if (particles.length > 0) {
      const dtSec = dtMs / 1000;
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const p = particles[i];
        p.life -= dtMs;
        if (p.life <= 0) {
          particles.splice(i, 1);
        } else {
          p.x += p.vx * dtSec;
          p.y += p.vy * dtSec;
          p.vy += 620 * dtSec;
        }
      }
    }
  }

  function releaseKeys() {
    heldLeft.clear();
    heldRight.clear();
    heldDown.clear();
    slideDir = 0;
    stopTouchRepeat();
  }

  function startGame(mode) {
    playSound("click");
    highStats = readTetrisHigh(storage);
    sessionStartBest = highStats.highScore;
    newBestAchieved = false;
    persistedForGameOver = false;
    shownLevel = 1;
    collapse = null;
    hitstop = 0;
    trauma = 0;
    particles = [];
    dropTrails = [];
    floatingText = null;
    engine.restart({ mode });
    if (mode === "sprint") say("Sprint", "Clear 40 lines fast", "#7fe3d4");
    renderAll();
  }

  function pauseGame() {
    if (!mounted) return;
    advance(performance.now());
    releaseKeys();
    const st = engine.getState();
    if (st.paused || st.gameOver) return;
    engine.setPaused(true);
    renderAll();
  }

  /** Slide and soft-drop while keys are held, at a rate we control. */
  function repeatHeldKeys(dtMs) {
    if (slideDir !== 0) {
      slideTimer -= dtMs;
      while (slideTimer <= 0) {
        slideTimer += ARR_MS;
        const moved = slideDir < 0 ? engine.moveLeft() : engine.moveRight();
        if (!moved) break;
      }
    }
    if (heldDown.size > 0) {
      softTimer -= dtMs;
      while (softTimer <= 0) {
        softTimer += SOFT_DROP_MS;
        if (!engine.softDrop()) break;
      }
    }
  }

  function performAction(action) {
    if (!mounted) return;
    advance(performance.now());

    if (action === "restart") {
      startGame(engine.mode);
      return;
    }

    if (action === "mode-marathon" || action === "mode-sprint") {
      startGame(action.slice("mode-".length));
      return;
    }

    if (action === "other-mode") {
      startGame(engine.mode === "sprint" ? "marathon" : "sprint");
      return;
    }

    if (action === "pause") {
      const st = engine.getState();
      if (st.gameOver) return;
      if (engine.togglePause()) releaseKeys();
      playSound("click");
      renderAll();
      return;
    }

    if (action === "resume") {
      if (engine.getState().paused) {
        engine.setPaused(false);
        playSound("click");
        renderAll();
      }
      return;
    }

    if (action === "left") {
      if (engine.moveLeft()) {
        playSound("move");
        coach?.done("tetris-move");
        renderAll();
      }
      return;
    }

    if (action === "right") {
      if (engine.moveRight()) {
        playSound("move");
        coach?.done("tetris-move");
        renderAll();
      }
      return;
    }

    if (action === "soft-drop") {
      if (engine.softDrop()) {
        playSound("move");
        const st = engine.getState();
        persistIfNeeded(st, false);
        renderAll();
      }
      return;
    }

    if (action === "hard-drop") {
      const res = engine.hardDrop();
      if (res.events.length > 0) {
        const st = engine.getState();
        handleEngineEvents(res.events, st);
        persistIfNeeded(st, false);
        coach?.done("tetris-drop");
        renderAll();
      }
      return;
    }

    if (action === "rotate-cw") {
      if (engine.rotateCW()) {
        playSound("rotate");
        coach?.done("tetris-rotate");
        renderAll();
      }
      return;
    }

    if (action === "rotate-ccw") {
      if (engine.rotateCCW()) {
        playSound("rotate");
        coach?.done("tetris-rotate");
        renderAll();
      }
      return;
    }

    if (action === "hold") {
      if (engine.hold()) {
        playSound("click");
        coach?.done("tetris-hold");
        const st = engine.getState();
        if (st.gameOver && !persistedForGameOver) {
          persistedForGameOver = true;
          playSound("gameover");
          persistIfNeeded(st, true);
        }
        renderAll();
      }
    }
  }

  const isLeftKey = ({ code, key }) => code === "ArrowLeft" || code === "KeyA" || key === "a" || key === "A";
  const isRightKey = ({ code, key }) => code === "ArrowRight" || code === "KeyD" || key === "d" || key === "D";
  const isDownKey = ({ code, key }) => code === "ArrowDown" || code === "KeyS" || key === "s" || key === "S";

  function onKeyUp(event) {
    if (!mounted) return;
    advance(performance.now());
    for (const held of [heldLeft, heldRight, heldDown]) held.delete(event.code);
    // Keep sliding while any key for this direction is down; otherwise hand
    // over to the other direction if that one is still held.
    if ((slideDir < 0 ? heldLeft : heldRight).size > 0) return;
    slideDir = heldLeft.size > 0 ? -1 : heldRight.size > 0 ? 1 : 0;
    slideTimer = DAS_MS;
  }

  function onKeyDown(event) {
    if (!mounted) return;
    if (hasSystemModifier(event)) return;
    if (isEditableTarget(event.target)) return;

    const code = event.code;
    const key = event.key;

    if (
      (code === "Space" || code === "Enter") &&
      event.target?.closest?.("button, a, [role='button']")
    ) {
      return;
    }

    const isNavKey =
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ArrowDown" ||
      code === "ArrowUp" ||
      code === "Space";

    if (isNavKey) {
      event.preventDefault();
    }

    if (event.repeat) return;
    advance(performance.now());

    if (isLeftKey(event)) {
      heldLeft.add(code);
      slideDir = -1;
      slideTimer = DAS_MS;
      performAction("left");
    } else if (isRightKey(event)) {
      heldRight.add(code);
      slideDir = 1;
      slideTimer = DAS_MS;
      performAction("right");
    } else if (isDownKey(event)) {
      heldDown.add(code);
      softTimer = SOFT_DROP_MS;
      performAction("soft-drop");
    } else if (code === "ArrowUp" || code === "KeyX" || key === "x" || key === "X") {
      performAction("rotate-cw");
    } else if (code === "KeyZ" || key === "z" || key === "Z") {
      performAction("rotate-ccw");
    } else if (code === "Space") {
      performAction("hard-drop");
    } else if (code === "KeyC" || key === "c" || key === "C" || code === "ShiftLeft" || code === "ShiftRight" || key === "Shift") {
      performAction("hold");
    } else if (code === "KeyP" || key === "p" || key === "P") {
      performAction("pause");
    } else if (code === "KeyR" || key === "r" || key === "R") {
      performAction("restart");
    }
  }

  function onResize() {
    if (!mounted) return;
    layoutCanvases();
    renderAll();
  }

  function onVisibilityChange() {
    if (!mounted) return;
    if (document.hidden) pauseGame();
  }

  const buttonListeners = [];
  root.querySelectorAll("[data-action]").forEach((btn) => {
    const action = btn.getAttribute("data-action");
    const handler = (event) => {
      performAction(action);
      releasePointerFocus(event);
    };
    btn.addEventListener("click", handler);
    buttonListeners.push({ el: btn, type: "click", handler });
  });

  const repeatableTouch = new Set(["left", "right", "soft-drop"]);
  let repeatTimeout = null;
  let repeatInterval = null;
  let activePointerBtn = null;

  function stopTouchRepeat() {
    clearTrackedTimeout(repeatTimeout);
    clearTrackedInterval(repeatInterval);
    repeatTimeout = null;
    repeatInterval = null;
    if (activePointerBtn) {
      activePointerBtn.classList.remove("is-pressed");
      activePointerBtn = null;
    }
  }

  const touchResetters = [];

  function onGlobalPointerEnd(e) {
    stopTouchRepeat();
    if (e?.type === "pointercancel") {
      for (const reset of touchResetters) reset();
    }
  }

  root.querySelectorAll("[data-touch]").forEach((btn) => {
    const action = btn.getAttribute("data-touch");
    let pointerHandled = false;

    const resetPointerHandled = () => { pointerHandled = false; };
    touchResetters.push(resetPointerHandled);

    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      pointerHandled = true;
      stopTouchRepeat();
      btn.classList.add("is-pressed");
      activePointerBtn = btn;
      performAction(action);

      if (mounted && repeatableTouch.has(action)) {
        repeatTimeout = trackTimeout(() => {
          repeatInterval = trackInterval(() => performAction(action), TOUCH_REPEAT_INTERVAL_MS);
        }, TOUCH_REPEAT_DELAY_MS);
      }
    };

    const onClick = (e) => {
      // The browser may release implicit pointer capture before dispatching
      // click. Retain the pointerdown latch until click consumes it; keyboard
      // activation (detail = 0) must never be suppressed.
      const suppress = pointerHandled && Boolean(e && e.detail !== 0);
      pointerHandled = false;
      if (suppress) return;
      performAction(action);
    };

    const onPointerCancel = () => {
      stopTouchRepeat();
      resetPointerHandled();
    };

    const onLostPointerCapture = () => {
      // Lost capture also happens on an ordinary touch release, before click.
      // Stop repeat without clearing the dedup latch.
      stopTouchRepeat();
    };

    btn.addEventListener("pointerdown", onPointerDown);
    btn.addEventListener("pointercancel", onPointerCancel);
    btn.addEventListener("lostpointercapture", onLostPointerCapture);
    btn.addEventListener("click", onClick);
    buttonListeners.push({ el: btn, type: "pointerdown", handler: onPointerDown });
    buttonListeners.push({ el: btn, type: "pointercancel", handler: onPointerCancel });
    buttonListeners.push({ el: btn, type: "lostpointercapture", handler: onLostPointerCapture });
    buttonListeners.push({ el: btn, type: "click", handler: onClick });
  });

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", pauseGame);
  window.addEventListener("resize", onResize);
  window.addEventListener("pointerup", onGlobalPointerEnd);
  window.addEventListener("pointercancel", onGlobalPointerEnd);
  document.addEventListener("visibilitychange", onVisibilityChange);

  /**
   * Bring the game up to `now`. Runs every frame and before each input, so the
   * Sprint clock covers all active time up to the exact key press. Hitstop
   * holds the effects only, never the clock or the piece.
   */
  function advance(now) {
    if (lastFrameTime === 0) return;
    // A frame's timestamp can be slightly older than an input handled before it.
    const rawDt = Math.max(0, now - lastFrameTime);
    lastFrameTime += rawDt;
    const dtMs = Math.min(100, rawDt);

    const scoreBefore = engine.score;
    engine.addElapsed(rawDt - dtMs);
    repeatHeldKeys(dtMs);
    const tickResult = engine.tick(dtMs);
    if (tickResult.events.length > 0) {
      handleEngineEvents(tickResult.events, engine.getState());
    } else if (engine.score !== scoreBefore) {
      persistIfNeeded(engine.getState(), false);
    }
    if (engine.paused) return;
    const held = Math.min(hitstop, dtMs);
    hitstop -= held;
    updateEffects(dtMs - held);
  }

  function frame(now) {
    if (!mounted) return;
    if (lastFrameTime === 0) lastFrameTime = now;
    advance(now);
    applyShake();
    renderAll();

    rafId = requestAnimationFrame(frame);
  }

  layoutCanvases();
  renderAll();
  rafId = requestAnimationFrame(frame);

  return {
    pause: pauseGame,
    unmount() {
      if (!mounted) return;
      mounted = false;
      stopTouchRepeat();
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      activeTimers.forEach((id) => {
        clearTimeout(id);
        clearInterval(id);
      });
      activeTimers.clear();

      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", pauseGame);
      coach?.destroy();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointerup", onGlobalPointerEnd);
      window.removeEventListener("pointercancel", onGlobalPointerEnd);
      document.removeEventListener("visibilitychange", onVisibilityChange);

      for (let i = 0; i < buttonListeners.length; i += 1) {
        const { el, type, handler } = buttonListeners[i];
        el.removeEventListener(type, handler);
      }

      container.innerHTML = "";
    }
  };
}
