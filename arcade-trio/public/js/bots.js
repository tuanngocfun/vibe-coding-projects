import { BOARD_HEIGHT, BOARD_WIDTH, PIECES } from "../games/tetris/tetrisEngine.js";
import { TABLE } from "../games/glide-hockey/hockeyEngine.js";
import { WORLD_WIDTH } from "../games/alien-shooter/alienEngine.js";

/** Penalise height, holes and jagged surfaces; reward cleared lines. */
function scoreBoard(board) {
  let lines = 0;
  const rows = board.filter((row) => {
    const full = row.every(Boolean);
    if (full) lines += 1;
    return !full;
  });
  while (rows.length < BOARD_HEIGHT) rows.unshift(Array(BOARD_WIDTH).fill(null));

  const heights = [];
  let holes = 0;
  for (let c = 0; c < BOARD_WIDTH; c += 1) {
    const top = rows.findIndex((row) => row[c]);
    heights.push(top === -1 ? 0 : BOARD_HEIGHT - top);
    for (let r = Math.max(0, top); top !== -1 && r < BOARD_HEIGHT; r += 1) {
      if (!rows[r][c]) holes += 1;
    }
  }
  const total = heights.reduce((sum, h) => sum + h, 0);
  const bumps = heights.slice(1).reduce((sum, h, i) => sum + Math.abs(h - heights[i]), 0);
  return lines * 0.76 - total * 0.51 - holes * 0.9 - bumps * 0.18;
}

/** Best resting place for the current piece, or null when nothing fits. */
export function planTetris(engine) {
  const { type } = engine.current;
  let best = null;
  PIECES[type].rotations.forEach((matrix, rotation) => {
    for (let x = -2; x < BOARD_WIDTH; x += 1) {
      let y = engine.current.y;
      if (!engine.isValidPosition(matrix, x, y)) continue;
      while (engine.isValidPosition(matrix, x, y + 1)) y += 1;
      const board = engine.board.map((row) => row.slice());
      matrix.forEach((row, r) => row.forEach((filled, c) => {
        if (filled && y + r >= 0) board[y + r][x + c] = type;
      }));
      const score = scoreBoard(board);
      if (!best || score > best.score) best = { x, rotation, score };
    }
  });
  return best;
}

/** One small step towards the plan; returns true once the piece is lined up. */
export function stepTetris(engine, plan) {
  const { x, rotation } = engine.current;
  if (rotation !== plan.rotation) return !engine.rotateCW();
  if (x < plan.x) return !engine.moveRight();
  if (x > plan.x) return !engine.moveLeft();
  return true;
}

/** Chase the lowest target, but leave the path of anything about to hit first. */
export function steerShip(engine) {
  const { player } = engine;
  const threats = [
    ...engine.enemyBullets,
    ...engine.enemies.filter((enemy) => enemy.y > player.y - 150)
  ].filter((t) => t.y < player.y + 10 && t.y > player.y - 190 && Math.abs(t.x + (t.vx || 0) * 0.25 - player.x) < 40);
  const targets = engine.enemies.filter((enemy) => enemy.y > -20 && enemy.y < player.y - 60);
  const target = targets.sort((a, b) => b.y - a.y)[0];
  let goal = target ? target.x : WORLD_WIDTH / 2;
  if (threats.length > 0) {
    const nearest = threats.sort((a, b) => b.y - a.y)[0];
    goal = player.x + (nearest.x > player.x || player.x > WORLD_WIDTH - 40 ? -90 : 90);
    if (player.x < 40) goal = player.x + 90;
  }
  engine.setInput({ left: goal < player.x - 8, right: goal > player.x + 8, fire: true });
}

/** Side 0 of an air hockey table: guard the goal, then hit whatever comes into reach. */
export function steerMallet(engine) {
  const { puck } = engine;
  const guard = [TABLE.w / 2 + (puck.x - TABLE.w / 2) * 0.4, TABLE.h - 70];
  const incoming = puck.y > TABLE.h * 0.55 && puck.y < engine.mallets[0].y;
  engine.aim(0, ...(incoming ? [puck.x + (puck.x - TABLE.w / 2) * 0.08, puck.y] : guard));
}
