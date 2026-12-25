/**
 * Quarter Turn: what looks joined is joined.
 *
 * The building is made of unit blocks seen from a fixed corner. Turning it a
 * quarter changes which walkways line up. A top face at (X, Y, Z) lands on the
 * screen at key a = X - Z, b = X + Z - 2Y; two tops whose keys differ by one
 * diagonal step share an edge on screen, so the lamplighter may cross, however
 * far apart they really are. Both tops must be in full view for that.
 */
export const DIRECTIONS = Object.freeze({ right: [1, 1], left: [-1, -1], down: [-1, 1], up: [1, -1] });
const STEP = Object.freeze({ right: [1, 0], left: [-1, 0], down: [0, 1], up: [0, -1] });

const id = (x, y, z) => `${x},${y},${z}`;

/** Where a cell sits after `turn` quarter turns of the building. */
export function turned(x, z, turn, size) {
  for (let i = 0; i < turn; i += 1) [x, z] = [size - 1 - z, x];
  return [x, z];
}

export class QuarterEngine {
  constructor(level) {
    this.load(level);
  }

  load(level) {
    this.level = level;
    this.size = level.size;
    this.fixed = new Map();
    for (const [x, y, z, w, h, d] of level.boxes) {
      for (let i = 0; i < w; i += 1) for (let j = 0; j < h; j += 1) for (let k = 0; k < d; k += 1) {
        this.fixed.set(id(x + i, y + j, z + k), { x: x + i, y: y + j, z: z + k, lift: -1 });
      }
    }
    this.lifts = (level.lifts ?? []).map(([x, z, low, high]) => ({ x, z, low, high }));
    this.lamps = level.lamps.map((cell) => id(...cell));
    this.door = id(...level.door);
    this.turn = level.turn ?? 0;
    this.raised = 0;
    this.lit = 0;
    this.at = id(...level.start);
    this.turns = 0;
    this.history = [];
    this.rebuild();
    this.arrive();
  }

  /** Blocks in place now, and the visible tops of the current view by screen key. */
  rebuild() {
    this.blocks = new Map(this.fixed);
    this.lifts.forEach((lift, i) => {
      const y = this.raised & (1 << i) ? lift.high : lift.low;
      this.blocks.set(id(lift.x, y, lift.z), { x: lift.x, y, z: lift.z, lift: i });
    });
    // Which surface shows in each half of each screen diamond; null means a wall.
    const halves = new Map();
    this.halves = halves;
    const cover = (key, depth, owner) => {
      const seen = halves.get(key);
      if (!seen || seen.depth < depth) halves.set(key, { depth, owner });
    };
    this.keys = new Map();
    for (const [name, { x, y, z }] of this.blocks) {
      const [X, Z] = turned(x, z, this.turn, this.size);
      const a = X - Z;
      const b = X + Z - 2 * y;
      const depth = X + y + Z;
      this.keys.set(name, [a, b]);
      cover(`L${a},${b}`, depth, name);
      cover(`R${a},${b}`, depth, name);
      // The two side faces hide the halves of whatever tops lie behind them.
      for (const key of [`R${a - 1},${b + 1}`, `L${a},${b + 2}`, `L${a + 1},${b + 1}`, `R${a},${b + 2}`]) cover(key, depth, null);
    }
    this.visible = new Map();
    for (const [name, [a, b]] of this.keys) {
      const key = `${a},${b}`;
      if (halves.get(`L${key}`).owner === name && halves.get(`R${key}`).owner === name && this.isTop(name)) this.visible.set(key, name);
    }
  }

  isTop(name) {
    const block = this.blocks.get(name);
    return Boolean(block) && !this.blocks.has(id(block.x, block.y + 1, block.z));
  }

  /** The top one step away on screen, or null. What you see wins over what is there. */
  next(from, direction) {
    const [a, b] = this.keys.get(from);
    const [da, db] = DIRECTIONS[direction];
    if (this.visible.get(`${a},${b}`) === from) {
      const seen = this.visible.get(`${a + da},${b + db}`);
      if (seen) return seen;
    }
    // Out of sight, only real neighbours count.
    const { x, y, z } = this.blocks.get(from);
    let [dx, dz] = STEP[direction];
    for (let i = 0; i < this.turn; i += 1) [dx, dz] = [dz, -dx];
    const real = id(x + dx, y, z + dz);
    return this.isTop(real) ? real : null;
  }

