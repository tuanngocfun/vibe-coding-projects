import test from "node:test";
import assert from "node:assert/strict";
import {
  TetrisEngine,
  BOARD_WIDTH,
  BOARD_HEIGHT,
  PIECE_TYPES,
  PIECES,
  LOCK_DELAY_MS,
  MAX_LOCK_RESETS,
  SPRINT_GOAL_LINES,
  getDropIntervalMs
} from "../../public/games/tetris/tetrisEngine.js";

function createSeededRng(seed = 123456789) {
  let s = seed >>> 0;
  return () => {
    // xorshift32
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

function forceCurrentPiece(engine, type, x, y, rotation = 0) {
  engine.current = { type, x, y, rotation };
  engine.dropTimer = 0;
  engine.resetLockState();
}

function fillRowExcept(engine, row, openCols = []) {
  const skip = new Set(openCols);
  for (let c = 0; c < BOARD_WIDTH; c += 1) {
    engine.board[row][c] = skip.has(c) ? null : "J";
  }
}

test("7-bag randomizer delivers all 7 unique pieces in each batch", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(42) });
  const drawn = [];

  for (let i = 0; i < 35; i += 1) {
    const state = engine.getState();
    assert.equal(state.next.length, 3);
    drawn.push(state.current.type);
    engine.board = engine.board.map((row) => row.map(() => null));
    engine.hardDrop();
  }

  for (let bagStart = 0; bagStart < 28; bagStart += 7) {
    const batch = drawn.slice(bagStart, bagStart + 7);
    const unique = new Set(batch);
    assert.equal(unique.size, 7, `Bag at ${bagStart} missing pieces: ${batch.join(",")}`);
    for (const type of PIECE_TYPES) {
      assert.ok(unique.has(type), `Expected ${type} in bag ${bagStart}`);
    }
  }
});

test("movement clamps cleanly at left wall, right wall, floor, and occupied cells", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(7) });
  forceCurrentPiece(engine, "T", 3, 2, 0);

  // Move all the way left (T state 0 spans x..x+2 -> min x is 0)
  for (let i = 0; i < 10; i += 1) engine.moveLeft();
  assert.equal(engine.getState().current.x, 0);
  assert.equal(engine.moveLeft(), false);

  // Move all the way right (T state 0 spans x..x+2 -> max x is 7)
  for (let i = 0; i < 20; i += 1) engine.moveRight();
  assert.equal(engine.getState().current.x, BOARD_WIDTH - 3);
  assert.equal(engine.moveRight(), false);

  // Soft drop clamps at floor and awards +1 per cell
  forceCurrentPiece(engine, "T", 3, 16, 0);
  assert.equal(engine.softDrop(), true); // y -> 17
  assert.equal(engine.softDrop(), true); // y -> 18 (bottom row occupied is 19)
  assert.equal(engine.softDrop(), false); // blocked by floor
  assert.equal(engine.getState().current.y, 18);
  assert.equal(engine.getState().score, 2);

  // Blocked by occupied cell on the left
  engine.board[19][2] = "O";
  assert.equal(engine.moveLeft(), false);
  assert.equal(engine.getState().current.x, 3);
});

