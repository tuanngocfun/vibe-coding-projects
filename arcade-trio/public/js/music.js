/**
 * Original looping scores, one per game, played by a small Web Audio step
 * sequencer. Each voice joins at its own intensity, so the music thickens as
 * the game gets tense instead of switching tracks.
 */
// A rest in the note grids below.
const _ = null;

function midiToHz(note) {
  return 440 * 2 ** ((note - 69) / 12);
}

export const THEMES = Object.freeze({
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
  }
});

const LOOKAHEAD_S = 0.28;
const TICK_MS = 90;

export function createMusic({ getContext, getBus, getNoise }) {
  let theme = null;
  let step = 0;
  let nextStepAt = 0;
  let timer = null;
  let intensity = 0;

  function playVoice(ctx, voice, note, at, stepSeconds) {
    const length = voice.hold * stepSeconds;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.linearRampToValueAtTime(voice.gain, at + 0.012);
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
