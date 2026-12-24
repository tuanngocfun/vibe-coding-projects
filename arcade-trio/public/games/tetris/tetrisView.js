import {
  TetrisEngine,
  BOARD_WIDTH,
  BOARD_HEIGHT,
  PIECES,
  PIECE_COLORS
} from "./tetrisEngine.js";

const PREVIEW_COUNT = 3;
const CLEAR_FLASH_MS = 260;
const DROP_TRAIL_MS = 180;
const FLOAT_TEXT_MS = 780;
const TOUCH_REPEAT_DELAY_MS = 175;
const TOUCH_REPEAT_INTERVAL_MS = 58;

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
    bestLines: Number(stats?.tetris?.bestLines) || 0
  };
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBlock(ctx, px, py, size, type, alpha = 1, glow = false) {
  const palette = PIECE_COLORS[type] || PIECE_COLORS.I;
  const inset = Math.max(1, size * 0.055);
  const x = px + inset;
  const y = py + inset;
  const s = size - inset * 2;
  const r = Math.max(2, s * 0.18);

  ctx.save();
  ctx.globalAlpha = alpha;

  if (glow) {
    ctx.shadowColor = palette.glow;
    ctx.shadowBlur = Math.max(6, size * 0.42);
  }

  const grad = ctx.createLinearGradient(x, y, x + s, y + s);
  grad.addColorStop(0, palette.light);
  grad.addColorStop(0.22, palette.base);
  grad.addColorStop(0.82, palette.base);
  grad.addColorStop(1, palette.dark);
  roundedRectPath(ctx, x, y, s, s, r);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.shadowBlur = 0;

  const inner = Math.max(2, s * 0.18);
  if (s > inner * 2 + 2) {
    roundedRectPath(ctx, x + inner, y + inner, s - inner * 2, s - inner * 2, Math.max(1, r * 0.5));
    ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
    ctx.fill();
  }

  ctx.beginPath();
  ctx.moveTo(x + r, y + 1);
  ctx.lineTo(x + s - r, y + 1);
  ctx.moveTo(x + 1, y + s - r);
  ctx.lineTo(x + 1, y + r);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = Math.max(1, size * 0.045);
  ctx.stroke();

  roundedRectPath(ctx, x, y, s, s, r);
  ctx.strokeStyle = palette.light;
  ctx.globalAlpha = alpha * 0.65;
  ctx.lineWidth = Math.max(0.75, size * 0.035);
  ctx.stroke();

  ctx.restore();
}

function drawGhostBlock(ctx, px, py, size, type) {
  const palette = PIECE_COLORS[type] || PIECE_COLORS.I;
  const inset = Math.max(1.5, size * 0.08);
  const x = px + inset;
  const y = py + inset;
  const s = size - inset * 2;
  const r = Math.max(2, s * 0.16);

  ctx.save();
  roundedRectPath(ctx, x, y, s, s, r);
  ctx.fillStyle = palette.glow;
  ctx.globalAlpha = 0.14;
  ctx.fill();

  ctx.globalAlpha = 0.72;
  ctx.strokeStyle = palette.base;
  ctx.lineWidth = Math.max(1.2, size * 0.055);
  ctx.setLineDash([Math.max(3, size * 0.14), Math.max(2, size * 0.1)]);
  roundedRectPath(ctx, x, y, s, s, r);
  ctx.stroke();
  ctx.restore();
}

