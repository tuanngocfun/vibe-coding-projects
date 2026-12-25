import { SONGS } from "./audioManifest.js";
import { createSynthMusic } from "./music.js";

/** Decoded songs are large (about 25 MB each), so only the last two stay in memory. */
const KEEP_DECODED = 2;
const FADE_IN_S = 0.6;
const FADE_OUT_S = 0.25;
const INTENSITY_S = 0.9;
/** On a slow connection the synth plays after this long, until the song arrives. */
const PATIENCE_MS = 6000;

/** The tense layer is silent below 0.2, full from 0.75, and eases between. */
export function highLayerGain(intensity) {
  const x = Math.min(1, Math.max(0, (intensity - 0.2) / 0.55));
  return x * x * (3 - 2 * x);
}

/**
 * Looping songs in two layers that start on the same sample: `base` always
 * plays, `high` fades in as the game gets tense. The synthesised score for the
 * theme fills in while a song is slow, and for good if it cannot be loaded.
 */
export function createMusic({ getContext, getBus, getNoise, load }) {
  const synth = createSynthMusic({ getContext, getBus, getNoise });
  const decoded = new Map();
  let wanted = null;
  let playing = null;
  let intensity = 0;

  function fetchSong(name) {
    if (!decoded.has(name)) {
      const song = SONGS[name];
      // By identity: this entry may have been replaced by the time it fails.
      const forget = () => { if (decoded.get(name) === layers) decoded.delete(name); };
      const high = song.high ? load(song.high).catch(() => { forget(); return null; }) : null;
      const layers = Promise.all([load(song.base), high]);
      layers.catch(forget);
      decoded.set(name, layers);
    }
    // Most recently used last.
    const layers = decoded.get(name);
    decoded.delete(name);
    decoded.set(name, layers);
    for (const old of [...decoded.keys()].slice(0, -KEEP_DECODED)) decoded.delete(old);
    return layers;
  }

  function begin(name, [base, high]) {
    const ctx = getContext();
    const song = SONGS[name];
    const at = ctx.currentTime + 0.03;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(1, at + FADE_IN_S);
    out.connect(getBus());

    const layer = (buffer, target) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = song.loopStart;
      source.loopEnd = song.loopEnd;
      source.connect(target);
      source.start(at);
      return source;
    };
    const sources = [layer(base, out)];
    let highGain = null;
    if (high) {
      highGain = ctx.createGain();
      highGain.gain.value = highLayerGain(intensity);
      highGain.connect(out);
      sources.push(layer(high, highGain));
    }
    playing = { out, sources, highGain };
  }

  function halt() {
    synth.stop();
    if (!playing) return;
    const { out, sources } = playing;
    playing = null;
    const now = getContext().currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setTargetAtTime(0, now, FADE_OUT_S / 4);
    for (const source of sources) source.stop(now + FADE_OUT_S);
    sources[0].onended = () => out.disconnect();
  }

  return {
    async start(name) {
      halt();
      // A new object per call, so a slow load never starts over a newer choice.
      const request = { name };
      wanted = request;
      const standIn = () => {
        if (wanted !== request) return;
        synth.start(name);
        synth.setIntensity(intensity);
      };
      const timer = setTimeout(standIn, PATIENCE_MS);
      let layers = null;
      try {
        layers = await fetchSong(name);
      } catch {
        // Offline or undecodable: the stand-in takes over.
      }
      clearTimeout(timer);
      if (wanted !== request) return;
      synth.stop();
      if (layers) begin(name, layers);
      else standIn();
    },
    stop() {
      wanted = null;
      halt();
    },
    setIntensity(value) {
      intensity = Math.min(1, Math.max(0, Number(value) || 0));
      synth.setIntensity(intensity);
      playing?.highGain?.gain.setTargetAtTime(highLayerGain(intensity), getContext().currentTime, INTENSITY_S / 3);
    }
  };
}
