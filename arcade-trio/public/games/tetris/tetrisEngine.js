/**
 * Pure deterministic Tetris engine (zero DOM dependencies).
 * Implements standard 10x20 grid, 7-bag randomizer, full SRS rotation
 * with JLSTZ and I wall-kick tables, ghost piece, hold, next-3 queue,
 * soft/hard drop scoring, line clear scoring, combos, back-to-back bonus,
 * level speed curve, lock delay, Marathon and 40-line Sprint modes,
 * pause/resume, game over detection, and deterministic tick(dtMs).
 */

export const BOARD_WIDTH = 10;
export const BOARD_HEIGHT = 20;
const BUFFER_HEIGHT = 4;

export const PIECE_TYPES = Object.freeze(["I", "O", "T", "S", "Z", "J", "L"]);

/** Time a grounded piece stays adjustable before it locks. */
export const LOCK_DELAY_MS = 500;
/** Moves or rotations that may restart the lock timer before it runs out for good. */
export const MAX_LOCK_RESETS = 15;
export const SPRINT_GOAL_LINES = 40;
export const GAME_MODES = Object.freeze(["marathon", "sprint"]);

export const LINE_CLEAR_SCORES = Object.freeze([0, 100, 300, 500, 800]);

export const PIECE_COLORS = Object.freeze({
  I: Object.freeze({ base: "#22d3ee", light: "#cffafe", dark: "#0891b2", glow: "rgba(34, 211, 238, 0.55)" }),
  O: Object.freeze({ base: "#facc15", light: "#fef9c3", dark: "#ca8a04", glow: "rgba(250, 204, 21, 0.5)" }),
  T: Object.freeze({ base: "#c084fc", light: "#f3e8ff", dark: "#9333ea", glow: "rgba(192, 132, 252, 0.55)" }),
  S: Object.freeze({ base: "#34d399", light: "#d1fae5", dark: "#059669", glow: "rgba(52, 211, 153, 0.5)" }),
  Z: Object.freeze({ base: "#fb7185", light: "#ffe4e6", dark: "#e11d48", glow: "rgba(251, 113, 133, 0.5)" }),
  J: Object.freeze({ base: "#60a5fa", light: "#dbeafe", dark: "#2563eb", glow: "rgba(96, 165, 250, 0.5)" }),
  L: Object.freeze({ base: "#fb923c", light: "#ffedd5", dark: "#ea580c", glow: "rgba(251, 146, 60, 0.5)" })
});

// Rotation states: 0 = spawn, 1 = R (CW), 2 = 180, 3 = L (CCW)
export const PIECES = Object.freeze({
  I: Object.freeze({
    spawnX: 3,
    spawnY: -1,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([1, 1, 1, 1]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 1, 0]),
        Object.freeze([0, 0, 1, 0]),
        Object.freeze([0, 0, 1, 0]),
        Object.freeze([0, 0, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([1, 1, 1, 1]),
        Object.freeze([0, 0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0, 0]),
        Object.freeze([0, 1, 0, 0]),
        Object.freeze([0, 1, 0, 0]),
        Object.freeze([0, 1, 0, 0])
      ])
    ])
  }),
  O: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 1, 1, 0]),
        Object.freeze([0, 0, 0, 0]),
        Object.freeze([0, 0, 0, 0])
      ])
    ])
  }),
  T: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([1, 1, 1]),
        Object.freeze([0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 1]),
        Object.freeze([0, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0]),
        Object.freeze([1, 1, 1]),
        Object.freeze([0, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 1, 0])
      ])
    ])
  }),
  S: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([0, 1, 1]),
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 1]),
        Object.freeze([0, 0, 1])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0]),
        Object.freeze([0, 1, 1]),
        Object.freeze([1, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([1, 0, 0]),
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 1, 0])
      ])
    ])
  }),
  Z: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 1, 1]),
        Object.freeze([0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 1]),
        Object.freeze([0, 1, 1]),
        Object.freeze([0, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0]),
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 1, 1])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([1, 1, 0]),
        Object.freeze([1, 0, 0])
      ])
    ])
  }),
  J: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([1, 0, 0]),
        Object.freeze([1, 1, 1]),
        Object.freeze([0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 1]),
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0]),
        Object.freeze([1, 1, 1]),
        Object.freeze([0, 0, 1])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 0]),
        Object.freeze([1, 1, 0])
      ])
    ])
  }),
  L: Object.freeze({
    spawnX: 3,
    spawnY: 0,
    rotations: Object.freeze([
      Object.freeze([
        Object.freeze([0, 0, 1]),
        Object.freeze([1, 1, 1]),
        Object.freeze([0, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 1])
      ]),
      Object.freeze([
        Object.freeze([0, 0, 0]),
        Object.freeze([1, 1, 1]),
        Object.freeze([1, 0, 0])
      ]),
      Object.freeze([
        Object.freeze([1, 1, 0]),
        Object.freeze([0, 1, 0]),
        Object.freeze([0, 1, 0])
      ])
    ])
  })
});