function getPieceTightBounds(type) {
  const matrix = PIECES[type].rotations[0];
  let minR = matrix.length;
  let maxR = -1;
  let minC = matrix[0].length;
  let maxC = -1;
  for (let r = 0; r < matrix.length; r += 1) {
    for (let c = 0; c < matrix[r].length; c += 1) {
      if (matrix[r][c]) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }
  return {
    matrix,
    minR,
    minC,
    rows: maxR - minR + 1,
    cols: maxC - minC + 1
  };
}

function drawMiniPiece(ctx, type, boxX, boxY, boxW, boxH, alpha = 1) {
  if (!type || !PIECES[type]) return;
  const { matrix, minR, minC, rows, cols } = getPieceTightBounds(type);
  const cellSize = Math.floor(Math.min((boxW - 10) / 4, (boxH - 8) / 2.6, 20));
  const pieceW = cols * cellSize;
  const pieceH = rows * cellSize;
  const startX = boxX + (boxW - pieceW) / 2;
  const startY = boxY + (boxH - pieceH) / 2;

  for (let r = minR; r < minR + rows; r += 1) {
    for (let c = minC; c < minC + cols; c += 1) {
      if (matrix[r][c]) {
        drawBlock(
          ctx,
          startX + (c - minC) * cellSize,
          startY + (r - minR) * cellSize,
          cellSize,
          type,
          alpha,
          alpha > 0.8
        );
      }
    }
  }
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
  const onStatsChange = ctx?.onStatsChange;

  const engine = new TetrisEngine();
  let highStats = readTetrisHigh(storage);
  let sessionStartBest = highStats.highScore;
  let newBestAchieved = false;
  let persistedForGameOver = false;

  // Visual effects state
  let flashRows = [];
  let flashTimer = 0;
  let particles = [];
  let dropTrails = [];
  let floatingText = null;
  let boardShake = 0;

  // Sizing state
  let boardCssW = 300;
  let boardCssH = 600;
  let cellSize = 30;
  let nextCssW = 108;
  let nextCssH = 198;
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
        <span class="tetris-key-hint">C / Shift</span>
      </aside>

      <section class="tetris-panel tetris-stats-panel" aria-label="Game statistics">
        <div class="tetris-stat">
          <span class="tetris-stat-label">Score</span>
          <span class="tetris-stat-value tetris-stat-accent" data-testid="tetris-score">0</span>
        </div>
        <div class="tetris-stat">
          <span class="tetris-stat-label">Best</span>
          <span class="tetris-stat-value" data-testid="tetris-high">${highStats.highScore.toLocaleString()}</span>
        </div>
        <div class="tetris-stat">
          <span class="tetris-stat-label">Level</span>
          <span class="tetris-stat-value" data-testid="tetris-level">1</span>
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
              <div class="tetris-overlay-kicker">Paused</div>
              <h2 class="tetris-overlay-title">Take a Breath</h2>
              <p class="tetris-overlay-sub">Press <kbd>P</kbd> or tap Resume to keep stacking.</p>
              <div class="tetris-overlay-actions">
                <button type="button" class="tetris-btn tetris-btn-primary" data-action="resume">Resume</button>
                <button type="button" class="tetris-btn" data-action="restart">Restart</button>
              </div>
            </div>
          </div>

          <div class="tetris-overlay tetris-overlay-gameover" data-role="gameover-overlay" hidden>
            <div class="tetris-overlay-card">
              <div class="tetris-overlay-kicker tetris-kicker-danger">Stack Out</div>
              <h2 class="tetris-overlay-title">Game Over</h2>
              <div class="tetris-newbest-pill" data-role="newbest-pill" hidden>★ New Best!</div>
              <dl class="tetris-final-grid">
                <div><dt>Score</dt><dd data-role="final-score">0</dd></div>
                <div><dt>Lines</dt><dd data-role="final-lines">0</dd></div>
                <div><dt>Best</dt><dd data-role="final-best">0</dd></div>
              </dl>
              <div class="tetris-overlay-actions">
                <button type="button" class="tetris-btn tetris-btn-primary" data-action="restart">Play Again</button>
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
          <button type="button" class="tetris-btn tetris-btn-primary" data-action="pause">Pause</button>
          <button type="button" class="tetris-btn" data-action="restart">Restart</button>
        </div>
        <div class="tetris-legend" aria-label="Keyboard controls">
          <div><kbd>←</kbd><kbd>→</kbd> <span>Move</span></div>
          <div><kbd>↑</kbd><kbd>X</kbd> <span>Rotate CW</span></div>
          <div><kbd>Z</kbd> <span>Rotate CCW</span></div>
          <div><kbd>↓</kbd><kbd>S</kbd> <span>Soft Drop</span></div>
          <div><kbd>Space</kbd> <span>Hard Drop</span></div>
          <div><kbd>C</kbd><kbd>Shift</kbd> <span>Hold</span></div>
          <div><kbd>P</kbd> <span>Pause</span></div>
          <div><kbd>R</kbd> <span>Restart</span></div>
        </div>
      </section>

      <div class="tetris-touch-bar" role="group" aria-label="Touch game controls">
        <div class="tetris-touch-row tetris-touch-row-top">
          <button type="button" class="tetris-touch-btn" data-touch="hold" aria-label="Hold piece">
            <span class="tetris-touch-icon">⇄</span>
            <span class="tetris-touch-label">Hold</span>
          </button>
          <button type="button" class="tetris-touch-btn" data-touch="rotate-ccw" aria-label="Rotate counter-clockwise">
            <span class="tetris-touch-icon">↺</span>
            <span class="tetris-touch-label">CCW</span>
          </button>
          <button type="button" class="tetris-touch-btn" data-touch="rotate-cw" aria-label="Rotate clockwise">
            <span class="tetris-touch-icon">↻</span>
            <span class="tetris-touch-label">CW</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-accent" data-touch="hard-drop" aria-label="Hard drop">
            <span class="tetris-touch-icon">⤓</span>
            <span class="tetris-touch-label">Drop</span>
          </button>
        </div>
        <div class="tetris-touch-row tetris-touch-row-bottom">
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="left" aria-label="Move left">
            <span class="tetris-touch-icon">◀</span>
            <span class="tetris-touch-label">Left</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="soft-drop" aria-label="Soft drop">
            <span class="tetris-touch-icon">▼</span>
            <span class="tetris-touch-label">Soft</span>
          </button>
          <button type="button" class="tetris-touch-btn tetris-touch-move" data-touch="right" aria-label="Move right">
            <span class="tetris-touch-icon">▶</span>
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

  function playSound(name) {
    safeCall(() => sound?.play?.(name));
  }

  function layoutCanvases() {
    if (!mounted || !mainCanvas || !holdCanvas || !nextCanvas) return;
    const vw = globalThis.innerWidth || 1024;
    const vh = globalThis.innerHeight || 768;
    const isMobile = vw <= 760;

    let maxW;
    let maxH;
    if (isMobile) {
      maxW = Math.min(vw - 36, 320);
      maxH = Math.max(320, Math.min(vh - 300, 540));
    } else {
      maxW = Math.min(340, vw - 360);
      maxH = Math.max(440, Math.min(vh - 150, 640));
    }

    cellSize = Math.max(15, Math.floor(Math.min(maxW / BOARD_WIDTH, maxH / BOARD_HEIGHT)));
    boardCssW = cellSize * BOARD_WIDTH;
    boardCssH = cellSize * BOARD_HEIGHT;
    boardCtx = configureHiDPICanvas(mainCanvas, boardCssW, boardCssH);

    if (isMobile) {
      const nextBox = nextCanvas.parentElement;
      const measuredNextW =
        nextBox && nextBox.clientWidth > 0 ? nextBox.clientWidth - 10 : vw - 152;
      nextCssW = Math.min(152, Math.max(96, Math.floor(measuredNextW)));
      nextCssH = 46;
      holdCtx = configureHiDPICanvas(holdCanvas, 68, 46);
      nextCtx = configureHiDPICanvas(nextCanvas, nextCssW, nextCssH);
    } else {
      nextCssW = 108;
      nextCssH = 198;
      holdCtx = configureHiDPICanvas(holdCanvas, 108, 72);
      nextCtx = configureHiDPICanvas(nextCanvas, nextCssW, nextCssH);
    }
  }

  function spawnClearEffects(rows, count, combo) {
    flashRows = rows.slice();
    flashTimer = CLEAR_FLASH_MS;
    boardShake = Math.min(7, 1.8 + count * 1.15);

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const py = (r + 0.5) * cellSize;
      for (let c = 0; c < BOARD_WIDTH; c += 1) {
        const px = (c + 0.5) * cellSize;
        for (let k = 0; k < 2; k += 1) {
          const angle = (Math.random() - 0.5) * Math.PI * 1.4;
          const speed = 55 + Math.random() * 140;
          particles.push({
            x: px,
            y: py,
            vx: Math.cos(angle) * speed * (Math.random() < 0.5 ? -1 : 1),
            vy: -30 + Math.sin(angle) * speed * 0.65,
            size: 2.2 + Math.random() * 3.2,
            color: count === 4 ? "#22d3ee" : "#e0f2fe",
            life: 320 + Math.random() * 240,
            maxLife: 560
          });
        }
      }
    }

    let text = "";
    let color = "#22d3ee";
    if (count === 4) {
      text = "TETRIS!";
      color = "#22d3ee";
    } else if (count === 3) {
      text = "TRIPLE";
      color = "#c084fc";
    } else if (count === 2) {
      text = "DOUBLE";
      color = "#34d399";
    } else if (count === 1) {
      text = "SINGLE";
      color = "#bae6fd";
    }

    floatingText = {
      text,
      sub: combo > 0 ? `COMBO ×${combo}` : "",
      color,
      timer: FLOAT_TEXT_MS,
      duration: FLOAT_TEXT_MS
    };
  }

  function spawnDropTrail(ev) {
    if (!ev || ev.dropped <= 0) return;
    const palette = PIECE_COLORS[ev.pieceType] || PIECE_COLORS.I;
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
      color: palette.base,
      timer: DROP_TRAIL_MS,
      duration: DROP_TRAIL_MS
    });
    boardShake = Math.max(boardShake, Math.min(3.5, ev.dropped * 0.25));
  }

  function persistIfNeeded(state, force = false) {
    const beatScore = state.score > highStats.highScore;
    const beatLines = state.lines > highStats.bestLines;
    if (beatScore || beatLines) {
      if (state.score > sessionStartBest && sessionStartBest > 0) {
        newBestAchieved = true;
      } else if (state.score > 0 && sessionStartBest === 0) {
        newBestAchieved = true;
      }
      highStats = {
        highScore: Math.max(highStats.highScore, state.score),
        bestLines: Math.max(highStats.bestLines, state.lines)
      };
    }

    if (force || beatScore || beatLines) {
      const updated = safeCall(() => storage?.updateTetris?.(state.score, state.lines));
      if (updated?.tetris) {
        highStats = {
          highScore: Math.max(highStats.highScore, Number(updated.tetris.highScore) || 0),
          bestLines: Math.max(highStats.bestLines, Number(updated.tetris.bestLines) || 0)
        };
      }
      safeCall(() => onStatsChange?.());
    }
  }

  function handleEngineEvents(events, state) {
    let sawClear = false;
    let sawGameOver = false;

    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      if (ev.type === "drop") {
        spawnDropTrail(ev);
        playSound("drop");
      } else if (ev.type === "clear") {
        sawClear = true;
        spawnClearEffects(ev.rows, ev.count, ev.combo);
        playSound("clear");
      } else if (ev.type === "tetris") {
        sawClear = true;
        spawnClearEffects(ev.rows, ev.count, ev.combo);
        playSound("tetris");
      } else if (ev.type === "gameover") {
        sawGameOver = true;
      }
    }

    if (sawClear) {
      persistIfNeeded(state, false);
    }
    if (sawGameOver || (state.gameOver && !persistedForGameOver)) {
      persistedForGameOver = true;
      playSound("gameover");
      persistIfNeeded(state, true);
    }
  }

  function syncHud(state) {
    scoreEl.textContent = state.score.toLocaleString();
    highEl.textContent = Math.max(highStats.highScore, state.score).toLocaleString();
    levelEl.textContent = String(state.level);
    linesEl.textContent = String(state.lines);

    if (state.combo > 0) {
      comboBadge.hidden = false;
      comboBadge.textContent = `Combo ×${state.combo}`;
    } else {
      comboBadge.hidden = true;
    }

    if (pauseBtn) {
      pauseBtn.textContent = state.paused ? "Resume" : "Pause";
      pauseBtn.disabled = state.gameOver;
    }

    if (state.gameOver) {
      pauseOverlay.hidden = true;
      gameoverOverlay.hidden = false;
      finalScoreEl.textContent = state.score.toLocaleString();
      finalLinesEl.textContent = String(state.lines);
      finalBestEl.textContent = Math.max(highStats.highScore, state.score).toLocaleString();
      newBestPill.hidden = !newBestAchieved;
    } else if (state.paused) {
      gameoverOverlay.hidden = true;
      pauseOverlay.hidden = false;
    } else {
      pauseOverlay.hidden = true;
      gameoverOverlay.hidden = true;
    }

    if (boardFrame) {
      boardFrame.classList.toggle("is-paused", state.paused && !state.gameOver);
      boardFrame.classList.toggle("is-gameover", state.gameOver);
    }
  }

  function renderBoard(state) {
    if (!boardCtx) return;
    const g = boardCtx;
    const w = boardCssW;
    const h = boardCssH;

    g.save();
    g.clearRect(0, 0, w, h);

    if (boardShake > 0.2) {
      const sx = (Math.random() - 0.5) * boardShake;
      const sy = (Math.random() - 0.5) * boardShake;
      g.translate(sx, sy);
    }

    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#050a16");
    bg.addColorStop(0.5, "#070f20");
    bg.addColorStop(1, "#040812");
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);

    const glowGrad = g.createRadialGradient(w * 0.5, h * 0.12, 8, w * 0.5, h * 0.12, w * 0.85);
    glowGrad.addColorStop(0, "rgba(34, 211, 238, 0.08)");
    glowGrad.addColorStop(1, "rgba(34, 211, 238, 0)");
    g.fillStyle = glowGrad;
    g.fillRect(0, 0, w, h);

    g.strokeStyle = "rgba(148, 163, 184, 0.085)";
    g.lineWidth = 1;
    g.beginPath();
    for (let c = 1; c < BOARD_WIDTH; c += 1) {
      const x = Math.round(c * cellSize) + 0.5;
      g.moveTo(x, 0);
      g.lineTo(x, h);
    }
    for (let r = 1; r < BOARD_HEIGHT; r += 1) {
      const y = Math.round(r * cellSize) + 0.5;
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
    g.stroke();

    for (let i = 0; i < dropTrails.length; i += 1) {
      const tr = dropTrails[i];
      const t = tr.timer / tr.duration;
      const trailGrad = g.createLinearGradient(0, tr.y1, 0, tr.y2);
      trailGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
      trailGrad.addColorStop(1, tr.color);
      g.save();
      g.globalAlpha = t * 0.28;
      g.fillStyle = trailGrad;
      g.fillRect(tr.x, tr.y1, tr.w, Math.max(0, tr.y2 - tr.y1));
      g.restore();
    }

    for (let r = 0; r < BOARD_HEIGHT; r += 1) {
      for (let c = 0; c < BOARD_WIDTH; c += 1) {
        const cell = state.board[r][c];
        if (cell) {
          drawBlock(g, c * cellSize, r * cellSize, cellSize, cell, 1, false);
        }
      }
    }

    if (state.current && state.ghostY !== null && !state.gameOver) {
      const { type, rotation, x, y } = state.current;
      if (state.ghostY > y) {
        const matrix = PIECES[type].rotations[rotation];
        for (let r = 0; r < matrix.length; r += 1) {
          for (let c = 0; c < matrix[r].length; c += 1) {
            if (!matrix[r][c]) continue;
            const gy = state.ghostY + r;
            if (gy >= 0 && gy < BOARD_HEIGHT) {
              drawGhostBlock(g, (x + c) * cellSize, gy * cellSize, cellSize, type);
            }
          }
        }
      }
    }

    if (state.current) {
      const { type, cells } = state.current;
      for (let i = 0; i < cells.length; i += 1) {
        const c = cells[i];
        if (c.y >= 0 && c.y < BOARD_HEIGHT) {
          drawBlock(g, c.x * cellSize, c.y * cellSize, cellSize, type, state.gameOver ? 0.55 : 1, true);
        }
      }
    }

    if (flashTimer > 0 && flashRows.length > 0) {
      const t = flashTimer / CLEAR_FLASH_MS;
      g.save();
      for (let i = 0; i < flashRows.length; i += 1) {
        const py = flashRows[i] * cellSize;
        g.fillStyle = `rgba(224, 242, 254, ${Math.min(0.95, t * 1.15)})`;
        g.fillRect(0, py, w, cellSize);
        g.fillStyle = `rgba(34, 211, 238, ${t * 0.7})`;
        g.fillRect(0, py - 2, w, cellSize + 4);
      }
      g.restore();
    }

    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      g.save();
      g.globalAlpha = alpha;
      g.fillStyle = p.color;
      g.shadowColor = p.color;
      g.shadowBlur = 6;
      g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      g.restore();
    }

    if (floatingText && floatingText.timer > 0 && floatingText.text) {
      const progress = 1 - floatingText.timer / floatingText.duration;
      const alpha = progress < 0.7 ? 1 : Math.max(0, 1 - (progress - 0.7) / 0.3);
      const yPos = h * 0.44 - progress * 26;
      g.save();
      g.globalAlpha = alpha;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `900 ${Math.max(18, Math.round(cellSize * 0.85))}px ui-sans-serif, system-ui, sans-serif`;
      g.shadowColor = floatingText.color;
      g.shadowBlur = 16;
      g.fillStyle = "#f8fafc";
      g.fillText(floatingText.text, w / 2, yPos);
      if (floatingText.sub) {
        g.font = `800 ${Math.max(11, Math.round(cellSize * 0.46))}px ui-monospace, monospace`;
        g.fillStyle = floatingText.color;
        g.fillText(floatingText.sub, w / 2, yPos + Math.max(18, cellSize * 0.72));
      }
      g.restore();
    }

    g.restore();
  }

  function renderHold(state) {
    if (!holdCtx) return;
    const isMobile = (globalThis.innerWidth || 1024) <= 760;
    const w = isMobile ? 68 : 108;
    const h = isMobile ? 46 : 72;
    holdCtx.clearRect(0, 0, w, h);
    if (state.hold) {
      drawMiniPiece(holdCtx, state.hold, 0, 0, w, h, state.canHold ? 1 : 0.38);
    }
  }

  function renderNext(state) {
    if (!nextCtx) return;
    const isMobile = (globalThis.innerWidth || 1024) <= 760;
    const w = nextCssW;
    const h = nextCssH;
    nextCtx.clearRect(0, 0, w, h);

    const queue = state.next.slice(0, PREVIEW_COUNT);
    if (isMobile) {
      const slotW = w / PREVIEW_COUNT;
      for (let i = 0; i < queue.length; i += 1) {
        drawMiniPiece(nextCtx, queue[i], i * slotW, 0, slotW, h, i === 0 ? 1 : 0.8);
      }
    } else {
      const slotH = h / PREVIEW_COUNT;
      for (let i = 0; i < queue.length; i += 1) {
        drawMiniPiece(nextCtx, queue[i], 0, i * slotH, w, slotH, i === 0 ? 1 : 0.82);
        if (i < queue.length - 1) {
          nextCtx.strokeStyle = "rgba(148, 163, 184, 0.12)";
          nextCtx.lineWidth = 1;
          nextCtx.beginPath();
          nextCtx.moveTo(12, Math.round((i + 1) * slotH) + 0.5);
          nextCtx.lineTo(w - 12, Math.round((i + 1) * slotH) + 0.5);
          nextCtx.stroke();
        }
      }
    }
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
    if (flashTimer > 0) {
      flashTimer = Math.max(0, flashTimer - dtMs);
      if (flashTimer === 0) flashRows = [];
    }
    if (boardShake > 0) {
      boardShake = Math.max(0, boardShake - dtMs * 0.032);
    }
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
          p.vy += 280 * dtSec;
        }
      }
    }
  }

  function performAction(action) {
    if (!mounted) return;

    if (action === "restart") {
      playSound("click");
      highStats = readTetrisHigh(storage);
      sessionStartBest = highStats.highScore;
      newBestAchieved = false;
      persistedForGameOver = false;
      flashRows = [];
      flashTimer = 0;
      particles = [];
      dropTrails = [];
      floatingText = null;
      boardShake = 0;
      engine.restart();
      renderAll();
      return;
    }

    if (action === "pause") {
      const st = engine.getState();
      if (st.gameOver) return;
      engine.togglePause();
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
        renderAll();
      }
      return;
    }

    if (action === "right") {
      if (engine.moveRight()) {
        playSound("move");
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
        renderAll();
      }
      return;
    }

    if (action === "rotate-cw") {
      if (engine.rotateCW()) {
        playSound("rotate");
        renderAll();
      }
      return;
    }

    if (action === "rotate-ccw") {
      if (engine.rotateCCW()) {
        playSound("rotate");
        renderAll();
      }
      return;
    }

    if (action === "hold") {
      if (engine.hold()) {
        playSound("click");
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

  function onKeyDown(event) {
    if (!mounted) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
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

    if (event.repeat && (
      code === "ArrowUp" ||
      code === "Space" ||
      code === "KeyX" ||
      code === "KeyZ" ||
      code === "KeyC" ||
      code === "ShiftLeft" ||
      code === "ShiftRight" ||
      code === "KeyP" ||
      code === "KeyR"
    )) {
      return;
    }

    if (code === "ArrowLeft" || code === "KeyA" || key === "a" || key === "A") {
      performAction("left");
    } else if (code === "ArrowRight" || code === "KeyD" || key === "d" || key === "D") {
      performAction("right");
    } else if (code === "ArrowDown" || code === "KeyS" || key === "s" || key === "S") {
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
    if (document.hidden) {
      const st = engine.getState();
      if (!st.paused && !st.gameOver) {
        engine.setPaused(true);
        renderAll();
      }
    }
  }

  const buttonListeners = [];
  root.querySelectorAll("[data-action]").forEach((btn) => {
    const action = btn.getAttribute("data-action");
    const handler = () => performAction(action);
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

  function resetAllTouchPointers(immediate, eventTarget = null) {
    for (let i = 0; i < touchResetters.length; i += 1) {
      touchResetters[i](immediate, eventTarget);
    }
  }

  function onGlobalPointerEnd(e) {
    stopTouchRepeat();
    if (e?.type === "pointercancel") {
      resetAllTouchPointers(true);
    } else {
      resetAllTouchPointers(false, e?.target);
    }
  }

  root.querySelectorAll("[data-touch]").forEach((btn) => {
    const action = btn.getAttribute("data-touch");
    let pointerHandled = false;
    let pointerResetTimer = null;

    const clearPointerResetTimer = () => {
      if (pointerResetTimer !== null) {
        clearTrackedTimeout(pointerResetTimer);
        pointerResetTimer = null;
      }
    };

    const resetPointerHandled = (immediate = true, eventTarget = null) => {
      clearPointerResetTimer();
      const isOutside =
        eventTarget &&
        (typeof Node === "undefined" ||
          !(eventTarget instanceof Node) ||
          !btn.contains(eventTarget));
      if (immediate || isOutside) {
        pointerHandled = false;
      } else if (pointerHandled) {
        pointerResetTimer = trackTimeout(() => {
          pointerResetTimer = null;
          pointerHandled = false;
        }, 0);
      }
    };

    touchResetters.push(resetPointerHandled);

    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      clearPointerResetTimer();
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
      clearPointerResetTimer();
      const suppress = pointerHandled && Boolean(e && e.detail !== 0);
      pointerHandled = false;
      if (suppress) return;
      performAction(action);
    };

    const onPointerCancel = () => {
      stopTouchRepeat();
      resetPointerHandled(true);
    };

    const onLostPointerCapture = () => {
      stopTouchRepeat();
      resetPointerHandled(true);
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
  window.addEventListener("resize", onResize);
  window.addEventListener("pointerup", onGlobalPointerEnd);
  window.addEventListener("pointercancel", onGlobalPointerEnd);
  document.addEventListener("visibilitychange", onVisibilityChange);

  function frame(now) {
    if (!mounted) return;
    if (lastFrameTime === 0) lastFrameTime = now;
    const rawDt = now - lastFrameTime;
    lastFrameTime = now;
    const dtMs = Math.min(100, Math.max(0, rawDt));

    const tickResult = engine.tick(dtMs);
    if (tickResult.events.length > 0) {
      handleEngineEvents(tickResult.events, engine.getState());
    }
    updateEffects(dtMs);
    renderAll();

    rafId = requestAnimationFrame(frame);
  }

  layoutCanvases();
  renderAll();
  rafId = requestAnimationFrame(frame);

  return {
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