test("SRS rotation and wall kicks work for JLSTZ and I pieces at both walls", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(99) });

  // T-piece flush against LEFT wall in state 1 (cols 0,1) -> CW (1>2) kicks +1 right
  forceCurrentPiece(engine, "T", -1, 5, 1);
  assert.equal(engine.rotateCW(), true);
  assert.equal(engine.getState().current.rotation, 2);
  assert.equal(engine.getState().current.x, 0);

  // T-piece flush against RIGHT wall in state 3 (cols 8,9) -> CCW (3>2) kicks -1 left
  forceCurrentPiece(engine, "T", 8, 5, 3);
  assert.equal(engine.rotateCCW(), true);
  assert.equal(engine.getState().current.rotation, 2);
  assert.equal(engine.getState().current.x, 7);

  // I-piece vertical in state 1 (col 2 of 4x4) flush against LEFT wall (x = -2 -> col 0)
  // CW (1>2) must kick +2 right to x = 0 occupying cols 0..3
  forceCurrentPiece(engine, "I", -2, 6, 1);
  assert.equal(engine.rotateCW(), true);
  assert.equal(engine.getState().current.rotation, 2);
  assert.equal(engine.getState().current.x, 0);
  for (const cell of engine.getState().current.cells) {
    assert.ok(cell.x >= 0 && cell.x < BOARD_WIDTH);
  }

  // I-piece vertical in state 3 (col 1 of 4x4) flush against RIGHT wall (x = 8 -> col 9)
  // CW (3>0) must kick -2 left to x = 6 occupying cols 6..9
  forceCurrentPiece(engine, "I", 8, 6, 3);
  assert.equal(engine.rotateCW(), true);
  assert.equal(engine.getState().current.rotation, 0);
  assert.equal(engine.getState().current.x, 6);
  for (const cell of engine.getState().current.cells) {
    assert.ok(cell.x >= 0 && cell.x < BOARD_WIDTH);
  }

  // O-piece rotation stays in place and succeeds
  forceCurrentPiece(engine, "O", 3, 2, 0);
  assert.equal(engine.rotateCW(), true);
  assert.equal(engine.getState().current.x, 3);
  assert.equal(engine.getState().current.y, 2);
});

test("ghost piece aligns with landing Y and hard drop locks with +2 pts/cell", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(11) });
  forceCurrentPiece(engine, "O", 3, 0, 0);

  // Empty board: O bottom row is y+1 -> lands at y = 18
  assert.equal(engine.getGhostY(), 18);

  // Add obstacle at (4, 15) -> O lands at y = 13 (row 14 rests on row 15)
  engine.board[15][4] = "S";
  assert.equal(engine.getGhostY(), 13);

  const result = engine.hardDrop();
  assert.equal(result.dropped, 13);
  assert.equal(result.scoreDelta, 26);
  // The view dispatches by type while using pieceType for the trail geometry.
  assert.equal(result.events[0].type, "drop");
  assert.equal(result.events[0].pieceType, "O");
  assert.equal(result.events[0].dropped, 13);
  assert.equal(result.events[1].type, "lock");
  assert.equal(engine.getState().score, 26);
  assert.equal(engine.getState().board[13][4], "O");
  assert.equal(engine.getState().board[13][5], "O");
  assert.equal(engine.getState().board[14][4], "O");
  assert.equal(engine.getState().board[14][5], "O");
});

test("hold swaps piece cleanly and enforces single hold per turn", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(2026) });
  const firstType = engine.getState().current.type;
  const secondType = engine.getState().next[0];

  assert.equal(engine.getState().hold, null);
  assert.equal(engine.getState().canHold, true);

  // First hold stores current piece and spawns next
  assert.equal(engine.hold(), true);
  assert.equal(engine.getState().hold, firstType);
  assert.equal(engine.getState().current.type, secondType);
  assert.equal(engine.getState().canHold, false);

  // Second hold before lock is rejected
  assert.equal(engine.hold(), false);
  assert.equal(engine.getState().current.type, secondType);

  // Lock current piece -> hold re-enabled
  engine.hardDrop();
  assert.equal(engine.getState().canHold, true);

  const thirdType = engine.getState().current.type;
  assert.equal(engine.hold(), true);
  assert.equal(engine.getState().hold, thirdType);
  assert.equal(engine.getState().current.type, firstType);
  assert.equal(engine.getState().current.rotation, 0);
  assert.equal(engine.getState().current.x, PIECES[firstType].spawnX);
  assert.equal(engine.getState().current.y, PIECES[firstType].spawnY);
});

