import { test } from "node:test";
import assert from "node:assert/strict";
import { createStorage } from "../../public/js/storage.js";
import { createSound } from "../../public/js/sound.js";

function withMockLocalStorage(t, mock) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mock
  });
}

test("failed storage writes cannot replace current stats with a stale persisted record", (t) => {
  let persisted = JSON.stringify({ tetris: { highScore: 10, bestLines: 2 } });
  let writable = false;
  withMockLocalStorage(t, {
    getItem() { return persisted; },
    setItem(_key, value) {
      if (!writable) throw new Error("QuotaExceededError");
      persisted = value;
    }
  });
  const storage = createStorage();
  assert.equal(storage.getStats().tetris.highScore, 10);
  storage.updateTetris(99, 5);
  assert.deepEqual(storage.getStats().tetris, { highScore: 99, bestLines: 5 });
  storage.recordChess("win");
  storage.recordChess("win");
  storage.recordChess("draw");
  storage.recordChess("loss");
  storage.recordChess("invalid");
  assert.deepEqual(storage.getStats().chess, { wins: 2, draws: 1, losses: 1 });
  assert.equal(JSON.parse(persisted).tetris.highScore, 10);

  // Once storage becomes writable again, the next update persists all pending
  // in-memory changes, and ordinary cross-instance reads resume.
  writable = true;
  storage.updateAlien(50, 2);
  assert.deepEqual(createStorage().getStats(), storage.getStats());
  assert.deepEqual(JSON.parse(persisted).chess, { wins: 2, draws: 1, losses: 1 });
  assert.deepEqual(JSON.parse(persisted).tetris, { highScore: 99, bestLines: 5 });
});

test("storage safely handles throwing getItem and recovers in memory", (t) => {
  withMockLocalStorage(t, {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); }
  });

  const storage = createStorage();
  assert.deepEqual(storage.getStats(), {
    tetris: { highScore: 0, bestLines: 0 },
    alien: { highScore: 0, bestWave: 0 },
    chess: { wins: 0, draws: 0, losses: 0 },
    tidewall: { bestDistance: 0, bestFloats: 0 },
    hockey: { wins: 0, losses: 0 },
    signwright: {},
    quarterTurn: {}
  });
  storage.recordChess("draw");
  storage.recordChess("loss");
  assert.deepEqual(storage.getStats().chess, { wins: 0, draws: 1, losses: 1 });
});

test("sound safely handles failing localStorage and keeps mute state in memory", (t) => {
  withMockLocalStorage(t, {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("QuotaExceededError"); }
  });

  const sound = createSound();
  assert.equal(sound.isMuted(), false);
  assert.equal(sound.toggleMute(), true);
  assert.equal(sound.isMuted(), true);
  assert.equal(sound.setMuted(false), false);
  assert.equal(sound.isMuted(), false);

  // Even when getItem keeps returning a stale value after failed setItem,
  // in-memory mute state must remain authoritative.
  let stale = "0";
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem() { return stale; },
      setItem() { throw new Error("QuotaExceededError"); }
    }
  });
  const soundStale = createSound();
  assert.equal(soundStale.isMuted(), false);
  assert.equal(soundStale.toggleMute(), true);
  assert.equal(soundStale.isMuted(), true);
  stale = "1";
  assert.equal(soundStale.setMuted(false), false);
  assert.equal(soundStale.isMuted(), false);
});

test("sprint record keeps the fastest finish and survives unrelated updates", (t) => {
  let persisted = null;
  withMockLocalStorage(t, {
    getItem() { return persisted; },
    setItem(_key, value) { persisted = value; }
  });
  const storage = createStorage();
  assert.equal("bestSprintMs" in storage.getStats().tetris, false);
  storage.recordSprint(90_000);
  storage.recordSprint(120_000);
  storage.recordSprint(0);
  assert.equal(storage.getStats().tetris.bestSprintMs, 90_000);
  storage.recordSprint(75_500.9);
  storage.updateTetris(500, 12);
  assert.deepEqual(createStorage().getStats().tetris, { highScore: 500, bestLines: 12, bestSprintMs: 75_500 });
});

test("new games keep their best results and ignore damaged progress", (t) => {
  let persisted = JSON.stringify({ tetris: { highScore: 7 }, signwright: { "open-late": 9, "bad id!": 3, zero: 0 }, quarterTurn: "no" });
  withMockLocalStorage(t, { getItem: () => persisted, setItem: (_, value) => { persisted = value; } });
  const storage = createStorage();
  assert.deepEqual(storage.getStats().signwright, { "open-late": 9 });
  assert.deepEqual(storage.getStats().quarterTurn, {});
  storage.recordLevel("signwright", "open-late", 12);
  storage.recordLevel("quarterTurn", "first-lamp", 4);
  storage.recordTidewall(320.9, 11);
  storage.recordTidewall(120, 30);
  storage.recordHockey(true);
  storage.recordHockey(false);
  const stats = createStorage().getStats();
  assert.equal(stats.signwright["open-late"], 9, "a longer solution must not replace a shorter one");
  assert.deepEqual(stats.quarterTurn, { "first-lamp": 4 });
  assert.deepEqual(stats.tidewall, { bestDistance: 320, bestFloats: 30 });
  assert.deepEqual(stats.hockey, { wins: 1, losses: 1 });
  assert.equal(stats.tetris.highScore, 7, "older records must survive");
});
