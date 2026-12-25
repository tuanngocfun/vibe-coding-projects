import { ChessEngine } from "./chessEngine.js";
import { chooseBestMove } from "./chessAI.js";

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];
const PROMO_CHOICES = [
  { type: "q", label: "Queen" },
  { type: "r", label: "Rook" },
  { type: "b", label: "Bishop" },
  { type: "n", label: "Knight" },
];

/**
 * Crisp Staunton-inspired custom inline SVG chess pieces (45×45 viewBox).
 * Independent of OS/system fonts so headless Chromium and every desktop
 * render identical, high-contrast pieces.
 */
function pieceSVG(color, type) {
  const isWhite = color === "w";
  const fill = isWhite ? "#fbf6ea" : "#1b1f29";
  const stroke = isWhite ? "#1c1814" : "#efe3ca";
  const detail = isWhite ? "#3a3026" : "#e5d5b5";
  const strokeW = isWhite ? "1.7" : "1.35";

  switch (type) {
    case "p":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
          fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M15.5 34.5h14" fill="none" stroke="${detail}" stroke-width="1.2" stroke-linecap="round" opacity="${isWhite ? "0.3" : "0.55"}"/>
      </svg>`;
    case "r":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <g fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5"/>
          <path d="M34 14l-3 3H14l-3-3"/>
          <path d="M31 17v12.5H14V17"/>
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/>
        </g>
        <path d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23"
          fill="none" stroke="${detail}" stroke-width="1.15" stroke-linejoin="round" opacity="${isWhite ? "0.55" : "0.75"}"/>
      </svg>`;
    case "n":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <g fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/>
          <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/>
        </g>
        <circle cx="9.2" cy="25.5" r="0.9" fill="${detail}"/>
        <path d="M15 15.5a0.9 1.4 30 1 1 -1.2 -0.6a0.9 1.4 30 1 1 1.2 0.6z" fill="${detail}"/>
        <path d="M24.5 10.4c8.5 1.8 12.2 8.2 12 27.6" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round" opacity="${isWhite ? "0.35" : "0.7"}"/>
      </svg>`;
    case "b":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <g fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z"/>
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/>
          <circle cx="22.5" cy="8" r="2.5"/>
        </g>
        <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5"
          fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round" opacity="${isWhite ? "0.75" : "0.9"}"/>
      </svg>`;
    case "q":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <g fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="6" cy="12" r="2.2"/>
          <circle cx="14" cy="9" r="2.2"/>
          <circle cx="22.5" cy="8" r="2.2"/>
          <circle cx="31" cy="9" r="2.2"/>
          <circle cx="39" cy="12" r="2.2"/>
          <path d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"/>
          <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/>
        </g>
        <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"
          fill="none" stroke="${detail}" stroke-width="1.25" stroke-linecap="round" opacity="${isWhite ? "0.65" : "0.85"}"/>
      </svg>`;
    case "k":
      return `<svg viewBox="0 0 45 45" class="chess-piece-svg" aria-hidden="true" focusable="false">
        <g fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none"/>
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/>
          <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"/>
        </g>
        <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0"
          fill="none" stroke="${detail}" stroke-width="1.25" stroke-linecap="round" opacity="${isWhite ? "0.65" : "0.85"}"/>
      </svg>`;
    default:
      return "";
  }
}

const PIECE_NAMES = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const DRAW_LABELS = {
  stalemate: "Stalemate",
  insufficient_material: "Insufficient Material",
  fifty_move: "50-Move Rule",
  threefold_repetition: "Threefold Repetition",
};

function safeStats(storage) {
  try {
    const stats = storage?.getStats?.();
    const chess = stats?.chess || {};
    return {
      wins: Number(chess.wins) || 0,
      draws: Number(chess.draws) || 0,
      losses: Number(chess.losses) || 0,
    };
  } catch {
    return { wins: 0, draws: 0, losses: 0 };
  }
}

function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function mount(container, ctx = {}) {
  const sound = ctx.sound || null;
  const storage = ctx.storage || null;
  const onStatsChange = typeof ctx.onStatsChange === "function" ? ctx.onStatsChange : null;

  const engine = new ChessEngine();

  let unmounted = false;
  let rafId = null;
  let aiTimerId = null;
  let aiGeneration = 0;
  let aiThinking = false;

  // Game configuration
  let mode = "ai";           // "ai" | "local"
  let difficulty = "medium"; // "easy" | "medium" | "hard"
  let humanColor = "w";      // "w" | "b"
  let flipped = false;

  // Selection & modal state
  let selectedSq = null;
  let legalTargets = [];     // moves from selectedSq
  let pendingPromotion = null; // { from, to, color }
  let promoWasOpen = false;
  let promoReturnSq = null;
  let recordedCurrentGame = false;
  // Once a human has played both sides, the game says nothing about the AI match
  // record. It stays casual until New Game, whatever mode it finishes in.
  let casualGame = false;

  function playSound(name) {
    try {
      sound?.play?.(name);
    } catch {
      // Ignore sound errors
    }
  }

  function cancelPendingAI() {
    aiGeneration += 1;
    if (aiTimerId !== null) {
      clearTimeout(aiTimerId);
      aiTimerId = null;
    }
    aiThinking = false;
  }

  function getAIColor() {
    return humanColor === "w" ? "b" : "w";
  }

  function isHumanTurn() {
    if (mode === "local") return true;
    return engine.getTurn() === humanColor;
  }

  function buildShell() {
    container.innerHTML = `
      <div class="chess-view">
        <div class="chess-layout">
          <div class="chess-board-column">
            <div class="chess-player-bar chess-opponent-bar" data-role="top-bar">
              <div class="chess-player-meta">
                <span class="chess-color-dot" data-role="top-dot"></span>
                <span class="chess-player-name" data-role="top-name">Black (AI)</span>
              </div>
              <div class="chess-captured-row" data-role="top-captured"></div>
            </div>

            <div class="chess-board-frame">
              <div class="chess-board" data-testid="chess-board" role="grid" aria-label="Chess board"></div>
              <div class="chess-promotion-backdrop" data-role="promo-backdrop" hidden>
                <div class="chess-promotion-modal" data-testid="chess-promotion-modal" role="dialog" aria-modal="true" aria-label="Choose promotion piece">
                  <div class="chess-promotion-title">Promote pawn to</div>
                  <div class="chess-promotion-choices" data-role="promo-choices"></div>
                  <button type="button" class="chess-btn chess-btn-ghost chess-promo-cancel" data-action="cancel-promo">Cancel</button>
                </div>
              </div>
            </div>

            <div class="chess-player-bar chess-self-bar" data-role="bottom-bar">
              <div class="chess-player-meta">
                <span class="chess-color-dot" data-role="bottom-dot"></span>
                <span class="chess-player-name" data-role="bottom-name">White (You)</span>
              </div>
              <div class="chess-captured-row" data-role="bottom-captured"></div>
            </div>
          </div>

          <aside class="chess-panel" aria-label="Chess controls and history">
            <div class="chess-panel-header">
              <h2 class="chess-title">Chess</h2>
              <div class="chess-record-badge" data-testid="chess-record" aria-label="Local record vs AI">
                <span class="rec-item rec-w" title="Wins">W <strong data-role="rec-w">0</strong></span>
                <span class="rec-sep">/</span>
                <span class="rec-item rec-d" title="Draws">D <strong data-role="rec-d">0</strong></span>
                <span class="rec-sep">/</span>
                <span class="rec-item rec-l" title="Losses">L <strong data-role="rec-l">0</strong></span>
              </div>
            </div>

            <div class="chess-status" data-testid="chess-status" role="status" aria-live="polite"></div>

            <div class="chess-control-group">
              <div class="chess-control-label">Mode</div>
              <div class="chess-segmented" role="group" aria-label="Game mode">
                <button type="button" class="chess-seg-btn" data-mode="ai">vs AI</button>
                <button type="button" class="chess-seg-btn" data-mode="local">2P Local</button>
              </div>
            </div>

            <div class="chess-control-group" data-role="difficulty-group">
              <div class="chess-control-label">Difficulty</div>
              <div class="chess-segmented" role="group" aria-label="AI difficulty">
                <button type="button" class="chess-seg-btn" data-difficulty="easy">Easy</button>
                <button type="button" class="chess-seg-btn" data-difficulty="medium">Medium</button>
                <button type="button" class="chess-seg-btn" data-difficulty="hard">Hard</button>
              </div>
            </div>

            <div class="chess-control-group" data-role="side-group">
              <div class="chess-control-label">Play As</div>
              <div class="chess-segmented" role="group" aria-label="Play as color">
                <button type="button" class="chess-seg-btn" data-play-as="w">White</button>
                <button type="button" class="chess-seg-btn" data-play-as="b">Black</button>
              </div>
            </div>

            <div class="chess-actions">
              <button type="button" class="chess-btn chess-btn-primary" data-action="new-game">New Game</button>
              <button type="button" class="chess-btn" data-action="undo">Undo</button>
              <button type="button" class="chess-btn" data-action="flip">Flip Board</button>
            </div>

            <div class="chess-history-section">
              <div class="chess-history-header">
                <span>Moves</span>
                <span class="chess-ply-count" data-role="ply-count">0 plies</span>
              </div>
              <div class="chess-moves" data-testid="chess-moves" aria-label="Move history"></div>
            </div>
          </aside>
        </div>
      </div>
    `;
  }

  buildShell();

  const root = container.querySelector(".chess-view");
  const boardEl = root.querySelector('[data-testid="chess-board"]');
  const statusEl = root.querySelector('[data-testid="chess-status"]');
  const movesEl = root.querySelector('[data-testid="chess-moves"]');
  const plyCountEl = root.querySelector('[data-role="ply-count"]');
  const promoBackdrop = root.querySelector('[data-role="promo-backdrop"]');
  const promoChoicesEl = root.querySelector('[data-role="promo-choices"]');
  const recWEl = root.querySelector('[data-role="rec-w"]');
  const recDEl = root.querySelector('[data-role="rec-d"]');
  const recLEl = root.querySelector('[data-role="rec-l"]');
  const topDotEl = root.querySelector('[data-role="top-dot"]');
  const topNameEl = root.querySelector('[data-role="top-name"]');
  const topCapEl = root.querySelector('[data-role="top-captured"]');
  const bottomDotEl = root.querySelector('[data-role="bottom-dot"]');
  const bottomNameEl = root.querySelector('[data-role="bottom-name"]');
  const bottomCapEl = root.querySelector('[data-role="bottom-captured"]');
  const diffGroupEl = root.querySelector('[data-role="difficulty-group"]');
  const sideGroupEl = root.querySelector('[data-role="side-group"]');
  const undoBtn = root.querySelector('[data-action="undo"]');

  function handleMoveSound(move, status) {
    if (status.isCheckmate) {
      if (mode === "ai") {
        playSound(status.winner === humanColor ? "win" : "gameover");
      } else {
        playSound("win");
      }
      return;
    }
    if (status.isDraw) {
      playSound("move");
      return;
    }
    if (move.check || status.inCheck) {
      playSound("check");
    } else if (move.captured) {
      playSound("capture");
    } else {
      playSound("move");
    }
  }

  function recordOutcomeIfNeeded(status) {
    if (mode !== "ai" || casualGame || !status.isGameOver || recordedCurrentGame) return;
    recordedCurrentGame = true;
    let result = "draw";
    if (status.isCheckmate) {
      result = status.winner === humanColor ? "win" : "loss";
    }
    try {
      storage?.recordChess?.(result);
    } catch {
      // Ignore storage error
    }
    try {
      onStatsChange?.();
    } catch {
      // Ignore callback error
    }
  }

  function renderRecord() {
    const rec = safeStats(storage);
    recWEl.textContent = String(rec.wins);
    recDEl.textContent = String(rec.draws);
    recLEl.textContent = String(rec.losses);
  }

  function renderCapturedIcons(pieces, capturedPieceColor, advantage) {
    const icons = pieces
      .map(
        (type) =>
          `<span class="chess-cap-piece" title="${PIECE_NAMES[type] || type}">${pieceSVG(capturedPieceColor, type)}</span>`
      )
      .join("");
    const diffHtml = advantage > 0 ? `<span class="chess-mat-diff">+${advantage}</span>` : "";
    return icons + diffHtml;
  }

  function renderPlayerBars(status) {
    const topColor = flipped ? "w" : "b";
    const bottomColor = flipped ? "b" : "w";

    function labelFor(color) {
      const side = color === "w" ? "White" : "Black";
      if (mode === "local") return side;
      return color === humanColor ? `${side} (You)` : `${side} (AI)`;
    }

    const matAdv = status.materialAdvantage;
    const topPieces = topColor === "w" ? status.capturedByWhite : status.capturedByBlack;
    const bottomPieces = bottomColor === "w" ? status.capturedByWhite : status.capturedByBlack;
    const topCapturedColor = topColor === "w" ? "b" : "w";
    const bottomCapturedColor = bottomColor === "w" ? "b" : "w";
    const topAdv = topColor === "w" ? matAdv : -matAdv;
    const bottomAdv = bottomColor === "w" ? matAdv : -matAdv;

    topDotEl.className = `chess-color-dot is-${topColor}`;
    topNameEl.textContent = labelFor(topColor);
    topCapEl.innerHTML = renderCapturedIcons(topPieces, topCapturedColor, topAdv);

    bottomDotEl.className = `chess-color-dot is-${bottomColor}`;
    bottomNameEl.textContent = labelFor(bottomColor);
    bottomCapEl.innerHTML = renderCapturedIcons(bottomPieces, bottomCapturedColor, bottomAdv);
  }

  function renderStatus(status) {
    const turnName = status.turn === "w" ? "White" : "Black";
    statusEl.className = "chess-status";

    if (status.isCheckmate) {
      const winnerName = status.winner === "w" ? "White" : "Black";
      statusEl.classList.add("is-mate");
      let suffix = `${winnerName} wins`;
      if (mode === "ai") {
        suffix = status.winner === humanColor ? "You win!" : "AI wins!";
      }
      statusEl.innerHTML = `<span class="status-badge">Checkmate</span><span class="status-text">${escapeHTML(suffix)}</span>`;
      return;
    }

    if (status.isDraw) {
      const reason = DRAW_LABELS[status.drawReason] || "Draw";
      statusEl.classList.add("is-draw");
      statusEl.innerHTML = `<span class="status-badge">Draw</span><span class="status-text">${escapeHTML(reason)}</span>`;
      return;
    }

    if (aiThinking && mode === "ai") {
      statusEl.classList.add("is-thinking");
      statusEl.innerHTML = `<span class="status-dot thinking"></span><span class="status-text">${escapeHTML(turnName)} to move — AI thinking…</span>`;
      return;
    }

    if (status.inCheck) {
      statusEl.classList.add("is-check");
      statusEl.innerHTML = `<span class="status-badge is-danger">Check</span><span class="status-text">${escapeHTML(turnName)} is in check</span>`;
      return;
    }

    const turnDot = status.turn === "w" ? "dot-w" : "dot-b";
    statusEl.innerHTML = `<span class="status-dot ${turnDot}"></span><span class="status-text">${escapeHTML(turnName)} to move</span>`;
  }

  function renderControls(status) {
    root.querySelectorAll("[data-mode]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-mode") === mode);
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-mode") === mode));
    });
    root.querySelectorAll("[data-difficulty]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-difficulty") === difficulty);
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-difficulty") === difficulty));
      btn.disabled = mode !== "ai";
    });
    root.querySelectorAll("[data-play-as]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-play-as") === humanColor);
      btn.setAttribute("aria-pressed", String(btn.getAttribute("data-play-as") === humanColor));
      btn.disabled = mode !== "ai";
    });

    diffGroupEl.classList.toggle("is-disabled", mode !== "ai");
    sideGroupEl.classList.toggle("is-disabled", mode !== "ai");

    // A completed AI match is already in the persistent record. Finalize it
    // rather than allowing the same match to be counted again after an undo.
    undoBtn.disabled = recordedCurrentGame || status.moveCount === 0 ||
      (mode === "ai" && humanColor === "b" && status.moveCount === 1 && !status.isGameOver);
    undoBtn.title = recordedCurrentGame ? "Start a new game to play again; this result is recorded." : "Undo move";
  }

  function renderBoard(status) {
    const board = engine.getBoard();
    const lastMove = engine.getLastMove();
    const checkSq = status.inCheck ? engine.findKing(status.turn) : null;

    const targetMap = new Map();
    for (let i = 0; i < legalTargets.length; i += 1) {
      const m = legalTargets[i];
      if (!targetMap.has(m.to)) {
        targetMap.set(m.to, { capture: Boolean(m.capture) });
      }
    }

    const rowIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    const colIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

    const frag = document.createDocumentFragment();

    for (let vr = 0; vr < 8; vr += 1) {
      const r = rowIndices[vr];
      const rowEl = document.createElement("div");
      rowEl.className = "chess-row";
      rowEl.setAttribute("role", "row");
      for (let vc = 0; vc < 8; vc += 1) {
        const c = colIndices[vc];
        const sq = FILES[c] + RANKS[r];
        const isLight = (r + c) % 2 === 0;
        const piece = board[r][c];

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `chess-square ${isLight ? "is-light" : "is-dark"}`;
        btn.setAttribute("data-square", sq);
        btn.setAttribute("role", "gridcell");

        if (lastMove && lastMove.from === sq) btn.classList.add("is-last-from");
        if (lastMove && lastMove.to === sq) btn.classList.add("is-last-to");
        if (selectedSq === sq) btn.classList.add("is-selected");
        if (checkSq === sq) btn.classList.add("is-check");

        const targetInfo = targetMap.get(sq);
        if (targetInfo) {
          btn.classList.add(targetInfo.capture ? "is-capture" : "is-legal");
        }

        const pieceDesc = piece ? `${piece.color === "w" ? "White" : "Black"} ${PIECE_NAMES[piece.type]}` : "empty";
        btn.setAttribute("aria-label", `${sq} ${pieceDesc}`);

        // Rank & file edge labels
        if (vc === 0) {
          const rankLabel = document.createElement("span");
          rankLabel.className = "chess-coord chess-coord-rank";
          rankLabel.setAttribute("aria-hidden", "true");
          rankLabel.textContent = RANKS[r];
          btn.appendChild(rankLabel);
        }
        if (vr === 7) {
          const fileLabel = document.createElement("span");
          fileLabel.className = "chess-coord chess-coord-file";
          fileLabel.setAttribute("aria-hidden", "true");
          fileLabel.textContent = FILES[c];
          btn.appendChild(fileLabel);
        }

        if (piece) {
          const pieceEl = document.createElement("span");
          pieceEl.className = `chess-piece is-${piece.color}`;
          pieceEl.setAttribute("data-piece", piece.code);
          pieceEl.innerHTML = pieceSVG(piece.color, piece.type);
          btn.appendChild(pieceEl);
        }

        if (targetInfo) {
          const hint = document.createElement("span");
          hint.className = targetInfo.capture ? "chess-capture-ring" : "chess-move-dot";
          hint.setAttribute("aria-hidden", "true");
          btn.appendChild(hint);
        }

        rowEl.appendChild(btn);
      }
      frag.appendChild(rowEl);
    }

    const focusedSq = boardEl.contains(document.activeElement)
      ? document.activeElement.getAttribute("data-square")
      : null;

    boardEl.innerHTML = "";
    boardEl.appendChild(frag);

    if (!pendingPromotion && focusedSq) {
      boardEl.querySelector(`[data-square="${focusedSq}"]`)?.focus({ preventScroll: true });
    }
  }

  function renderMoves() {
    const history = engine.getHistory();
    plyCountEl.textContent = `${history.length} ${history.length === 1 ? "ply" : "plies"}`;

    if (history.length === 0) {
      movesEl.innerHTML = `<div class="chess-moves-empty">No moves yet. White to open.</div>`;
      return;
    }

    let html = "";
    for (let i = 0; i < history.length; i += 2) {
      const moveNum = Math.floor(i / 2) + 1;
      const whiteMove = history[i];
      const blackMove = history[i + 1];
      const wLatest = i === history.length - 1 ? " is-latest" : "";
      const bLatest = i + 1 === history.length - 1 ? " is-latest" : "";
      html += `<div class="chess-move-row">`;
      html += `<span class="chess-move-num">${moveNum}.</span>`;
      html += `<span class="chess-move-ply${wLatest}" data-ply="${i + 1}">${escapeHTML(whiteMove.san)}</span>`;
      if (blackMove) {
        html += `<span class="chess-move-ply${bLatest}" data-ply="${i + 2}">${escapeHTML(blackMove.san)}</span>`;
      } else {
        html += `<span class="chess-move-ply is-empty"></span>`;
      }
      html += `</div>`;
    }

    movesEl.innerHTML = html;
    // Keep latest move visible inside scrollable list
    movesEl.scrollTop = movesEl.scrollHeight;
  }

  function renderPromotionModal() {
    if (!pendingPromotion) {
      promoBackdrop.hidden = true;
      if (promoWasOpen) {
        promoWasOpen = false;
        const restoreSq = promoReturnSq;
        promoReturnSq = null;
        if (restoreSq) {
          boardEl.querySelector(`[data-square="${restoreSq}"]`)?.focus({ preventScroll: true });
        }
      }
      return;
    }

    const opening = !promoWasOpen;
    if (opening) {
      promoWasOpen = true;
      promoReturnSq = (boardEl.contains(document.activeElement)
        ? document.activeElement.getAttribute("data-square")
        : null) || pendingPromotion.to || pendingPromotion.from;
    }

    promoBackdrop.hidden = false;
    promoChoicesEl.innerHTML = PROMO_CHOICES.map(
      ({ type, label }) => `
        <button type="button" class="chess-promo-btn" data-promote="${type}" aria-label="Promote to ${label}">
          <span class="chess-promo-icon">${pieceSVG(pendingPromotion.color, type)}</span>
          <span class="chess-promo-label">${label}</span>
        </button>
      `
    ).join("");

    if (opening) {
      promoChoicesEl.querySelector("[data-promote]")?.focus({ preventScroll: true });
    }
  }

  function render() {
    if (unmounted) return;
    const status = engine.getStatus();
    renderRecord();
    renderPlayerBars(status);
    renderStatus(status);
    renderControls(status);
    renderBoard(status);
    renderMoves();
    renderPromotionModal();
  }

  function scheduleAIIfNeeded() {
    cancelPendingAI();
    if (unmounted || mode !== "ai") return;
    const status = engine.getStatus();
    if (status.isGameOver || pendingPromotion) return;
    if (engine.getTurn() !== getAIColor()) return;

    const gen = aiGeneration;
    aiThinking = true;
    renderStatus(status);

    aiTimerId = setTimeout(() => {
      aiTimerId = null;
      if (unmounted || gen !== aiGeneration) return;
      if (mode !== "ai") return;
      const beforeStatus = engine.getStatus();
      if (beforeStatus.isGameOver || engine.getTurn() !== getAIColor()) {
        aiThinking = false;
        render();
        return;
      }

      const moveChoice = chooseBestMove(engine, difficulty);
      aiThinking = false;

      if (unmounted || gen !== aiGeneration) return;
      if (!moveChoice) {
        render();
        return;
      }

      const played = engine.makeMove(moveChoice.from, moveChoice.to, moveChoice.promotion);
      if (!played) {
        render();
        return;
      }

      selectedSq = null;
      legalTargets = [];
      const afterStatus = engine.getStatus();
      handleMoveSound(played, afterStatus);
      recordOutcomeIfNeeded(afterStatus);
      render();
    }, 250);
  }

  function clearSelection() {
    selectedSq = null;
    legalTargets = [];
  }

  function executeHumanMove(from, to, promotion) {
    const played = engine.makeMove(from, to, promotion);
    if (!played) return false;
    clearSelection();
    pendingPromotion = null;
    if (mode === "local") casualGame = true;
    const status = engine.getStatus();
    handleMoveSound(played, status);
    recordOutcomeIfNeeded(status);
    render();
    if (!status.isGameOver && mode === "ai") {
      scheduleAIIfNeeded();
    }
    return true;
  }

  function handleSquareClick(sq) {
    if (unmounted || pendingPromotion || aiThinking) return;
    const status = engine.getStatus();
    if (status.isGameOver) return;
    if (!isHumanTurn()) return;

    // Check if clicking a legal target of currently selected piece
    if (selectedSq) {
      const matching = legalTargets.filter((m) => m.to === sq);
      if (matching.length > 0) {
        const isPromo = matching.some((m) => Boolean(m.promotion));
        if (isPromo) {
          playSound("click");
          pendingPromotion = {
            from: selectedSq,
            to: sq,
            color: engine.getTurn(),
          };
          renderPromotionModal();
          return;
        }
        executeHumanMove(selectedSq, sq);
        return;
      }
    }

    // Re-clicking same selected square clears selection
    if (selectedSq === sq) {
      playSound("click");
      clearSelection();
      render();
      return;
    }

    // Selecting a friendly piece
    const piece = engine.getPieceAt(sq);
    if (piece && piece.color === engine.getTurn()) {
      playSound("click");
      selectedSq = sq;
      legalTargets = engine.getLegalMoves(sq);
      render();
      return;
    }

    // Clicking empty/enemy square when not a legal move clears selection
    if (selectedSq) {
      clearSelection();
      render();
    }
  }

  function startNewGame() {
    cancelPendingAI();
    pendingPromotion = null;
    promoReturnSq = null;
    clearSelection();
    recordedCurrentGame = false;
    casualGame = false;
    engine.reset();
    render();
    scheduleAIIfNeeded();
  }

  function handleUndo() {
    if (unmounted || recordedCurrentGame) return;
    cancelPendingAI();
    pendingPromotion = null;
    promoReturnSq = null;
    clearSelection();

    const histLen = engine.getHistory().length;
    if (histLen === 0) return;

    if (mode === "ai") {
      // Undo back to human's turn: 2 plies if AI already replied, else 1 ply
      if (engine.getTurn() === humanColor && histLen >= 2) {
        engine.undo();
        engine.undo();
      } else if (engine.getTurn() !== humanColor && histLen >= 1) {
        engine.undo();
      } else if (histLen >= 1 && !(humanColor === "b" && histLen === 1)) {
        engine.undo();
      }
    } else {
      engine.undo();
    }

    playSound("click");
    render();
    // If human chose Black and somehow undone to empty position, let AI open
    if (mode === "ai" && engine.getTurn() !== humanColor && !engine.getStatus().isGameOver) {
      scheduleAIIfNeeded();
    }
  }

  function onRootClick(e) {
    if (unmounted) return;

    // Promotion choice click
    const promoBtn = e.target.closest("[data-promote]");
    if (promoBtn && pendingPromotion) {
      const promoType = promoBtn.getAttribute("data-promote");
      executeHumanMove(pendingPromotion.from, pendingPromotion.to, promoType);
      return;
    }

    // Action buttons
    const actionBtn = e.target.closest("[data-action]");
    if (actionBtn) {
      const action = actionBtn.getAttribute("data-action");
      if (action === "new-game") {
        playSound("click");
        startNewGame();
      } else if (action === "undo") {
        handleUndo();
      } else if (action === "flip") {
        playSound("click");
        flipped = !flipped;
        render();
      } else if (action === "cancel-promo") {
        playSound("click");
        pendingPromotion = null;
        renderPromotionModal();
      }
      return;
    }

    // Mode toggle
    const modeBtn = e.target.closest("[data-mode]");
    if (modeBtn) {
      const nextMode = modeBtn.getAttribute("data-mode");
      if (nextMode === mode) return;
      playSound("click");
      cancelPendingAI();
      mode = nextMode;
      pendingPromotion = null;
      promoReturnSq = null;
      clearSelection();
      render();
      if (mode === "ai") {
        scheduleAIIfNeeded();
      }
      return;
    }

    // Difficulty selector
    const diffBtn = e.target.closest("[data-difficulty]");
    if (diffBtn && !diffBtn.disabled) {
      const nextDiff = diffBtn.getAttribute("data-difficulty");
      if (nextDiff === difficulty) return;
      playSound("click");
      difficulty = nextDiff;
      renderControls(engine.getStatus());
      return;
    }

    // Play As selector
    const sideBtn = e.target.closest("[data-play-as]");
    if (sideBtn && !sideBtn.disabled) {
      const nextColor = sideBtn.getAttribute("data-play-as");
      if (nextColor === humanColor) return;
      playSound("click");
      humanColor = nextColor;
      flipped = humanColor === "b";
      startNewGame();
      return;
    }

    // Board square click
    const sqBtn = e.target.closest("[data-square]");
    if (sqBtn) {
      handleSquareClick(sqBtn.getAttribute("data-square"));
    }
  }

  function onKeyDown(e) {
    if (unmounted) return;
    if (e.key === "Tab" && pendingPromotion) {
      const focusable = Array.from(promoBackdrop.querySelectorAll("button:not(:disabled)"));
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !promoBackdrop.contains(active)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last || !promoBackdrop.contains(active)) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key === "Escape") {
      if (pendingPromotion) {
        pendingPromotion = null;
        renderPromotionModal();
      } else if (selectedSq) {
        clearSelection();
        render();
      }
    }
  }

  root.addEventListener("click", onRootClick);
  document.addEventListener("keydown", onKeyDown);

  render();

  return {
    unmount() {
      unmounted = true;
      cancelPendingAI();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      root.removeEventListener("click", onRootClick);
      document.removeEventListener("keydown", onKeyDown);
      container.innerHTML = "";
    },
  };
}
