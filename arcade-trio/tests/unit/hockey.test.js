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
      // Frame times wander as they do on a busy phone.
      engine.update([1 / 60, 1 / 120, 1 / 30, 0.09, 0.0013][Math.floor(rng() * 5)]);
      const { puck, mallets } = engine;
      assert.ok(Number.isFinite(puck.x + puck.y + puck.vx + puck.vy), `seed ${seed}`);
      assert.ok(puck.x >= TABLE.puck - 0.01 && puck.x <= TABLE.w - TABLE.puck + 0.01, `x ${puck.x}`);
      assert.ok(puck.y > -TABLE.puck - 6 && puck.y < TABLE.h + TABLE.puck + 6, `y ${puck.y}`);
      assert.ok(Math.hypot(puck.vx, puck.vy) <= 1150.01);
      assert.ok(mallets[0].y >= TABLE.h / 2 + TABLE.mallet - 0.01 && mallets[1].y <= TABLE.h / 2 - TABLE.mallet + 0.01, "a mallet crossed the centre line");
      for (const mallet of mallets) {
        assert.ok(Math.hypot(puck.x - mallet.x, puck.y - mallet.y) > TABLE.puck + TABLE.mallet - 0.01, `overlap, seed ${seed}, step ${i}`);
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

test("a puck held in a corner never overlaps, and goes to the other side", () => {
  for (const [side, px, py, mx, my] of [[1, 343, 17, 331, 29], [1, 17, 17, 29, 29], [0, 343, 623, 331, 611], [0, 17, 623, 29, 611]]) {
    const engine = quiet({ x: px, y: py, vx: 0, vy: 0 });
    Object.assign(engine.mallets[side], { x: mx, y: my });
    engine.aim(side, mx, my);
    let freed = null;
    let hits = 0;
    for (let i = 0; i < 60 * 5 && freed === null; i += 1) {
      engine.update(1 / 60);
      const { puck, mallets } = engine;
      assert.ok(Math.hypot(puck.x - mallets[side].x, puck.y - mallets[side].y) > TABLE.puck + TABLE.mallet - 0.01);
      for (const event of engine.drainEvents()) {
        if (event.type === "hit") hits += 1;
        if (event.type === "pinned") freed = event.side;
      }
    }
    assert.equal(freed, side, `corner ${px},${py}`);
    assert.ok(hits < 5, `a held puck must not rattle, ${hits} hits`);
    assert.ok(side === 0 ? engine.puck.y < TABLE.h / 2 : engine.puck.y > TABLE.h / 2, "the puck changes sides");
  }
});

test("a puck squeezed on a straight wall slips free", () => {
  const engine = quiet({ x: 343, y: 450, vx: 0, vy: 0 });
  Object.assign(engine.mallets[0], { x: 250, y: 452 });
  engine.aim(0, 331, 452);
  for (let i = 0; i < 90; i += 1) engine.update(1 / 60);
  assert.ok(Math.abs(engine.puck.y - 450) > 30, `puck stayed at ${engine.puck.y}`);
});

test("pinching the puck between both mallets is not a rally", () => {
  const engine = quiet({ x: 180, y: 320, vx: 0, vy: 0 });
  Object.assign(engine.mallets[0], { x: 180, y: 368 });
  Object.assign(engine.mallets[1], { x: 180, y: 272 });
  engine.aim(0, 180, 349);
  engine.aim(1, 180, 291);
  for (let i = 0; i < 6; i += 1) engine.update(1 / 60);
  assert.ok(engine.rally <= 1, `rally ${engine.rally}`);
});

test("the puck never stands still for long, wherever the mallets rest", () => {
  for (let seed = 1; seed <= 6; seed += 1) {
    const rng = seeded(seed * 97);
    const engine = new HockeyEngine({ rng, mode: "duo" });
    let still = 0;
    let from = { x: 0, y: 0 };
    for (let i = 0; i < 60 * 120; i += 1) {
      if (engine.winner !== null) engine.restart();
      // Long holds in random places, corners included.
      if (i % 200 === 0) for (const side of [0, 1]) engine.aim(side, rng() < 0.5 ? rng() * TABLE.w : TABLE.w * Math.round(rng()), rng() < 0.5 ? rng() * TABLE.h : TABLE.h * side);
      engine.update(1 / 60);
      still += 1;
      if (Math.hypot(engine.puck.x - from.x, engine.puck.y - from.y) > 12) {
        still = 0;
        from = { x: engine.puck.x, y: engine.puck.y };
      }
      assert.ok(still < 60 * 7, `seed ${seed}: the puck stood still for seven seconds`);
    }
  }
});
