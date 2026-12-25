import { ChessEngine } from "./chessEngine.js";
import { pieceSVG } from "./chessPieces.js";
import { createBrain } from "./chessBrain.js";
import { createSaveSlot, slimMove, toPgn } from "./chessSave.js";
import { createCoach } from "../../js/coach.js";
import { hasSystemModifier } from "../../js/input.js";

const AI_PAUSE_MS = 320;
const SLIDE_MS = 170;
const DRAG_THRESHOLD_PX = 6;
const DIFFICULTY_LABELS = { easy: "Easy", medium: "Medium", hard: "Hard", expert: "Expert" };

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];
const RANKS = ["8", "7", "6", "5", "4", "3", "2", "1"];
const PROMO_CHOICES = [
  { type: "q", label: "Queen" },
  { type: "r", label: "Rook" },
  { type: "b", label: "Bishop" },
  { type: "n", label: "Knight" },
];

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

  const settings = ctx.settings || null;
  const tokens = ctx.tokens || null;
  const engine = new ChessEngine();
  const brain = createBrain();
  const saveSlot = createSaveSlot();

  let unmounted = false;
  let aiTimerId = null;
  let pgnTimerId = null;
  let aiGeneration = 0;
  let aiThinking = false;

  // Game configuration
  let mode = "ai";           // "ai" | "local"
  let difficulty = "medium"; // "easy" | "medium" | "hard" | "expert"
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
  // Undo or hints were used, so the game cannot earn the unassisted token.
  let assisted = false;
  // Stays true only while every AI move so far was chosen at Expert.
  let expertOnly = true;
  let autoFlip = false;
  let hint = null;           // { from, to }
  let hintPending = false;
  let cardDismissed = false;
  let rovingSq = "e2";
  let drag = null;
  let suppressClick = false;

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
    hintPending = false;
    brain.cancel();
  }

  function getAIColor() {
    return humanColor === "w" ? "b" : "w";
  }

  function isHumanTurn() {
    if (mode === "local") return true;
    return engine.getTurn() === humanColor;
  }

  function buildShell() {
    const seg = (attr, value, label) => `<button type="button" class="chess-seg-btn" data-${attr}="${value}">${label}</button>`;
    container.innerHTML = `
      <div class="chess-view">
        <div class="chess-layout">
          <div class="chess-board-column">
            <div class="chess-player-bar" data-role="top-bar">
              <span class="chess-color-dot" data-role="top-dot"></span>
              <span class="chess-player-name" data-role="top-name"></span>
              <span class="chess-captured-row" data-role="top-captured"></span>
            </div>

            <div class="chess-board-frame">
              <div class="chess-board" data-testid="chess-board" role="grid" aria-label="Chess board"></div>
              <div class="chess-result" data-testid="chess-result" role="dialog" aria-label="Game result" hidden>
                <h2 data-role="result-title"></h2>
                <p data-role="result-detail"></p>
                <div class="chess-result-actions">
                  <button type="button" class="key-btn is-primary" data-action="rematch">Play again</button>
                  <button type="button" class="key-btn" data-action="view-board">View board</button>
                </div>
              </div>
              <div class="chess-promotion-backdrop" data-role="promo-backdrop" hidden>
                <div class="chess-promotion-modal" data-testid="chess-promotion-modal" role="dialog" aria-modal="true" aria-label="Choose promotion piece">
                  <div class="chess-promotion-title">Promote pawn to</div>
                  <div class="chess-promotion-choices" data-role="promo-choices"></div>
                  <button type="button" class="key-btn chess-promo-cancel" data-action="cancel-promo">Cancel</button>
                </div>
              </div>
            </div>

            <div class="chess-player-bar" data-role="bottom-bar">
              <span class="chess-color-dot" data-role="bottom-dot"></span>
              <span class="chess-player-name" data-role="bottom-name"></span>
              <span class="chess-captured-row" data-role="bottom-captured"></span>
            </div>
          </div>

          <aside class="chess-panel" aria-label="Chess controls and history">
            <div class="chess-status" data-testid="chess-status" role="status" aria-live="polite"></div>

            <div class="chess-actions">
              <button type="button" class="key-btn is-primary" data-action="new-game">New game</button>
              <button type="button" class="key-btn" data-action="undo">Undo</button>
              <button type="button" class="key-btn" data-action="hint">Hint</button>
              <button type="button" class="key-btn" data-action="flip">Flip board</button>
            </div>

            <section class="chess-sheet" aria-label="Scoresheet">
              <header>
                <h2>Scoresheet</h2>
                <button type="button" class="chess-link" data-action="copy-pgn">Copy PGN</button>
              </header>
              <div class="chess-moves" data-testid="chess-moves" aria-label="Move history" tabindex="0"></div>
              <footer data-testid="chess-record" aria-label="Record against the AI">
                Won <strong data-role="rec-w">0</strong> · Drawn <strong data-role="rec-d">0</strong> · Lost <strong data-role="rec-l">0</strong>
              </footer>
            </section>

            <div class="chess-setup">
              <div class="chess-segmented" role="group" aria-label="Game mode">
                ${seg("mode", "ai", "Play the AI")}${seg("mode", "local", "Two players")}
              </div>
              <div class="chess-segmented" role="group" aria-label="AI difficulty" data-role="difficulty-group">
                ${Object.entries(DIFFICULTY_LABELS).map(([id, label]) => seg("difficulty", id, label)).join("")}
              </div>
              <div class="chess-segmented" role="group" aria-label="Play as color" data-role="side-group">
                ${seg("play-as", "w", "Play White")}${seg("play-as", "b", "Play Black")}
              </div>
              <label class="chess-autoflip" data-role="autoflip-group" hidden>
                <input type="checkbox" data-role="autoflip" /> Turn the board after each move
              </label>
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
  const hintBtn = root.querySelector('[data-action="hint"]');
  const pgnBtn = root.querySelector('[data-action="copy-pgn"]');
  const resultEl = root.querySelector('[data-testid="chess-result"]');
  const autoFlipGroupEl = root.querySelector('[data-role="autoflip-group"]');
  const autoFlipEl = root.querySelector('[data-role="autoflip"]');
  const coach = settings ? createCoach(root.querySelector(".chess-board-frame"), {
    settings,
    steps: [
      { id: "chess-move", keys: "Click a piece, or drag it", touch: "Tap a piece, or drag it" },
      { id: "chess-reply", keys: "Dots show where it can go", touch: "Dots show where it can go" }
    ]
  }) : null;

  function persistGame() {
    const history = engine.getHistory();
    saveSlot.write(history.length === 0 ? null : {
      schemaVersion: 1,
      moves: history.map(slimMove),
      mode,
      difficulty,
      humanColor,
      casual: casualGame,
      assisted,
      expertOnly
    });
  }

  function restoreGame() {
    const saved = saveSlot.read();
    if (!saved) return;
    for (const move of saved.moves) engine.makeMove(move);
    ({ mode, difficulty, humanColor, assisted, expertOnly } = saved);
    casualGame = saved.casual;
    flipped = mode === "ai" && humanColor === "b";
  }

  function awardTokens(played, status) {
    const byPlayer = mode === "local" || played.color === humanColor;
    if (byPlayer && played.promotion && played.promotion !== "q") tokens?.award("chess-under");
    if (mode !== "ai" || casualGame || !status.isCheckmate || status.winner !== humanColor) return;
    tokens?.award("chess-win");
    if (Math.ceil(engine.getHistory().length / 2) <= 25) tokens?.award("chess-quick");
    if (expertOnly && !assisted) tokens?.award("chess-expert");
  }

  /** Everything that follows a move, whoever made it. */
  function afterMove(played) {
    const status = engine.getStatus();
    clearSelection();
    hint = null;
    pendingPromotion = null;
    cardDismissed = false;
    handleMoveSound(played, status);
    recordOutcomeIfNeeded(status);
    awardTokens(played, status);
    persistGame();
    if (mode === "local" && autoFlip && !status.isGameOver) flipped = engine.getTurn() === "b";
    sound?.setIntensity?.(status.isGameOver ? 0 : status.inCheck ? 0.8 : Math.min(0.7, engine.getHistory().length / 50));
    render();
    slidePiece(played);
    return status;
  }

  /** Slide from the old square to the new one; castling brings the rook along. */
  function slidePiece(move) {
    if (settings?.get("reduceMotion")) return;
    const hops = [[move.from, move.to]];
    if (move.castle) {
      const rank = move.from[1];
      hops.push(move.castle === "K" ? [`h${rank}`, `f${rank}`] : [`a${rank}`, `d${rank}`]);
    }
    for (const [from, to] of hops) {
      const source = boardEl.querySelector(`[data-square="${from}"]`)?.getBoundingClientRect();
      const piece = boardEl.querySelector(`[data-square="${to}"] .chess-piece`);
      if (!source || !piece?.animate) continue;
      const target = piece.getBoundingClientRect();
      const x = source.left + source.width / 2 - (target.left + target.width / 2);
      const y = source.top + source.height / 2 - (target.top + target.height / 2);
      piece.animate(
        [{ transform: `translate(${x}px, ${y}px)`, zIndex: 3 }, { transform: "none", zIndex: 3 }],
        { duration: SLIDE_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" }
      );
    }
  }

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
      return color === humanColor ? "You" : `AI, ${DIFFICULTY_LABELS[difficulty]}`;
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
        suffix = status.winner === humanColor ? "You win" : "AI wins";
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
      statusEl.innerHTML = `<span class="status-dot thinking"></span><span class="status-text">AI thinking</span>`;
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

    diffGroupEl.hidden = mode !== "ai";
    sideGroupEl.hidden = mode !== "ai";

    // A completed AI match is already in the persistent record. Finalize it
    // rather than allowing the same match to be counted again after an undo.
    undoBtn.disabled = recordedCurrentGame || status.moveCount === 0 ||
      (mode === "ai" && humanColor === "b" && status.moveCount === 1 && !status.isGameOver);
    hintBtn.disabled = status.isGameOver || aiThinking || hintPending || !isHumanTurn();
    hintBtn.textContent = hintPending ? "Thinking" : "Hint";
    pgnBtn.disabled = status.moveCount === 0;
    autoFlipGroupEl.hidden = mode !== "local";
    autoFlipEl.checked = autoFlip;
    undoBtn.title = recordedCurrentGame ? "Start a new game to play again; this result is recorded." : "Undo move";
  }

  function renderBoard(status) {
    const board = engine.getBoard();
    const canPickUp = !status.isGameOver && !aiThinking && isHumanTurn();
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
        // One tab stop for the whole board; arrow keys move inside it.
        btn.tabIndex = sq === rovingSq ? 0 : -1;

        if (lastMove && lastMove.from === sq) btn.classList.add("is-last-from");
        if (lastMove && lastMove.to === sq) btn.classList.add("is-last-to");
        if (selectedSq === sq) btn.classList.add("is-selected");
        if (checkSq === sq) btn.classList.add("is-check");
        if (hint && (hint.from === sq || hint.to === sq)) btn.classList.add("is-hint");
        if (piece && canPickUp && piece.color === status.turn) btn.classList.add("is-mine");

        const targetInfo = targetMap.get(sq);
        if (targetInfo) {
          btn.classList.add(targetInfo.capture ? "is-capture" : "is-legal");
        }

        const pieceDesc = piece ? `${piece.color === "w" ? "White" : "Black"} ${PIECE_NAMES[piece.type]}` : "empty";
        btn.setAttribute("aria-label", `${sq} ${pieceDesc}${targetInfo ? ", legal move" : ""}`);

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
    if (history.length === 0) {
      movesEl.innerHTML = `<div class="chess-moves-empty">White moves first.</div>`;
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

  function renderResult(status) {
    resultEl.hidden = !status.isGameOver || cardDismissed;
    if (resultEl.hidden) return;
    let title = "Draw";
    if (status.isCheckmate) {
      const winner = status.winner === "w" ? "White" : "Black";
      title = mode === "ai" ? (status.winner === humanColor ? "You win" : "AI wins") : `${winner} wins`;
    }
    const moves = Math.ceil(status.moveCount / 2);
    const how = status.isCheckmate ? "Checkmate" : DRAW_LABELS[status.drawReason] || "Draw";
    resultEl.querySelector('[data-role="result-title"]').textContent = title;
    resultEl.querySelector('[data-role="result-detail"]').textContent = `${how} in ${moves} ${moves === 1 ? "move" : "moves"}`;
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
    renderResult(status);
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
    render();

    aiTimerId = setTimeout(async () => {
      aiTimerId = null;
      const level = difficulty;
      const choice = await brain.think({ moves: engine.getHistory().map(slimMove), difficulty: level });
      if (unmounted || gen !== aiGeneration) return;
      aiThinking = false;
      const played = choice && engine.makeMove(choice.from, choice.to, choice.promotion);
      if (played) {
        if (level !== "expert") expertOnly = false;
        afterMove(played);
      } else {
        render();
      }
    }, AI_PAUSE_MS);
  }

  async function showHint() {
    if (aiThinking || hintPending || !isHumanTurn() || engine.getStatus().isGameOver) return;
    playSound("click");
    hintPending = true;
    const gen = aiGeneration;
    renderControls(engine.getStatus());
    const choice = await brain.think({ moves: engine.getHistory().map(slimMove), difficulty: "hard" });
    if (unmounted || gen !== aiGeneration) return;
    hintPending = false;
    hint = choice;
    if (choice) assisted = true;
    persistGame();
    render();
  }

  async function copyPgn() {
    const status = engine.getStatus();
    const name = (color) => (mode === "local" ? (color === "w" ? "White" : "Black") : color === humanColor ? "You" : `Arcade Trio AI (${DIFFICULTY_LABELS[difficulty]})`);
    const result = !status.isGameOver ? "*" : status.isDraw ? "1/2-1/2" : status.winner === "w" ? "1-0" : "0-1";
    const pgn = toPgn(engine.getHistory(), { white: name("w"), black: name("b"), result });
    let copied = true;
    try {
      await navigator.clipboard.writeText(pgn);
    } catch {
      copied = false;
    }
    if (unmounted) return;
    pgnBtn.textContent = copied ? "Copied" : "Copy blocked";
    clearTimeout(pgnTimerId);
    pgnTimerId = setTimeout(() => { pgnBtn.textContent = "Copy PGN"; }, 1600);
  }

  function clearSelection() {
    selectedSq = null;
    legalTargets = [];
  }

  function executeHumanMove(from, to, promotion) {
    const played = engine.makeMove(from, to, promotion);
    if (!played) return false;
    // A hint still being worked out was for the position before this move.
    if (hintPending) cancelPendingAI();
    if (mode === "local") casualGame = true;
    coach?.done("chess-move");
    coach?.done("chess-reply");
    const status = afterMove(played);
    if (!status.isGameOver && mode === "ai") scheduleAIIfNeeded();
    return true;
  }

  function selectSquare(sq) {
    selectedSq = sq;
    legalTargets = engine.getLegalMoves(sq);
    coach?.done("chess-move");
    render();
  }

  /** Move the selected piece if `sq` is legal, asking first when a pawn promotes. */
  function moveSelectedTo(sq) {
    const matching = legalTargets.filter((move) => move.to === sq);
    if (matching.length === 0) return false;
    if (matching.some((move) => Boolean(move.promotion))) {
      playSound("click");
      pendingPromotion = { from: selectedSq, to: sq, color: engine.getTurn() };
      renderPromotionModal();
      return true;
    }
    return executeHumanMove(selectedSq, sq);
  }

  // ==================== DRAG AND DROP ====================

  function squareAt(x, y) {
    return document.elementFromPoint(x, y)?.closest?.("[data-square]")?.getAttribute("data-square") ?? null;
  }

  function onBoardPointerDown(event) {
    suppressClick = false;
    if (event.button !== 0 || drag || pendingPromotion) return;
    const square = event.target.closest("[data-square]");
    if (!square?.classList.contains("is-mine")) return;
    drag = { id: event.pointerId, from: square.getAttribute("data-square"), x: event.clientX, y: event.clientY, ghost: null, over: null };
  }

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.ghost) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD_PX) return;
      if (selectedSq !== drag.from) selectSquare(drag.from);
      const piece = boardEl.querySelector(`[data-square="${drag.from}"] .chess-piece`);
      if (!piece) {
        drag = null;
        return;
      }
      const size = piece.getBoundingClientRect().width;
      drag.ghost = piece.cloneNode(true);
      drag.ghost.classList.add("is-dragging");
      drag.ghost.removeAttribute("data-piece");
      drag.ghost.style.width = `${size * 1.12}px`;
      drag.ghost.style.height = `${size * 1.12}px`;
      root.appendChild(drag.ghost);
      piece.classList.add("is-lifted");
    }
    event.preventDefault();
    drag.ghost.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`;
    const over = squareAt(event.clientX, event.clientY);
    if (over !== drag.over) {
      drag.over = over;
      boardEl.querySelector(".is-drop")?.classList.remove("is-drop");
      if (legalTargets.some((move) => move.to === over)) {
        boardEl.querySelector(`[data-square="${over}"]`)?.classList.add("is-drop");
      }
    }
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { ghost, from } = drag;
    drag = null;
    if (!ghost) return;
    ghost.remove();
    // A promotion keeps this board on screen behind the dialog.
    boardEl.querySelector(".is-lifted")?.classList.remove("is-lifted");
    boardEl.querySelector(".is-drop")?.classList.remove("is-drop");
    // The browser may still send a click for this gesture; it is already handled.
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    const to = event.type === "pointerup" ? squareAt(event.clientX, event.clientY) : null;
    if (to && to !== from && moveSelectedTo(to)) {
      boardEl.getAnimations?.({ subtree: true }).forEach((animation) => {
        // The hand already carried this piece; only a castling rook still slides.
        if (animation.effect?.target?.closest(`[data-square="${to}"]`)) animation.finish();
      });
      return;
    }
    render();
  }

  function handleSquareClick(sq) {
    if (unmounted || pendingPromotion || aiThinking) return;
    const status = engine.getStatus();
    if (status.isGameOver) return;
    if (!isHumanTurn()) return;

    if (selectedSq && moveSelectedTo(sq)) return;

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
      selectSquare(sq);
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
    assisted = false;
    expertOnly = true;
    hint = null;
    cardDismissed = false;
    flipped = mode === "ai" ? humanColor === "b" : autoFlip ? false : flipped;
    engine.reset();
    persistGame();
    sound?.setIntensity?.(0);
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

    assisted = true;
    hint = null;
    if (mode === "local" && autoFlip) flipped = engine.getTurn() === "b";
    persistGame();
    playSound("click");
    render();
    // If human chose Black and somehow undone to empty position, let AI open
    if (mode === "ai" && engine.getTurn() !== humanColor && !engine.getStatus().isGameOver) {
      scheduleAIIfNeeded();
    }
  }

  function onRootClick(e) {
    if (unmounted) return;
    if (suppressClick) {
      suppressClick = false;
      return;
    }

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
      if (action === "new-game" || action === "rematch") {
        playSound("click");
        startNewGame();
      } else if (action === "view-board") {
        cardDismissed = true;
        render();
      } else if (action === "hint") {
        showHint();
      } else if (action === "copy-pgn") {
        copyPgn();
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
      hint = null;
      persistGame();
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
      persistGame();
      render();
      // A move being worked out at the old level is asked for again at the new one.
      if (aiThinking) scheduleAIIfNeeded();
      return;
    }

    // Play As selector
    const sideBtn = e.target.closest("[data-play-as]");
    if (sideBtn && !sideBtn.disabled) {
      const nextColor = sideBtn.getAttribute("data-play-as");
      if (nextColor === humanColor) return;
      playSound("click");
      humanColor = nextColor;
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
    const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    const current = boardEl.contains(e.target) ? e.target.getAttribute?.("data-square") : null;
    if (step && current && !hasSystemModifier(e)) {
      e.preventDefault();
      const dir = flipped ? -1 : 1;
      const file = Math.min(7, Math.max(0, FILES.indexOf(current[0]) + step[0] * dir));
      const rank = Math.min(7, Math.max(0, RANKS.indexOf(current[1]) + step[1] * dir));
      const next = boardEl.querySelector(`[data-square="${FILES[file]}${RANKS[rank]}"]`);
      next?.focus({ preventScroll: true });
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

  function onBoardFocus(event) {
    const sq = event.target.getAttribute?.("data-square");
    if (!sq || sq === rovingSq) return;
    boardEl.querySelector(`[data-square="${rovingSq}"]`)?.setAttribute("tabindex", "-1");
    rovingSq = sq;
    event.target.setAttribute("tabindex", "0");
  }

  function onAutoFlipChange() {
    autoFlip = autoFlipEl.checked;
    if (autoFlip) flipped = engine.getTurn() === "b";
    render();
  }

  root.addEventListener("click", onRootClick);
  boardEl.addEventListener("focusin", onBoardFocus);
  boardEl.addEventListener("pointerdown", onBoardPointerDown);
  window.addEventListener("pointermove", onPointerMove, { passive: false });
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  autoFlipEl.addEventListener("change", onAutoFlipChange);
  document.addEventListener("keydown", onKeyDown);

  restoreGame();
  render();
  scheduleAIIfNeeded();

  return {
    unmount() {
      unmounted = true;
      cancelPendingAI();
      clearTimeout(pgnTimerId);
      brain.destroy();
      coach?.destroy();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", endDrag);
      window.removeEventListener("pointercancel", endDrag);
      root.removeEventListener("click", onRootClick);
      document.removeEventListener("keydown", onKeyDown);
      container.innerHTML = "";
    },
  };
}
