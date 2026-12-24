import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

function createMockEnv(requestedUrls = []) {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        requestedUrls.push(url.pathname);
        if (url.pathname === "/index.html") {
          return new Response("<!DOCTYPE html><html><body>Arcade Trio</body></html>", {
            status: 200,
            headers: {
              "Content-Type": "text/html; charset=utf-8"
            }
          });
        }
        return new Response("Asset Not Found", { status: 404 });
      }
    }
  };
}

test("GET /api/health returns 200 JSON with service status and all 3 games", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(new Request("https://example.com/api/health"), env);

  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "arcade-trio");
  assert.deepEqual(body.games, ["tetris", "alien-shooter", "chess"]);
  assert.equal(typeof body.timestamp, "string");
});

test("GET /api/games returns 200 JSON array of 3 games with required metadata", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(new Request("https://example.com/api/games"), env);

  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);

  const games = await res.json();
  assert.ok(Array.isArray(games));
  assert.equal(games.length, 3);
  assert.deepEqual(
    games.map((g) => g.id),
    ["tetris", "alien-shooter", "chess"]
  );

  for (const game of games) {
    assert.equal(typeof game.id, "string");
    assert.equal(typeof game.title, "string");
    assert.equal(typeof game.route, "string");
    assert.equal(typeof game.genre, "string");
    assert.equal(typeof game.summary, "string");
    assert.ok(game.summary.length > 0);
  }
});

test("GET /api/does-not-exist returns 404 JSON Not Found", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(new Request("https://example.com/api/does-not-exist"), env);

  assert.equal(res.status, 404);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.deepEqual(await res.json(), { error: "Not Found" });
});

test("GET game routes fall back to /index.html with security headers", async () => {
  for (const route of ["/play/tetris", "/play/alien-shooter", "/play/chess"]) {
    const requestedUrls = [];
    const env = createMockEnv(requestedUrls);
    const res = await worker.fetch(new Request(`https://example.com${route}`), env);

    assert.equal(res.status, 200, `Expected 200 for ${route}`);
    assert.deepEqual(requestedUrls, ["/index.html"], `Expected /index.html fetch for ${route}`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.match(await res.text(), /Arcade Trio/);
  }
});

test("HEAD /play/tetris returns 200 with empty body and security headers", async () => {
  const requestedUrls = [];
  const env = createMockEnv(requestedUrls);
  const res = await worker.fetch(
    new Request("https://example.com/play/tetris", { method: "HEAD" }),
    env
  );

  assert.equal(res.status, 200);
  assert.deepEqual(requestedUrls, ["/index.html"]);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(await res.text(), "");
});

test("POST /play/tetris returns 405 Method Not Allowed", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(
    new Request("https://example.com/play/tetris", { method: "POST" }),
    env
  );

  assert.equal(res.status, 405);
  assert.equal(res.headers.get("allow"), "GET, HEAD");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
});
