// Synthetic early and final validation utilities. Keep regime and test out
// of the policy's inputs, even when replaying this table in the browser.
(function () {
  "use strict";

  // Seed Mulberry32 with a string hash so named and numeric runs both replay.
  function generator(seed) {
    let state = 2166136261;
    for (const c of String(seed)) {
      state = Math.imul(state ^ c.codePointAt(0), 16777619);
    }
    return function random() {
      state = (state + 0x6d2b79f5) | 0;
      let z = Math.imul(state ^ (state >>> 15), state | 1);
      z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
      return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
    };
  }

  // x is the latent learning speed. Each curve maps that speed to the
  // expected utility bonus at convergence, before recipe-specific effects.
  const curves = [
    ["Early signal holds", x => 15 * x],
    ["Late bloomers", x => -15 * x],
    ["Middle sweet spot", x => 10 - 28 * x * x],
    ["Shared plateau", () => 0],
  ];

  function create(seed) {
    const random = generator(seed);
    const noise = scale => scale * (random() - random());
    const [regime, bonus] = curves[Math.floor(random() * curves.length)];
    const points = u => Math.round(Math.min(100, Math.max(0, u)) * 100) / 100;

    // One recipe in each speed band, shuffled to keep IDs uninformative.
    const speeds = Array.from({ length: 12 }, (_, i) => (i + random()) / 6 - 1);
    for (let i = speeds.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [speeds[i], speeds[j]] = [speeds[j], speeds[i]];
    }

    const table = { labels: [], cheap: [], probe: [], test: [], regime };
    speeds.forEach((speed, i) => {
      const quality = noise(7);
      const early = 51 + 17 * speed + quality;
      const final = 72 + bonus(speed) + quality;
      table.labels.push("P" + String(i + 1).padStart(2, "0"));
      table.cheap.push(points(early + noise(4)));
      // Independent measurement noise on validation and held-out examples.
      table.probe.push(points(final + noise(6)));
      table.test.push(points(final + noise(3)));
    });
    return table;
  }

  globalThis.ProxyTrap = { create };
  if (typeof module !== "undefined") module.exports = globalThis.ProxyTrap;
})();
