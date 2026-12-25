import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { runPlatformE2E } from "./e2e/platform.e2e.mjs";
import { runTetrisE2E } from "./e2e/tetris.e2e.mjs";
import { runAlienE2E } from "./e2e/alien.e2e.mjs";
import { runChessE2E } from "./e2e/chess.e2e.mjs";
import { runActionE2E } from "./e2e/action.e2e.mjs";
import { runPuzzlesE2E } from "./e2e/puzzles.e2e.mjs";
import { runAudioE2E } from "./e2e/audio.e2e.mjs";
import { runRegressionE2E } from "./e2e/regressions.e2e.mjs";
import { waitForDevServerReady } from "./e2e/server-ready.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const WRANGLER_BIN = path.join(PROJECT_ROOT, "node_modules", ".bin", "wrangler");
const HOST = "127.0.0.1";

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

function killProcessTree(child, signal = "SIGTERM") {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    try {
      child.kill(signal);
    } catch {
      // already exited
    }
  }
}

async function stopWrangler(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  killProcessTree(child, "SIGTERM");
  await new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      killProcessTree(child, "SIGKILL");
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function createErrorGuardRunner(browser) {
  return async function runWithErrorGuards(label, contextOptions = {}, fn, options = {}) {
    const start = Date.now();
    const allowHttpError =
      typeof options.allowHttpError === "function" ? options.allowHttpError : () => false;
    const allowConsoleError =
      typeof options.allowConsoleError === "function" ? options.allowConsoleError : () => false;

    const context = await browser.newContext(contextOptions);
    const consoleErrors = [];
    const pageErrors = [];
    const badResponses = [];
    const allowedStatuses = new Set();

    const attachGuards = (page) => {
      page.on("response", (res) => {
        const status = res.status();
        const url = res.url();
        if (status >= 400) {
          if (allowHttpError(url, status)) {
            allowedStatuses.add(status);
            return;
          }
          badResponses.push(`${status} ${url}`);
        }
      });

      page.on("console", (msg) => {
        if (msg.type() !== "error") return;
        const text = msg.text();
        if (allowConsoleError(text)) return;
        const isAllowedResourceError =
          text.startsWith("Failed to load resource: the server responded with a status of ") &&
          [...allowedStatuses].some((code) => text.includes(`status of ${code}`));
        if (isAllowedResourceError) return;
        consoleErrors.push(text);
      });

      page.on("pageerror", (err) => {
        pageErrors.push(err?.message || String(err));
      });
    };

    context.on("page", attachGuards);

    try {
      const page = await context.newPage();
      await fn(page, context);

      const problems = [];
      if (consoleErrors.length > 0) {
        problems.push(`console.error:\n  - ${consoleErrors.join("\n  - ")}`);
      }
      if (pageErrors.length > 0) {
        problems.push(`pageerror:\n  - ${pageErrors.join("\n  - ")}`);
      }
      if (badResponses.length > 0) {
        problems.push(`HTTP >= 400:\n  - ${badResponses.join("\n  - ")}`);
      }
      if (problems.length > 0) {
        throw new Error(`[${label}] Unexpected browser errors:\n${problems.join("\n")}`);
      }

      console.log(`[PASS] ${label} (${Date.now() - start}ms)`);
    } finally {
      await context.close().catch(() => {});
    }
  };
}

async function run() {
  const stderrChunks = [];
  const stdoutChunks = [];

  console.log(`Starting wrangler dev on an OS-assigned loopback port...`);
  const wrangler = spawn(WRANGLER_BIN, ["dev", "--port", "0", "--inspector-port", "0", "--ip", HOST], {
    cwd: PROJECT_ROOT,
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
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
    const baseUrl = await waitForDevServerReady(wrangler, getStderr, HOST);
    const health = await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(2000) });
    const payload = await health.json();
    if (health.status !== 200 || payload.ok !== true || payload.service !== "arcade-trio" ||
        wrangler.exitCode !== null || wrangler.signalCode !== null) {
      throw new Error(`Unexpected health response from spawned Wrangler at ${baseUrl}`);
    }
    console.log(`wrangler dev is ready at ${baseUrl}.`);

    const executablePath = resolveChromiumExecutable();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ["--no-sandbox", "--disable-setuid-sandbox"]
    });

    const runWithErrorGuards = createErrorGuardRunner(browser);
    const deps = { browser, baseUrl, runWithErrorGuards };

    // Optional filter for local iteration: `node tests/e2e.mjs tetris chess`.
    const suites = {
      platform: runPlatformE2E,
      tetris: runTetrisE2E,
      alien: runAlienE2E,
      chess: runChessE2E,
      action: runActionE2E,
      puzzles: runPuzzlesE2E,
      audio: runAudioE2E,
      regressions: runRegressionE2E
    };
    const requested = process.argv.slice(2);
    const unknown = requested.filter((name) => !Object.hasOwn(suites, name));
    if (unknown.length > 0) throw new Error(`Unknown E2E suite: ${unknown.join(", ")}`);
    for (const [name, runSuite] of Object.entries(suites)) {
      if (requested.length === 0 || requested.includes(name)) await runSuite(deps);
    }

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
    await stopWrangler(wrangler);
  }
}

run().catch(() => {
  process.exit(1);
});