test("single, double, triple, and Tetris clears score correctly with combo and level-up", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(5) });

  // 1. Single clear (row 19 missing col 4, drop O at x=3, wait better use I or fill 1 row leaving 4 cols)
  fillRowExcept(engine, 19, [3, 4, 5, 6]);
  forceCurrentPiece(engine, "I", 3, 18, 0); // state 0 bar is at row y+1 = 19 -> dropped = 0
  let res = engine.hardDrop();
  assert.equal(res.cleared, 1);
  assert.equal(engine.getState().score, 100); // 100 * level 1, combo 0
  assert.equal(engine.getState().lines, 1);
  assert.equal(engine.getState().combo, 0);

  // 2. Double clear immediately after -> consecutive combo = 1 (+50 * 1 * 1 = +50)
  fillRowExcept(engine, 18, [4, 5]);
  fillRowExcept(engine, 19, [4, 5]);
  forceCurrentPiece(engine, "O", 3, 18, 0); // occupies cols 4,5 rows 18,19 -> dropped = 0
  res = engine.hardDrop();
  assert.equal(res.cleared, 2);
  assert.equal(res.scoreDelta, 300 + 50);
  assert.equal(engine.getState().score, 450);
  assert.equal(engine.getState().lines, 3);
  assert.equal(engine.getState().combo, 1);

  // 3. Triple clear immediately after -> consecutive combo = 2 (+50 * 2 * 1 = +100)
  fillRowExcept(engine, 17, [2]);
  fillRowExcept(engine, 18, [2]);
  fillRowExcept(engine, 19, [2]);
  engine.board[16][2] = null;
  forceCurrentPiece(engine, "I", 0, 16, 1); // vertical I at col 2, rows 16..19 -> dropped = 0
  res = engine.hardDrop();
  assert.equal(res.cleared, 3);
  assert.equal(res.scoreDelta, 500 + 100);
  assert.equal(engine.getState().score, 1050);
  assert.equal(engine.getState().lines, 6);
  assert.equal(engine.getState().combo, 2);

  // 4. Tetris (4 lines) immediately after -> combo = 3 (+50 * 3 * 1 = +150), lines 6 -> 10 => level 2!
  fillRowExcept(engine, 16, [2]);
  fillRowExcept(engine, 17, [2]);
  fillRowExcept(engine, 18, [2]);
  fillRowExcept(engine, 19, [2]);
  forceCurrentPiece(engine, "I", 0, 16, 1);
  res = engine.hardDrop();
  assert.equal(res.cleared, 4);
  assert.equal(res.scoreDelta, 800 + 150);
  assert.equal(engine.getState().score, 2000);
  assert.equal(engine.getState().lines, 10);
  assert.equal(engine.getState().level, 2);
  assert.equal(engine.getState().combo, 3);
  assert.ok(engine.getDropInterval() < getDropIntervalMs(1));

  // Non-clearing lock resets combo
  forceCurrentPiece(engine, "O", 0, 18, 0);
  res = engine.hardDrop();
  assert.equal(res.cleared, 0);
  assert.equal(engine.getState().combo, 0);

  // Level 2 single clear uses level 2 multiplier (100 * 2 = 200, combo reset so +0 bonus)
  fillRowExcept(engine, 19, [3, 4, 5, 6]);
  forceCurrentPiece(engine, "I", 3, 18, 0);
  res = engine.hardDrop();
  assert.equal(res.cleared, 1);
  assert.equal(res.scoreDelta, 200);
  assert.equal(engine.getState().score, 2200);
});

test("pause freezes movement, rotation, hold, hard drop, and gravity", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(3) });
  const before = engine.getState();

  assert.equal(engine.togglePause(), true);
  assert.equal(engine.moveLeft(), false);
  assert.equal(engine.moveRight(), false);
  assert.equal(engine.softDrop(), false);
  assert.equal(engine.rotateCW(), false);
  assert.equal(engine.rotateCCW(), false);
  assert.equal(engine.hold(), false);
  assert.equal(engine.hardDrop().dropped, 0);
  assert.equal(engine.tick(10_000).moved, false);

  const after = engine.getState();
  assert.equal(after.current.x, before.current.x);
  assert.equal(after.current.y, before.current.y);
  assert.equal(after.current.rotation, before.current.rotation);
  assert.equal(after.score, before.score);

  assert.equal(engine.setPaused(false), false);
  assert.equal(engine.tick(engine.getDropInterval()).moved, true);
  assert.equal(engine.getState().current.y, before.current.y + 1);
});

