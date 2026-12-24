import { test } from "node:test";
import assert from "node:assert/strict";
import { createStorage } from "../../public/js/storage.js";

test("failed storage writes cannot replace current stats with a stale persisted record", (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  });

  let persisted = JSON.stringify({ tetris: { highScore: 10, bestLines: 2 } });
  let writable = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem() { return persisted; },
      setItem(_key, value) {
        if (!writable) throw new Error("QuotaExceededError");
        persisted = value;
      }
    }
  });
  const storage = createStorage();
  assert.equal(storage.getStats().tetris.highScore, 10);
  storage.updateTetris(99, 5);
  assert.deepEqual(storage.getStats().tetris, { highScore: 99, bestLines: 5 });
  storage.recordChess("win");
  storage.recordChess("win");
  assert.equal(storage.getStats().chess.wins, 2);
  assert.equal(JSON.parse(persisted).tetris.highScore, 10);

  // Once storage becomes writable again, the next update persists all pending
  // in-memory changes, and ordinary cross-instance reads resume.
  writable = true;
  storage.updateAlien(50, 2);
  assert.deepEqual(createStorage().getStats(), storage.getStats());
  assert.equal(JSON.parse(persisted).chess.wins, 2);
  assert.deepEqual(JSON.parse(persisted).tetris, { highScore: 99, bestLines: 5 });
});
