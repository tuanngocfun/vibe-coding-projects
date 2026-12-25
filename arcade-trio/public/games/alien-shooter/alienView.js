import {
  AlienEngine,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  POWERUP_DURATIONS,
  WAVE_BANNER_DURATION
} from "./alienEngine.js";
import { hasSystemModifier, releasePointerFocus } from "../../js/input.js";

function createStarfield() {
  let seed = 0x5f3759df;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };

  const layers = [
    { count: 48, speed: 20, sizeMin: 0.9, sizeMax: 1.5, alpha: 0.42, colors: ["#94a3b8", "#c4b5fd", "#e2e8f0"] },
    { count: 32, speed: 46, sizeMin: 1.2, sizeMax: 2.1, alpha: 0.68, colors: ["#e2e8f0", "#a78bfa", "#6ee7b7"] },
    { count: 16, speed: 92, sizeMin: 1.6, sizeMax: 2.6, alpha: 0.88, colors: ["#f8fafc", "#34d399", "#22d3ee"] }
  ];

  const stars = [];
  for (const layer of layers) {
    for (let i = 0; i < layer.count; i += 1) {
      stars.push({
        x: rand() * WORLD_WIDTH,
        y: rand() * WORLD_HEIGHT,
        size: layer.sizeMin + rand() * (layer.sizeMax - layer.sizeMin),
        speed: layer.speed * (0.8 + rand() * 0.4),
        alpha: layer.alpha * (0.65 + rand() * 0.35),
        twinkleOffset: rand() * Math.PI * 2,
        twinkleSpeed: 1.5 + rand() * 3,
        color: layer.colors[Math.floor(rand() * layer.colors.length)]
      });
    }
  }
  return stars;
}

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = String(target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(target.isContentEditable);
}

