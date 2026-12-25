export const WORLD_WIDTH = 480;
export const WORLD_HEIGHT = 640;

export const PLAYER_WIDTH = 36;
export const PLAYER_HEIGHT = 34;
export const PLAYER_HALF_W = PLAYER_WIDTH / 2;
export const PLAYER_HALF_H = PLAYER_HEIGHT / 2;
export const PLAYER_RADIUS = 14;
export const PLAYER_SPEED = 320;
export const POINTER_SPEED = 980;
export const STARTING_LIVES = 3;
export const FIRE_COOLDOWN = 0.165;
export const BULLET_SPEED = 660;
export const SPREAD_ANGLE = 0.23;
export const INVULN_DURATION = 1.5;
export const WAVE_BANNER_DURATION = 1.85;
export const MAX_DT = 0.05;
export const MAX_SUBSTEP = 1 / 120;

/** Kills closer together than this keep a chain alive. */
export const CHAIN_WINDOW = 2.4;
/** Every five links raise the score multiplier by half a step, up to 3x. */
export const CHAIN_STEP = 5;
export const NOVA_DAMAGE = 6;
export const NOVA_BULLET_SCORE = 10;
export const FLAWLESS_BONUS = 500;
export const HUNTER_FIRST_WAVE = 4;
/** A hunter shows its lock-on line this long; the aim point freezes for the last stretch. */
export const HUNTER_AIM = 0.85;
export const HUNTER_LOCK = 0.35;
export const HUNTER_DIVE_SPEED = 430;
/** Bosses glow for this long before every volley. */
export const BOSS_CHARGE = 0.5;

export const POWERUP_TYPES = Object.freeze(["spread", "shield", "multiplier"]);

export const POWERUP_DURATIONS = Object.freeze({
  spread: 10,
  shield: 14,
  multiplier: 10
});

export const ENEMY_CONFIG = Object.freeze({
  scout: Object.freeze({
    hp: 1,
    score: 100,
    width: 30,
    height: 24,
    radius: 14
  }),
  striker: Object.freeze({
    hp: 2,
    score: 250,
    width: 38,
    height: 30,
    radius: 17
  }),
  hunter: Object.freeze({
    hp: 2,
    score: 400,
    width: 34,
    height: 34,
    radius: 15
  }),
  boss: Object.freeze({
    hp: 18,
    score: 1500,
    width: 136,
    height: 68,
    radius: 44
  })
});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

const NOVA_CHARGE = Object.freeze({ scout: 0.055, striker: 0.09, hunter: 0.12, boss: 0.25 });

export function chainMultiplier(chain) {
  return 1 + Math.min(4, Math.floor(chain / CHAIN_STEP)) * 0.5;
}

export function sweptCirclesOverlap(ax0, ay0, ax1, ay1, ar, bx0, by0, bx1, by1, br) {
  const r = ar + br;
  const rSq = r * r;
  const d0x = ax0 - bx0;
  const d0y = ay0 - by0;
  const vx = (ax1 - ax0) - (bx1 - bx0);
  const vy = (ay1 - ay0) - (by1 - by0);
  const vSq = vx * vx + vy * vy;

  if (vSq <= 1e-12) {
    return d0x * d0x + d0y * d0y <= rSq;
  }

  const t = clamp(-(d0x * vx + d0y * vy) / vSq, 0, 1);
  const cx = d0x + t * vx;
  const cy = d0y + t * vy;
  return cx * cx + cy * cy <= rSq;
}

export class AlienEngine {
  constructor({ rng = Math.random, autoStart = true } = {}) {
    this.rng = typeof rng === "function" ? rng : Math.random;
    this.autoStart = Boolean(autoStart);
    this.highScore = 0;
    this.bestWave = 1;
    this.nextId = 1;
    this.events = [];

    this.input = {
      left: false,
      right: false,
      up: false,
      down: false,
      fire: false
    };
    this.autoFire = false;
    this.pointerTarget = null;
    this.pointerActive = false;

    this._initState(this.autoStart ? "playing" : "ready");
  }

  _allocId() {
    const id = this.nextId;
    this.nextId += 1;
    return id;
  }

  _initState(initialStatus) {
    this.status = initialStatus;
    this.score = 0;
    this.wave = 1;
    this.lives = STARTING_LIVES;
    this.maxLives = STARTING_LIVES;
    this.kills = 0;
    this.elapsed = 0;
    this.waveBannerTimer = 0;
    this.shakeTimer = 0;
    this.shakeIntensity = 0;
    this.bossDefeatedBanner = false;
    this.chain = 0;
    this.bestChain = 0;
    this.chainTimer = 0;
    this.novaCharge = 0;
    this.waveHits = 0;

    this.player = {
      x: WORLD_WIDTH / 2,
      y: WORLD_HEIGHT - 76,
      vx: 0,
      vy: 0,
      radius: PLAYER_RADIUS,
      width: PLAYER_WIDTH,
      height: PLAYER_HEIGHT,
      fireCooldown: 0,
      invulnTimer: 0,
      tilt: 0
    };

    this.powerups = {
      spread: 0,
      shield: 0,
      multiplier: 0
    };

    this.bullets = [];
    this.enemyBullets = [];
    this.enemies = [];
    this.powerupItems = [];
    this.particles = [];
    this.popups = [];
    this.events = [];

    this.pointerTarget = null;
    this.pointerActive = false;

    this.spawnWave(1);
  }

