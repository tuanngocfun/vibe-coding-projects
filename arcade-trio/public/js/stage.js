import { hasSystemModifier, releasePointerFocus } from "./input.js";

/**
 * The frame every canvas game stands in: sizing, one animation loop, pausing,
 * keys, buttons and the result card. Games supply rules and drawing only.
 *
 * `world()` returns the playfield size in game units; drawing uses those units.
 * `actions` maps a name to a function. Buttons with data-action and the `keys`
 * map (event.code -> action name) both run them.
 */
export function createStage(container, {
  id, label, world, panel = "", legend = [], actions = {}, keys = {}, isLive = () => true, pausable = true, onKeyUp = null, onPause = null
}) {
  container.innerHTML = `
    <div class="stage-view ${id}-view">
      <div class="stage-frame">
        <canvas class="stage-canvas" data-testid="${id}-canvas" role="img" aria-label="${label}"></canvas>
        <div class="stage-overlay" data-role="pause-overlay" data-testid="${id}-paused" hidden>
          <div class="stage-card">
            <h2>Paused</h2>
            <div class="stage-card-actions">
              <button type="button" class="key-btn is-primary" data-action="pause">Resume</button>
              <button type="button" class="key-btn" data-action="restart">Restart</button>
            </div>
          </div>
        </div>
        <div class="stage-overlay" data-role="result" data-testid="${id}-result" hidden>
          <div class="stage-card" data-role="result-card"></div>
        </div>
      </div>
      <aside class="stage-panel" aria-label="Score and controls">
        ${panel}
        ${legend.length ? `<details class="stage-legend"><summary>Keys</summary><dl>${legend.map(([name, ...caps]) =>
          `<div><dt>${name}</dt><dd>${caps.map((cap) => `<kbd class="key">${cap}</kbd>`).join("")}</dd></div>`).join("")}</dl></details>` : ""}
      </aside>
    </div>`;

  const root = container.querySelector(".stage-view");
  const $ = (selector) => root.querySelector(selector);
  const canvas = $("canvas");
  const g = canvas.getContext("2d");
  const pauseOverlay = $('[data-role="pause-overlay"]');
  const resultOverlay = $('[data-role="result"]');
  const cleanups = [];
  const shown = new Map();
  let rafId = 0;
  let last = 0;
  let paused = false;
  let destroyed = false;
  let frameFn = null;

  function listen(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  function fit() {
    if (destroyed) return;
    const { w, h } = world();
    const narrow = innerWidth <= 760;
    const short = !narrow && innerHeight <= 480;
    const panelBox = $(".stage-panel");
    const frameTop = container.getBoundingClientRect().top + scrollY;
    const room = container.clientWidth - 2 * parseFloat(getComputedStyle(container).paddingLeft || 0);
    const maxW = narrow ? room : room - (short ? 218 : 250);
    const maxH = innerHeight - frameTop - (narrow ? Math.min(panelBox.offsetHeight, 210) + 30 : 30);
    const scale = Math.max(0.2, Math.min(maxW / w, Math.max(narrow ? 300 : 250, maxH) / h));
    canvas.style.width = `${Math.floor(w * scale)}px`;
    canvas.style.height = `${Math.floor(h * scale)}px`;
    const dpr = Math.min(2, Math.max(1, devicePixelRatio || 1));
    canvas.width = Math.round(w * scale * dpr);
    canvas.height = Math.round(h * scale * dpr);
  }

  function setPaused(next) {
    if (!pausable || paused === next || (next && !isLive())) return paused;
    paused = next;
    pauseOverlay.hidden = !paused;
    const button = root.querySelector('.stage-panel [data-action="pause"]');
    if (button) button.textContent = paused ? "Resume" : "Pause";
    onPause?.(paused);
    return paused;
  }

  function run(name, event) {
    if (name === "pause") setPaused(!paused);
    else {
      if (name === "restart") setPaused(false);
      else if (paused) return;
      actions[name]?.(event);
    }
  }

  listen(root, "click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button || button.disabled) return;
    run(button.dataset.action, event);
    releasePointerFocus(event);
  });

  listen(window, "keydown", (event) => {
    // Settings is a modal dialog; its keys are not the game's.
    if (document.querySelector("dialog[open]")) return;
    if (hasSystemModifier(event) || event.target?.closest?.("input, textarea, select")) return;
    if ((event.code === "Space" || event.code === "Enter") && event.target?.closest?.("button, a, summary")) return;
    const name = { KeyP: pausable ? "pause" : undefined, KeyR: "restart", ...keys }[event.code];
    if (!name) return;
    event.preventDefault();
    if (event.repeat && !keys.repeatable?.has(name)) return;
    run(name, event);
  });
  if (onKeyUp) listen(window, "keyup", onKeyUp);

  listen(window, "blur", () => setPaused(true));
  listen(document, "visibilitychange", () => { if (document.hidden) setPaused(true); });
  listen(window, "resize", fit);

  function tick(now) {
    rafId = requestAnimationFrame(tick);
    const dt = last === 0 ? 0 : Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const { w, h } = world();
    g.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    frameFn(g, paused ? 0 : dt, paused);
  }

  return {
    root, $, canvas, g, listen, fit, setPaused,
    get paused() { return paused; },
    start(fn) {
      frameFn = fn;
      fit();
      rafId = requestAnimationFrame(tick);
    },
    /** Write to the DOM only when the value changed. */
    show(role, value) {
      if (shown.get(role) === value) return;
      shown.set(role, value);
      const el = $(`[data-role="${role}"]`);
      if (el) el.textContent = value;
    },
    showResult({ title, badge = "", rows = [], buttons }) {
      $('[data-role="result-card"]').innerHTML = `
        <h2>${title}</h2>
        ${badge ? `<p class="stage-badge">${badge}</p>` : ""}
        ${rows.length ? `<dl>${rows.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("")}</dl>` : ""}
        <div class="stage-card-actions">${buttons.map(([action, text], i) =>
          `<button type="button" class="key-btn${i === 0 ? " is-primary" : ""}" data-action="${action}">${text}</button>`).join("")}</div>`;
      resultOverlay.hidden = false;
    },
    hideResult() {
      resultOverlay.hidden = true;
    },
    /** Pointer position in playfield units. */
    toWorld(event) {
      const box = canvas.getBoundingClientRect();
      const { w, h } = world();
      return { x: ((event.clientX - box.left) / box.width) * w, y: ((event.clientY - box.top) / box.height) * h };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(rafId);
      for (const cleanup of cleanups) cleanup();
      container.innerHTML = "";
    }
  };
}