function renderLivesIcons(lives, maxLives) {
  let html = "";
  for (let i = 0; i < maxLives; i += 1) {
    html += `<span class="alien-life-pip${i < lives ? " is-full" : ""}" aria-hidden="true"></span>`;
  }
  return html;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function mount(container, ctx = {}) {
  const sound = ctx?.sound;
  const storage = ctx?.storage;
  const onStatsChange = ctx?.onStatsChange;

  const initialStats = storage?.getStats?.()?.alien || { highScore: 0, bestWave: 1 };
  let persistedHighScore = Math.max(0, Number(initialStats.highScore) || 0);
  let persistedBestWave = Math.max(0, Number(initialStats.bestWave) || 0);
  let runStartBest = persistedHighScore;

  const engine = new AlienEngine({ autoStart: true });
  engine.highScore = persistedHighScore;
  engine.bestWave = Math.max(1, persistedBestWave);

  const root = document.createElement("div");
  root.className = "alien-view";
  root.innerHTML = `
    <div class="alien-layout">
      <div class="alien-hud-bar alien-hud-mobile" aria-label="Game stats">
        <div class="alien-stat">
          <span class="alien-stat-label">Score</span>
          <span class="alien-stat-value" data-testid="alien-score">0</span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Wave</span>
          <span class="alien-stat-value" data-testid="alien-wave">1</span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Lives</span>
          <span class="alien-stat-lives-wrap">
            <span class="alien-stat-value" data-testid="alien-lives">3</span>
            <span class="alien-life-pips" data-role="life-pips">${renderLivesIcons(3, 3)}</span>
          </span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Best</span>
          <span class="alien-stat-value is-best" data-testid="alien-high">${persistedHighScore}</span>
        </div>
      </div>

      <div class="alien-stage-column">
        <div class="alien-canvas-frame">
          <canvas
            class="alien-canvas"
            data-testid="alien-canvas"
            width="${WORLD_WIDTH}"
            height="${WORLD_HEIGHT}"
            aria-label="Alien Shooter playfield"
          ></canvas>

          <div class="alien-overlay alien-overlay-paused" data-testid="alien-paused-overlay" hidden>
            <div class="alien-overlay-card">
              <p class="alien-overlay-kicker">Transmission Held</p>
              <h2 class="alien-overlay-title">PAUSED</h2>
              <div class="alien-overlay-metrics">
                <div><span>Score</span><strong data-role="pause-score">0</strong></div>
                <div><span>Wave</span><strong data-role="pause-wave">1</strong></div>
              </div>
              <div class="alien-overlay-actions">
                <button type="button" class="alien-btn alien-btn-primary" data-action="resume">Resume</button>
                <button type="button" class="alien-btn" data-action="restart">Restart</button>
              </div>
            </div>
          </div>

          <div class="alien-overlay alien-overlay-gameover" data-testid="alien-gameover-overlay" hidden>
            <div class="alien-overlay-card is-gameover">
              <p class="alien-overlay-kicker" data-role="gameover-badge">Hull Breached</p>
              <h2 class="alien-overlay-title">GAME OVER</h2>
              <div class="alien-overlay-metrics">
                <div><span>Score</span><strong data-role="final-score">0</strong></div>
                <div><span>Wave</span><strong data-role="final-wave">1</strong></div>
                <div><span>Best</span><strong data-role="final-best">${persistedHighScore}</strong></div>
              </div>
              <div class="alien-overlay-actions">
                <button type="button" class="alien-btn alien-btn-primary" data-testid="alien-restart-overlay" data-action="restart">Play Again</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <aside class="alien-sidebar">
        <div class="alien-panel alien-brand-panel">
          <span class="alien-badge">SECTOR IX</span>
          <h1 class="alien-title">Alien Shooter</h1>
          <p class="alien-subtitle">Intercept Scout drones, Striker cruisers, and every 3rd-wave Mothership.</p>
        </div>

        <div class="alien-panel alien-powerups-panel" aria-label="Active power-ups">
          <div class="alien-panel-heading">Power-Ups</div>
          <div class="alien-powerup-chips">
            <div class="alien-chip is-spread" data-chip="spread">
              <span class="alien-chip-name">Spread</span>
              <span class="alien-chip-time" data-chip-time="spread">—</span>
              <span class="alien-chip-bar"><span data-chip-fill="spread"></span></span>
            </div>
            <div class="alien-chip is-shield" data-chip="shield">
              <span class="alien-chip-name">Shield</span>
              <span class="alien-chip-time" data-chip-time="shield">—</span>
              <span class="alien-chip-bar"><span data-chip-fill="shield"></span></span>
            </div>
            <div class="alien-chip is-multiplier" data-chip="multiplier">
              <span class="alien-chip-name">2x Score</span>
              <span class="alien-chip-time" data-chip-time="multiplier">—</span>
              <span class="alien-chip-bar"><span data-chip-fill="multiplier"></span></span>
            </div>
          </div>
        </div>

        <div class="alien-panel alien-controls-panel">
          <div class="alien-controls-row">
            <button type="button" class="alien-btn alien-btn-primary" data-testid="alien-pause-btn" data-action="toggle-pause">Pause</button>
            <button type="button" class="alien-btn" data-testid="alien-restart-btn" data-action="restart">Restart</button>
          </div>
          <button
            type="button"
            class="alien-btn alien-btn-toggle"
            data-testid="alien-autofire-btn"
            data-action="toggle-autofire"
            aria-pressed="false"
          >
            <span>Auto-Fire</span>
            <span class="alien-toggle-pill" data-role="autofire-label">OFF</span>
          </button>
        </div>

        <div class="alien-panel alien-guide-panel">
          <div class="alien-guide-desktop">
            <div class="alien-guide-row"><kbd>←↑↓→</kbd><span>/</span><kbd>WASD</kbd><em>Move</em></div>
            <div class="alien-guide-row"><kbd>Space</kbd><em>Plasma Fire</em></div>
            <div class="alien-guide-row"><kbd>P</kbd><em>Pause</em><kbd>R</kbd><em>Restart</em></div>
          </div>
          <p class="alien-guide-touch">Drag directly on canvas to steer &amp; fire</p>
        </div>
      </aside>
    </div>
  `;

  container.innerHTML = "";
  container.appendChild(root);

  const canvas = root.querySelector('[data-testid="alien-canvas"]');
  const g = canvas.getContext("2d");

  const scoreEl = root.querySelector('[data-testid="alien-score"]');
  const waveEl = root.querySelector('[data-testid="alien-wave"]');
  const livesEl = root.querySelector('[data-testid="alien-lives"]');
  const highEl = root.querySelector('[data-testid="alien-high"]');
  const lifePipsEl = root.querySelector('[data-role="life-pips"]');

  const pauseBtn = root.querySelector('[data-testid="alien-pause-btn"]');
  const restartBtn = root.querySelector('[data-testid="alien-restart-btn"]');
  const autoFireBtn = root.querySelector('[data-testid="alien-autofire-btn"]');
  const autoFireLabel = root.querySelector('[data-role="autofire-label"]');

  const pausedOverlay = root.querySelector('[data-testid="alien-paused-overlay"]');
  const pauseScoreEl = root.querySelector('[data-role="pause-score"]');
  const pauseWaveEl = root.querySelector('[data-role="pause-wave"]');

  const gameoverOverlay = root.querySelector('[data-testid="alien-gameover-overlay"]');
  const gameoverBadgeEl = root.querySelector('[data-role="gameover-badge"]');
  const finalScoreEl = root.querySelector('[data-role="final-score"]');
  const finalWaveEl = root.querySelector('[data-role="final-wave"]');
  const finalBestEl = root.querySelector('[data-role="final-best"]');

  const chipEls = {
    spread: {
      root: root.querySelector('[data-chip="spread"]'),
      time: root.querySelector('[data-chip-time="spread"]'),
      fill: root.querySelector('[data-chip-fill="spread"]')
    },
    shield: {
      root: root.querySelector('[data-chip="shield"]'),
      time: root.querySelector('[data-chip-time="shield"]'),
      fill: root.querySelector('[data-chip-fill="shield"]')
    },
    multiplier: {
      root: root.querySelector('[data-chip="multiplier"]'),
      time: root.querySelector('[data-chip-time="multiplier"]'),
      fill: root.querySelector('[data-chip-fill="multiplier"]')
    }
  };

  const stars = createStarfield();
  const heldKeys = new Set();
  let activePointerId = null;
  let lastShootSfxAt = 0;
  let destroyed = false;
  let rafId = null;
  let lastFrameTs = null;
  let renderDpr = 1;
  let starScroll = 0;

  // Cached DOM values to minimize unnecessary reflows
  let lastScoreText = "";
  let lastWaveText = "";
  let lastLives = -1;
  let lastHighText = "";
  let lastStatus = "";
  let lastAutoFire = null;

  function resizeCanvas() {
    if (destroyed) return;
    const rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    renderDpr = Math.max(1, Math.min(2.5, rawDpr));
    const targetW = Math.round(WORLD_WIDTH * renderDpr);
    const targetH = Math.round(WORLD_HEIGHT * renderDpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  function playSfx(name) {
    try {
      sound?.play?.(name);
    } catch {
      // Never break gameplay for audio errors
    }
  }

  function persistStats(state, { force = false } = {}) {
    const newHigh = state.score > persistedHighScore;
    const newWave = state.wave > persistedBestWave;
    if (!force && !newHigh && !newWave) return;

    if (newHigh) persistedHighScore = state.score;
    if (newWave) persistedBestWave = state.wave;
    engine.highScore = Math.max(engine.highScore, persistedHighScore);
    engine.bestWave = Math.max(engine.bestWave, persistedBestWave);

    try {
      const updated = storage?.updateAlien?.(state.score, state.wave);
      if (updated?.alien) {
        persistedHighScore = Math.max(persistedHighScore, Number(updated.alien.highScore) || 0);
        persistedBestWave = Math.max(persistedBestWave, Number(updated.alien.bestWave) || 0);
      }
      onStatsChange?.();
    } catch {
      // Keep running even if storage fails
    }
  }

  function processEvents(state) {
    const events = engine.drainEvents();
    for (let i = 0; i < events.length; i += 1) {
      const ev = events[i];
      switch (ev.type) {
        case "shoot": {
          const now = performance.now();
          if (now - lastShootSfxAt >= 58) {
            lastShootSfxAt = now;
            playSfx("shoot");
          }
          break;
        }
        case "hit":
          playSfx("hit");
          break;
        case "explosion":
          playSfx("explosion");
          if (state.score > persistedHighScore) {
            persistStats(state);
          }
          break;
        case "boss_defeated":
          playSfx("win");
          persistStats(state, { force: true });
          break;
        case "powerup":
          playSfx("powerup");
          break;
        case "player_hit":
          playSfx("explosion");
          break;
        case "wave_clear":
          if (state.wave > persistedBestWave) {
            persistStats(state);
          }
          break;
        case "gameover":
          playSfx("gameover");
          persistStats(state, { force: true });
          break;
        default:
          break;
      }
    }
  }

  function syncHud(state) {
    const scoreStr = String(state.score);
    if (scoreStr !== lastScoreText) {
      scoreEl.textContent = scoreStr;
      lastScoreText = scoreStr;
    }

    const waveStr = String(state.wave);
    if (waveStr !== lastWaveText) {
      waveEl.textContent = waveStr;
      lastWaveText = waveStr;
    }

    if (state.lives !== lastLives) {
      livesEl.textContent = String(state.lives);
      lifePipsEl.innerHTML = renderLivesIcons(state.lives, state.maxLives);
      lastLives = state.lives;
    }

    const bestVal = Math.max(persistedHighScore, state.highScore, state.score);
    const highStr = String(bestVal);
    if (highStr !== lastHighText) {
      highEl.textContent = highStr;
      lastHighText = highStr;
    }

    if (state.autoFire !== lastAutoFire) {
      autoFireBtn.setAttribute("aria-pressed", String(state.autoFire));
      autoFireBtn.classList.toggle("is-on", state.autoFire);
      autoFireLabel.textContent = state.autoFire ? "ON" : "OFF";
      lastAutoFire = state.autoFire;
    }

    for (const type of ["spread", "shield", "multiplier"]) {
      const rem = state.powerups[type];
      const max = POWERUP_DURATIONS[type];
      const chip = chipEls[type];
      const active = rem > 0;
      chip.root.classList.toggle("is-active", active);
      chip.time.textContent = active ? `${Math.ceil(rem)}s` : "—";
      chip.fill.style.width = active ? `${Math.max(0, Math.min(100, (rem / max) * 100)).toFixed(1)}%` : "0%";
    }

    if (state.status !== lastStatus) {
      const isPaused = state.status === "paused";
      const isGameOver = state.status === "gameover";
      pausedOverlay.hidden = !isPaused;
      gameoverOverlay.hidden = !isGameOver;

      if (isPaused) {
        pauseScoreEl.textContent = String(state.score);
        pauseWaveEl.textContent = String(state.wave);
        pauseBtn.textContent = "Resume";
      } else {
        pauseBtn.textContent = "Pause";
      }
      pauseBtn.disabled = isGameOver;

      if (isGameOver) {
        finalScoreEl.textContent = String(state.score);
        finalWaveEl.textContent = String(state.wave);
        finalBestEl.textContent = String(bestVal);
        if (state.score > 0 && state.score > runStartBest) {
          gameoverBadgeEl.textContent = "New High Score!";
          gameoverBadgeEl.classList.add("is-record");
        } else {
          gameoverBadgeEl.textContent = "Hull Breached";
          gameoverBadgeEl.classList.remove("is-record");
        }
      }

      lastStatus = state.status;
    }
  }

  function syncKeyboardInput() {
    engine.setInput({
      left: heldKeys.has("ArrowLeft") || heldKeys.has("KeyA"),
      right: heldKeys.has("ArrowRight") || heldKeys.has("KeyD"),
      up: heldKeys.has("ArrowUp") || heldKeys.has("KeyW"),
      down: heldKeys.has("ArrowDown") || heldKeys.has("KeyS"),
      fire: heldKeys.has("Space")
    });
  }

  function handleKeyDown(event) {
    if (hasSystemModifier(event) || isEditableTarget(event.target)) return;

    const code = event.code;
    if (
      (code === "Space" || code === "Enter") &&
      event.target?.closest?.("button, a, [role='button']")
    ) {
      return;
    }

    const isNavKey =
      code === "ArrowLeft" ||
      code === "ArrowRight" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "Space";

    if (isNavKey) {
      event.preventDefault();
    }

    if (code === "KeyP" && !event.repeat) {
      event.preventDefault();
      if (engine.status === "playing" || engine.status === "paused") {
        engine.togglePause();
        playSfx("click");
      }
      return;
    }

    if (code === "KeyR" && !event.repeat) {
      event.preventDefault();
      doRestart();
      return;
    }

    if (code === "KeyA" || code === "KeyD" || code === "KeyW" || code === "KeyS" || isNavKey) {
      heldKeys.add(code);
      syncKeyboardInput();
    }
  }

  function handleKeyUp(event) {
    const code = event.code;
    if (heldKeys.has(code)) {
      heldKeys.delete(code);
      syncKeyboardInput();
    }
  }

  // Losing the window means losing keyup events and the player's attention:
  // drop held input and hold the run until they choose to resume.
  function pauseForFocusLoss() {
    heldKeys.clear();
    activePointerId = null;
    engine.clearInput();
    if (engine.status === "playing") {
      engine.setPaused(true);
      syncHud(engine.getState());
    }
  }

  function handleVisibilityChange() {
    if (document.hidden) pauseForFocusLoss();
  }

  function pointerToWorld(event) {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || 1;
    const h = rect.height || 1;
    const x = ((event.clientX - rect.left) / w) * WORLD_WIDTH;
    const yOffset = event.pointerType === "touch" ? -26 : 0;
    const y = ((event.clientY - rect.top) / h) * WORLD_HEIGHT + yOffset;
    return { x, y };
  }

  function handlePointerDown(event) {
    if (engine.status !== "playing") return;
    if (event.button !== undefined && event.button !== 0 && event.pointerType === "mouse") return;
    activePointerId = event.pointerId;
    try {
      canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // Ignore pointer capture issues
    }
    const pos = pointerToWorld(event);
    engine.setPointerTarget(pos.x, pos.y, { firing: true });
    event.preventDefault();
  }

  function handlePointerMove(event) {
    if (activePointerId === null || event.pointerId !== activePointerId) return;
    if (engine.status !== "playing") {
      engine.clearPointerTarget();
      return;
    }
    const pos = pointerToWorld(event);
    engine.setPointerTarget(pos.x, pos.y, { firing: true });
    event.preventDefault();
  }

  function handlePointerEnd(event) {
    if (activePointerId !== null && event.pointerId === activePointerId) {
      activePointerId = null;
      engine.clearPointerTarget();
    }
  }

  function doRestart() {
    runStartBest = Math.max(persistedHighScore, engine.highScore);
    heldKeys.clear();
    activePointerId = null;
    engine.restart();
    lastStatus = "";
    playSfx("click");
    syncHud(engine.getState());
  }

  function handleRootClick(event) {
    const btn = event.target.closest("[data-action]");
    if (!btn || !root.contains(btn)) return;
    const action = btn.getAttribute("data-action");
    if (action === "toggle-pause") {
      engine.togglePause();
      playSfx("click");
      syncHud(engine.getState());
    } else if (action === "resume") {
      engine.setPaused(false);
      playSfx("click");
      syncHud(engine.getState());
    } else if (action === "restart") {
      doRestart();
    } else if (action === "toggle-autofire") {
      engine.toggleAutoFire();
      playSfx("click");
      syncHud(engine.getState());
    }
    releasePointerFocus(event);
  }

  // ==================== RENDERING ====================

  function drawBackground(state) {
    const grad = g.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    grad.addColorStop(0, "#050712");
    grad.addColorStop(0.52, "#0d0b22");
    grad.addColorStop(1, "#07151f");
    g.fillStyle = grad;
    g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle cosmic nebula glows
    const nebula1 = g.createRadialGradient(90, 150, 10, 90, 150, 190);
    nebula1.addColorStop(0, "rgba(168, 85, 247, 0.16)");
    nebula1.addColorStop(1, "rgba(168, 85, 247, 0)");
    g.fillStyle = nebula1;
    g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    const nebula2 = g.createRadialGradient(380, 440, 10, 380, 440, 210);
    nebula2.addColorStop(0, "rgba(16, 185, 129, 0.13)");
    nebula2.addColorStop(1, "rgba(16, 185, 129, 0)");
    g.fillStyle = nebula2;
    g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Parallax starfield
    const t = state.elapsed;
    for (let i = 0; i < stars.length; i += 1) {
      const s = stars[i];
      const y = (s.y + starScroll * (s.speed / 46)) % WORLD_HEIGHT;
      const twinkle = 0.7 + 0.3 * Math.sin(t * s.twinkleSpeed + s.twinkleOffset);
      g.globalAlpha = s.alpha * twinkle;
      g.fillStyle = s.color;
      if (s.speed > 75) {
        g.fillRect(s.x - s.size * 0.4, y, s.size * 0.8, s.size * 3.2);
      } else {
        g.beginPath();
        g.arc(s.x, y, s.size * 0.55, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  function drawPlayer(state) {
    const p = state.player;
    const isBlinking = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 14) % 2 === 0;

    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.tilt * 0.16);

    if (!isBlinking) {
      // Twin plasma thruster flames
      const flameScale = 0.85 + Math.sin(state.elapsed * 38) * 0.22 + (p.vy < -20 ? 0.38 : 0);
      for (const offsetX of [-7, 7]) {
        const fg = g.createLinearGradient(offsetX, 12, offsetX, 12 + 22 * flameScale);
        fg.addColorStop(0, "#ffffff");
        fg.addColorStop(0.32, "#34d399");
        fg.addColorStop(0.75, "rgba(168, 85, 247, 0.7)");
        fg.addColorStop(1, "rgba(168, 85, 247, 0)");
        g.fillStyle = fg;
        g.beginPath();
        g.moveTo(offsetX - 3.6, 12);
        g.lineTo(offsetX + 3.6, 12);
        g.lineTo(offsetX, 12 + 21 * flameScale);
        g.closePath();
        g.fill();
      }

      // Outer wings
      g.shadowColor = "rgba(34, 211, 238, 0.55)";
      g.shadowBlur = 12;
      const wingGrad = g.createLinearGradient(-19, 10, 19, -16);
      wingGrad.addColorStop(0, "#7c3aed");
      wingGrad.addColorStop(0.5, "#0ea5e9");
      wingGrad.addColorStop(1, "#10b981");
      g.fillStyle = wingGrad;
      g.beginPath();
      g.moveTo(0, -19);
      g.lineTo(19, 11);
      g.lineTo(11, 15);
      g.lineTo(4, 9);
      g.lineTo(-4, 9);
      g.lineTo(-11, 15);
      g.lineTo(-19, 11);
      g.closePath();
      g.fill();

      // Central fuselage
      g.shadowBlur = 0;
      g.fillStyle = "#e2e8f0";
      g.beginPath();
      g.moveTo(0, -21);
      g.lineTo(6.5, 4);
      g.lineTo(0, 13);
      g.lineTo(-6.5, 4);
      g.closePath();
      g.fill();

      // Cockpit canopy
      g.fillStyle = "#10b981";
      g.beginPath();
      g.ellipse(0, -4, 3.2, 6.2, 0, 0, Math.PI * 2);
      g.fill();

      // Wingtip lights
      g.fillStyle = state.powerups.spread > 0 ? "#22d3ee" : "#c084fc";
      g.beginPath();
      g.arc(-16.5, 10, 2.2, 0, Math.PI * 2);
      g.arc(16.5, 10, 2.2, 0, Math.PI * 2);
      g.fill();
    }

    // Active Shield bubble
    if (state.powerups.shield > 0) {
      const pulse = 0.72 + Math.sin(state.elapsed * 8) * 0.16;
      const warnBlink = state.powerups.shield < 2.8 && Math.floor(state.elapsed * 10) % 2 === 0;
      if (!warnBlink) {
        g.strokeStyle = `rgba(52, 211, 153, ${pulse})`;
        g.lineWidth = 2.4;
        g.shadowColor = "rgba(16, 185, 129, 0.75)";
        g.shadowBlur = 14;
        g.beginPath();
        g.arc(0, 0, 25, 0, Math.PI * 2);
        g.stroke();

        g.fillStyle = "rgba(16, 185, 129, 0.11)";
        g.fill();

        g.strokeStyle = "rgba(34, 211, 238, 0.55)";
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(0, 0, 28, state.elapsed * 2.4, state.elapsed * 2.4 + Math.PI * 0.65);
        g.stroke();
        g.shadowBlur = 0;
      }
    }

    g.restore();
  }

  function drawScout(enemy, t) {
    g.save();
    g.translate(enemy.x, enemy.y);
    g.rotate(Math.max(-0.22, Math.min(0.22, enemy.vx * 0.0016)));

    g.shadowColor = "rgba(168, 85, 247, 0.55)";
    g.shadowBlur = 9;
    g.fillStyle = enemy.hitFlash > 0 ? "#ffffff" : "#a855f7";
    g.beginPath();
    g.moveTo(0, 13);
    g.lineTo(15, -4);
    g.lineTo(9, -12);
    g.lineTo(0, -6);
    g.lineTo(-9, -12);
    g.lineTo(-15, -4);
    g.closePath();
    g.fill();

    g.shadowBlur = 0;
    g.fillStyle = enemy.hitFlash > 0 ? "#f8fafc" : "#1e1b4b";
    g.beginPath();
    g.moveTo(0, 8);
    g.lineTo(8, -2);
    g.lineTo(0, -6);
    g.lineTo(-8, -2);
    g.closePath();
    g.fill();

    const eyeGlow = 0.7 + 0.3 * Math.sin(t * 7 + enemy.id);
    g.fillStyle = `rgba(244, 114, 182, ${eyeGlow})`;
    g.beginPath();
    g.arc(0, 1, 3.3, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  function drawStriker(enemy) {
    g.save();
    g.translate(enemy.x, enemy.y);

    const flash = enemy.hitFlash > 0;
    g.shadowColor = "rgba(16, 185, 129, 0.5)";
    g.shadowBlur = 11;

    // Armored hull
    g.fillStyle = flash ? "#ffffff" : "#0f172a";
    g.strokeStyle = flash ? "#ffffff" : "#10b981";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 16);
    g.lineTo(19, 3);
    g.lineTo(16, -13);
    g.lineTo(7, -15);
    g.lineTo(0, -9);
    g.lineTo(-7, -15);
    g.lineTo(-16, -13);
    g.lineTo(-19, 3);
    g.closePath();
    g.fill();
    g.stroke();

    // Wing cannons
    g.shadowBlur = 0;
    g.fillStyle = "#34d399";
    g.fillRect(-15, 6, 4, 9);
    g.fillRect(11, 6, 4, 9);

    // Reactor core
    const charging = enemy.fireTimer < 0.45;
    g.fillStyle = charging ? "#fb7185" : "#a855f7";
    g.beginPath();
    g.arc(0, 2, charging ? 5.2 : 4.2, 0, Math.PI * 2);
    g.fill();

    // Compact damage bar when damaged
    if (enemy.hp < enemy.maxHp) {
      const bw = 28;
      const ratio = Math.max(0, enemy.hp / enemy.maxHp);
      g.fillStyle = "rgba(15, 23, 42, 0.85)";
      g.fillRect(-bw / 2, -23, bw, 4);
      g.fillStyle = "#10b981";
      g.fillRect(-bw / 2, -23, bw * ratio, 4);
    }

    g.restore();
  }

  function drawBoss(enemy, t) {
    g.save();
    g.translate(enemy.x, enemy.y);

    const flash = enemy.hitFlash > 0;
    const enraged = enemy.hp <= enemy.maxHp * 0.5;
    const pulse = 0.72 + 0.28 * Math.sin(t * (enraged ? 12 : 5));

    // Ambient dreadnought glow
    g.shadowColor = enraged ? "rgba(244, 63, 94, 0.65)" : "rgba(168, 85, 247, 0.6)";
    g.shadowBlur = 22;

    // Outer wing chassis
    const hullGrad = g.createLinearGradient(-68, -28, 68, 32);
    if (flash) {
      hullGrad.addColorStop(0, "#ffffff");
      hullGrad.addColorStop(1, "#e2e8f0");
    } else if (enraged) {
      hullGrad.addColorStop(0, "#4c1d95");
      hullGrad.addColorStop(0.5, "#1e1b4b");
      hullGrad.addColorStop(1, "#881337");
    } else {
      hullGrad.addColorStop(0, "#312e81");
      hullGrad.addColorStop(0.5, "#1e1b4b");
      hullGrad.addColorStop(1, "#064e3b");
    }

    g.fillStyle = hullGrad;
    g.strokeStyle = flash ? "#ffffff" : enraged ? "#fb7185" : "#c084fc";
    g.lineWidth = 2.6;
    g.beginPath();
    g.moveTo(0, 34);
    g.lineTo(28, 22);
    g.lineTo(68, 8);
    g.lineTo(58, -20);
    g.lineTo(26, -32);
    g.lineTo(0, -24);
    g.lineTo(-26, -32);
    g.lineTo(-58, -20);
    g.lineTo(-68, 8);
    g.lineTo(-28, 22);
    g.closePath();
    g.fill();
    g.stroke();

    // Secondary wing armor plates
    g.shadowBlur = 0;
    g.fillStyle = "rgba(15, 23, 42, 0.72)";
    g.beginPath();
    g.moveTo(-48, -6);
    g.lineTo(-22, -16);
    g.lineTo(-18, 12);
    g.lineTo(-42, 10);
    g.closePath();
    g.fill();

    g.beginPath();
    g.moveTo(48, -6);
    g.lineTo(22, -16);
    g.lineTo(18, 12);
    g.lineTo(42, 10);
    g.closePath();
    g.fill();

    // Turret pods
    for (const tx of [-38, 38]) {
      g.fillStyle = "#10b981";
      g.beginPath();
      g.arc(tx, 14, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#f8fafc";
      g.beginPath();
      g.arc(tx, 14, 2.2, 0, Math.PI * 2);
      g.fill();
    }

    // Core reactor
    g.shadowColor = enraged ? "rgba(251, 113, 133, 0.9)" : "rgba(52, 211, 153, 0.85)";
    g.shadowBlur = 16;
    g.fillStyle = enraged ? `rgba(251, 113, 133, ${pulse})` : `rgba(52, 211, 153, ${pulse})`;
    g.beginPath();
    g.arc(0, 2, 13, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f8fafc";
    g.beginPath();
    g.arc(0, 2, 5.5, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;

    g.restore();
  }

  function drawBossBar(boss) {
    const bw = 280;
    const bh = 12;
    const x = (WORLD_WIDTH - bw) / 2;
    const y = 18;
    const ratio = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
    const roman = ["I", "II", "III", "IV", "V"][boss.tier - 1] || String(boss.tier);

    g.save();
    g.fillStyle = "rgba(10, 14, 28, 0.82)";
    drawRoundedRect(g, x - 6, y - 4, bw + 12, bh + 22, 8);
    g.fill();
    g.strokeStyle = "rgba(192, 132, 252, 0.45)";
    g.lineWidth = 1;
    g.stroke();

    g.font = "700 10px ui-sans-serif, system-ui, sans-serif";
    g.fillStyle = "#f0abfc";
    g.textAlign = "left";
    g.fillText(`MOTHERSHIP MK-${roman}`, x, y + 8);
    g.textAlign = "right";
    g.fillStyle = "#cbd5e1";
    g.fillText(`${Math.max(0, boss.hp)} / ${boss.maxHp}`, x + bw, y + 8);

    const barY = y + 12;
    g.fillStyle = "rgba(30, 41, 59, 0.9)";
    drawRoundedRect(g, x, barY, bw, 7, 4);
    g.fill();

    if (ratio > 0) {
      const grad = g.createLinearGradient(x, barY, x + bw, barY);
      grad.addColorStop(0, "#a855f7");
      grad.addColorStop(0.55, "#ec4899");
      grad.addColorStop(1, "#10b981");
      g.fillStyle = grad;
      drawRoundedRect(g, x, barY, Math.max(6, bw * ratio), 7, 4);
      g.fill();
    }
    g.restore();
  }

  function drawBullets(state) {
    // Player plasma bolts
    for (let i = 0; i < state.bullets.length; i += 1) {
      const b = state.bullets[i];
      const angle = Math.atan2(b.vx, -b.vy);
      g.save();
      g.translate(b.x, b.y);
      g.rotate(angle);
      g.shadowColor = b.spread ? "rgba(192, 132, 252, 0.9)" : "rgba(52, 211, 153, 0.9)";
      g.shadowBlur = 10;
      g.fillStyle = b.spread ? "#c084fc" : "#22d3ee";
      drawRoundedRect(g, -2.8, -11, 5.6, 18, 3);
      g.fill();
      g.fillStyle = "#f8fafc";
      drawRoundedRect(g, -1.3, -9, 2.6, 12, 2);
      g.fill();
      g.restore();
    }

    // Enemy plasma bolts
    for (let i = 0; i < state.enemyBullets.length; i += 1) {
      const b = state.enemyBullets[i];
      g.save();
      g.translate(b.x, b.y);
      g.shadowColor = b.fromBoss ? "rgba(244, 63, 94, 0.9)" : "rgba(251, 113, 133, 0.8)";
      g.shadowBlur = 10;
      g.fillStyle = b.fromBoss ? "#fb7185" : "#f43f5e";
      g.beginPath();
      g.arc(0, 0, b.radius, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#ffe4e6";
      g.beginPath();
      g.arc(0, 0, b.radius * 0.45, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  function drawPowerups(state) {
    const meta = {
      spread: { color: "#22d3ee", bg: "rgba(8, 51, 68, 0.92)", label: "S" },
      shield: { color: "#10b981", bg: "rgba(6, 78, 59, 0.92)", label: "SH" },
      multiplier: { color: "#f59e0b", bg: "rgba(120, 53, 15, 0.92)", label: "2x" }
    };

    for (let i = 0; i < state.powerupItems.length; i += 1) {
      const item = state.powerupItems[i];
      const m = meta[item.type] || meta.spread;
      const bob = Math.sin(item.age * 6) * 2.5;
      const scale = 1 + Math.sin(item.age * 8) * 0.06;

      g.save();
      g.translate(item.x, item.y + bob);
      g.scale(scale, scale);

      g.shadowColor = m.color;
      g.shadowBlur = 14;
      g.fillStyle = m.bg;
      g.strokeStyle = m.color;
      g.lineWidth = 2.2;
      g.beginPath();
      g.arc(0, 0, 14, 0, Math.PI * 2);
      g.fill();
      g.stroke();

      g.shadowBlur = 0;
      g.fillStyle = "#f8fafc";
      g.font = "800 11px ui-sans-serif, system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(m.label, 0, 0.5);
      g.restore();
    }
  }

  function drawParticlesAndPopups(state) {
    for (let i = 0; i < state.particles.length; i += 1) {
      const p = state.particles[i];
      const alpha = Math.max(0, p.life / p.maxLife);
      g.globalAlpha = alpha;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;

    for (let i = 0; i < state.popups.length; i += 1) {
      const pop = state.popups[i];
      const alpha = Math.max(0, Math.min(1, (pop.life / pop.maxLife) * 1.4));
      g.save();
      g.globalAlpha = alpha;
      g.font = `800 ${Math.round(13 * pop.scale)}px ui-sans-serif, system-ui, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "rgba(5, 7, 18, 0.72)";
      g.fillText(pop.text, pop.x + 1, pop.y + 1);
      g.fillStyle = pop.color;
      g.fillText(pop.text, pop.x, pop.y);
      g.restore();
    }
  }

  function drawWaveBanner(state) {
    if (state.waveBannerTimer <= 0 || state.status === "gameover") return;
    const progress = 1 - state.waveBannerTimer / WAVE_BANNER_DURATION;
    let alpha = 1;
    if (progress < 0.18) alpha = progress / 0.18;
    else if (progress > 0.72) alpha = Math.max(0, (1 - progress) / 0.28);

    const isBoss = state.isBossWave;
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = isBoss ? "rgba(76, 29, 149, 0.62)" : "rgba(15, 23, 42, 0.6)";
    g.fillRect(0, WORLD_HEIGHT * 0.42 - 34, WORLD_WIDTH, 68);

    g.strokeStyle = isBoss ? "rgba(244, 114, 182, 0.65)" : "rgba(52, 211, 153, 0.45)";
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, WORLD_HEIGHT * 0.42 - 34);
    g.lineTo(WORLD_WIDTH, WORLD_HEIGHT * 0.42 - 34);
    g.moveTo(0, WORLD_HEIGHT * 0.42 + 34);
    g.lineTo(WORLD_WIDTH, WORLD_HEIGHT * 0.42 + 34);
    g.stroke();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = "900 28px ui-sans-serif, system-ui, sans-serif";
    g.fillStyle = isBoss ? "#f0abfc" : "#f8fafc";
    g.fillText(`WAVE ${state.wave}`, WORLD_WIDTH / 2, WORLD_HEIGHT * 0.42 - (isBoss ? 7 : 0));
    if (isBoss) {
      g.font = "700 11px ui-sans-serif, system-ui, sans-serif";
      g.fillStyle = "#fda4af";
      g.fillText("⚠ MOTHERSHIP INCOMING", WORLD_WIDTH / 2, WORLD_HEIGHT * 0.42 + 17);
    }
    g.restore();
  }

  function renderFrame(state) {
    g.setTransform(renderDpr, 0, 0, renderDpr, 0, 0);

    // Micro screen shake
    if (state.shakeTimer > 0 && state.shakeIntensity > 0) {
      const sx = Math.sin(state.elapsed * 95) * state.shakeIntensity * (state.shakeTimer * 4);
      const sy = Math.cos(state.elapsed * 110) * state.shakeIntensity * (state.shakeTimer * 4);
      g.save();
      g.translate(Math.max(-10, Math.min(10, sx)), Math.max(-10, Math.min(10, sy)));
    } else {
      g.save();
    }

    drawBackground(state);
    drawPowerups(state);
    drawBullets(state);

    for (let i = 0; i < state.enemies.length; i += 1) {
      const enemy = state.enemies[i];
      if (enemy.type === "boss") drawBoss(enemy, state.elapsed);
      else if (enemy.type === "striker") drawStriker(enemy);
      else drawScout(enemy, state.elapsed);
    }

    if (state.status !== "gameover") {
      drawPlayer(state);
    }

    drawParticlesAndPopups(state);

    if (state.boss) {
      drawBossBar(state.boss);
    }

    drawWaveBanner(state);
    g.restore();
  }

  function frame(ts) {
    if (destroyed) return;
    if (lastFrameTs === null) lastFrameTs = ts;
    const rawDt = Math.max(0, (ts - lastFrameTs) / 1000);
    lastFrameTs = ts;

    if (engine.status === "playing") {
      starScroll += Math.min(rawDt, 0.05) * 46;
      engine.update(rawDt);
    } else if (engine.status === "ready") {
      starScroll += Math.min(rawDt, 0.05) * 24;
    }

    const state = engine.getState();
    processEvents(state);
    syncHud(state);
    renderFrame(state);

    rafId = window.requestAnimationFrame(frame);
  }

  // Event bindings
  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", pauseForFocusLoss);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("resize", resizeCanvas);

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerEnd);
  canvas.addEventListener("pointercancel", handlePointerEnd);
  canvas.addEventListener("pointerleave", handlePointerEnd);

  root.addEventListener("click", handleRootClick);

  let resizeObserver = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => resizeCanvas());
    resizeObserver.observe(canvas);
  }

  resizeCanvas();
  const initialState = engine.getState();
  syncHud(initialState);
  renderFrame(initialState);
  rafId = window.requestAnimationFrame(frame);

  return {
    unmount() {
      if (destroyed) return;
      destroyed = true;

      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }

      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }

      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", pauseForFocusLoss);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("resize", resizeCanvas);

      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", handlePointerEnd);
      canvas.removeEventListener("pointercancel", handlePointerEnd);
      canvas.removeEventListener("pointerleave", handlePointerEnd);

      root.removeEventListener("click", handleRootClick);
      heldKeys.clear();
      container.innerHTML = "";
    }
  };
}
