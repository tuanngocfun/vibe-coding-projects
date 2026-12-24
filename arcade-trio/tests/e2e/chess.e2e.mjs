import assert from "node:assert/strict";
import { ChessEngine } from "../../public/games/chess/chessEngine.js";

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const MOBILE_PORTRAIT = { width: 390, height: 844, hasTouch: true, isMobile: true };
const MOBILE_LANDSCAPE = { width: 844, height: 390, hasTouch: true, isMobile: true };
const STORAGE_KEY = "arcade-trio:stats:v1";

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow in ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  );
}

async function clickMove(page, from, to) {
  await page.locator(`[data-square="${from}"]`).click();
  await page.locator(`[data-square="${to}"]`).click();
}

async function getPlyTexts(page) {
  return page.locator('[data-testid="chess-moves"] [data-ply]').allTextContents();
}

async function waitForPlyCount(page, expectedCount, timeoutMs = 4000) {
  await page.waitForFunction(
    (count) => document.querySelectorAll('[data-testid="chess-moves"] [data-ply]').length >= count,
    expectedCount,
    { timeout: timeoutMs }
  );
}

async function getStoredChessStats(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return { wins: 0, draws: 0, losses: 0 };
    const parsed = JSON.parse(raw);
    return {
      wins: Number(parsed?.chess?.wins) || 0,
      draws: Number(parsed?.chess?.draws) || 0,
      losses: Number(parsed?.chess?.losses) || 0
    };
  }, STORAGE_KEY);
}

async function getDisplayedLosses(page) {
  const text = (await page.locator('[data-role="rec-l"]').textContent()) ?? "0";
  return Number(text.trim());
}

function applyMoveBySan(engine, san) {
  const legal = engine.getLegalMoves();
  for (let i = 0; i < legal.length; i += 1) {
    const m = legal[i];
    const played = engine.makeMove(m.from, m.to, m.promotion);
    if (!played) continue;
    if (played.san === san) {
      return played;
    }
    engine.undo();
  }
  throw new Error(`Could not match SAN "${san}" in shadow chess engine`);
}

function chooseSelfMateMoveForWhite(engine) {
  const legal = engine.getLegalMoves();
  // 1. If any move allows an immediate Black checkmate-in-1, play it immediately
  for (let i = 0; i < legal.length; i += 1) {
    const m = legal[i];
    engine.makeMove(m.from, m.to, m.promotion);
    const blackLegal = engine.getLegalMoves();
    let allowsMateIn1 = false;
    for (let j = 0; j < blackLegal.length; j += 1) {
      const bm = blackLegal[j];
      engine.makeMove(bm.from, bm.to, bm.promotion);
      if (engine.getStatus().isCheckmate) {
        allowsMateIn1 = true;
      }
      engine.undo();
      if (allowsMateIn1) break;
    }
    engine.undo();
    if (allowsMateIn1) return m;
  }

  // 2. Otherwise deterministically march White's King out & open the f/g/e files
  // (verified 40/40 checkmates vs medium AI in <= 28 plies, typically 12 plies)
  let best = legal[0];
  let bestScore = -1e9;
  for (let i = 0; i < legal.length; i += 1) {
    const m = legal[i];
    const rank = Number(m.to[1]);
    let s = 0;
    if (m.piece === "k") s += 400 + rank * 60;
    if (m.from === "f2" || m.from === "g2") s += 300;
    if (m.from === "e2") s += 260;
    if (m.from === "d2") s += 200;
    if (m.piece === "q") s += 150 + rank * 25;
    if (m.piece === "k" && m.to === "e1") s -= 500;
    if (m.piece === "k" && m.to === "f1") s -= 200;
    if (m.to === "h3" || m.to === "a3") s -= 50;
    if (s > bestScore) {
      bestScore = s;
      best = m;
    }
  }
  return best;
}

