import test from "node:test";
import assert from "node:assert/strict";
import { ChessEngine, INITIAL_FEN } from "../../public/games/chess/chessEngine.js";
import { chooseBestMove } from "../../public/games/chess/chessAI.js";

test("initial position has 20 legal moves and round-trips FEN", () => {
  const engine = new ChessEngine();
  assert.equal(engine.toFEN(), INITIAL_FEN);
  const moves = engine.getAllLegalMoves();
  assert.equal(moves.length, 20);
  assert.equal(engine.getStatus().isGameOver, false);
  assert.equal(engine.isInCheck("w"), false);
  assert.equal(engine.isInCheck("b"), false);
});

test("Fool's Mate and Scholar's Mate detect checkmate with # SAN", () => {
  const fools = new ChessEngine();
  assert.ok(fools.makeMove("f2", "f3"));
  assert.ok(fools.makeMove("e7", "e5"));
  assert.ok(fools.makeMove("g2", "g4"));
  const mateMove = fools.makeMove("d8", "h4");
  assert.ok(mateMove);
  assert.equal(mateMove.san, "Qh4#");
  const fStatus = fools.getStatus();
  assert.equal(fStatus.isCheckmate, true);
  assert.equal(fStatus.isGameOver, true);
  assert.equal(fStatus.winner, "b");
  assert.equal(fStatus.inCheck, true);

  const scholars = new ChessEngine();
  assert.ok(scholars.makeMove("e2", "e4"));
  assert.ok(scholars.makeMove("e7", "e5"));
  assert.ok(scholars.makeMove("f1", "c4"));
  assert.ok(scholars.makeMove("b8", "c6"));
  assert.ok(scholars.makeMove("d1", "h5"));
  assert.ok(scholars.makeMove("g8", "f6"));
  const qf7 = scholars.makeMove("h5", "f7");
  assert.ok(qf7);
  assert.equal(qf7.san, "Qxf7#");
  assert.equal(scholars.getStatus().isCheckmate, true);
  assert.equal(scholars.getStatus().winner, "w");
});

