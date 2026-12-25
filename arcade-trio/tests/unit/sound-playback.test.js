import test from "node:test";
import assert from "node:assert/strict";
import { createSound } from "../../public/js/sound.js";
import { EFFECTS, SONGS } from "../../public/js/audioManifest.js";

/** A stand-in browser: an audio clock, a network and a page that can be hidden. */
function browser(t, { state = "running", hidden = false, respond = () => "ok", settings = {}, stored = {} } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const requests = [];
  const sources = [];
  const ducks = [];
  const calls = { suspend: 0, resume: 0, contexts: 0 };
  const visibility = [];
  let ctx;

  const param = (value = 0) => ({
    value, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {},
    setTargetAtTime(to) { this.target = to; if (to === 0.55) ducks.push(to); }
  });
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, gain: param(1), frequency: param(), detune: param(), ...extra });
  const source = (kind) => node({
    kind, playbackRate: param(1), live: false, start() { this.live = true; sources.push(this); }, stop() { this.live = false; }
  });

  class FakeContext {
    constructor() {
      calls.contexts += 1;
      ctx = this;
      Object.assign(this, { state, currentTime: 1, sampleRate: 48000, destination: {}, listeners: [] });
    }
    // Like the real thing: the promise and the state change arrive later, in order.
    change(next) { return Promise.resolve().then(() => { this.state = next; for (const listen of this.listeners) listen(); }); }
    addEventListener(_, listen) { this.listeners.push(listen); }
    suspend() { calls.suspend += 1; return this.change("suspended"); }
    resume() { calls.resume += 1; return this.change("running"); }
    createGain() { return node(); }
    createBiquadFilter() { return node(); }
    createDynamicsCompressor() { return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }); }
    createOscillator() { return source("synth"); }
    createBufferSource() { return source("file"); }
    createBuffer(_, length) { return { getChannelData: () => new Float32Array(length) }; }
    async decodeAudioData(bytes) { return { url: new TextDecoder().decode(bytes) }; }
  }

  const document = {
    hidden,
    addEventListener(type, listen) { if (type === "visibilitychange") visibility.push(listen); }
  };
  const fetch = async (url, { signal } = {}) => {
    requests.push(url);
    const answer = respond(url, requests.filter((other) => other === url).length);
    if (answer === "stall") return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
    if (answer === "fail") return { ok: false, status: 503 };
    return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer };
  };
  const saved = new Map(Object.entries(stored));
  const localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };

  for (const [key, value] of Object.entries({ AudioContext: FakeContext, document, fetch, localStorage })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
  }

  const values = { musicVolume: 0.45, sfxVolume: 0.8, ...settings };
  const watchers = [];
  const sound = createSound({ settings: { get: (key) => values[key], subscribe: (watch) => watchers.push(watch) } });
  const settle = async () => { for (let i = 0; i < 60; i += 1) await Promise.resolve(); };
  return {
    sound, requests, sources, ducks, calls, saved, settle,
    get ctx() { return ctx; },
    loops: () => sources.filter((item) => item.loop && item.live),
    set(key, value) { values[key] = value; for (const watch of watchers) watch(); },
    async show(visible) { document.hidden = !visible; for (const listen of visibility) listen(); await settle(); },
    async wait(ms) { t.mock.timers.tick(ms); await settle(); }
  };
}

const songOf = (loop) => Object.keys(SONGS).find((name) => loop.buffer.url === SONGS[name].base || loop.buffer.url === SONGS[name].high);
const strip = (url) => url.split("?")[0];
const isEffect = (url) => url.includes("/sfx/");

test("one broken effect is retried a few times and never reloads the healthy ones (#17)", async (t) => {
  const broken = EFFECTS.tetris.move[1];
  const page = browser(t, { respond: (url) => (url === broken ? "fail" : "ok") });
  page.sound.unlock();
  page.sound.startMusic("tetris");
  await page.settle();
  for (let i = 0; i < 200; i += 1) {
    page.sound.unlock();
    await page.wait(300);
  }
  const counts = new Map();
  for (const url of page.requests.filter(isEffect)) counts.set(url, (counts.get(url) ?? 0) + 1);
  for (const [url, count] of counts) if (url !== broken) assert.equal(count, 1, `${strip(url)} fetched ${count} times`);
  assert.ok(counts.get(broken) >= 2 && counts.get(broken) <= 6, `broken file fetched ${counts.get(broken)} times in a minute`);

  page.sources.length = 0;
  for (let i = 0; i < 12; i += 1) {
    page.ctx.currentTime += 1;
    page.sound.play("move");
  }
  assert.ok(page.sources.every((item) => item.kind === "file" && item.buffer.url !== broken), "its healthy variants still play");
  assert.equal(page.sources.length, 12);
});

test("an effect with no healthy file is synthesised, and comes back once it loads (#17)", async (t) => {
  const page = browser(t, { respond: (url, nth) => (url.includes("tetris_hold") && nth === 1 ? "fail" : "ok") });
  page.sound.unlock();
  page.sound.startMusic("tetris");
  await page.settle();
  page.sources.length = 0;
  page.sound.play("hold");
  assert.equal(page.sources[0].kind, "synth");
  await page.wait(60_000);
  page.sound.unlock();
  await page.settle();
  page.ctx.currentTime += 1;
  page.sound.play("hold");
  assert.equal(page.sources.at(-1).kind, "file");
});

test("gestures during a slow load do not request anything twice (#17)", async (t) => {
  const page = browser(t, { respond: () => "stall" });
  page.sound.unlock();
  page.sound.startMusic("tetris");
  for (let i = 0; i < 20; i += 1) page.sound.unlock();
  await page.settle();
  assert.equal(new Set(page.requests).size, page.requests.length);
});

