import assert from "node:assert/strict";
import { spyTetris } from "./engine-spy.mjs";

const STATS_STORAGE_KEY = "arcade-trio:stats:v1";
const MUTE_STORAGE_KEY = "arcade-trio:muted";
const EXPECTED_GAME_IDS = ["tetris", "alien-shooter", "chess", "tidewall", "glide-hockey", "signwright", "quarter-turn"];
const XSS_PAYLOAD = "<img src=x onerror='window.__xss=1'>Boom";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertSecurityHeaders(res, label) {
  assert.equal(
    res.headers.get("x-content-type-options"),
    "nosniff",
    `${label}: expected x-content-type-options: nosniff`
  );
  assert.equal(
    res.headers.get("referrer-policy"),
    "strict-origin-when-cross-origin",
    `${label}: expected referrer-policy: strict-origin-when-cross-origin`
  );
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

async function readTetrisBadgeScore(page) {
  const text = (await page.locator('[data-stats-for="tetris"] strong').textContent()) ?? "";
  const numeric = Number(text.replace(/,/g, "").trim());
  assert.ok(Number.isFinite(numeric), `Expected numeric Tetris badge score, got "${text}"`);
  return numeric;
}

async function playTetrisHardDrops(page, count = 1) {
  await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
  for (let i = 0; i < count; i += 1) {
    await page.keyboard.press("Space");
    await sleep(120);
  }
  const scoreText = (await page.locator('[data-testid="tetris-score"]').textContent()) ?? "0";
  return Number(scoreText.replace(/,/g, "").trim());
}

async function runHttpChecks(baseUrl) {
  const start = Date.now();

  // HTML app routes
  const htmlRoutes = [
    "/",
    "/play/tetris",
    "/play/tetris/",
    "/play/alien-shooter",
    "/play/alien-shooter/",
    "/play/chess",
    "/play/chess/"
  ];
  for (const route of htmlRoutes) {
    const res = await fetch(`${baseUrl}${route}`);
    assert.equal(res.status, 200, `GET ${route} status`);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/i, `GET ${route} content-type`);
    assertSecurityHeaders(res, `GET ${route}`);
    await res.text();
  }

  // Static assets
  const assetChecks = [
    { path: "/styles/hub.css", mime: /text\/css/i },
    { path: "/js/app.js", mime: /javascript/i }
  ];
  for (const asset of assetChecks) {
    const res = await fetch(`${baseUrl}${asset.path}`);
    assert.equal(res.status, 200, `GET ${asset.path} status`);
    assert.match(res.headers.get("content-type") ?? "", asset.mime, `GET ${asset.path} content-type`);
    assertSecurityHeaders(res, `GET ${asset.path}`);
    await res.text();
  }

  // API endpoints
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200, "GET /api/health status");
  assert.match(healthRes.headers.get("content-type") ?? "", /application\/json/i, "GET /api/health content-type");
  assertSecurityHeaders(healthRes, "GET /api/health");
  const health = await healthRes.json();
  assert.equal(health.ok, true, "health.ok");
  assert.equal(health.service, "arcade-trio", "health.service");
  assert.deepEqual(health.games, EXPECTED_GAME_IDS, "health.games");

  const gamesRes = await fetch(`${baseUrl}/api/games`);
  assert.equal(gamesRes.status, 200, "GET /api/games status");
  assert.match(gamesRes.headers.get("content-type") ?? "", /application\/json/i, "GET /api/games content-type");
  assertSecurityHeaders(gamesRes, "GET /api/games");
  const games = await gamesRes.json();
  assert.ok(Array.isArray(games), "games response must be an array");
  assert.equal(games.length, EXPECTED_GAME_IDS.length, "games array length");
  assert.deepEqual(games.map((g) => g.id), EXPECTED_GAME_IDS, "games IDs");

  // 404 responses
  const apiNotFoundRes = await fetch(`${baseUrl}/api/not-found`);
  assert.equal(apiNotFoundRes.status, 404, "GET /api/not-found status");
  assert.match(apiNotFoundRes.headers.get("content-type") ?? "", /application\/json/i, "GET /api/not-found content-type");
  assertSecurityHeaders(apiNotFoundRes, "GET /api/not-found");
  assert.deepEqual(await apiNotFoundRes.json(), { error: "Not Found" });

  for (const missingPath of ["/missing.js", "/play/unknown", "/play/chess/extra"]) {
    const res = await fetch(`${baseUrl}${missingPath}`);
    assert.equal(res.status, 404, `GET ${missingPath} status`);
    assert.match(res.headers.get("content-type") ?? "", /text\/plain/i, `GET ${missingPath} content-type`);
    assertSecurityHeaders(res, `GET ${missingPath}`);
    await res.text();
  }

  // HEAD checks
  const headChecks = [
    { path: "/", status: 200 },
    { path: "/play/chess", status: 200 },
    { path: "/api/health", status: 200 },
    { path: "/api/games", status: 200 },
    { path: "/missing.js", status: 404 }
  ];
  for (const check of headChecks) {
    const res = await fetch(`${baseUrl}${check.path}`, { method: "HEAD" });
    assert.equal(res.status, check.status, `HEAD ${check.path} status`);
    assertSecurityHeaders(res, `HEAD ${check.path}`);
    const body = await res.arrayBuffer();
    assert.equal(body.byteLength, 0, `HEAD ${check.path} body must be empty`);
  }

  // 405 Method Not Allowed checks
  for (const postPath of ["/api/health", "/play/tetris"]) {
    const res = await fetch(`${baseUrl}${postPath}`, { method: "POST" });
    assert.equal(res.status, 405, `POST ${postPath} status`);
    assert.equal(res.headers.get("allow"), "GET, HEAD", `POST ${postPath} allow header`);
    assertSecurityHeaders(res, `POST ${postPath}`);
    await res.text();
  }

  console.log(`[PASS] Platform HTTP routes & security headers (${Date.now() - start}ms)`);
}

