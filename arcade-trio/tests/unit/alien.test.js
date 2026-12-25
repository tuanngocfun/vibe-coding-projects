import test from "node:test";
import assert from "node:assert/strict";
import {
  AlienEngine,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  PLAYER_HALF_W,
  PLAYER_HALF_H,
  STARTING_LIVES,
  FIRE_COOLDOWN,
  POWERUP_DURATIONS,
  ENEMY_CONFIG,
  MAX_DT,
  MAX_SUBSTEP,
  BULLET_SPEED,
  sweptCirclesOverlap,
  CHAIN_STEP,
  CHAIN_WINDOW,
  FLAWLESS_BONUS,
  HUNTER_AIM,
  HUNTER_LOCK,
  NOVA_BULLET_SCORE
} from "../../public/games/alien-shooter/alienEngine.js";

function makeSeededRng(seed = 42) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function stepFrames(engine, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i += 1) {
    engine.update(dt);
  }
}

test("initial state and exported constants are valid", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(1) });
  const state = engine.getState();

  assert.equal(WORLD_WIDTH, 480);
  assert.equal(WORLD_HEIGHT, 640);
  assert.equal(state.status, "playing");
  assert.equal(state.score, 0);
  assert.equal(state.wave, 1);
  assert.equal(state.lives, STARTING_LIVES);
  assert.equal(state.lives, 3);
  assert.ok(state.enemies.length > 0, "Wave 1 spawns enemies");
  assert.equal(state.boss, null, "Wave 1 does not spawn a boss");
  assert.equal(state.powerups.spread, 0);
  assert.equal(state.powerups.shield, 0);
  assert.equal(state.powerups.multiplier, 0);
});

test("update(dt) is deterministic with seeded rng and clamps spikes", () => {
  const a = new AlienEngine({ rng: makeSeededRng(1337) });
  const b = new AlienEngine({ rng: makeSeededRng(1337) });

  a.setInput({ right: true, fire: true });
  b.setInput({ right: true, fire: true });

  stepFrames(a, 90, 1 / 60);
  stepFrames(b, 90, 1 / 60);

  assert.equal(a.player.x, b.player.x);
  assert.equal(a.player.y, b.player.y);
  assert.equal(a.bullets.length, b.bullets.length);
  assert.equal(a.enemies.length, b.enemies.length);
  assert.equal(a.elapsed, b.elapsed);

  const before = a.elapsed;
  a.update(0);
  a.update(-1);
  a.update(Number.NaN);
  assert.equal(a.elapsed, before, "Non-positive or NaN dt is ignored");

  a.update(5);
  assert.ok(Math.abs(a.elapsed - (before + MAX_DT)) < 1e-9, "Huge dt spikes clamp to MAX_DT");
});

test("player movement clamps strictly inside world bounds", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(2) });
  engine.enemies = []; // Keep movement test isolated from enemy collisions

  engine.setInput({ left: true, up: true });
  stepFrames(engine, 240, 1 / 60);
  assert.equal(engine.player.x, PLAYER_HALF_W);
  assert.equal(engine.player.y, PLAYER_HALF_H + 16);

  engine.setInput({ left: false, up: false, right: true, down: true });
  stepFrames(engine, 240, 1 / 60);
  assert.equal(engine.player.x, WORLD_WIDTH - PLAYER_HALF_W);
  assert.equal(engine.player.y, WORLD_HEIGHT - PLAYER_HALF_H - 12);

  engine.clearInput();
  engine.setPointerTarget(-500, 9999);
  assert.equal(engine.pointerTarget.x, PLAYER_HALF_W);
  assert.equal(engine.pointerTarget.y, WORLD_HEIGHT - PLAYER_HALF_H - 12);

  engine.setPointerTarget(240, 320, { firing: false });
  stepFrames(engine, 60, 1 / 60);
  assert.ok(Math.abs(engine.player.x - 240) < 1);
  assert.ok(Math.abs(engine.player.y - 320) < 1);
  engine.clearPointerTarget();
  assert.equal(engine.pointerTarget, null);
});

