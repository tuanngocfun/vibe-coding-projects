import { releasePointerFocus } from "./input.js";

const SLIDERS = [
  ["musicVolume", "Music"],
  ["sfxVolume", "Effects"],
  ["shake", "Screen shake"]
];

const SWITCHES = [
  ["reduceFlashes", "Softer flashes", "Swaps bright full-screen flashes for gentle fades"],
  ["reduceMotion", "Less motion", "Stops the cabinet demos, piece slides and parallax"],
  ["blockSymbols", "Tetris symbols", "Marks every piece with its own shape as well as its color"],
  ["scanlines", "Scanlines", "Light CRT texture over Tetris and Alien Shooter"],
  ["hints", "Control hints", "Short prompts until you have used each control once"]
];

/** Native modal: traps focus, closes on Escape and makes the page inert. */
export function createSettingsPanel({ settings, sound, onOpen }) {
  const dialog = document.createElement("dialog");
  dialog.className = "settings-dialog";
  dialog.setAttribute("aria-labelledby", "settings-title");
  dialog.innerHTML = `
    <form method="dialog" class="settings-form">
      <h2 id="settings-title">Settings</h2>
      <div class="settings-group">
        ${SLIDERS.map(([id, label]) => `
          <label class="settings-slider">
            <span>${label}</span>
            <input type="range" min="0" max="100" step="5" data-setting="${id}" />
            <output data-output="${id}"></output>
          </label>`).join("")}
      </div>
      <div class="settings-group">
        ${SWITCHES.map(([id, label, detail]) => `
          <label class="settings-switch">
            <input type="checkbox" data-setting="${id}" />
            <span><strong>${label}</strong><small>${detail}</small></span>
          </label>`).join("")}
      </div>
      <div class="settings-actions">
        <button type="button" class="key-btn" data-settings-action="reset">Restore defaults</button>
        <button type="submit" class="key-btn is-primary" data-settings-action="done">Done</button>
      </div>
    </form>
  `;
  document.body.appendChild(dialog);

  function sync() {
    for (const [id] of SLIDERS) {
      const percent = Math.round(settings.get(id) * 100);
      dialog.querySelector(`[data-setting="${id}"]`).value = String(percent);
      dialog.querySelector(`[data-output="${id}"]`).textContent = percent === 0 ? "Off" : `${percent}%`;
    }
    for (const [id] of SWITCHES) {
      dialog.querySelector(`[data-setting="${id}"]`).checked = settings.get(id);
    }
  }

  dialog.addEventListener("input", (event) => {
    const id = event.target.dataset.setting;
    if (!id) return;
    settings.set(id, event.target.type === "checkbox" ? event.target.checked : Number(event.target.value) / 100);
    sync();
  });
  dialog.addEventListener("change", (event) => {
    if (event.target.dataset.setting === "sfxVolume") sound.play("powerup");
  });
  // The hub and the games listen for keys on window and document. Stop keys at
  // the top while the dialog is open: a click on its plain text moves focus to
  // the page body, so guarding the dialog element alone would let them through.
  window.addEventListener("keydown", (event) => {
    if (dialog.open) event.stopPropagation();
  }, { capture: true });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => sound.play("close"));
  dialog.querySelector('[data-settings-action="reset"]').addEventListener("click", () => {
    settings.reset();
    sync();
  });

  return {
    open(event) {
      onOpen?.();
      sync();
      // Before showModal, which moves focus inside and remembers where to return
      // it: to the button for keyboard users, to the game after a pointer click.
      releasePointerFocus(event);
      dialog.showModal();
    },
    isOpen() {
      return dialog.open;
    },
    close() {
      if (dialog.open) dialog.close();
    }
  };
}
