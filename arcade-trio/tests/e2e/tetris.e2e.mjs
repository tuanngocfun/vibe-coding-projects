import assert from "node:assert/strict";
import { spyTetris } from "./engine-spy.mjs";

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
const MOBILE_PORTRAIT = { width: 390, height: 844, hasTouch: true, isMobile: true };
const MOBILE_LANDSCAPE = { width: 844, height: 390, hasTouch: true, isMobile: true };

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

async function readInt(page, selector) {
  const raw = (await page.locator(selector).textContent()) ?? "0";
  const num = Number(raw.replace(/,/g, "").trim());
  assert.ok(Number.isFinite(num), `Expected numeric text for ${selector}, got "${raw}"`);
  return num;
}

async function snapshotCanvas(page, selector) {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!canvas) throw new Error(`Canvas not found: ${sel}`);
    return canvas.toDataURL("image/png");
  }, selector);
}

async function waitForCanvasChange(page, selector, before, timeoutMs = 600) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const after = await snapshotCanvas(page, selector);
    if (after !== before) return after;
    await sleep(30);
  }
  return snapshotCanvas(page, selector);
}

async function dispatchPointerCancelCycle(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`Element not found: ${sel}`);
    el.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      pointerId: 42,
      pointerType: "touch",
      isPrimary: true,
      button: 0
    }));
    el.dispatchEvent(new PointerEvent("pointercancel", {
      bubbles: true,
      cancelable: true,
      pointerId: 42,
      pointerType: "touch",
      isPrimary: true
    }));
  }, selector);
}

async function ensureRotatablePieceForTouchTest(page) {
  // Check if rotate-cw changes the canvas; if not (e.g. O-piece), hold or hard-drop to get a non-O piece.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const before = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
    await page.evaluate(() => {
      const btn = document.querySelector('[data-touch="rotate-cw"]');
      btn?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
    });
    await sleep(50);
    const after = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
    if (after !== before) return true;

    if (attempt === 0) {
      await page.locator('[data-touch="hold"]').tap();
    } else {
      await page.locator('[data-touch="hard-drop"]').tap();
    }
    await sleep(70);
  }
  return false;
}