/**
 * Standard SRS wall-kick offset tables in screen coordinates (+x right, +y down).
 * Converted from Tetris Guideline math coords (+y up) by negating dy.
 */
export const WALL_KICKS_JLSTZ = Object.freeze({
  "0>1": Object.freeze([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]),
  "1>0": Object.freeze([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]),
  "1>2": Object.freeze([[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]]),
  "2>1": Object.freeze([[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]]),
  "2>3": Object.freeze([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]]),
  "3>2": Object.freeze([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]),
  "3>0": Object.freeze([[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]]),
  "0>3": Object.freeze([[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]])
});

export const WALL_KICKS_I = Object.freeze({
  "0>1": Object.freeze([[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]]),
  "1>0": Object.freeze([[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]]),
  "1>2": Object.freeze([[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]]),
  "2>1": Object.freeze([[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]]),
  "2>3": Object.freeze([[0, 0], [2, 0], [-1, 0], [2, -1], [-1, 2]]),
  "3>2": Object.freeze([[0, 0], [-2, 0], [1, 0], [-2, 1], [1, -2]]),
  "3>0": Object.freeze([[0, 0], [1, 0], [-2, 0], [1, 2], [-2, -1]]),
  "0>3": Object.freeze([[0, 0], [-1, 0], [2, 0], [-1, -2], [2, 1]])
});

export function getDropIntervalMs(level) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.max(55, Math.round(800 * Math.pow(0.86, lv - 1)));
}

export function createEmptyBoard() {
  return Array.from({ length: BOARD_HEIGHT }, () => Array(BOARD_WIDTH).fill(null));
}

export function getPieceCells(type, rotation, x, y) {
  const spec = PIECES[type];
  if (!spec) return [];
  const rot = ((rotation % 4) + 4) % 4;
  const matrix = spec.rotations[rot];
  const cells = [];
  for (let row = 0; row < matrix.length; row += 1) {
    for (let col = 0; col < matrix[row].length; col += 1) {
      if (matrix[row][col]) {
        cells.push({ x: x + col, y: y + row });
      }
    }
  }
  return cells;
}

export class TetrisEngine {
  constructor({ rng = Math.random, mode = "marathon" } = {}) {
    this.rng = typeof rng === "function" ? rng : Math.random;
    this.mode = GAME_MODES.includes(mode) ? mode : "marathon";
    this.restart();
  }

  restart({ mode = this.mode } = {}) {
    this.mode = GAME_MODES.includes(mode) ? mode : this.mode;
    this.board = createEmptyBoard();
    this.bag = [];
    this.queue = [];
    this.holdType = null;
    this.canHold = true;
    this.current = null;
    this.score = 0;
    this.lines = 0;
    this.level = 1;
    this.combo = -1; // -1 = no active streak; 0 = 1st clear; >=1 = consecutive clears
    this.paused = false;
    this.gameOver = false;
    this.completed = false;
    this.backToBack = false; // true after a Tetris until a smaller clear breaks it
    this.elapsedMs = 0;
    this.dropTimer = 0;
    this.resetLockState();
    this.lastClearedRows = [];
    this.refillQueue();
    this.spawnNext();
    return this.getState();
  }

  drawFromBag() {
    if (this.bag.length === 0) {
      const nextBag = PIECE_TYPES.slice();
      for (let i = nextBag.length - 1; i > 0; i -= 1) {
        const raw = Number(this.rng());
        const u = Number.isFinite(raw) ? Math.min(0.9999999999, Math.max(0, raw)) : 0;
        const j = Math.floor(u * (i + 1));
        const tmp = nextBag[i];
        nextBag[i] = nextBag[j];
        nextBag[j] = tmp;
      }
      this.bag = nextBag;
    }
    return this.bag.pop();
  }

