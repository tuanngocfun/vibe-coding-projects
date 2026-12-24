import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { waitForDevServerReady } from "../e2e/server-ready.mjs";

const HOST = "127.0.0.1";
function mockChild() {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signalCode = null;
  return child;
}

test("E2E readiness belongs to the spawned Wrangler child and its assigned port", async () => {
  const child = mockChild();
  let ready = false;
  const waiting = waitForDevServerReady(child, () => "", HOST).then((url) => {
    ready = true;
    return url;
  });
  // Another server could return HTTP 200; readiness still requires this child's IPC.
  child.emit("message", "not JSON");
  child.emit("message", { event: "HTTP_200", port: 8787 });
  await Promise.resolve();
  assert.equal(ready, false);
  child.emit("message", JSON.stringify({ event: "DEV_SERVER_READY", ip: HOST, port: 49152 }));
  assert.equal(await waiting, `http://${HOST}:49152`);
  assert.equal(child.listenerCount("message"), 0);
});

test("E2E readiness rejects child failure and invalid endpoints instead of passing a stale server", async () => {
  const failed = mockChild();
  const waiting = waitForDevServerReady(failed, () => "EADDRINUSE", HOST);
  failed.emit("exit", 1, null);
  await assert.rejects(waiting, /exited before readiness.*\nStderr:\nEADDRINUSE/);
  for (const endpoint of [{ ip: "0.0.0.0", port: 49152 }, { ip: HOST, port: 0 }]) {
    const child = mockChild();
    const pending = waitForDevServerReady(child, () => "", HOST);
    child.emit("message", { event: "DEV_SERVER_READY", ...endpoint });
    await assert.rejects(pending, /invalid readiness endpoint/);
  }
});
