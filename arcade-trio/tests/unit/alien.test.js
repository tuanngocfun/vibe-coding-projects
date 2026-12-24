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
  MAX_DT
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