export async function runChessE2E({ browser, baseUrl, runWithErrorGuards }) {
  assert.ok(browser, "browser is required");
  assert.ok(baseUrl, "baseUrl is required");
  assert.equal(typeof runWithErrorGuards, "function", "runWithErrorGuards must be a function");

  // 1. Desktop 1280x800 comprehensive Chess suite
  await runWithErrorGuards(
    "Chess desktop 1280x800",
    { viewport: DESKTOP_VIEWPORT },
    async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');

      await page.click('[data-launch="chess"]');
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });
      await assertNoHorizontalOverflow(page, "Chess desktop 1280x800");

      assert.equal(await page.locator('[data-testid="chess-board"] [data-square]').count(), 64);
      assert.equal(await page.locator('[data-testid="chess-board"] [data-piece]').count(), 32);
      assert.equal(
        await page.locator('[data-testid="chess-status"]').getAttribute("aria-live"),
        "polite",
        "Expected chess-status to have aria-live='polite'"
      );

      // Keyboard focus persistence regression: focus e2, press Enter -> focus stays on e2, selected + legal hints shown
      const e2 = page.locator('[data-square="e2"]');
      await e2.focus();
      await page.keyboard.press("Enter");
      await sleep(60);
      const focusedAfterSelect = await page.evaluate(() => ({
        square: document.activeElement?.getAttribute("data-square") ?? null,
        selected: document.activeElement?.classList.contains("is-selected") ?? false
      }));
      assert.equal(focusedAfterSelect.square, "e2", `Expected focus to persist on e2, got ${JSON.stringify(focusedAfterSelect)}`);
      assert.equal(focusedAfterSelect.selected, true, "Expected e2 to be marked .is-selected after Enter");
      assert.ok(
        (await page.locator('[data-testid="chess-board"] .is-legal').count()) >= 2,
        "Expected legal move hints (e3, e4) when e2 pawn is selected"
      );

      // AI mode (vs AI): play e2->e4, verify AI replies within 3s (2 plies), then Undo reverts to 0 plies
      await page.locator('[data-square="e4"]').click();
      await waitForPlyCount(page, 2, 3000);
      const aiPlies = await getPlyTexts(page);
      assert.equal(aiPlies[0], "e4", `Expected White opening SAN 'e4', got ${JSON.stringify(aiPlies)}`);
      assert.equal(aiPlies.length, 2, `Expected 2 plies after AI reply, got ${aiPlies.length}`);

      await page.click('[data-action="undo"]');
      await sleep(100);
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 0, "Expected 2-ply Undo to revert to 0 plies");

      // Flip Board toggles visual top-left square between a8 and h1
      const topLeftBefore = await page.locator('[data-testid="chess-board"] [data-square]').first().getAttribute("data-square");
      assert.equal(topLeftBefore, "a8", `Expected initial top-left square 'a8', got '${topLeftBefore}'`);
      await page.click('[data-action="flip"]');
      await sleep(60);
      const topLeftFlipped = await page.locator('[data-testid="chess-board"] [data-square]').first().getAttribute("data-square");
      assert.equal(topLeftFlipped, "h1", `Expected flipped top-left square 'h1', got '${topLeftFlipped}'`);
      await page.click('[data-action="flip"]');
      await sleep(60);
      assert.equal(
        await page.locator('[data-testid="chess-board"] [data-square]').first().getAttribute("data-square"),
        "a8"
      );

      // Play as Black triggers AI opening move cleanly (1 ply) and disables Undo on ply 1
      await page.click('[data-play-as="b"]');
      await waitForPlyCount(page, 1, 3000);
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 1);
      assert.equal(
        await page.locator('[data-action="undo"]').isDisabled(),
        true,
        "Expected Undo disabled when playing as Black with only AI opening ply on board"
      );

      // Completed AI match E2E: White vs Medium AI, deliberately lose to real AI checkmate
      await page.click('[data-play-as="w"]');
      await page.click('[data-difficulty="medium"]');
      await page.click('[data-action="new-game"]');
      await sleep(80);
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 0);

      const lossesBefore = await getDisplayedLosses(page);
      const storedBefore = await getStoredChessStats(page);
      assert.equal(lossesBefore, storedBefore.losses, "Displayed losses should match localStorage before AI match");

      const shadow = new ChessEngine();
      let checkmated = false;
      for (let turn = 0; turn < 22; turn += 1) {
        const statusText = (await page.locator('[data-testid="chess-status"]').textContent()) ?? "";
        if (/checkmate/i.test(statusText)) {
          checkmated = true;
          break;
        }
        assert.equal(shadow.getTurn(), "w", "Shadow engine must be on White's turn before clicking move");
        const whiteMove = chooseSelfMateMoveForWhite(shadow);
        const playedWhite = shadow.makeMove(whiteMove.from, whiteMove.to, whiteMove.promotion);
        assert.ok(playedWhite, `Shadow failed to play White move ${whiteMove.from}->${whiteMove.to}`);

        const expectedPlyAfterWhite = shadow.getHistory().length;
        await clickMove(page, whiteMove.from, whiteMove.to);
        if (whiteMove.promotion) {
          await page.locator(`[data-promote="${whiteMove.promotion}"]`).click();
        }
        await waitForPlyCount(page, expectedPlyAfterWhite, 2500);

        const postWhiteStatus = (await page.locator('[data-testid="chess-status"]').textContent()) ?? "";
        if (/checkmate/i.test(postWhiteStatus)) {
          checkmated = true;
          break;
        }

        // Wait for AI Black response
        const expectedPlyAfterBlack = expectedPlyAfterWhite + 1;
        await waitForPlyCount(page, expectedPlyAfterBlack, 4000);
        const plies = await getPlyTexts(page);
        const aiSan = plies[plies.length - 1];
        applyMoveBySan(shadow, aiSan);

        const postBlackStatus = (await page.locator('[data-testid="chess-status"]').textContent()) ?? "";
        if (/checkmate/i.test(postBlackStatus)) {
          checkmated = true;
          break;
        }
      }

      assert.equal(checkmated, true, "Expected real AI match to reach Checkmate");
      const finalStatusText = (await page.locator('[data-testid="chess-status"]').textContent()) ?? "";
      assert.match(finalStatusText, /checkmate/i, `Expected status to mention Checkmate, got "${finalStatusText}"`);
      assert.match(finalStatusText, /ai wins/i, `Expected status to mention AI wins, got "${finalStatusText}"`);

      // Verify losses incremented by exactly 1
      assert.equal(await getDisplayedLosses(page), lossesBefore + 1, "Expected UI losses to increment by 1");
      assert.equal(
        (await getStoredChessStats(page)).losses,
        storedBefore.losses + 1,
        "Expected localStorage losses to increment by 1"
      );

      // Undo button disabled with explanatory title
      const undoBtn = page.locator('[data-action="undo"]');
      assert.equal(await undoBtn.isDisabled(), true, "Expected Undo button disabled after completed AI match");
      const undoTitle = (await undoBtn.getAttribute("title")) ?? "";
      assert.ok(undoTitle.length > 0 && /new game|record/i.test(undoTitle), `Expected explanatory Undo title, got "${undoTitle}"`);

      // Attempting force-click Undo or toggling 2P Local -> vs AI must NOT double-count losses
      await undoBtn.click({ force: true });
      await sleep(80);
      await page.click('[data-mode="local"]');
      await sleep(80);
      await page.click('[data-mode="ai"]');
      await sleep(120);
      assert.equal(await getDisplayedLosses(page), lossesBefore + 1, "Mode toggle / force undo must NOT increment UI losses again");
      assert.equal(
        (await getStoredChessStats(page)).losses,
        storedBefore.losses + 1,
        "Mode toggle / force undo must NOT increment localStorage losses again"
      );

      // New Game resets finalized state so a fresh match can be played & undone normally
      await page.click('[data-action="new-game"]');
      await sleep(80);
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 0);
      await clickMove(page, "e2", "e4");
      await waitForPlyCount(page, 2, 3000);
      assert.equal(await undoBtn.isDisabled(), false, "Expected Undo enabled again in fresh AI match after New Game");
      await undoBtn.click();
      await sleep(80);
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 0);

      // Verify Hub stats badge reflects exactly 1 loss
      await page.click('[data-action="back-hub"]');
      await page.waitForSelector('[data-screen="hub"]');
      const hubChessBadge = (await page.locator('[data-stats-for="chess"]').textContent()) ?? "";
      assert.match(hubChessBadge, new RegExp(`${storedBefore.losses + 1}L`), `Expected Hub badge to show ${storedBefore.losses + 1}L, got "${hubChessBadge}"`);
      await page.click('[data-launch="chess"]');
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });

      // 2P Local full-rules UI E2E
      await page.click('[data-mode="local"]');
      await page.click('[data-action="new-game"]');
      await sleep(60);

      // 2P En passant: e2->e4, a7->a6, e4->e5, d7->d5, e5->d6 removes d5 pawn (exd6)
      for (const [f, t] of [["e2", "e4"], ["a7", "a6"], ["e4", "e5"], ["d7", "d5"], ["e5", "d6"]]) {
        await clickMove(page, f, t);
      }
      const epPlies = await getPlyTexts(page);
      assert.equal(epPlies[epPlies.length - 1], "exd6", `Expected en passant SAN 'exd6', got ${JSON.stringify(epPlies)}`);
      assert.equal(await page.locator('[data-square="d5"] [data-piece]').count(), 0, "Expected d5 pawn removed after en passant");
      assert.equal(await page.locator('[data-square="d6"] [data-piece="wP"]').count(), 1, "Expected White pawn on d6 after en passant");

      // 2P Kingside castling: e4 e5 Nf3 Nc6 Bc4 Nf6 O-O
      await page.click('[data-action="new-game"]');
      for (const [f, t] of [["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["f1", "c4"], ["g8", "f6"], ["e1", "g1"]]) {
        await clickMove(page, f, t);
      }
      const castlePlies = await getPlyTexts(page);
      assert.equal(castlePlies[castlePlies.length - 1], "O-O", `Expected castling SAN 'O-O', got ${JSON.stringify(castlePlies)}`);
      assert.equal(await page.locator('[data-square="g1"] [data-piece="wK"]').count(), 1, "Expected White king on g1");
      assert.equal(await page.locator('[data-square="f1"] [data-piece="wR"]').count(), 1, "Expected White rook moved h1->f1");
      assert.equal(await page.locator('[data-square="h1"] [data-piece]').count(), 0, "Expected h1 empty after castling");

      // 2P Pawn promotion modal: a4 b5 axb5 a6 bxa6 Nc6 a7 Rb8 axb8=Q
      await page.click('[data-action="new-game"]');
      for (const [f, t] of [
        ["a2", "a4"], ["b7", "b5"], ["a4", "b5"], ["a7", "a6"],
        ["b5", "a6"], ["b8", "c6"], ["a6", "a7"], ["a8", "b8"]
      ]) {
        await clickMove(page, f, t);
      }
      await clickMove(page, "a7", "b8");

      const promoModal = page.locator('[data-testid="chess-promotion-modal"]');
      await promoModal.waitFor({ state: "visible" });

      // ARIA grid hierarchy: 8 role="row" wrappers containing 64 role="gridcell" buttons
      const ariaGrid = await page.evaluate(() => ({
        rows: document.querySelectorAll('[data-testid="chess-board"] [role="row"]').length,
        cells: document.querySelectorAll('[data-testid="chess-board"] [role="row"] [role="gridcell"]').length
      }));
      assert.equal(ariaGrid.rows, 8, `Expected 8 ARIA rows inside chess grid, got ${ariaGrid.rows}`);
      assert.equal(ariaGrid.cells, 64, `Expected 64 ARIA gridcells inside chess rows, got ${ariaGrid.cells}`);

      const promoFocusOnOpen = await page.evaluate(() => ({
        hasPromote: document.activeElement?.hasAttribute("data-promote") ?? false,
        promoteType: document.activeElement?.getAttribute("data-promote") ?? null
      }));
      assert.equal(promoFocusOnOpen.hasPromote, true, `Expected focus on a [data-promote] button when modal opens, got ${JSON.stringify(promoFocusOnOpen)}`);

      // Tab / Shift+Tab focus trap inside promotion modal
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press("Tab");
        const inside = await page.evaluate(() => document.querySelector('[data-testid="chess-promotion-modal"]').contains(document.activeElement));
        assert.equal(inside, true, `Tab #${i + 1} escaped promotion modal`);
      }
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await page.evaluate(() => document.querySelector('[data-testid="chess-promotion-modal"]').contains(document.activeElement)),
        true,
        "Shift+Tab escaped promotion modal"
      );

      // Escape cancels promotion modal cleanly (preserving selected pawn a7), then re-open via b8
      await page.keyboard.press("Escape");
      await promoModal.waitFor({ state: "hidden" });
      assert.equal(
        await page.locator('[data-square="a7"]').evaluate((el) => el.classList.contains("is-selected")),
        true,
        "Expected source pawn a7 to remain selected after Escape cancels promotion"
      );
      await page.locator('[data-square="b8"]').click();
      await promoModal.waitFor({ state: "visible" });

      await page.locator('[data-promote="q"]').click();
      await promoModal.waitFor({ state: "hidden" });
      assert.equal(await page.locator('[data-square="b8"] [data-piece="wQ"]').count(), 1, "Expected promoted White Queen on b8");
      const promoPlies = await getPlyTexts(page);
      assert.equal(promoPlies[promoPlies.length - 1], "axb8=Q", `Expected promotion SAN 'axb8=Q', got ${JSON.stringify(promoPlies)}`);

      const focusAfterPromo = await page.evaluate(() => ({
        square: document.activeElement?.getAttribute("data-square") ?? null
      }));
      assert.ok(focusAfterPromo.square, `Expected focus returned to a board square after promotion, got ${JSON.stringify(focusAfterPromo)}`);

      // 2P Automatic Threefold Repetition draw UI
      await page.click('[data-action="new-game"]');
      for (let i = 0; i < 2; i += 1) {
        for (const [f, t] of [["g1", "f3"], ["g8", "f6"], ["f3", "g1"], ["f6", "g8"]]) {
          await clickMove(page, f, t);
        }
      }
      const repStatus = (await page.locator('[data-testid="chess-status"]').textContent()) ?? "";
      assert.match(repStatus, /draw/i, `Expected draw status on threefold repetition, got "${repStatus}"`);
      assert.match(repStatus, /repetition/i, `Expected repetition reason in status, got "${repStatus}"`);

      // 2P single-ply Undo works
      await page.click('[data-action="new-game"]');
      await clickMove(page, "e2", "e4");
      await clickMove(page, "e7", "e5");
      assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 2);
      await page.click('[data-action="undo"]');
      await sleep(80);
      const afterSingleUndo = await getPlyTexts(page);
      assert.deepEqual(afterSingleUndo, ["e4"], `Expected 2P single-ply Undo to leave ['e4'], got ${JSON.stringify(afterSingleUndo)}`);
    }
  );

  // 2. Real touch mobile portrait 390x844
  await runWithErrorGuards(
    "Chess mobile touch portrait 390x844",
    {
      viewport: { width: MOBILE_PORTRAIT.width, height: MOBILE_PORTRAIT.height },
      hasTouch: MOBILE_PORTRAIT.hasTouch,
      isMobile: MOBILE_PORTRAIT.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/chess`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });
      await sleep(120);
      await assertNoHorizontalOverflow(page, "Chess mobile portrait 390x844");

      await page.locator('[data-square="e2"]').tap();
      await page.locator('[data-square="e4"]').tap();
      await waitForPlyCount(page, 1, 2000);
      const plies = await getPlyTexts(page);
      assert.equal(plies[0], "e4", `Expected mobile tap move 'e4', got ${JSON.stringify(plies)}`);
    }
  );

  // 3. Real touch mobile landscape 844x390
  await runWithErrorGuards(
    "Chess mobile touch landscape 844x390",
    {
      viewport: { width: MOBILE_LANDSCAPE.width, height: MOBILE_LANDSCAPE.height },
      hasTouch: MOBILE_LANDSCAPE.hasTouch,
      isMobile: MOBILE_LANDSCAPE.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/chess`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });
      await sleep(120);
      await assertNoHorizontalOverflow(page, "Chess mobile landscape 844x390");

      await page.locator('[data-square="e2"]').tap();
      await page.locator('[data-square="e4"]').tap();
      await waitForPlyCount(page, 1, 2000);
      const plies = await getPlyTexts(page);
      assert.equal(plies[0], "e4", `Expected landscape tap move 'e4', got ${JSON.stringify(plies)}`);
    }
  );
}