test("firing cooldown limits cadence and spread shot spawns 3 angled bolts", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(3) });
  engine.enemies = []; // Keep shots unobstructed
  engine.setInput({ fire: true });

  engine.update(1 / 60);
  assert.equal(engine.bullets.length, 1, "Single bolt spawned normally");
  assert.equal(engine.bullets[0].vx, 0);

  // Immediately stepping smaller than cooldown must not spawn another shot
  engine.update(FIRE_COOLDOWN * 0.4);
  assert.equal(engine.bullets.length, 1, "Cooldown blocks rapid fire spam");

  // Once cooldown expires, next shot spawns (step in <= MAX_DT increments)
  stepFrames(engine, Math.ceil(FIRE_COOLDOWN / (1 / 60)) + 1, 1 / 60);
  assert.equal(engine.bullets.length, 2, "Second bolt fires after cooldown");

  // Enable spread shot and verify 3-way angled volley
  engine.bullets = [];
  engine.player.fireCooldown = 0;
  engine.powerups.spread = POWERUP_DURATIONS.spread;
  engine.update(1 / 60);
  assert.equal(engine.bullets.length, 3, "Spread shot spawns 3 bullets");
  assert.ok(engine.bullets[0].vx < 0, "Left spread bolt angles left");
  assert.equal(engine.bullets[1].vx, 0, "Center spread bolt flies straight");
  assert.ok(engine.bullets[2].vx > 0, "Right spread bolt angles right");

  const events = engine.drainEvents();
  assert.ok(events.some((ev) => ev.type === "shoot" && ev.spread === true));
});

test("bullet-enemy collisions award score, respect multi-HP strikers, and apply 2x multiplier", () => {
  const engine = new AlienEngine({ rng: () => 0.99 }); // Avoid random drops interfering
  engine.enemies = [];
  engine.bullets = [];

  // Keep a distant anchor enemy alive so destroying test targets doesn't auto-advance the wave
  engine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });

  // Scout (1 HP, 100 pts)
  engine.spawnEnemy("scout", { x: 240, y: 200, vy: 0, amp: 0 });
  engine.bullets.push({ id: 900, x: 240, y: 200, vx: 0, vy: -100, radius: 5, damage: 1 });
  engine.update(1 / 60);

  assert.equal(engine.enemies.length, 1);
  assert.equal(engine.score, ENEMY_CONFIG.scout.score);
  assert.ok(engine.drainEvents().some((ev) => ev.type === "explosion" && ev.enemyType === "scout"));

  // Striker (2 HP on wave 1, 250 pts) with 2x multiplier active
  engine.powerups.multiplier = POWERUP_DURATIONS.multiplier;
  const striker = engine.spawnEnemy("striker", { wave: 1, x: 240, y: 200, vy: 0, amp: 0, targetY: 200, entering: false, fireTimer: 99 });
  assert.equal(striker.hp, 2);

  engine.bullets.push({ id: 901, x: 240, y: 200, vx: 0, vy: 0, radius: 5, damage: 1 });
  engine.update(1 / 60);
  assert.equal(engine.enemies.length, 2, "Striker survives first hit");
  assert.equal(striker.hp, 1);
  assert.ok(engine.drainEvents().some((ev) => ev.type === "hit"));

  engine.bullets.push({ id: 902, x: 240, y: 200, vx: 0, vy: 0, radius: 5, damage: 1 });
  engine.update(1 / 60);
  assert.equal(engine.enemies.length, 1, "Striker destroyed on second hit");
  assert.equal(engine.score, ENEMY_CONFIG.scout.score + ENEMY_CONFIG.striker.score * 2);
});

