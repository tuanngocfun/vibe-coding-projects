/**
 * Tidewall: run the top of a crumbling sea wall while the tide comes in behind.
 * Pure rules, no DOM. Distances are metres along the wall, `s`.
 */
export const LANE_WIDTH = 2;
export const TURN_WINDOW = 11;
export const JUMP_TIME = 0.72;
export const SLIDE_TIME = 0.62;
export const JUMP_HEIGHT = 1.9;
const START_SPEED = 12;
const TOP_SPEED = 27;
const MAX_STEP = 1 / 120;
const LANES = [-1, 0, 1];
const TIDE_PER_STUMBLE = 0.55;
const TIDE_EBB = 0.055;
const FLOAT_SCORE = 10;
const BUFFER_TIME = 0.16;

/** What each obstacle asks for, besides changing lane. */
export const OBSTACLES = Object.freeze({
  crate: { clear: "jump" },
  net: { clear: "slide" },
  winch: { clear: null },
  gap: { clear: "jump" }
});

export class TidewallEngine {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.restart();
  }

  restart() {
    this.status = "running";
    this.cause = null;
    this.s = 0;
    this.speed = START_SPEED;
    this.lane = 0;
    this.x = 0;
    this.y = 0;
    this.jumpTimer = 0;
    this.slideTimer = 0;
    this.buffered = null;
    this.tide = 0.35;
    this.floats = 0;
    this.score = 0;
    this.shield = false;
    this.graceTimer = 0;
    this.magnet = 0;
    this.items = [];
    this.corners = [];
    this.turned = 0;
    this.nextRow = 34;
    this.nextCorner = 130 + this.rng() * 50;
    this.lastLane = 0;
    this.events = [];
    this.extend();
  }

  drainEvents() {
    const events = this.events;
    this.events = [];
    return events;
  }

  pick(list) {
    return list[Math.min(list.length - 1, Math.floor(this.rng() * list.length))];
  }

  /** Lay wall ahead. Every row leaves at least one lane that can be run, jumped or slid. */
  extend() {
    while (this.nextRow < this.s + 130) {
      const s = this.nextRow;
      const pace = this.speedAt(s);
      if (s > this.nextCorner - 16) {
        this.corners.push({ s: this.nextCorner, dir: this.rng() < 0.5 ? -1 : 1, taken: false });
        this.nextRow = this.nextCorner + pace * 1.05;
        this.nextCorner += 110 + this.rng() * 90;
        continue;
      }
      this.addRow(s);
      this.nextRow += pace * (1.0 + this.rng() * 0.45) + 3;
    }
    this.items = this.items.filter((item) => item.s > this.s - 8);
    this.corners = this.corners.filter((corner) => corner.s > this.s - 60 || !corner.taken);
  }

  addRow(s) {
    const hard = Math.min(1, s / 1400);
    const roll = this.rng();
    const add = (type, lane, extra) => this.items.push({ type, lane, s, ...extra });
    if (s > 60 && roll < 0.12 + hard * 0.1) {
      for (const lane of LANES) add("gap", lane);
      this.addFloats(s - 4, 0, 5, 1);
      return;
    }
    // One lane is always kept passable; the others get worse with distance.
    const safe = this.pick(LANES.filter((lane) => Math.abs(lane - this.lastLane) <= 1));
    this.lastLane = safe;
    let busy = 0;
    for (const lane of LANES) {
      if (lane === safe) continue;
      if (this.rng() < 0.5 + hard * 0.4) {
        add(this.pick(hard > 0.15 ? ["winch", "winch", "crate", "net"] : ["winch", "crate", "crate", "net"]), lane);
        busy += 1;
      }
    }
    if (busy === 2 && this.rng() < 0.25 + hard * 0.4) add(this.pick(["crate", "net"]), safe);
    else if (this.rng() < 0.07 && s > 80) add(this.rng() < 0.5 ? "buoy" : "whistle", safe, { pickup: true });
    else this.addFloats(s - 3, safe, 4, 0);
  }

  addFloats(s, lane, count, arc) {
    for (let i = 0; i < count; i += 1) {
      const height = arc ? Math.sin((Math.PI * (i + 0.5)) / count) * 1.5 : 0;
      this.items.push({ type: "float", lane, s: s + i * 2, height, pickup: true });
    }
  }

  speedAt(s) {
    return Math.min(TOP_SPEED, START_SPEED + s / 115);
  }

  cornerAhead() {
    const corner = this.corners.find((item) => !item.taken);
    return corner && corner.s - this.s <= TURN_WINDOW ? corner : null;
  }

  /** Left and right turn at a corner and change lane anywhere else. */
  steer(dir) {
    if (this.status !== "running") return false;
    const corner = this.cornerAhead();
    if (corner) {
      if (corner.dir !== dir || corner.ready) return false;
      corner.ready = true;
      this.events.push({ type: "turn", dir });
      return true;
    }
    if (Math.abs(this.lane + dir) > 1) return false;
    this.lane += dir;
    this.events.push({ type: "step", dir });
    return true;
  }

  jump() {
    if (this.status !== "running") return false;
    if (this.jumpTimer > 0) {
      this.buffered = { action: "jump", timer: BUFFER_TIME };
      return false;
    }
    this.slideTimer = 0;
    this.jumpTimer = JUMP_TIME;
    this.events.push({ type: "jump" });
    return true;
  }

  slide() {
    if (this.status !== "running") return false;
    // The newest order wins, over a jump still waiting to land as well.
    this.buffered = null;
    this.jumpTimer = 0;
    this.y = 0;
    this.slideTimer = SLIDE_TIME;
    this.events.push({ type: "slide" });
    return true;
  }

  update(dt) {
    let left = Math.min(0.25, Math.max(0, Number(dt) || 0));
    while (left > 0 && this.status === "running") {
      const step = Math.min(MAX_STEP, left);
      left -= step;
      this.step(step);
    }
  }

  step(dt) {
    this.speed = this.speedAt(this.s);
    const before = this.s;
    this.s += this.speed * dt;
    this.graceTimer = Math.max(0, this.graceTimer - dt);
    this.tide = Math.max(0, this.tide - TIDE_EBB * dt);
    this.magnet = Math.max(0, this.magnet - dt);

    if (this.jumpTimer > 0) {
      this.jumpTimer = Math.max(0, this.jumpTimer - dt);
      const t = 1 - this.jumpTimer / JUMP_TIME;
      this.y = 4 * JUMP_HEIGHT * t * (1 - t);
      if (this.jumpTimer === 0) this.events.push({ type: "land" });
    } else {
      this.y = 0;
    }
    this.slideTimer = Math.max(0, this.slideTimer - dt);
    if (this.buffered) {
      this.buffered.timer -= dt;
      if (this.jumpTimer === 0) {
        this.buffered = null;
        this.jump();
      } else if (this.buffered.timer <= 0) this.buffered = null;
    }

    const targetX = this.lane * LANE_WIDTH;
    const slip = 15 * dt;
    this.x += Math.max(-slip, Math.min(slip, targetX - this.x));

    const corner = this.corners.find((item) => !item.taken);
    if (corner && this.s >= corner.s) {
      if (!corner.ready) return this.end("missed-turn");
      corner.taken = true;
      this.turned += 1;
      this.lane = 0;
      this.x = 0;
    }

    for (const item of this.items) {
      if (item.done) continue;
      if (item.pickup) this.reach(item);
      else if (item.s > before - 0.6 && item.s <= this.s + 0.5) this.meet(item);
      if (this.status !== "running") return undefined;
    }
    this.score = Math.floor(this.s) + this.floats * FLOAT_SCORE;
    this.extend();
    return undefined;
  }

  reach(item) {
    const pull = this.magnet > 0 && item.type === "float";
    const ds = Math.abs(item.s - this.s);
    if (ds > (pull ? 5 : 0.9)) return;
    if (!pull && (Math.abs(item.lane * LANE_WIDTH - this.x) > 1.1 || Math.abs((item.height ?? 0) - this.y) > 1.3)) return;
    item.done = true;
    if (item.type === "float") {
      this.floats += 1;
      this.events.push({ type: "float", total: this.floats });
    } else {
      if (item.type === "buoy") this.shield = true;
      else this.magnet = 8;
      this.events.push({ type: "pickup", item: item.type });
    }
  }

  meet(item) {
    if (Math.abs(item.lane * LANE_WIDTH - this.x) > 1.05) return;
    const { clear } = OBSTACLES[item.type];
    if (clear === "jump" && this.y > (item.type === "gap" ? 0.12 : 0.75)) return;
    if (clear === "slide" && this.slideTimer > 0) return;
    // A gap is judged at its middle, so the edges are forgiving.
    if (item.type === "gap" && Math.abs(item.s - this.s) > 0.3) return;
    if (this.graceTimer > 0 && item.type !== "gap") return;
    item.done = true;
    if (this.shield) {
      this.shield = false;
      this.graceTimer = 1.1;
      // A gap spans every lane, so one save covers all of it.
      if (item.type === "gap") for (const other of this.items) if (other.type === "gap" && other.s === item.s) other.done = true;
      this.events.push({ type: "saved" });
      return;
    }
    if (item.type === "gap") {
      this.end("fell");
      return;
    }
    this.tide += TIDE_PER_STUMBLE;
    this.graceTimer = 1.1;
    this.events.push({ type: "stumble", item: item.type });
    if (this.tide >= 1) this.end("tide");
  }

  end(cause) {
    this.status = "over";
    this.cause = cause;
    this.score = Math.floor(this.s) + this.floats * FLOAT_SCORE;
    this.events.push({ type: "over", cause });
  }
}

/** Reads the wall ahead and plays it. Drives the cabinet demo and the fairness test. */
export function runWall(engine) {
  const corner = engine.cornerAhead();
  if (corner) {
    if (!corner.ready) engine.steer(corner.dir);
    return;
  }
  const near = engine.speed * 0.95;
  const ahead = engine.items.filter((item) => !item.pickup && !item.done && item.s > engine.s && item.s < engine.s + near);
  if (ahead.length === 0) return;
  const s = Math.min(...ahead.map((item) => item.s));
  const row = new Map(ahead.filter((item) => item.s === s).map((item) => [item.lane, item.type]));
  const cost = (lane) => {
    const type = row.get(lane);
    const path = Math.abs(lane - engine.lane);
    return path + (type === "winch" ? 100 : type ? 3 : 0);
  };
  const best = LANES.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  if (best !== engine.lane) {
    engine.steer(Math.sign(best - engine.lane));
    return;
  }
  const type = row.get(engine.lane);
  const time = (s - engine.s) / engine.speed;
  if ((type === "crate" || type === "gap") && time < 0.36 && engine.jumpTimer === 0) engine.jump();
  if (type === "net" && time < 0.2 && engine.slideTimer === 0) engine.slide();
}
