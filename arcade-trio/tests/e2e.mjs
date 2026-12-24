import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const WRANGLER_BIN = path.join(PROJECT_ROOT, "node_modules", ".bin", "wrangler");
const PORT = 8787;
const HOST = "127.0.0.1";
const BASE_URL = `http://${HOST}:${PORT}`;

const DEFAULT_CHROMIUM_PATH = "/home/ngocnt/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";

function resolveChromiumExecutable() {
  if (process.env.CHROMIUM_PATH) {
    return process.env.CHROMIUM_PATH;
  }
  if (existsSync(DEFAULT_CHROMIUM_PATH)) {
    return DEFAULT_CHROMIUM_PATH;
  }
  return undefined;
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    try {
      child.kill("SIGTERM");
    } catch {
      // already exited
    }
  }
}

async function waitForServer(url, child, getStderr, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `wrangler dev exited early with code ${child.exitCode}.\nStderr:\n${getStderr()}`
      );
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.status === 200) {
        return;
      }
      lastError = new Error(`Health check returned HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await sleep(300);
  }

  throw new Error(
    `Timed out waiting for ${url} after ${timeoutMs}ms (${lastError?.message ?? "unknown"}).\nStderr:\n${getStderr()}`
  );
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `Horizontal overflow detected in ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  );
}

