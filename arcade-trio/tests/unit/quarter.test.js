import test from "node:test";
import assert from "node:assert/strict";
import { QuarterEngine, solve } from "../../public/games/quarter-turn/quarterEngine.js";
import { LEVELS } from "../../public/games/quarter-turn/quarterLevels.js";

const turnsIn = (path) => path.filter((action) => action.endsWith("cw")).length;

test("every building can be finished, only by crossing an illusion, and par is exact", () => {
  assert.equal(new Set(LEVELS.map((level) => level.id)).size, LEVELS.length);
  for (const level of LEVELS) {
    const path = solve(level, { fewestTurns: true });
    assert.ok(path, `${level.id} has no solution`);
    assert.equal(turnsIn(path), level.par, `${level.id} par`);
    assert.ok(level.par >= 1, level.id);
    assert.equal(solve(level, { illusions: false }), null, `${level.id} can be walked without an illusion`);
    const engine = new QuarterEngine(level);
    for (const action of path) assert.equal(engine.act(action).moved, true);
    assert.equal(engine.won, true);
    assert.equal(engine.turns, level.par);
  }
});

test("lifts are needed in the buildings that have one", () => {
  for (const level of LEVELS.filter((each) => each.lifts)) {
    assert.equal(solve({ ...level, boxes: level.boxes, lifts: [] }), null, level.id);
  }
});

// A low tile at (0,0,0) and a tile five up: joined on screen only when the keys line up.
const pair = (a, b, extra = []) => ({ size: 6, boxes: [[...a, 1, 1, 1], [...b, 1, 1, 1], ...extra], start: a, door: b, lamps: [] });

test("tops that share an edge on screen connect, whatever the real distance", () => {
  // Keys: (1,3) at the start, (2,4) one step to the right on screen.
  const level = pair([2, 0, 1], [5, 2, 3]);
  const engine = new QuarterEngine(level);
  assert.equal(engine.next("2,0,1", "right"), "5,2,3");
  assert.equal(engine.isIllusion("2,0,1", "5,2,3"), true);
  engine.rotate(1);
  assert.equal(Object.values(["up", "down", "left", "right"]).some((d) => engine.next("2,0,1", d)), false);
});

test("a covered top cannot be crossed onto", () => {
  // The extra block stands nearer the eye and hides half of the far tile.
  const level = pair([2, 0, 1], [5, 2, 3], [[5, 3, 4, 1, 1, 1]]);
  assert.notEqual(new QuarterEngine(level).next("2,0,1", "right"), "5,2,3");
});

test("four turns return the same view, and undo restores every state", () => {
  const engine = new QuarterEngine(LEVELS[4]);
  const start = engine.key();
  const view = [...engine.visible.values()];
  for (let i = 0; i < 4; i += 1) engine.rotate(1);
  assert.equal(engine.key(), start);
  assert.deepEqual([...engine.visible.values()], view);
  for (let i = 0; i < 4; i += 1) assert.equal(engine.undo(), true);
  assert.equal(engine.undo(), false);
  assert.equal(engine.turns, 0);
  for (const level of LEVELS) {
    const played = new QuarterEngine(level);
    const before = played.key();
    const path = solve(level);
    path.forEach((action) => played.act(action));
    path.forEach(() => played.undo());
    assert.equal(played.key(), before, level.id);
  }
});

test("reach lists walkable tops with real paths", () => {
  const engine = new QuarterEngine(LEVELS[1]);
  for (const [name, path] of engine.reach()) {
    const walker = new QuarterEngine(LEVELS[1]);
    path.forEach((direction) => walker.walk(direction));
    assert.equal(walker.at, name);
  }
});
