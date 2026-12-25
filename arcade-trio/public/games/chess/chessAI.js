/**
 * Fast alpha-beta Chess AI (zero DOM dependencies).
 * Uses the engine's raw in-place _applyRaw/_undoRaw hooks so depth-3 search
 * runs swiftly without allocating history or SAN strings.
 */

import { indexToSq } from "./chessEngine.js";

const BLACK_FLAG = 8;
const FLAG_CAPTURE = 1;
const FLAG_CASTLE_K = 4;
const FLAG_CASTLE_Q = 8;

const TYPE_TO_LOWER = ["", "p", "n", "b", "r", "q", "k"];
const PIECE_VAL = [0, 100, 320, 330, 500, 900, 20000];
const MATE_SCORE = 100000;
const INF = 1000000;

// Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
const PST_PAWN = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
   5,  5, 10, 27, 27, 10,  5,  5,
   0,  0,  0, 24, 24,  0,  0,  0,
   5, -5,-10,  0,  0,-10, -5,  5,
   5, 10, 10,-22,-22, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];

const PST_KNIGHT = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  0,  0,  0,-20,-40,
 -30,  0, 10, 15, 15, 10,  0,-30,
 -30,  5, 15, 20, 20, 15,  5,-30,
 -30,  0, 15, 20, 20, 15,  0,-30,
 -30,  5, 10, 15, 15, 10,  5,-30,
 -40,-20,  0,  5,  5,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50,
];

const PST_BISHOP = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  8, 10, 10,  8,  0,-10,
 -10,  5,  5, 10, 10,  5,  5,-10,
 -10,  0, 10, 10, 10, 10,  0,-10,
 -10, 10, 10, 10, 10, 10, 10,-10,
 -10,  6,  0,  0,  0,  0,  6,-10,
 -20,-10,-10,-10,-10,-10,-10,-20,
];

const PST_ROOK = [
   0,  0,  0,  0,  0,  0,  0,  0,
   5, 10, 10, 10, 10, 10, 10,  5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  0,  5,  5,  0,  0,  0,
];

const PST_QUEEN = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  5,  5,  5,  5,  0,-10,
  -5,  0,  5,  5,  5,  5,  0, -5,
   0,  0,  5,  5,  5,  5,  0, -5,
 -10,  5,  5,  5,  5,  5,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20,
];

const PST_KING_MG = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20,
];

const PST_KING_EG = [
 -50,-40,-30,-20,-20,-30,-40,-50,
 -30,-20,-10,  0,  0,-10,-20,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 30, 40, 40, 30,-10,-30,
 -30,-10, 20, 30, 30, 20,-10,-30,
 -30,-30,  0,  0,  0,  0,-30,-30,
 -50,-30,-30,-30,-30,-30,-30,-50,
];

const PST_BY_TYPE = [null, PST_PAWN, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, PST_KING_MG];

function evaluate(engine) {
  const board = engine._board;
  let score = 0;
  let wBishops = 0;
  let bBishops = 0;
  let nonPawnMaterial = 0;
  let wKingSq = -1;
  let bKingSq = -1;

  for (let i = 0; i < 64; i += 1) {
    const code = board[i];
    if (code === 0) continue;
    const type = code & 7;
    const isBlack = (code & BLACK_FLAG) !== 0;

    if (type === 6) {
      if (isBlack) bKingSq = i;
      else wKingSq = i;
      continue;
    }

    if (type >= 2 && type <= 5) {
      nonPawnMaterial += PIECE_VAL[type];
    }

    const pstIdx = isBlack ? (((7 - (i >> 3)) << 3) | (i & 7)) : i;
    const val = PIECE_VAL[type] + PST_BY_TYPE[type][pstIdx];
    if (isBlack) {
      score -= val;
      if (type === 3) bBishops += 1;
    } else {
      score += val;
      if (type === 3) wBishops += 1;
    }
  }

  // Endgame king table interpolation based on remaining non-pawn material
  const isEndgame = nonPawnMaterial <= 2600;
  const kingTable = isEndgame ? PST_KING_EG : PST_KING_MG;
  if (wKingSq >= 0) score += kingTable[wKingSq];
  if (bKingSq >= 0) {
    const bIdx = ((7 - (bKingSq >> 3)) << 3) | (bKingSq & 7);
    score -= kingTable[bIdx];
  }

  // Bishop pair bonus
  if (wBishops >= 2) score += 30;
  if (bBishops >= 2) score -= 30;

  return engine._turn === 0 ? score : -score;
}

/** Expert searches until its time is up; the abort unwinds through `finally` blocks. */
const EXPERT_TIME_MS = 900;
const EXPERT_MAX_DEPTH = 7;
const SEARCH_ABORT = Symbol("search abort");
let deadline = Infinity;
let nodes = 0;