  refillQueue() {
    while (this.queue.length < 4) {
      this.queue.push(this.drawFromBag());
    }
  }

  spawnPiece(type) {
    const spec = PIECES[type];
    const piece = {
      type,
      x: spec.spawnX,
      y: spec.spawnY,
      rotation: 0
    };
    const matrix = spec.rotations[0];
    if (!this.isValidPosition(matrix, piece.x, piece.y)) {
      this.current = piece;
      this.gameOver = true;
      return false;
    }
    this.current = piece;
    this.dropTimer = 0;
    this.resetLockState();
    return true;
  }

  spawnNext() {
    this.refillQueue();
    const nextType = this.queue.shift();
    this.refillQueue();
    return this.spawnPiece(nextType);
  }

  isValidPosition(matrix, x, y) {
    for (let row = 0; row < matrix.length; row += 1) {
      for (let col = 0; col < matrix[row].length; col += 1) {
        if (!matrix[row][col]) continue;
        const nx = x + col;
        const ny = y + row;
        if (nx < 0 || nx >= BOARD_WIDTH) return false;
        if (ny >= BOARD_HEIGHT) return false;
        if (ny < -BUFFER_HEIGHT) return false;
        if (ny >= 0 && this.board[ny][nx] !== null) return false;
      }
    }
    return true;
  }

  resetLockState() {
    this.lockTimer = 0;
    this.lockResets = 0;
    this.lowestY = this.current ? this.current.y : -Infinity;
  }

  isGrounded() {
    if (!this.current) return false;
    const matrix = PIECES[this.current.type].rotations[this.current.rotation];
    return !this.isValidPosition(matrix, this.current.x, this.current.y + 1);
  }

  /** Reaching a new lowest row earns a fresh lock window; shuffling in place does not. */
  noteDescent() {
    if (this.current && this.current.y > this.lowestY) this.resetLockState();
  }

  /** A player adjustment restarts a running lock timer, up to MAX_LOCK_RESETS times. */
  noteAdjustment() {
    this.noteDescent();
    if (this.lockTimer > 0 && this.lockResets < MAX_LOCK_RESETS) {
      this.lockTimer = 0;
      this.lockResets += 1;
    }
  }

  canAct() {
    return !this.paused && !this.gameOver && this.current !== null;
  }

  getDropInterval() {
    return getDropIntervalMs(this.level);
  }

  getGhostY() {
    if (!this.current) return null;
    const matrix = PIECES[this.current.type].rotations[this.current.rotation];
    let gy = this.current.y;
    while (this.isValidPosition(matrix, this.current.x, gy + 1)) {
      gy += 1;
    }
    return gy;
  }

  move(dx, dy) {
    if (!this.canAct()) return false;
    const matrix = PIECES[this.current.type].rotations[this.current.rotation];
    const nx = this.current.x + dx;
    const ny = this.current.y + dy;
    if (!this.isValidPosition(matrix, nx, ny)) return false;
    this.current.x = nx;
    this.current.y = ny;
    if (dx !== 0) this.noteAdjustment();
    else this.noteDescent();
    return true;
  }

  moveLeft() {
    return this.move(-1, 0);
  }

  moveRight() {
    return this.move(1, 0);
  }

  softDrop() {
    if (!this.canAct()) return false;
    if (this.move(0, 1)) {
      this.score += 1;
      this.dropTimer = 0;
      return true;
    }
    return false;
  }

  rotate(dir) {
    if (!this.canAct()) return false;
    const step = dir >= 0 ? 1 : -1;
    const { type, rotation, x, y } = this.current;
    const nextRotation = (rotation + step + 4) % 4;
    if (type === "O") {
      this.current.rotation = nextRotation;
      return true;
    }
    const matrix = PIECES[type].rotations[nextRotation];
    const key = `${rotation}>${nextRotation}`;
    const kicks = type === "I" ? WALL_KICKS_I[key] : WALL_KICKS_JLSTZ[key];
    for (let i = 0; i < kicks.length; i += 1) {
      const [kx, ky] = kicks[i];
      if (this.isValidPosition(matrix, x + kx, y + ky)) {
        this.current.x = x + kx;
        this.current.y = y + ky;
        this.current.rotation = nextRotation;
        this.noteAdjustment();
        return true;
      }
    }
    return false;
  }