export async function runPlatformE2E({ baseUrl, runWithErrorGuards }) {
  // 1. Live Wrangler HTTP routes & headers
  await runHttpChecks(baseUrl);

  // 2. Hub responsive viewports, shortcuts, history nav, trailing-slash deep links, focus ring
  await runWithErrorGuards(
    "Platform Hub responsive desktop",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');
      for (const gameId of EXPECTED_GAME_IDS) {
        assert.equal(await page.locator(`[data-game="${gameId}"]`).isVisible(), true);
      }
      await assertNoHorizontalOverflow(page, "Hub desktop 1280x800");

      // Keyboard focus-visible check on .launch-btn
      let focusedLaunchBtn = false;
      for (let i = 0; i < 8; i += 1) {
        await page.keyboard.press("Tab");
        const isLaunch = await page.evaluate(() => {
          const el = document.activeElement;
          return Boolean(el && el.classList.contains("launch-btn"));
        });
        if (isLaunch) {
          focusedLaunchBtn = true;
          break;
        }
      }
      assert.equal(focusedLaunchBtn, true, "Expected Tab navigation to reach a .launch-btn");
      const outline = await page.evaluate(() => {
        const el = document.activeElement;
        const style = window.getComputedStyle(el);
        return {
          matchesFocusVisible: el.matches(":focus-visible"),
          outlineStyle: style.outlineStyle,
          outlineWidth: parseFloat(style.outlineWidth) || 0
        };
      });
      assert.equal(outline.matchesFocusVisible, true, ".launch-btn should match :focus-visible");
      assert.notEqual(outline.outlineStyle, "none", ".launch-btn outlineStyle should not be none");
      assert.ok(outline.outlineWidth > 0, `Expected outlineWidth > 0, got ${outline.outlineWidth}`);
    }
  );

  for (const vp of [
    { label: "Platform Hub responsive mobile 390x844", width: 390, height: 844 },
    { label: "Platform Hub responsive landscape 844x390", width: 844, height: 390 }
  ]) {
    await runWithErrorGuards(
      vp.label,
      { viewport: { width: vp.width, height: vp.height }, hasTouch: true, isMobile: true },
      async (page) => {
        await page.goto(baseUrl, { waitUntil: "networkidle" });
        await page.waitForSelector('[data-screen="hub"]');
        for (const gameId of EXPECTED_GAME_IDS) {
          assert.equal(await page.locator(`[data-game="${gameId}"]`).isVisible(), true);
        }
        await assertNoHorizontalOverflow(page, vp.label);
      }
    );
  }

  await runWithErrorGuards(
    "Platform shortcuts, history navigation & trailing-slash deep links",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');

      // Modifier keys must be ignored on Hub
      await page.keyboard.press("Control+1");
      await page.keyboard.press("Meta+2");
      await page.keyboard.press("Alt+3");
      await sleep(120);
      assert.equal(await page.locator('[data-screen="hub"]').isVisible(), true, "Modifier shortcuts must stay on Hub");

      // Editable input targets must be ignored on Hub
      await page.evaluate(() => {
        const input = document.createElement("input");
        input.id = "e2e-temp-input";
        document.body.appendChild(input);
        input.focus();
      });
      await page.keyboard.press("1");
      await sleep(120);
      assert.equal(await page.locator('[data-screen="hub"]').isVisible(), true, "Shortcut inside input must stay on Hub");
      await page.evaluate(() => {
        document.getElementById("e2e-temp-input")?.remove();
      });

      // Shortcuts 1, 2, 3 launch Tetris, Alien Shooter, Chess
      const shortcutTargets = [
        { key: "1", gameId: "tetris", url: `${baseUrl}/play/tetris`, selector: '[data-testid="tetris-canvas"]' },
        { key: "2", gameId: "alien-shooter", url: `${baseUrl}/play/alien-shooter`, selector: '[data-testid="alien-canvas"]' },
        { key: "3", gameId: "chess", url: `${baseUrl}/play/chess`, selector: '[data-testid="chess-board"]' }
      ];
      for (const target of shortcutTargets) {
        await page.keyboard.press(target.key);
        await page.waitForURL(target.url);
        await page.waitForSelector(target.selector, { state: "visible" });
        await page.click('[data-action="back-hub"]');
        await page.waitForSelector('[data-screen="hub"]');
      }

      // History Back/Forward across Hub -> Tetris -> Chess -> Alien Shooter
      await page.click('[data-launch="tetris"]');
      await page.waitForURL(`${baseUrl}/play/tetris`);
      await page.waitForSelector('[data-testid="tetris-canvas"]', { state: "visible" });

      await page.click('[data-switch="chess"]');
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.waitForSelector('[data-testid="chess-board"]', { state: "visible" });

      await page.click('[data-switch="alien-shooter"]');
      await page.waitForURL(`${baseUrl}/play/alien-shooter`);
      await page.waitForSelector('[data-testid="alien-canvas"]', { state: "visible" });

      await page.goBack();
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.waitForSelector('[data-testid="chess-board"]', { state: "visible" });

      await page.goBack();
      await page.waitForURL(`${baseUrl}/play/tetris`);
      await page.waitForSelector('[data-testid="tetris-canvas"]', { state: "visible" });

      await page.goBack();
      await page.waitForURL(`${baseUrl}/`);
      await page.waitForSelector('[data-screen="hub"]');

      await page.goForward();
      await page.waitForURL(`${baseUrl}/play/tetris`);
      await page.waitForSelector('[data-testid="tetris-canvas"]', { state: "visible" });

      await page.goForward();
      await page.waitForURL(`${baseUrl}/play/chess`);
      await page.waitForSelector('[data-testid="chess-board"]', { state: "visible" });

      await page.goForward();
      await page.waitForURL(`${baseUrl}/play/alien-shooter`);
      await page.waitForSelector('[data-testid="alien-canvas"]', { state: "visible" });

      // Trailing-slash deep links + reload
      for (const route of [
        { path: "/play/tetris/", selector: '[data-testid="tetris-canvas"]' },
        { path: "/play/alien-shooter/", selector: '[data-testid="alien-canvas"]' },
        { path: "/play/chess/", selector: '[data-testid="chess-board"]' }
      ]) {
        await page.goto(`${baseUrl}${route.path}`, { waitUntil: "networkidle" });
        await page.waitForSelector(route.selector, { state: "visible" });
        await page.reload({ waitUntil: "networkidle" });
        await page.waitForSelector(route.selector, { state: "visible" });
      }
    }
  );

  // 3. Rapid switching & RAF/interval leak check
  await runWithErrorGuards(
    "Platform rapid switching & RAF/interval leak check",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      await page.addInitScript(() => {
        const liveRafs = new Set();
        const liveIntervals = new Set();
        const origRaf = window.requestAnimationFrame.bind(window);
        const origCaf = window.cancelAnimationFrame.bind(window);
        const origSetInterval = window.setInterval.bind(window);
        const origClearInterval = window.clearInterval.bind(window);

        window.requestAnimationFrame = (cb) => {
          let id = 0;
          id = origRaf((ts) => {
            liveRafs.delete(id);
            cb(ts);
          });
          liveRafs.add(id);
          return id;
        };

        window.cancelAnimationFrame = (id) => {
          liveRafs.delete(id);
          return origCaf(id);
        };

        window.setInterval = (...args) => {
          const id = origSetInterval(...args);
          liveIntervals.add(id);
          return id;
        };

        window.clearInterval = (id) => {
          liveIntervals.delete(id);
          return origClearInterval(id);
        };

        window.__e2eGetLiveHandles = () => ({
          rafCount: liveRafs.size,
          intervalCount: liveIntervals.size
        });
      });

      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');
      // The live cabinet screens share exactly one animation loop.
      await page.waitForFunction(() => window.__e2eGetLiveHandles().rafCount === 1);

      const sequence = [
        "tetris",
        "alien-shooter",
        "chess",
        "tetris",
        "chess",
        "alien-shooter",
        "tetris",
        "alien-shooter",
        "chess",
        "alien-shooter",
        "tetris",
        "chess"
      ];

      await page.click(`[data-launch="${sequence[0]}"]`);
      for (let i = 1; i < sequence.length; i += 1) {
        const nextId = sequence[i];
        // Mix immediate clicks (racing async import) with slightly delayed clicks
        if (i % 3 === 0) {
          await sleep(80);
        }
        await page.locator(`[data-switch="${nextId}"]`).click();
      }

      // With reduced motion the hub draws still screens and runs no loop at all,
      // so any callback left alive here must have leaked from a game.
      await page.locator('[data-action="open-settings"]').click();
      await page.locator('[data-setting="reduceMotion"]').check();
      await page.locator('[data-settings-action="done"]').click();
      await page.locator('[data-action="back-hub"]').click();
      await page.waitForSelector('[data-screen="hub"]');
      await sleep(350);

      const state = await page.evaluate(() => ({
        screen: document.querySelector("[data-screen]")?.getAttribute("data-screen") ?? null,
        hasAlert: Boolean(document.querySelector('[role="alert"]')),
        hasGameContainer: Boolean(document.querySelector("[data-game-container]")),
        hasGameArtifact: Boolean(
          document.querySelector('[data-testid="tetris-canvas"], [data-testid="alien-canvas"], [data-testid="chess-board"]')
        ),
        handles: window.__e2eGetLiveHandles()
      }));

      assert.equal(state.screen, "hub", "Expected to be on Hub screen");
      assert.equal(state.hasAlert, false, "No error alert should be visible on Hub");
      assert.equal(state.hasGameContainer, false, "No game container should remain mounted");
      assert.equal(state.hasGameArtifact, false, "No game canvas/board should remain mounted");
      assert.equal(state.handles.rafCount, 0, `Expected 0 live RAF callbacks, got ${state.handles.rafCount}`);
      assert.equal(state.handles.intervalCount, 0, `Expected 0 live setInterval timers, got ${state.handles.intervalCount}`);
    }
  );

  // 4. Storage failure & recovery + Mute persistence E2E
  await runWithErrorGuards(
    "Platform storage QuotaExceeded recovery & mute persistence",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      await page.addInitScript((statsKey) => {
        const origSetItem = Storage.prototype.setItem;
        if (window.name !== "e2e-storage-seeded" && window.name !== "e2e-storage-recovered") {
          window.name = "e2e-storage-seeded";
          origSetItem.call(
            window.localStorage,
            statsKey,
            JSON.stringify({
              tetris: { highScore: 10, bestLines: 1 },
              alien: { highScore: 0, bestWave: 0 },
              chess: { wins: 0, draws: 0, losses: 0 }
            })
          );
          window.__failStorageWrites = true;
        } else {
          window.__failStorageWrites = false;
        }

        Storage.prototype.setItem = function (key, value) {
          if (window.__failStorageWrites) {
            throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
          }
          return origSetItem.call(this, key, value);
        };
      }, STATS_STORAGE_KEY);

      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(await readTetrisBadgeScore(page), 10, "Pre-seeded stale Tetris score should start at 10");

      // Play Tetris while writes throw QuotaExceededError
      await page.click('[data-launch="tetris"]');
      const score1 = await playTetrisHardDrops(page, 1);
      assert.ok(score1 > 10, `Expected first Tetris hard drop score > 10, got ${score1}`);

      await page.click('[data-action="back-hub"]');
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(
        await readTetrisBadgeScore(page),
        score1,
        "Hub badge must display new in-memory score even when storage writes failed"
      );

      // Switch to Chess and back to Hub — memory score must survive navigation
      await page.click('[data-launch="chess"]');
      await page.waitForSelector('[data-testid="chess-board"]', { state: "visible" });
      await page.click('[data-action="back-hub"]');
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(
        await readTetrisBadgeScore(page),
        score1,
        "Hub badge must preserve in-memory score after switching to another game"
      );

      // Confirm localStorage still contains stale 10 while writes are blocked
      const staleRaw = await page.evaluate((k) => window.localStorage.getItem(k), STATS_STORAGE_KEY);
      assert.equal(JSON.parse(staleRaw).tetris.highScore, 10, "Stale localStorage should still be 10 before recovery");

      // Re-enable writes and achieve a strictly higher score so write() persists
      await page.evaluate(() => {
        window.__failStorageWrites = false;
        window.name = "e2e-storage-recovered";
      });

      await page.click('[data-launch="tetris"]');
      let score2 = 0;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        score2 = await playTetrisHardDrops(page, 1);
        if (score2 > score1) break;
      }
      assert.ok(score2 > score1, `Expected recovery Tetris score (${score2}) > first score (${score1})`);

      // Wait briefly to confirm write happened, then reload and verify persistence
      await sleep(100);
      await page.reload({ waitUntil: "networkidle" });
      await page.waitForSelector('[data-testid="tetris-canvas"]', { state: "visible" });
      await page.click('[data-action="back-hub"]');
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(await readTetrisBadgeScore(page), score2, "Recovered score must persist across reload");

      const persistedRaw = await page.evaluate((k) => window.localStorage.getItem(k), STATS_STORAGE_KEY);
      const persisted = JSON.parse(persistedRaw);
      assert.equal(persisted.tetris.highScore, score2, "localStorage highScore must match recovered score");

      // Mute toggle persistence across reload
      const muteBtn = page.locator('[data-action="toggle-mute"]');
      const soundIs = (status) => page.locator(`[data-action="toggle-mute"][data-sound="${status}"]`).waitFor();
      await soundIs("on");
      assert.equal(await muteBtn.getAttribute("aria-pressed"), "false");
      assert.match((await muteBtn.textContent()) ?? "", /Sound On/i);

      await muteBtn.click();
      assert.equal(await muteBtn.getAttribute("aria-pressed"), "true");
      assert.match((await muteBtn.textContent()) ?? "", /Muted/i);
      assert.equal(await page.evaluate((k) => window.localStorage.getItem(k), MUTE_STORAGE_KEY), "1");

      await page.reload({ waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(await muteBtn.getAttribute("aria-pressed"), "true", "Muted state must persist after reload");
      assert.match((await muteBtn.textContent()) ?? "", /Muted/i);

      await muteBtn.click();
      await soundIs("on");
      assert.equal(await muteBtn.getAttribute("aria-pressed"), "false");
      assert.match((await muteBtn.textContent()) ?? "", /Sound On/i);
      assert.equal(await page.evaluate((k) => window.localStorage.getItem(k), MUTE_STORAGE_KEY), "0");

      await page.reload({ waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');
      assert.equal(await muteBtn.getAttribute("aria-pressed"), "false", "Unmuted state must persist after reload");
      assert.match((await muteBtn.textContent()) ?? "", /Sound On|Tap for sound/i);
    }
  );

  // 5. Forced module load failure + XSS text safety + Retry E2E
  await runWithErrorGuards(
    "Platform forced module failure, XSS safety & Retry recovery",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      const modulePattern = "**/games/tetris/tetrisView.js*";
      const throwingModule = `throw new Error(${JSON.stringify(XSS_PAYLOAD)});\n`;

      await page.route(modulePattern, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: throwingModule
        });
      });

      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.waitForSelector('[data-screen="hub"]');

      // Launch Tetris -> error panel with literal XSS text, no execution, no injected <img>
      await page.click('[data-launch="tetris"]');
      const alertPanel = page.locator('[role="alert"]');
      await alertPanel.waitFor({ state: "visible" });
      const messageText = (await page.locator("[data-error-message]").textContent()) ?? "";
      assert.equal(messageText, XSS_PAYLOAD, "Error message must render XSS payload as literal text");
      assert.equal(await page.evaluate(() => window.__xss), undefined, "XSS payload must NOT execute");
      assert.equal(await page.locator("[data-error-message] img").count(), 0, "No <img> may be injected");

      // Back to Hub returns cleanly
      await page.click('[data-error-action="hub"]');
      await page.waitForSelector('[data-screen="hub"]');

      // Reopen Tetris (still failing), remove route interception, click Retry
      await page.click('[data-launch="tetris"]');
      await alertPanel.waitFor({ state: "visible" });
      await page.unroute(modulePattern);
      await page.click('[data-error-action="retry"]');
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible", timeout: 5000 });
    },
    {
      allowConsoleError: (text) => text.includes("Failed to load tetris:")
    }
  );

  // 6. A failed static dependency is cached independently of its entry module.
  // A fresh document, not another retry query on the entry, clears this map.
  await runWithErrorGuards(
    "Platform nested module failure & Reload Page recovery",
    { viewport: { width: 1280, height: 800 } },
    async (page) => {
      const enginePattern = "**/games/tetris/tetrisEngine.js*";
      const failureMessage = "E2E simulated nested module failure";
      await page.route(enginePattern, async (route) => {
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        const source = await response.text();
        await route.fulfill({
          status: 200,
          contentType: "application/javascript; charset=utf-8",
          body: `throw new Error(${JSON.stringify(failureMessage)});\n${source}`
        });
      });

      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await page.click('[data-launch="tetris"]');
      const alertPanel = page.locator('[role="alert"]');
      await alertPanel.waitFor({ state: "visible" });
      assert.equal(await page.locator("[data-error-message]").textContent(), failureMessage);

      // Even after the engine is restored, its failed evaluation record stays
      // cached when Retry only changes the tetrisView entry-module URL.
      await page.unroute(enginePattern);
      await page.click('[data-error-action="retry"]');
      await alertPanel.waitFor({ state: "visible" });
      assert.equal(await page.locator("[data-error-message]").textContent(), failureMessage);

      await page.click('[data-error-action="reload"]');
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible", timeout: 10000 });
      assert.equal(new URL(page.url()).pathname, "/play/tetris");
      assert.equal(await alertPanel.count(), 0);
    },
    {
      allowConsoleError: (text) => text.includes("Failed to load tetris:")
    }
  );

  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await runWithErrorGuards(`Platform Settings keeps keys away from the page at ${viewport.width}px`, { viewport }, async (page) => {
      const dialog = page.locator("dialog.settings-dialog");
      const settingsButton = page.getByRole("button", { name: "Settings", exact: true });
      const focusInDialog = () => page.evaluate(() => Boolean(document.activeElement.closest("dialog")));

      await page.goto(baseUrl, { waitUntil: "networkidle" });
      assert.equal(await settingsButton.count(), 1, "Settings needs an accessible name even when its label is hidden");
      await settingsButton.click();
      assert.equal(await focusInDialog(), true, "Opening with a pointer must move focus into the dialog");
      await page.keyboard.press("1");
      assert.equal(await dialog.isVisible(), true, "Hub shortcuts must not work behind the dialog");
      assert.equal(await page.locator('[data-screen="hub"]').count(), 1);
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });

      await settingsButton.focus();
      await page.keyboard.press("Enter");
      await dialog.waitFor({ state: "visible" });
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(
        await page.evaluate(() => document.activeElement.dataset.action),
        "open-settings",
        "Keyboard users must return to the button they came from"
      );

      await page.goto(`${baseUrl}/play/tetris`, { waitUntil: "networkidle" });
      await page.locator('[data-testid="tetris-canvas"]').waitFor({ state: "visible" });
      await spyTetris(page, ["tick", "restart", "hardDrop"]);
      await page.keyboard.press("Space");
      const score = await page.evaluate(() => window.__engine.score);
      assert.ok(score > 0);
      await settingsButton.click();
      await page.keyboard.press("KeyR");
      // Clicking plain text inside the dialog drops focus to the page body.
      await page.locator("#settings-title").click();
      await page.keyboard.press("KeyR");
      await page.keyboard.press("KeyP");
      assert.deepEqual(
        await page.evaluate(() => [window.__calls.restart, window.__engine.score, window.__engine.paused]),
        [0, score, true],
        "Typing behind an open dialog must not cost the player their run"
      );
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await page.keyboard.press("Space");
      assert.equal(await dialog.isVisible(), false, "Space after a pointer visit must not reopen Settings");
    });
  }

  await runWithErrorGuards("Platform Settings opened during loading pauses the game that arrives", {
    viewport: { width: 1280, height: 800 }
  }, async (page) => {
    for (const [id, file, overlay] of [
      ["tetris", "tetrisView.js", '[data-role="pause-overlay"]'],
      ["alien-shooter", "alienView.js", '[data-testid="alien-paused-overlay"]']
    ]) {
      let release;
      const held = new Promise((resolve) => { release = resolve; });
      await page.route(`**/${file}*`, async (route) => {
        await held;
        await route.continue();
      });
      await page.goto(`${baseUrl}/`, { waitUntil: "load" });
      await page.waitForFunction((gameId) => Boolean(document.querySelector(`[data-launch="${gameId}"]`)), id);
      await page.locator(`[data-launch="${id}"]`).click();
      await page.locator('[data-action="open-settings"]').click();
      release();
      await page.locator(overlay).waitFor({ state: "attached" });
      await sleep(250);
      assert.equal(await page.locator(overlay).evaluate((el) => el.hidden), false, `${id} must not run behind Settings`);
      assert.equal(await page.locator("dialog.settings-dialog").isVisible(), true);
    }
  });

  await runWithErrorGuards("Platform Settings restarts the cabinet demos only for motion changes", {
    viewport: { width: 1280, height: 800 }
  }, async (page) => {
    await page.addInitScript(() => {
      window.__demoMounts = 0;
      const width = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "width");
      Object.defineProperty(HTMLCanvasElement.prototype, "width", {
        ...width,
        set(value) {
          if (this.dataset.attract) window.__demoMounts += 1;
          width.set.call(this, value);
        }
      });
    });
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForFunction(() => window.__demoMounts === 7);
    await page.locator('[data-action="open-settings"]').click();
    await page.locator('[data-setting="musicVolume"]').fill("20");
    await page.locator('[data-setting="blockSymbols"]').check();
    await sleep(150);
    assert.equal(await page.evaluate(() => window.__demoMounts), 7, "Unrelated settings must leave the demos running");
    await page.locator('[data-setting="reduceMotion"]').check();
    await page.waitForFunction(() => window.__demoMounts === 14);
  });
}
