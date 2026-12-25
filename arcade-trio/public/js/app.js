import { createSound } from "./sound.js";
import { createStorage } from "./storage.js";
import { releasePointerFocus } from "./input.js";

const GAME_CATALOG = [
  {
    id: "tetris",
    key: "1",
    title: "Tetris",
    route: "/play/tetris",
    modulePath: "/games/tetris/tetrisView.js",
    genre: "Puzzle",
    description: "Stack falling tetrominoes, clear lines for combo multipliers, and keep your board alive as speed climbs.",
    controls: "← → Move · ↑ Rotate · ↓ Soft · Space Drop",
    ctaLabel: "Play Tetris"
  },
  {
    id: "alien-shooter",
    key: "2",
    title: "Alien Shooter",
    route: "/play/alien-shooter",
    modulePath: "/games/alien-shooter/alienView.js",
    genre: "Action",
    description: "Dodge plasma volleys, blast escalating alien waves, and grab shield or rapid-fire power-ups.",
    controls: "← → / A D Move · Space Fire · P Pause",
    ctaLabel: "Play Alien Shooter"
  },
  {
    id: "chess",
    key: "3",
    title: "Chess",
    route: "/play/chess",
    modulePath: "/games/chess/chessView.js",
    genre: "Strategy",
    description: "Master the 8×8 board with castling, en passant, promotion, move hints, and AI or local 2-player modes.",
    controls: "Click or Tap Piece → Target Square",
    ctaLabel: "Play Chess"
  }
];

const GAME_BY_ID = new Map(GAME_CATALOG.map((g) => [g.id, g]));

const ICON_SOUND_ON = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
`;

const ICON_SOUND_OFF = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <line x1="23" y1="9" x2="17" y2="15" />
    <line x1="17" y1="9" x2="23" y2="15" />
  </svg>
`;

const BRAND_SVG = `
  <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
    <rect x="2" y="2" width="10" height="10" rx="2.5" fill="#22d3ee" />
    <rect x="14" y="2" width="10" height="10" rx="2.5" fill="#a855f7" />
    <rect x="8" y="14" width="10" height="10" rx="2.5" fill="#f59e0b" />
    <circle cx="19" cy="19" r="3" fill="#10b981" />
  </svg>
`;

