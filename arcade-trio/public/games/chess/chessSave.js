import { createSlot } from "../../js/persist.js";
import { ChessEngine } from "./chessEngine.js";

const SAVE_KEY = "arcade-trio:chess:v1";
export const DIFFICULTIES = Object.freeze(["easy", "medium", "hard", "expert"]);

/** Accept a save only if every move in it is legal and the game is still open. */
export function normalizeSave(raw) {
  if (raw?.schemaVersion !== 1 || !Array.isArray(raw.moves) || raw.moves.length === 0) return null;
  const engine = new ChessEngine();
  const moves = [];
  for (const move of raw.moves) {
    // Moves stay generatable after a draw, so check before each one.
    if (engine.getStatus().isGameOver) return null;
    const played = engine.makeMove(move?.from, move?.to, move?.promotion);
    if (!played) return null;
    moves.push(slimMove(played));
  }
  if (engine.getStatus().isGameOver) return null;
  return {
    schemaVersion: 1,
    moves,
    mode: raw.mode === "local" ? "local" : "ai",
    difficulty: DIFFICULTIES.includes(raw.difficulty) ? raw.difficulty : "medium",
    humanColor: raw.humanColor === "b" ? "b" : "w",
    casual: raw.casual === true,
    assisted: raw.assisted === true,
    expertOnly: raw.expertOnly === true
  };
}

export function slimMove({ from, to, promotion }) {
  return promotion ? { from, to, promotion } : { from, to };
}

export function createSaveSlot() {
  return createSlot(SAVE_KEY, normalizeSave);
}

export function toPgn(history, { white, black, result, date = new Date() }) {
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join(".");
  const tags = [["Event", "After Hours Arcade"], ["Site", "After Hours Arcade"], ["Date", stamp], ["Round", "-"], ["White", white], ["Black", black], ["Result", result]];
  const text = [
    ...history.map((move, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${move.san}` : move.san)),
    result
  ].join(" ");
  return `${tags.map(([name, value]) => `[${name} "${value}"]`).join("\n")}\n\n${text}\n`;
}
