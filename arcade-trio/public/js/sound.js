import { createMusic } from "./songs.js";
import { EFFECTS } from "./audioManifest.js";

const MUTE_KEY = "arcade-trio:muted";

export const SOUND_NAMES = Object.freeze([
  "click",
  "move",
  "rotate",
  "drop",
  "clear",
  "tetris",
  "shoot",
  "hit",
  "explosion",
  "powerup",
  "capture",
  "check",
  "win",
  "gameover",
  "lock",
  "nova",
  "warn",
  "token",
  "glass",
  "splash",
  "puck",
  "buzz",
  "turn",
  "hold",
  "levelup",
  "hover",
  "launch",
  "open",
  "close"
]);

function readMuted() {
  try {
    return globalThis.localStorage?.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMuted(muted) {
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    // Ignore storage errors (private mode / quota / SSR)
  }
}

function getAudioContextCtor() {
  if (typeof globalThis === "undefined") return null;
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

/**
 * Effects that repeat many times a minute drift up to 8% in pitch so they never
 * sound machine-stamped. Musical cues stay in tune.
 */
const DRIFTING = new Set(["move", "rotate", "drop", "lock", "shoot", "hit", "explosion", "capture", "click", "glass", "puck", "turn"]);
const DRIFT_CENTS = 133;

/** Loud moments briefly pull the music down so they read clearly. */
const DUCKING = new Set(["tetris", "explosion", "nova", "check", "win", "gameover", "token", "warn"]);
const DUCK_GAIN = 0.55; // about -5 dB
const DUCK_RECOVERY_S = 0.7;

/** Files are stored with headroom; these bring music and effects to playing level. */
const MUSIC_LEVEL = 1.8;
const SFX_LEVEL = 2.6;
/** The same sound twice within this time is one sound, only louder. Skip it. */
const REPEAT_GAP_S = 0.03;
/** A sound asked for this long before the audio starts is stale. */
const PENDING_MS = 250;
/** A request that hangs this long is given up. */
const LOAD_TIMEOUT_MS = 30_000;
/** A failed effect is asked for again after 5 s, then 10, 20 and so on. */
const RETRY_MS = 5000;

let driftCents = 0;

function tone(ctx, { type = "square", freq = 440, endFreq = null, duration = 0.08, gain = 0.08, delay = 0 }) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.detune.value = driftCents;
  osc.frequency.setValueAtTime(Math.max(20, freq), now);
  if (endFreq !== null && endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.01, duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(ctx.sfxBus);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** One second of white noise, built once per audio context. */
function getNoise(ctx) {
  if (!ctx.arcadeNoise) {
    const sampleRate = ctx.sampleRate || 44100;
    const buffer = ctx.createBuffer(1, sampleRate, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    ctx.arcadeNoise = buffer;
  }
  return ctx.arcadeNoise;
}

function noiseBurst(ctx, { duration = 0.14, gain = 0.09, delay = 0, filterFreq = 900 }) {
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.frequency.exponentialRampToValueAtTime(120, now + duration);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, now);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.sfxBus);
  src.start(now);
  src.stop(now + duration + 0.02);
}

function synthesize(ctx, name) {
  switch (name) {
    case "click":
      tone(ctx, { type: "triangle", freq: 620, endFreq: 420, duration: 0.045, gain: 0.06 });
      break;
    case "move":
      tone(ctx, { type: "square", freq: 240, endFreq: 210, duration: 0.035, gain: 0.035 });
      break;
    case "rotate":
      tone(ctx, { type: "triangle", freq: 420, endFreq: 680, duration: 0.06, gain: 0.05 });
      break;
    case "drop":
      tone(ctx, { type: "triangle", freq: 180, endFreq: 75, duration: 0.09, gain: 0.09 });
      break;
    case "clear":
      tone(ctx, { type: "square", freq: 523.25, duration: 0.07, gain: 0.055, delay: 0 });
      tone(ctx, { type: "square", freq: 659.25, duration: 0.08, gain: 0.055, delay: 0.055 });
      tone(ctx, { type: "square", freq: 783.99, duration: 0.11, gain: 0.055, delay: 0.11 });
      break;
    case "tetris":
      tone(ctx, { type: "square", freq: 523.25, duration: 0.075, gain: 0.06, delay: 0 });
      tone(ctx, { type: "square", freq: 659.25, duration: 0.075, gain: 0.06, delay: 0.06 });
      tone(ctx, { type: "square", freq: 783.99, duration: 0.075, gain: 0.06, delay: 0.12 });
      tone(ctx, { type: "sawtooth", freq: 1046.5, duration: 0.22, gain: 0.065, delay: 0.18 });
      break;
    case "shoot":
      tone(ctx, { type: "sawtooth", freq: 880, endFreq: 220, duration: 0.075, gain: 0.045 });
      break;
    case "hit":
      tone(ctx, { type: "square", freq: 210, endFreq: 95, duration: 0.06, gain: 0.055 });
      break;
    case "explosion":
      noiseBurst(ctx, { duration: 0.24, gain: 0.11, filterFreq: 1100 });
      tone(ctx, { type: "sawtooth", freq: 140, endFreq: 42, duration: 0.22, gain: 0.07 });
      break;
    case "powerup":
      tone(ctx, { type: "triangle", freq: 440, duration: 0.06, gain: 0.06, delay: 0 });
      tone(ctx, { type: "triangle", freq: 587.33, duration: 0.06, gain: 0.06, delay: 0.05 });
      tone(ctx, { type: "triangle", freq: 880, duration: 0.14, gain: 0.065, delay: 0.1 });
      break;
    case "capture":
      tone(ctx, { type: "triangle", freq: 310, endFreq: 140, duration: 0.08, gain: 0.08 });
      noiseBurst(ctx, { duration: 0.05, gain: 0.04, filterFreq: 1800 });
      break;
    case "check":
      tone(ctx, { type: "sawtooth", freq: 587.33, duration: 0.09, gain: 0.055, delay: 0 });
      tone(ctx, { type: "sawtooth", freq: 783.99, duration: 0.14, gain: 0.06, delay: 0.09 });
      break;
    case "win":
      tone(ctx, { type: "triangle", freq: 523.25, duration: 0.1, gain: 0.07, delay: 0 });
      tone(ctx, { type: "triangle", freq: 659.25, duration: 0.1, gain: 0.07, delay: 0.09 });
      tone(ctx, { type: "triangle", freq: 783.99, duration: 0.1, gain: 0.07, delay: 0.18 });
      tone(ctx, { type: "triangle", freq: 1046.5, duration: 0.28, gain: 0.08, delay: 0.27 });
      break;
    case "gameover":
      tone(ctx, { type: "sawtooth", freq: 392, duration: 0.14, gain: 0.055, delay: 0 });
      tone(ctx, { type: "sawtooth", freq: 329.63, duration: 0.14, gain: 0.055, delay: 0.13 });
      tone(ctx, { type: "sawtooth", freq: 261.63, duration: 0.16, gain: 0.055, delay: 0.26 });
      tone(ctx, { type: "sawtooth", freq: 196, duration: 0.34, gain: 0.06, delay: 0.4 });
      break;
    case "lock":
      tone(ctx, { type: "triangle", freq: 130, endFreq: 90, duration: 0.05, gain: 0.07 });
      break;
    case "nova":
      noiseBurst(ctx, { duration: 0.7, gain: 0.16, filterFreq: 2600 });
      tone(ctx, { type: "sine", freq: 90, endFreq: 30, duration: 0.6, gain: 0.2 });
      tone(ctx, { type: "sawtooth", freq: 1200, endFreq: 120, duration: 0.45, gain: 0.05 });
      break;
    case "warn":
      tone(ctx, { type: "square", freq: 880, duration: 0.06, gain: 0.045 });
      tone(ctx, { type: "square", freq: 880, duration: 0.06, gain: 0.045, delay: 0.11 });
      break;
    case "token":
      tone(ctx, { type: "square", freq: 987.77, duration: 0.07, gain: 0.05 });
      tone(ctx, { type: "square", freq: 1318.5, duration: 0.34, gain: 0.05, delay: 0.07 });
      break;
    case "glass":
      tone(ctx, { type: "sine", freq: 1568, endFreq: 1720, duration: 0.09, gain: 0.05 });
      break;
    case "splash":
      noiseBurst(ctx, { duration: 0.9, gain: 0.2, filterFreq: 1500 });
      break;
    case "puck":
      tone(ctx, { type: "triangle", freq: 720, endFreq: 340, duration: 0.05, gain: 0.09 });
      noiseBurst(ctx, { duration: 0.03, gain: 0.05, filterFreq: 4200 });
      break;
    case "buzz":
      tone(ctx, { type: "sawtooth", freq: 118, duration: 0.16, gain: 0.04 });
      tone(ctx, { type: "square", freq: 1180, duration: 0.05, gain: 0.02 });
      break;
    case "hold":
    case "open":
      tone(ctx, { type: "triangle", freq: 392, endFreq: 523, duration: 0.12, gain: 0.06 });
      break;
    case "close":
      tone(ctx, { type: "triangle", freq: 523, endFreq: 392, duration: 0.12, gain: 0.05 });
      break;
    case "hover":
      tone(ctx, { type: "triangle", freq: 1240, duration: 0.025, gain: 0.02 });
      break;
    case "launch":
    case "levelup":
      synthesize(ctx, "powerup");
      break;
    case "turn":
      tone(ctx, { type: "sine", freq: 196, endFreq: 261, duration: 0.3, gain: 0.09 });
      noiseBurst(ctx, { duration: 0.26, gain: 0.03, filterFreq: 700 });
      break;
    default:
      break;
  }
}

export function createSound({ settings } = {}) {
  let muted = readMuted();
  let ctx = null;
  let master = null;
  let musicVolume = null;
  let musicDuck = null;
  let wantedTheme = null;
  let pending = null;
  const listeners = new Set();
  /** url -> { buffer, loading, failures, retryAt } */
  const effects = new Map();
  const lastPlayed = new Map();
  const lastVariant = new Map();

  const volume = (name, fallback) => settings?.get(name) ?? fallback;
  const sfxLevel = () => volume("sfxVolume", 0.8) * SFX_LEVEL;
  const musicLevel = () => volume("musicVolume", 0.45) * MUSIC_LEVEL;

  /** effects -> sfxBus -> master; music -> duck -> volume -> master -> limiter. */
  function buildGraph(audio) {
    const limiter = audio.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(audio.destination);
    master = audio.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(limiter);
    audio.sfxBus = audio.createGain();
    audio.sfxBus.gain.value = sfxLevel();
    audio.sfxBus.connect(master);
    musicVolume = audio.createGain();
    musicVolume.gain.value = musicLevel();
    musicVolume.connect(master);
    musicDuck = audio.createGain();
    musicDuck.connect(musicVolume);
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  const hidden = () => Boolean(globalThis.document?.hidden);
  const swallow = () => {};

  function onStateChange() {
    // Autoplay or a late resume can wake the audio behind a tab nobody sees.
    if (ctx.state === "running" && hidden()) ctx.suspend?.().catch(swallow);
    if (ctx.state === "running" && pending) {
      const { name, at } = pending;
      pending = null;
      if (performance.now() - at < PENDING_MS) playNow(name);
    }
    notify();
  }

  /** iPhones silence web audio with the ringer switch unless the page is a player. */
  function claimAudioSession() {
    try {
      if (globalThis.navigator?.audioSession) navigator.audioSession.type = muted ? "auto" : "playback";
    } catch {
      // Not supported here.
    }
  }

  function ensureContext() {
    if (!ctx) {
      // An audio context may start by itself, so a hidden page does not get one yet.
      if (hidden()) return null;
      const Ctor = getAudioContextCtor();
      if (!Ctor) return null;
      try {
        const audio = new Ctor();
        buildGraph(audio);
        ctx = audio;
        ctx.addEventListener?.("statechange", onStateChange);
      } catch {
        return null;
      }
      claimAudioSession();
    }
    // "suspended" before the first gesture, "interrupted" after a phone call on iOS.
    if (ctx.state !== "running" && ctx.state !== "closed" && !hidden()) {
      ctx.resume?.().catch(swallow);
    }
    return ctx;
  }

  async function load(url) {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(new Error(`${url}: timed out`)), LOAD_TIMEOUT_MS);
    try {
      const response = await fetch(url, { signal: giveUp.signal });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }

  /** Each file stands alone: one that fails is retried later without touching the rest. */
  function loadEffect(url) {
    let entry = effects.get(url);
    if (!entry) effects.set(url, (entry = { buffer: null, loading: false, failures: 0, retryAt: 0 }));
    if (entry.buffer || entry.loading || Date.now() < entry.retryAt) return;
    entry.loading = true;
    load(url).then(
      (buffer) => { entry.buffer = buffer; },
      () => {
        entry.retryAt = Date.now() + RETRY_MS * 2 ** entry.failures;
        entry.failures += 1;
      }
    ).finally(() => { entry.loading = false; });
  }

  /** Each game has its own set of effects; `ui` is shared and fills the gaps. */
  function loadBank(name) {
    for (const url of Object.values(EFFECTS[name] ?? {}).flat()) loadEffect(url);
  }

  function readyVariants(bank, name) {
    const buffers = (EFFECTS[bank]?.[name] ?? []).map((url) => effects.get(url)?.buffer).filter(Boolean);
    return buffers.length > 0 ? buffers : null;
  }

  const music = createMusic({ getContext: () => ctx, getBus: () => musicDuck, getNoise, load });

  function duck(audio) {
    const now = audio.currentTime;
    musicDuck.gain.cancelScheduledValues(now);
    musicDuck.gain.setTargetAtTime(DUCK_GAIN, now, 0.015);
    musicDuck.gain.setTargetAtTime(1, now + 0.18, DUCK_RECOVERY_S / 3);
  }

  function playNow(name) {
    // Effects turned all the way down must not dip the music either.
    if (volume("sfxVolume", 0.8) <= 0) return;
    const now = ctx.currentTime;
    if (now - (lastPlayed.get(name) ?? -1) < REPEAT_GAP_S) return;
    lastPlayed.set(name, now);
    const variants = readyVariants(wantedTheme, name) ?? readyVariants("ui", name);
    driftCents = DRIFTING.has(name) ? (Math.random() * 2 - 1) * DRIFT_CENTS : 0;
    if (variants) {
      let index = Math.floor(Math.random() * variants.length);
      if (variants.length > 1 && index === lastVariant.get(name)) index = (index + 1) % variants.length;
      lastVariant.set(name, index);
      const source = ctx.createBufferSource();
      source.buffer = variants[index];
      source.playbackRate.value = 2 ** (driftCents / 3 / 1200);
      source.connect(ctx.sfxBus);
      source.start();
    } else {
      synthesize(ctx, name);
    }
    if (DUCKING.has(name)) duck(ctx);
  }

  function applyMute(nextMuted) {
    muted = Boolean(nextMuted);
    writeMuted(muted);
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.01);
    claimAudioSession();
    if (!muted) ensureContext();
    syncMusic();
    notify();
    return muted;
  }

  let playingTheme = null;
  function syncMusic() {
    if (muted || !ctx) {
      if (playingTheme) music.stop();
      playingTheme = null;
      return;
    }
    loadBank("ui");
    if (wantedTheme) loadBank(wantedTheme);
    const next = volume("musicVolume", 0.45) > 0 ? wantedTheme : null;
    if (next === playingTheme) return;
    playingTheme = next;
    if (next) music.start(next);
    else music.stop();
  }

  settings?.subscribe?.(() => {
    if (ctx) {
      ctx.sfxBus.gain.setTargetAtTime(sfxLevel(), ctx.currentTime, 0.02);
      musicVolume.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.02);
    }
    syncMusic();
  });

  // Nothing should play from a tab nobody is looking at.
  globalThis.document?.addEventListener?.("visibilitychange", () => {
    if (hidden()) {
      ctx?.suspend?.().catch(swallow);
    } else if (!muted) {
      // Always resume: after a quick flick the state still reads "running" while
      // the suspend is on its way.
      ctx?.resume?.().catch(swallow);
      ensureContext();
      syncMusic();
    }
  });

  return {
    play(name) {
      if (muted || !name) return;
      try {
        if (!ensureContext()) return;
        if (ctx.state === "running") playNow(name);
        // Queued on a stopped clock, sounds would all burst out at once later.
        else pending = { name, at: performance.now() };
      } catch {
        // Never break gameplay due to audio errors
      }
    },
    /** Browsers only allow audio after a gesture; call this from one. */
    unlock() {
      if (muted) return;
      ensureContext();
      syncMusic();
    },
    /** "muted", "locked" (the browser is waiting for a tap) or "on". */
    status() {
      if (muted) return "muted";
      return getAudioContextCtor() && ctx?.state !== "running" ? "locked" : "on";
    },
    onStatusChange(listener) {
      listeners.add(listener);
    },
    startMusic(theme) {
      wantedTheme = theme;
      syncMusic();
    },
    stopMusic() {
      wantedTheme = null;
      music.setIntensity(0);
      syncMusic();
    },
    setIntensity(value) {
      music.setIntensity(value);
    },
    isMuted() {
      return muted;
    },
    setMuted(nextMuted) {
      return applyMute(nextMuted);
    },
    toggleMute() {
      return applyMute(!muted);
    }
  };
}
