import assert from "node:assert/strict";

const DESKTOP = { viewport: { width: 1280, height: 800 } };

/** Count calls on a game engine's prototype and keep a handle on the live instance. */
async function spyOnEngine(page, modulePath, className, methods) {
  await page.evaluate(
    async ([path, cls, names]) => {
      const mod = await import(path);
      window.__calls = {};
      for (const name of names) {
        const original = mod[cls].prototype[name];
        window.__calls[name] = 0;
        mod[cls].prototype[name] = function (...args) {
          window.__calls[name] += 1;
          window.__engine = this;
          return original.apply(this, args);
        };
      }
    },
    [modulePath, className, methods]
  );
}

const spyTetris = (page, methods) => spyOnEngine(page, "/games/tetris/tetrisEngine.js", "TetrisEngine", methods);
const spyAlien = (page, methods) => spyOnEngine(page, "/games/alien-shooter/alienEngine.js", "AlienEngine", methods);

async function pressSpace(page, times) {
  for (let i = 0; i < times; i += 1) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(60);
  }
}

export async function runRegressionE2E({ baseUrl, runWithErrorGuards }) {
  await runWithErrorGuards("Regression: Space reaches the game after a pointer click on a button", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
    await spyTetris(page, ["restart", "hardDrop"]);
    await page.click('.tetris-actions-panel [data-action="restart"]');
    await pressSpace(page, 3);
    assert.deepEqual(
      await page.evaluate(() => window.__calls),
      { restart: 1, hardDrop: 3 },
      "Space after clicking Restart must hard-drop, not restart again"
    );

    const mute = page.locator('[data-action="toggle-mute"]');
    await mute.click();
    const muted = await mute.getAttribute("aria-pressed");
    await pressSpace(page, 1);
    assert.equal(await mute.getAttribute("aria-pressed"), muted, "Space after clicking Mute must not toggle mute");
    assert.equal(await page.evaluate(() => window.__calls.hardDrop), 4);

    await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="alien-canvas"]').waitFor({ state: "visible" });
    await spyAlien(page, ["restart"]);
    await page.click('[data-testid="alien-restart-btn"]');
    await pressSpace(page, 3);
    assert.equal(await page.evaluate(() => window.__calls.restart), 1, "Space after clicking Restart must fire, not restart");
  });

  await runWithErrorGuards("Regression: Alien Shooter respects browser shortcuts and pauses on focus loss", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="alien-canvas"]').waitFor({ state: "visible" });
    await spyAlien(page, ["restart", "update"]);
    await page.waitForFunction(() => Boolean(window.__engine));

    const shortcut = await page.evaluate(() => {
      const results = {};
      for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
        const event = new KeyboardEvent("keydown", {
          code: "KeyR", key: "r", [modifier]: true, bubbles: true, cancelable: true
        });
        document.body.dispatchEvent(event);
        results[modifier] = event.defaultPrevented;
      }
      return { results, restarts: window.__calls.restart };
    });
    assert.deepEqual(
      shortcut,
      { results: { ctrlKey: false, metaKey: false, altKey: false }, restarts: 0 },
      "Ctrl/Cmd/Alt+R must reach the browser and must not restart the run"
    );

    const overlay = page.locator('[data-testid="alien-paused-overlay"]');
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await overlay.waitFor({ state: "visible" });
    assert.equal(await page.evaluate(() => window.__engine.status), "paused", "A hidden tab must pause the run");

    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    });
    await page.locator('[data-action="resume"]').click();
    await overlay.waitFor({ state: "hidden" });
    await page.keyboard.down("ArrowRight");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await overlay.waitFor({ state: "visible" });
    assert.equal(await page.evaluate(() => window.__engine.input.right), false, "Held keys must be released on blur");
    await page.keyboard.up("ArrowRight");
  });

  await runWithErrorGuards("Regression: a two-player game switched to vs AI is not recorded", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/chess`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="chess-board"]').waitFor({ state: "visible" });
    await page.click('[data-mode="local"]');
    // White walks into Fool's Mate, then hands Black's mating move to the AI.
    for (const [from, to] of [["f2", "f3"], ["e7", "e5"], ["g2", "g4"]]) {
      await page.click(`[data-square="${from}"]`);
      await page.click(`[data-square="${to}"]`);
    }
    await page.click('[data-mode="ai"]');
    await page.waitForFunction(() => /checkmate/i.test(document.querySelector('[data-testid="chess-status"]').textContent));
    const record = await page.evaluate(() => ({
      shown: ["w", "d", "l"].map((k) => document.querySelector(`[data-role="rec-${k}"]`).textContent),
      stored: JSON.parse(localStorage.getItem("arcade-trio:stats:v1") || "null")?.chess ?? null
    }));
    assert.deepEqual(record.shown, ["0", "0", "0"]);
    assert.ok(!record.stored || record.stored.losses === 0, "A mixed-mode game must not reach the stored record");
  });

  await runWithErrorGuards("Tetris: held keys slide at a fixed rate and stop on focus loss", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
    await spyTetris(page, ["tick"]);
    await page.waitForFunction(() => Boolean(window.__engine));
    await page.keyboard.down("ArrowLeft");
    await page.waitForTimeout(420);
    const reachedWall = await page.evaluate(() => Math.min(...window.__engine.getState().current.cells.map((cell) => cell.x)));
    assert.equal(reachedWall, 0, "Holding Left must slide the piece to the wall without key repeat events");
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(await page.evaluate(() => window.__engine.paused), true, "Losing focus must pause");
    await page.keyboard.up("ArrowLeft");
  });

  await runWithErrorGuards("Tetris: Sprint finishes at 40 lines, saves the time and leaves Marathon records alone", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.click('[data-mode="sprint"]');
    await spyTetris(page, ["tick"]);
    await page.waitForFunction(() => window.__engine?.mode === "sprint");
    await page.evaluate(() => {
      const engine = window.__engine;
      engine.lines = 39;
      engine.elapsedMs = 61_000;
      for (let c = 0; c < 9; c += 1) engine.board[19][c] = "J";
      engine.current = { type: "I", x: 7, y: 2, rotation: 1 };
    });
    await page.keyboard.press("Space");
    const overlay = page.locator('[data-role="gameover-overlay"]');
    await overlay.waitFor({ state: "visible" });
    assert.match(await overlay.innerText(), /40 lines/i);
    const stats = await page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1")).tetris);
    assert.equal(stats.highScore, 0);
    assert.equal(stats.bestLines, 0);
    assert.ok(stats.bestSprintMs >= 61_000 && stats.bestSprintMs < 63_000, `sprint time ${stats.bestSprintMs}`);
    assert.match(await page.evaluate(() => localStorage.getItem("arcade-trio:tokens:v1")), /tetris-sprint/);
  });

  await runWithErrorGuards("Alien Shooter: Nova charges, fires from the keyboard and clears bullets", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="alien-canvas"]').waitFor({ state: "visible" });
    await spyAlien(page, ["update"]);
    await page.waitForFunction(() => Boolean(window.__engine));
    const nova = page.locator('[data-testid="alien-nova-btn"]');
    assert.equal(await nova.isDisabled(), true, "Nova starts empty");
    await page.evaluate(() => {
      window.__engine.novaCharge = 1;
      window.__engine._fireEnemyBullet({ x: 60, y: 60, height: 20, type: "striker" });
    });
    await page.waitForFunction(() => !document.querySelector('[data-testid="alien-nova-btn"]').disabled);
    await page.keyboard.press("KeyE");
    const after = await page.evaluate(() => ({ charge: window.__engine.novaCharge, bullets: window.__engine.enemyBullets.length }));
    assert.deepEqual(after, { charge: 0, bullets: 0 });
  });

  await runWithErrorGuards("Alien Shooter: touch steers relative to the thumb", {
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true
  }, async (page) => {
    await page.goto(`${baseUrl}/play/alien-shooter`, { waitUntil: "networkidle" });
    const box = await page.locator('[data-testid="alien-canvas"]').boundingBox();
    await spyAlien(page, ["update"]);
    await page.waitForFunction(() => Boolean(window.__engine));
    const [before, landed] = await page.evaluate(async ({ x, y }) => {
      const canvas = document.querySelector('[data-testid="alien-canvas"]');
      const start = window.__engine.player.x;
      canvas.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, cancelable: true, pointerId: 5, pointerType: "touch", isPrimary: true, button: 0, clientX: x, clientY: y
      }));
      await new Promise((resolve) => setTimeout(resolve, 150));
      return [start, window.__engine.player.x];
    }, { x: box.x + 20, y: box.y + box.height - 30 });
    assert.equal(landed, before, "Touching down must not make the ship jump to the thumb");
  });

  await runWithErrorGuards("Chess: drag, hint, arrow keys and autosave", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/chess`, { waitUntil: "networkidle" });
    const square = (name) => page.locator(`[data-square="${name}"]`);
    const plies = () => page.locator("[data-ply]").allTextContents();
    await square("e2").waitFor({ state: "visible" });
    await page.click('[data-mode="local"]');

    const drag = async (from, to) => {
      const start = await square(from).boundingBox();
      const end = await square(to).boundingBox();
      await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 6 });
      await page.mouse.up();
    };
    await drag("e2", "e4");
    assert.deepEqual(await plies(), ["e4"], "Dragging a piece must play the move");
    await drag("e7", "e2");
    assert.deepEqual(await plies(), ["e4"], "An illegal drop must change nothing");
    assert.equal(await page.locator(".is-dragging").count(), 0, "The dragged copy must be cleaned up");
    await page.click('[data-square="e5"]');
    assert.deepEqual(await plies(), ["e4", "e5"], "After an illegal drop the piece stays selected");

    await page.click('[data-action="hint"]');
    await page.locator(".is-hint").first().waitFor({ state: "visible" });
    assert.equal(await page.locator(".is-hint").count(), 2);

    assert.equal(await page.locator('[data-square][tabindex="0"]').count(), 1, "The board is a single tab stop");
    await square("g1").focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowLeft");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.square), "f2");

    await page.reload({ waitUntil: "networkidle" });
    await square("e4").waitFor({ state: "visible" });
    assert.deepEqual(await plies(), ["e4", "e5"], "An unfinished game must survive a reload");
    assert.equal(await page.locator('[data-mode="local"]').getAttribute("aria-pressed"), "true");
  });

  await runWithErrorGuards("Chess: Expert thinks off the main thread", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/chess`, { waitUntil: "networkidle" });
    await page.click('[data-difficulty="expert"]');
    const workerStarted = page.waitForEvent("worker");
    await page.click('[data-square="d2"]');
    await page.evaluate(() => {
      window.__longestGap = 0;
      let last = performance.now();
      (function tick() {
        const now = performance.now();
        window.__longestGap = Math.max(window.__longestGap, now - last);
        last = now;
        requestAnimationFrame(tick);
      })();
    });
    await page.click('[data-square="d4"]');
    await workerStarted;
    await page.waitForFunction(() => document.querySelectorAll("[data-ply]").length === 2, null, { timeout: 8000 });
    const gap = await page.evaluate(() => window.__longestGap);
    assert.ok(gap < 400, `The page must stay responsive while Expert thinks, longest frame gap ${Math.round(gap)}ms`);
    console.log(`  [Chess] longest frame gap during an Expert move: ${Math.round(gap)}ms`);
  });

  await runWithErrorGuards("Platform: settings pause the game, stay out of its controls and persist", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
    await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
    await spyTetris(page, ["tick", "hardDrop", "restart"]);
    await page.waitForFunction(() => Boolean(window.__engine));
    await page.click('[data-action="open-settings"]');
    assert.equal(await page.evaluate(() => window.__engine.paused), true, "Opening settings must pause");
    await page.locator('[data-setting="blockSymbols"]').check();
    await page.locator('[data-setting="musicVolume"]').focus();
    await page.keyboard.press("KeyR");
    await page.keyboard.press("Space");
    await page.keyboard.press("Home");
    assert.deepEqual(
      await page.evaluate(() => [window.__calls.restart, window.__calls.hardDrop]),
      [0, 0],
      "Keys typed in the dialog must not reach the game"
    );
    await page.keyboard.press("Escape");
    await page.locator("dialog.settings-dialog").waitFor({ state: "hidden" });
    await page.reload({ waitUntil: "networkidle" });
    await page.click('[data-action="open-settings"]');
    assert.equal(await page.locator('[data-setting="blockSymbols"]').isChecked(), true);
    assert.equal(await page.locator('[data-output="musicVolume"]').textContent(), "Off");
  });

  await runWithErrorGuards("Platform: earned tokens show on the hub and cabinet screens are alive", DESKTOP, async (page) => {
    await page.addInitScript(() => {
      localStorage.setItem("arcade-trio:tokens:v1", JSON.stringify({ schemaVersion: 1, earned: { "chess-win": 1 } }));
    });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    assert.equal(await page.locator(".token.is-earned").count(), 1);
    assert.equal(await page.locator(".token").count(), 12);
    const snapshot = () => page.evaluate(() => [...document.querySelectorAll("[data-attract]")].map((canvas) => canvas.toDataURL()));
    const before = await snapshot();
    await page.waitForTimeout(1600);
    const after = await snapshot();
    after.forEach((image, i) => assert.notEqual(image, before[i], `cabinet screen ${i + 1} must be animating`));
  });
}
