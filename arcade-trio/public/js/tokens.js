import { createSlot } from "./persist.js";

const TOKENS_KEY = "arcade-trio:tokens:v1";

/** Collectible arcade tokens. Earned by play only; `secret` hides the goal until found. */
export const TOKENS = Object.freeze([
  { id: "tetris-four", game: "tetris", stamp: "4", name: "Four at Once", goal: "Clear four lines with one piece" },
  { id: "tetris-b2b", game: "tetris", stamp: "B2B", name: "Back to Back", goal: "Score two Tetrises in a row" },
  { id: "tetris-fifty", game: "tetris", stamp: "50", name: "Fifty Down", goal: "Clear 50 lines in one Marathon" },
  { id: "tetris-sprint", game: "tetris", stamp: "40L", name: "Sprinter", goal: "Finish a 40-line Sprint" },
  { id: "alien-boss", game: "alien-shooter", stamp: "MK1", name: "Mothership Down", goal: "Destroy a Mothership" },
  { id: "alien-flawless", game: "alien-shooter", stamp: "0", name: "Untouched", goal: "Clear a wave without being hit" },
  { id: "alien-chain", game: "alien-shooter", stamp: "×20", name: "Chain of Twenty", goal: "Chain 20 kills" },
  { id: "alien-deep", game: "alien-shooter", stamp: "W10", name: "Deep Sector", goal: "Reach wave 10" },
  { id: "chess-win", game: "chess", stamp: "1–0", name: "First Win", goal: "Beat the AI" },
  { id: "chess-quick", game: "chess", stamp: "25", name: "Miniature", goal: "Beat the AI in 25 moves or fewer" },
  { id: "chess-expert", game: "chess", stamp: "EX", name: "Expert Slayer", goal: "Beat Expert without hints or undo" },
  { id: "chess-under", game: "chess", stamp: "=N", name: "Less Is More", goal: "Promote a pawn to something other than a queen", secret: true },
  { id: "tide-500", game: "tidewall", stamp: "500", name: "Half a Kilometre", goal: "Run 500 m along the Tidewall" },
  { id: "tide-floats", game: "tidewall", stamp: "×100", name: "Glass Collector", goal: "Gather 100 floats in one run" },
  { id: "tide-corners", game: "tidewall", stamp: "90°", name: "Ten Corners", goal: "Take 10 corners in one run" },
  { id: "hockey-win", game: "glide-hockey", stamp: "7", name: "First to Seven", goal: "Beat the AI at Glide Hockey" },
  { id: "hockey-hot", game: "glide-hockey", stamp: "HOT", name: "Hot Puck", goal: "Keep a rally going for eight hits" },
  { id: "hockey-hard", game: "glide-hockey", stamp: "H", name: "Cold Hands", goal: "Beat the AI on Hard" },
  { id: "sign-first", game: "signwright", stamp: "ON", name: "Apprentice", goal: "Light a bulb in Signwright" },
  { id: "sign-all", game: "signwright", stamp: "10", name: "Shift Over", goal: "Solve all ten Signwright levels" },
  { id: "sign-self", game: "signwright", stamp: "I", name: "Self Made", goal: "Become the bulb yourself", secret: true },
  { id: "quarter-first", game: "quarter-turn", stamp: "¼", name: "First Lamp", goal: "Finish a Quarter Turn building" },
  { id: "quarter-par", game: "quarter-turn", stamp: "PAR", name: "No Wasted Turns", goal: "Finish building 4 or later in the fewest turns" },
  { id: "quarter-all", game: "quarter-turn", stamp: "8", name: "City of Lamps", goal: "Finish all eight buildings" }
].map(Object.freeze));

const TOKEN_IDS = new Set(TOKENS.map((token) => token.id));

function normalizeTokens(raw) {
  const earned = {};
  if (raw?.earned && typeof raw.earned === "object") {
    for (const [id, at] of Object.entries(raw.earned)) {
      if (TOKEN_IDS.has(id) && Number.isFinite(at)) earned[id] = at;
    }
  }
  return { schemaVersion: 1, earned };
}

export function createTokens({ onAward } = {}) {
  const slot = createSlot(TOKENS_KEY, normalizeTokens);
  return {
    has(id) {
      return id in slot.read().earned;
    },
    count() {
      return Object.keys(slot.read().earned).length;
    },
    award(id) {
      const state = slot.read();
      if (!TOKEN_IDS.has(id) || id in state.earned) return false;
      slot.write({ earned: { ...state.earned, [id]: Date.now() } });
      onAward?.(TOKENS.find((token) => token.id === id));
      return true;
    }
  };
}
