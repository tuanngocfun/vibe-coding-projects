import { createSound } from "./sound.js";
import { createStorage } from "./storage.js";
import { releasePointerFocus } from "./input.js";
import { createSettings } from "./settings.js";
import { createSettingsPanel } from "./settingsPanel.js";
import { createTokens } from "./tokens.js";
import { createToaster } from "./toast.js";
import { formatStatsBadge, renderHubHtml } from "./hub.js";

const GAME_CATALOG = [
  {
    id: "tetris",
    key: "1",
    title: "Tetris",
    route: "/play/tetris",
    modulePath: "/games/tetris/tetrisView.js",
    music: "tetris",
    description: "Stack for score, or race the clock to 40 lines.",
    demoLabel: "Tetris playing itself on the cabinet screen",
    ctaLabel: "Play Tetris"
  },
  {
    id: "alien-shooter",
    key: "2",
    title: "Alien Shooter",
    route: "/play/alien-shooter",
    modulePath: "/games/alien-shooter/alienView.js",
    music: "alien",
    description: "Chain kills, charge the Nova, bring down the Mothership.",
    demoLabel: "Alien Shooter playing itself on the cabinet screen",
    ctaLabel: "Play Alien Shooter"
  },
  {
    id: "chess",
    key: "3",
    title: "Chess",
    route: "/play/chess",
    modulePath: "/games/chess/chessView.js",
    music: "chess",
    description: "Four AI levels, or two players at one board.",
    demoLabel: "Morphy's 1858 Opera Game replaying on the cabinet screen",
    ctaLabel: "Play Chess"
  },
  {
    id: "tidewall",
    key: "4",
    title: "Tidewall",
    route: "/play/tidewall",
    modulePath: "/games/tidewall/tidewallView.js",
    music: "tidewall",
    description: "Run the sea wall before the tide takes it.",
    demoLabel: "Tidewall playing itself on the cabinet screen",
    ctaLabel: "Play Tidewall"
  },
  {
    id: "glide-hockey",
    key: "5",
    title: "Glide Hockey",
    route: "/play/glide-hockey",
    modulePath: "/games/glide-hockey/hockeyView.js",
    music: "hockey",
    description: "First to seven, against the AI or a friend.",
    demoLabel: "Glide Hockey playing itself on the cabinet screen",
    ctaLabel: "Play Glide Hockey"
  },
  {
    id: "signwright",
    key: "6",
    title: "Signwright",
    route: "/play/signwright",
    modulePath: "/games/signwright/signwrightView.js",
    music: "signwright",
    description: "The signs are the rules. Push them around.",
    demoLabel: "Signwright playing itself on the cabinet screen",
    ctaLabel: "Play Signwright"
  },
  {
    id: "quarter-turn",
    key: "7",
    title: "Quarter Turn",
    route: "/play/quarter-turn",
    modulePath: "/games/quarter-turn/quarterView.js",
    music: "quarter",
    description: "Turn the building until the paths join up.",
    demoLabel: "Quarter Turn playing itself on the cabinet screen",
    ctaLabel: "Play Quarter Turn"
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

const ICON_SETTINGS = `
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" />
  </svg>
`;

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

  const settings = createSettings();
  const sound = createSound({ settings });
  const storage = createStorage();
  const toaster = createToaster();
  const tokens = createTokens({
    onAward(token) {
      sound.play("token");
      toaster.showToken(token);
    }
  });
  const settingsPanel = createSettingsPanel({
    settings,
    sound,
    onOpen: () => activeModule?.pause?.()
  });

  function applyDisplaySettings() {
    document.documentElement.classList.toggle("no-motion", settings.get("reduceMotion"));
    document.documentElement.classList.toggle("no-scanlines", !settings.get("scanlines"));
  }
  applyDisplaySettings();
  let stillDemos = settings.get("reduceMotion");
  settings.subscribe(() => {
    applyDisplaySettings();
    if (settings.get("reduceMotion") === stillDemos) return;
    stillDemos = settings.get("reduceMotion");
    if (screen === "hub") startAttract();
  });

  let screen = "hub";
  let activeGameId = null;
  let activeModule = null;
  let navToken = 0;
  let stopAttract = null;
  const moduleRetryVersions = new Map();

  const MUTE_BUTTON = {
    on: { icon: ICON_SOUND_ON, text: "Sound On", label: "Mute sound" },
    muted: { icon: ICON_SOUND_OFF, text: "Muted", label: "Unmute sound" },
    // The browser holds audio back until a gesture, so say so instead of "on".
    locked: { icon: ICON_SOUND_OFF, text: "Tap for sound", label: "Start sound" }
  };

  function renderMuteButton() {
    const status = sound.status();
    const { icon, text, label } = MUTE_BUTTON[status];
    return `<button type="button" class="bar-btn mute-btn" data-action="toggle-mute" data-sound="${status}" aria-pressed="${status === "muted"}" aria-label="${label}">${icon}<span class="mute-label">${text}</span></button>`;
  }

  function renderSettingsButton() {
    return `<button type="button" class="bar-btn" data-action="open-settings" aria-haspopup="dialog" aria-label="Settings">${ICON_SETTINGS}<span class="settings-label">Settings</span></button>`;
  }

  function bindBarButtons() {
    root.querySelector('[data-action="toggle-mute"]')?.addEventListener("click", (event) => {
      // This press may have woken the audio already; it must not also mute it.
      if (soundPress?.status === "locked") sound.unlock();
      else sound.toggleMute();
      soundPress = null;
      if (!sound.isMuted()) sound.play("click");
      // Otherwise Space would toggle mute instead of reaching the game.
      releasePointerFocus(event);
    });
    root.querySelector('[data-action="open-settings"]')?.addEventListener("click", (event) => {
      sound.play("open");
      settingsPanel.open(event);
    });
  }

  /** The demos are decoration: if they cannot load, the hub still works. */
  async function startAttract() {
    stopAttract?.();
    stopAttract = null;
    const token = navToken;
    try {
      const { runAttract } = await import("./attract.js");
      if (token !== navToken || screen !== "hub" || stopAttract) return;
      stopAttract = runAttract(root, { still: settings.get("reduceMotion") });
    } catch {
      // Screens stay dark.
    }
  }

  function syncMuteButtons() {
    const status = sound.status();
    const { icon, text, label } = MUTE_BUTTON[status];
    root.querySelectorAll('[data-action="toggle-mute"]').forEach((btn) => {
      if (btn.dataset.sound === status) return;
      btn.dataset.sound = status;
      btn.setAttribute("aria-pressed", String(status === "muted"));
      btn.setAttribute("aria-label", label);
      btn.innerHTML = `${icon}<span class="mute-label">${text}</span>`;
    });
  }
  sound.onStatusChange(syncMuteButtons);

  function updateHubStatsBadges() {
    const stats = storage.getStats();
    for (const game of GAME_CATALOG) {
      const badge = root.querySelector(`[data-stats-for="${game.id}"]`);
      if (badge) {
        badge.innerHTML = formatStatsBadge(game.id, stats);
      }
    }
  }

  function leaveCurrentScreen() {
    stopAttract?.();
    stopAttract = null;
    settingsPanel.close();
    sound.stopMusic();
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

    root.innerHTML = renderHubHtml({
      games: GAME_CATALOG,
      stats,
      tokens,
      muteButton: renderMuteButton(),
      settingsButton: renderSettingsButton()
    });
    startAttract();

    root.querySelectorAll("[data-launch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const gameId = btn.getAttribute("data-launch");
        sound.play("launch");
        openGame(gameId, { pushState: true });
      });
      btn.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") sound.play("hover");
      });
      btn.addEventListener("focus", () => {
        if (btn.matches(":focus-visible")) sound.play("hover");
      });
    });

    bindBarButtons();
    sound.startMusic("hub");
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
            <button type="button" class="back-hub-btn" data-action="back-hub"><span aria-hidden="true">←</span> Arcade</button>
          </div>
          <nav class="switcher-nav" aria-label="Switch game">
            ${pillsHtml}
          </nav>
          <div class="topbar-right">
            ${renderMuteButton()}${renderSettingsButton()}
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
    // The switcher scrolls when it runs out of room; keep the current game in sight.
    const nav = root.querySelector(".switcher-nav");
    const pill = nav.querySelector(".is-active");
    nav.scrollLeft = pill.offsetLeft - nav.offsetLeft - (nav.clientWidth - pill.offsetWidth) / 2;

    bindBarButtons();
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
    leaveCurrentScreen();
    if (pushState && window.location.pathname !== "/") {
      window.history.pushState({ screen: "hub" }, "", "/");
    }
    document.title = "After Hours Arcade — seven browser games";
    renderHub();
  }

  async function openGame(gameId, { pushState = false } = {}) {
    const game = GAME_BY_ID.get(gameId);
    if (!game) {
      goToHub({ pushState: false });
      return;
    }

    const token = ++navToken;
    leaveCurrentScreen();

    if (pushState && window.location.pathname !== game.route) {
      window.history.pushState({ screen: "game", gameId: game.id }, "", game.route);
    }

    document.title = `${game.title} — After Hours Arcade`;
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
        settings,
        tokens,
        onStatsChange() {
          updateHubStatsBadges();
        }
      };
      activeModule = mod.mount(container, ctx) ?? null;
      // Settings may have been opened while the game was still loading.
      if (settingsPanel.isOpen()) activeModule?.pause?.();
      sound.startMusic(game.music);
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
    sound.play("launch");
    openGame(game.id, { pushState: true });
  });

  /**
   * What the sound button said when this press of it began. Assistive technology
   * can click without a press, so a click the press does not explain (`detail` is
   * 0 unless a pointer made it) is read at the click itself.
   */
  let soundPress = null;
  function trackSoundPress({ type, target, key, repeat, detail }) {
    const press = (by) => { soundPress = { by, status: sound.status() }; };
    const onButton = target instanceof Element && target.closest('[data-action="toggle-mute"]');
    if (!onButton || type === "pointercancel") {
      soundPress = null;
    } else if (type === "pointerdown") {
      press("pointer");
    } else if (type === "keydown") {
      if (key !== "Enter" && key !== " ") soundPress = null;
      else if (!repeat) press("key");
    } else if (type === "click") {
      const by = detail === 0 ? "key" : "pointer";
      if (soundPress?.by !== by) press(by);
    }
  }

  // Browsers start audio only from a gesture: a press for a mouse or key, the
  // release for a finger. Whichever comes first switches the sound on.
  for (const type of ["pointerdown", "keydown", "pointerup", "pointercancel", "touchend", "keyup", "click"]) {
    window.addEventListener(type, (event) => {
      trackSoundPress(event);
      if (type !== "pointercancel") sound.unlock();
    }, { capture: true, passive: true });
  }

  window.addEventListener("popstate", () => {
    const routeGameId = getGameIdFromPath(window.location.pathname);
    if (routeGameId) {
      openGame(routeGameId, { pushState: false });
    } else {
      goToHub({ pushState: false });
    }
  });

  // Fetches the first sounds now, and plays at once where the browser allows it.
  sound.unlock();

  const initialGameId = getGameIdFromPath(window.location.pathname);
  if (initialGameId) {
    openGame(initialGameId, { pushState: false });
  } else {
    renderHub();
  }
}

createApp();
