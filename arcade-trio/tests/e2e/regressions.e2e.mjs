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
}
