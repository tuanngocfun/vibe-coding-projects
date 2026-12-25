import assert from "node:assert/strict";

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const KEY = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", cw: "e", ccw: "q", ride: "Space" };

const solution = (page, folder, prefix, index) => page.evaluate(async ([dir, name, i]) => {
  const { solve } = await import(`/games/${dir}/${name}Engine.js`);
  const { LEVELS } = await import(`/games/${dir}/${name}Levels.js`);
  return solve(LEVELS[i]);
}, [folder, prefix, index]);

const stats = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1")));
const text = (page, id) => page.locator(`[data-testid="${id}"]`).textContent();

/** Press keys one at a time, waiting for each animation through the real page. */
async function play(page, path, pause) {
  for (const action of path) {
    await page.keyboard.press(KEY[action]);
    await page.waitForTimeout(pause(action));
  }
}

export async function runPuzzlesE2E({ baseUrl, runWithErrorGuards }) {
  await runWithErrorGuards("Signwright: solve, save, undo and return to the same level", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/signwright`, { waitUntil: "networkidle" });
    await page.locator('[data-level="1"]').click();
    const path = await solution(page, "signwright", "signwright", 1);
    await play(page, path.slice(0, 3), () => 150);
    assert.equal(await text(page, "signwright-moves"), "3");
    await page.keyboard.press("z");
    assert.equal(await text(page, "signwright-moves"), "2");
    await play(page, path.slice(2), () => 150);
    await page.locator('[data-testid="signwright-result"]').waitFor({ state: "visible" });
    assert.equal((await stats(page)).signwright["loose-wire"], path.length);
    assert.equal(await page.locator(".level-btn.is-solved").count(), 1);
    await page.locator('[data-testid="signwright-result"] [data-action="next"]').click();
    assert.equal(await page.locator('.level-btn[aria-current="true"]').textContent(), "3");
    await page.reload({ waitUntil: "networkidle" });
    assert.equal(await page.locator('.level-btn[aria-current="true"]').textContent(), "3");
    await page.locator('[data-action="back-hub"]').click();
    assert.match(await page.locator('[data-stats-for="signwright"]').textContent(), /1 of 10/);
  });

  await runWithErrorGuards("Signwright: swipes walk on a phone", PHONE, async (page) => {
    await page.goto(`${baseUrl}/play/signwright`, { waitUntil: "networkidle" });
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x: 150, y: 300 }]);
    await send("touchMove", [{ x: 185, y: 300 }]);
    await page.waitForFunction(() => document.querySelector('[data-testid="signwright-moves"]').textContent === "1");
    await send("touchEnd", []);
    const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(content <= width);
  });

  await runWithErrorGuards("Quarter Turn: turn, ride and light the lamp to finish", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/quarter-turn`, { waitUntil: "networkidle" });
    await page.locator('[data-level="4"]').click();
    const path = await solution(page, "quarter-turn", "quarter", 4);
    const turns = path.filter((action) => action.endsWith("cw")).length;
    assert.ok(path.includes("ride"));
    await play(page, path, (action) => ({ cw: 520, ccw: 520, ride: 600 }[action] ?? 290));
    await page.locator('[data-testid="quarter-result"]').waitFor({ state: "visible" });
    assert.equal(await text(page, "quarter-lamps"), "1/1");
    assert.equal((await stats(page)).quarterTurn["brass-block"], turns);
    await page.keyboard.press("r");
    assert.equal(await text(page, "quarter-turns"), "0");
    assert.equal(await page.locator('[data-testid="quarter-result"]').isVisible(), false);
  });

  await runWithErrorGuards("Quarter Turn: swipe turns and a tap walks", PHONE, async (page) => {
    await page.goto(`${baseUrl}/play/quarter-turn`, { waitUntil: "networkidle" });
    const box = await page.locator(".stage-canvas").boundingBox();
    // The far end of the roof the lamplighter starts on.
    const spot = await page.evaluate(async () => {
      const { QuarterEngine } = await import("/games/quarter-turn/quarterEngine.js");
      const { topAt, topPoint, viewSize } = await import("/games/quarter-turn/quarterArt.js");
      const { LEVELS } = await import("/games/quarter-turn/quarterLevels.js");
      const engine = new QuarterEngine(LEVELS[0]);
      const [name, path] = [...engine.reach()].at(-1);
      const [x, y] = topPoint(engine, name, 0);
      const { w, h } = viewSize(engine.size);
      return { fx: x / w, fy: y / h, steps: path.length, hit: topAt(engine, x, y) === name };
    });
    assert.equal(spot.hit, true);
    assert.ok(spot.steps >= 2);
    await page.touchscreen.tap(box.x + box.width * spot.fx, box.y + box.height * spot.fy);
    // Each step is one undo: walking there and undoing back must match the path length.
    await page.waitForTimeout(spot.steps * 260 + 200);
    let undone = 0;
    while (await page.locator('.stage-panel [data-action="undo"]').isEnabled()) {
      await page.locator('.stage-panel [data-action="undo"]').click();
      undone += 1;
    }
    assert.equal(undone, spot.steps);

    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    await send("touchStart", [{ x: 250, y: 300 }]);
    await send("touchMove", [{ x: 180, y: 300 }]);
    await send("touchMove", [{ x: 80, y: 300 }]);
    await send("touchEnd", []);
    await page.waitForTimeout(600);
    assert.equal(await text(page, "quarter-turns"), "1", "one swipe is one quarter turn");
  });

  await runWithErrorGuards("Quarter Turn: Last Quarter can be finished by touch alone", PHONE, async (page) => {
    await page.goto(`${baseUrl}/play/quarter-turn`, { waitUntil: "networkidle" });
    await page.locator('[data-level="7"]').tap();
    const path = await solution(page, "quarter-turn", "quarter", 7);
    for (const action of path) {
      await page.locator(`.stage-panel [data-action="${action}"]`).tap();
      await page.waitForTimeout(action.endsWith("cw") ? 520 : 290);
    }
    await page.locator('[data-testid="quarter-result"]').waitFor({ state: "visible" });
    assert.equal(await text(page, "quarter-lamps"), "3/3");
    assert.ok((await stats(page)).quarterTurn["last-quarter"] > 0);
  });

  await runWithErrorGuards("Puzzles stand still behind Settings", DESKTOP, async (page) => {
    await page.goto(`${baseUrl}/play/quarter-turn`, { waitUntil: "networkidle" });
    // Start a long walk, then open Settings part of the way.
    const box = await page.locator(".stage-canvas").boundingBox();
    const spot = await page.evaluate(async () => {
      const { QuarterEngine } = await import("/games/quarter-turn/quarterEngine.js");
      const { topPoint, viewSize } = await import("/games/quarter-turn/quarterArt.js");
      const { LEVELS } = await import("/games/quarter-turn/quarterLevels.js");
      const engine = new QuarterEngine(LEVELS[0]);
      const [name, path] = [...engine.reach()].at(-1);
      const [x, y] = topPoint(engine, name, 0);
      const { w, h } = viewSize(engine.size);
      return { fx: x / w, fy: y / h, steps: path.length };
    });
    await page.mouse.click(box.x + box.width * spot.fx, box.y + box.height * spot.fy);
    await page.locator('[data-action="open-settings"]').click();
    await page.waitForTimeout(spot.steps * 260 + 200);
    for (const key of ["e", "ArrowLeft", "ArrowRight"]) await page.keyboard.press(key);
    await page.keyboard.press("Escape");
    await page.locator("dialog.settings-dialog").waitFor({ state: "hidden" });
    assert.equal(await text(page, "quarter-turns"), "0", "keys typed in Settings must not turn the building");
    let walked = 0;
    while (await page.locator('.stage-panel [data-action="undo"]').isEnabled()) {
      await page.locator('.stage-panel [data-action="undo"]').click();
      walked += 1;
    }
    assert.ok(walked < spot.steps, `the walk must stop, but took ${walked} of ${spot.steps} steps`);

    await page.locator('[data-switch="signwright"]').click();
    await page.locator('[data-testid="signwright-canvas"]').waitFor();
    await page.locator('[data-action="open-settings"]').click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    assert.equal(await text(page, "signwright-moves"), "0");
  });

  for (const [width, height] of [[320, 640], [390, 844], [844, 390]]) {
    await runWithErrorGuards(`Puzzle buttons fit a finger at ${width}x${height}`, { ...PHONE, viewport: { width, height } }, async (page) => {
      for (const id of ["signwright", "quarter-turn"]) {
        await page.goto(`${baseUrl}/play/${id}`, { waitUntil: "networkidle" });
        const small = await page.evaluate(() => [...document.querySelectorAll(".stage-panel button")]
          .filter((button) => button.offsetParent && (button.offsetWidth < 44 || button.offsetHeight < 44))
          .map((button) => `${button.textContent.trim()} ${button.offsetWidth}x${button.offsetHeight}`));
        assert.deepEqual(small, [], id);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id);
      }
      await page.goto(`${baseUrl}/play/signwright`, { waitUntil: "networkidle" });
      await page.locator(".verb-key summary").tap();
      assert.equal(await page.locator(".verb-key dd").first().isVisible(), true, "the verb list opens on every screen");
    });
  }

  await runWithErrorGuards("Switching through every game leaves one animation loop", DESKTOP, async (page) => {
    await page.addInitScript(() => {
      const real = window.requestAnimationFrame.bind(window);
      window.__frames = 0;
      window.requestAnimationFrame = (fn) => { window.__frames += 1; return real(fn); };
    });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    const loops = () => page.evaluate(() => new Promise((resolve) => {
      const before = window.__frames;
      let ticks = 0;
      // One probe loop of our own, subtracted below.
      const probe = () => {
        ticks += 1;
        if (ticks < 30) requestAnimationFrame(probe);
        else resolve((window.__frames - before) / ticks - 1);
      };
      requestAnimationFrame(probe);
    }));
    await page.locator('[data-launch="tidewall"]').click();
    for (const id of ["glide-hockey", "signwright", "quarter-turn", "tidewall", "signwright"]) {
      await page.locator(`[data-switch="${id}"]`).click();
      await page.waitForFunction((game) => document.querySelector("[data-active-game]").dataset.activeGame === game && document.querySelector(".stage-canvas"), id);
      assert.ok(await loops() <= 1.2, `${id} must run a single loop`);
    }
    await page.locator('[data-action="back-hub"]').click();
    await page.waitForTimeout(400);
    assert.ok(await loops() <= 1.2, "the hub must run a single loop");
  });

  await runWithErrorGuards("Phone switcher keeps the current game in view", PHONE, async (page) => {
    await page.goto(`${baseUrl}/play/quarter-turn`, { waitUntil: "networkidle" });
    const inView = await page.locator('[data-switch="quarter-turn"]').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth;
    });
    assert.equal(inView, true);
  });
}
