// Vanishing Shortcut. Predict circle vs square from three noisy feature scores.
(function () {
  "use strict";

  // Label, shape weight, color weight, texture weight. Negative color weights
  // let a classifier exploit a reversal instead of simply dropping color.
  const rules = [
    ["Shape", 1, 0, 0],
    ["Color", 0, 1, 0],
    ["Inverse color", 0, -1, 0],
    ["Texture", 0, 0, 1],
    ["Shape + color", 1, 1, 0],
    ["Shape − color", 1, -1, 0],
    ["Shape + texture", 1, 0, 1],
    ["Color + texture", 0, 1, 1],
    ["Texture − color", 0, -1, 1],
    ["All cues", 1, 1, 1],
    ["All, flip color", 1, -1, 1],
    ["Shape first", 2, 1, 1],
  ];

  function create(seed) {
    // Local Mulberry32 stream. Each call replays the same task independently.
    let state = seed >>> 0;
    function random() {
      state = (state + 0x6d2b79f5) >>> 0;
      let x = Math.imul(state ^ (state >>> 15), state | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    }

    // The reliability of each stable cue varies by task. Only the background
    // color distribution can change between the cheap and paid evaluations.
    const shapeSignal = 0.15 + random();
    const textureSignal = 1.2 * random();
    const preColor = 1.05 + 0.7 * random();
    const [regime, postColor] = [
      ["Color persists", preColor],
      ["Color fades", 0.15 + 0.45 * random()],
      ["Color vanishes", 0],
      ["Color reverses", -preColor],
    ][Math.floor(4 * random())];

    // Symmetric, unit-variance noise. All rules see the same examples within
    // each split. The three splits consume disjoint draws from the stream.
    const noise = () => 2 * (random() + random() + random()) - 3;
    function accuracy(n, colorSignal) {
      const hits = rules.map(() => 0);
      for (let i = 0; i < n; i++) {
        const y = random() < 0.5 ? -1 : 1;
        const shape = y * shapeSignal + noise();
        const color = y * colorSignal + noise();
        const texture = y * textureSignal + noise();
        for (let j = 0; j < rules.length; j++) {
          const r = rules[j];
          const prediction = r[1] * shape + r[2] * color + r[3] * texture >= 0 ? 1 : -1;
          if (prediction === y) hits[j]++;
        }
      }
      return hits.map(count => 100 * count / n);
    }

    return {
      labels: rules.map(rule => rule[0]),
      cheap: accuracy(128, preColor),
      probe: accuracy(64, postColor),
      test: accuracy(512, postColor),
      regime,
    };
  }

  globalThis.Shortcut = { create };
  if (typeof module !== "undefined") module.exports = globalThis.Shortcut;
})();
