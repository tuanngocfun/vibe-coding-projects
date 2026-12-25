import { releasePointerFocus } from "./input.js";
import { createSlot } from "./persist.js";

/** Level buttons for the puzzle games: pick any level, see which are solved, and return to the last one. */
export function createLevelPicker(host, { levels, solved, slotKey, onPick }) {
  const slot = createSlot(slotKey, (raw) => ({ last: levels.some((level) => level.id === raw?.last) ? raw.last : levels[0].id }));
  let index = Math.max(0, levels.findIndex((level) => level.id === slot.read().last));

  host.innerHTML = levels.map((level, i) =>
    `<button type="button" class="level-btn" data-level="${i}" title="${level.name}">${i + 1}</button>`).join("");

  function sync() {
    const done = solved();
    for (const button of host.children) {
      const level = levels[Number(button.dataset.level)];
      const best = done[level.id];
      button.classList.toggle("is-solved", Boolean(best));
      button.setAttribute("aria-label", `Level ${Number(button.dataset.level) + 1}, ${level.name}${best ? `, solved in ${best}` : ""}`);
      if (Number(button.dataset.level) === index) button.setAttribute("aria-current", "true");
      else button.removeAttribute("aria-current");
    }
  }

  function pick(next) {
    index = Math.min(levels.length - 1, Math.max(0, next));
    slot.write({ last: levels[index].id });
    sync();
    onPick(levels[index], index);
  }

  host.addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");
    if (!button) return;
    pick(Number(button.dataset.level));
    // Otherwise Space would press this button again instead of reaching the game.
    releasePointerFocus(event);
  });
  sync();

  return {
    sync, pick,
    get index() { return index; },
    get level() { return levels[index]; },
    get isLast() { return index === levels.length - 1; }
  };
}