test("deterministic tick(dtMs) drives gravity and locks on floor", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(17) });
  forceCurrentPiece(engine, "O", 3, 16, 0);
  const interval = engine.getDropInterval();

  // Partial tick does not move
  let t = engine.tick(interval - 1);
  assert.equal(t.moved, false);
  assert.equal(engine.getState().current.y, 16);

  // Remaining 1ms completes interval -> moves 1 row down
  t = engine.tick(1);
  assert.equal(t.moved, true);
  assert.equal(t.locked, false);
  assert.equal(engine.getState().current.y, 17);

  // Two intervals: moves to y=18 (floor), then locks on the second tick attempt
  t = engine.tick(interval * 2);
  assert.equal(t.moved, true);
  assert.equal(t.locked, true);
  assert.equal(engine.getState().board[18][4], "O");
  assert.equal(engine.getState().board[19][5], "O");
});

test("game over triggers on spawn collision and restart resets cleanly", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(123) });

  // Block the spawn zone across row 0 and row 1
  for (let c = 0; c < BOARD_WIDTH; c += 1) {
    engine.board[0][c] = "Z";
    engine.board[1][c] = "Z";
  }

  // Trigger a lock -> next spawn collides -> gameOver
  forceCurrentPiece(engine, "O", 3, -2, 0);
  const res = engine.hardDrop();
  assert.equal(res.gameOver, true);
  assert.equal(engine.getState().gameOver, true);
  assert.equal(engine.moveLeft(), false);
  assert.equal(engine.togglePause(), false);

  // Restart yields clean empty state
  const fresh = engine.restart();
  assert.equal(fresh.gameOver, false);
  assert.equal(fresh.paused, false);
  assert.equal(fresh.score, 0);
  assert.equal(fresh.lines, 0);
  assert.equal(fresh.level, 1);
  assert.equal(fresh.hold, null);
  assert.equal(fresh.canHold, true);
  assert.equal(fresh.next.length, 3);
  for (let r = 0; r < BOARD_HEIGHT; r += 1) {
    for (let c = 0; c < BOARD_WIDTH; c += 1) {
      assert.equal(fresh.board[r][c], null);
    }
  }
});

test("hardDrop emits valid drop metadata and subsequent lock for all 7 tetrominoes across rotations 0-3", () => {
  for (const type of PIECE_TYPES) {
    for (let rotation = 0; rotation < 4; rotation += 1) {
      const engine = new TetrisEngine({ rng: createSeededRng(42) });
      const startX = PIECES[type].spawnX;
      const startY = PIECES[type].spawnY;
      forceCurrentPiece(engine, type, startX, startY, rotation);

      const expectedEndY = engine.getGhostY();
      const expectedDropped = expectedEndY - startY;
      assert.ok(expectedDropped > 0, `Expected positive drop distance for ${type} rot ${rotation}`);

      const result = engine.hardDrop();
      assert.equal(result.dropped, expectedDropped, `${type} rot ${rotation} dropped mismatch`);
      assert.equal(result.scoreDelta, expectedDropped * 2, `${type} rot ${rotation} scoreDelta mismatch`);
      assert.ok(result.events.length >= 2, `${type} rot ${rotation} expected drop + lock events`);

      const dropEv = result.events[0];
      assert.equal(dropEv.type, "drop");
      assert.equal(dropEv.pieceType, type);
      assert.equal(dropEv.startY, startY);
      assert.equal(dropEv.endY, expectedEndY);
      assert.equal(dropEv.dropped, expectedDropped);
      assert.equal(dropEv.rotation, rotation);
      assert.equal(dropEv.x, startX);
      assert.equal(dropEv.cells.length, 4);

      const lockEv = result.events[1];
      assert.equal(lockEv.type, "lock");
      assert.equal(lockEv.pieceType, type);
      assert.equal(lockEv.cells.length, 4);
    }
  }
});

function fillRows(engine, rows, openCol) {
  for (const r of rows) {
    for (let c = 0; c < BOARD_WIDTH; c += 1) engine.board[r][c] = c === openCol ? null : "J";
  }
}

test("lock delay is the same at every level and restarts on a successful adjustment", () => {
  for (const level of [1, 15, 30]) {
    const engine = new TetrisEngine({ rng: createSeededRng(3) });
    engine.level = level;
    forceCurrentPiece(engine, "O", 3, 18, 0);
    assert.equal(engine.tick(LOCK_DELAY_MS - 1).locked, false, `level ${level} must not lock early`);
    assert.equal(engine.moveRight(), true);
    assert.equal(engine.tick(LOCK_DELAY_MS - 1).locked, false, "a move restarts the lock window");
    assert.equal(engine.tick(1).locked, true);
  }
});

