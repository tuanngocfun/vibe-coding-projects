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
  "gameover"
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

function tone(ctx, { type = "square", freq = 440, endFreq = null, duration = 0.08, gain = 0.08, delay = 0 }) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freq), now);
  if (endFreq !== null && endFreq !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
  }
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.01, duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function noiseBurst(ctx, { duration = 0.14, gain = 0.09, delay = 0, filterFreq = 900 }) {
  const sampleRate = ctx.sampleRate || 44100;
  const frameCount = Math.max(1, Math.floor(sampleRate * duration));
  const buffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }

  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.frequency.exponentialRampToValueAtTime(120, now + duration);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, now);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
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
    default:
      break;
  }
}

export function createSound() {
  let muted = readMuted();
  let ctx = null;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      if (ctx.state === "suspended" && typeof ctx.resume === "function") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    } catch {
      return null;
    }
  }

  return {
    play(name) {
      if (muted || !name) return;
      try {
        const audioCtx = ensureContext();
        if (!audioCtx) return;
        synthesize(audioCtx, name);
      } catch {
        // Never break gameplay due to audio errors
      }
    },
    isMuted() {
      return muted;
    },
    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      writeMuted(muted);
      return muted;
    },
    toggleMute() {
      muted = !muted;
      writeMuted(muted);
      return muted;
    }
  };
}
