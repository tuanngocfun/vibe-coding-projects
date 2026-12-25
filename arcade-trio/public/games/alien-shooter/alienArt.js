import { WORLD_WIDTH, WORLD_HEIGHT, HUNTER_AIM, HUNTER_LOCK, BOSS_CHARGE } from "./alienEngine.js";

/**
 * Two light sources, never mixed: the player side is bone and cyan with round
 * shapes, the hostile side is orange and vermilion with pointed ones.
 */
const BONE = "#efe6d2";
const CYAN = "#6fe0ea";
const ORANGE = "#f39a52";
const VERMILION = "#e2502f";
const AMBER = "#ffcf5a";

const glowCache = new Map();

/** Soft light drawn once and reused; far cheaper than canvas shadows. */
function glow(g, x, y, radius, rgb, alpha) {
  let sprite = glowCache.get(rgb);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = 64;
    sprite.height = 64;
    const c = sprite.getContext("2d");
    const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.35, `rgba(${rgb}, 0.36)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    c.fillStyle = gradient;
    c.fillRect(0, 0, 64, 64);
    glowCache.set(rgb, sprite);
  }
  g.save();
  g.globalCompositeOperation = "lighter";
  g.globalAlpha *= alpha;
  g.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  g.restore();
}

const LIGHT = { cyan: "90, 220, 235", orange: "255, 140, 60", red: "255, 70, 40", white: "255, 244, 220" };

function polygon(g, points) {
  g.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
}

const mirror = (points) => [...points, ...points.slice().reverse().filter(([x]) => x !== 0).map(([x, y]) => [-x, y])];

export function createStars() {
  let seed = 0x5f3759df;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const layers = [
    { count: 70, speed: 9, size: 1, alpha: 0.4 },
    { count: 34, speed: 24, size: 1.6, alpha: 0.65 },
    { count: 12, speed: 70, size: 2, alpha: 0.9 }
  ];
  return layers.flatMap((layer) => Array.from({ length: layer.count }, () => ({
    ...layer,
    x: rand() * WORLD_WIDTH,
    y: rand() * WORLD_HEIGHT,
    alpha: layer.alpha * (0.6 + rand() * 0.4)
  })));
}

/** Far to near: ink sky, stars, ringed planet, drifting dust. `scroll` moves them at different speeds. */
export function drawSpace(g, stars, scroll) {
  const sky = g.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
  sky.addColorStop(0, "#070d1b");
  sky.addColorStop(0.6, "#0d1b2f");
  sky.addColorStop(1, "#15304a");
  g.fillStyle = sky;
  g.fillRect(-12, -12, WORLD_WIDTH + 24, WORLD_HEIGHT + 24);

  g.fillStyle = "#dce9f2";
  for (const star of stars) {
    if (star.speed > 60) continue;
    g.globalAlpha = star.alpha;
    g.fillRect(star.x, (star.y + scroll * star.speed) % WORLD_HEIGHT, star.size, star.size);
  }
  g.globalAlpha = 1;

  // The planet sinks a little as the run goes on, so distance is felt.
  const px = 92;
  const py = WORLD_HEIGHT + 118 + Math.min(70, scroll * 0.35);
  const body = g.createRadialGradient(px + 90, py - 190, 20, px, py, 262);
  body.addColorStop(0, "#4f8197");
  body.addColorStop(0.28, "#264f66");
  body.addColorStop(0.7, "#12293f");
  body.addColorStop(1, "#0a1626");
  g.fillStyle = body;
  g.beginPath();
  g.arc(px, py, 258, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(168, 214, 228, 0.5)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(px, py, 257, -Math.PI * 0.72, -Math.PI * 0.12);
  g.stroke();
  g.strokeStyle = "rgba(190, 214, 222, 0.16)";
  g.lineWidth = 7;
  g.beginPath();
  g.ellipse(px, py - 30, 620, 84, -0.32, Math.PI, Math.PI * 2);
  g.stroke();

  g.fillStyle = "#e9f4f7";
  for (const star of stars) {
    if (star.speed <= 60) continue;
    g.globalAlpha = star.alpha * 0.5;
    g.fillRect(star.x, (star.y + scroll * star.speed) % (WORLD_HEIGHT + 40) - 20, 1.4, 11);
  }
  g.globalAlpha = 1;
}

export function drawPlayer(g, state) {
  const p = state.player;
  const t = state.elapsed;
  const blink = p.invulnTimer > 0 && Math.floor(p.invulnTimer * 12) % 2 === 0;
  g.save();
  g.translate(p.x, p.y);
  glow(g, 0, 16, 34, LIGHT.cyan, 0.5);
  g.rotate(p.tilt * 0.16);
  g.scale(1 - Math.abs(p.tilt) * 0.12, 1);
  if (blink) g.globalAlpha = 0.35;

  const flame = 13 + Math.sin(t * 38) * 3 + (p.vy < -20 ? 8 : 0);
  for (const x of [-7, 7]) {
    g.fillStyle = CYAN;
    polygon(g, [[x - 3.4, 11], [x + 3.4, 11], [x, 11 + flame]]);
    g.fill();
    g.fillStyle = "#fff";
    polygon(g, [[x - 1.6, 11], [x + 1.6, 11], [x, 11 + flame * 0.5]]);
    g.fill();
  }

  g.fillStyle = "#8d9aa0";
  polygon(g, mirror([[0, -8], [19, 9], [19, 13], [9, 12], [4, 8]]));
  g.fill();
  g.fillStyle = BONE;
  polygon(g, mirror([[0, -20], [4, -10], [6.5, 4], [5, 13], [0, 14]]));
  g.fill();
  polygon(g, [[-19, 9], [-6, -3], [-6, 4]]);
  g.fill();
  g.fillStyle = "#cfc4ac";
  polygon(g, [[19, 9], [6, -3], [6, 4]]);
  g.fill();
  g.fillStyle = "#1d5f70";
  g.beginPath();
  g.ellipse(0, -4, 3, 6, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = CYAN;
  g.beginPath();
  g.ellipse(-0.8, -5.5, 1.3, 3.2, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  const shield = state.powerups.shield;
  const shieldFading = shield < 2.8 && Math.floor(t * 8) % 2 === 0;
  if (shield > 0 && !shieldFading) {
    g.save();
    g.translate(p.x, p.y);
    g.fillStyle = "rgba(143, 224, 168, 0.12)";
    g.strokeStyle = "#8fe0a8";
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(0, 0, 27, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, 27, -2.5 + Math.sin(t * 2) * 0.2, -1.7 + Math.sin(t * 2) * 0.2);
    g.stroke();
    g.restore();
  }
}

function drawScout(g, enemy, t) {
  const flash = enemy.hitFlash > 0;
  g.save();
  g.translate(enemy.x, enemy.y);
  glow(g, 0, 2, 22, LIGHT.orange, 0.3);
  g.rotate(Math.max(-0.22, Math.min(0.22, enemy.vx * 0.0016)));
  g.fillStyle = flash ? "#fff" : ORANGE;
  polygon(g, mirror([[0, 13], [15, -4], [10, -12], [6, -5], [0, -7]]));
  g.fill();
  g.fillStyle = flash ? "#fff" : "#8a3f16";
  polygon(g, mirror([[0, 7], [7, -2], [0, -5]]));
  g.fill();
  g.fillStyle = AMBER;
  g.fillRect(-1.6, -1 + Math.sin(t * 6 + enemy.id) * 1.2, 3.2, 4);
  g.restore();
}

function drawDamageBar(g, enemy, y) {
  if (enemy.hp >= enemy.maxHp) return;
  g.fillStyle = "rgba(8, 12, 20, 0.85)";
  g.fillRect(-15, y, 30, 4);
  g.fillStyle = AMBER;
  g.fillRect(-15, y, 30 * Math.max(0, enemy.hp / enemy.maxHp), 4);
}

function drawStriker(g, enemy) {
  const flash = enemy.hitFlash > 0;
  const charge = Math.max(0, 1 - enemy.fireTimer / 0.45);
  g.save();
  g.translate(enemy.x, enemy.y);
  glow(g, 0, 6, 26 + charge * 12, LIGHT.red, 0.3 + charge * 0.5);
  g.fillStyle = flash ? "#fff" : VERMILION;
  polygon(g, mirror([[0, 17], [8, 6], [19, 3], [17, -13], [8, -16], [0, -8]]));
  g.fill();
  g.fillStyle = flash ? "#fff" : "#7a2214";
  polygon(g, mirror([[0, 8], [10, -3], [8, -11], [0, -4]]));
  g.fill();
  g.fillStyle = "#ffb08c";
  g.fillRect(-16, 3, 4, 11);
  g.fillRect(12, 3, 4, 11);
  g.fillStyle = charge > 0 ? "#fff3c9" : ORANGE;
  polygon(g, [[0, -4 - charge * 3], [4 + charge * 3, 1], [0, 6 + charge * 3], [-4 - charge * 3, 1]]);
  g.fill();
  drawDamageBar(g, enemy, -25);
  g.restore();
}

/** Lock-on line: dashed while tracking, solid once the aim point is frozen. */
function drawHunterWarning(g, enemy) {
  if (enemy.mode !== "aim") return;
  const locked = enemy.modeTimer <= HUNTER_LOCK;
  const dx = enemy.aimX - enemy.x;
  const dy = enemy.aimY - enemy.y;
  const length = Math.hypot(dx, dy) || 1;
  g.save();
  g.strokeStyle = locked ? "#ff5a36" : "rgba(255, 190, 90, 0.8)";
  g.lineWidth = locked ? 3 : 1.5;
  if (!locked) g.setLineDash([7, 8]);
  g.beginPath();
  g.moveTo(enemy.x, enemy.y);
  g.lineTo(enemy.x + (dx / length) * 900, enemy.y + (dy / length) * 900);
  g.stroke();
  g.setLineDash([]);
  const size = 20 + Math.max(0, enemy.modeTimer / HUNTER_AIM) * 18;
  g.translate(enemy.aimX, enemy.aimY);
  g.rotate(Math.PI / 4);
  g.strokeRect(-size / 2, -size / 2, size, size);
  g.restore();
}

function drawHunter(g, enemy) {
  const flash = enemy.hitFlash > 0;
  const angle = enemy.mode === "dive"
    ? Math.atan2(enemy.vx, enemy.vy)
    : enemy.mode === "aim" ? Math.atan2(enemy.aimX - enemy.x, enemy.aimY - enemy.y) : 0;
  g.save();
  g.translate(enemy.x, enemy.y);
  glow(g, 0, 0, enemy.mode === "hover" ? 24 : 40, LIGHT.red, enemy.mode === "hover" ? 0.25 : 0.6);
  g.rotate(-angle);
  if (enemy.mode === "dive") {
    g.fillStyle = "rgba(255, 120, 60, 0.45)";
    polygon(g, [[-7, -10], [7, -10], [0, -52]]);
    g.fill();
  }
  g.fillStyle = flash ? "#fff" : AMBER;
  polygon(g, mirror([[0, 19], [5, 2], [17, -14], [8, -9], [0, -13]]));
  g.fill();
  g.fillStyle = flash ? "#fff" : "#a34a12";
  polygon(g, mirror([[0, 10], [4, -2], [0, -8]]));
  g.fill();
  g.restore();
  g.save();
  g.translate(enemy.x, enemy.y);
  drawDamageBar(g, enemy, -26);
  g.restore();
}

function drawBoss(g, enemy, t) {
  const flash = enemy.hitFlash > 0;
  const enraged = enemy.hp <= enemy.maxHp * 0.5;
  const charge = enemy.entering ? 0 : Math.max(0, 1 - enemy.fireTimer / BOSS_CHARGE);
  g.save();
  g.translate(enemy.x, enemy.y);
  glow(g, 0, 6, 100 + charge * 40, enraged ? LIGHT.red : LIGHT.orange, 0.35 + charge * 0.35);

  g.fillStyle = flash ? "#ffe9d6" : "#4a1610";
  polygon(g, mirror([[0, 36], [16, 24], [30, 24], [70, 9], [60, -19], [38, -22], [26, -34], [0, -26]]));
  g.fill();
  g.fillStyle = flash ? "#fff" : enraged ? "#b8321a" : "#93301c";
  polygon(g, mirror([[0, 22], [14, 12], [28, 14], [60, 3], [52, -13], [32, -15], [22, -26], [0, -18]]));
  g.fill();
  g.fillStyle = flash ? "#fff" : "#6a1f12";
  for (const side of [-1, 1]) {
    polygon(g, [[side * 24, -10], [side * 48, -8], [side * 52, 2], [side * 28, 9]]);
    g.fill();
  }
  // Running lights sweep outwards.
  for (let i = 0; i < 4; i += 1) {
    const on = Math.floor(t * 6) % 4 === i;
    g.fillStyle = on ? AMBER : "#5e2a14";
    for (const side of [-1, 1]) g.fillRect(side * (22 + i * 11) - 2, -14 + i * 3.4, 4, 3);
  }
  for (const side of [-1, 1]) {
    g.fillStyle = "#2a0d09";
    g.fillRect(side * 40 - 5, 10, 10, 12);
    g.fillStyle = ORANGE;
    g.fillRect(side * 40 - 3, 17, 6, 5);
  }
  const core = 11 + charge * 7 + Math.sin(t * (enraged ? 12 : 5)) * 1.2;
  g.fillStyle = enraged ? "#ff5a36" : ORANGE;
  polygon(g, [[0, 3 - core], [core, 3], [0, 3 + core], [-core, 3]]);
  g.fill();
  g.fillStyle = "#fff3c9";
  polygon(g, [[0, 3 - core * 0.45], [core * 0.45, 3], [0, 3 + core * 0.45], [-core * 0.45, 3]]);
  g.fill();
  g.restore();
}

function drawPlayerBolt(g, b) {
  g.save();
  g.translate(b.x, b.y);
  g.rotate(Math.atan2(b.vx, -b.vy));
  glow(g, 0, 0, 14, LIGHT.cyan, 0.55);
  g.lineCap = "round";
  g.strokeStyle = CYAN;
  g.lineWidth = 5.5;
  g.beginPath();
  g.moveTo(0, -8);
  g.lineTo(0, 6);
  g.stroke();
  g.strokeStyle = "#fff";
  g.lineWidth = 2.2;
  g.stroke();
  g.restore();
}

function drawEnemyBolt(g, b, t) {
  g.save();
  g.translate(b.x, b.y);
  glow(g, 0, 0, 16, LIGHT.red, 0.6);
  g.rotate(Math.atan2(b.vx, -b.vy));
  const r = b.radius + 2.5;
  g.fillStyle = "#ff5a36";
  polygon(g, [[0, -r * 1.25], [r, 0], [0, r * 1.25], [-r, 0]]);
  g.fill();
  g.fillStyle = "#fff0b8";
  const core = r * (0.5 + Math.sin(t * 20 + b.id) * 0.06);
  polygon(g, [[0, -core * 1.25], [core, 0], [0, core * 1.25], [-core, 0]]);
  g.fill();
  g.restore();
}

/** Supply crates: round like everything friendly, each with its own pictogram. */
function drawPowerup(g, item) {
  g.save();
  g.translate(item.x, item.y + Math.sin(item.age * 5) * 2);
  glow(g, 0, 0, 30, LIGHT.cyan, 0.45);
  g.fillStyle = "#12353d";
  g.strokeStyle = BONE;
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(0, 0, 14.5, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = CYAN;
  g.fillStyle = CYAN;
  g.lineCap = "round";
  if (item.type === "spread") {
    g.beginPath();
    for (const x of [-6, 0, 6]) {
      g.moveTo(0, 7);
      g.lineTo(x, -7);
    }
    g.stroke();
  } else if (item.type === "shield") {
    polygon(g, mirror([[0, -8], [7, -5], [6, 3], [0, 8]]));
    g.fill();
  } else {
    g.fillStyle = "#ffb648";
    g.font = '700 15px "Barlow Semi Condensed", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("×2", 0, 1);
  }
  g.restore();
}

export function drawActors(g, state, { showPlayer = true } = {}) {
  const t = state.elapsed;
  for (const item of state.powerupItems) drawPowerup(g, item);
  for (const enemy of state.enemies) if (enemy.type === "hunter") drawHunterWarning(g, enemy);
  for (const bullet of state.bullets) drawPlayerBolt(g, bullet);
  for (const enemy of state.enemies) {
    if (enemy.type === "boss") drawBoss(g, enemy, t);
    else if (enemy.type === "striker") drawStriker(g, enemy);
    else if (enemy.type === "hunter") drawHunter(g, enemy);
    else drawScout(g, enemy, t);
  }
  if (showPlayer) drawPlayer(g, state);
  // Hostile fire is always on top: nothing decorative may hide it.
  for (const bullet of state.enemyBullets) drawEnemyBolt(g, bullet, t);
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    const size = p.size * (0.5 + alpha * 0.7);
    g.globalAlpha = alpha;
    g.fillStyle = p.color;
    g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
  }
  g.globalAlpha = 1;
}

/** Layered burst: white core, coloured shockwave, then slower smoke. */
export function drawBlast(g, blast) {
  const p = blast.age / blast.life;
  g.save();
  g.translate(blast.x, blast.y);
  g.fillStyle = `rgba(70, 60, 66, ${0.42 * (1 - p)})`;
  for (const puff of blast.puffs) {
    g.beginPath();
    g.arc(puff.x * (0.5 + p), puff.y * (0.5 + p) - p * 8, puff.r * (0.5 + p * 0.8), 0, Math.PI * 2);
    g.fill();
  }
  if (p < 0.55) {
    const q = p / 0.55;
    g.strokeStyle = blast.color;
    g.globalAlpha = 1 - q;
    g.lineWidth = Math.max(1, blast.size * 0.18 * (1 - q));
    g.beginPath();
    g.arc(0, 0, blast.size * (0.4 + q * 1.1), 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha = 1;
  if (p < 0.2) {
    const q = 1 - p / 0.2;
    glow(g, 0, 0, blast.size * 1.6, LIGHT.white, q * blast.flash);
    g.fillStyle = `rgba(255, 250, 235, ${q * blast.flash})`;
    g.beginPath();
    g.arc(0, 0, blast.size * 0.5 * (0.6 + q * 0.4), 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}
