import {
  AlienEngine,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  POWERUP_DURATIONS,
  WAVE_BANNER_DURATION
} from "./alienEngine.js";
import { createStars, drawActors, drawBlast, drawSpace } from "./alienArt.js";
import { hasSystemModifier, releasePointerFocus } from "../../js/input.js";
import { createCoach } from "../../js/coach.js";

const SIGN_FONT = 'Bungee, "Arial Black", sans-serif';
const TEXT_FONT = '"Barlow Semi Condensed", "Arial Narrow", sans-serif';
/** Freeze frames, in milliseconds, scaled to how much the moment matters. */
const HITSTOP = { scout: 0, striker: 28, hunter: 34, boss: 110, player: 90, nova: 80 };
const TRAUMA = { scout: 0.14, striker: 0.24, hunter: 0.26, boss: 0.85, player: 0.6, nova: 0.6 };
const BLAST = {
  scout: { size: 24, life: 0.42, color: "#f39a52" },
  striker: { size: 34, life: 0.5, color: "#ff7048" },
  hunter: { size: 34, life: 0.5, color: "#ffcf5a" },
  boss: { size: 96, life: 1, color: "#ffb070" },
  player: { size: 46, life: 0.7, color: "#6fe0ea" }
};
/** After a pause, time eases back in so nobody resumes into a bullet. */
const RESUME_EASE_S = 0.7;
const GAMEOVER_DELAY_S = 0.7;
/** A thumb travels less than the ship does, so the whole field is reachable. */
const TOUCH_GAIN = 1.25;
const CHIP_LABELS = { spread: "Spread", shield: "Shield", multiplier: "Double score" };

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  const tag = String(target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(target.isContentEditable);
}

function renderLivesIcons(lives, maxLives) {
  return Array.from({ length: maxLives }, (_, i) =>
    `<svg class="alien-life${i < lives ? " is-full" : ""}" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1 18 17l-5-2-3 3-3-3-5 2z" /></svg>`
  ).join("");
}