test("shield absorbs 1 hit, invulnerability frames protect player, and 0 lives triggers gameover", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(4) });
  engine.enemies = [];
  engine.powerups.shield = POWERUP_DURATIONS.shield;

  // Hit with shield active
  engine.enemyBullets.push({ id: 1001, x: engine.player.x, y: engine.player.y, vx: 0, vy: 0, radius: 6 });
  engine.update(1 / 60);
  assert.equal(engine.lives, 3, "Shield prevents life loss");
  assert.equal(engine.powerups.shield, 0, "Shield is consumed on hit");
  assert.ok(engine.player.invulnTimer > 0, "Shield break grants brief invulnerability");

  // Back-to-back hit during invulnerability frames is ignored
  engine.enemyBullets.push({ id: 1002, x: engine.player.x, y: engine.player.y, vx: 0, vy: 0, radius: 6 });
  engine.update(1 / 60);
  assert.equal(engine.lives, 3, "Invulnerability frames block back-to-back damage");

  // Expire invuln and lose all 3 lives via bullet + enemy body collisions
  engine.player.invulnTimer = 0;
  engine.enemyBullets.push({ id: 1003, x: engine.player.x, y: engine.player.y, vx: 0, vy: 0, radius: 6 });
  engine.update(1 / 60);
  assert.equal(engine.lives, 2);

  engine.player.invulnTimer = 0;
  engine.spawnEnemy("scout", { x: engine.player.x, y: engine.player.y, vy: 0, amp: 0 });
  engine.update(1 / 60);
  assert.equal(engine.lives, 1);

  engine.player.invulnTimer = 0;
  engine.enemyBullets.push({ id: 1004, x: engine.player.x, y: engine.player.y, vx: 0, vy: 0, radius: 6 });
  engine.update(1 / 60);
  assert.equal(engine.lives, 0);
  assert.equal(engine.status, "gameover");

  const events = engine.drainEvents();
  assert.ok(events.some((ev) => ev.type === "gameover"));

  const frozenTime = engine.elapsed;
  engine.update(1 / 60);
  assert.equal(engine.elapsed, frozenTime, "Gameover freezes simulation");
});

test("clearing all enemies advances wave and wave 3 spawns Mothership Boss", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  assert.equal(engine.wave, 1);
  assert.equal(engine.getActiveBoss(), null);

  // Clear wave 1 -> advances to wave 2
  engine.enemies = [];
  engine.update(1 / 60);
  assert.equal(engine.wave, 2);
  assert.ok(engine.waveBannerTimer > 0);
  assert.ok(engine.enemies.length > 0);
  assert.equal(engine.getActiveBoss(), null, "Wave 2 has no boss");

  // Clear wave 2 -> advances to wave 3 (Boss Wave!)
  engine.enemies = [];
  engine.update(1 / 60);
  assert.equal(engine.wave, 3);
  const boss = engine.getActiveBoss();
  assert.ok(boss, "Wave 3 spawns Mothership Boss");
  assert.equal(boss.type, "boss");
  assert.ok(boss.maxHp >= ENEMY_CONFIG.boss.hp);

  // Advance boss into arena so it sweeps horizontally and fires spread bolts
  boss.y = boss.targetY;
  boss.entering = false;
  boss.fireTimer = 0.01;
  const startX = boss.x;
  engine.enemyBullets = [];
  stepFrames(engine, 25, 1 / 60);
  assert.notEqual(boss.x, startX, "Boss sweeps horizontally");
  assert.ok(engine.enemyBullets.length >= 3, "Boss fires spread volley");

  // Defeat boss and escorts -> emits boss_defeated and advances to wave 4
  engine.enemies = [boss];
  engine.bullets.push({ id: 1200, x: boss.x, y: boss.y, vx: 0, vy: 0, radius: 10, damage: boss.hp });
  engine.update(1 / 60);
  assert.equal(engine.wave, 4);
  assert.equal(engine.getActiveBoss(), null);
  const events = engine.drainEvents();
  assert.ok(events.some((ev) => ev.type === "boss_defeated" && ev.wave === 3));
  assert.ok(events.some((ev) => ev.type === "wave_clear" && ev.nextWave === 4));
});

test("power-up pickups activate effects and expire cleanly over time", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(7) });
  engine.enemies = [];

  engine.spawnPowerup(engine.player.x, engine.player.y, "spread");
  engine.spawnPowerup(engine.player.x, engine.player.y, "shield");
  engine.spawnPowerup(engine.player.x, engine.player.y, "multiplier");
  engine.update(1 / 60);

  assert.ok(engine.powerups.spread > 0);
  assert.ok(engine.powerups.shield > 0);
  assert.ok(engine.powerups.multiplier > 0);
  const events = engine.drainEvents();
  assert.equal(events.filter((ev) => ev.type === "powerup").length, 3);

  // Step forward past all power-up durations (max is 14s)
  stepFrames(engine, Math.ceil(15 / 0.05), 0.05);
  assert.equal(engine.powerups.spread, 0);
  assert.equal(engine.powerups.shield, 0);
  assert.equal(engine.powerups.multiplier, 0);
});

