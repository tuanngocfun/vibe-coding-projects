/**
 * Just-in-time control hints: one prompt at a time, cleared by doing the thing
 * it asks for. Players who have already done it never see it again.
 */
export function createCoach(host, { settings, steps }) {
  const el = document.createElement("div");
  el.className = "coach";
  el.setAttribute("aria-hidden", "true");
  host.appendChild(el);

  const touch = Boolean(globalThis.matchMedia?.("(pointer: coarse)")?.matches);
  let shown = null;

  function next() {
    if (!settings || !settings.get("hints")) return null;
    const coached = settings.get("coached");
    return steps.find((step) => !coached[step.id] && (step.when?.() ?? true)) ?? null;
  }

  function render() {
    const step = next();
    if (step === shown) return;
    shown = step;
    el.classList.toggle("is-visible", Boolean(step));
    if (step) el.innerHTML = touch ? step.touch : step.keys;
  }

  render();
  const unsubscribe = settings?.subscribe?.(render);

  return {
    /** Re-check steps whose `when` condition may have changed. */
    refresh: render,
    done(id) {
      if (shown?.id === id) settings.markCoached(id);
    },
    destroy() {
      unsubscribe?.();
      el.remove();
    }
  };
}