export function mount(container, ctx = {}) {
  const sound = ctx?.sound;
  const storage = ctx?.storage;
  const settings = ctx?.settings;
  const tokens = ctx?.tokens;
  const onStatsChange = ctx?.onStatsChange;
  const setting = (name, fallback) => settings?.get(name) ?? fallback;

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
      <section class="alien-stats" aria-label="Game stats">
        <div class="alien-stat is-score">
          <span class="alien-stat-label">Score</span>
          <span class="alien-stat-value" data-testid="alien-score">0</span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Best</span>
          <span class="alien-stat-value" data-testid="alien-high">${persistedHighScore.toLocaleString()}</span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Wave</span>
          <span class="alien-stat-value" data-testid="alien-wave">1</span>
        </div>
        <div class="alien-stat">
          <span class="alien-stat-label">Ships</span>
          <span class="alien-lives" data-role="life-pips">${renderLivesIcons(3, 3)}</span>
          <span class="sr-only" data-testid="alien-lives">3</span>
        </div>
      </section>

      <div class="alien-stage-column">
        <div class="alien-canvas-frame">
          <canvas class="alien-canvas" data-testid="alien-canvas" width="${WORLD_WIDTH}" height="${WORLD_HEIGHT}" aria-label="Alien Shooter playfield"></canvas>
          <div class="alien-chips" aria-label="Active power-ups">
            ${Object.entries(CHIP_LABELS).map(([type, label]) => `<div class="alien-chip" data-chip="${type}" hidden><span>${label}</span><i data-chip-fill="${type}"></i></div>`).join("")}
          </div>

          <div class="alien-overlay" data-testid="alien-paused-overlay" hidden>
            <div class="alien-overlay-card">
              <h2 class="alien-overlay-title">Paused</h2>
              <div class="alien-overlay-actions">
                <button type="button" class="key-btn is-primary" data-action="resume">Resume</button>
                <button type="button" class="key-btn" data-action="restart">Restart</button>
              </div>
            </div>
          </div>

          <div class="alien-overlay" data-testid="alien-gameover-overlay" hidden>
            <div class="alien-overlay-card">
              <h2 class="alien-overlay-title">Game over</h2>
              <p class="alien-record" data-role="gameover-badge" hidden>New high score</p>
              <dl class="alien-final">
                <div><dt>Score</dt><dd data-role="final-score">0</dd></div>
                <div><dt>Best</dt><dd data-role="final-best">0</dd></div>
                <div><dt>Wave</dt><dd data-role="final-wave">1</dd></div>
                <div><dt>Longest chain</dt><dd data-role="final-chain">0</dd></div>
              </dl>
              <div class="alien-overlay-actions">
                <button type="button" class="key-btn is-primary" data-testid="alien-restart-overlay" data-action="restart">Play again</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <section class="alien-controls" aria-label="Game controls">
        <button type="button" class="alien-nova" data-action="nova" data-testid="alien-nova-btn" disabled>
          <i data-role="nova-fill"></i>
          <span data-role="nova-label">Nova 0%</span>
        </button>
        <button type="button" class="key-btn" data-testid="alien-pause-btn" data-action="toggle-pause">Pause</button>
        <button type="button" class="key-btn" data-testid="alien-restart-btn" data-action="restart">Restart</button>
        <button type="button" class="key-btn alien-autofire" data-testid="alien-autofire-btn" data-action="toggle-autofire" aria-pressed="false">
          <span>Auto-fire</span> <span data-role="autofire-label">OFF</span>
        </button>
        <details class="alien-keys">
          <summary>Keys</summary>
          <dl>
            <div><dt>Fly</dt><dd>Arrows or <kbd class="key">WASD</kbd></dd></div>
            <div><dt>Fire</dt><dd><kbd class="key">Space</kbd></dd></div>
            <div><dt>Nova</dt><dd><kbd class="key">E</kbd></dd></div>
            <div><dt>Pause</dt><dd><kbd class="key">P</kbd></dd></div>
            <div><dt>Restart</dt><dd><kbd class="key">R</kbd></dd></div>
          </dl>
        </details>
      </section>
    </div>
  `;

  container.innerHTML = "";
  container.appendChild(root);

  const $ = (selector) => root.querySelector(selector);
  const canvas = $('[data-testid="alien-canvas"]');
  const g = canvas.getContext("2d");
  const scoreEl = $('[data-testid="alien-score"]');
  const waveEl = $('[data-testid="alien-wave"]');
  const livesEl = $('[data-testid="alien-lives"]');
  const highEl = $('[data-testid="alien-high"]');
  const lifePipsEl = $('[data-role="life-pips"]');
  const pauseBtn = $('[data-testid="alien-pause-btn"]');
  const autoFireBtn = $('[data-testid="alien-autofire-btn"]');
  const autoFireLabel = $('[data-role="autofire-label"]');
  const novaBtn = $('[data-action="nova"]');
  const novaFill = $('[data-role="nova-fill"]');
  const novaLabel = $('[data-role="nova-label"]');
  const pausedOverlay = $('[data-testid="alien-paused-overlay"]');
  const gameoverOverlay = $('[data-testid="alien-gameover-overlay"]');
  const recordEl = $('[data-role="gameover-badge"]');
  const chips = Object.keys(CHIP_LABELS).map((type) => ({
    type,
    el: $(`[data-chip="${type}"]`),
    fill: $(`[data-chip-fill="${type}"]`)
  }));

  const coach = settings ? createCoach($(".alien-canvas-frame"), {
    settings,
    steps: [
      { id: "alien-fly", keys: "<kbd>←</kbd><kbd>→</kbd> Fly", touch: "Drag anywhere to fly and fire" },
      { id: "alien-fire", keys: "<kbd>Space</kbd> Hold to fire", touch: "Keep dragging to keep firing" },
      { id: "alien-nova", keys: "<kbd>E</kbd> Nova clears every bullet", touch: "Tap Nova to clear every bullet", when: () => engine.novaCharge >= 1 }
    ]
  }) : null;

  const stars = createStars();
  const heldKeys = new Set();
  let activePointerId = null;
  let touchAnchor = null;
  let lastShootSfxAt = 0;
  let destroyed = false;
  let rafId = null;
  let lastFrameTs = null;
  let renderDpr = 1;
  let scroll = 0;

  // View-only feedback. It advances with the frame loop and freezes on pause.
  let blasts = [];
  let hitstop = 0;
  let trauma = 0;
  let clock = 0;
  let flash = 0;
  let nova = null;
  let callout = null;
  let timeEase = 1;
  let gameoverDelay = 0;

  const shown = {};
  /** Touch the DOM only when a value actually changed. */
  function show(name, value, apply) {
    if (shown[name] === value) return;
    shown[name] = value;
    apply(value);
  }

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

  function addBlast(kind, x, y) {
    const spec = BLAST[kind];
    blasts.push({
      ...spec,
      x,
      y,
      age: 0,
      flash: setting("reduceFlashes", false) ? 0.3 : 1,
      puffs: Array.from({ length: kind === "boss" ? 9 : 4 }, () => ({
        x: (Math.random() - 0.5) * spec.size * 1.3,
        y: (Math.random() - 0.5) * spec.size * 1.3,
        r: spec.size * (0.25 + Math.random() * 0.3)
      }))
    });
  }

  function impact(kind) {
    hitstop = Math.max(hitstop, HITSTOP[kind] / 1000);
    trauma = Math.min(1, trauma + TRAUMA[kind]);
  }

  function say(text, sub = "") {
    callout = { text, sub, life: 1.5 };
  }

  function processEvents(state) {
    for (const ev of engine.drainEvents()) {
      if (ev.type === "shoot") {
        coach?.done("alien-fire");
        const now = performance.now();
        if (now - lastShootSfxAt >= 58) {
          lastShootSfxAt = now;
          playSfx("shoot");
        }
      } else if (ev.type === "hit") {
        playSfx("hit");
        if (ev.shielded) impact("striker");
      } else if (ev.type === "explosion") {
        playSfx("explosion");
        addBlast(ev.enemyType, ev.x, ev.y);
        impact(ev.enemyType);
        if (state.score > persistedHighScore) persistStats(state);
      } else if (ev.type === "boss_defeated") {
        playSfx("win");
        say("Mothership down");
        tokens?.award("alien-boss");
        persistStats(state, { force: true });
      } else if (ev.type === "powerup") {
        playSfx("powerup");
      } else if (ev.type === "chain") {
        if (ev.chain >= 20) tokens?.award("alien-chain");
      } else if (ev.type === "nova_ready") {
        playSfx("powerup");
        coach?.refresh();
      } else if (ev.type === "nova") {
        playSfx("nova");
        impact("nova");
        nova = { x: ev.x, y: ev.y, age: 0 };
        flash = 0.5;
        coach?.done("alien-nova");
        persistStats(state);
      } else if (ev.type === "lock_on" || ev.type === "boss_wave") {
        playSfx("warn");
      } else if (ev.type === "player_hit") {
        playSfx("explosion");
        addBlast("player", ev.x, ev.y);
        impact("player");
      } else if (ev.type === "wave_clear") {
        if (ev.flawless) {
          say("Untouched", `+${ev.bonus}`);
          tokens?.award("alien-flawless");
        }
        if (state.wave >= 10) tokens?.award("alien-deep");
        if (state.wave > persistedBestWave) persistStats(state);
      } else if (ev.type === "gameover") {
        playSfx("explosion");
        playSfx("gameover");
        addBlast("player", ev.x, ev.y);
        addBlast("boss", ev.x, ev.y);
        impact("player");
        gameoverDelay = GAMEOVER_DELAY_S;
        persistStats(state, { force: true });
      }
    }
  }

  function syncHud(state) {
    const best = Math.max(persistedHighScore, state.highScore, state.score);
    show("score", state.score, (v) => { scoreEl.textContent = v.toLocaleString(); });
    show("best", best, (v) => { highEl.textContent = v.toLocaleString(); });
    show("wave", state.wave, (v) => { waveEl.textContent = String(v); });
    show("lives", state.lives, (v) => {
      livesEl.textContent = String(v);
      lifePipsEl.innerHTML = renderLivesIcons(v, state.maxLives);
    });
    show("autoFire", state.autoFire, (on) => {
      autoFireBtn.setAttribute("aria-pressed", String(on));
      autoFireLabel.textContent = on ? "ON" : "OFF";
    });
    const charge = Math.floor(state.novaCharge * 100);
    show("nova", state.status === "playing" ? charge : -charge - 1, () => {
      novaFill.style.transform = `scaleX(${state.novaCharge})`;
      novaLabel.textContent = charge >= 100 ? "Nova ready" : `Nova ${charge}%`;
      novaBtn.classList.toggle("is-ready", charge >= 100);
      novaBtn.disabled = charge < 100 || state.status !== "playing";
    });
    for (const { type, el, fill } of chips) {
      const left = state.powerups[type];
      show(`chip-${type}`, left > 0, (active) => { el.hidden = !active; });
      if (left > 0) fill.style.transform = `scaleX(${(left / POWERUP_DURATIONS[type]).toFixed(3)})`;
    }

    const over = state.status === "gameover";
    show("status", over && gameoverDelay > 0 ? "falling" : state.status, (status) => {
      pausedOverlay.hidden = status !== "paused";
      gameoverOverlay.hidden = status !== "gameover";
      pauseBtn.textContent = status === "paused" ? "Resume" : "Pause";
      pauseBtn.disabled = over;
      if (status !== "gameover") return;
      $('[data-role="final-score"]').textContent = state.score.toLocaleString();
      $('[data-role="final-best"]').textContent = best.toLocaleString();
      $('[data-role="final-wave"]').textContent = String(state.wave);
      $('[data-role="final-chain"]').textContent = String(state.bestChain);
      recordEl.hidden = !(state.score > 0 && state.score > runStartBest);
    });

    const tension = state.status !== "playing" ? 0
      : state.boss ? 0.9
        : Math.min(0.8, 0.2 + state.wave * 0.05 + state.enemyBullets.length * 0.03 + (state.lives === 1 ? 0.25 : 0));
    sound?.setIntensity?.(tension);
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
      togglePause();
      return;
    }

    if ((code === "KeyE" || code === "KeyN") && !event.repeat) {
      engine.fireNova();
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
      if (code !== "Space") coach?.done("alien-fly");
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
    const y = ((event.clientY - rect.top) / h) * WORLD_HEIGHT;
    return { x, y };
  }

  /** Touch steers relative to where the thumb landed, so it never hides the ship. */
  function steer(event) {
    const pos = pointerToWorld(event);
    if (touchAnchor) {
      engine.setPointerTarget(
        touchAnchor.shipX + (pos.x - touchAnchor.x) * TOUCH_GAIN,
        touchAnchor.shipY + (pos.y - touchAnchor.y) * TOUCH_GAIN,
        { firing: true }
      );
    } else {
      engine.setPointerTarget(pos.x, pos.y, { firing: true });
    }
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
    touchAnchor = event.pointerType === "touch"
      ? { ...pos, shipX: engine.player.x, shipY: engine.player.y }
      : null;
    steer(event);
    event.preventDefault();
  }

  function handlePointerMove(event) {
    if (activePointerId === null || event.pointerId !== activePointerId) return;
    if (engine.status !== "playing") {
      engine.clearPointerTarget();
      return;
    }
    steer(event);
    coach?.done("alien-fly");
    event.preventDefault();
  }

  function handlePointerEnd(event) {
    if (activePointerId !== null && event.pointerId === activePointerId) {
      activePointerId = null;
      touchAnchor = null;
      engine.clearPointerTarget();
    }
  }

  function doRestart() {
    // Points scored since the last frame have not been through processEvents.
    persistStats(engine.getState());
    runStartBest = Math.max(persistedHighScore, engine.highScore);
    heldKeys.clear();
    activePointerId = null;
    blasts = [];
    hitstop = 0;
    trauma = 0;
    flash = 0;
    nova = null;
    callout = null;
    timeEase = 1;
    gameoverDelay = 0;
    scroll = 0;
    engine.restart();
    playSfx("click");
    syncHud(engine.getState());
  }

  function togglePause() {
    if (engine.status !== "playing" && engine.status !== "paused") return;
    if (engine.togglePause() === "playing") timeEase = 0;
    playSfx("click");
    syncHud(engine.getState());
  }

  function handleRootClick(event) {
    const btn = event.target.closest("[data-action]");
    if (!btn || !root.contains(btn)) return;
    const action = btn.getAttribute("data-action");
    if (action === "toggle-pause" || action === "resume") {
      togglePause();
    } else if (action === "restart") {
      doRestart();
    } else if (action === "nova") {
      engine.fireNova();
    } else if (action === "toggle-autofire") {
      engine.toggleAutoFire();
      playSfx("click");
      syncHud(engine.getState());
    }
    releasePointerFocus(event);
  }

  // ==================== RENDERING ====================

  function outlined(text, x, y, font, color, align = "center") {
    g.font = font;
    g.textAlign = align;
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = 6;
    g.strokeStyle = "rgba(7, 13, 27, 0.9)";
    g.strokeText(text, x, y);
    g.fillStyle = color;
    g.fillText(text, x, y);
  }

  function drawPopups(state) {
    for (const pop of state.popups) {
      g.globalAlpha = Math.max(0, Math.min(1, (pop.life / pop.maxLife) * 1.4));
      outlined(pop.text, pop.x, pop.y, `700 ${Math.round(18 * pop.scale)}px ${TEXT_FONT}`, pop.color);
    }
    g.globalAlpha = 1;
  }

  function drawBossBar(boss) {
    const width = 220;
    const x = (WORLD_WIDTH - width) / 2;
    outlined(`Mothership Mk ${boss.tier}`, WORLD_WIDTH / 2, 20, `700 18px ${TEXT_FONT}`, "#ffcb9b");
    g.fillStyle = "#070d1b";
    g.fillRect(x - 3, 32, width + 6, 14);
    g.fillStyle = "#4a1610";
    g.fillRect(x, 35, width, 8);
    g.fillStyle = "#ff7048";
    g.fillRect(x, 35, width * Math.max(0, boss.hp / boss.maxHp), 8);
  }

  function drawChain(state) {
    if (state.chain < 2) return;
    const multiplied = state.chainMultiplier > 1;
    outlined(`×${state.chainMultiplier}`, 14, 24, `26px ${SIGN_FONT}`, multiplied ? "#ffb648" : "#efe6d2", "left");
    outlined(`${state.chain} chain`, 14, 48, `700 18px ${TEXT_FONT}`, "#efe6d2", "left");
    g.fillStyle = "rgba(7, 13, 27, 0.8)";
    g.fillRect(14, 60, 72, 5);
    g.fillStyle = "#ffb648";
    g.fillRect(14, 60, 72 * state.chainProgress, 5);
  }

  function drawBanner(state) {
    const y = WORLD_HEIGHT * 0.38;
    if (state.waveBannerTimer > 0 && state.status !== "gameover") {
      const progress = 1 - state.waveBannerTimer / WAVE_BANNER_DURATION;
      g.globalAlpha = Math.min(1, progress / 0.12, (1 - progress) / 0.25);
      outlined(state.isBossWave ? "Mothership" : `Wave ${state.wave}`, WORLD_WIDTH / 2, y, `38px ${SIGN_FONT}`, state.isBossWave ? "#ff7048" : "#efe6d2");
      g.globalAlpha = 1;
    }
    if (callout) {
      g.globalAlpha = Math.min(1, callout.life / 0.4);
      outlined(callout.text, WORLD_WIDTH / 2, y + 48, `24px ${SIGN_FONT}`, "#ffb648");
      if (callout.sub) outlined(callout.sub, WORLD_WIDTH / 2, y + 76, `700 20px ${TEXT_FONT}`, "#efe6d2");
      g.globalAlpha = 1;
    }
  }

  function drawNova() {
    if (!nova) return;
    const p = nova.age / 0.6;
    g.strokeStyle = "#dffaff";
    g.globalAlpha = 1 - p;
    g.lineWidth = 26 * (1 - p) + 2;
    g.beginPath();
    g.arc(nova.x, nova.y, 30 + p * 720, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  }

  function renderFrame(state) {
    g.setTransform(renderDpr, 0, 0, renderDpr, 0, 0);
    g.save();
    const strength = trauma * trauma * 13 * setting("shake", 0.7);
    if (strength > 0.1) {
      g.translate(Math.sin(clock * 71) * strength, Math.sin(clock * 93 + 1.7) * strength);
    }
    drawSpace(g, stars, setting("reduceMotion", false) ? 0 : scroll);
    drawActors(g, state, { showPlayer: state.status !== "gameover" });
    for (const blast of blasts) drawBlast(g, blast);
    drawNova();
    g.restore();

    if (flash > 0) {
      g.fillStyle = `rgba(214, 246, 255, ${flash * (setting("reduceFlashes", false) ? 0.15 : 0.7)})`;
      g.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }
    drawPopups(state);
    if (state.boss) drawBossBar(state.boss);
    drawChain(state);
    drawBanner(state);
  }

  function advanceFeedback(dt) {
    clock += dt;
    trauma = Math.max(0, trauma - dt * 1.7);
    flash = Math.max(0, flash - dt * 1.6);
    gameoverDelay = Math.max(0, gameoverDelay - dt);
    for (const blast of blasts) blast.age += dt;
    blasts = blasts.filter((blast) => blast.age < blast.life);
    if (nova && (nova.age += dt) >= 0.6) nova = null;
    if (callout && (callout.life -= dt) <= 0) callout = null;
  }

  function frame(ts) {
    if (destroyed) return;
    if (lastFrameTs === null) lastFrameTs = ts;
    const dt = Math.min(0.1, Math.max(0, (ts - lastFrameTs) / 1000));
    lastFrameTs = ts;

    if (engine.status !== "paused") {
      if (hitstop > 0) {
        hitstop -= dt;
      } else if (engine.status === "playing") {
        timeEase = Math.min(1, timeEase + dt / RESUME_EASE_S);
        const scaled = dt * (0.25 + 0.75 * timeEase);
        scroll += scaled;
        engine.update(scaled);
      }
      advanceFeedback(dt);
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
    pause: pauseForFocusLoss,
    unmount() {
      if (destroyed) return;
      destroyed = true;
      persistStats(engine.getState());
      coach?.destroy();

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
