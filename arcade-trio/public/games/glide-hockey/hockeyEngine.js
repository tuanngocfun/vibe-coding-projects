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
const HOLD_LIMIT = 3;
const SQUEEZE = 180;
const MIN_RALLY_GAP = 0.12;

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
      return { x: TABLE.w / 2, y, vx: 0, vy: 0, tx: TABLE.w / 2, ty: y, blocked: false };
    });
    this.rally = 0;
    this.lastHit = null;
    this.lastHitAt = -1;
    this.serveTimer = SERVE_DELAY;
    this.settle();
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
    [mallet.tx, mallet.ty] = this.home(side, Number(x) || 0, Number(y) || 0);
  }

  /** The nearest point to (x, y) where this side's mallet may stand. */
  home(side, x, y) {
    const { w, h, mallet: r } = TABLE;
    return [clamp(x, r, w - r), side === 0 ? clamp(y, h / 2 + r, h - r) : clamp(y, r, h / 2 - r)];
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
      // A mallet stopped by a held puck is not swinging at it.
      mallet.vx = mallet.blocked ? 0 : nx / dt;
      mallet.vy = mallet.blocked ? 0 : ny / dt;
      mallet.blocked = false;
    }
    const puck = this.puck;
    puck.x += puck.vx * dt;
    puck.y += puck.vy * dt;
    const slow = Math.exp(-DRAG * dt);
    puck.vx *= slow;
    puck.vy *= slow;
    for (const side of [0, 1]) this.strike(side);
    if (this.walls()) return;
    this.unstick(dt);
    this.separate();
    this.limit();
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
    // Two mallets pinching the puck are not a rally either.
    if (this.lastHit !== side && this.clock - this.lastHitAt > MIN_RALLY_GAP) {
      this.lastHit = side;
      this.lastHitAt = this.clock;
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
    const { w, h, puck: r } = TABLE;
    const bounce = (axis) => {
      if (Math.abs(puck[axis]) > 60) this.events.push({ type: "wall", power: Math.min(1, Math.abs(puck[axis]) / 900), x: puck.x, y: puck.y });
      puck[axis] *= -WALL_BOUNCE;
    };
    if ((puck.x < r && puck.vx < 0) || (puck.x > w - r && puck.vx > 0)) bounce("vx");
    puck.x = clamp(puck.x, r, w - r);
    if (!this.inMouth()) {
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

  /** Keep the puck out of the rails. In the goal mouth it may go on through. */
  contain() {
    const { puck } = this;
    const { w, h, puck: r } = TABLE;
    puck.x = clamp(puck.x, r, w - r);
    if (!this.inMouth()) puck.y = clamp(puck.y, r, h - r);
  }

  inMouth() {
    return Math.abs(this.puck.x - TABLE.w / 2) < TABLE.goal / 2 - TABLE.puck * 0.35;
  }

  /** The puck gives way first; when a rail holds it, the mallet is stopped instead. */
  separate() {
    const { puck } = this;
    const touch = TABLE.puck + TABLE.mallet;
    const apart = (mallet) => {
      const dx = puck.x - mallet.x;
      const dy = puck.y - mallet.y;
      const gap = Math.hypot(dx, dy);
      return { gap, nx: gap > 0.001 ? dx / gap : 0, ny: gap > 0.001 ? dy / gap : mallet === this.mallets[0] ? -1 : 1 };
    };
    for (const mallet of this.mallets) {
      const { gap, nx, ny } = apart(mallet);
      if (gap >= touch) continue;
      puck.x += nx * (touch - gap);
      puck.y += ny * (touch - gap);
    }
    this.contain();
    const railed = puck.x <= TABLE.puck || puck.x >= TABLE.w - TABLE.puck || puck.y <= TABLE.puck || puck.y >= TABLE.h - TABLE.puck;
    for (const mallet of this.mallets) {
      const { gap, nx, ny } = apart(mallet);
      if (gap >= touch - 1e-6) continue;
      [mallet.x, mallet.y] = this.home(this.mallets.indexOf(mallet), mallet.x - nx * (touch - gap), mallet.y - ny * (touch - gap));
      if (apart(mallet).gap < touch - 1e-6) {
        // The mallet is held by its own edge, so the puck has a free way along the rail.
        const dx = puck.x - mallet.x;
        puck.y = mallet.y + (ny >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, touch * touch - dx * dx));
      }
      mallet.blocked = railed;
      // Squeezed, the puck slips out sideways.
      const alongX = Math.abs(nx) < Math.abs(ny);
      const axis = alongX ? "vx" : "vy";
      const out = (alongX ? nx : ny) >= 0 ? 1 : -1;
      if (puck[axis] * out < SQUEEZE) puck[axis] = out * SQUEEZE;
    }
  }

  /**
   * Nobody may stop play. A puck held still goes to the other side; one lying
   * out of reach drifts to whoever is owed it.
   */
  unstick(dt) {
    const { puck, anchor } = this;
    if (Math.hypot(puck.x - anchor.x, puck.y - anchor.y) > 12) {
      this.anchor = { x: puck.x, y: puck.y };
      this.held = 0;
    } else if (this.serveTimer === 0) this.held += dt;
    // Sliding from side to side without moving up or down is dead play too.
    const slow = Math.abs(puck.vy) < 25;
    this.stall = slow && this.serveTimer === 0 ? this.stall + dt : 0;

    const touching = this.mallets.findIndex((mallet) => Math.hypot(puck.x - mallet.x, puck.y - mallet.y) < TABLE.puck + TABLE.mallet + 3);
    if (touching !== -1 && this.held >= HOLD_LIMIT) {
      Object.assign(puck, { x: TABLE.w / 2, y: TABLE.h / 2 + (touching === 0 ? -70 : 70), vx: 0, vy: 0 });
      this.rally = 0;
      this.lastHit = null;
      this.settle();
      this.events.push({ type: "pinned", side: touching });
    } else if (Math.max(this.stall, this.held) >= STALL_LIMIT) {
      puck.vy = puck.y >= TABLE.h / 2 ? 120 : -120;
      if (this.lastHit !== null) puck.vy = this.lastHit === 0 ? -160 : 160;
      puck.vx = (TABLE.w / 2 - puck.x) * 0.8;
      this.settle();
      this.events.push({ type: "nudge" });
    }
  }

  settle() {
    this.stall = 0;
    this.held = 0;
    this.anchor = { x: this.puck.x, y: this.puck.y };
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
