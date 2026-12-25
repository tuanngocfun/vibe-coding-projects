import test from "node:test";
import assert from "node:assert/strict";
import { createSettings, defaultSettings } from "../../public/js/settings.js";
import { createTokens, TOKENS } from "../../public/js/tokens.js";
import { THEMES } from "../../public/js/music.js";

function withGlobals(t, values) {
  for (const [key, value] of Object.entries(values)) {
    const saved = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => {
      if (saved) Object.defineProperty(globalThis, key, saved);
      else delete globalThis[key];
    });
  }
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value)
  };
}

test("settings persist, clamp bad values and notify subscribers", (t) => {
  withGlobals(t, { localStorage: memoryStorage() });
  const settings = createSettings();
  let calls = 0;
  const unsubscribe = settings.subscribe(() => { calls += 1; });
  settings.set("shake", 7);
  settings.set("blockSymbols", true);
  unsubscribe();
  settings.set("hints", false);
  assert.equal(calls, 2);

  const reloaded = createSettings();
  assert.equal(reloaded.get("shake"), 1);
  assert.equal(reloaded.get("blockSymbols"), true);
  assert.equal(reloaded.get("hints"), false);
});

test("corrupt settings fall back to defaults field by field", (t) => {
  withGlobals(t, {
    localStorage: memoryStorage({
      "arcade-trio:settings:v1": JSON.stringify({ musicVolume: "loud", shake: null, scanlines: 0, sfxVolume: 0.3 })
    })
  });
  const settings = createSettings();
  assert.deepEqual(settings.all(), { ...defaultSettings(), sfxVolume: 0.3 });
});

test("reduced-motion preference turns shake and flashes down before first use", (t) => {
  withGlobals(t, { localStorage: memoryStorage(), matchMedia: () => ({ matches: true }) });
  const settings = createSettings();
  assert.equal(settings.get("shake"), 0);
  assert.equal(settings.get("reduceFlashes"), true);
  assert.equal(settings.get("reduceMotion"), true);
});

test("a token is awarded once and unknown ids are ignored", (t) => {
  withGlobals(t, { localStorage: memoryStorage() });
  const awarded = [];
  const tokens = createTokens({ onAward: (token) => awarded.push(token.id) });
  assert.equal(tokens.award(TOKENS[0].id), true);
  assert.equal(tokens.award(TOKENS[0].id), false);
  assert.equal(tokens.award("made-up"), false);
  assert.deepEqual(awarded, [TOKENS[0].id]);
  assert.equal(createTokens().count(), 1);
});

test("every music voice loops in step and starts at a reachable intensity", () => {
  for (const [name, theme] of Object.entries(THEMES)) {
    const loop = Math.max(...theme.voices.map((voice) => voice.notes.length));
    for (const voice of theme.voices) {
      assert.equal(loop % voice.notes.length, 0, `${name} voice length`);
      assert.ok(voice.from >= 0 && voice.from < 1, `${name} voice threshold`);
    }
    assert.ok(theme.voices.some((voice) => voice.from === 0), `${name} is never silent`);
  }
});