test("lock delay cannot be stalled forever", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(3) });
  forceCurrentPiece(engine, "T", 3, 18, 0);
  let locked = false;
  let adjustments = 0;
  while (!locked && adjustments < 100) {
    locked = engine.tick(LOCK_DELAY_MS - 50).locked;
    if (locked) break;
    if (adjustments % 2 === 0) engine.moveRight();
    else engine.moveLeft();
    adjustments += 1;
  }
  assert.equal(locked, true);
  assert.ok(adjustments <= MAX_LOCK_RESETS + 1, `locked after ${adjustments} adjustments`);
});

test("back-to-back Tetrises score 1.5x until a smaller clear breaks the streak", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(5) });
  const clearFour = () => {
    fillRows(engine, [16, 17, 18, 19], 9);
    forceCurrentPiece(engine, "I", 7, 16, 1);
    engine.combo = -1; // isolate the streak bonus from the combo bonus
    return engine.lockCurrentPiece();
  };
  const first = clearFour();
  assert.equal(first.scoreDelta, 800);
  assert.equal(first.events.find((e) => e.type === "tetris").backToBack, false);
  const second = clearFour();
  assert.equal(second.scoreDelta, 1200);
  assert.equal(second.events.find((e) => e.type === "tetris").backToBack, true);

  fillRows(engine, [19], 9);
  forceCurrentPiece(engine, "I", 7, 16, 1);
  engine.combo = -1;
  engine.lockCurrentPiece();
  assert.equal(engine.getState().backToBack, false);
});

test("Sprint holds gravity steady, finishes at 40 lines, and reports the elapsed time", () => {
  const engine = new TetrisEngine({ rng: createSeededRng(8), mode: "sprint" });
  engine.tick(300);
  engine.lines = SPRINT_GOAL_LINES - 1;
  fillRows(engine, [19], 9);
  forceCurrentPiece(engine, "I", 7, 16, 1);
  const result = engine.lockCurrentPiece();
  assert.equal(result.gameOver, true);
  assert.deepEqual(result.events.at(-1), { type: "complete", elapsedMs: 300 });
  assert.equal(engine.getState().completed, true);
  assert.equal(engine.getState().level, 1);

  engine.restart();
  assert.equal(engine.getState().mode, "sprint", "restart keeps the chosen mode");
  assert.equal(engine.getState().completed, false);
  assert.equal(engine.restart({ mode: "marathon" }).mode, "marathon");
});

test("elapsed time does not depend on how frames split it, even across locks", () => {
  function run(slices) {
    const engine = new TetrisEngine({ rng: createSeededRng(3), mode: "sprint" });
    forceCurrentPiece(engine, "O", 3, 18, 0);
    engine.lockTimer = 490;
    for (const slice of slices) engine.tick(slice);
    const { elapsedMs, current } = engine.getState();
    return { elapsedMs, y: current.y, dropTimer: engine.dropTimer };
  }
  assert.deepEqual(run([100]), { ...run([10, 90]), elapsedMs: 100 });
  assert.deepEqual(run([100]), run(Array(100).fill(1)));
  assert.equal(run([1500]).elapsedMs, 1500);
});

test("a Sprint that finishes inside a frame keeps the exact finish time", () => {
  for (const slices of [[100], [10, 90], [4, 96]]) {
    const engine = new TetrisEngine({ rng: createSeededRng(8), mode: "sprint" });
    engine.lines = SPRINT_GOAL_LINES - 1;
    fillRows(engine, [19], 9);
    forceCurrentPiece(engine, "I", 7, 16, 1);
    engine.lockTimer = 490;
    engine.elapsedMs = 60_000;
    const events = slices.flatMap((slice) => engine.tick(slice).events);
    assert.deepEqual(events.at(-1), { type: "complete", elapsedMs: 60_010 });
    assert.equal(engine.elapsedMs, 60_010);
  }
});
