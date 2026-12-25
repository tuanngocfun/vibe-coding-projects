/**
 * Signwright: the signs in the workshop are its rules. A thing's name followed
 * directly by one or more verbs, read left to right or top to bottom, is wired
 * up and true: CRATE ROLLS. Push the signs apart and it stops being true.
 */
export const THINGS = Object.freeze(["tinker", "crate", "wall", "bulb", "puddle", "fuse", "cat"]);
export const VERBS = Object.freeze(["walks", "rolls", "blocks", "shines", "shorts", "swaps"]);
export const DIRS = Object.freeze({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] });

const isThingSign = (piece) => piece.sign && THINGS.includes(piece.name);
const isVerbSign = (piece) => piece.sign && VERBS.includes(piece.name);

/** Rows of characters plus a legend: lower case is an object, upper case a sign. */
export function parseLevel(level) {
  const pieces = [];
  level.rows.forEach((row, y) => [...row].forEach((char, x) => {
    const name = level.legend[char];
    if (!name) return;
    pieces.push({ id: pieces.length, name: name.toLowerCase(), sign: name === name.toUpperCase(), x, y });
  }));
  return { w: Math.max(...level.rows.map((row) => row.length)), h: level.rows.length, pieces };
}

export class SignwrightEngine {
  constructor(level) {
    this.load(level);
  }

  load(level) {
    const { w, h, pieces } = parseLevel(level);
    this.level = level;
    this.w = w;
    this.h = h;
    this.pieces = pieces;
    this.moves = 0;
    this.history = [];
    this.won = false;
    this.readSigns();
  }

  at(x, y) {
    return this.pieces.filter((piece) => piece.x === x && piece.y === y);
  }

  /** Work out what is true right now, and which signs are lit. */
  readSigns() {
    this.rules = new Map(THINGS.map((name) => [name, new Set()]));
    this.lit = new Set();
    const signs = new Map();
    for (const piece of this.pieces) if (piece.sign) signs.set(`${piece.x},${piece.y}`, piece);
    for (const piece of signs.values()) {
      if (!isThingSign(piece)) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        for (let step = 1; ; step += 1) {
          const next = signs.get(`${piece.x + dx * step},${piece.y + dy * step}`);
          if (!next || !isVerbSign(next)) break;
          this.rules.get(piece.name).add(next.name);
          this.lit.add(piece.id);
          this.lit.add(next.id);
        }
      }
    }
  }

  /** Signs can always be pushed; objects do whatever their sign says. */
  does(piece, verb) {
    if (piece.sign) return verb === "rolls";
    return this.rules.get(piece.name).has(verb);
  }

  walkers() {
    return this.pieces.filter((piece) => this.does(piece, "walks"));
  }

  move(direction) {
    const dir = DIRS[direction];
    if (!dir || this.won) return { moved: false, events: [] };
    const before = this.snapshot();
    const lit = [...this.lit].sort().join();
    const [dx, dy] = dir;
    // Front walkers first, so a row of them moves together.
    const walkers = this.walkers().sort((a, b) => (b.x - a.x) * dx + (b.y - a.y) * dy);
    const shifted = new Set();
    for (const walker of walkers) {
      if (shifted.has(walker.id)) continue;
      const line = this.pushLine(walker, dx, dy);
      for (const piece of line ?? []) {
        if (shifted.has(piece.id)) continue;
        shifted.add(piece.id);
        piece.x += dx;
        piece.y += dy;
      }
    }
    if (shifted.size === 0) return { moved: false, events: [{ type: "blocked", dir: direction }] };

    this.history.push(before);
    this.moves += 1;
    const events = [{ type: "step", pushed: shifted.size > walkers.length }];
    this.readSigns();
    if (this.swap()) events.push({ type: "swap" });
    const shorted = this.short();
    if (shorted.length) events.push({ type: "short", at: shorted });
    if ([...this.lit].sort().join() !== lit) events.push({ type: "rewire" });
    if (this.isSolved()) {
      this.won = true;
      events.push({ type: "win" });
    }
    return { moved: true, events };
  }

  /** Everything that moves when `piece` steps, or null if the way is shut. */
  pushLine(piece, dx, dy) {
    const line = [piece];
    let { x, y } = piece;
    for (;;) {
      x += dx;
      y += dy;
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return null;
      const here = this.at(x, y);
      const rolling = here.filter((other) => this.does(other, "rolls"));
      if (here.some((other) => this.does(other, "blocks") && !this.does(other, "rolls"))) return null;
      if (rolling.length === 0) return line;
      line.push(...rolling);
    }
  }

  /** SWAPS: when a walker steps onto the thing, the two trade kinds everywhere, themselves included. */
  swap() {
    for (const walker of this.walkers()) {
      const other = this.at(walker.x, walker.y).find((piece) => piece !== walker && !piece.sign && piece.name !== walker.name && this.does(piece, "swaps"));
      if (!other) continue;
      const [a, b] = [walker.name, other.name];
      for (const piece of this.pieces) {
        if (piece.sign) continue;
        if (piece.name === a) piece.name = b;
        else if (piece.name === b) piece.name = a;
      }
      return true;
    }
    return false;
  }

  /** SHORTS: the thing and one object that touches it both burn out. */
  short() {
    const gone = new Set();
    const spots = [];
    for (const piece of this.pieces) {
      if (gone.has(piece) || !this.does(piece, "shorts")) continue;
      const other = this.at(piece.x, piece.y).find((item) => item !== piece && !gone.has(item));
      if (!other) continue;
      gone.add(piece);
      gone.add(other);
      spots.push({ x: piece.x, y: piece.y });
    }
    if (gone.size) {
      this.pieces = this.pieces.filter((piece) => !gone.has(piece));
      this.readSigns();
    }
    return spots;
  }

  isSolved() {
    return this.walkers().some((walker) => this.does(walker, "shines") ||
      this.at(walker.x, walker.y).some((piece) => this.does(piece, "shines")));
  }

  snapshot() {
    return this.pieces.map((piece) => ({ ...piece }));
  }

  undo() {
    if (this.history.length === 0) return false;
    this.pieces = this.history.pop();
    this.moves -= 1;
    this.won = false;
    this.readSigns();
    return true;
  }

  restart() {
    this.load(this.level);
  }

  get stuck() {
    return !this.won && this.walkers().length === 0;
  }

  key() {
    return this.pieces.map((piece) => `${piece.sign ? "#" : ""}${piece.name}${piece.x},${piece.y}`).sort().join("|");
  }
}

/** Breadth-first search for a shortest solution. Used by the tests to prove every level. */
export function solve(level, { from = null, limit = 200000 } = {}) {
  const engine = new SignwrightEngine(level);
  if (from) {
    engine.pieces = from.map((piece) => ({ ...piece }));
    engine.readSigns();
  }
  const start = engine.snapshot();
  const seen = new Set([engine.key()]);
  let frontier = [{ pieces: start, path: [] }];
  let visited = 0;
  while (frontier.length) {
    const next = [];
    for (const node of frontier) {
      for (const direction of Object.keys(DIRS)) {
        engine.pieces = node.pieces.map((piece) => ({ ...piece }));
        engine.won = false;
        engine.history.length = 0;
        engine.readSigns();
        if (!engine.move(direction).moved) continue;
        if (engine.won) return [...node.path, direction];
        const key = engine.key();
        if (seen.has(key)) continue;
        seen.add(key);
        if ((visited += 1) > limit) return null;
        next.push({ pieces: engine.snapshot(), path: [...node.path, direction] });
      }
    }
    frontier = next;
  }
  return null;
}
