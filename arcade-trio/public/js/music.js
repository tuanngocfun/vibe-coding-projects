/**
 * The stand-in score: a small Web Audio step sequencer that plays when a song
 * file cannot be loaded (see songs.js). Each voice joins at its own intensity.
 */
// A rest in the note grids below.
const _ = null;

function midiToHz(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

export const THEMES = Object.freeze({
  // C minor, late and unhurried.
  hub: {
    bpm: 84,
    voices: [
      { from: 0, type: "triangle", gain: 0.13, hold: 3, notes: [36, _, _, _, _, _, 43, _, 36, _, _, _, _, _, _, _, 41, _, _, _, _, _, 48, _, 41, _, _, _, 43, _, _, _] },
      { from: 0, type: "sine", gain: 0.07, hold: 3, notes: [_, _, 67, _, _, _, 75, _, _, _, 74, _, 70, _, _, _, _, _, 72, _, _, _, 68, _, _, _, 71, _, 67, _, _, _] }
    ]
  },
  // A minor, ticking and patient; the counter-line arrives as the stack rises.
  tetris: {
    bpm: 104,
    voices: [
      { from: 0, type: "triangle", gain: 0.16, hold: 1.8, notes: [45, _, _, _, 45, _, _, _, 41, _, _, _, 41, _, _, _, 43, _, _, _, 43, _, _, _, 40, _, _, _, 40, _, 44, _] },
      { from: 0, type: "square", gain: 0.028, hold: 0.7, notes: [69, _, 72, _, 76, _, 72, _, 69, _, 72, _, 77, _, 72, _, 67, _, 71, _, 74, _, 71, _, 68, _, 71, _, 76, _, 74, _] },
      { from: 0.45, type: "square", gain: 0.02, hold: 0.5, notes: [_, 81, _, 79, _, _, 76, _, _, 81, _, 84, _, _, 81, _, _, 79, _, 83, _, _, 79, _, _, 80, _, 83, _, 88, _, 86] },
      { from: 0.7, type: "noise", gain: 0.03, hold: 0.25, notes: [_, _, 1, _, _, _, 1, _, _, _, 1, _, _, _, 1, _, _, _, 1, _, _, _, 1, _, _, _, 1, _, _, _, 1, 1] }
    ]
  },
  // E Phrygian over a pulsing low string; percussion and lead join under pressure.
  alien: {
    bpm: 138,
    voices: [
      { from: 0, type: "sawtooth", gain: 0.06, hold: 0.8, cutoff: 420, notes: [40, _, 40, 40, _, 40, _, 40, 40, _, 40, 40, _, 40, _, 40, 41, _, 41, 41, _, 41, _, 41, 38, _, 38, 38, _, 38, _, 39] },
      { from: 0.25, type: "noise", gain: 0.045, hold: 0.3, notes: [_, _, _, _, 1, _, _, _, _, _, _, _, 1, _, _, 1, _, _, _, _, 1, _, _, _, _, _, _, _, 1, _, 1, 1] },
      { from: 0.4, type: "square", gain: 0.022, hold: 0.6, notes: [64, _, _, 67, _, _, 65, _, 64, _, _, 71, _, _, 67, _, 65, _, _, 69, _, _, 72, _, 62, _, _, 65, _, _, 63, _] },
      { from: 0.75, type: "sawtooth", gain: 0.02, hold: 0.45, cutoff: 1800, notes: [76, 79, 76, 83, 76, 79, 76, 84, 76, 79, 76, 83, 76, 79, 76, 81, 77, 81, 77, 84, 77, 81, 77, 86, 74, 77, 74, 81, 74, 77, 75, 79] }
    ]
  },
  // D Dorian, room-tone slow. Leaves long gaps for thinking.
  chess: {
    bpm: 58,
    voices: [
      { from: 0, type: "triangle", gain: 0.11, hold: 7, notes: [38, _, _, _, _, _, _, _, 43, _, _, _, _, _, _, _, 45, _, _, _, _, _, _, _, 38, _, _, _, _, _, _, _] },
      { from: 0, type: "sine", gain: 0.075, hold: 4, notes: [_, _, 65, _, 69, _, _, _, _, _, 67, _, 71, _, _, _, _, _, 64, _, 72, _, _, _, _, _, 69, _, 65, _, _, _] },
      { from: 0.5, type: "sine", gain: 0.05, hold: 3, notes: [_, _, _, _, _, _, 77, _, _, _, _, _, _, 74, _, _, _, _, _, _, _, 76, _, _, _, _, _, _, _, _, 73, _] }
    ]
  },
  // D minor in a rolling six, like oars; the high line arrives with the water.
  tidewall: {
    bpm: 124,
    voices: [
      { from: 0, type: "triangle", gain: 0.15, hold: 1.7, notes: [38, _, _, 45, _, 45, 38, _, _, 45, _, 43, 34, _, _, 41, _, 41, 36, _, _, 43, _, 40] },
      { from: 0, type: "square", gain: 0.024, hold: 1.2, notes: [62, _, 65, 69, _, _, 67, _, 65, 64, _, _, 65, _, 62, 58, _, _, 60, _, 64, 67, _, _] },
      { from: 0.25, type: "noise", gain: 0.035, hold: 0.4, notes: [_, _, _, 1, _, _, _, _, _, 1, _, 1] },
      { from: 0.55, type: "square", gain: 0.018, hold: 0.7, notes: [74, _, 77, 81, _, 77, 79, _, 77, 76, _, 74, 77, _, 74, 70, _, 74, 72, _, 76, 79, _, 76] }
    ]
  },
  // F minor strut with gaps in the bass; the stabs come in as the rally builds.
  hockey: {
    bpm: 112,
    voices: [
      { from: 0, type: "sawtooth", gain: 0.075, hold: 0.9, cutoff: 520, notes: [41, _, _, 41, _, _, 53, _, 44, _, _, 46, _, 46, _, _, 41, _, _, 41, _, _, 51, _, 39, _, 39, _, _, 40, _, _] },
      { from: 0, type: "noise", gain: 0.032, hold: 0.25, notes: [_, _, 1, _, 1, _, 1, _, _, _, 1, _, 1, _, 1, 1] },
      { from: 0.35, type: "square", gain: 0.022, hold: 0.45, notes: [_, _, _, _, 68, _, _, 68, _, _, _, _, 72, _, _, _, _, _, _, _, 68, _, _, 65, _, _, 63, _, _, _, 64, _] },
      { from: 0.65, type: "square", gain: 0.02, hold: 0.6, notes: [77, _, 80, _, _, 77, _, 75, _, _, 72, _, 75, _, _, _, 77, _, 80, _, _, 84, _, 82, _, 80, _, _, 75, _, 76, _] }
    ]
  },
  // G Lydian, plucked and curious, with the odd wrong-sounding note left in.
  signwright: {
    bpm: 88,
    voices: [
      { from: 0, type: "triangle", gain: 0.13, hold: 2.2, notes: [43, _, _, _, 50, _, _, _, 45, _, _, _, 52, _, _, _, 43, _, _, _, 50, _, _, _, 42, _, _, _, 49, _, _, _] },
      { from: 0, type: "sine", gain: 0.06, hold: 1.3, notes: [_, _, 71, _, _, 73, _, 74, _, _, _, _, 76, _, _, _, _, _, 78, _, _, 74, _, 73, _, _, 69, _, _, _, _, _] },
      { from: 0.5, type: "square", gain: 0.012, hold: 0.5, notes: [83, _, _, 86, _, _, 85, _, _, _, 81, _, _, _, _, _] }
    ]
  },
  // E minor pentatonic music box. Each lamp lit brings in another voice.
  quarter: {
    bpm: 62,
    voices: [
      { from: 0, type: "sine", gain: 0.1, hold: 7, notes: [40, _, _, _, _, _, _, _, 47, _, _, _, _, _, _, _, 36, _, _, _, _, _, _, _, 43, _, _, _, _, _, _, _] },
      { from: 0, type: "sine", gain: 0.055, hold: 3, notes: [76, _, _, 79, _, _, 83, _, _, _, 81, _, _, _, _, _, 74, _, _, 76, _, _, 79, _, _, _, 71, _, _, _, _, _] },
      { from: 0.3, type: "triangle", gain: 0.05, hold: 2.4, notes: [_, _, 64, _, 67, _, _, _, _, _, _, _, 71, _, 69, _] },
      { from: 0.9, type: "sine", gain: 0.03, hold: 2, notes: [88, _, 91, _, _, _, 95, _, _, _, _, _, 93, _, 91, _, 86, _, _, _, 88, _, _, _, 91, _, _, _, _, _, _, _] }
    ]
  }
});

const LOOKAHEAD_S = 0.28;
const TICK_MS = 90;
/** The voices above were mixed far too quietly; this brings them up to the songs. */
const LEVEL = 4;

export function createSynthMusic({ getContext, getBus, getNoise }) {
  let theme = null;
  let step = 0;
  let nextStepAt = 0;
  let timer = null;
  let intensity = 0;

  function playVoice(ctx, voice, note, at, stepSeconds) {
    const length = voice.hold * stepSeconds;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(voice.gain * LEVEL, at + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(0.05, length));

    let source;
    if (voice.type === "noise") {
      source = ctx.createBufferSource();
      source.buffer = getNoise(ctx);
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 5200;
      source.connect(highpass);
      highpass.connect(amp);
    } else {
      source = ctx.createOscillator();
      source.type = voice.type;
      source.frequency.value = midiToHz(note);
      if (voice.cutoff) {
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = voice.cutoff * (1 + intensity * 0.8);
        source.connect(lowpass);
        lowpass.connect(amp);
      } else {
        source.connect(amp);
      }
    }
    amp.connect(getBus());
    source.start(at);
    source.stop(at + Math.max(0.06, length) + 0.03);
  }

  function pump() {
    timer = null;
    if (!theme) return;
    const ctx = getContext();
    if (ctx && ctx.state === "running") {
      const stepSeconds = 60 / theme.bpm / 4;
      // After a stall (background tab) restart from now rather than catching up.
      if (nextStepAt < ctx.currentTime) nextStepAt = ctx.currentTime + 0.05;
      while (nextStepAt < ctx.currentTime + LOOKAHEAD_S) {
        for (const voice of theme.voices) {
          const note = voice.notes[step % voice.notes.length];
          if (note !== null && intensity >= voice.from) playVoice(ctx, voice, note, nextStepAt, stepSeconds);
        }
        step += 1;
        nextStepAt += stepSeconds;
      }
    }
    timer = setTimeout(pump, TICK_MS);
  }

  return {
    start(name) {
      this.stop();
      theme = THEMES[name] ?? null;
      step = 0;
      nextStepAt = 0;
      intensity = 0;
      if (theme) pump();
    },
    stop() {
      theme = null;
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    setIntensity(value) {
      intensity = Math.min(1, Math.max(0, Number(value) || 0));
    }
  };
}