function renderGameArtwork(id) {
  if (id === "tetris") {
    return `
      <svg viewBox="0 0 280 156" role="img" aria-label="Tetris blocks artwork">
        <defs>
          <linearGradient id="t-bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0b1f33" />
            <stop offset="100%" stop-color="#07101f" />
          </linearGradient>
          <filter id="t-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <rect x="64" y="8" width="152" height="140" rx="10" fill="url(#t-bg)" stroke="rgba(34,211,238,0.45)" stroke-width="1.5" />
        <g stroke="rgba(34,211,238,0.12)" stroke-width="1">
          <line x1="88" y1="12" x2="88" y2="144" /><line x1="112" y1="12" x2="112" y2="144" />
          <line x1="136" y1="12" x2="136" y2="144" /><line x1="160" y1="12" x2="160" y2="144" />
          <line x1="184" y1="12" x2="184" y2="144" />
          <line x1="68" y1="32" x2="212" y2="32" /><line x1="68" y1="56" x2="212" y2="56" />
          <line x1="68" y1="80" x2="212" y2="80" /><line x1="68" y1="104" x2="212" y2="104" />
          <line x1="68" y1="128" x2="212" y2="128" />
        </g>
        <!-- Falling T-piece (cyan highlight) -->
        <g filter="url(#t-glow)">
          <rect x="114" y="22" width="20" height="20" rx="3" fill="#22d3ee" stroke="#cffafe" stroke-width="1.2" />
          <rect x="90" y="46" width="20" height="20" rx="3" fill="#22d3ee" stroke="#cffafe" stroke-width="1.2" />
          <rect x="114" y="46" width="20" height="20" rx="3" fill="#22d3ee" stroke="#cffafe" stroke-width="1.2" />
          <rect x="138" y="46" width="20" height="20" rx="3" fill="#22d3ee" stroke="#cffafe" stroke-width="1.2" />
        </g>
        <!-- Ghost outline -->
        <g fill="none" stroke="rgba(34,211,238,0.45)" stroke-dasharray="3 2" stroke-width="1.2">
          <rect x="114" y="82" width="20" height="20" rx="3" />
          <rect x="90" y="106" width="20" height="20" rx="3" />
          <rect x="114" y="106" width="20" height="20" rx="3" />
          <rect x="138" y="106" width="20" height="20" rx="3" />
        </g>
        <!-- Settled blocks -->
        <rect x="66" y="124" width="20" height="20" rx="3" fill="#0ea5e9" stroke="#bae6fd" stroke-width="1" />
        <rect x="90" y="124" width="20" height="20" rx="3" fill="#0ea5e9" stroke="#bae6fd" stroke-width="1" />
        <rect x="114" y="124" width="20" height="20" rx="3" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1" />
        <rect x="138" y="124" width="20" height="20" rx="3" fill="#2dd4bf" stroke="#ccfbf1" stroke-width="1" />
        <rect x="162" y="124" width="20" height="20" rx="3" fill="#2dd4bf" stroke="#ccfbf1" stroke-width="1" />
        <rect x="186" y="124" width="20" height="20" rx="3" fill="#0284c7" stroke="#bae6fd" stroke-width="1" />
        <rect x="162" y="100" width="20" height="20" rx="3" fill="#06b6d4" stroke="#cffafe" stroke-width="1" />
        <rect x="186" y="100" width="20" height="20" rx="3" fill="#0284c7" stroke="#bae6fd" stroke-width="1" />
        <rect x="186" y="76" width="20" height="20" rx="3" fill="#0891b2" stroke="#a5f3fc" stroke-width="1" />
      </svg>
    `;
  }

  if (id === "alien-shooter") {
    return `
      <svg viewBox="0 0 280 156" role="img" aria-label="Alien Shooter spacecraft artwork">
        <defs>
          <radialGradient id="a-neb" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stop-color="rgba(168,85,247,0.34)" />
            <stop offset="100%" stop-color="rgba(16,185,129,0)" />
          </radialGradient>
          <filter id="a-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.8" result="b" />
            <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <rect x="14" y="8" width="252" height="140" rx="12" fill="#090717" stroke="rgba(168,85,247,0.45)" stroke-width="1.5" />
        <rect x="14" y="8" width="252" height="140" rx="12" fill="url(#a-neb)" />
        <!-- Stars -->
        <g fill="#e2e8f0" opacity="0.75">
          <circle cx="42" cy="28" r="1.4" /><circle cx="84" cy="18" r="1" /><circle cx="212" cy="24" r="1.5" />
          <circle cx="242" cy="56" r="1.1" /><circle cx="34" cy="96" r="1.2" /><circle cx="232" cy="116" r="1.4" />
          <circle cx="62" cy="126" r="1" /><circle cx="196" cy="130" r="1" />
        </g>
        <!-- Alien fleet -->
        <g filter="url(#a-glow)">
          <!-- Left alien -->
          <path d="M74 36h20v12h-4v6h-4v-6h-4v6h-4v-6h-4z" fill="#a855f7" />
          <rect x="78" y="40" width="4" height="4" fill="#090717" />
          <rect x="86" y="40" width="4" height="4" fill="#090717" />
          <!-- Center commander alien -->
          <path d="M124 24h32l6 10-4 12h-8v6h-6v-6h-8v6h-6v-6h-8l-4-12z" fill="#c084fc" stroke="#f3e8ff" stroke-width="1" />
          <rect x="131" y="34" width="6" height="5" rx="1" fill="#10b981" />
          <rect x="143" y="34" width="6" height="5" rx="1" fill="#10b981" />
          <!-- Right alien -->
          <path d="M186 36h20v12h-4v6h-4v-6h-4v6h-4v-6h-4z" fill="#a855f7" />
          <rect x="190" y="40" width="4" height="4" fill="#090717" />
          <rect x="198" y="40" width="4" height="4" fill="#090717" />
        </g>
        <!-- Laser beams -->
        <g filter="url(#a-glow)">
          <rect x="138" y="64" width="4" height="22" rx="2" fill="#34d399" />
          <rect x="128" y="84" width="3" height="14" rx="1.5" fill="#10b981" opacity="0.85" />
          <rect x="149" y="84" width="3" height="14" rx="1.5" fill="#10b981" opacity="0.85" />
        </g>
        <!-- Enemy bolt -->
        <circle cx="96" cy="78" r="3.5" fill="#f472b6" filter="url(#a-glow)" />
        <!-- Player ship -->
        <g filter="url(#a-glow)">
          <polygon points="140,104 162,134 146,128 140,136 134,128 118,134" fill="#10b981" stroke="#d1fae5" stroke-width="1.2" />
          <polygon points="140,111 146,124 134,124" fill="#a7f3d0" />
          <rect x="137" y="135" width="6" height="8" rx="3" fill="#a855f7" />
        </g>
      </svg>
    `;
  }

  // Chess artwork
  return `
    <svg viewBox="0 0 280 156" role="img" aria-label="Chess board and crown pieces artwork">
      <defs>
        <linearGradient id="c-gold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fde68a" />
          <stop offset="55%" stop-color="#f59e0b" />
          <stop offset="100%" stop-color="#b45309" />
        </linearGradient>
      </defs>
      <!-- Mini board -->
      <g transform="translate(56, 12)">
        <rect x="0" y="0" width="168" height="132" rx="10" fill="#1f1710" stroke="rgba(245,158,11,0.55)" stroke-width="1.8" />
        <g transform="translate(10, 10)">
          <!-- Row 0 -->
          <rect x="0" y="0" width="37" height="28" fill="#f5f0e1" />
          <rect x="37" y="0" width="37" height="28" fill="#3a2d21" />
          <rect x="74" y="0" width="37" height="28" fill="#f5f0e1" />
          <rect x="111" y="0" width="37" height="28" fill="#3a2d21" />
          <!-- Row 1 -->
          <rect x="0" y="28" width="37" height="28" fill="#3a2d21" />
          <rect x="37" y="28" width="37" height="28" fill="#f5f0e1" />
          <rect x="74" y="28" width="37" height="28" fill="#3a2d21" />
          <rect x="111" y="28" width="37" height="28" fill="#f5f0e1" />
          <!-- Row 2 -->
          <rect x="0" y="56" width="37" height="28" fill="#f5f0e1" />
          <rect x="37" y="56" width="37" height="28" fill="#3a2d21" />
          <rect x="74" y="56" width="37" height="28" fill="rgba(245,158,11,0.45)" />
          <rect x="111" y="56" width="37" height="28" fill="#3a2d21" />
          <!-- Row 3 -->
          <rect x="0" y="84" width="37" height="28" fill="#3a2d21" />
          <rect x="37" y="84" width="37" height="28" fill="#f5f0e1" />
          <rect x="74" y="84" width="37" height="28" fill="#3a2d21" />
          <rect x="111" y="84" width="37" height="28" fill="#f5f0e1" />
          <!-- Highlight target dot -->
          <circle cx="92.5" cy="70" r="5" fill="#fde68a" opacity="0.9" />
          <!-- Gold King silhouette -->
          <g transform="translate(55.5, 42)" fill="url(#c-gold)" stroke="#2b1a06" stroke-width="1.4" stroke-linejoin="round">
            <rect x="-2" y="-29" width="4" height="10" rx="1" />
            <rect x="-6" y="-25" width="12" height="3.5" rx="1" />
            <path d="M-12 -14 C-12 -22 12 -22 12 -14 L9 2 L-9 2 Z" />
            <rect x="-12" y="2" width="24" height="6" rx="2" />
            <rect x="-14" y="9" width="28" height="4.5" rx="2" />
          </g>
          <!-- Ivory Queen silhouette -->
          <g transform="translate(129.5, 72)" fill="#f5f0e1" stroke="#3a2d21" stroke-width="1.3" stroke-linejoin="round">
            <circle cx="-11" cy="-21" r="2.6" />
            <circle cx="0" cy="-25" r="2.8" />
            <circle cx="11" cy="-21" r="2.6" />
            <path d="M-11 -18 L-6 -7 L0 -22 L6 -7 L11 -18 L9 4 L-9 4 Z" />
            <rect x="-11" y="4" width="22" height="5" rx="2" />
          </g>
        </g>
      </g>
    </svg>
  `;
}

