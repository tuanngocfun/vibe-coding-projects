import test from "node:test";
import assert from "node:assert/strict";
import { SignwrightEngine, solve } from "../../public/games/signwright/signwrightEngine.js";
import { LEVELS } from "../../public/games/signwright/signwrightLevels.js";

const LEGEND = LEVELS[0].legend;
const make = (...rows) => new SignwrightEngine({ rows, legend: LEGEND });
const where = (engine, name) => engine.pieces.filter((piece) => piece.name === name && !piece.sign).map(({ x, y }) => [x, y]);

test("every level can be solved, and its solution replays to a win", () => {
  assert.equal(new Set(LEVELS.map((level) => level.id)).size, LEVELS.length);
  for (const level of LEVELS) {
    assert.equal(new Set(level.rows.map((row) => row.length)).size, 1, `${level.id} rows must be equally long`);
    const path = solve(level, { limit: 80000 });
    assert.ok(path && path.length >= 4, `${level.id} has no real solution`);
    const engine = new SignwrightEngine(level);
    path.forEach((direction, i) => {
      assert.equal(engine.won, false, `${level.id} won early at ${i}`);
      assert.equal(engine.move(direction).moved, true);
    });
    assert.equal(engine.won, true, level.id);
    assert.equal(engine.moves, path.length);
  }
});

test("rules read right and down, chain verbs, and need no gap", () => {
  const engine = make("T12", "3..", "C.2", "4..");
  assert.deepEqual([...engine.rules.get("tinker")].sort(), ["blocks", "rolls", "walks"]);
  assert.deepEqual([...engine.rules.get("crate")], ["shines"]);
  assert.equal(make("1T").rules.get("tinker").size, 0, "right to left says nothing");
});

test("pushes carry a whole line, and stop at walls and edges", () => {
  const engine = make("T1C2W3", "tcc..w");
  engine.move("right");
  engine.move("right");
  assert.deepEqual(where(engine, "crate"), [[3, 1], [4, 1]]);
  assert.equal(engine.move("right").moved, false);
  assert.equal(engine.moves, 2, "a blocked step is not a move");
});

test("breaking a sentence stops it being true at once", () => {
  const engine = make("T1.....", ".......", ".t.....", ".W3w...", ".......");
  assert.equal(engine.rules.get("wall").has("blocks"), true);
  engine.move("down");
  assert.equal(engine.rules.get("wall").has("blocks"), false, "pushing WALL down leaves BLOCKS behind");
});

test("shorts removes a pair; swaps trades kinds everywhere", () => {
  const wet = make("T1C2P5", "tcpp..");
  wet.move("right");
  assert.deepEqual(where(wet, "crate"), []);
  assert.equal(where(wet, "puddle").length, 1);
  const pets = make("T1K6", "tk.k");
  pets.move("right");
  assert.deepEqual(where(pets, "tinker").sort(), [[1, 1], [3, 1]]);
  assert.deepEqual(where(pets, "cat"), [[1, 1]]);
});

test("losing every walker is reported and undo brings them back exactly", () => {
  const engine = make("T1P5", "tp..");
  const start = engine.key();
  engine.move("right");
  assert.equal(engine.stuck, true);
  assert.equal(engine.undo(), true);
  assert.equal(engine.key(), start);
  assert.equal(engine.moves, 0);
  assert.equal(engine.undo(), false);
});