test("pause freezes simulation and restart resets all state cleanly", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(8) });
  engine.score = 1200;
  engine.wave = 3;
  engine.lives = 1;
  engine.powerups.spread = 8;
  engine.powerups.multiplier = 5;
  engine.setInput({ right: true, fire: true });
  engine.update(1 / 60);

  assert.equal(engine.togglePause(), "paused");
  const snapshot = {
    x: engine.player.x,
    elapsed: engine.elapsed,
    spread: engine.powerups.spread,
    bullets: engine.bullets.length
  };

  stepFrames(engine, 60, 1 / 60);
  assert.equal(engine.player.x, snapshot.x, "Player frozen while paused");
  assert.equal(engine.elapsed, snapshot.elapsed, "Elapsed frozen while paused");
  assert.equal(engine.powerups.spread, snapshot.spread, "Powerup timers frozen while paused");
  assert.equal(engine.bullets.length, snapshot.bullets, "Bullets frozen while paused");

  assert.equal(engine.setPaused(false), "playing");
  engine.update(1 / 60);
  assert.ok(engine.elapsed > snapshot.elapsed, "Simulation resumes after unpause");

  engine.restart();
  const state = engine.getState();
  assert.equal(state.status, "playing");
  assert.equal(state.score, 0);
  assert.equal(state.wave, 1);
  assert.equal(state.lives, 3);
  assert.equal(state.bullets.length, 0);
  assert.equal(state.enemyBullets.length, 0);
  assert.equal(state.powerups.spread, 0);
  assert.equal(state.powerups.shield, 0);
  assert.equal(state.powerups.multiplier, 0);
  assert.ok(state.enemies.length > 0);
  assert.equal(state.boss, null);
});

test("regression: Miso tunneling repro hits for both 1x update(0.05) and 2x update(0.025)", () => {
  for (const scenario of ["empty-enemies", "far-control-enemy"]) {
    for (const dts of [[0.05], [0.025, 0.025]]) {
      const engine = new AlienEngine({ rng: makeSeededRng(99) });
      engine.enemies = [];
      if (scenario === "far-control-enemy") {
        engine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
      }
      engine.player.x = 100;
      engine.player.y = 564;
      engine.enemyBullets = [
        { id: 1, x: 124.5, y: 558, vx: 0, vy: 240, radius: 5 }
      ];
      engine.setPointerTarget(149, 564, { firing: false });

      for (const dt of dts) {
        engine.update(dt);
      }

      assert.equal(
        engine.lives,
        STARTING_LIVES - 1,
        `Expected hit for ${scenario} with dts=${JSON.stringify(dts)}`
      );
      assert.equal(
        engine.enemyBullets.length,
        0,
        `Expected bullet consumed for ${scenario} with dts=${JSON.stringify(dts)}`
      );
      assert.ok(
        engine.drainEvents().some((ev) => ev.type === "player_hit"),
        `Expected player_hit event for ${scenario} with dts=${JSON.stringify(dts)}`
      );
    }
  }
});

test("regression: sweptCirclesOverlap handles cross-path, static, and parallel motion", () => {
  // Perpendicular cross-path colliding at t=0.5 while missing at t=0 and t=1
  assert.equal(sweptCirclesOverlap(0, 50, 100, 50, 5, 50, 0, 50, 100, 5), true);
  // Miso exact segment
  assert.equal(sweptCirclesOverlap(100, 564, 149, 564, 12, 124.5, 558, 124.5, 570, 5), true);
  // Parallel miss
  assert.equal(sweptCirclesOverlap(0, 0, 100, 0, 5, 0, 20, 100, 20, 5), false);
  // Static hit and miss
  assert.equal(sweptCirclesOverlap(10, 10, 10, 10, 6, 18, 10, 18, 10, 6), true);
  assert.equal(sweptCirclesOverlap(10, 10, 10, 10, 5, 25, 10, 25, 10, 5), false);
  // Exact edge tangency
  assert.equal(sweptCirclesOverlap(0, 0, 0, 0, 5, 10, 0, 10, 0, 5), true);
  assert.ok(MAX_SUBSTEP > 0 && MAX_SUBSTEP <= 1 / 120 + 1e-12);
});

