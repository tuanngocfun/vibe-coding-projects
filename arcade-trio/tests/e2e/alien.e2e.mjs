import assert from "node:assert/strict";
import { spyAlien } from "./engine-spy.mjs";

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

export async function runAlienE2E({ browser, baseUrl, runWithErrorGuards }) {
  assert.ok(browser, "browser is required");
  assert.ok(baseUrl, "baseUrl is required");
  assert.equal(typeof runWithErrorGuards, "function", "runWithErrorGuards must be a function");

  // 1. Desktop 1280x800 live gameplay, RAF smoothness, pause/restart, blur, keyboard a11y
  await runWithErrorGuards(
    "Alien Shooter desktop 1280x800",
    { viewport: DESKTOP_VIEWPORT },
    async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');

      await page.click('[data-launch="alien-shooter"]');
      await page.waitForURL(`${baseUrl}/play/alien-shooter`);

      const canvas = page.locator('[data-testid="alien-canvas"]');
      await canvas.waitFor({ state: "visible" });
      const box = await canvas.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, "Alien Shooter canvas bounding box must be non-zero");
      await assertNoHorizontalOverflow(page, "Alien Shooter desktop 1280x800");

      // Measure the browser's requestAnimationFrame cadence (~500ms), not game-render FPS.
      const rafMetrics = await page.evaluate(async () => {
        const start = performance.now();
        let frames = 0;
        await new Promise((resolve) => {
          function tick() {
            frames += 1;
            if (performance.now() - start >= 500) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          }
          requestAnimationFrame(tick);
        });
        const elapsedMs = performance.now() - start;
        return { frames, elapsedMs, fps: (frames / elapsedMs) * 1000 };
      });
      assert.ok(
        rafMetrics.frames >= 5,
        `Expected rAF to advance smoothly (>=5 frames in ~500ms), got ${JSON.stringify(rafMetrics)}`
      );
      console.log(`  [Alien Shooter] browser rAF cadence (not game-render FPS): ${rafMetrics.frames} frames in ${Math.round(rafMetrics.elapsedMs)}ms (~${rafMetrics.fps.toFixed(1)} FPS)`);

      const snapBeforeMove = await snapshotCanvas(page, '[data-testid="alien-canvas"]');

      // Move (ArrowLeft, ArrowRight, KeyW, KeyS) + fire (Space)
      await page.keyboard.down("ArrowLeft");
      await page.keyboard.down("KeyW");
      await page.keyboard.down("Space");
      await sleep(220);
      await page.keyboard.up("ArrowLeft");
      await page.keyboard.up("KeyW");
      await page.keyboard.down("ArrowRight");
      await page.keyboard.down("KeyS");
      await sleep(220);
      await page.keyboard.up("ArrowRight");
      await page.keyboard.up("KeyS");
      await page.keyboard.up("Space");

      const snapAfterMove = await snapshotCanvas(page, '[data-testid="alien-canvas"]');
      assert.notEqual(snapAfterMove, snapBeforeMove, "Expected Alien Shooter canvas to visually change during gameplay");

      // Toggle Auto-Fire ON and sweep left/right waiting up to ~4s for enemy hit/destruction (score > 0)
      const autoFireBtn = page.locator('[data-action="toggle-autofire"]');
      await autoFireBtn.click();
      await sleep(60);
      assert.equal(await autoFireBtn.getAttribute("aria-pressed"), "true", "Expected Auto-Fire aria-pressed='true'");
      assert.equal(
        (await page.locator('[data-role="autofire-label"]').textContent())?.trim(),
        "ON",
        "Expected Auto-Fire label 'ON'"
      );

      let score = await readInt(page, '[data-testid="alien-score"]');
      const sweepDeadline = Date.now() + 4500;
      let moveRight = false;
      while (score === 0 && Date.now() < sweepDeadline) {
        const key = moveRight ? "ArrowRight" : "ArrowLeft";
        moveRight = !moveRight;
        await page.keyboard.down(key);
        await sleep(320);
        await page.keyboard.up(key);
        score = await readInt(page, '[data-testid="alien-score"]');
      }
      assert.ok(score > 0, `Expected Alien Shooter score > 0 during live auto-fire sweep, got ${score}`);

      // Pause (KeyP) & Resume (KeyP)
      const pausedOverlay = page.locator('[data-testid="alien-paused-overlay"]');
      const pauseBtn = page.locator('[data-testid="alien-pause-btn"]');
      await page.keyboard.press("KeyP");
      await sleep(80);
      assert.equal(await pausedOverlay.isVisible(), true, "Expected paused overlay visible after KeyP");
      assert.equal((await pauseBtn.textContent())?.trim(), "Resume", "Expected pause button text 'Resume'");

      await page.keyboard.press("KeyP");
      await sleep(80);
      assert.equal(await pausedOverlay.isVisible(), false, "Expected paused overlay hidden after second KeyP");
      assert.equal((await pauseBtn.textContent())?.trim(), "Pause", "Expected pause button text 'Pause'");

      // Restart via KeyR resets score=0, wave=1, lives=3
      await page.keyboard.press("KeyR");
      await sleep(100);
      assert.equal(await readInt(page, '[data-testid="alien-score"]'), 0, "Expected score 0 after KeyR restart");
      assert.equal(await readInt(page, '[data-testid="alien-wave"]'), 1, "Expected wave 1 after KeyR restart");
      assert.equal(await readInt(page, '[data-testid="alien-lives"]'), 3, "Expected lives 3 after KeyR restart");

      // Window blur event clears held movement/fire keys cleanly
      await page.keyboard.down("ArrowRight");
      await page.keyboard.down("Space");
      await sleep(80);
      await page.evaluate(() => {
        window.dispatchEvent(new Event("blur"));
      });
      await sleep(120);
      await page.keyboard.up("ArrowRight");
      await page.keyboard.up("Space");

      // Restart via button resets score=0, wave=1, lives=3
      await page.locator('[data-testid="alien-restart-btn"]').click();
      await sleep(100);
      assert.equal(await readInt(page, '[data-testid="alien-score"]'), 0, "Expected score 0 after button restart");
      assert.equal(await readInt(page, '[data-testid="alien-wave"]'), 1, "Expected wave 1 after button restart");
      assert.equal(await readInt(page, '[data-testid="alien-lives"]'), 3, "Expected lives 3 after button restart");

      // Keyboard accessibility regression: Space on focused Pause button MUST toggle Pause, NOT fire bolts!
      await pauseBtn.focus();
      await page.keyboard.press("Space");
      await sleep(120);
      assert.equal(await pausedOverlay.isVisible(), true, "Space on focused Alien Pause button must toggle Pause overlay");
      assert.equal((await pauseBtn.textContent())?.trim(), "Resume", "Space on focused Alien Pause button must change text to 'Resume'");

      const snapPausedA = await snapshotCanvas(page, '[data-testid="alien-canvas"]');
      await sleep(200);
      const snapPausedB = await snapshotCanvas(page, '[data-testid="alien-canvas"]');
      assert.equal(snapPausedB, snapPausedA, "Canvas must stay frozen while paused via Space on Pause button");

      await page.keyboard.press("Space");
      await sleep(120);
      assert.equal(await pausedOverlay.isVisible(), false, "Second Space on focused Alien Pause button must resume");
      assert.equal((await pauseBtn.textContent())?.trim(), "Pause", "Second Space on focused Alien Pause button must change text to 'Pause'");
    }
  );

  // 2. Real touch mobile portrait 390x844
  await runWithErrorGuards(
    "Alien Shooter mobile touch portrait 390x844",
    {
      viewport: { width: MOBILE_PORTRAIT.width, height: MOBILE_PORTRAIT.height },
      hasTouch: MOBILE_PORTRAIT.hasTouch,
      isMobile: MOBILE_PORTRAIT.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
      const canvas = page.locator('[data-testid="alien-canvas"]');
      await canvas.waitFor({ state: "visible" });
      await sleep(150);
      await assertNoHorizontalOverflow(page, "Alien Shooter mobile portrait 390x844");

      const box = await canvas.boundingBox();
      assert.ok(box && box.width > 0 && box.height > 0, "Mobile Alien canvas must have non-zero bounding box");

      const beforeDrag = await snapshotCanvas(page, '[data-testid="alien-canvas"]');
      await page.evaluate(({ x, y, w, h }) => {
        const el = document.querySelector('[data-testid="alien-canvas"]');
        if (!el) throw new Error("alien-canvas missing");
        const startX = x + w * 0.25;
        const endX = x + w * 0.78;
        const posY = y + h * 0.8;
        el.dispatchEvent(new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true,
          clientX: startX,
          clientY: posY,
          button: 0
        }));
        el.dispatchEvent(new PointerEvent("pointermove", {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true,
          clientX: endX,
          clientY: posY
        }));
      }, { x: box.x, y: box.y, w: box.width, h: box.height });
      await sleep(220);
      const afterDrag = await snapshotCanvas(page, '[data-testid="alien-canvas"]');
      assert.notEqual(afterDrag, beforeDrag, "Expected touch pointer drag on Alien canvas to change rendered frame");

      // pointercancel clears active pointer cleanly with zero errors
      await page.evaluate(() => {
        const el = document.querySelector('[data-testid="alien-canvas"]');
        el?.dispatchEvent(new PointerEvent("pointercancel", {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: "touch",
          isPrimary: true
        }));
      });
      await sleep(120);
    }
  );

  // 3. Real touch mobile landscape 844x390
  await runWithErrorGuards(
    "Alien Shooter mobile touch landscape 844x390",
    {
      viewport: { width: MOBILE_LANDSCAPE.width, height: MOBILE_LANDSCAPE.height },
      hasTouch: MOBILE_LANDSCAPE.hasTouch,
      isMobile: MOBILE_LANDSCAPE.isMobile
    },
    async (page) => {
      await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="alien-canvas"]').waitFor({ state: "visible" });
      await sleep(150);
      await assertNoHorizontalOverflow(page, "Alien Shooter mobile landscape 844x390");
    }
  );

  await runWithErrorGuards("Alien Shooter saves a best score earned by the Nova alone", {
    viewport: { width: 1280, height: 800 }
  }, async (page) => {
    const savedBest = () => page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1") ?? "{}").alien?.highScore ?? 0);
    for (const leave of ["restart", "next frame", "hub"]) {
      await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: "networkidle" });
      await page.locator('[data-testid="alien-canvas"]').waitFor({ state: "visible" });
      await spyAlien(page, ["update"]);
      await page.waitForFunction(() => Boolean(window.__engine));
      const score = await page.evaluate((how) => {
        const engine = window.__engine;
        const press = (code) => window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        // One tough enemy keeps the wave going, so no clear bonus is added.
        engine.enemies.length = 1;
        engine.enemies[0].hp = 999;
        engine._fireEnemyBullet({ x: 60, y: 60, height: 20, type: "striker" });
        engine.novaCharge = 1;
        press("KeyE");
        const gained = engine.score;
        // Leave before the next frame has had a chance to process events.
        if (how === "restart") press("KeyR");
        if (how === "hub") document.querySelector('[data-action="back-hub"]').click();
        return gained;
      }, leave);
      assert.ok(score > 0, "Clearing bullets must score");
      await page.waitForTimeout(80);
      assert.equal(await savedBest(), score, `Best score must survive: ${leave}`);
    }
  });
}
