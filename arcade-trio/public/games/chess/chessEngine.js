/**
 * Pure FIDE-rules Chess Engine (zero DOM dependencies).
 *
 * Internal piece encoding (integers for fast search):
 *   0 = empty
 *   1 = wP, 2 = wN, 3 = wB, 4 = wR, 5 = wQ, 6 = wK
 *   9 = bP, 10 = bN, 11 = bB, 12 = bR, 13 = bQ, 14 = bK
 *
 * Square indexing: 0..63 where idx = row * 8 + col
 *   row 0 = rank 8 (Black back rank), row 7 = rank 1 (White back rank)
 *   col 0 = file a, col 7 = file h
 */

export const INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const PIECE_VALUES = Object.freeze({
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
});

const TYPE_NONE = 0;
const TYPE_PAWN = 1;
const TYPE_KNIGHT = 2;
const TYPE_BISHOP = 3;
const TYPE_ROOK = 4;
const TYPE_QUEEN = 5;
const TYPE_KING = 6;

const BLACK_FLAG = 8;

const CASTLE_WK = 1;
const CASTLE_WQ = 2;
const CASTLE_BK = 4;
const CASTLE_BQ = 8;

const FLAG_NONE = 0;
const FLAG_CAPTURE = 1;
const FLAG_EP = 2;
const FLAG_CASTLE_K = 4;
const FLAG_CASTLE_Q = 8;
const FLAG_DOUBLE_PUSH = 16;

const FILES = "abcdefgh";
const RANKS = "87654321";

const TYPE_TO_LOWER = ["", "p", "n", "b", "r", "q", "k"];
const TYPE_TO_UPPER = ["", "P", "N", "B", "R", "Q", "K"];
const PROMO_TYPES = [TYPE_QUEEN, TYPE_ROOK, TYPE_BISHOP, TYPE_KNIGHT];
const PROMO_CHAR_TO_TYPE = {
  q: TYPE_QUEEN,
  r: TYPE_ROOK,
  b: TYPE_BISHOP,
  n: TYPE_KNIGHT,
};

const FEN_CHAR_TO_CODE = {
  P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6,
  p: 9, n: 10, b: 11, r: 12, q: 13, k: 14,
};

const CODE_TO_FEN_CHAR = new Array(15).fill("");
for (const [ch, code] of Object.entries(FEN_CHAR_TO_CODE)) {
  CODE_TO_FEN_CHAR[code] = ch;
}

const KNIGHT_OFFSETS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1],
];

const KING_OFFSETS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1],           [0, 1],
  [1, -1],  [1, 0],  [1, 1],
];

const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

const CASTLE_MASK_BY_SQ = new Int8Array(64).fill(15);
CASTLE_MASK_BY_SQ[60] = 15 & ~(CASTLE_WK | CASTLE_WQ); // e1
CASTLE_MASK_BY_SQ[63] = 15 & ~CASTLE_WK;               // h1
CASTLE_MASK_BY_SQ[56] = 15 & ~CASTLE_WQ;               // a1
CASTLE_MASK_BY_SQ[4] = 15 & ~(CASTLE_BK | CASTLE_BQ);  // e8
CASTLE_MASK_BY_SQ[7] = 15 & ~CASTLE_BK;                // h8
CASTLE_MASK_BY_SQ[0] = 15 & ~CASTLE_BQ;                // a8

const CAPTURE_SORT_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4 };

export function sqToIndex(sq) {
  if (typeof sq !== "string" || sq.length !== 2) return -1;
  const col = FILES.indexOf(sq[0]);
  const row = RANKS.indexOf(sq[1]);
  if (col < 0 || row < 0) return -1;
  return (row << 3) | col;
}

export function indexToSq(idx) {
  if (idx < 0 || idx > 63) return null;
  return FILES[idx & 7] + RANKS[idx >> 3];
}

function pieceCodeToObject(code) {
  if (!code) return null;
  const isBlack = (code & BLACK_FLAG) !== 0;
  const typeIdx = code & 7;
  const color = isBlack ? "b" : "w";
  const type = TYPE_TO_LOWER[typeIdx];
  return {
    color,
    type,
    code: color + TYPE_TO_UPPER[typeIdx],
  };
}

function castlingToString(mask) {
  let out = "";
  if (mask & CASTLE_WK) out += "K";
  if (mask & CASTLE_WQ) out += "Q";
  if (mask & CASTLE_BK) out += "k";
  if (mask & CASTLE_BQ) out += "q";
  return out || "-";
}

function sortCaptured(arr) {
  arr.sort((a, b) => (CAPTURE_SORT_ORDER[a] ?? 9) - (CAPTURE_SORT_ORDER[b] ?? 9));
}