test("regression: fast player bullet hits moving scout and striker at dt=0.05 and dt=0.016", () => {
  for (const dt of [0.05, 0.016]) {
    const steps = dt === 0.05 ? 1 : 4;

    // Scout moving laterally through center at t=0.025s
    const scoutEngine = new AlienEngine({ rng: () => 0.99 });
    scoutEngine.enemies = [];
    scoutEngine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
    scoutEngine.spawnEnemy("scout", {
      x: 200,
      baseX: 200,
      y: 300,
      vy: 0,
      amp: 100,
      freq: 6,
      phase: -0.15
    });
    scoutEngine.bullets = [
      {
        id: 2001,
        x: 200,
        y: 300 + BULLET_SPEED * 1.5 * 0.025,
        vx: 0,
        vy: -BULLET_SPEED * 1.5,
        radius: 4.5,
        damage: 1
      }
    ];
    stepFrames(scoutEngine, steps, dt);
    assert.equal(scoutEngine.kills, 1, `Scout hit failed at dt=${dt}`);
    assert.equal(scoutEngine.score, ENEMY_CONFIG.scout.score, `Scout score missing at dt=${dt}`);

    // Striker (2 HP) moving laterally through center at t=0.025s
    const strikerEngine = new AlienEngine({ rng: () => 0.99 });
    strikerEngine.enemies = [];
    strikerEngine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
    const striker = strikerEngine.spawnEnemy("striker", {
      wave: 1,
      x: 200,
      baseX: 200,
      y: 220,
      targetY: 220,
      vy: 0,
      amp: 100,
      freq: 6,
      phase: -0.15,
      entering: false,
      fireTimer: 99
    });
    strikerEngine.bullets = [
      {
        id: 2002,
        x: 200,
        y: 220 + BULLET_SPEED * 1.5 * 0.025,
        vx: 0,
        vy: -BULLET_SPEED * 1.5,
        radius: 4.5,
        damage: 1
      }
    ];
    stepFrames(strikerEngine, steps, dt);
    assert.equal(striker.hp, 1, `Striker hit failed at dt=${dt}`);
  }
});

test("regression: high-speed cross-path collision and powerup pickup succeed at dt=0.05 and dt=0.016", () => {
  for (const dt of [0.05, 0.016]) {
    const steps = dt === 0.05 ? 1 : 4;

    // Ultra-fast vertical enemy bullet crossing horizontally-moving player
    const bulletEngine = new AlienEngine({ rng: makeSeededRng(21) });
    bulletEngine.enemies = [];
    bulletEngine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
    bulletEngine.player.x = 180;
    bulletEngine.player.y = 500;
    bulletEngine.setPointerTarget(229, 500, { firing: false });
    bulletEngine.enemyBullets = [
      { id: 3001, x: 204.5, y: 500 - 10000 * 0.025, vx: 0, vy: 10000, radius: 5 }
    ];
    stepFrames(bulletEngine, steps, dt);
    assert.equal(bulletEngine.lives, 2, `High-speed bullet tunneled at dt=${dt}`);

    // Fast-falling powerup crossing horizontally-moving player
    const powerupEngine = new AlienEngine({ rng: makeSeededRng(22) });
    powerupEngine.enemies = [];
    powerupEngine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
    powerupEngine.player.x = 180;
    powerupEngine.player.y = 500;
    powerupEngine.setPointerTarget(229, 500, { firing: false });
    const item = powerupEngine.spawnPowerup(204.5, 500 - 6000 * 0.025, "spread");
    item.vy = 6000;
    stepFrames(powerupEngine, steps, dt);
    assert.ok(powerupEngine.powerups.spread > 0, `Fast powerup missed at dt=${dt}`);
    assert.equal(powerupEngine.powerupItems.length, 0, `Powerup item not consumed at dt=${dt}`);
  }
});

test("regression: substepping stops immediately on gameover", () => {
  const engine = new AlienEngine({ rng: makeSeededRng(33) });
  engine.enemies = [];
  engine.spawnEnemy("scout", { x: 40, y: 40, vy: 0, amp: 0 });
  engine.lives = 1;
  engine.player.x = 200;
  engine.player.y = 500;
  engine.enemyBullets = [
    { id: 4001, x: 200, y: 500, vx: 0, vy: 0, radius: 6 }
  ];

  engine.update(0.05);
  assert.equal(engine.status, "gameover");
  assert.equal(engine.lives, 0);
  assert.ok(engine.elapsed > 0 && engine.elapsed < 0.05, `Expected early stop, got elapsed=${engine.elapsed}`);
  assert.equal(engine.drainEvents().filter((ev) => ev.type === "gameover").length, 1);
});

