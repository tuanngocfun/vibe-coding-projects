import { createSlot } from "./persist.js";

const SETTINGS_KEY = "arcade-trio:settings:v1";
const SCHEMA_VERSION = 1;

function prefersReducedMotion() {
  try {
    return Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
  } catch {
    return false;
  }
}

export function defaultSettings() {
  const calm = prefersReducedMotion();
  return {
    schemaVersion: SCHEMA_VERSION,
    musicVolume: 0.45,
    sfxVolume: 0.8,
    shake: calm ? 0 : 0.7,
    reduceFlashes: calm,
    reduceMotion: calm,
    blockSymbols: false,
    scanlines: true,
    hints: true,
    coached: {}
  };
}

function unit(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && value !== null ? Math.min(1, Math.max(0, num)) : fallback;
}

function flag(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

export function normalizeSettings(raw) {
  const base = defaultSettings();
  if (!raw || typeof raw !== "object") return base;
  const coached = {};
  if (raw.coached && typeof raw.coached === "object") {
    for (const [id, done] of Object.entries(raw.coached)) {
      if (done === true) coached[id] = true;
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    musicVolume: unit(raw.musicVolume, base.musicVolume),
    sfxVolume: unit(raw.sfxVolume, base.sfxVolume),
    shake: unit(raw.shake, base.shake),
    reduceFlashes: flag(raw.reduceFlashes, base.reduceFlashes),
    reduceMotion: flag(raw.reduceMotion, base.reduceMotion),
    blockSymbols: flag(raw.blockSymbols, base.blockSymbols),
    scanlines: flag(raw.scanlines, base.scanlines),
    hints: flag(raw.hints, base.hints),
    coached
  };
}

export function createSettings() {
  const slot = createSlot(SETTINGS_KEY, normalizeSettings);
  const listeners = new Set();
  let current = slot.read();

  return {
    get(name) {
      return current[name];
    },
    all() {
      return { ...current };
    },
    set(name, value) {
      current = slot.write({ ...current, [name]: value });
      for (const listener of listeners) listener(current, name);
      return current[name];
    },
    /** A finished control hint never comes back unless hints are reset. */
    markCoached(id) {
      if (!current.coached[id]) this.set("coached", { ...current.coached, [id]: true });
    },
    reset() {
      current = slot.write(null);
      for (const listener of listeners) listener(current, null);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