  rotateCW() {
    return this.rotate(1);
  }

  rotateCCW() {
    return this.rotate(-1);
  }

  hold() {
    if (!this.canAct() || !this.canHold) return false;
    const currentType = this.current.type;
    this.canHold = false;
    this.dropTimer = 0;
    if (this.holdType === null) {
      this.holdType = currentType;
      this.spawnNext();
    } else {
      const swapType = this.holdType;
      this.holdType = currentType;
      this.spawnPiece(swapType);
    }
    return true;
  }

  lockCurrentPiece() {
    const events = [];
    if (!this.current) {
      return { locked: false, cleared: 0, rows: [], scoreDelta: 0, gameOver: this.gameOver, events };
    }

    const { type, x, y, rotation } = this.current;
    const cells = getPieceCells(type, rotation, x, y);
    let lockedAboveBoard = false;

    for (let i = 0; i < cells.length; i += 1) {
      const c = cells[i];
      if (c.y < 0) {
        lockedAboveBoard = true;
      } else if (c.y < BOARD_HEIGHT && c.x >= 0 && c.x < BOARD_WIDTH) {
        this.board[c.y][c.x] = type;
      }
    }

    events.push({ type: "lock", pieceType: type, cells });

    // Check for completed lines
    const clearedRows = [];
    for (let r = 0; r < BOARD_HEIGHT; r += 1) {
      let full = true;
      for (let c = 0; c < BOARD_WIDTH; c += 1) {
        if (this.board[r][c] === null) {
          full = false;
          break;
        }
      }
      if (full) clearedRows.push(r);
    }

    let scoreDelta = 0;
    if (clearedRows.length > 0) {
      const count = clearedRows.length;
      const clearLevel = this.level;
      const isBackToBack = count === 4 && this.backToBack;
      this.backToBack = count === 4;
      const basePoints = (LINE_CLEAR_SCORES[count] || 0) * clearLevel * (isBackToBack ? 1.5 : 1);
      const clearedCells = clearedRows.map((r) => this.board[r].slice());
      this.combo += 1;
      const comboBonus = this.combo > 0 ? 50 * this.combo * clearLevel : 0;
      scoreDelta = basePoints + comboBonus;
      this.score += scoreDelta;

      // Remove cleared rows and prepend fresh empty rows
      const clearedSet = new Set(clearedRows);
      const remaining = [];
      for (let r = 0; r < BOARD_HEIGHT; r += 1) {
        if (!clearedSet.has(r)) remaining.push(this.board[r]);
      }
      while (remaining.length < BOARD_HEIGHT) {
        remaining.unshift(Array(BOARD_WIDTH).fill(null));
      }
      this.board = remaining;

      this.lines += count;
      // Sprint measures placement speed, so gravity stays constant.
      if (this.mode === "marathon") this.level = 1 + Math.floor(this.lines / 10);
      this.lastClearedRows = clearedRows.slice();

      events.push({
        type: count === 4 ? "tetris" : "clear",
        count,
        rows: clearedRows.slice(),
        scoreDelta,
        combo: this.combo,
        backToBack: isBackToBack,
        clearedCells,
        level: this.level
      });
    } else {
      this.combo = -1;
      this.lastClearedRows = [];
    }

    this.canHold = true;
    this.dropTimer = 0;

    if (this.mode === "sprint" && this.lines >= SPRINT_GOAL_LINES) {
      this.current = null;
      this.completed = true;
      this.gameOver = true;
      events.push({ type: "complete", elapsedMs: this.elapsedMs });
      return { locked: true, cleared: clearedRows.length, rows: clearedRows, scoreDelta, gameOver: true, events };
    }

    if (lockedAboveBoard) {
      this.current = null;
      this.gameOver = true;
      events.push({ type: "gameover" });
      return { locked: true, cleared: clearedRows.length, rows: clearedRows, scoreDelta, gameOver: true, events };
    }

    const spawned = this.spawnNext();
    if (!spawned) {
      this.gameOver = true;
      events.push({ type: "gameover" });
    }

    return {
      locked: true,
      cleared: clearedRows.length,
      rows: clearedRows,
      scoreDelta,
      gameOver: this.gameOver,
      events
    };
  }