export async function runTetrisE2E({ browser, baseUrl, runWithErrorGuards }) {
  assert.ok(browser, "browser is required");
  assert.ok(baseUrl, "baseUrl is required");
  assert.equal(typeof runWithErrorGuards, "function", "runWithErrorGuards must be a function");

  // 1. Desktop 1280x800 comprehensive gameplay & accessibility suite
  await runWithErrorGuards(
    "Tetris desktop 1280x800",
    { viewport: DESKTOP_VIEWPORT },
    async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');

      await page.click('[data-launch="tetris"]');
      await page.waitForURL(`${baseUrl}/play/tetris`);

      const canvas = page.locator('[data-testid="tetris-canvas"]');
      await canvas.waitFor({ state: "visible" });
      const box = await canvas.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, "Tetris canvas bounding box must be non-zero");
      await assertNoHorizontalOverflow(page, "Tetris desktop 1280x800");

      const initialSnap = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      const initialScore = await readInt(page, '[data-testid="tetris-score"]');
      assert.equal(initialScore, 0, `Expected initial Tetris score 0, got ${initialScore}`);

      // Exercise controls: Left, Right, Rotate CW, Rotate CCW, Soft Drop, Hold, multiple Hard Drops
      await page.keyboard.press("ArrowLeft");
      await sleep(50);
      const afterLeft = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      assert.notEqual(afterLeft, initialSnap, "Expected ArrowLeft to change Tetris canvas");

      await page.keyboard.press("ArrowRight");
      await sleep(50);
      await page.keyboard.press("ArrowRight");
      await sleep(50);
      const afterRight = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      assert.notEqual(afterRight, afterLeft, "Expected ArrowRight to change Tetris canvas");

      await page.keyboard.press("ArrowUp");
      await sleep(40);
      await page.keyboard.press("KeyZ");
      await sleep(40);
      await page.keyboard.press("ArrowDown");
      await sleep(40);
      const afterSoftDrop = await readInt(page, '[data-testid="tetris-score"]');
      assert.ok(afterSoftDrop >= 1, `Expected Soft Drop to award score >= 1, got ${afterSoftDrop}`);

      const holdBefore = await snapshotCanvas(page, '[data-testid="tetris-hold-canvas"]');
      await page.keyboard.press("KeyC");
      await sleep(60);
      const holdAfter = await snapshotCanvas(page, '[data-testid="tetris-hold-canvas"]');
      assert.notEqual(holdAfter, holdBefore, "Expected Hold (KeyC) to update hold preview canvas");

      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press("Space");
        await sleep(80);
      }
      const afterDropsScore = await readInt(page, '[data-testid="tetris-score"]');
      assert.ok(
        afterDropsScore > afterSoftDrop,
        `Expected hard drops to increase score above ${afterSoftDrop}, got ${afterDropsScore}`
      );
      const afterDropsSnap = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      assert.notEqual(afterDropsSnap, afterRight, "Expected hard drops to update board canvas");

      // Pause (KeyP) & Resume (KeyP)
      const pauseOverlay = page.locator('[data-role="pause-overlay"]');
      const pauseBtn = page.locator('[data-action="pause"]');
      await page.keyboard.press("KeyP");
      await sleep(80);
      assert.equal(await pauseOverlay.isVisible(), true, "Expected pause overlay visible after KeyP");
      assert.equal((await pauseBtn.textContent())?.trim(), "Resume", "Expected pause button text 'Resume' when paused");

      await page.keyboard.press("KeyP");
      await sleep(80);
      assert.equal(await pauseOverlay.isVisible(), false, "Expected pause overlay hidden after second KeyP");
      assert.equal((await pauseBtn.textContent())?.trim(), "Pause", "Expected pause button text 'Pause' when resumed");

      // Button Pause & button Resume
      await pauseBtn.click();
      await sleep(80);
      assert.equal(await pauseOverlay.isVisible(), true, "Expected pause overlay visible after clicking Pause button");
      await page.locator('[data-action="resume"]').click();
      await sleep(80);
      assert.equal(await pauseOverlay.isVisible(), false, "Expected pause overlay hidden after clicking Resume button");

      // Restart button resets score & lines to 0
      await page.locator('.tetris-actions-panel [data-action="restart"]').click();
      await sleep(100);
      assert.equal(await readInt(page, '[data-testid="tetris-score"]'), 0, "Expected score reset to 0 after Restart");
      assert.equal(await readInt(page, '[data-testid="tetris-lines"]'), 0, "Expected lines reset to 0 after Restart");

      // Focus-visible outline check on control button (trigger via keyboard Tab navigation)
      await page.locator('.tetris-actions-panel [data-action="restart"]').focus();
      await page.keyboard.press("Shift+Tab");
      const focusMetrics = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return { tag: null, action: null, focusVisible: false, outlineWidth: 0 };
        const cs = getComputedStyle(el);
        return {
          tag: el.tagName,
          action: el.getAttribute("data-action"),
          focusVisible: el.matches(":focus-visible"),
          outlineWidth: parseFloat(cs.outlineWidth) || 0,
          outlineStyle: cs.outlineStyle
        };
      });
      assert.equal(focusMetrics.action, "pause", `Expected Shift+Tab to focus pause button, got ${JSON.stringify(focusMetrics)}`);
      assert.equal(focusMetrics.focusVisible, true, "Expected focused control button to match :focus-visible");
      assert.ok(
        focusMetrics.outlineWidth > 0 && focusMetrics.outlineStyle !== "none",
        `Expected :focus-visible outline width > 0px, got ${JSON.stringify(focusMetrics)}`
      );

      // Keyboard accessibility regression: Space on focused Pause button MUST pause, NOT hard-drop!
      await pauseBtn.focus();
      const scoreBeforePauseSpace = await readInt(page, '[data-testid="tetris-score"]');
      await page.keyboard.press("Space");
      await sleep(100);
      assert.equal(await pauseOverlay.isVisible(), true, "Space on focused Pause button must open pause overlay");
      assert.equal((await pauseBtn.textContent())?.trim(), "Resume", "Space on focused Pause button must flip label to Resume");
      assert.equal(
        await readInt(page, '[data-testid="tetris-score"]'),
        scoreBeforePauseSpace,
        "Space on focused Pause button must NOT hard-drop or increase score"
      );

      // Press Space again on focused Pause button -> resumes!
      await page.keyboard.press("Space");
      await sleep(100);
      assert.equal(await pauseOverlay.isVisible(), false, "Second Space on focused Pause button must resume");
      assert.equal((await pauseBtn.textContent())?.trim(), "Pause", "Second Space on focused Pause button must flip label to Pause");
      assert.equal(
        await readInt(page, '[data-testid="tetris-score"]'),
        scoreBeforePauseSpace,
        "Resuming with Space on Pause button must NOT increase score"
      );

      // Focus Restart button after scoring, press Space -> restarts cleanly
      await canvas.click({ position: { x: 10, y: 10 } });
      await page.keyboard.press("Space"); // hard drop awards points
      await sleep(80);
      const scoreBeforeRestartSpace = await readInt(page, '[data-testid="tetris-score"]');
      assert.ok(scoreBeforeRestartSpace > 0, "Expected score > 0 before testing Space on Restart button");

      const restartBtn = page.locator('.tetris-actions-panel [data-action="restart"]');
      await restartBtn.focus();
      await page.keyboard.press("Space");
      await sleep(100);
      assert.equal(await readInt(page, '[data-testid="tetris-score"]'), 0, "Space on focused Restart button must reset score to 0");
      assert.equal(await readInt(page, '[data-testid="tetris-lines"]'), 0, "Space on focused Restart button must reset lines to 0");

      // Switch away via topbar pill and back cleanly
      await page.click('[data-switch="chess"]');
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.waitForSelector('[data-testid="chess-board"]', { state: "visible" });
      await page.click('[data-switch="tetris"]');
      await page.waitForURL(`${baseUrl}/play/tetris`);
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
    }
  );

  // 2. Real touch mobile portrait 390x844
  await runWithErrorGuards(
    "Tetris mobile touch portrait 390x844",
    {
      viewport: { width: MOBILE_PORTRAIT.width, height: MOBILE_PORTRAIT.height },
      hasTouch: MOBILE_PORTRAIT.hasTouch,
      isMobile: MOBILE_PORTRAIT.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
      await sleep(120);
      await assertNoHorizontalOverflow(page, "Tetris mobile portrait 390x844");

      const touchBar = page.locator(".tetris-touch-bar");
      assert.equal(await touchBar.isVisible(), true, "Expected touch controls bar visible on mobile portrait");

      // Tap touch buttons: Left, Right, Rotate CW, Hold, Hard Drop
      const snapStart = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      await page.locator('[data-touch="left"]').tap();
      await sleep(60);
      const snapAfterLeft = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      assert.notEqual(snapAfterLeft, snapStart, "Expected tapping touch Left to move piece");

      await page.locator('[data-touch="right"]').tap();
      await sleep(60);
      await page.locator('[data-touch="rotate-cw"]').tap();
      await sleep(60);

      const holdBefore = await snapshotCanvas(page, '[data-testid="tetris-hold-canvas"]');
      await page.locator('[data-touch="hold"]').tap();
      await sleep(60);
      const holdAfter = await snapshotCanvas(page, '[data-testid="tetris-hold-canvas"]');
      assert.notEqual(holdAfter, holdBefore, "Expected tapping touch Hold to update hold preview");

      // Count engine calls rather than merely checking score > 0: an implicit
      // capture release followed by a synthesized click must not drop twice.
      await page.evaluate(async () => {
        const { TetrisEngine } = await import("/games/tetris/tetrisEngine.js");
        const originalHardDrop = TetrisEngine.prototype.hardDrop;
        window.__tetrisTapDrops = 0;
        TetrisEngine.prototype.hardDrop = function (...args) {
          window.__tetrisTapDrops += 1;
          return originalHardDrop.apply(this, args);
        };
      });
      await page.locator('[data-touch="hard-drop"]').tap();
      await sleep(90);
      assert.equal(
        await page.evaluate(() => window.__tetrisTapDrops),
        1,
        "A single native touch tap must invoke hardDrop exactly once"
      );
      const mobileScore = await readInt(page, '[data-testid="tetris-score"]');
      assert.ok(mobileScore > 0, `Expected mobile hard-drop tap to increase score > 0, got ${mobileScore}`);

      // pointercancel regression #1: focus [data-touch="right"], pointerdown -> pointercancel,
      // then real keyboard Enter -> VERY FIRST activation MUST move piece & change canvas.
      await page.locator('.tetris-actions-panel [data-action="restart"]').tap();
      await sleep(100);
      const rightBtn = page.locator('[data-touch="right"]');
      await rightBtn.focus();
      await dispatchPointerCancelCycle(page, '[data-touch="right"]');
      await sleep(40);
      const beforeEnterRight = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      await page.keyboard.press("Enter");
      const afterEnterRight = await waitForCanvasChange(page, '[data-testid="tetris-canvas"]', beforeEnterRight, 300);
      assert.notEqual(
        afterEnterRight,
        beforeEnterRight,
        "First keyboard Enter after pointercancel on [data-touch='right'] must immediately move piece"
      );

      // pointercancel regression #2: ensure rotatable (non-O) piece, dispatch pointerdown -> pointercancel
      // on [data-touch="rotate-cw"], then dispatch click with detail: 0 -> VERY FIRST click must rotate & change canvas.
      await page.locator('.tetris-actions-panel [data-action="restart"]').tap();
      await sleep(100);
      const hasRotatable = await ensureRotatablePieceForTouchTest(page);
      assert.equal(hasRotatable, true, "Failed to find a rotatable (non-O) piece for rotate-cw pointercancel test");

      const rotateBtn = page.locator('[data-touch="rotate-cw"]');
      await rotateBtn.focus();
      await dispatchPointerCancelCycle(page, '[data-touch="rotate-cw"]');
      await sleep(40);
      const beforeDetail0Rotate = await snapshotCanvas(page, '[data-testid="tetris-canvas"]');
      await page.evaluate(() => {
        const el = document.querySelector('[data-touch="rotate-cw"]');
        el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
      });
      const afterDetail0Rotate = await waitForCanvasChange(page, '[data-testid="tetris-canvas"]', beforeDetail0Rotate, 300);
      assert.notEqual(
        afterDetail0Rotate,
        beforeDetail0Rotate,
        "First click (detail: 0) after pointercancel on [data-touch='rotate-cw'] must immediately rotate piece"
      );

      // Hold-repeat & mid-hold game switch: hold pointerdown on [data-touch="right"] ~350ms,
      // then switch directly to Chess and assert zero errors + Chess mounted cleanly.
      await page.locator('.tetris-actions-panel [data-action="restart"]').tap();
      await sleep(80);
      await page.evaluate(() => {
        const el = document.querySelector('[data-touch="right"]');
        el?.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 99,
          pointerType: "touch",
          isPrimary: true,
          button: 0
        }));
      });
      await sleep(350);
      await page.locator('[data-switch="chess"]').tap();
      await page.waitForURL(`${baseUrl}/play/chess`);
      await sleep(250);
      await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });
      assert.equal(await page.locator('[data-testid="chess-board"] [data-square]').count(), 64);
    }
  );

  // 3. Real touch mobile landscape 844x390
  await runWithErrorGuards(
    "Tetris mobile touch landscape 844x390",
    {
      viewport: { width: MOBILE_LANDSCAPE.width, height: MOBILE_LANDSCAPE.height },
      hasTouch: MOBILE_LANDSCAPE.hasTouch,
      isMobile: MOBILE_LANDSCAPE.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
      await sleep(120);
      await assertNoHorizontalOverflow(page, "Tetris mobile landscape 844x390");

      await page.locator('[data-touch="hard-drop"]').tap();
      await sleep(80);
      const score = await readInt(page, '[data-testid="tetris-score"]');
      assert.ok(score > 0, `Expected landscape hard-drop tap to score > 0, got ${score}`);
    }
  );

  await runWithErrorGuards("Tetris Sprint clock keeps real time through effects and slow frames, and stops on pause", {
    viewport: { width: 1280, height: 800 }
  }, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.click('[data-mode="sprint"]');
    await spyTetris(page, ["tick"]);
    await page.waitForFunction(() => window.__engine?.mode === "sprint");
    const drift = await page.evaluate(async () => {
      const engine = window.__engine;
      const nextFrame = () => new Promise(requestAnimationFrame);
      await nextFrame();
      const from = { real: performance.now(), game: engine.elapsedMs };
      for (let i = 0; i < 3; i += 1) {
        for (const row of [16, 17, 18, 19]) for (let c = 0; c < 9; c += 1) engine.board[row][c] = "J";
        engine.current = { type: "I", x: 7, y: 2, rotation: 1 };
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " " }));
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      const stall = performance.now();
      while (performance.now() - stall < 400);
      await nextFrame();
      await nextFrame();
      return { ms: engine.elapsedMs - from.game - (performance.now() - from.real), lines: engine.lines };
    });
    assert.equal(drift.lines, 12, "Setup must trigger the four-line effect three times");
    assert.ok(Math.abs(drift.ms) < 50, `Sprint clock drifted ${Math.round(drift.ms)}ms from real time`);

    await page.keyboard.press("KeyP");
    const pausedAt = await page.evaluate(() => window.__engine.elapsedMs);
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__engine.elapsedMs), pausedAt, "Paused time must not count");
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(100);
    const resumed = await page.evaluate(() => window.__engine.elapsedMs) - pausedAt;
    assert.ok(resumed > 0 && resumed < 250, `Resuming added ${Math.round(resumed)}ms`);
  });

  await runWithErrorGuards("Tetris holds survive a second key for the same move and end on pause", {
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true
  }, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
    await spyTetris(page, ["tick", "moveLeft"]);
    await page.waitForFunction(() => Boolean(window.__engine));
    await page.keyboard.down("KeyA");
    await page.keyboard.down("ArrowLeft");
    await page.keyboard.up("KeyA");
    await page.waitForTimeout(420);
    assert.equal(
      await page.evaluate(() => Math.min(...window.__engine.getState().current.cells.map((cell) => cell.x))),
      0,
      "Releasing A while Left is still held must keep sliding"
    );
    await page.keyboard.up("ArrowLeft");

    await page.evaluate(() => {
      document.querySelector('[data-touch="left"]').dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, cancelable: true, pointerId: 7, pointerType: "touch", isPrimary: true, button: 0
      }));
    });
    await page.waitForTimeout(400);
    await page.keyboard.press("KeyP");
    const calls = await page.evaluate(() => window.__calls.moveLeft);
    await page.keyboard.press("KeyP");
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => window.__calls.moveLeft), calls, "Pausing must end a held touch button");
  });
}