test("a stalled song gives way to the synth, then takes over if it arrives (#17)", async (t) => {
  let release;
  const page = browser(t);
  const quick = globalThis.fetch;
  globalThis.fetch = (url, options) => (url === SONGS.chess.base ? new Promise((resolve) => { release = () => resolve(quick(url, options)); }) : quick(url, options));
  page.sound.unlock();
  page.sound.startMusic("chess");
  await page.settle();
  assert.equal(page.sources.length, 0);
  await page.wait(8000);
  assert.ok(page.sources.some((item) => item.kind === "synth"), "the stand-in score plays");
  release();
  await page.settle();
  assert.deepEqual(page.loops().map(songOf), ["chess", "chess"]);
  const notes = page.sources.length;
  page.ctx.currentTime += 5;
  await page.wait(2000);
  assert.equal(page.sources.length, notes, "the stand-in stops");
});

test("a song that arrives after leaving never starts (#17)", async (t) => {
  let release;
  const page = browser(t);
  const quick = globalThis.fetch;
  globalThis.fetch = (url, options) => (url === SONGS.chess.base ? new Promise((resolve) => { release = () => resolve(quick(url, options)); }) : quick(url, options));
  page.sound.unlock();
  page.sound.startMusic("chess");
  await page.wait(8000);
  page.sound.stopMusic();
  page.sound.startMusic("hub");
  await page.settle();
  release();
  await page.settle();
  await page.wait(8000);
  assert.deepEqual(page.loops().map(songOf), ["hub"]);
});

test("a song whose tense layer is missing still plays its base (#17)", async (t) => {
  const page = browser(t, { respond: (url) => (url === SONGS.tetris.high ? "fail" : "ok") });
  page.sound.unlock();
  page.sound.startMusic("tetris");
  await page.settle();
  assert.deepEqual(page.loops().map((loop) => loop.buffer.url), [SONGS.tetris.base]);
});

test("a page opened in a background tab waits until it is seen (#18)", async (t) => {
  const page = browser(t, { hidden: true });
  page.sound.unlock();
  page.sound.startMusic("hub");
  page.sound.play("token");
  await page.settle();
  assert.equal(page.sources.length, 0);
  assert.notEqual(page.ctx?.state, "running");
  await page.show(true);
  assert.deepEqual(page.loops().map(songOf), ["hub"]);
  assert.equal(page.sources.length, 1, "the token from earlier is not replayed");
});

test("hiding suspends, showing resumes, and a quick flick does not leave it suspended (#18)", async (t) => {
  const page = browser(t);
  page.sound.unlock();
  page.sound.startMusic("hub");
  await page.settle();
  await page.show(false);
  assert.equal(page.ctx.state, "suspended");
  await page.show(true);
  assert.equal(page.ctx.state, "running");
  const hide = page.show(false);
  const show = page.show(true);
  await Promise.all([hide, show]);
  assert.equal(page.ctx.state, "running");
  assert.equal(page.loops().length, 1, "still one song");
});

test("audio that wakes up behind a hidden tab is put back to sleep (#18)", async (t) => {
  const page = browser(t, { state: "suspended" });
  page.sound.unlock();
  await page.settle();
  await page.show(false);
  await page.ctx.change("running");
  await page.settle();
  assert.equal(page.ctx.state, "suspended");
});

test("a muted page stays asleep when shown and keeps its choice (#18)", async (t) => {
  const page = browser(t, { stored: { "arcade-trio:muted": "1" } });
  page.sound.unlock();
  page.sound.startMusic("hub");
  await page.show(false);
  await page.show(true);
  assert.equal(page.calls.contexts, 0);
  assert.equal(page.sound.status(), "muted");
  page.sound.setMuted(false);
  await page.settle();
  assert.deepEqual(page.loops().map(songOf), ["hub"]);
});

test("moving between screens leaves exactly one song running (#18)", async (t) => {
  const page = browser(t);
  page.sound.unlock();
  for (const name of ["hub", "tetris", "hub", "alien", "hub", "signwright"]) {
    page.sound.stopMusic();
    page.sound.startMusic(name);
    if (name !== "alien") await page.settle();
  }
  await page.settle();
  assert.deepEqual(page.loops().map(songOf), ["signwright"]);
});

test("effects at volume zero neither play nor dip the music (#18)", async (t) => {
  const page = browser(t, { settings: { sfxVolume: 0 } });
  page.sound.unlock();
  await page.settle();
  page.sources.length = 0;
  page.sound.play("explosion");
  assert.deepEqual([page.sources.length, page.ducks.length], [0, 0]);
  page.set("sfxVolume", 0.5);
  page.sound.play("explosion");
  assert.deepEqual([page.sources.length > 0, page.ducks.length], [true, 1]);
});

test("the tense layer keeps its level through mute and unmute, and resets on leaving (#18)", async (t) => {
  const page = browser(t);
  const gains = [];
  const create = globalThis.AudioContext.prototype.createGain;
  globalThis.AudioContext.prototype.createGain = function createGain() { const made = create.call(this); gains.push(made); return made; };
  page.sound.unlock();
  page.sound.startMusic("quarter");
  page.sound.setIntensity(1);
  await page.settle();
  page.sound.setMuted(true);
  page.sound.setMuted(false);
  await page.settle();
  assert.equal(gains.at(-1).gain.value, 1);
  page.sound.stopMusic();
  page.sound.startMusic("quarter");
  await page.settle();
  assert.equal(gains.at(-1).gain.value, 0);
});