  /** True when a crossing only exists because of the view. */
  isIllusion(from, to) {
    const p = this.blocks.get(from);
    const q = this.blocks.get(to);
    return p.y !== q.y || Math.abs(p.x - q.x) + Math.abs(p.z - q.z) !== 1;
  }

  get player() {
    return this.blocks.get(this.at);
  }

  get won() {
    return this.at === this.door && this.lit === (1 << this.lamps.length) - 1;
  }

  get onLift() {
    return this.player.lift;
  }

  snapshot() {
    return { turn: this.turn, raised: this.raised, lit: this.lit, at: this.at, turns: this.turns };
  }

  restore(state) {
    const same = state.turn === this.turn && state.raised === this.raised;
    Object.assign(this, state);
    if (!same || !this.blocks.has(this.at)) this.rebuild();
  }

  key() {
    return `${this.turn}|${this.raised}|${this.lit}|${this.at}`;
  }

  arrive() {
    const lamp = this.lamps.indexOf(this.at);
    if (lamp === -1 || this.lit & (1 << lamp)) return false;
    this.lit |= 1 << lamp;
    return true;
  }

  walk(direction) {
    const to = this.won ? null : this.next(this.at, direction);
    if (!to) return { moved: false, events: [{ type: "blocked" }] };
    this.history.push(this.snapshot());
    const illusion = this.isIllusion(this.at, to);
    this.at = to;
    const events = [{ type: "step", illusion }];
    if (this.arrive()) events.push({ type: "lamp", at: to, last: this.lit === (1 << this.lamps.length) - 1 });
    if (this.won) events.push({ type: "win" });
    return { moved: true, events };
  }

  /** Turn the whole building a quarter; +1 is clockwise seen from above. */
  rotate(by) {
    if (this.won) return { moved: false, events: [] };
    this.history.push(this.snapshot());
    this.turn = (this.turn + by + 4) % 4;
    this.turns += 1;
    this.rebuild();
    return { moved: true, events: [{ type: "turn", by }] };
  }

  /** Ride the brass block underfoot to its other stop. */
  ride() {
    const lift = this.onLift;
    if (this.won || lift === -1) return { moved: false, events: [{ type: "blocked" }] };
    this.history.push(this.snapshot());
    this.raised ^= 1 << lift;
    const { x, z, low, high } = this.lifts[lift];
    this.at = id(x, this.raised & (1 << lift) ? high : low, z);
    this.rebuild();
    return { moved: true, events: [{ type: "ride", lift }] };
  }

  act(action) {
    if (action === "cw") return this.rotate(1);
    if (action === "ccw") return this.rotate(-1);
    return action === "ride" ? this.ride() : this.walk(action);
  }

  undo() {
    const last = this.history.pop();
    if (last) this.restore(last);
    return Boolean(last);
  }

  /** Every top the lamplighter can reach without turning, with the way there. */
  reach() {
    const paths = new Map([[this.at, []]]);
    for (const [from, path] of paths) {
      for (const direction of Object.keys(DIRECTIONS)) {
        const to = this.next(from, direction);
        if (to && !paths.has(to)) paths.set(to, [...path, direction]);
      }
    }
    return paths;
  }
}

/**
 * A list of actions that finishes a level, or null: the shortest one, or the one
 * with the fewest turns. Used by the tests and the cabinet demo.
 */
export function solve(level, { illusions = true, fewestTurns = false, limit = 60000 } = {}) {
  const engine = new QuarterEngine(level);
  const seen = new Set();
  let queue = [{ state: engine.snapshot(), parent: null, action: null }];
  // Each round holds every state that needs the same number of turns.
  let later = [];
  let budget = limit;
  while (queue.length && budget > 0) {
    for (let i = 0; i < queue.length && budget > 0; i += 1) {
      const node = queue[i];
      engine.restore(node.state);
      if (seen.has(engine.key())) continue;
      seen.add(engine.key());
      budget -= 1;
      if (engine.won) {
        const path = [];
        for (let at = node; at.parent; at = at.parent) path.push(at.action);
        return path.reverse();
      }
      for (const action of ["up", "down", "left", "right", "ride", "cw", "ccw"]) {
        engine.restore(node.state);
        const { moved, events } = engine.act(action);
        engine.history.length = 0;
        if (!moved || (!illusions && events[0].illusion) || seen.has(engine.key())) continue;
        (fewestTurns && events[0].type === "turn" ? later : queue).push({ state: engine.snapshot(), parent: node, action });
      }
    }
    [queue, later] = [later, []];
  }
  return null;
}
