const STORAGE_KEY = "arcade-trio:stats:v1";

function defaultStats() {
  return {
    tetris: { highScore: 0, bestLines: 0 },
    alien: { highScore: 0, bestWave: 0 },
    chess: { wins: 0, draws: 0, losses: 0 },
    tidewall: { bestDistance: 0, bestFloats: 0 },
    hockey: { wins: 0, losses: 0 },
    signwright: {},
    quarterTurn: {}
  };
}

/** Puzzle progress: level id -> fewest moves. */
function solvedLevels(raw) {
  const solved = {};
  if (raw && typeof raw === "object") {
    for (const [id, moves] of Object.entries(raw)) {
      if (/^[a-z0-9-]{1,32}$/.test(id) && toNonNegInt(moves) > 0) solved[id] = toNonNegInt(moves);
    }
  }
  return solved;
}

function toNonNegInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.floor(num);
}

/** Sprint time is optional: the key is absent until a first finish. */
function sprintRecord(raw) {
  const ms = toNonNegInt(raw?.bestSprintMs);
  return ms > 0 ? { bestSprintMs: ms } : {};
}

function normalizeStats(raw) {
  const base = defaultStats();
  if (!raw || typeof raw !== "object") return base;
  return {
    tetris: {
      highScore: toNonNegInt(raw.tetris?.highScore),
      bestLines: toNonNegInt(raw.tetris?.bestLines),
      ...sprintRecord(raw.tetris)
    },
    alien: {
      highScore: toNonNegInt(raw.alien?.highScore),
      bestWave: toNonNegInt(raw.alien?.bestWave)
    },
    chess: {
      wins: toNonNegInt(raw.chess?.wins),
      draws: toNonNegInt(raw.chess?.draws),
      losses: toNonNegInt(raw.chess?.losses)
    },
    tidewall: {
      bestDistance: toNonNegInt(raw.tidewall?.bestDistance),
      bestFloats: toNonNegInt(raw.tidewall?.bestFloats)
    },
    hockey: {
      wins: toNonNegInt(raw.hockey?.wins),
      losses: toNonNegInt(raw.hockey?.losses)
    },
    signwright: solvedLevels(raw.signwright),
    quarterTurn: solvedLevels(raw.quarterTurn)
  };
}

function cloneStats(stats) {
  return Object.fromEntries(Object.entries(stats).map(([game, record]) => [game, { ...record }]));
}

export function createStorage() {
  let memoryFallback = defaultStats();
  let pendingWrite = false;

  function read() {
    // A failed write may leave an older value readable in localStorage. Do not
    // overwrite the newer in-memory record until persistence succeeds again.
    if (pendingWrite) return cloneStats(memoryFallback);
    try {
      const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return cloneStats(memoryFallback);
      const parsed = JSON.parse(raw);
      const normalized = normalizeStats(parsed);
      memoryFallback = cloneStats(normalized);
      return normalized;
    } catch {
      return cloneStats(memoryFallback);
    }
  }

  function write(stats) {
    const normalized = normalizeStats(stats);
    memoryFallback = cloneStats(normalized);
    try {
      if (globalThis.localStorage) {
        globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        pendingWrite = false;
      } else {
        pendingWrite = true;
      }
    } catch {
      // Ignore storage errors and keep the latest in-memory fallback.
      pendingWrite = true;
    }
    return cloneStats(normalized);
  }

  return {
    getStats() {
      return read();
    },
    updateTetris(score, lines) {
      const stats = read();
      const s = toNonNegInt(score);
      const l = toNonNegInt(lines);
      if (s > stats.tetris.highScore) stats.tetris.highScore = s;
      if (l > stats.tetris.bestLines) stats.tetris.bestLines = l;
      return write(stats);
    },
    /** Keep the fastest 40-line finish. */
    recordSprint(elapsedMs) {
      const stats = read();
      const ms = toNonNegInt(elapsedMs);
      const best = stats.tetris.bestSprintMs ?? 0;
      if (ms > 0 && (best === 0 || ms < best)) stats.tetris.bestSprintMs = ms;
      return write(stats);
    },
    updateAlien(score, wave) {
      const stats = read();
      const s = toNonNegInt(score);
      const w = toNonNegInt(wave);
      if (s > stats.alien.highScore) stats.alien.highScore = s;
      if (w > stats.alien.bestWave) stats.alien.bestWave = w;
      return write(stats);
    },
    recordChess(result) {
      const stats = read();
      if (result === "win") stats.chess.wins += 1;
      else if (result === "draw") stats.chess.draws += 1;
      else if (result === "loss") stats.chess.losses += 1;
      return write(stats);
    },
    recordTidewall(distance, floats) {
      const stats = read();
      stats.tidewall.bestDistance = Math.max(stats.tidewall.bestDistance, toNonNegInt(distance));
      stats.tidewall.bestFloats = Math.max(stats.tidewall.bestFloats, toNonNegInt(floats));
      return write(stats);
    },
    recordHockey(won) {
      const stats = read();
      stats.hockey[won ? "wins" : "losses"] += 1;
      return write(stats);
    },
    /** Keep the shortest solution. `game` is "signwright" or "quarterTurn". */
    recordLevel(game, levelId, moves) {
      const stats = read();
      const best = stats[game][levelId];
      const count = toNonNegInt(moves);
      if (count > 0 && (!best || count < best)) stats[game][levelId] = count;
      return write(stats);
    }
  };
}
