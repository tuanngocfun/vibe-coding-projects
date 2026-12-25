import assert from "node:assert/strict";
import { spyOnEngine } from "./engine-spy.mjs";

const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const TIDE = ["/games/tidewall/tidewallEngine.js", "TidewallEngine"];
const HOCKEY = ["/games/glide-hockey/hockeyEngine.js", "HockeyEngine"];

/** Install the spy from the hub, before the game creates its engine. */
async function openWithSpy(page, baseUrl, id, [path, name]) {
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await spyOnEngine(page, path, name, ["update"]);
  await page.locator(`[data-launch="${id}"]`).click();
  await page.locator(".stage-canvas").waitFor();
  await page.waitForFunction(() => document.querySelector(".stage-canvas").width > 100);
  // The hub's demo used the same class; forget it so the handle is the game's own engine.
  await page.evaluate(() => { window.__engine = null; });
}

async function touch(page, points) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await send("touchStart", points[0]);
  for (const step of points.slice(1)) await send("touchMove", step);
  return { cdp, end: () => send("touchEnd", []) };
}

async function assertFits(page, label) {
  const [content, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(content <= width, `${label} overflows: ${content} > ${width}`);
}

export async function runActionE2E({ baseUrl, runWithErrorGuards }) {
  await runWithErrorGuards("Tidewall: keys, pausing, Settings and a saved run", DESKTOP, async (page) => {
    await openWithSpy(page, baseUrl, "tidewall", TIDE);
    await page.keyboard.press("ArrowUp");
    await page.waitForFunction(() => window.__engine?.s > 3);
    await page.evaluate(() => { window.__engine.items.length = 0; });
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => window.__engine.lane === -1);

    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.locator('[data-testid="tidewall-paused"]').waitFor({ state: "visible" });
    const held = await page.evaluate(() => window.__engine.s);
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => window.__engine.s), held, "nothing moves while paused");
    await page.keyboard.press("p");
    await page.waitForFunction((s) => window.__engine.s > s, held);

    await page.locator('[data-action="open-settings"]').click();
    assert.equal(await page.locator('[data-testid="tidewall-paused"]').isVisible(), true, "Settings pauses the run");
    await page.keyboard.press("Escape");
    await page.keyboard.press("p");

    await page.evaluate(() => { window.__engine.floats = 7; window.__engine.end("sea"); });
    await page.locator('[data-testid="tidewall-result"]').waitFor({ state: "visible" });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1")).tidewall);
    assert.ok(saved.bestDistance >= 3);
    assert.equal(saved.bestFloats, 7);
    await page.keyboard.press("r");
    assert.equal(await page.locator('[data-testid="tidewall-result"]').isVisible(), false);
    assert.ok(await page.evaluate(() => window.__engine.s) < 2, "Restart begins a new run");
  });

  await runWithErrorGuards("Tidewall: swipes steer, jump and slide on a phone", PHONE, async (page) => {
    await openWithSpy(page, baseUrl, "tidewall", TIDE);
    await assertFits(page, "Tidewall phone");
    const swipe = async (dx, dy) => {
      const { end } = await touch(page, [[{ x: 195, y: 350 }], [{ x: 195 + dx, y: 350 + dy }]]);
      await end();
    };
    await swipe(0, -70);
    await page.waitForFunction(() => window.__engine.s > 0.2 && window.__engine.jumpTimer > 0);
    await page.evaluate(() => { window.__engine.items.length = 0; });
    await swipe(80, 0);
    await page.waitForFunction(() => window.__engine.lane === 1);
    await swipe(0, 70);
    await page.waitForFunction(() => window.__engine.slideTimer > 0);
  });

  await runWithErrorGuards("Glide Hockey: mouse play, a win, and the record", DESKTOP, async (page) => {
    await openWithSpy(page, baseUrl, "glide-hockey", HOCKEY);
    await page.waitForFunction(() => Boolean(window.__engine));
    const box = await page.locator(".stage-canvas").boundingBox();
    const start = await page.evaluate(() => ({ ...window.__engine.mallets[0] }));
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.25, { steps: 6 });
    await page.waitForFunction(({ x, y }) => Math.hypot(window.__engine.mallets[0].x - x, window.__engine.mallets[0].y - y) > 30, start);

    await page.evaluate(() => {
      const engine = window.__engine;
      engine.score[0] = 6;
      Object.assign(engine.puck, { x: 180, y: 30, vx: 0, vy: -900 });
      Object.assign(engine.mallets[1], { x: 60, y: 200 });
    });
    await page.locator('[data-testid="hockey-result"]').waitFor({ state: "visible" });
    assert.match(await page.locator('[data-testid="hockey-result"]').textContent(), /You win/);
    const wins = await page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1")).hockey.wins);
    assert.equal(wins, 1);
    const earned = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("arcade-trio:tokens:v1")).earned));
    assert.deepEqual(earned, ["hockey-win"]);
  });

  await runWithErrorGuards("Glide Hockey: a win counts once even if the player restarts or leaves at once", DESKTOP, async (page) => {
    const winNow = () => page.evaluate(() => new Promise((resolve) => {
      const engine = window.__engine;
      engine.score[0] = 6;
      Object.assign(engine.puck, { x: 180, y: 30, vx: 0, vy: -900 });
      Object.assign(engine.mallets[1], { x: 60, y: 200 });
      const wait = () => (engine.winner === 0 ? resolve() : requestAnimationFrame(wait));
      wait();
    }));
    const record = () => page.evaluate(() => JSON.parse(localStorage.getItem("arcade-trio:stats:v1"))?.hockey);
    await openWithSpy(page, baseUrl, "glide-hockey", HOCKEY);
    await page.waitForFunction(() => Boolean(window.__engine));

    await winNow();
    assert.equal(await page.locator('[data-testid="hockey-result"]').isVisible(), false, "the card is still to come");
    await page.keyboard.press("r");
    assert.deepEqual(await record(), { wins: 1, losses: 0 });

    await page.waitForFunction(() => window.__engine.winner === null);
    await winNow();
    await page.locator('[data-action="back-hub"]').click();
    assert.deepEqual(await record(), { wins: 2, losses: 0 });
    assert.match(await page.locator('[data-stats-for="glide-hockey"]').textContent(), /2W/);
    assert.equal(await page.locator(".token.is-earned").count(), 1);

    await openWithSpy(page, baseUrl, "glide-hockey", HOCKEY);
    await page.waitForFunction(() => Boolean(window.__engine));
    await winNow();
    await page.locator('[data-testid="hockey-result"]').waitFor({ state: "visible" });
    await page.waitForTimeout(300);
    assert.deepEqual(await record(), { wins: 3, losses: 0 }, "the result card must not count the match again");
  });

  await runWithErrorGuards("Glide Hockey: two fingers move two strikers", PHONE, async (page) => {
    await openWithSpy(page, baseUrl, "glide-hockey", HOCKEY);
    await assertFits(page, "Glide Hockey phone");
    await page.locator('[data-action="mode-duo"]').click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForFunction(() => window.__engine?.mode === "duo");
    const box = await page.locator(".stage-canvas").boundingBox();
    const at = (fx, fy, id) => ({ x: box.x + box.width * fx, y: box.y + box.height * fy, id });
    const { end } = await touch(page, [
      [at(0.5, 0.85, 0), at(0.5, 0.15, 1)],
      [at(0.25, 0.8, 0), at(0.75, 0.2, 1)]
    ]);
    await page.waitForFunction(() => window.__engine.mallets[0].x < 130 && window.__engine.mallets[1].x > 230);
    await end();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(await page.locator('[data-testid="hockey-paused"]').isVisible(), true);
  });
}