async function run() {
  const stderrChunks = [];
  const stdoutChunks = [];

  console.log(`Starting wrangler dev at ${BASE_URL}...`);
  const wrangler = spawn(WRANGLER_BIN, ["dev", "--port", String(PORT), "--ip", HOST], {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      WRANGLER_HIDE_BANNER: "true"
    }
  });

  wrangler.stdout.on("data", (chunk) => stdoutChunks.push(chunk.toString()));
  wrangler.stderr.on("data", (chunk) => stderrChunks.push(chunk.toString()));

  const getStderr = () => stderrChunks.join("");
  const getStdout = () => stdoutChunks.join("");

  let browser;
  try {
    await waitForServer(`${BASE_URL}/api/health`, wrangler, getStderr, 25000);
    console.log("wrangler dev is ready.");

    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    const consoleErrors = [];
    const pageErrors = [];
    const badResponses = [];
    let allowExpectedNotFound = false;

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (allowExpectedNotFound && text.includes("404")) return;
        consoleErrors.push(text);
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message || String(err));
    });
    page.on("response", (res) => {
      const status = res.status();
      const url = res.url();
      if (status >= 400) {
        if (allowExpectedNotFound && url.endsWith("/api/not-found") && status === 404) {
          return;
        }
        badResponses.push(`${status} ${url}`);
      }
    });

    // 1. Desktop (1280x800) Hub test
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-screen="hub"]');
    for (const gameId of ["tetris", "alien-shooter", "chess"]) {
      await page.waitForSelector(`[data-game="${gameId}"]`, { state: "visible" });
    }
    await assertNoHorizontalOverflow(page, "Hub (desktop 1280x800)");
    console.log("✓ Desktop Hub passed");

    // 2. Mobile (390x844) Hub test
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(150);
    for (const gameId of ["tetris", "alien-shooter", "chess"]) {
      assert.equal(await page.locator(`[data-game="${gameId}"]`).isVisible(), true);
    }
    await assertNoHorizontalOverflow(page, "Hub (mobile 390x844)");
    console.log("✓ Mobile Hub passed");

    // Restore desktop viewport for game tests
    await page.setViewportSize({ width: 1280, height: 800 });

    // 3. Tetris E2E
    await page.click('[data-launch="tetris"]');
    await page.waitForURL(`${BASE_URL}/play/tetris`);
    const tetrisCanvas = page.locator('[data-testid="tetris-canvas"]');
    await tetrisCanvas.waitFor({ state: "visible" });
    const tetrisBox = await tetrisCanvas.boundingBox();
    assert.ok(tetrisBox && tetrisBox.width > 0 && tetrisBox.height > 0, "Tetris canvas bounding box must be non-zero");

    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Space"); // hard drop awards +2 pts/cell
    await sleep(150);
    const tetrisScoreText = (await page.locator('[data-testid="tetris-score"]').textContent()) ?? "0";
    const tetrisScore = Number(tetrisScoreText.replace(/,/g, "").trim());
    assert.ok(tetrisScore > 0, `Expected Tetris score > 0 after hard drop, got ${tetrisScoreText}`);

    await page.keyboard.press("p"); // pause
    await sleep(100);

    // Check mobile overflow inside Tetris
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(150);
    await assertNoHorizontalOverflow(page, "Tetris (mobile 390x844)");
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.click('[data-action="back-hub"]');
    await page.waitForSelector('[data-screen="hub"]');
    console.log(`✓ Tetris E2E passed (score=${tetrisScore})`);

    // 4. Alien Shooter E2E
    await page.click('[data-launch="alien-shooter"]');
    await page.waitForURL(`${BASE_URL}/play/alien-shooter`);
    const alienCanvas = page.locator('[data-testid="alien-canvas"]');
    await alienCanvas.waitFor({ state: "visible" });
    const alienBox = await alienCanvas.boundingBox();
    assert.ok(alienBox && alienBox.width > 0 && alienBox.height > 0, "Alien Shooter canvas bounding box must be non-zero");

    await page.keyboard.down("ArrowRight");
    await page.keyboard.down("Space");
    await sleep(450);
    await page.keyboard.up("Space");
    await page.keyboard.up("ArrowRight");

    const waveText = ((await page.locator('[data-testid="alien-wave"]').textContent()) ?? "").trim();
    const livesText = ((await page.locator('[data-testid="alien-lives"]').textContent()) ?? "").trim();
    assert.ok(Number(waveText) >= 1, `Expected valid alien wave >= 1, got "${waveText}"`);
    assert.ok(Number(livesText) >= 1, `Expected valid alien lives >= 1, got "${livesText}"`);

    // Check mobile overflow inside Alien Shooter
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(150);
    await assertNoHorizontalOverflow(page, "Alien Shooter (mobile 390x844)");
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.click('[data-action="back-hub"]');
    await page.waitForSelector('[data-screen="hub"]');
    console.log(`✓ Alien Shooter E2E passed (wave=${waveText}, lives=${livesText})`);

    // 5. Chess E2E
    await page.click('[data-launch="chess"]');
    await page.waitForURL(`${BASE_URL}/play/chess`);
    await page.waitForSelector('[data-testid="chess-board"]');
    assert.equal(await page.locator('[data-testid="chess-board"] [data-square]').count(), 64);
    assert.equal(await page.locator('[data-testid="chess-board"] [data-piece]').count(), 32);

    // Play e2 -> e4 vs AI and wait for AI reply
    await page.click('[data-square="e2"]');
    await page.click('[data-square="e4"]');
    await page.waitForFunction(
      () => {
        const moves = document.querySelector('[data-testid="chess-moves"]');
        return moves && moves.textContent && moves.textContent.includes("e4");
      },
      undefined,
      { timeout: 1500 }
    );
    await page.waitForFunction(
      () => document.querySelectorAll('[data-testid="chess-moves"] [data-ply]').length >= 2,
      undefined,
      { timeout: 2500 }
    );
    assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 2);

    // Undo should revert both plies back to initial position in vs AI mode
    await page.click('[data-action="undo"]');
    await sleep(100);
    assert.equal(await page.locator('[data-testid="chess-moves"] [data-ply]').count(), 0);

    // Switch to 2P Local mode and play e2->e4, e7->e5 manually
    await page.click('[data-mode="local"]');
    await sleep(100);
    await page.click('[data-square="e2"]');
    await page.click('[data-square="e4"]');
    await page.click('[data-square="e7"]');
    await page.click('[data-square="e5"]');
    const localPlies = await page.locator('[data-testid="chess-moves"] [data-ply]').allTextContents();
    assert.deepEqual(localPlies.slice(0, 2), ["e4", "e5"]);

    // Check mobile overflow inside Chess
    await page.setViewportSize({ width: 390, height: 844 });
    await sleep(150);
    await assertNoHorizontalOverflow(page, "Chess (mobile 390x844)");
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.click('[data-action="back-hub"]');
    await page.waitForSelector('[data-screen="hub"]');
    console.log("✓ Chess E2E passed");

    // 6. Deep-link reload test
    await page.goto(`${BASE_URL}/play/chess`, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="chess-board"]');
    assert.equal(await page.locator('[data-testid="chess-board"] [data-square]').count(), 64);
    assert.equal(await page.locator('[data-testid="chess-board"] [data-piece]').count(), 32);
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="chess-board"]');
    assert.equal(await page.locator('[data-testid="chess-board"] [data-square]').count(), 64);
    console.log("✓ Deep-link & reload test passed");

    // 7. API tests via browser context fetch
    const health = await page.evaluate(async () => {
      const r = await fetch("/api/health");
      return { status: r.status, body: await r.json() };
    });
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.service, "arcade-trio");
    assert.deepEqual(health.body.games, ["tetris", "alien-shooter", "chess"]);

    const games = await page.evaluate(async () => {
      const r = await fetch("/api/games");
      return { status: r.status, body: await r.json() };
    });
    assert.equal(games.status, 200);
    assert.equal(games.body.length, 3);

    allowExpectedNotFound = true;
    const notFound = await page.evaluate(async () => {
      const r = await fetch("/api/not-found");
      return { status: r.status, body: await r.json() };
    });
    allowExpectedNotFound = false;
    assert.equal(notFound.status, 404);
    assert.deepEqual(notFound.body, { error: "Not Found" });
    console.log("✓ API endpoint checks passed");

    // Final error assertions
    assert.deepEqual(consoleErrors, [], `Unexpected console.error messages: ${JSON.stringify(consoleErrors)}`);
    assert.deepEqual(pageErrors, [], `Unexpected pageerror exceptions: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(badResponses, [], `Unexpected HTTP >= 400 responses: ${JSON.stringify(badResponses)}`);

    console.log("All E2E checks passed cleanly!");
  } catch (err) {
    console.error("E2E failure:", err);
    const stderr = getStderr();
    const stdout = getStdout();
    if (stderr.trim()) {
      console.error("--- wrangler dev stderr ---\n" + stderr);
    }
    if (stdout.trim()) {
      console.error("--- wrangler dev stdout ---\n" + stdout);
    }
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    killProcessTree(wrangler);
    await new Promise((resolve) => {
      if (wrangler.exitCode !== null || wrangler.signalCode !== null) {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        try {
          process.kill(-wrangler.pid, "SIGKILL");
        } catch {
          try {
            wrangler.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
        resolve();
      }, 3000);
      wrangler.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }
}

run().catch(() => {
  process.exit(1);
});
