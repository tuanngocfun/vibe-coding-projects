import test from "node:test";
import assert from "node:assert/strict";
import { ChessEngine, INITIAL_FEN } from "../../public/games/chess/chessEngine.js";
import { chooseBestMove } from "../../public/games/chess/chessAI.js";
import { normalizeSave, toPgn } from "../../public/games/chess/chessSave.js";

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
  throughCheck.loadFEN("5rk1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
  const blockedTargets = throughCheck.getLegalMoves("e1").map((m) => m.to);
  assert.equal(blockedTargets.includes("g1"), false, "Cannot castle through check");
  assert.equal(blockedTargets.includes("c1"), true, "Queenside still legal");

  // Blocked when currently in check
  const inCheck = new ChessEngine();
  inCheck.loadFEN("4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1");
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

test("loadFEN rejects malformed or illegal positions without corrupting prior state", () => {
  const engine = new ChessEngine();
  assert.ok(engine.makeMove("e2", "e4"));
  const fenBefore = engine.toFEN();
  const moveCountBefore = engine.getHistory().length;

  const badFens = [
    "",
    null,
    123,
    "8/8/8/8/8/8/8/8 w -",                     // too few fields
    "7k/8/8/8/8/8/8/7K w - - 0 1 extra",       // too many fields
    "7k/8/8/8/8/8/7K w - - 0 1",               // only 7 ranks
    "7k/8/8/8/8/8/7/7K w - - 0 1",             // row width 7
    "7k/8/8/8/8/8/9/7K w - - 0 1",             // row digit 9
    "7k/8/8/8/8/8/7X/7K w - - 0 1",            // invalid piece char
    "7k/8/8/8/8/8/8/8 w - - 0 1",              // missing white king
    "8/8/8/8/8/8/8/7K w - - 0 1",              // missing black king
    "7k/8/8/8/8/8/8/K6K w - - 0 1",            // duplicate white king
    "k6k/8/8/8/8/8/8/7K w - - 0 1",            // duplicate black king
    "7k/8/8/8/8/8/8/7K x - - 0 1",             // invalid active color
    "7k/8/8/8/8/8/8/7K w X - 0 1",             // invalid castling char
    "7k/8/8/8/8/8/8/7K w KK - 0 1",            // duplicate castling char
    "7k/8/8/8/8/8/8/7K w - z9 0 1",            // invalid ep square
    "7k/8/8/8/8/8/8/7K w - e4 0 1",            // invalid ep rank for White
    "7k/8/8/8/8/8/8/7K b - e6 0 1",            // invalid ep rank for Black
    "7k/8/8/8/8/8/8/7K w - - -1 1",            // negative halfmove
    "7k/8/8/8/8/8/8/7K w - - abc 1",           // non-numeric halfmove
    "7k/8/8/8/8/8/8/7K w - - 0x 1",            // trailing chars halfmove
    "7k/8/8/8/8/8/8/7K w - - 0 0",             // zero fullmove
    "7k/8/8/8/8/8/8/7K w - - 0 1.5",           // float fullmove
    "7k/6Q1/8/8/8/8/8/7K w - - 0 1",           // opponent king capturable
    "7k/7K/8/8/8/8/8/8 w - - 0 1",             // adjacent kings
    "8/8/8/3kP3/8/8/8/4K3 w - d6 0 1",         // EP capturing Black king
    "8/8/8/3qP3/8/8/8/4k2K w - d6 0 1",        // EP capturing Black queen
    "8/8/8/3PP3/8/8/8/4k2K w - d6 0 1",        // EP behind square has own pawn
    "8/8/3n4/3pP3/8/8/8/4k2K w - d6 0 1",      // EP target square occupied
    "8/3p4/8/3pP3/8/8/8/4k2K w - d6 0 1",      // EP origin square occupied
    "8/8/8/3pP3/8/8/8/4k2K w - d6 1 1",        // nonzero halfmove with EP set
    "7k/8/8/8/8/8/8/P6K w - - 0 1",            // white pawn on rank 1
    "p6k/8/8/8/8/8/8/7K w - - 0 1",            // black pawn on rank 8
    "7k/8/8/8/8/8/8/4K3 w K - 0 1",            // K castling without Rh1
    "7k/8/8/8/8/8/8/4K3 w Q - 0 1",            // Q castling without Ra1
    "4k3/8/8/8/8/8/8/7K b k - 0 1",            // k castling without rh8
    "4k3/8/8/8/8/8/8/7K b q - 0 1",            // q castling without ra8
    "r3k2r/8/8/8/8/8/8/4K2R w Q - 0 1",        // Q castling missing Ra1
    "7k/PPPPPPPP/P7/8/8/8/8/7K w - - 0 1",     // 9 white pawns
    "7k/pppppppp/p7/8/8/8/8/7K b - - 0 1",     // 9 black pawns
    "7k/8/8/8/8/8/8/7K w - - 01 1",            // leading zero halfmove
    "7k/8/8/8/8/8/8/7K w - - 0 01",            // leading zero fullmove
    "7k/8/8/8/8/8/8/7K\tw - - 0 1",            // tab separator
    "7k/8/8/8/8/8/8/7K w - -\n0 1",            // newline separator
    "7k/8/8/8/8/8/8/7K  w - - 0 1",            // double space separator
  ];

  for (const fen of badFens) {
    assert.throws(
      () => engine.loadFEN(fen),
      /Invalid FEN/,
      `Expected loadFEN to reject ${JSON.stringify(fen)}`
    );
    assert.equal(engine.toFEN(), fenBefore, `Prior FEN preserved after ${JSON.stringify(fen)}`);
    assert.equal(engine.getHistory().length, moveCountBefore, `Prior history preserved after ${JSON.stringify(fen)}`);
    assert.equal(engine.getTurn(), "b", `Prior turn preserved after ${JSON.stringify(fen)}`);
  }
});

test("AI finds mate-in-1 and returns legal moves across all difficulties quickly", () => {
  const mateEngine = new ChessEngine();
  mateEngine.loadFEN("6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1");
  const fenBefore = mateEngine.toFEN();

  for (const difficulty of ["easy", "medium", "hard", "expert"]) {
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

  // Terminal positions (stalemate and checkmate) return null without mutating state
  const stalemate = new ChessEngine("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
  const stalemateFen = stalemate.toFEN();
  assert.equal(chooseBestMove(stalemate, "hard"), null);
  assert.equal(stalemate.toFEN(), stalemateFen);

  const checkmate = new ChessEngine("R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1");
  const checkmateFen = checkmate.toFEN();
  assert.equal(chooseBestMove(checkmate, "hard"), null);
  assert.equal(checkmate.toFEN(), checkmateFen);
});

test("AI avoids mate delivered on the 100th halfmove (50-move rule)", () => {
  const engine = new ChessEngine("6k1/5ppp/8/8/8/8/8/R5K1 b - - 98 50");
  const fenBefore = engine.toFEN();
  for (let i = 0; i < 10; i += 1) {
    const move = chooseBestMove(engine, "hard");
    assert.ok(move);
    assert.equal(engine.toFEN(), fenBefore);
    assert.notEqual(
      `${move.from}${move.to}`,
      "g8h8",
      "must not walk into Ra8# on halfmove 100"
    );
  }
});

test("Expert finds a mate in two, respects its time budget and leaves the position untouched", () => {
  // White: Rh1-h7 cuts off the 7th rank, then the other rook mates on the 8th.
  const engine = new ChessEngine("6k1/8/8/8/8/8/R7/1R4K1 w - - 0 1");
  const fen = engine.toFEN();
  const first = chooseBestMove(engine, "expert", { timeMs: 3000 });
  assert.equal(engine.toFEN(), fen);
  engine.makeMove(first);
  const reply = engine.getAllLegalMoves()[0];
  engine.makeMove(reply);
  engine.makeMove(chooseBestMove(engine, "expert", { timeMs: 3000 }));
  assert.equal(engine.getStatus().isCheckmate, true);

  const middlegame = new ChessEngine("r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 8");
  const before = middlegame.toFEN();
  const started = Date.now();
  assert.ok(chooseBestMove(middlegame, "expert", { timeMs: 250 }));
  assert.ok(Date.now() - started < 1000, "aborts close to the budget");
  assert.equal(middlegame.toFEN(), before, "an aborted search must unwind every move");
});

test("Expert beats Medium", () => {
  const engine = new ChessEngine();
  for (let ply = 0; ply < 160 && !engine.getStatus().isGameOver; ply += 1) {
    const move = engine.getTurn() === "w"
      ? chooseBestMove(engine, "expert", { timeMs: 60 })
      : chooseBestMove(engine, "medium");
    assert.ok(engine.makeMove(move));
  }
  const status = engine.getStatus();
  const ahead = status.isCheckmate ? status.winner === "w" : engine.getMaterialAdvantage() >= 3;
  assert.ok(ahead, `Expert should be winning, got ${JSON.stringify({ winner: status.winner, material: engine.getMaterialAdvantage(), draw: status.drawReason })}`);
});

test("autosave accepts only legal, unfinished games", () => {
  const good = normalizeSave({ schemaVersion: 1, moves: [{ from: "e2", to: "e4" }], mode: "local", difficulty: "godlike" });
  assert.deepEqual(good.moves, [{ from: "e2", to: "e4" }]);
  assert.equal(good.mode, "local");
  assert.equal(good.difficulty, "medium");
  assert.equal(normalizeSave({ schemaVersion: 1, moves: [{ from: "e2", to: "e5" }] }), null, "illegal move");
  assert.equal(normalizeSave({ schemaVersion: 1, moves: [] }), null);
  const foolsMate = [["f2", "f3"], ["e7", "e5"], ["g2", "g4"], ["d8", "h4"]].map(([from, to]) => ({ from, to }));
  assert.equal(normalizeSave({ schemaVersion: 1, moves: foolsMate }), null, "finished game");
});

test("PGN export carries tags, move numbers and the result", () => {
  const engine = new ChessEngine();
  for (const [from, to] of [["f2", "f3"], ["e7", "e5"], ["g2", "g4"], ["d8", "h4"]]) engine.makeMove(from, to);
  const pgn = toPgn(engine.getHistory(), { white: "You", black: "AI", result: "0-1", date: new Date(2026, 0, 5) });
  assert.match(pgn, /\[Date "2026\.01\.05"\]/);
  assert.match(pgn, /\n\n1\. f3 e5 2\. g4 Qh4# 0-1\n$/);
});

test("saved games cannot continue past a drawn position", () => {
  const shuffle = ["g1f3", "g8f6", "f3g1", "f6g8"];
  const save = (moves) => ({ schemaVersion: 1, moves: moves.map((uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) })) });
  assert.ok(normalizeSave(save([...shuffle, ...shuffle.slice(0, 3)])), "still open one ply earlier");
  assert.equal(normalizeSave(save([...shuffle, ...shuffle, "e2e4"])), null);
});

test("saved games keep whether Expert played every AI move, and older saves do not claim it", () => {
  const base = { schemaVersion: 1, moves: [{ from: "e2", to: "e4" }], difficulty: "expert" };
  assert.equal(normalizeSave({ ...base, expertOnly: true }).expertOnly, true);
  assert.equal(normalizeSave(base).expertOnly, false);
});