test("stalemate detection works", () => {
  const engine = new ChessEngine();
  engine.loadFEN("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  const status = engine.getStatus();
  assert.equal(status.isStalemate, true);
  assert.equal(status.isDraw, true);
  assert.equal(status.drawReason, "stalemate");
  assert.equal(status.winner, null);
  assert.equal(engine.getAllLegalMoves().length, 0);
});

test("castling kingside and queenside obey all legality rules", () => {
  const castleOk = new ChessEngine();
  castleOk.loadFEN("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  const kMoves = castleOk.getLegalMoves("e1").map((m) => m.to);
  assert.ok(kMoves.includes("g1"), "White kingside castling allowed");
  assert.ok(kMoves.includes("c1"), "White queenside castling allowed");

  const oo = castleOk.makeMove("e1", "g1");
  assert.ok(oo);
  assert.equal(oo.san, "O-O");
  assert.equal(castleOk.getBoard()[7][6]?.type, "k");
  assert.equal(castleOk.getBoard()[7][5]?.type, "r");

  // Undo restores king, rook, and both castling rights
  assert.ok(castleOk.undo());
  assert.equal(castleOk.toFEN(), "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");

  // Queenside castling
  const ooo = castleOk.makeMove("e1", "c1");
  assert.ok(ooo);
  assert.equal(ooo.san, "O-O-O");
  assert.equal(castleOk.getBoard()[7][2]?.type, "k");
  assert.equal(castleOk.getBoard()[7][3]?.type, "r");

  // Blocked when passing through attacked square (f1 attacked by rook on f8)
  const throughCheck = new ChessEngine();
  throughCheck.loadFEN("5r1k/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  const blockedTargets = throughCheck.getLegalMoves("e1").map((m) => m.to);
  assert.equal(blockedTargets.includes("g1"), false, "Cannot castle through check");
  assert.equal(blockedTargets.includes("c1"), true, "Queenside still legal");

  // Blocked when currently in check
  const inCheck = new ChessEngine();
  inCheck.loadFEN("4r2k/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  const inCheckTargets = inCheck.getLegalMoves("e1").map((m) => m.to);
  assert.equal(inCheckTargets.includes("g1"), false);
  assert.equal(inCheckTargets.includes("c1"), false);
});

test("en passant capture works and respects horizontal discovered-check pin", () => {
  const engine = new ChessEngine();
  assert.ok(engine.makeMove("e2", "e4"));
  assert.ok(engine.makeMove("a7", "a6"));
  assert.ok(engine.makeMove("e4", "e5"));
  assert.ok(engine.makeMove("d7", "d5"));

  const epTargets = engine.getLegalMoves("e5").map((m) => m.to);
  assert.ok(epTargets.includes("d6"), "En passant d6 available");
  const fenBefore = engine.toFEN();
  const move = engine.makeMove("e5", "d6");
  assert.ok(move);
  assert.equal(move.san, "exd6");
  assert.equal(engine.getBoard()[3][3], null, "Captured black pawn removed from d5");

  // Undo restores EP square & pawn
  assert.ok(engine.undo());
  assert.equal(engine.toFEN(), fenBefore);

  // Horizontal discovered-check edge case: King on a5, pawns d5/e5, black rook on h5
  const pinnedEP = new ChessEngine();
  pinnedEP.loadFEN("8/8/8/K2pP2r/8/8/8/4k3 w - d6 0 1");
  const pinnedTargets = pinnedEP.getLegalMoves("e5").map((m) => m.to);
  assert.equal(pinnedTargets.includes("d6"), false, "En passant leaving king in check is illegal");
});

test("pawn promotion supports all 4 piece choices and SAN notation", () => {
  for (const promo of ["q", "r", "b", "n"]) {
    const engine = new ChessEngine();
    engine.loadFEN("7k/P7/8/8/8/8/8/7K w - - 0 1");
    const m = engine.makeMove("a7", "a8", promo);
    assert.ok(m);
    const upper = promo.toUpperCase();
    assert.ok(m.san.includes(`=${upper}`), `SAN includes =${upper}, got ${m.san}`);
    assert.equal(engine.getBoard()[0][0]?.type, promo);
    assert.equal(engine.getBoard()[0][0]?.color, "w");
  }
});

test("pin enforcement prevents moving a pinned piece off the pin line", () => {
  const engine = new ChessEngine();
  engine.loadFEN("4r2k/8/8/8/8/8/4R3/4K3 w - - 0 1");
  const rookMoves = engine.getLegalMoves("e2");
  assert.ok(rookMoves.length > 0);
  for (const m of rookMoves) {
    assert.equal(m.to[0], "e", "Pinned rook may only move along e-file");
  }
});

test("draw rules detect insufficient material, 50-move clock, and threefold repetition", () => {
  const insuff = new ChessEngine();
  for (const fen of [
    "7k/8/8/8/8/8/8/7K w - - 0 1",
    "7k/8/8/8/8/8/5N2/7K w - - 0 1",
    "7k/8/8/8/8/8/5B2/7K w - - 0 1",
    "7k/4b3/8/8/8/8/5B2/7K w - - 0 1"
  ]) {
    insuff.loadFEN(fen);
    assert.equal(insuff.getStatus().isDraw, true, `Expected draw for ${fen}`);
    assert.equal(insuff.getStatus().drawReason, "insufficient_material");
  }

  const fifty = new ChessEngine();
  fifty.loadFEN("7k/8/8/8/8/8/4R3/7K w - - 100 60");
  assert.equal(fifty.getStatus().isDraw, true);
  assert.equal(fifty.getStatus().drawReason, "fifty_move");

  const rep = new ChessEngine();
  // Repeat starting position 3 times via Nf3/Nf6/Ng1/Ng8
  for (let i = 0; i < 2; i += 1) {
    assert.ok(rep.makeMove("g1", "f3"));
    assert.ok(rep.makeMove("g8", "f6"));
    assert.ok(rep.makeMove("f3", "g1"));
    assert.ok(rep.makeMove("f6", "g8"));
  }
  assert.equal(rep.getStatus().isDraw, true);
  assert.equal(rep.getStatus().drawReason, "threefold_repetition");
  assert.ok(rep.undo());
  assert.equal(rep.getStatus().isGameOver, false);
});

test("promoted same-color bishops are dead material, but opposite colors or knights are not", () => {
  for (const fen of [
    "7k/8/8/8/8/8/2B1B3/K7 w - - 0 1", // two same-color White bishops
    "7k/8/8/8/8/5b2/2B1B3/K7 w - - 0 1" // same square color on both sides
  ]) {
    const engine = new ChessEngine(fen);
    assert.equal(engine.isInsufficientMaterial(), true, fen);
    assert.equal(engine.getStatus().drawReason, "insufficient_material", fen);
  }
  for (const fen of [
    "7k/8/8/8/8/8/2BB4/K7 w - - 0 1", // bishops on both square colors
    "7k/8/8/8/8/8/2B1N3/K7 w - - 0 1", // bishop and knight
    "7k/8/8/8/8/8/2N1N3/K7 w - - 0 1", // two knights can mate cooperatively
    "7k/8/8/8/8/8/2B1B2P/K7 w - - 0 1" // pawn can promote
  ]) {
    const engine = new ChessEngine(fen);
    assert.equal(engine.isInsufficientMaterial(), false, fen);
  }
});

test("AI finds mate-in-1 and returns legal moves across all difficulties quickly", () => {
  const mateEngine = new ChessEngine();
  mateEngine.loadFEN("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
  const fenBefore = mateEngine.toFEN();

  for (const difficulty of ["easy", "medium", "hard"]) {
    const best = chooseBestMove(mateEngine, difficulty);
    assert.ok(best, `${difficulty} returns a move`);
    assert.equal(mateEngine.toFEN(), fenBefore, `${difficulty} does not mutate engine`);
    assert.equal(best.from, "a1");
    assert.equal(best.to, "a8", `${difficulty} finds Ra8# mate-in-1`);
  }

  // Opening/middlegame legality & speed check for hard (depth 3)
  const mid = new ChessEngine();
  mid.loadFEN("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R w KQkq - 0 5");
  const midBefore = mid.toFEN();
  const legalSet = new Set(mid.getAllLegalMoves().map((m) => `${m.from}${m.to}${m.promotion || ""}`));

  const t0 = performance.now();
  const hardMove = chooseBestMove(mid, "hard");
  const elapsed = performance.now() - t0;

  assert.ok(hardMove);
  assert.equal(mid.toFEN(), midBefore);
  assert.ok(legalSet.has(`${hardMove.from}${hardMove.to}${hardMove.promotion || ""}`));
  assert.ok(elapsed < 2000, `hard AI finished quickly (${elapsed.toFixed(1)}ms)`);

  // Terminal position returns null
  const done = new ChessEngine();
  done.loadFEN("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  assert.equal(chooseBestMove(done, "hard"), null);
});
