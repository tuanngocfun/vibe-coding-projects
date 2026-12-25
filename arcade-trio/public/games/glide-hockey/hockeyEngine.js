/**
 * Glide Hockey: table physics, scoring and the computer opponent. No DOM.
 * The table stands upright: side 0 defends the bottom, side 1 the top.
 */
export const TABLE = Object.freeze({ w: 360, h: 640, goal: 138, puck: 17, mallet: 29 });
export const WIN_SCORE = 7;
export const HOT_RALLY = 8;
const MAX_PUCK = 1150;
const MAX_MALLET = 1500;
const WALL_BOUNCE = 0.92;
const DRAG = 0.22;
const STEP = 1 / 240;
const SERVE_DELAY = 0.8;
const STALL_LIMIT = 5;

/** speed: top mallet speed. reach: how far up it will attack. error: aim miss in units. think: seconds between looks. */
export const LEVELS = Object.freeze({
  easy: { speed: 300, reach: 0.24, error: 46, think: 0.3 },
  medium: { speed: 520, reach: 0.36, error: 20, think: 0.15 },
  hard: { speed: 850, reach: 0.45, error: 6, think: 0.06 }
});

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export class HockeyEngine {
  constructor({ rng = Math.random, mode = "solo", level = "medium" } = {}) {
    this.rng = rng;
    this.restart({ mode, level });
  }

  restart({ mode = this.mode, level = this.level } = {}) {
    this.mode = mode;
    this.level = LEVELS[level] ? level : "medium";
    this.score = [0, 0];
    this.winner = null;
    this.longestRally = 0;
    this.events = [];
    this.brain = { timer: 0, x: TABLE.w / 2, y: 90 };
    this.clock = 0;
    this.serve(this.rng() < 0.5 ? 0 : 1);
  }

  serve(side) {
    this.puck = { x: TABLE.w / 2, y: TABLE.h / 2 + (side === 0 ? 70 : -70), vx: 0, vy: 0 };
    this.mallets = [0, 1].map((s) => {
      const y = s === 0 ? TABLE.h - 90 : 90;
      return { x: TABLE.w / 2, y, vx: 0, vy: 0, tx: TABLE.w / 2, ty: y };
    });
    this.rally = 0;
    this.lastHit = null;
    this.serveTimer = SERVE_DELAY;
    this.stall = 0;
  }

  get hot() {
    return this.rally >= HOT_RALLY;
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** Mallets chase this point at a limited speed and never leave their half. */
  aim(side, x, y) {
    const mallet = this.mallets[side];
    const { w, h, mallet: r } = TABLE;
    mallet.tx = clamp(Number(x) || 0, r, w - r);
    mallet.ty = side === 0 ? clamp(Number(y) || 0, h / 2 + r, h - r) : clamp(Number(y) || 0, r, h / 2 - r);
  }

  update(dt) {
    let left = Math.min(0.25, Math.max(0, Number(dt) || 0));
    while (left > 1e-9 && this.winner === null) {
      const step = Math.min(STEP, left);
      left -= step;
      this.step(step);
    }
  }

  step(dt) {
    this.clock += dt;
    if (this.mode === "solo") this.think(dt);
    this.serveTimer = Math.max(0, this.serveTimer - dt);
    for (const [side, mallet] of this.mallets.entries()) {
      const top = side === 1 && this.mode === "solo" ? LEVELS[this.level].speed : MAX_MALLET;
      const dx = mallet.tx - mallet.x;
      const dy = mallet.ty - mallet.y;
      const reach = Math.hypot(dx, dy);
      const move = Math.min(reach, top * dt);
      const nx = reach > 0 ? (dx / reach) * move : 0;
      const ny = reach > 0 ? (dy / reach) * move : 0;
      mallet.x += nx;
      mallet.y += ny;
      mallet.vx = nx / dt;
      mallet.vy = ny / dt;
    }
    const puck = this.puck;
    puck.x += puck.vx * dt;
    puck.y += puck.vy * dt;
    const slow = Math.exp(-DRAG * dt);
    puck.vx *= slow;
    puck.vy *= slow;
    for (const side of [0, 1]) this.strike(side);
    if (this.walls()) return;
    for (const mallet of this.mallets) this.separate(mallet);
    this.unstick(dt);
  }

  strike(side) {
    const { puck } = this;
    const mallet = this.mallets[side];
    const dx = puck.x - mallet.x;
    const dy = puck.y - mallet.y;
    const gap = Math.hypot(dx, dy);
    const touch = TABLE.puck + TABLE.mallet;
    if (gap >= touch) return;
    const nx = gap > 0.001 ? dx / gap : 0;
    const ny = gap > 0.001 ? dy / gap : side === 0 ? -1 : 1;
    puck.x = mallet.x + nx * touch;
    puck.y = mallet.y + ny * touch;
    const closing = (puck.vx - mallet.vx) * nx + (puck.vy - mallet.vy) * ny;
    if (closing >= 0) return;
    puck.vx -= 1.9 * closing * nx;
    puck.vy -= 1.9 * closing * ny;
    this.limit();
    // A long push is one hit; only a change of side builds the rally.
    if (this.lastHit !== side) {
      this.lastHit = side;
      this.rally += 1;
      this.longestRally = Math.max(this.longestRally, this.rally);
      if (this.rally === HOT_RALLY) this.events.push({ type: "hot" });
    }
    if (-closing > 40) this.events.push({ type: "hit", side, power: Math.min(1, -closing / 1200), x: puck.x - nx * TABLE.puck, y: puck.y - ny * TABLE.puck });
  }

  limit() {
    const speed = Math.hypot(this.puck.vx, this.puck.vy);
    if (speed > MAX_PUCK) {
      this.puck.vx *= MAX_PUCK / speed;
      this.puck.vy *= MAX_PUCK / speed;
    }
  }

  /** Returns true when a goal ended the point. */
  walls() {
    const { puck } = this;
    const { w, h, goal, puck: r } = TABLE;
    const bounce = (axis) => {
      if (Math.abs(puck[axis]) > 60) this.events.push({ type: "wall", power: Math.min(1, Math.abs(puck[axis]) / 900), x: puck.x, y: puck.y });
      puck[axis] *= -WALL_BOUNCE;
    };
    if ((puck.x < r && puck.vx < 0) || (puck.x > w - r && puck.vx > 0)) bounce("vx");
    puck.x = clamp(puck.x, r, w - r);
    const mouth = Math.abs(puck.x - w / 2) < goal / 2 - r * 0.35;
    if (!mouth) {
      if ((puck.y < r && puck.vy < 0) || (puck.y > h - r && puck.vy > 0)) bounce("vy");
      puck.y = clamp(puck.y, r, h - r);
      return false;
    }
    if (puck.y > -r && puck.y < h + r) return false;
    this.score_(puck.y < 0 ? 0 : 1);
    return true;
  }

  score_(side) {
    const points = this.hot ? 2 : 1;
    this.score[side] = Math.min(WIN_SCORE, this.score[side] + points);
    this.events.push({ type: "goal", side, points, rally: this.rally });
    if (this.score[side] >= WIN_SCORE) {
      this.winner = side;
      this.events.push({ type: "win", side });
      return;
    }
    this.serve(1 - side);
  }

  /** A puck pinned between a mallet and the wall slides out sideways instead of overlapping. */
  separate(mallet) {
    const { puck } = this;
    const { w, h, puck: r } = TABLE;
    const touch = r + TABLE.mallet;
    const dx = puck.x - mallet.x;
    const dy = puck.y - mallet.y;
    const gap = Math.hypot(dx, dy);
    if (gap >= touch - 0.01) return;
    const againstSide = puck.x <= r + 0.5 || puck.x >= w - r - 0.5;
    if (againstSide) {
      const dir = dy >= 0 ? 1 : -1;
      const open = Math.sqrt(Math.max(0, touch * touch - dx * dx));
      puck.y = clamp(mallet.y + dir * open, r, h - r);
      puck.vy = dir * Math.max(Math.abs(puck.vy), 180);
    } else {
      const dir = dx >= 0 ? 1 : -1;
      const open = Math.sqrt(Math.max(0, touch * touch - dy * dy));
      puck.x = clamp(mallet.x + dir * open, r, w - r);
      puck.vx = dir * Math.max(Math.abs(puck.vx), 180);
    }
  }

  /** Nobody can reach a dead puck on the centre line forever: drift it to whoever is owed it. */
  unstick(dt) {
    const { puck } = this;
    const slow = Math.hypot(puck.vx, puck.vy) < 25;
    this.stall = slow && this.serveTimer === 0 ? this.stall + dt : 0;
    if (this.stall < STALL_LIMIT) return;
    this.stall = 0;
    puck.vy = puck.y >= TABLE.h / 2 ? 120 : -120;
    if (this.lastHit !== null) puck.vy = this.lastHit === 0 ? -160 : 160;
    puck.vx = (TABLE.w / 2 - puck.x) * 0.8;
    this.events.push({ type: "nudge" });
  }

  think(dt) {
    const ai = LEVELS[this.level];
    this.brain.timer -= dt;
    if (this.brain.timer > 0) return;
    this.brain.timer = ai.think;
    const { puck } = this;
    const { w, h } = TABLE;
    const miss = (this.rng() * 2 - 1) * ai.error;
    const attackLine = h * ai.reach;
    let x = w / 2 + (puck.x - w / 2) * 0.45;
    let y = 78;
    if (puck.vy < -40 && puck.y > attackLine) {
      // Incoming: meet it where it will cross the guard line, folding wall bounces.
      const time = (puck.y - 100) / -puck.vy;
      const span = w - 2 * TABLE.puck;
      let fold = (((puck.x - TABLE.puck + puck.vx * time) % (2 * span)) + 2 * span) % (2 * span);
      if (fold > span) fold = 2 * span - fold;
      x = fold + TABLE.puck + miss;
      y = 92;
    } else if (puck.y < attackLine && this.serveTimer === 0) {
      if (puck.y > this.mallets[1].y + 4) {
        x = puck.x + miss * 0.5;
        y = puck.y + 14;
      } else {
        // Puck is behind the mallet: go round it, never push it into our own goal.
        x = puck.x + (puck.x > w / 2 ? -62 : 62);
        y = puck.y - 40;
      }
    }
    this.aim(1, x, y);
  }
}