test("regression: boss wave consistency under substepping at coarse dt=0.05 vs dt=1/60", () => {
  const runBossWave = (dt) => {
    const engine = new AlienEngine({ rng: () => 0.99 });
    engine.enemies = [];
    engine.update(dt); // -> wave 2
    engine.enemies = [];
    engine.update(dt); // -> wave 3 (boss)
    assert.equal(engine.wave, 3);
    const boss = engine.getActiveBoss();
    assert.ok(boss, `Wave 3 missing boss at dt=${dt}`);
    assert.equal(boss.type, "boss");
    assert.equal(boss.maxHp, ENEMY_CONFIG.boss.hp);

    boss.y = boss.targetY;
    boss.entering = false;
    boss.fireTimer = 0.01;
    const startX = boss.x;
    const totalTime = 0.4;
    const steps = Math.round(totalTime / dt);
    stepFrames(engine, steps, dt);
    assert.notEqual(boss.x, startX);
    assert.ok(engine.enemyBullets.length >= 3);

    return {
      bossX: boss.x,
      bossBullets: engine.enemyBullets.length
    };
  };

  const coarse = runBossWave(0.05);
  const fine = runBossWave(1 / 60);
  assert.ok(
    Math.abs(coarse.bossX - fine.bossX) < 1.5,
    `Boss X diverged too far: coarse=${coarse.bossX}, fine=${fine.bossX}`
  );
  assert.equal(coarse.bossBullets, fine.bossBullets);
});

test("regression: scout screen-wrap updates x/prevX immediately with no phantom horizontal sweep", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  engine.enemies = [];
  const scout = engine.spawnEnemy("scout", {
    x: 80,
    baseX: 80,
    y: WORLD_HEIGHT + 37.5,
    vy: 120,
    amp: 0,
    phase: 0
  });

  engine.update(0.008);
  assert.equal(scout.y, -36);
  assert.equal(scout.x, scout.baseX, "Scout x matches newly rolled baseX immediately on wrap");
  assert.equal(scout.prevX, scout.x, "Scout prevX matches wrapped x to prevent teleport sweep");
  assert.equal(scout.prevY, scout.y);
  assert.equal(scout.vx, 0);

  // Place a bullet between old x (80) and new wrapped x (~424)
  engine.bullets = [
    { id: 5001, x: 250, y: -19, vx: 0, vy: 0, radius: 4.5, damage: 1 }
  ];
  engine.update(0.008);
  assert.equal(engine.score, 0, "No phantom horizontal swept kill after screen-wrap");
  assert.equal(engine.enemies.length, 1);
});

function killScouts(engine, count) {
  for (let i = 0; i < count; i += 1) {
    const enemy = engine.spawnEnemy("scout", { x: 100, y: 100 });
    engine._damageEnemy(enemy, 99);
    engine.enemies.splice(engine.enemies.indexOf(enemy), 1);
  }
}

test("kill chain raises the multiplier every five links, then expires or breaks on a hit", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  killScouts(engine, CHAIN_STEP - 1);
  assert.equal(engine.score, 400);
  killScouts(engine, 1);
  assert.equal(engine.score, 550, "the fifth link pays 1.5x");
  assert.equal(engine.getState().chainMultiplier, 1.5);

  engine.enemies = [engine.spawnEnemy("scout", { x: 60, y: -400, vy: 0 })];
  stepFrames(engine, Math.ceil(CHAIN_WINDOW * 60) + 2);
  assert.equal(engine.chain, 0, "chain expires");

  killScouts(engine, 7);
  engine.player.invulnTimer = 0;
  engine._damagePlayer();
  assert.equal(engine.chain, 0, "a hit breaks the chain");
  assert.equal(engine.bestChain, 7);
});

test("Nova needs a full charge, clears bullets for points and cannot recharge itself", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  assert.equal(engine.fireNova(), false);
  engine.novaCharge = 1;
  engine.enemies = [];
  const visible = engine.spawnEnemy("striker", { x: 200, y: 120, hp: 4 });
  const offscreen = engine.spawnEnemy("scout", { x: 200, y: -200 });
  engine._fireEnemyBullet(visible);
  engine._fireEnemyBullet(visible);
  const before = engine.score;
  assert.equal(engine.fireNova(), true);
  assert.equal(engine.enemyBullets.length, 0);
  assert.deepEqual(engine.enemies, [offscreen], "off-screen enemies survive");
  assert.equal(engine.score, before + 2 * NOVA_BULLET_SCORE + visible.score);
  assert.equal(engine.novaCharge, 0);
  assert.equal(engine.fireNova(), false);
});