export class ChessEngine {
  constructor(fen = INITIAL_FEN) {
    this._board = new Int8Array(64);
    this._kingSq = [60, 4]; // [whiteKingIdx, blackKingIdx]
    this._turn = 0;         // 0 = white, 1 = black
    this._castling = 15;
    this._ep = -1;
    this._halfmove = 0;
    this._fullmove = 1;
    this._history = [];
    this._repCounts = new Map();
    this._capturedByWhite = [];
    this._capturedByBlack = [];
    this.loadFEN(fen);
  }

  reset() {
    this.loadFEN(INITIAL_FEN);
  }

  loadFEN(fen) {
    if (typeof fen !== "string") {
      throw new Error("Invalid FEN: expected string");
    }
    if (/[\t\n\r\f\v]/.test(fen)) {
      throw new Error("Invalid FEN: unexpected whitespace character");
    }
    const parts = fen.trim().split(" ");
    if (parts.length < 4 || parts.length > 6 || parts.some((p) => p.length === 0)) {
      throw new Error(`Invalid FEN: expected 4 to 6 single-space-separated fields, got "${fen}"`);
    }

    const [placement, active, castlingStr, epStr, halfStr = "0", fullStr = "1"] = parts;
    const rows = placement.split("/");
    if (rows.length !== 8) {
      throw new Error(`Invalid FEN placement: "${placement}"`);
    }

    const nextBoard = new Int8Array(64);
    const nextKings = [-1, -1];
    let whitePawns = 0;
    let blackPawns = 0;

    for (let r = 0; r < 8; r += 1) {
      let c = 0;
      for (let i = 0; i < rows[r].length; i += 1) {
        const ch = rows[r][i];
        if (ch >= "1" && ch <= "8") {
          c += Number(ch);
        } else {
          const code = FEN_CHAR_TO_CODE[ch];
          if (!code || c >= 8) {
            throw new Error(`Invalid FEN character "${ch}" in row "${rows[r]}"`);
          }
          const type = code & 7;
          const isBlack = (code & BLACK_FLAG) !== 0;
          if (type === TYPE_PAWN) {
            if (r === 0 || r === 7) {
              throw new Error(`Invalid FEN: pawn on rank ${8 - r}`);
            }
            if (isBlack) blackPawns += 1;
            else whitePawns += 1;
          }
          const idx = (r << 3) | c;
          nextBoard[idx] = code;
          if (type === TYPE_KING) {
            const kColor = isBlack ? 1 : 0;
            if (nextKings[kColor] !== -1) {
              throw new Error(`Invalid FEN: duplicate ${kColor === 0 ? "white" : "black"} king`);
            }
            nextKings[kColor] = idx;
          }
          c += 1;
        }
      }
      if (c !== 8) {
        throw new Error(`Invalid FEN row width in "${rows[r]}"`);
      }
    }

    if (whitePawns > 8 || blackPawns > 8) {
      throw new Error("Invalid FEN: too many pawns for one side");
    }

    if (nextKings[0] === -1 || nextKings[1] === -1) {
      throw new Error("Invalid FEN: both kings must be present");
    }

    if (active !== "w" && active !== "b") {
      throw new Error(`Invalid FEN active color: "${active}"`);
    }

    const nextTurn = active === "w" ? 0 : 1;

    let nextCastling = 0;
    if (castlingStr !== "-") {
      for (let i = 0; i < castlingStr.length; i += 1) {
        const ch = castlingStr[i];
        let flag = 0;
        if (ch === "K") flag = CASTLE_WK;
        else if (ch === "Q") flag = CASTLE_WQ;
        else if (ch === "k") flag = CASTLE_BK;
        else if (ch === "q") flag = CASTLE_BQ;
        else throw new Error(`Invalid FEN: castling char "${ch}"`);
        if (nextCastling & flag) {
          throw new Error(`Invalid FEN: duplicate castling char "${ch}"`);
        }
        nextCastling |= flag;
      }
    }

    if ((nextCastling & CASTLE_WK) && (nextKings[0] !== 60 || nextBoard[63] !== TYPE_ROOK)) {
      throw new Error("Invalid FEN: white kingside castling requires Ke1 and Rh1");
    }
    if ((nextCastling & CASTLE_WQ) && (nextKings[0] !== 60 || nextBoard[56] !== TYPE_ROOK)) {
      throw new Error("Invalid FEN: white queenside castling requires Ke1 and Ra1");
    }
    if ((nextCastling & CASTLE_BK) && (nextKings[1] !== 4 || nextBoard[7] !== (TYPE_ROOK | BLACK_FLAG))) {
      throw new Error("Invalid FEN: black kingside castling requires ke8 and rh8");
    }
    if ((nextCastling & CASTLE_BQ) && (nextKings[1] !== 4 || nextBoard[0] !== (TYPE_ROOK | BLACK_FLAG))) {
      throw new Error("Invalid FEN: black queenside castling requires ke8 and ra8");
    }

    if (!/^0$|^[1-9]\d*$/.test(halfStr)) {
      throw new Error(`Invalid FEN: halfmove clock "${halfStr}"`);
    }
    if (!/^[1-9]\d*$/.test(fullStr)) {
      throw new Error(`Invalid FEN: fullmove number "${fullStr}"`);
    }
    const nextHalf = Number(halfStr);
    const nextFull = Number(fullStr);
    if (!Number.isSafeInteger(nextHalf) || nextHalf < 0) {
      throw new Error(`Invalid FEN: halfmove clock "${halfStr}"`);
    }
    if (!Number.isSafeInteger(nextFull) || nextFull < 1) {
      throw new Error(`Invalid FEN: fullmove number "${fullStr}"`);
    }

    let nextEP = -1;
    if (epStr !== "-") {
      nextEP = sqToIndex(epStr);
      const expectedRank = nextTurn === 0 ? 2 : 5; // rank 6 for White, rank 3 for Black
      if (nextEP < 0 || (nextEP >> 3) !== expectedRank) {
        throw new Error(`Invalid FEN: en passant square "${epStr}"`);
      }
      const pushedPawnSq = nextTurn === 0 ? nextEP + 8 : nextEP - 8;
      const originSq = nextTurn === 0 ? nextEP - 8 : nextEP + 8;
      const expectedOppPawn = nextTurn === 0 ? (BLACK_FLAG | TYPE_PAWN) : TYPE_PAWN;
      if (nextBoard[nextEP] !== 0) {
        throw new Error(`Invalid FEN: en passant square "${epStr}" is occupied`);
      }
      if (nextBoard[originSq] !== 0) {
        throw new Error("Invalid FEN: en passant origin square is occupied");
      }
      if (nextBoard[pushedPawnSq] !== expectedOppPawn) {
        throw new Error(`Invalid FEN: en passant square "${epStr}" lacks opponent pawn`);
      }
      if (nextHalf !== 0) {
        throw new Error("Invalid FEN: halfmove clock must be 0 when en passant square is set");
      }
    }

    if (this._isSquareAttacked(nextKings[nextTurn ^ 1], nextTurn, nextBoard)) {
      throw new Error("Invalid FEN: non-moving side's king is in check");
    }

    this._board = nextBoard;
    this._kingSq = nextKings;
    this._turn = nextTurn;
    this._castling = nextCastling;
    this._ep = nextEP;
    this._halfmove = nextHalf;
    this._fullmove = nextFull;
    this._history = [];
    this._repCounts = new Map();
    this._capturedByWhite = [];
    this._capturedByBlack = [];

    const key = this._getPositionKey();
    this._repCounts.set(key, 1);
  }