function checkClock() {
  nodes += 1;
  if ((nodes & 1023) === 0 && Date.now() >= deadline) throw SEARCH_ABORT;
}

function moveOrderScore(board, m) {
  let s = 0;
  if (m.flags & FLAG_CAPTURE) {
    const attackerType = board[m.from] & 7;
    const victimCode = board[m.to];
    const victimType = victimCode ? (victimCode & 7) : 1; // en passant captures pawn
    // MVV-LVA: prefer capturing high-value piece with low-value piece
    s += 10000 + PIECE_VAL[victimType] * 10 - PIECE_VAL[attackerType];
  }
  if (m.promo) {
    s += 9000 + PIECE_VAL[m.promo];
  }
  if (m.flags & (FLAG_CASTLE_K | FLAG_CASTLE_Q)) {
    s += 600;
  }
  // Slight center preference for quiet moves
  const toR = m.to >> 3;
  const toC = m.to & 7;
  const centerDist = Math.abs(3.5 - toR) + Math.abs(3.5 - toC);
  s += (7 - centerDist) * 5;
  return s;
}

function sortMoves(board, moves) {
  if (moves.length <= 1) return moves;
  const scored = new Array(moves.length);
  for (let i = 0; i < moves.length; i += 1) {
    scored[i] = { m: moves[i], s: moveOrderScore(board, moves[i]) };
  }
  scored.sort((a, b) => b.s - a.s);
  for (let i = 0; i < moves.length; i += 1) {
    moves[i] = scored[i].m;
  }
  return moves;
}

