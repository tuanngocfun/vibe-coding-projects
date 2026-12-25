import test from "node:test";
import assert from "node:assert/strict";
import { HOT_RALLY, HockeyEngine, TABLE, WIN_SCORE } from "../../public/games/glide-hockey/hockeyEngine.js";

function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
const quiet = (puck) => {
  const engine = new HockeyEngine({ rng: seeded(2), mode: "duo" });
  engine.serveTimer = 0;
  Object.assign(engine.puck, puck);
  return engine;
};

test("the puck stays on the table and never overlaps a mallet under wild play", () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const rng = seeded(seed);
    const engine = new HockeyEngine({ rng, mode: "duo" });
    for (let i = 0; i < 60 * 60; i += 1) {
      if (engine.winner !== null) engine.restart();
      if (i % 4 === 0) for (const side of [0, 1]) engine.aim(side, rng() * TABLE.w, rng() * TABLE.h);
      engine.update(1 / 60);
      const { puck, mallets } = engine;
      assert.ok(Number.isFinite(puck.x + puck.y + puck.vx + puck.vy), `seed ${seed}`);
      assert.ok(puck.x >= TABLE.puck - 0.01 && puck.x <= TABLE.w - TABLE.puck + 0.01, `x ${puck.x}`);
      assert.ok(puck.y > -TABLE.puck - 6 && puck.y < TABLE.h + TABLE.puck + 6, `y ${puck.y}`);
      assert.ok(Math.hypot(puck.vx, puck.vy) <= 1151);
      for (const mallet of mallets) {
        assert.ok(Math.hypot(puck.x - mallet.x, puck.y - mallet.y) > TABLE.puck + TABLE.mallet - 7, `overlap, seed ${seed}, step ${i}`);
      }
    }
  }
});

test("mallets cannot cross the centre line", () => {
  const engine = quiet({ x: 40, y: 320 });
  engine.aim(0, 200, 0);
  engine.aim(1, 200, TABLE.h);
  engine.update(0.25);
  engine.update(0.25);
  assert.equal(engine.mallets[0].y, TABLE.h / 2 + TABLE.mallet);
  assert.equal(engine.mallets[1].y, TABLE.h / 2 - TABLE.mallet);
});

test("goals count one, or two once the rally is hot, and the other side serves", () => {
  const engine = quiet({ x: TABLE.w / 2, y: 30, vy: -600 });
  engine.mallets[1].x = engine.mallets[1].tx = 40;
  engine.update(0.2);
  assert.deepEqual(engine.score, [1, 0]);
  assert.ok(engine.puck.y < TABLE.h / 2, "the side that conceded gets the puck");

  engine.serveTimer = 0;
  engine.rally = HOT_RALLY;
  Object.assign(engine.puck, { x: TABLE.w / 2, y: TABLE.h - 20, vx: 0, vy: 700 });
  engine.mallets[0].x = engine.mallets[0].tx = 40;
  engine.update(0.2);
  assert.deepEqual(engine.score, [1, 2]);
  assert.equal(engine.rally, 0);
});

test("the match ends exactly at the winning score", () => {
  const engine = quiet({ x: TABLE.w / 2, y: 20, vy: -900 });
  engine.score = [WIN_SCORE - 1, 3];
  engine.rally = HOT_RALLY;
  engine.mallets[1].x = engine.mallets[1].tx = 40;
  engine.update(0.2);
  assert.deepEqual(engine.score, [WIN_SCORE, 3]);
  assert.equal(engine.winner, 0);
  const frozen = { ...engine.puck };
  engine.update(1);
  assert.deepEqual(engine.puck, frozen);
});

test("a shot at the post bounces instead of scoring", () => {
  const engine = quiet({ x: TABLE.w / 2 - TABLE.goal / 2 - 5, y: 60, vy: -500 });
  engine.mallets[1].x = engine.mallets[1].tx = 320;
  engine.update(0.2);
  assert.deepEqual(engine.score, [0, 0]);
  assert.ok(engine.puck.vy > 0);
});

test("a dead puck is sent on instead of stalling the match", () => {
  const engine = quiet({ x: 60, y: TABLE.h / 2, vx: 0, vy: 0 });
  for (let i = 0; i < 60 * 6; i += 1) engine.update(1 / 60);
  assert.ok(Math.abs(engine.puck.y - TABLE.h / 2) > 20);
});

test("harder opponents really are harder", () => {
  // The same mid-strength player on side 0 against each level.
  const margin = (level) => {
    let diff = 0;
    for (let seed = 1; seed <= 8; seed += 1) {
      const engine = new HockeyEngine({ rng: seeded(seed * 31), level });
      for (let i = 0; i < 60 * 240 && engine.winner === null; i += 1) {
        const { puck, mallets: [me] } = engine;
        const wanted = puck.y > TABLE.h * 0.62 ? [puck.x, puck.y < me.y ? puck.y - 14 : puck.y + 40] : [TABLE.w / 2 + (puck.x - TABLE.w / 2) * 0.6, TABLE.h - 88];
        engine.aim(0, me.x + Math.max(-7, Math.min(7, wanted[0] - me.x)), me.y + Math.max(-7, Math.min(7, wanted[1] - me.y)));
        engine.update(1 / 60);
      }
      diff += engine.score[1] - engine.score[0];
    }
    return diff;
  };
  const [easy, medium, hard] = ["easy", "medium", "hard"].map(margin);
  assert.ok(easy < medium && medium < hard, `margins ${easy}, ${medium}, ${hard}`);
  assert.ok(easy < 0, `Easy must be beatable, margin ${easy}`);
});
