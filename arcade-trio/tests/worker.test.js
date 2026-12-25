import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const GAME_IDS = ["tetris", "alien-shooter", "chess", "tidewall", "glide-hockey", "signwright", "quarter-turn"];

function createMockEnv(requestedUrls = []) {
  return {
    ASSETS: {
      async fetch(request) {
        const url = new URL(request.url);
        requestedUrls.push(url.pathname);
        if (url.pathname === "/index.html") {
          return new Response("<!DOCTYPE html><html><body>After Hours Arcade</body></html>", {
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

test("GET /api/health returns 200 JSON with service status and every game", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(new Request("https://example.com/api/health"), env);

  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "arcade-trio");
  assert.deepEqual(body.games, GAME_IDS);
  assert.equal(typeof body.timestamp, "string");
});

test("GET /api/games returns 200 JSON array of every game with required metadata", async () => {
  const env = createMockEnv();
  const res = await worker.fetch(new Request("https://example.com/api/games"), env);

  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /application\/json/);

  const games = await res.json();
  assert.ok(Array.isArray(games));
  assert.equal(games.length, GAME_IDS.length);
  assert.deepEqual(
    games.map((g) => g.id),
    GAME_IDS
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
  for (const route of ["/", "/play", "/play/", "/play/tetris", "/play/alien-shooter", "/play/chess", "/play/chess/",
    "/play/tidewall", "/play/glide-hockey", "/play/signwright", "/play/quarter-turn"]) {
    const requestedUrls = [];
    const env = createMockEnv(requestedUrls);
    const res = await worker.fetch(new Request(`https://example.com${route}`), env);

    assert.equal(res.status, 200, `Expected 200 for ${route}`);
    assert.deepEqual(requestedUrls, ["/index.html"], `Expected /index.html fetch for ${route}`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.match(await res.text(), /After Hours Arcade/);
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

test("Unknown pages and assets return 404 instead of the HTML shell", async () => {
  const requestedUrls = [];
  const env = createMockEnv(requestedUrls);
  for (const route of ["/missing.js", "/styles/missing.css", "/play/unknown", "/play/chess/extra", "/unknown"]) {
    for (const method of ["GET", "HEAD"]) {
      const res = await worker.fetch(new Request(`https://example.com${route}`, { method }), env);
      assert.equal(res.status, 404, `Expected 404 for ${method} ${route}`);
      assert.match(res.headers.get("content-type") ?? "", /text\/plain/);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      assert.equal(await res.text(), method === "HEAD" ? "" : "Not Found");
    }
  }
  assert.deepEqual(requestedUrls, [], "Unknown routes must not fetch index.html");
});

test("API HEAD, write methods and missing binding fail predictably", async () => {
  const requestedUrls = [];
  const env = createMockEnv(requestedUrls);
  const head = await worker.fetch(new Request("https://example.com/api/games", { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  const post = await worker.fetch(new Request("https://example.com/api/health", { method: "POST" }), env);
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  assert.deepEqual(await post.json(), { error: "Method Not Allowed" });
  const noBinding = await worker.fetch(new Request("https://example.com/play/chess"), {});
  assert.equal(noBinding.status, 500);
  assert.equal(noBinding.headers.get("x-content-type-options"), "nosniff");
  assert.equal(noBinding.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  const noBindingHead = await worker.fetch(new Request("https://example.com/play/chess", { method: "HEAD" }), {});
  assert.equal(noBindingHead.status, 500);
  assert.equal(await noBindingHead.text(), "");
  assert.deepEqual(requestedUrls, []);
});

test("PUT, DELETE, PATCH and OPTIONS return 405 with Allow and security headers", async () => {
  const env = createMockEnv();
  for (const method of ["PUT", "DELETE", "PATCH", "OPTIONS"]) {
    const pageRes = await worker.fetch(new Request("https://example.com/play/tetris", { method }), env);
    assert.equal(pageRes.status, 405, `Expected 405 for ${method} /play/tetris`);
    assert.equal(pageRes.headers.get("allow"), "GET, HEAD");
    assert.equal(pageRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(pageRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

    const apiRes = await worker.fetch(new Request("https://example.com/api/games", { method }), env);
    assert.equal(apiRes.status, 405, `Expected 405 for ${method} /api/games`);
    assert.equal(apiRes.headers.get("allow"), "GET, HEAD");
    assert.equal(apiRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(apiRes.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.deepEqual(await apiRes.json(), { error: "Method Not Allowed" });
  }
});

test("Encoded traversal and double-slash routes return 404 without fetching index.html", async () => {
  const requestedUrls = [];
  const env = createMockEnv(requestedUrls);
  for (const route of [
    "/%2e%2e/package.json",
    "/play/%2e%2e/package.json",
    "/play/tetris/..%2f..%2fpackage.json",
    "/play/tetris//",
    "/play//tetris"
  ]) {
    const res = await worker.fetch(new Request(`https://example.com${route}`), env);
    assert.equal(res.status, 404, `Expected 404 for ${route}`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  }
  assert.deepEqual(requestedUrls, []);
});

test("Conditional 304 asset response preserves status and security headers", async () => {
  const env = {
    ASSETS: {
      async fetch() {
        return new Response(null, {
          status: 304,
          headers: { ETag: '"abc"' }
        });
      }
    }
  };
  const res = await worker.fetch(
    new Request("https://example.com/play/tetris", {
      headers: { "If-None-Match": '"abc"' }
    }),
    env
  );
  assert.equal(res.status, 304);
  assert.equal(res.headers.get("etag"), '"abc"');
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(await res.text(), "");
});