function quiescence(engine, alpha, beta, qDepth) {
  if (engine._halfmove >= 100) return 0;

  const standPat = evaluate(engine);
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (qDepth <= 0) return alpha;

  const board = engine._board;
  const mover = engine._turn;
  const pseudo = engine._generatePseudoRaw(-1);
  const tactical = [];

  for (let i = 0; i < pseudo.length; i += 1) {
    const m = pseudo[i];
    if ((m.flags & FLAG_CAPTURE) || m.promo) {
      tactical.push(m);
    }
  }
  sortMoves(board, tactical);

  for (let i = 0; i < tactical.length; i += 1) {
    const m = tactical[i];
    const undo = engine._applyRaw(m);
    let score;
    try {
      if (engine._inCheck(mover)) {
        continue;
      }
      score = -quiescence(engine, -beta, -alpha, qDepth - 1);
    } finally {
      engine._undoRaw(undo);
    }
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function negamax(engine, depth, alpha, beta, ply, qMax) {
  checkClock();
  if (engine._halfmove >= 100) {
    // Checkmate delivered on the 100th halfmove takes precedence over the 50-move draw
    if (!engine._hasAnyLegalMove() && engine._inCheck(engine._turn)) {
      return -(MATE_SCORE - ply);
    }
    return 0;
  }

  if (depth === 0) {
    return qMax > 0 ? quiescence(engine, alpha, beta, qMax) : evaluate(engine);
  }

  const board = engine._board;
  const mover = engine._turn;
  const pseudo = engine._generatePseudoRaw(-1);
  sortMoves(board, pseudo);

  let legalCount = 0;
  let best = -INF;

  for (let i = 0; i < pseudo.length; i += 1) {
    const m = pseudo[i];
    const undo = engine._applyRaw(m);
    let score;
    let legal = true;
    try {
      if (engine._inCheck(mover)) {
        legal = false;
      } else {
        legalCount += 1;
        score = -negamax(engine, depth - 1, -beta, -alpha, ply + 1, qMax);
      }
    } finally {
      engine._undoRaw(undo);
    }

    if (!legal) continue;

    if (score > best) best = score;
    if (score > alpha) alpha = score;
    if (alpha >= beta) break;
  }

  if (legalCount === 0) {
    if (engine._inCheck(mover)) {
      return -(MATE_SCORE - ply);
    }
    return 0; // Stalemate
  }

  return best;
}

function toPublicMove(raw) {
  const out = {
    from: indexToSq(raw.from),
    to: indexToSq(raw.to),
  };
  if (raw.promo) {
    out.promotion = TYPE_TO_LOWER[raw.promo];
  }
  return out;
}

/** Value of the position after `m`, for the side that played it. */
function scoreRootMove(engine, m, depth, alpha, qMax) {
  const undo = engine._applyRaw(m);
  try {
    if (engine._inCheck(engine._turn) && !engine._hasAnyLegalMove()) return MATE_SCORE - 1;
    if (engine.isInsufficientMaterial() || engine._halfmove >= 100) return 0;
    const seen = engine._repCounts.get(engine._getPositionKey()) || 0;
    if (seen >= 2) return 0;
    const score = -negamax(engine, depth - 1, -INF, -alpha, 1, qMax);
    return seen === 1 && score > 30 ? score - 20 : score;
  } finally {
    engine._undoRaw(undo);
  }
}

/** Iterative deepening: each finished depth orders the next one, best move first. */
function searchExpert(engine, legalMoves, timeMs) {
  let ordered = legalMoves;
  let best = legalMoves[0];
  nodes = 0;
  deadline = Date.now() + timeMs;
  try {
    for (let depth = 2; depth <= EXPERT_MAX_DEPTH; depth += 1) {
      const scored = [];
      let alpha = -INF;
      for (const m of ordered) {
        const score = scoreRootMove(engine, m, depth, alpha, 4);
        scored.push({ m, score });
        if (score > alpha) {
          alpha = score;
          // The previous best is searched first, so a partial depth can only improve on it.
          best = m;
        }
      }
      scored.sort((a, b) => b.score - a.score);
      ordered = scored.map((entry) => entry.m);
      if (alpha >= MATE_SCORE - 50) break;
    }
  } catch (error) {
    if (error !== SEARCH_ABORT) throw error;
  } finally {
    deadline = Infinity;
  }
  return best;
}

/**
 * Choose the best move for the current side to move without mutating `engine`.
 * @param {import("./chessEngine.js").ChessEngine} engine
 * @param {"easy"|"medium"|"hard"|"expert"} [difficulty="medium"]
 * @param {{ timeMs?: number }} [options] time budget, used by Expert only
 * @returns {{ from: string, to: string, promotion?: string } | null}
 */
export function chooseBestMove(engine, difficulty = "medium", { timeMs = EXPERT_TIME_MS } = {}) {
  if (!engine) return null;
  const status = engine.getStatus();
  if (status.isGameOver) return null;

  const legalMoves = engine._genLegalRaw(-1);
  if (legalMoves.length === 0) return null;
  if (legalMoves.length === 1) return toPublicMove(legalMoves[0]);

  const diff = String(difficulty || "medium").toLowerCase();
  const depth = diff === "easy" ? 1 : (diff === "hard" ? 3 : 2);
  const qMax = diff === "hard" ? 2 : 0;

  sortMoves(engine._board, legalMoves);
  if (diff === "expert") return toPublicMove(searchExpert(engine, legalMoves, timeMs));

  const scoredMoves = [];
  let bestScore = -INF;

  for (let i = 0; i < legalMoves.length; i += 1) {
    const m = legalMoves[i];
    const undo = engine._applyRaw(m);
    let score;
    try {
      // Detect immediate mate-in-1 instantly
      if (engine._inCheck(engine._turn) && !engine._hasAnyLegalMove()) {
        score = MATE_SCORE - 1;
      } else if (engine.isInsufficientMaterial() || engine._halfmove >= 100) {
        score = 0;
      } else {
        // Check if this move creates a threefold repetition draw
        const repKey = engine._getPositionKey();
        const prevCount = engine._repCounts.get(repKey) || 0;
        if (prevCount >= 2) {
          score = 0;
        } else {
          score = -negamax(engine, depth - 1, -INF, INF, 1, qMax);
          // Slight penalty for repeating a position once when ahead
          if (prevCount === 1 && score > 30) {
            score -= 20;
          }
        }
      }
    } finally {
      engine._undoRaw(undo);
    }

    scoredMoves.push({ m, score });
    if (score > bestScore) bestScore = score;
  }

  // Always play forced mate-in-1 on every difficulty
  if (bestScore >= MATE_SCORE - 2) {
    const mateMoves = scoredMoves.filter((x) => x.score === bestScore);
    return toPublicMove(mateMoves[0].m);
  }

  if (diff === "easy") {
    // Controlled randomness among competitive moves (within 130cp of best,
    // or top 4 moves, weighted strongly toward higher-scoring moves).
    scoredMoves.sort((a, b) => b.score - a.score);
    const window = 130;
    let candidates = scoredMoves.filter((x) => x.score >= bestScore - window);
    if (candidates.length > 5) candidates = candidates.slice(0, 5);
    if (candidates.length === 1) return toPublicMove(candidates[0].m);

    // Weighted pick favoring stronger moves so Easy still captures obvious pieces
    const weights = candidates.map((x, idx) => Math.max(1, (candidates.length - idx) * 2));
    const total = weights.reduce((acc, w) => acc + w, 0);
    let pick = Math.random() * total;
    for (let i = 0; i < candidates.length; i += 1) {
      pick -= weights[i];
      if (pick <= 0) return toPublicMove(candidates[i].m);
    }
    return toPublicMove(candidates[0].m);
  }

  // For medium & hard, break exact ties randomly so games stay varied
  const bestMoves = scoredMoves.filter((x) => x.score === bestScore);
  const chosen = bestMoves[Math.floor(Math.random() * bestMoves.length)];
  return toPublicMove(chosen.m);
}
