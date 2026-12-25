import test from "node:test";
import assert from "node:assert/strict";
import { TetrisEngine } from "../../public/games/tetris/tetrisEngine.js";
import { AlienEngine } from "../../public/games/alien-shooter/alienEngine.js";
import { ChessEngine } from "../../public/games/chess/chessEngine.js";
import { planTetris, steerShip, stepTetris } from "../../public/js/bots.js";
import { OPERA_GAME } from "../../public/js/attract.js";

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test("the Tetris demo keeps clearing lines without topping out", () => {
  const engine = new TetrisEngine({ rng: seeded(11) });
  for (let piece = 0; piece < 150; piece += 1) {
    const plan = planTetris(engine);
    assert.ok(plan, `plan for piece ${piece}`);
    for (let step = 0; step < 20 && !stepTetris(engine, plan); step += 1);
    engine.hardDrop();
    assert.equal(engine.gameOver, false, `topped out at piece ${piece}`);
  }
  assert.ok(engine.lines >= 50, `cleared ${engine.lines} lines`);
});

test("the Alien Shooter demo scores", () => {
  const engine = new AlienEngine({ rng: seeded(5) });
  for (let i = 0; i < 60 * 12 && engine.status === "playing"; i += 1) {
    steerShip(engine);
    engine.update(1 / 60);
  }
  assert.ok(engine.kills >= 4, `made ${engine.kills} kills`);
});

test("the Chess demo replays a legal game that ends in mate", () => {
  const engine = new ChessEngine();
  for (const move of OPERA_GAME) {
    assert.ok(engine.makeMove(move.slice(0, 2), move.slice(2, 4)), `illegal move ${move}`);
  }
  assert.equal(engine.getHistory().at(-1).san, "Rd8#");
  assert.equal(engine.getStatus().winner, "w");
});
