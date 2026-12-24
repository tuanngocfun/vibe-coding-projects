/** Wait for the actual Wrangler child to identify its OS-assigned port via IPC.
 * An arbitrary HTTP 200 from a stale server is not a readiness signal. */
export function waitForDevServerReady(child, getStderr, host, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    let timer;
    function settle(error, baseUrl) {
      clearTimeout(timer);
      child.removeListener("message", onMessage);
      child.removeListener("exit", onExit);
      child.removeListener("error", onError);
      if (error) reject(error); else resolve(baseUrl);
    }
    function onMessage(raw) {
      let message;
      try { message = typeof raw === "string" ? JSON.parse(raw) : raw; }
      catch { return; }
      if (message?.event !== "DEV_SERVER_READY") return;
      const { ip, port } = message;
      if (ip !== host || !Number.isInteger(port) || port < 1 || port > 65535) {
        settle(new Error(`Wrangler reported an invalid readiness endpoint: ${JSON.stringify(message)}`));
        return;
      }
      settle(null, `http://${host}:${port}`);
    }
    function onExit(code, signal) {
      settle(new Error(`wrangler dev exited before readiness (code=${code}, signal=${signal}).\nStderr:\n${getStderr()}`));
    }
    function onError(error) { settle(error); }
    if (child.exitCode !== null || child.signalCode !== null) {
      onExit(child.exitCode, child.signalCode);
      return;
    }
    timer = setTimeout(() => settle(new Error(`Timed out waiting for Wrangler DEV_SERVER_READY after ${timeoutMs}ms.\nStderr:\n${getStderr()}`)), timeoutMs);
    child.on("message", onMessage);
    child.once("exit", onExit);
    child.once("error", onError);
  });
}