  _emit(event) {
    this.events.push(event);
  }

  drainEvents() {
    if (this.events.length === 0) return [];
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }

  setInput(partial = {}) {
    if (partial.left !== undefined) this.input.left = Boolean(partial.left);
    if (partial.right !== undefined) this.input.right = Boolean(partial.right);
    if (partial.up !== undefined) this.input.up = Boolean(partial.up);
    if (partial.down !== undefined) this.input.down = Boolean(partial.down);
    if (partial.fire !== undefined) this.input.fire = Boolean(partial.fire);
  }

  clearInput() {
    this.input.left = false;
    this.input.right = false;
    this.input.up = false;
    this.input.down = false;
    this.input.fire = false;
    this.pointerActive = false;
    this.pointerTarget = null;
  }

  setPointerTarget(x, y, { firing = true } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.pointerTarget = {
      x: clamp(x, PLAYER_HALF_W, WORLD_WIDTH - PLAYER_HALF_W),
      y: clamp(y, PLAYER_HALF_H + 16, WORLD_HEIGHT - PLAYER_HALF_H - 12)
    };
    this.pointerActive = Boolean(firing);
  }

  clearPointerTarget() {
    this.pointerTarget = null;
    this.pointerActive = false;
  }

  setAutoFire(enabled) {
    this.autoFire = Boolean(enabled);
    return this.autoFire;
  }

  toggleAutoFire() {
    this.autoFire = !this.autoFire;
    return this.autoFire;
  }

  start() {
    if (this.status === "ready") {
      this.status = "playing";
      this._emit({ type: "start" });
      return true;
    }
    if (this.status === "gameover") {
      this.restart();
      return true;
    }
    if (this.status === "paused") {
      this.status = "playing";
      this._emit({ type: "resume" });
      return true;
    }
    return false;
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (next && this.status === "playing") {
      this.status = "paused";
      this._emit({ type: "pause" });
    } else if (!next && this.status === "paused") {
      this.status = "playing";
      this._emit({ type: "resume" });
    }
    return this.status;
  }

  togglePause() {
    if (this.status === "playing") return this.setPaused(true);
    if (this.status === "paused") return this.setPaused(false);
    return this.status;
  }

  restart() {
    this.clearInput();
    this._initState("playing");
    this._emit({ type: "restart" });
  }