  hardDrop() {
    if (!this.canAct()) {
      return { dropped: 0, scoreDelta: 0, cleared: 0, rows: [], gameOver: this.gameOver, events: [] };
    }
    const startY = this.current.y;
    const ghostY = this.getGhostY();
    const dropped = Math.max(0, ghostY - startY);
    const dropPoints = dropped * 2;
    this.current.y = ghostY;
    this.score += dropPoints;

    const dropCells = getPieceCells(this.current.type, this.current.rotation, this.current.x, ghostY);
    const dropMeta = {
      // Keep the event discriminator separate from the tetromino's type.
      pieceType: this.current.type,
      startY,
      endY: ghostY,
      x: this.current.x,
      rotation: this.current.rotation,
      dropped,
      cells: dropCells
    };

    const lockResult = this.lockCurrentPiece();
    const events = [{ type: "drop", ...dropMeta, scoreDelta: dropPoints }, ...lockResult.events];

    return {
      dropped,
      scoreDelta: dropPoints + lockResult.scoreDelta,
      cleared: lockResult.cleared,
      rows: lockResult.rows,
      gameOver: lockResult.gameOver,
      events
    };
  }

  setPaused(paused) {
    if (this.gameOver) return this.paused;
    this.paused = Boolean(paused);
    return this.paused;
  }

  togglePause() {
    if (this.gameOver) return this.paused;
    this.paused = !this.paused;
    return this.paused;
  }

  /** Count time the player spent on a slow frame without moving the piece for it. */
  addElapsed(ms) {
    if (this.canAct() && ms > 0) this.elapsedMs += ms;
  }

  tick(dtMs) {
    const events = [];
    const dt = Number(dtMs);
    if (!this.canAct() || !Number.isFinite(dt) || dt <= 0) {
      return { moved: false, locked: false, cleared: 0, rows: [], scoreDelta: 0, gameOver: this.gameOver, events };
    }

    let moved = false;
    let locked = false;
    let cleared = 0;
    const rows = [];
    let scoreDelta = 0;

    let remaining = dt;
    let steps = 0;
    const maxSteps = 1000;

    while (this.canAct() && remaining > 0 && steps < maxSteps) {
      steps += 1;

      if (!this.isGrounded()) {
        const untilDrop = Math.max(0, this.getDropInterval() - this.dropTimer);
        if (remaining < untilDrop) {
          this.dropTimer += remaining;
          this.elapsedMs += remaining;
          break;
        }
        remaining -= untilDrop;
        this.elapsedMs += untilDrop;
        this.dropTimer = 0;
        if (this.move(0, 1)) moved = true;
      } else {
        const untilLock = Math.max(0, LOCK_DELAY_MS - this.lockTimer);
        if (remaining < untilLock) {
          this.lockTimer += remaining;
          this.elapsedMs += remaining;
          break;
        }
        remaining -= untilLock;
        this.elapsedMs += untilLock;
        const lockResult = this.lockCurrentPiece();
        locked = true;
        cleared += lockResult.cleared;
        if (lockResult.rows.length > 0) {
          rows.push(...lockResult.rows);
        }
        scoreDelta += lockResult.scoreDelta;
        events.push(...lockResult.events);
      }
    }

    return { moved, locked, cleared, rows, scoreDelta, gameOver: this.gameOver, events };
  }

  getState() {
    const boardCopy = this.board.map((row) => row.slice());
    let currentCopy = null;
    if (this.current) {
      const { type, x, y, rotation } = this.current;
      const matrix = PIECES[type].rotations[rotation].map((row) => row.slice());
      currentCopy = {
        type,
        x,
        y,
        rotation,
        matrix,
        cells: getPieceCells(type, rotation, x, y)
      };
    }
    return {
      board: boardCopy,
      current: currentCopy,
      ghostY: this.getGhostY(),
      hold: this.holdType,
      canHold: this.canHold,
      next: this.queue.slice(0, 3),
      score: this.score,
      lines: this.lines,
      level: this.level,
      combo: this.combo > 0 ? this.combo : 0,
      paused: this.paused,
      gameOver: this.gameOver,
      completed: this.completed,
      mode: this.mode,
      elapsedMs: this.elapsedMs,
      backToBack: this.backToBack,
      lockProgress: this.isGrounded() ? Math.min(1, this.lockTimer / LOCK_DELAY_MS) : 0,
      dropIntervalMs: this.getDropInterval()
    };
  }
}