test("hunters telegraph before diving, attack one at a time and freeze their aim", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  engine.enemies = [];
  const options = { y: 84, targetY: 84, modeTimer: 0.01 };
  const first = engine.spawnEnemy("hunter", { ...options, x: 120, baseX: 120 });
  const second = engine.spawnEnemy("hunter", { ...options, x: 360, baseX: 360 });
  first.entering = false;
  second.entering = false;
  engine.player.invulnTimer = 99;

  stepFrames(engine, 3);
  assert.deepEqual([first.mode, second.mode], ["aim", "hover"]);
  assert.equal(engine.drainEvents().filter((event) => event.type === "lock_on").length, 1);

  stepFrames(engine, Math.ceil((HUNTER_AIM - HUNTER_LOCK) * 60) + 2);
  const lockedX = first.aimX;
  engine.player.x = 40;
  stepFrames(engine, 6);
  assert.equal(first.mode, "aim");
  assert.equal(first.aimX, lockedX, "moving during the lock must dodge the dive");

  stepFrames(engine, Math.ceil(HUNTER_LOCK * 60));
  assert.equal(first.mode, "dive");
  assert.equal(second.mode, "hover", "the second hunter waits its turn");
});

test("a wave cleared without losing a life pays the flawless bonus", () => {
  for (const hits of [0, 1]) {
    const engine = new AlienEngine({ rng: () => 0.99 });
    engine.waveHits = hits;
    engine.enemies = [];
    engine.update(1 / 60);
    assert.equal(engine.score, hits === 0 ? FLAWLESS_BONUS : 0);
    const clear = engine.drainEvents().find((event) => event.type === "wave_clear");
    assert.equal(clear.flawless, hits === 0);
    assert.equal(engine.waveHits, 0, "the next wave starts clean");
  }
});

test("boss volleys cycle through three patterns and the curtain leaves a gap", () => {
  const engine = new AlienEngine({ rng: () => 0.99 });
  const boss = engine.spawnEnemy("boss", { wave: 3, x: 240, y: 112 });
  const counts = [];
  for (let i = 0; i < 3; i += 1) {
    engine.enemyBullets = [];
    engine._fireBossVolley(boss, false);
    counts.push(engine.enemyBullets.length);
  }
  assert.deepEqual(counts, [3, 3, 9]);
  const angles = engine.enemyBullets.map((bullet) => Math.atan2(bullet.vx, bullet.vy));
  const widest = Math.max(...angles.slice(1).map((angle, i) => angle - angles[i]));
  assert.ok(widest > 0.55, `gap of ${widest.toFixed(2)} rad is wide enough to fly through`);
});

test("enemy bullets are removed above the screen as well as below it", () => {
  const engine = new AlienEngine({ rng: () => 0.5 });
  engine.enemies = [];
  const bullet = (y, vy) => ({ x: 240, y, vx: 0, vy, radius: 4 });
  engine.enemyBullets = [bullet(10, -300)];
  for (let i = 0; i < 60; i += 1) engine._updateBullets(1 / 60);
  assert.equal(engine.enemyBullets.length, 0, "an upward shot must not fly forever");

  engine.enemyBullets = [bullet(-40, 300)];
  engine._updateBullets(1 / 60);
  assert.equal(engine.enemyBullets.length, 1, "a shot still on its way in must survive");
});

test("kills made by the Nova neither charge nor announce the next one", () => {
  const engine = new AlienEngine({ rng: () => 0.5 });
  engine.spawnWave(7);
  for (const enemy of engine.enemies) {
    enemy.y = 100;
    enemy.hp = 1;
  }
  engine.novaCharge = 1;
  engine.drainEvents();
  assert.equal(engine.fireNova(), true);
  const events = engine.drainEvents().map((event) => event.type);
  assert.ok(events.filter((type) => type === "explosion").length >= 5, "the blast must kill the wave");
  assert.equal(events.includes("nova_ready"), false);
  assert.equal(engine.novaCharge, 0);
});