function formatStatsBadge(id, stats) {
  if (id === "tetris") {
    return `Best <strong>${stats.tetris.highScore.toLocaleString()}</strong> · ${stats.tetris.bestLines} lines`;
  }
  if (id === "alien-shooter") {
    return `Best <strong>${stats.alien.highScore.toLocaleString()}</strong> · W${stats.alien.bestWave}`;
  }
  const { wins, draws, losses } = stats.chess;
  return `<strong>${wins}W</strong> / ${draws}D / ${losses}L`;
}

function getGameIdFromPath(pathname) {
  const match = pathname.match(/^\/play\/([^/?#]+)\/?$/);
  if (!match) return null;
  return GAME_BY_ID.has(match[1]) ? match[1] : null;
}

function isEditableTarget(target) {
  if (!target || !(target instanceof Element)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function createApp() {
  const root = document.getElementById("app");
  if (!root) return;

  const sound = createSound();
  const storage = createStorage();

  let screen = "hub";
  let activeGameId = null;
  let activeModule = null;
  let navToken = 0;
  const moduleRetryVersions = new Map();

  function renderMuteButtonContent() {
    const muted = sound.isMuted();
    return `${muted ? ICON_SOUND_OFF : ICON_SOUND_ON}<span class="mute-label">${muted ? "Muted" : "Sound On"}</span>`;
  }

  function syncMuteButtons() {
    const muted = sound.isMuted();
    root.querySelectorAll('[data-action="toggle-mute"]').forEach((btn) => {
      btn.setAttribute("aria-pressed", String(muted));
      btn.setAttribute("aria-label", muted ? "Unmute sound effects" : "Mute sound effects");
      btn.innerHTML = renderMuteButtonContent();
    });
  }

  function updateHubStatsBadges() {
    const stats = storage.getStats();
    for (const game of GAME_CATALOG) {
      const badge = root.querySelector(`[data-stats-for="${game.id}"]`);
      if (badge) {
        badge.innerHTML = formatStatsBadge(game.id, stats);
      }
    }
  }

  function unmountActiveGame() {
    if (activeModule && typeof activeModule.unmount === "function") {
      try {
        activeModule.unmount();
      } catch (err) {
        console.error("Error unmounting game module:", err);
      }
    }
    activeModule = null;
  }

  function renderHub() {
    const stats = storage.getStats();
    screen = "hub";
    activeGameId = null;

    const cardsHtml = GAME_CATALOG.map((game) => `
      <article class="game-card" data-game="${game.id}">
        <div class="card-art">
          ${renderGameArtwork(game.id)}
          <span class="card-key-badge" aria-hidden="true">Key ${game.key}</span>
        </div>
        <div class="card-body">
          <div class="card-top-row">
            <span class="genre-pill">${game.genre}</span>
            <span class="stats-badge" data-stats-for="${game.id}">${formatStatsBadge(game.id, stats)}</span>
          </div>
          <h2 class="card-title">${game.title}</h2>
          <p class="card-desc">${game.description}</p>
          <p class="card-controls"><span>Controls</span>${game.controls}</p>
          <button type="button" class="launch-btn" data-launch="${game.id}">
            ${game.ctaLabel} <span aria-hidden="true">→</span>
          </button>
        </div>
      </article>
    `).join("");

    root.innerHTML = `
      <section class="hub-screen" data-screen="hub" aria-label="Arcade Trio game hub">
        <header class="hub-header">
          <div class="hub-brand">
            <div class="brand-mark">${BRAND_SVG}</div>
            <div class="hub-title-group">
              <h1 class="hub-title">Arcade Trio</h1>
              <p class="hub-tagline">Three timeless classics. Zero clutter. Instant play.</p>
            </div>
          </div>
          <div class="hub-header-actions">
            <button type="button" class="mute-btn" data-action="toggle-mute" aria-pressed="${sound.isMuted()}" aria-label="${sound.isMuted() ? "Unmute sound effects" : "Mute sound effects"}">
              ${renderMuteButtonContent()}
            </button>
          </div>
        </header>

        <div class="hub-intro">
          <p>Choose your game below. Progress and high scores are saved automatically in your browser.</p>
          <span class="hub-shortcut-hint">
            Quick launch:
            <kbd class="kbd-chip">1</kbd> Tetris
            <kbd class="kbd-chip">2</kbd> Alien Shooter
            <kbd class="kbd-chip">3</kbd> Chess
          </span>
        </div>

        <div class="games-grid">
          ${cardsHtml}
        </div>

        <footer class="hub-footer">
          <span>Arcade Trio · Built for Cloudflare Workers</span>
          <span>Web Audio Synth SFX · Local High Scores</span>
        </footer>
      </section>
    `;

    root.querySelectorAll("[data-launch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gameId = btn.getAttribute("data-launch");
        sound.play("click");
        openGame(gameId, { pushState: true });
      });
    });

    root.querySelectorAll('[data-action="toggle-mute"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMuted = sound.toggleMute();
        syncMuteButtons();
        if (!nextMuted) sound.play("click");
      });
    });
  }

  function renderGameShell(game) {
    screen = "game";
    activeGameId = game.id;

    const pillsHtml = GAME_CATALOG.map((item) => {
      const isActive = item.id === game.id;
      return `
        <button
          type="button"
          class="switcher-pill${isActive ? " is-active" : ""}"
          data-switch="${item.id}"
          ${isActive ? 'aria-current="page"' : ""}
        >${item.title}</button>
      `;
    }).join("");

    root.innerHTML = `
      <section class="game-screen" data-screen="game" data-active-game="${game.id}" aria-label="${game.title} game view">
        <header class="game-topbar">
          <div class="topbar-left">
            <button type="button" class="back-hub-btn" data-action="back-hub">← Back to Hub</button>
          </div>
          <nav class="switcher-nav" aria-label="Switch game">
            ${pillsHtml}
          </nav>
          <div class="topbar-right">
            <button type="button" class="mute-btn" data-action="toggle-mute" aria-pressed="${sound.isMuted()}" aria-label="${sound.isMuted() ? "Unmute sound effects" : "Mute sound effects"}">
              ${renderMuteButtonContent()}
            </button>
          </div>
        </header>
        <main class="game-stage" data-game-container>
          <div class="game-status-panel" role="status">
            <h2>Loading ${game.title}…</h2>
            <p>Preparing game assets and controls.</p>
          </div>
        </main>
      </section>
    `;

    root.querySelector('[data-action="back-hub"]')?.addEventListener("click", () => {
      sound.play("click");
      goToHub({ pushState: true });
    });

    root.querySelectorAll("[data-switch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetId = btn.getAttribute("data-switch");
        if (targetId === activeGameId) return;
        sound.play("click");
        openGame(targetId, { pushState: true });
      });
    });

    root.querySelectorAll('[data-action="toggle-mute"]').forEach((btn) => {
      btn.addEventListener("click", (event) => {
        const nextMuted = sound.toggleMute();
        syncMuteButtons();
        if (!nextMuted) sound.play("click");
        // Otherwise Space would toggle mute instead of reaching the game.
        releasePointerFocus(event);
      });
    });
  }

  function renderGameError(container, game, err) {
    const safeMessage = err?.message ? String(err.message) : "Unable to load game module.";
    container.innerHTML = `
      <div class="game-status-panel is-error" role="alert">
        <h2>${game.title} isn't ready yet</h2>
        <p data-error-message></p>
        <div class="game-status-actions">
          <button type="button" class="status-btn primary" data-error-action="retry">Retry</button>
          <button type="button" class="status-btn" data-error-action="reload">Reload Page</button>
          <button type="button" class="status-btn" data-error-action="hub">← Back to Hub</button>
        </div>
      </div>
    `;
    container.querySelector("[data-error-message]").textContent = safeMessage;
    container.querySelector('[data-error-action="retry"]')?.addEventListener("click", () => {
      sound.play("click");
      openGame(game.id, { pushState: false });
    });
    container.querySelector('[data-error-action="reload"]')?.addEventListener("click", () => {
      // Retrying the entry module cannot clear a failed nested import cached
      // by this document. The explicit reload starts a fresh module graph.
      window.location.reload();
    });
    container.querySelector('[data-error-action="hub"]')?.addEventListener("click", () => {
      sound.play("click");
      goToHub({ pushState: true });
    });
  }

  function goToHub({ pushState = false } = {}) {
    navToken += 1;
    unmountActiveGame();
    if (pushState && window.location.pathname !== "/") {
      window.history.pushState({ screen: "hub" }, "", "/");
    }
    document.title = "Arcade Trio — Tetris, Alien Shooter & Chess";
    renderHub();
  }

  async function openGame(gameId, { pushState = false } = {}) {
    const game = GAME_BY_ID.get(gameId);
    if (!game) {
      goToHub({ pushState: false });
      return;
    }

    const token = ++navToken;
    unmountActiveGame();

    if (pushState && window.location.pathname !== game.route) {
      window.history.pushState({ screen: "game", gameId: game.id }, "", game.route);
    }

    document.title = `${game.title} — Arcade Trio`;
    renderGameShell(game);

    const container = root.querySelector("[data-game-container]");
    if (!container) return;

    const retryVersion = moduleRetryVersions.get(game.id) || 0;
    const importUrl = retryVersion > 0 ? `${game.modulePath}?retry=${retryVersion}` : game.modulePath;

    try {
      const mod = await import(importUrl);
      if (token !== navToken) return;

      if (!mod || typeof mod.mount !== "function") {
        throw new Error(`Module ${game.modulePath} does not export a mount(container, ctx) function.`);
      }

      container.innerHTML = "";
      const ctx = {
        sound,
        storage,
        onStatsChange() {
          updateHubStatsBadges();
        }
      };
      activeModule = mod.mount(container, ctx) ?? null;
    } catch (err) {
      if (token !== navToken) return;
      moduleRetryVersions.set(game.id, retryVersion + 1);
      activeModule = null;
      console.error(`Failed to load ${game.id}:`, err);
      renderGameError(container, game, err);
    }
  }

  window.addEventListener("keydown", (event) => {
    if (screen !== "hub") return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isEditableTarget(event.target)) return;

    const game = GAME_CATALOG.find((item) => item.key === event.key);
    if (!game) return;

    event.preventDefault();
    sound.play("click");
    openGame(game.id, { pushState: true });
  });

  window.addEventListener("popstate", () => {
    const routeGameId = getGameIdFromPath(window.location.pathname);
    if (routeGameId) {
      openGame(routeGameId, { pushState: false });
    } else {
      goToHub({ pushState: false });
    }
  });

  const initialGameId = getGameIdFromPath(window.location.pathname);
  if (initialGameId) {
    openGame(initialGameId, { pushState: false });
  } else {
    renderHub();
  }
}

createApp();
