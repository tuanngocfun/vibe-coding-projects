import { ChessEngine } from "./chessEngine.js";
import { chooseBestMove } from "./chessAI.js";

// Replaying the game, not just loading its position, keeps the repetition count.
self.onmessage = ({ data }) => {
  const engine = new ChessEngine();
  for (const move of data.moves) engine.makeMove(move);
  self.postMessage({ id: data.id, move: chooseBestMove(engine, data.difficulty) });
};
