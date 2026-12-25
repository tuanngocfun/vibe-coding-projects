/**
 * Shared input helpers for the game views and the app shell.
 */

/**
 * A mouse or touch click leaves focus on the button it hit. In a keyboard game
 * that is a trap: the next Space (hard drop / fire) re-activates that button
 * instead of reaching the game. Drop focus after pointer clicks only — a
 * keyboard activation reports detail === 0 and must keep its focus.
 */
export function releasePointerFocus(event) {
  if (!event || !(event.detail > 0)) return;
  const active = globalThis.document?.activeElement;
  if (active && typeof active.blur === "function" && active !== globalThis.document.body) {
    active.blur();
  }
}

/** Browser and OS shortcuts (Ctrl+R, Cmd+L, Alt+Left…) never belong to a game. */
export function hasSystemModifier(event) {
  return Boolean(event?.ctrlKey || event?.metaKey || event?.altKey);
}