  toFEN() {
    let placement = "";
    for (let r = 0; r < 8; r += 1) {
      let empty = 0;
      for (let c = 0; c < 8; c += 1) {
        const code = this._board[(r << 3) | c];
        if (code === 0) {
          empty += 1;
        } else {
          if (empty > 0) {
            placement += empty;
            empty = 0;
          }
          placement += CODE_TO_FEN_CHAR[code];
        }
      }
      if (empty > 0) placement += empty;
      if (r < 7) placement += "/";
    }

    const active = this._turn === 0 ? "w" : "b";
    const castling = castlingToString(this._castling);
    const ep = this._ep >= 0 ? indexToSq(this._ep) : "-";
    return `${placement} ${active} ${castling} ${ep} ${this._halfmove} ${this._fullmove}`;
  }

  getTurn() {
    return this._turn === 0 ? "w" : "b";
  }

  getBoard() {
    const board = new Array(8);
    for (let r = 0; r < 8; r += 1) {
      const row = new Array(8);
      for (let c = 0; c < 8; c += 1) {
        row[c] = pieceCodeToObject(this._board[(r << 3) | c]);
      }
      board[r] = row;
    }
    return board;
  }

  getPieceAt(square) {
    const idx = sqToIndex(square);
    if (idx < 0) return null;
    return pieceCodeToObject(this._board[idx]);
  }

  findKing(color) {
    const cIdx = color === "b" ? 1 : 0;
    const sq = this._kingSq[cIdx];
    return sq >= 0 ? indexToSq(sq) : null;
  }

  _isSquareAttacked(sq, byColor, board = this._board) {
    const r = sq >> 3;
    const c = sq & 7;
    const oppFlag = byColor === 1 ? BLACK_FLAG : 0;

    // Pawn attacks
    if (byColor === 0) {
      // White pawns attack from row+1 (moving upward)
      const pr = r + 1;
      if (pr < 8) {
        if (c > 0 && board[(pr << 3) | (c - 1)] === TYPE_PAWN) return true;
        if (c < 7 && board[(pr << 3) | (c + 1)] === TYPE_PAWN) return true;
      }
    } else {
      // Black pawns attack from row-1 (moving downward)
      const pr = r - 1;
      if (pr >= 0) {
        const bp = TYPE_PAWN | BLACK_FLAG;
        if (c > 0 && board[(pr << 3) | (c - 1)] === bp) return true;
        if (c < 7 && board[(pr << 3) | (c + 1)] === bp) return true;
      }
    }

    // Knight attacks
    const knight = TYPE_KNIGHT | oppFlag;
    for (let i = 0; i < 8; i += 1) {
      const nr = r + KNIGHT_OFFSETS[i][0];
      const nc = c + KNIGHT_OFFSETS[i][1];
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        if (board[(nr << 3) | nc] === knight) return true;
      }
    }

