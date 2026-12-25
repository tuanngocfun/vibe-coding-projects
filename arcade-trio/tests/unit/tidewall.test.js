import test from "node:test";
import assert from "node:assert/strict";
import { JUMP_TIME, TidewallEngine, runWall } from "../../public/games/tidewall/tidewallEngine.js";

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

/** An engine with an empty wall, so a test can place exactly what it needs. */
function emptyWall(items = [], corners = []) {
  const engine = new TidewallEngine({ rng: seeded(1) });
  engine.items = items;
  engine.corners = corners;
  engine.nextRow = 1e6;
  engine.nextCorner = 1e6;
  return engine;
}

const run = (engine, seconds) => { for (let i = 0; i < seconds * 60; i += 1) engine.update(1 / 60); };

test("every generated wall can be survived", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const engine = new TidewallEngine({ rng: seeded(seed) });
    while (engine.s < 2500 && engine.status === "running") {
      runWall(engine);
      engine.update(1 / 60);
    }
    assert.equal(engine.status, "running", `seed ${seed} ended at ${Math.round(engine.s)} m: ${engine.cause}`);
    assert.ok(engine.turned >= 8);
  }
});

test("crates are jumped, nets are slid under, winches must be avoided", () => {
  for (const [type, action, safe] of [
    ["crate", "jump", true], ["crate", "slide", false], ["net", "slide", true], ["net", "jump", false],
    ["winch", "jump", false], ["winch", "slide", false]
  ]) {
    const engine = emptyWall([{ type, lane: 0, s: 10 }]);
    while (engine.s < 10 - engine.speed * 0.3) engine.update(1 / 120);
    engine[action]();
    run(engine, 1);
    const stumbled = engine.drainEvents().some((event) => event.type === "stumble");
    assert.equal(stumbled, !safe, `${action} at a ${type}`);
  }
});

test("two stumbles close together let the tide catch up; time holds it back", () => {
  const close = emptyWall([{ type: "winch", lane: 0, s: 20 }, { type: "winch", lane: 0, s: 60 }]);
  run(close, 6);
  assert.equal(close.cause, "tide");
  const apart = emptyWall([{ type: "winch", lane: 0, s: 20 }, { type: "winch", lane: 0, s: 230 }]);
  run(apart, 18);
  assert.equal(apart.status, "running");
});

test("a gap ends the run unless jumped, and a buoy saves one mistake", () => {
  const fallen = emptyWall([{ type: "gap", lane: 0, s: 10 }]);
  run(fallen, 2);
  assert.equal(fallen.cause, "fell");
  const saved = emptyWall([{ type: "gap", lane: 0, s: 10 }]);
  saved.shield = true;
  run(saved, 2);
  assert.equal(saved.status, "running");
  assert.equal(saved.shield, false);
});

test("corners need the right direction in time and do not change lane", () => {
  const corner = () => [{ s: 30, dir: 1, taken: false }];
  const missed = emptyWall([], corner());
  run(missed, 4);
  assert.equal(missed.cause, "missed-turn");
  const wrong = emptyWall([], corner());
  while (!wrong.cornerAhead()) wrong.update(1 / 60);
  assert.equal(wrong.steer(-1), false);
  assert.equal(wrong.lane, 0);
  assert.equal(wrong.steer(1), true);
  run(wrong, 2);
  assert.equal(wrong.turned, 1);
});

test("results do not depend on the frame rate", () => {
  const play = (fps) => {
    const engine = emptyWall([{ type: "crate", lane: 0, s: 14 }, { type: "float", lane: 0, s: 18, height: 0, pickup: true }]);
    for (let t = 0; t < 2 * fps; t += 1) {
      if (t === fps * 0.75) engine.jump();
      engine.update(1 / fps);
    }
    return [Math.round(engine.s * 10), engine.floats, Math.round(engine.tide * 100), engine.status];
  };
  assert.deepEqual(play(20), play(120));
});

test("a jump pressed just before landing still happens", () => {
  const engine = emptyWall();
  engine.jump();
  run(engine, JUMP_TIME - 0.1);
  assert.equal(engine.jump(), false);
  run(engine, 0.2);
  assert.ok(engine.y > 0);
});

test("restart leaves nothing behind from the last run", () => {
  const used = new TidewallEngine({ rng: () => 0.5 });
  Object.assign(used, { magnet: 8, shield: true, graceTimer: 1, slideTimer: 0.4, floats: 30, tide: 0.9, turned: 6, lane: 1, x: 2 });
  run(used, 3);
  used.restart();
  // Every field, so a timer added later cannot be forgotten either.
  assert.deepEqual({ ...used }, { ...new TidewallEngine({ rng: used.rng }) });

  used.items = [{ type: "float", lane: 1, s: 4, height: 0, pickup: true }];
  used.update(1 / 60);
  assert.equal(used.floats, 0, "an old whistle must not pull floats in the new run");
});

test("a buoy saves the whole gap, even between two lanes", () => {
  const engine = emptyWall([-1, 0, 1].map((lane) => ({ type: "gap", lane, s: 1 })));
  Object.assign(engine, { s: 0.9, x: 0.875, lane: 1, shield: true });
  run(engine, 1);
  assert.deepEqual(engine.drainEvents().map((event) => event.type), ["saved"]);
  assert.equal(engine.status, "running");
  assert.equal(engine.shield, false);
  // The next gap is a new mistake.
  engine.items = [{ type: "gap", lane: 1, s: engine.s + 5 }];
  run(engine, 1);
  assert.equal(engine.cause, "fell");
});

test("a slide replaces a jump that was still waiting", () => {
  const engine = emptyWall();
  engine.jump();
  run(engine, JUMP_TIME - 0.1);
  engine.jump();
  engine.drainEvents();
  engine.slide();
  run(engine, 0.2);
  assert.deepEqual(engine.drainEvents().map((event) => event.type), ["slide"]);
  assert.equal(engine.y, 0);
  assert.ok(engine.slideTimer > 0);
});