  /** Bullet-clearing blast, charged by kills. Hurts everything on screen. */
  fireNova() {
    if (this.status !== "playing" || this.novaCharge < 1) return false;
    this.novaCharge = 0;
    const { x, y } = this.player;
    const bullets = this.enemyBullets.length;
    this.score += bullets * NOVA_BULLET_SCORE;
    this.enemyBullets = [];
    this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.7);
    this._triggerShake(9, 0.4);
    this._emit({ type: "nova", x, y, bullets });
    for (let i = this.enemies.length - 1; i >= 0; i -= 1) {
      const enemy = this.enemies[i];
      // Kills made by the blast must not pay for the next one.
      if (enemy.y > -enemy.height && this._damageEnemy(enemy, NOVA_DAMAGE, { chargesNova: false })) {
        this.enemies.splice(i, 1);
      }
    }
    this.highScore = Math.max(this.highScore, this.score);
    return true;
  }

  isBossWave(wave = this.wave) {
    return wave > 0 && wave % 3 === 0;
  }

  getActiveBoss() {
    return this.enemies.find((enemy) => enemy.type === "boss") || null;
  }

  spawnEnemy(type, options = {}) {
    const cfg = ENEMY_CONFIG[type] || ENEMY_CONFIG.scout;
    const wave = options.wave ?? this.wave;
    let hp = cfg.hp;
    let score = cfg.score;

    if (type === "striker") {
      hp = cfg.hp + Math.floor((wave - 1) / 2);
      score = cfg.score + Math.floor((wave - 1) / 2) * 50;
    } else if (type === "boss") {
      const tier = Math.max(1, Math.floor(wave / 3));
      hp = cfg.hp + (tier - 1) * 10;
      score = cfg.score + (tier - 1) * 500;
    }

    const x = options.x ?? WORLD_WIDTH / 2;
    const y = options.y ?? -40;
    const enemy = {
      id: this._allocId(),
      type,
      x,
      y,
      baseX: options.baseX ?? x,
      vx: options.vx ?? 0,
      vy: options.vy ?? (type === "scout" ? 72 + Math.min(wave * 5, 48) : type === "striker" ? 56 : 74),
      width: cfg.width,
      height: cfg.height,
      radius: cfg.radius,
      hp: options.hp ?? hp,
      maxHp: options.maxHp ?? (options.hp ?? hp),
      score: options.score ?? score,
      phase: options.phase ?? this.rng() * Math.PI * 2,
      amp: options.amp ?? (type === "scout" ? 42 : type === "striker" ? 68 : 138),
      freq: options.freq ?? (type === "scout" ? 2.2 : type === "striker" ? 1.5 : 0.72),
      targetY: options.targetY ?? (type === "striker" ? 140 : type === "boss" ? 112 : WORLD_HEIGHT + 80),
      fireTimer: options.fireTimer ?? (type === "striker" ? 1.2 + this.rng() * 1.1 : type === "boss" ? 1.25 : 999),
      fireCooldown: options.fireCooldown ?? (type === "striker" ? Math.max(1.25, 2.3 - wave * 0.08) : type === "boss" ? Math.max(0.85, 1.45 - Math.floor(wave / 3) * 0.12) : 999),
      hitFlash: 0,
      tier: type === "boss" ? Math.max(1, Math.floor(wave / 3)) : 1,
      entering: type !== "scout",
      mode: "hover",
      modeTimer: options.modeTimer ?? 1.6 + this.nextId % 3 * 0.7,
      aimX: 0,
      aimY: 0,
      volley: 0,
      dir: options.dir ?? (this.rng() < 0.5 ? -1 : 1)
    };

    this.enemies.push(enemy);
    return enemy;
  }

  spawnWave(waveNumber) {
    this.wave = Math.max(1, Math.floor(waveNumber));
    if (this.wave > this.bestWave) {
      this.bestWave = this.wave;
    }
    this.waveBannerTimer = WAVE_BANNER_DURATION;
    this.enemies = [];
    this.enemyBullets = [];
    this.bossDefeatedBanner = false;
    this.waveHits = 0;

    if (this.isBossWave(this.wave)) {
      const tier = Math.floor(this.wave / 3);
      this.spawnEnemy("boss", {
        wave: this.wave,
        x: WORLD_WIDTH / 2,
        y: -76,
        baseX: WORLD_WIDTH / 2,
        targetY: 112,
        phase: 0
      });

      const escortCount = Math.min(4, 2 + (tier - 1));
      for (let i = 0; i < escortCount; i += 1) {
        const laneRatio = (i + 1) / (escortCount + 1);
        const laneX = 56 + laneRatio * (WORLD_WIDTH - 112);
        this.spawnEnemy("scout", {
          wave: this.wave,
          x: laneX,
          baseX: laneX,
          y: -110 - i * 48,
          amp: 34,
          phase: i * 1.1
        });
      }
      this._emit({ type: "boss_wave", wave: this.wave, tier });
      return;
    }

    const scoutCount = Math.min(10, 5 + this.wave);
    const strikerCount = Math.min(5, Math.max(1, Math.floor((this.wave + 1) / 2)));

    const cols = Math.min(5, scoutCount);
    for (let i = 0; i < scoutCount; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const spacingX = (WORLD_WIDTH - 96) / Math.max(1, cols - 1);
      const baseX = cols === 1 ? WORLD_WIDTH / 2 : 48 + col * spacingX;
      this.spawnEnemy("scout", {
        wave: this.wave,
        x: baseX,
        baseX,
        y: -44 - row * 72 - (col % 2) * 18,
        amp: 34 + (row % 2) * 12,
        freq: 1.9 + (row % 2) * 0.4,
        phase: col * 0.8 + row * 1.4
      });
    }

    for (let i = 0; i < strikerCount; i += 1) {
      const laneX = strikerCount === 1
        ? WORLD_WIDTH / 2
        : 84 + (i / (strikerCount - 1)) * (WORLD_WIDTH - 168);
      this.spawnEnemy("striker", {
        wave: this.wave,
        x: laneX,
        baseX: laneX,
        y: -110 - i * 52,
        targetY: 118 + (i % 2) * 58,
        amp: 58,
        phase: i * 1.5,
        fireTimer: 1.3 + i * 0.45
      });
    }

    const hunterCount = this.wave < HUNTER_FIRST_WAVE ? 0 : Math.min(3, Math.floor((this.wave - 1) / 3));
    for (let i = 0; i < hunterCount; i += 1) {
      const laneX = WORLD_WIDTH * ((i + 1) / (hunterCount + 1));
      this.spawnEnemy("hunter", {
        wave: this.wave,
        x: laneX,
        baseX: laneX,
        y: -150 - i * 70,
        targetY: 84,
        vy: 90,
        amp: 40,
        freq: 1.3,
        phase: i * 2,
        modeTimer: 1.4 + i * 1.3
      });
    }
  }

  spawnPowerup(x, y, forcedType = null) {
    const type = forcedType && POWERUP_TYPES.includes(forcedType)
      ? forcedType
      : POWERUP_TYPES[Math.floor(this.rng() * POWERUP_TYPES.length) % POWERUP_TYPES.length];

    const item = {
      id: this._allocId(),
      type,
      x: clamp(x, 28, WORLD_WIDTH - 28),
      y,
      vy: 86,
      radius: 15,
      age: 0
    };
    this.powerupItems.push(item);
    return item;
  }

  _addParticles(x, y, count, color, speedMin = 40, speedMax = 190, lifeMin = 0.25, lifeMax = 0.6, size = 3) {
    for (let i = 0; i < count; i += 1) {
      const angle = this.rng() * Math.PI * 2;
      const speed = speedMin + this.rng() * (speedMax - speedMin);
      const maxLife = lifeMin + this.rng() * (lifeMax - lifeMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: maxLife,
        maxLife,
        size: size * (0.65 + this.rng() * 0.75),
        color
      });
    }
    if (this.particles.length > 260) {
      this.particles.splice(0, this.particles.length - 260);
    }
  }

  _addPopup(x, y, text, color = "#f3ead7", scale = 1) {
    this.popups.push({
      x,
      y,
      vy: -44,
      text,
      color,
      life: 0.9,
      maxLife: 0.9,
      scale
    });
    if (this.popups.length > 24) {
      this.popups.shift();
    }
  }

  _triggerShake(intensity, duration = 0.22) {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, duration);
  }

  _firePlayerWeapon() {
    const p = this.player;
    const isSpread = this.powerups.spread > 0;
    const angles = isSpread ? [-SPREAD_ANGLE, 0, SPREAD_ANGLE] : [0];

    for (let i = 0; i < angles.length; i += 1) {
      const angle = angles[i];
      this.bullets.push({
        id: this._allocId(),
        x: p.x + Math.sin(angle) * 10,
        y: p.y - PLAYER_HALF_H + 2,
        vx: Math.sin(angle) * BULLET_SPEED,
        vy: -Math.cos(angle) * BULLET_SPEED,
        radius: isSpread && angle !== 0 ? 4.2 : 4.5,
        damage: 1,
        spread: isSpread && angle !== 0
      });
    }

    p.fireCooldown = FIRE_COOLDOWN;
    this._emit({ type: "shoot", spread: isSpread });
  }

  _fireEnemyBullet(enemy, angle = 0, speed = 250, radius = 5) {
    this.enemyBullets.push({
      id: this._allocId(),
      x: enemy.x,
      y: enemy.y + enemy.height * 0.34,
      vx: Math.sin(angle) * speed,
      vy: Math.cos(angle) * speed,
      radius,
      fromBoss: enemy.type === "boss"
    });
  }

  _applyPowerup(type) {
    const duration = POWERUP_DURATIONS[type];
    if (!duration) return;
    this.powerups[type] = duration;

    const labels = {
      spread: { text: "SPREAD", color: "#6fe0ea" },
      shield: { text: "SHIELD", color: "#8fe0a8" },
      multiplier: { text: "DOUBLE SCORE", color: "#ffb648" }
    };
    const info = labels[type] || { text: "POWER UP", color: "#f3ead7" };
    this._addPopup(this.player.x, this.player.y - 24, info.text, info.color, 1.15);
    this._addParticles(this.player.x, this.player.y, 14, info.color, 55, 160, 0.25, 0.52, 3.2);
    this._emit({ type: "powerup", powerupType: type });
  }

  _damageEnemy(enemy, damage, { chargesNova = true } = {}) {
    enemy.hp -= damage;
    enemy.hitFlash = 0.1;

    if (enemy.hp > 0) {
      this._addParticles(enemy.x, enemy.y + 6, 5, "#f3ead7", 40, 120, 0.12, 0.26, 2.2);
      this._emit({ type: "hit", enemyType: enemy.type, x: enemy.x, y: enemy.y });
      return false;
    }

    this.chain += 1;
    this.chainTimer = CHAIN_WINDOW;
    this.bestChain = Math.max(this.bestChain, this.chain);
    if (this.chain % CHAIN_STEP === 0) {
      this._emit({ type: "chain", chain: this.chain, multiplier: chainMultiplier(this.chain) });
    }
    if (chargesNova && this.novaCharge < 1) {
      this.novaCharge = Math.min(1, this.novaCharge + NOVA_CHARGE[enemy.type]);
      if (this.novaCharge > 0.999) {
        this.novaCharge = 1;
        this._emit({ type: "nova_ready" });
      }
    }

    const mult = (this.powerups.multiplier > 0 ? 2 : 1) * chainMultiplier(this.chain);
    const gained = Math.round(enemy.score * mult);
    this.score += gained;
    if (this.score > this.highScore) {
      this.highScore = this.score;
    }
    this.kills += 1;

    const burstColor = enemy.type === "boss" ? "#ff9a4d" : enemy.type === "striker" ? "#e2502f" : enemy.type === "hunter" ? "#ffcf5a" : "#f39a52";
    const burstCount = enemy.type === "boss" ? 42 : enemy.type === "striker" ? 20 : 12;
    this._addParticles(enemy.x, enemy.y, burstCount, burstColor, 50, enemy.type === "boss" ? 280 : 190, 0.3, enemy.type === "boss" ? 0.85 : 0.5, enemy.type === "boss" ? 4.4 : 3.1);
    this._addParticles(enemy.x, enemy.y, Math.ceil(burstCount * 0.45), "#fff6e4", 40, 150, 0.18, 0.38, 2.4);

    this._addPopup(
      enemy.x,
      enemy.y,
      String(gained),
      mult > 1 ? "#ffb648" : "#f3ead7",
      enemy.type === "boss" ? 1.4 : 1
    );

    if (enemy.type === "boss") {
      this._triggerShake(11, 0.52);
      this.bossDefeatedBanner = true;
      this.spawnPowerup(enemy.x, enemy.y);
      this._emit({ type: "explosion", enemyType: "boss", score: gained, x: enemy.x, y: enemy.y });
      this._emit({ type: "boss_defeated", wave: this.wave, score: gained });
    } else {
      this._triggerShake(enemy.type === "striker" ? 5.5 : 3.2, enemy.type === "striker" ? 0.2 : 0.12);
      this._emit({ type: "explosion", enemyType: enemy.type, score: gained, x: enemy.x, y: enemy.y });
      const dropChance = enemy.type === "scout" ? 0.11 : 0.22;
      if (this.rng() < dropChance) {
        this.spawnPowerup(enemy.x, enemy.y);
      }
    }

    return true;
  }

  _damagePlayer() {
    if (this.player.invulnTimer > 0 || this.status !== "playing") return false;

    if (this.powerups.shield > 0) {
      this.powerups.shield = 0;
      this.player.invulnTimer = INVULN_DURATION * 0.7;
      this._triggerShake(6.5, 0.26);
      this._addParticles(this.player.x, this.player.y, 20, "#8fe0a8", 65, 210, 0.24, 0.52, 3.2);
      this._addPopup(this.player.x, this.player.y - 26, "SHIELD BREAK", "#8fe0a8", 1.1);
      this._emit({ type: "hit", shielded: true });
      return false;
    }

    this.lives = Math.max(0, this.lives - 1);
    this.waveHits += 1;
    this.chain = 0;
    this.chainTimer = 0;
    this.player.invulnTimer = INVULN_DURATION;
    this._triggerShake(9.5, 0.34);
    this._addParticles(this.player.x, this.player.y, 24, "#ff8069", 60, 230, 0.28, 0.62, 3.4);

    if (this.lives <= 0) {
      this.status = "gameover";
      if (this.score > this.highScore) this.highScore = this.score;
      if (this.wave > this.bestWave) this.bestWave = this.wave;
      this._emit({ type: "gameover", score: this.score, wave: this.wave, x: this.player.x, y: this.player.y });
    } else {
      this._addPopup(this.player.x, this.player.y - 26, "HIT", "#ff8069", 1.1);
      this._emit({ type: "player_hit", lives: this.lives, x: this.player.x, y: this.player.y });
    }

    return true;
  }

  _updatePlayer(dt) {
    const p = this.player;
    p.prevX = p.x;
    p.prevY = p.y;
    let vx = 0;
    let vy = 0;

    const moveX = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const moveY = (this.input.down ? 1 : 0) - (this.input.up ? 1 : 0);

    if (moveX !== 0 || moveY !== 0) {
      const len = Math.hypot(moveX, moveY) || 1;
      vx = (moveX / len) * PLAYER_SPEED;
      vy = (moveY / len) * PLAYER_SPEED;
      p.x += vx * dt;
      p.y += vy * dt;
    } else if (this.pointerTarget) {
      const dx = this.pointerTarget.x - p.x;
      const dy = this.pointerTarget.y - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.5) {
        const maxStep = POINTER_SPEED * dt;
        const step = Math.min(dist, maxStep);
        vx = (dx / dist) * (step / dt);
        vy = (dy / dist) * (step / dt);
        p.x += (dx / dist) * step;
        p.y += (dy / dist) * step;
      }
    }

    p.x = clamp(p.x, PLAYER_HALF_W, WORLD_WIDTH - PLAYER_HALF_W);
    p.y = clamp(p.y, PLAYER_HALF_H + 16, WORLD_HEIGHT - PLAYER_HALF_H - 12);
    p.vx = vx;
    p.vy = vy;
    const targetTilt = clamp(vx / PLAYER_SPEED, -1, 1);
    p.tilt += (targetTilt - p.tilt) * Math.min(1, dt * 14);

    if (p.invulnTimer > 0) {
      p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    }

    if (p.fireCooldown > 0) {
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    }

    const wantsFire = this.input.fire || this.autoFire || this.pointerActive;
    if (wantsFire && p.fireCooldown <= 0) {
      this._firePlayerWeapon();
    }
  }

  _updatePowerups(dt) {
    for (const type of POWERUP_TYPES) {
      if (this.powerups[type] > 0) {
        this.powerups[type] = Math.max(0, this.powerups[type] - dt);
      }
    }

    for (let i = this.powerupItems.length - 1; i >= 0; i -= 1) {
      const item = this.powerupItems[i];
      const prevX = item.x;
      const prevY = item.y;
      item.y += item.vy * dt;
      item.age += dt;
      if (
        sweptCirclesOverlap(
          prevX,
          prevY,
          item.x,
          item.y,
          item.radius,
          this.player.prevX ?? this.player.x,
          this.player.prevY ?? this.player.y,
          this.player.x,
          this.player.y,
          this.player.radius + 6
        )
      ) {
        this.powerupItems.splice(i, 1);
        this._applyPowerup(item.type);
        continue;
      }
      if (item.y > WORLD_HEIGHT + 30) {
        this.powerupItems.splice(i, 1);
      }
    }
  }

  /** Only one hunter may aim or dive at a time, so every dive can be read and dodged. */
  _attackSlotFree() {
    return !this.enemies.some((enemy) => enemy.type === "hunter" && enemy.mode !== "hover");
  }

  _updateHunter(enemy, dt) {
    if (enemy.entering) {
      enemy.y = Math.min(enemy.targetY, enemy.y + enemy.vy * dt);
      if (enemy.y >= enemy.targetY) enemy.entering = false;
      return;
    }

    enemy.modeTimer -= dt;
    if (enemy.mode === "hover") {
      enemy.x = clamp(enemy.baseX + Math.sin(enemy.phase) * enemy.amp, 24, WORLD_WIDTH - 24);
      if (enemy.modeTimer <= 0 && this._attackSlotFree()) {
        enemy.mode = "aim";
        enemy.modeTimer = HUNTER_AIM;
        this._emit({ type: "lock_on", x: enemy.x, y: enemy.y });
      }
      return;
    }

    if (enemy.mode === "aim") {
      if (enemy.modeTimer > HUNTER_LOCK) {
        enemy.aimX = this.player.x;
        enemy.aimY = Math.max(this.player.y, enemy.y + 60);
      }
      if (enemy.modeTimer <= 0) {
        const dx = enemy.aimX - enemy.x;
        const dy = enemy.aimY - enemy.y;
        const length = Math.hypot(dx, dy) || 1;
        enemy.vx = (dx / length) * HUNTER_DIVE_SPEED;
        enemy.vy = (dy / length) * HUNTER_DIVE_SPEED;
        enemy.mode = "dive";
      }
      return;
    }

    enemy.x += enemy.vx * dt;
    enemy.y += enemy.vy * dt;
    if (enemy.y > WORLD_HEIGHT + 40 || enemy.x < -40 || enemy.x > WORLD_WIDTH + 40) {
      // Come back in from the top for another pass.
      enemy.x = enemy.baseX;
      enemy.y = -40;
      enemy.prevX = enemy.x;
      enemy.prevY = enemy.y;
      enemy.vy = 90;
      enemy.mode = "hover";
      enemy.modeTimer = 1.8;
      enemy.entering = true;
    }
  }

  /** Volleys rotate: a fan, a fast aimed burst, then a wide curtain with a gap to fly through. */
  _fireBossVolley(enemy, enraged) {
    const speed = 240 + (enemy.tier - 1) * 18;
    const pattern = enemy.volley % 3;
    enemy.volley += 1;
    if (pattern === 1) {
      const aim = Math.atan2(this.player.x - enemy.x, this.player.y - enemy.y);
      for (const offset of enraged ? [-0.16, -0.05, 0.05, 0.16] : [-0.09, 0, 0.09]) {
        this._fireEnemyBullet(enemy, aim + offset, speed * 1.25, 5.5);
      }
      return;
    }
    if (pattern === 2) {
      const count = 11;
      const gap = 2 + (enemy.volley * 3) % 6;
      for (let i = 0; i < count; i += 1) {
        if (i === gap || i === gap + 1) continue;
        this._fireEnemyBullet(enemy, (i - (count - 1) / 2) * 0.2, speed * 0.8, 5.5);
      }
      return;
    }
    const count = enraged ? 5 : 3;
    const spread = enraged ? 0.24 : 0.28;
    for (let i = 0; i < count; i += 1) {
      this._fireEnemyBullet(enemy, (i - (count - 1) / 2) * spread, speed, 5.5);
    }
  }

  _updateEnemies(dt) {
    for (let i = 0; i < this.enemies.length; i += 1) {
      const enemy = this.enemies[i];
      enemy.prevX = enemy.x;
      enemy.prevY = enemy.y;
      enemy.phase += dt * enemy.freq;
      if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);

      if (enemy.type === "scout") {
        enemy.y += enemy.vy * dt;
        const nextX = enemy.baseX + Math.sin(enemy.phase) * enemy.amp;
        enemy.vx = (nextX - enemy.x) / dt;
        enemy.x = clamp(nextX, enemy.width * 0.6, WORLD_WIDTH - enemy.width * 0.6);
        if (enemy.y > WORLD_HEIGHT + 38) {
          enemy.y = -36;
          enemy.baseX = 52 + this.rng() * (WORLD_WIDTH - 104);
          enemy.x = clamp(
            enemy.baseX + Math.sin(enemy.phase) * enemy.amp,
            enemy.width * 0.6,
            WORLD_WIDTH - enemy.width * 0.6
          );
          enemy.vx = 0;
          enemy.prevX = enemy.x;
          enemy.prevY = enemy.y;
        }
      } else if (enemy.type === "hunter") {
        this._updateHunter(enemy, dt);
      } else if (enemy.type === "striker") {
        if (enemy.entering && enemy.y < enemy.targetY) {
          enemy.y += enemy.vy * dt;
          if (enemy.y >= enemy.targetY) {
            enemy.y = enemy.targetY;
            enemy.entering = false;
          }
        } else {
          const nextX = enemy.baseX + Math.sin(enemy.phase) * enemy.amp;
          enemy.vx = (nextX - enemy.x) / dt;
          enemy.x = clamp(nextX, enemy.width * 0.6, WORLD_WIDTH - enemy.width * 0.6);
        }

        if (enemy.y > 20) {
          enemy.fireTimer -= dt;
          if (enemy.fireTimer <= 0) {
            this._fireEnemyBullet(enemy, 0, 235 + Math.min(this.wave * 8, 95), 5);
            enemy.fireTimer = enemy.fireCooldown;
          }
        }
      } else if (enemy.type === "boss") {
        if (enemy.entering && enemy.y < enemy.targetY) {
          enemy.y += enemy.vy * dt;
          if (enemy.y >= enemy.targetY) {
            enemy.y = enemy.targetY;
            enemy.entering = false;
          }
        } else {
          const enraged = enemy.hp <= enemy.maxHp * 0.5;
          const speedBoost = enraged ? 1.38 : 1;
          enemy.phase += dt * enemy.freq * (speedBoost - 1);
          const nextX = WORLD_WIDTH / 2 + Math.sin(enemy.phase) * enemy.amp;
          enemy.vx = (nextX - enemy.x) / dt;
          enemy.x = clamp(nextX, enemy.width * 0.54, WORLD_WIDTH - enemy.width * 0.54);
          enemy.y = enemy.targetY + Math.sin(enemy.phase * 2) * 12;

          enemy.fireTimer -= dt;
          if (enemy.fireTimer <= 0) {
            this._fireBossVolley(enemy, enraged);
            enemy.fireTimer = enraged ? enemy.fireCooldown * 0.78 : enemy.fireCooldown;
          }
        }
      }
    }
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i -= 1) {
      const b = this.bullets[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y < -20 || b.x < -20 || b.x > WORLD_WIDTH + 20) {
        this.bullets.splice(i, 1);
      }
    }

    for (let i = this.enemyBullets.length - 1; i >= 0; i -= 1) {
      const b = this.enemyBullets[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const gone = b.y > WORLD_HEIGHT + 24 || (b.y < -24 && b.vy <= 0);
      if (gone || b.x < -24 || b.x > WORLD_WIDTH + 24) {
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  _resolveCollisions() {
    const px0 = this.player.prevX ?? this.player.x;
    const py0 = this.player.prevY ?? this.player.y;
    const px1 = this.player.x;
    const py1 = this.player.y;

    // Player bullets vs enemies
    for (let bi = this.bullets.length - 1; bi >= 0; bi -= 1) {
      const b = this.bullets[bi];
      const bx0 = b.prevX ?? b.x;
      const by0 = b.prevY ?? b.y;
      let hit = false;
      for (let ei = this.enemies.length - 1; ei >= 0; ei -= 1) {
        const e = this.enemies[ei];
        if (
          sweptCirclesOverlap(
            bx0,
            by0,
            b.x,
            b.y,
            b.radius,
            e.prevX ?? e.x,
            e.prevY ?? e.y,
            e.x,
            e.y,
            e.radius
          )
        ) {
          hit = true;
          const destroyed = this._damageEnemy(e, b.damage);
          if (destroyed) {
            this.enemies.splice(ei, 1);
          }
          break;
        }
      }
      if (hit) {
        this.bullets.splice(bi, 1);
      }
    }

    // Enemy bullets vs player
    if (this.status === "playing") {
      for (let bi = this.enemyBullets.length - 1; bi >= 0; bi -= 1) {
        const b = this.enemyBullets[bi];
        if (
          sweptCirclesOverlap(
            b.prevX ?? b.x,
            b.prevY ?? b.y,
            b.x,
            b.y,
            b.radius,
            px0,
            py0,
            px1,
            py1,
            this.player.radius - 2
          )
        ) {
          this.enemyBullets.splice(bi, 1);
          this._damagePlayer();
          if (this.status !== "playing") break;
        }
      }
    }

    // Enemy bodies vs player
    if (this.status === "playing") {
      for (let ei = this.enemies.length - 1; ei >= 0; ei -= 1) {
        const e = this.enemies[ei];
        if (
          sweptCirclesOverlap(
            e.prevX ?? e.x,
            e.prevY ?? e.y,
            e.x,
            e.y,
            e.radius * 0.85,
            px0,
            py0,
            px1,
            py1,
            this.player.radius
          )
        ) {
          const prevInvuln = this.player.invulnTimer;
          this._damagePlayer();
          if (prevInvuln <= 0 && e.type !== "boss") {
            this._addParticles(e.x, e.y, 12, "#ff8069", 50, 170, 0.22, 0.45, 2.8);
            this.enemies.splice(ei, 1);
          }
          if (this.status !== "playing") break;
        }
      }
    }
  }

  _updateEffects(dt) {
    if (this.chainTimer > 0) {
      this.chainTimer = Math.max(0, this.chainTimer - dt);
      if (this.chainTimer === 0) this.chain = 0;
    }
    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer = Math.max(0, this.waveBannerTimer - dt);
    }
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
    }

    const particleDrag = Math.pow(0.96, dt * 60);
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= particleDrag;
      p.vy *= particleDrag;
    }

    const popupDrag = Math.pow(0.92, dt * 60);
    for (let i = this.popups.length - 1; i >= 0; i -= 1) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= popupDrag;
    }
  }

  _step(subDt) {
    this._updatePlayer(subDt);
    this._updatePowerups(subDt);
    this._updateEnemies(subDt);
    this._updateBullets(subDt);
    this._resolveCollisions();
    this._updateEffects(subDt);
  }

  update(rawDt) {
    if (this.status !== "playing") return;
    if (!Number.isFinite(rawDt) || rawDt <= 0) return;

    const dt = Math.min(rawDt, MAX_DT);
    const steps = Math.max(1, Math.ceil(dt / MAX_SUBSTEP));
    const subDt = dt / steps;

    let completedSteps = 0;
    for (let i = 0; i < steps; i += 1) {
      if (this.status !== "playing") break;
      this._step(subDt);
      completedSteps += 1;
    }

    this.elapsed += completedSteps === steps ? dt : subDt * completedSteps;

    if (this.status === "playing" && this.enemies.length === 0) {
      const clearedWave = this.wave;
      const flawless = this.waveHits === 0;
      const bonus = flawless ? FLAWLESS_BONUS : 0;
      this.score += bonus;
      this.highScore = Math.max(this.highScore, this.score);
      this.spawnWave(clearedWave + 1);
      // A new wave is not the player's pause to lose a chain in.
      if (this.chain > 0) this.chainTimer = CHAIN_WINDOW + WAVE_BANNER_DURATION;
      this._emit({ type: "wave_clear", clearedWave, nextWave: this.wave, flawless, bonus });
    }
  }

  getState() {
    return {
      status: this.status,
      score: this.score,
      wave: this.wave,
      lives: this.lives,
      maxLives: this.maxLives,
      highScore: this.highScore,
      bestWave: this.bestWave,
      kills: this.kills,
      chain: this.chain,
      bestChain: this.bestChain,
      chainProgress: this.chain > 0 ? Math.min(1, this.chainTimer / CHAIN_WINDOW) : 0,
      chainMultiplier: chainMultiplier(this.chain),
      novaCharge: this.novaCharge,
      elapsed: this.elapsed,
      autoFire: this.autoFire,
      waveBannerTimer: this.waveBannerTimer,
      shakeTimer: this.shakeTimer,
      shakeIntensity: this.shakeIntensity,
      boss: this.getActiveBoss(),
      isBossWave: this.isBossWave(this.wave),
      player: this.player,
      powerups: this.powerups,
      powerupItems: this.powerupItems,
      enemies: this.enemies,
      bullets: this.bullets,
      enemyBullets: this.enemyBullets,
      particles: this.particles,
      popups: this.popups
    };
  }
}