    // King attacks
    const king = TYPE_KING | oppFlag;
    for (let i = 0; i < 8; i += 1) {
      const nr = r + KING_OFFSETS[i][0];
      const nc = c + KING_OFFSETS[i][1];
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        if (board[(nr << 3) | nc] === king) return true;
      }
    }

    // Bishop / Queen diagonal rays
    const bishop = TYPE_BISHOP | oppFlag;
    const queen = TYPE_QUEEN | oppFlag;
    for (let i = 0; i < 4; i += 1) {
      const dr = BISHOP_DIRS[i][0];
      const dc = BISHOP_DIRS[i][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const code = board[(nr << 3) | nc];
        if (code !== 0) {
          if (code === bishop || code === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    // Rook / Queen orthogonal rays
    const rook = TYPE_ROOK | oppFlag;
    for (let i = 0; i < 4; i += 1) {
      const dr = ROOK_DIRS[i][0];
      const dc = ROOK_DIRS[i][1];
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const code = board[(nr << 3) | nc];
        if (code !== 0) {
          if (code === rook || code === queen) return true;
          break;
        }
        nr += dr;
        nc += dc;
      }
    }

    return false;
  }

  _inCheck(colorIdx) {
    return this._isSquareAttacked(this._kingSq[colorIdx], colorIdx ^ 1);
  }

  isInCheck(color) {
    const colorIdx = color === undefined ? this._turn : (color === "b" ? 1 : 0);
    return this._inCheck(colorIdx);
  }

  /**
   * Apply a raw move in place (no SAN, no history, no repetition map).
   * Returns a compact undo object for `_undoRaw`.
   */
  _applyRaw(move) {
    const board = this._board;
    const { from, to, promo, flags } = move;
    const turn = this._turn;
    const piece = board[from];
    let captured = 0;
    let capturedSq = to;

    const undo = {
      from,
      to,
      piece,
      captured: 0,
      capturedSq: to,
      flags,
      prevCastling: this._castling,
      prevEP: this._ep,
      prevHalfmove: this._halfmove,
      prevFullmove: this._fullmove,
      prevTurn: turn,
      rookFrom: -1,
      rookTo: -1,
    };

    if (flags & FLAG_EP) {
      capturedSq = ((from >> 3) << 3) | (to & 7);
      captured = board[capturedSq];
      board[capturedSq] = 0;
    } else {
      captured = board[to];
    }
    undo.captured = captured;
    undo.capturedSq = capturedSq;

    board[from] = 0;
    if (promo) {
      board[to] = promo | (turn === 1 ? BLACK_FLAG : 0);
    } else {
      board[to] = piece;
    }

    if ((piece & 7) === TYPE_KING) {
      this._kingSq[turn] = to;
      if (flags & FLAG_CASTLE_K) {
        const rookFrom = to + 1;
        const rookTo = to - 1;
        board[rookTo] = board[rookFrom];
        board[rookFrom] = 0;
        undo.rookFrom = rookFrom;
        undo.rookTo = rookTo;
      } else if (flags & FLAG_CASTLE_Q) {
        const rookFrom = to - 2;
        const rookTo = to + 1;
        board[rookTo] = board[rookFrom];
        board[rookFrom] = 0;
        undo.rookFrom = rookFrom;
        undo.rookTo = rookTo;
      }
    }

    // Update castling rights
    this._castling &= CASTLE_MASK_BY_SQ[from] & CASTLE_MASK_BY_SQ[to];

    // Update en passant square
    if (flags & FLAG_DOUBLE_PUSH) {
      this._ep = (from + to) >> 1;
    } else {
      this._ep = -1;
    }

    // Update clocks
    if ((piece & 7) === TYPE_PAWN || captured !== 0) {
      this._halfmove = 0;
    } else {
      this._halfmove += 1;
    }
    if (turn === 1) {
      this._fullmove += 1;
    }

    this._turn = turn ^ 1;
    return undo;
  }

  _undoRaw(undo) {
    const board = this._board;
    this._turn = undo.prevTurn;
    this._castling = undo.prevCastling;
    this._ep = undo.prevEP;
    this._halfmove = undo.prevHalfmove;
    this._fullmove = undo.prevFullmove;

    board[undo.from] = undo.piece;
    board[undo.to] = 0;
    if (undo.captured !== 0) {
      board[undo.capturedSq] = undo.captured;
    }

    if ((undo.piece & 7) === TYPE_KING) {
      this._kingSq[undo.prevTurn] = undo.from;
      if (undo.rookFrom >= 0) {
        board[undo.rookFrom] = board[undo.rookTo];
        board[undo.rookTo] = 0;
      }
    }
  }

  _pushPawnMoves(moves, from, to, isCapture, isPromo) {
    const flags = isCapture ? FLAG_CAPTURE : FLAG_NONE;
    if (isPromo) {
      for (let i = 0; i < 4; i += 1) {
        moves.push({ from, to, promo: PROMO_TYPES[i], flags });
      }
    } else {
      moves.push({ from, to, promo: 0, flags });
    }
  }

  _generatePseudoRaw(onlySq = -1) {
    const board = this._board;
    const turn = this._turn;
    const opp = turn ^ 1;
    const myFlag = turn === 1 ? BLACK_FLAG : 0;
    const moves = [];

    const start = onlySq >= 0 ? onlySq : 0;
    const end = onlySq >= 0 ? onlySq + 1 : 64;

    for (let sq = start; sq < end; sq += 1) {
      const code = board[sq];
      if (code === 0) continue;
      if ((code & BLACK_FLAG) !== myFlag) continue;

      const type = code & 7;
      const r = sq >> 3;
      const c = sq & 7;

      if (type === TYPE_PAWN) {
        const dir = turn === 0 ? -1 : 1;
        const startRow = turn === 0 ? 6 : 1;
        const promoRow = turn === 0 ? 0 : 7;
        const nr = r + dir;

        if (nr >= 0 && nr < 8) {
          const forward = (nr << 3) | c;
          if (board[forward] === 0) {
            this._pushPawnMoves(moves, sq, forward, false, nr === promoRow);
            if (r === startRow) {
              const dbl = ((r + dir * 2) << 3) | c;
              if (board[dbl] === 0) {
                moves.push({ from: sq, to: dbl, promo: 0, flags: FLAG_DOUBLE_PUSH });
              }
            }
          }

          // Diagonal captures + en passant
          for (let dc = -1; dc <= 1; dc += 2) {
            const nc = c + dc;
            if (nc < 0 || nc > 7) continue;
            const target = (nr << 3) | nc;
            const targetCode = board[target];
            if (targetCode !== 0 && ((targetCode & BLACK_FLAG) !== myFlag)) {
              this._pushPawnMoves(moves, sq, target, true, nr === promoRow);
            } else if (target === this._ep) {
              moves.push({ from: sq, to: target, promo: 0, flags: FLAG_CAPTURE | FLAG_EP });
            }
          }
        }
      } else if (type === TYPE_KNIGHT) {
        for (let i = 0; i < 8; i += 1) {
          const nr = r + KNIGHT_OFFSETS[i][0];
          const nc = c + KNIGHT_OFFSETS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const target = (nr << 3) | nc;
          const targetCode = board[target];
          if (targetCode === 0) {
            moves.push({ from: sq, to: target, promo: 0, flags: FLAG_NONE });
          } else if ((targetCode & BLACK_FLAG) !== myFlag) {
            moves.push({ from: sq, to: target, promo: 0, flags: FLAG_CAPTURE });
          }
        }
      } else if (type === TYPE_BISHOP || type === TYPE_ROOK || type === TYPE_QUEEN) {
        const dirs = type === TYPE_BISHOP ? BISHOP_DIRS : (type === TYPE_ROOK ? ROOK_DIRS : QUEEN_DIRS);
        for (let i = 0; i < dirs.length; i += 1) {
          const dr = dirs[i][0];
          const dc = dirs[i][1];
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const target = (nr << 3) | nc;
            const targetCode = board[target];
            if (targetCode === 0) {
              moves.push({ from: sq, to: target, promo: 0, flags: FLAG_NONE });
            } else {
              if ((targetCode & BLACK_FLAG) !== myFlag) {
                moves.push({ from: sq, to: target, promo: 0, flags: FLAG_CAPTURE });
              }
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      } else if (type === TYPE_KING) {
        for (let i = 0; i < 8; i += 1) {
          const nr = r + KING_OFFSETS[i][0];
          const nc = c + KING_OFFSETS[i][1];
          if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
          const target = (nr << 3) | nc;
          const targetCode = board[target];
          if (targetCode === 0) {
            moves.push({ from: sq, to: target, promo: 0, flags: FLAG_NONE });
          } else if ((targetCode & BLACK_FLAG) !== myFlag) {
            moves.push({ from: sq, to: target, promo: 0, flags: FLAG_CAPTURE });
          }
        }

        // Castling
        if (turn === 0 && sq === 60) {
          if ((this._castling & CASTLE_WK) &&
              board[63] === TYPE_ROOK &&
              board[61] === 0 && board[62] === 0 &&
              !this._isSquareAttacked(60, opp) &&
              !this._isSquareAttacked(61, opp) &&
              !this._isSquareAttacked(62, opp)) {
            moves.push({ from: 60, to: 62, promo: 0, flags: FLAG_CASTLE_K });
          }
          if ((this._castling & CASTLE_WQ) &&
              board[56] === TYPE_ROOK &&
              board[57] === 0 && board[58] === 0 && board[59] === 0 &&
              !this._isSquareAttacked(60, opp) &&
              !this._isSquareAttacked(59, opp) &&
              !this._isSquareAttacked(58, opp)) {
            moves.push({ from: 60, to: 58, promo: 0, flags: FLAG_CASTLE_Q });
          }
        } else if (turn === 1 && sq === 4) {
          const bRook = TYPE_ROOK | BLACK_FLAG;
          if ((this._castling & CASTLE_BK) &&
              board[7] === bRook &&
              board[5] === 0 && board[6] === 0 &&
              !this._isSquareAttacked(4, opp) &&
              !this._isSquareAttacked(5, opp) &&
              !this._isSquareAttacked(6, opp)) {
            moves.push({ from: 4, to: 6, promo: 0, flags: FLAG_CASTLE_K });
          }
          if ((this._castling & CASTLE_BQ) &&
              board[0] === bRook &&
              board[1] === 0 && board[2] === 0 && board[3] === 0 &&
              !this._isSquareAttacked(4, opp) &&
              !this._isSquareAttacked(3, opp) &&
              !this._isSquareAttacked(2, opp)) {
            moves.push({ from: 4, to: 2, promo: 0, flags: FLAG_CASTLE_Q });
          }
        }
      }
    }

    return moves;
  }

  _genLegalRaw(onlySq = -1) {
    const pseudo = this._generatePseudoRaw(onlySq);
    const legal = [];
    const mover = this._turn;
    for (let i = 0; i < pseudo.length; i += 1) {
      const m = pseudo[i];
      const undo = this._applyRaw(m);
      if (!this._inCheck(mover)) {
        legal.push(m);
      }
      this._undoRaw(undo);
    }
    return legal;
  }

  _hasAnyLegalMove() {
    const pseudo = this._generatePseudoRaw(-1);
    const mover = this._turn;
    for (let i = 0; i < pseudo.length; i += 1) {
      const undo = this._applyRaw(pseudo[i]);
      const ok = !this._inCheck(mover);
      this._undoRaw(undo);
      if (ok) return true;
    }
    return false;
  }

  _hasLegalEnPassant() {
    if (this._ep < 0) return false;
    const ep = this._ep;
    const epRow = ep >> 3;
    const epCol = ep & 7;
    const pawnRow = this._turn === 0 ? epRow + 1 : epRow - 1;
    if (pawnRow < 0 || pawnRow > 7) return false;
    const myPawn = TYPE_PAWN | (this._turn === 1 ? BLACK_FLAG : 0);
    const mover = this._turn;

    for (let dc = -1; dc <= 1; dc += 2) {
      const c = epCol + dc;
      if (c < 0 || c > 7) continue;
      const from = (pawnRow << 3) | c;
      if (this._board[from] !== myPawn) continue;
      const undo = this._applyRaw({ from, to: ep, promo: 0, flags: FLAG_CAPTURE | FLAG_EP });
      const ok = !this._inCheck(mover);
      this._undoRaw(undo);
      if (ok) return true;
    }
    return false;
  }

  _getPositionKey() {
    let s = "";
    const board = this._board;
    for (let i = 0; i < 64; i += 1) {
      const code = board[i];
      s += code === 0 ? "." : CODE_TO_FEN_CHAR[code];
    }
    const epKey = this._hasLegalEnPassant() ? indexToSq(this._ep) : "-";
    return `${s} ${this._turn} ${this._castling} ${epKey}`;
  }

  _formatRawMove(m) {
    const code = this._board[m.from];
    const isBlack = (code & BLACK_FLAG) !== 0;
    const type = code & 7;
    const out = {
      from: indexToSq(m.from),
      to: indexToSq(m.to),
      color: isBlack ? "b" : "w",
      piece: TYPE_TO_LOWER[type],
    };
    if (m.promo) out.promotion = TYPE_TO_LOWER[m.promo];
    if (m.flags & FLAG_CAPTURE) {
      out.capture = true;
      if (m.flags & FLAG_EP) {
        out.enPassant = true;
        out.captured = "p";
      } else {
        out.captured = TYPE_TO_LOWER[this._board[m.to] & 7];
      }
    }
    if (m.flags & FLAG_CASTLE_K) out.castle = "K";
    if (m.flags & FLAG_CASTLE_Q) out.castle = "Q";
    return out;
  }

  _buildSAN(rawMove, allLegalBefore) {
    const board = this._board;
    const pieceCode = board[rawMove.from];
    const type = pieceCode & 7;
    const fromSq = indexToSq(rawMove.from);
    const toSq = indexToSq(rawMove.to);
    const isCapture = (rawMove.flags & FLAG_CAPTURE) !== 0;

    let san = "";
    if (rawMove.flags & FLAG_CASTLE_K) {
      san = "O-O";
    } else if (rawMove.flags & FLAG_CASTLE_Q) {
      san = "O-O-O";
    } else if (type === TYPE_PAWN) {
      if (isCapture) {
        san += `${fromSq[0]}x`;
      }
      san += toSq;
      if (rawMove.promo) {
        san += `=${TYPE_TO_UPPER[rawMove.promo]}`;
      }
    } else {
      san += TYPE_TO_UPPER[type];

      // Disambiguation among all legal moves of same piece type to same target square
      let needFile = false;
      let needRank = false;
      let hasAmbiguity = false;
      for (let i = 0; i < allLegalBefore.length; i += 1) {
        const other = allLegalBefore[i];
        if (other.from === rawMove.from) continue;
        if (other.to !== rawMove.to) continue;
        if (board[other.from] !== pieceCode) continue;
        hasAmbiguity = true;
        if ((other.from & 7) === (rawMove.from & 7)) needRank = true;
        if ((other.from >> 3) === (rawMove.from >> 3)) needFile = true;
      }
      if (hasAmbiguity) {
        if (!needFile && !needRank) {
          san += fromSq[0];
        } else {
          if (needFile) san += fromSq[0];
          if (needRank) san += fromSq[1];
        }
      }

      if (isCapture) san += "x";
      san += toSq;
    }

    // Apply temporarily to check for + or #
    const undo = this._applyRaw(rawMove);
    const givesCheck = this._inCheck(this._turn);
    let givesMate = false;
    if (givesCheck) {
      givesMate = !this._hasAnyLegalMove();
    }
    this._undoRaw(undo);

    if (givesMate) san += "#";
    else if (givesCheck) san += "+";

    return { san, check: givesCheck, checkmate: givesMate };
  }

  getLegalMoves(square) {
    if (square === undefined) {
      return this.getAllLegalMoves();
    }
    const idx = sqToIndex(square);
    if (idx < 0) return [];
    const code = this._board[idx];
    if (code === 0) return [];
    if (((code & BLACK_FLAG) !== 0) !== (this._turn === 1)) return [];
    return this._genLegalRaw(idx).map((m) => this._formatRawMove(m));
  }

  getAllLegalMoves() {
    return this._genLegalRaw(-1).map((m) => this._formatRawMove(m));
  }

  makeMove(from, to, promotion) {
    // Allow passing a move object { from, to, promotion }
    if (from && typeof from === "object") {
      promotion = from.promotion;
      to = from.to;
      from = from.from;
    }

    const fromIdx = sqToIndex(from);
    const toIdx = sqToIndex(to);
    if (fromIdx < 0 || toIdx < 0) return null;

    const allLegal = this._genLegalRaw(-1);
    let chosen = null;

    let promoType = 0;
    if (promotion !== undefined && promotion !== null && promotion !== "") {
      const pChar = String(promotion).toLowerCase();
      promoType = PROMO_CHAR_TO_TYPE[pChar] || 0;
      if (!promoType) return null;
    }

    for (let i = 0; i < allLegal.length; i += 1) {
      const m = allLegal[i];
      if (m.from !== fromIdx || m.to !== toIdx) continue;
      if (m.promo) {
        const wanted = promoType || TYPE_QUEEN;
        if (m.promo === wanted) {
          chosen = m;
          break;
        }
      } else {
        if (promoType) return null;
        chosen = m;
        break;
      }
    }

    if (!chosen) return null;

    const pieceCode = this._board[chosen.from];
    const moverColor = this._turn === 0 ? "w" : "b";
    const { san, check, checkmate } = this._buildSAN(chosen, allLegal);
    const undo = this._applyRaw(chosen);

    const capturedType = undo.captured ? TYPE_TO_LOWER[undo.captured & 7] : null;
    if (capturedType) {
      if (this._turn === 1) {
        // White just moved and captured a Black piece
        this._capturedByWhite.push(capturedType);
        sortCaptured(this._capturedByWhite);
      } else {
        // Black just moved and captured a White piece
        this._capturedByBlack.push(capturedType);
        sortCaptured(this._capturedByBlack);
      }
    }

    const posKey = this._getPositionKey();
    this._repCounts.set(posKey, (this._repCounts.get(posKey) || 0) + 1);

    const record = {
      from: indexToSq(chosen.from),
      to: indexToSq(chosen.to),
      color: moverColor,
      piece: TYPE_TO_LOWER[pieceCode & 7],
      captured: capturedType,
      promotion: chosen.promo ? TYPE_TO_LOWER[chosen.promo] : null,
      enPassant: (chosen.flags & FLAG_EP) !== 0,
      castle: (chosen.flags & FLAG_CASTLE_K) ? "K" : ((chosen.flags & FLAG_CASTLE_Q) ? "Q" : null),
      check,
      checkmate,
      san,
      _undo: undo,
      _posKey: posKey,
    };

    this._history.push(record);

    // Return public copy without internal undo handle
    const { _undo, _posKey, ...pub } = record;
    return pub;
  }

  undo() {
    if (this._history.length === 0) return null;
    const record = this._history.pop();

    // Decrement repetition count for the undone resulting position
    const count = this._repCounts.get(record._posKey) || 0;
    if (count <= 1) {
      this._repCounts.delete(record._posKey);
    } else {
      this._repCounts.set(record._posKey, count - 1);
    }

    // Remove captured piece entry from list
    if (record.captured) {
      const list = record.color === "w" ? this._capturedByWhite : this._capturedByBlack;
      const idx = list.indexOf(record.captured);
      if (idx >= 0) list.splice(idx, 1);
    }

    this._undoRaw(record._undo);

    const { _undo, _posKey, ...pub } = record;
    return pub;
  }

  getHistory() {
    return this._history.map(({ _undo, _posKey, ...pub }) => pub);
  }

  getLastMove() {
    if (this._history.length === 0) return null;
    const { _undo, _posKey, ...pub } = this._history[this._history.length - 1];
    return pub;
  }

  getCaptured() {
    return {
      w: [...this._capturedByWhite],
      b: [...this._capturedByBlack],
    };
  }

  getMaterialAdvantage() {
    let white = 0;
    let black = 0;
    const board = this._board;
    for (let i = 0; i < 64; i += 1) {
      const code = board[i];
      if (!code) continue;
      const val = PIECE_VALUES[TYPE_TO_LOWER[code & 7]];
      if (code & BLACK_FLAG) black += val;
      else white += val;
    }
    return white - black;
  }

  isInsufficientMaterial() {
    const board = this._board;
    let minorCount = 0;
    let knightCount = 0;
    let bishopColorMask = 0;

    for (let i = 0; i < 64; i += 1) {
      const code = board[i];
      if (!code) continue;
      const type = code & 7;
      if (type === TYPE_KING) continue;
      // Any pawn, rook, or queen rules out this material-only draw.
      if (type === TYPE_PAWN || type === TYPE_ROOK || type === TYPE_QUEEN) {
        return false;
      }
      minorCount += 1;
      if (type === TYPE_KNIGHT) knightCount += 1;
      if (type === TYPE_BISHOP) {
        const sqColor = ((i >> 3) + (i & 7)) & 1;
        bishopColorMask |= 1 << sqColor;
      }
    }

    // Bare kings, or exactly one minor piece anywhere on the board.
    if (minorCount <= 1) return true;
    // Even promoted bishops cannot mate if all are confined to one square color.
    // Two knights or a mixture of bishops and knights do not qualify.
    return knightCount === 0 && (bishopColorMask === 1 || bishopColorMask === 2);
  }

  isThreefoldRepetition() {
    const key = this._getPositionKey();
    return (this._repCounts.get(key) || 0) >= 3;
  }

  getRepetitionCount() {
    const key = this._getPositionKey();
    return this._repCounts.get(key) || 0;
  }

  isFiftyMoveDraw() {
    return this._halfmove >= 100;
  }

  getStatus() {
    const turn = this._turn === 0 ? "w" : "b";
    const inCheck = this._inCheck(this._turn);
    const hasMoves = this._hasAnyLegalMove();

    let isCheckmate = false;
    let isStalemate = false;
    let drawReason = null;
    let winner = null;

    if (!hasMoves) {
      if (inCheck) {
        isCheckmate = true;
        winner = this._turn === 0 ? "b" : "w";
      } else {
        isStalemate = true;
        drawReason = "stalemate";
      }
    } else if (this.isInsufficientMaterial()) {
      drawReason = "insufficient_material";
    } else if (this.isFiftyMoveDraw()) {
      drawReason = "fifty_move";
    } else if (this.isThreefoldRepetition()) {
      drawReason = "threefold_repetition";
    }

    const isDraw = drawReason !== null;
    const isGameOver = isCheckmate || isDraw;

    return {
      turn,
      inCheck,
      isCheckmate,
      isStalemate,
      isDraw,
      drawReason,
      isGameOver,
      winner,
      halfmoveClock: this._halfmove,
      fullmoveNumber: this._fullmove,
      captured: this.getCaptured(),
      capturedByWhite: [...this._capturedByWhite],
      capturedByBlack: [...this._capturedByBlack],
      materialAdvantage: this.getMaterialAdvantage(),
      moveCount: this._history.length,
    };
  }
}
