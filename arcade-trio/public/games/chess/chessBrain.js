import { ChessEngine } from "./chessEngine.js";
import { chooseBestMove } from "./chessAI.js";

/**
 * Thinks on a background thread so the board stays responsive, and falls back
 * to the main thread where module workers are missing or fail to load.
 */
export function createBrain() {
  let worker = null;
  let workerBroken = typeof Worker !== "function";
  let pending = null;
  let nextId = 1;

  function thinkHere({ moves, difficulty }) {
    const engine = new ChessEngine();
    for (const move of moves) engine.makeMove(move);
    return chooseBestMove(engine, difficulty);
  }

  function dropWorker() {
    worker?.terminate();
    worker = null;
  }

  function ensureWorker() {
    if (worker || workerBroken) return worker;
    try {
      worker = new Worker(new URL("./chessWorker.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => {
        if (!pending || data.id !== pending.id) return;
        const { resolve } = pending;
        pending = null;
        resolve(data.move);
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        workerBroken = true;
        dropWorker();
        if (!pending) return;
        const { resolve, job } = pending;
        pending = null;
        resolve(thinkHere(job));
      };
    } catch {
      workerBroken = true;
      worker = null;
    }
    return worker;
  }

  return {
    /** Resolves with a move, or null if the request was cancelled. */
    think(job) {
      this.cancel();
      const active = ensureWorker();
      if (!active) return Promise.resolve(thinkHere(job));
      return new Promise((resolve) => {
        pending = { id: nextId, resolve, job };
        active.postMessage({ id: nextId, ...job });
        nextId += 1;
      });
    },
    cancel() {
      if (!pending) return;
      const { resolve } = pending;
      pending = null;
      // A running search cannot be interrupted, so replace the thread.
      dropWorker();
      resolve(null);
    },
    destroy() {
      this.cancel();
      dropWorker();
    }
  };
}
