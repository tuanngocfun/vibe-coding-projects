/**
 * Versioned JSON slot in localStorage. Every read is validated by `normalize`,
 * and a failed write keeps the newest value in memory for this session.
 */
export function createSlot(key, normalize) {
  let memory = normalize(null);
  let pendingWrite = false;

  function read() {
    if (pendingWrite) return memory;
    try {
      const raw = globalThis.localStorage?.getItem(key);
      if (raw) memory = normalize(JSON.parse(raw));
    } catch {
      // Blocked or malformed storage: keep the last good value.
    }
    return memory;
  }

  function write(value) {
    memory = normalize(value);
    try {
      if (!globalThis.localStorage) throw new Error("localStorage unavailable");
      globalThis.localStorage.setItem(key, JSON.stringify(memory));
      pendingWrite = false;
    } catch {
      pendingWrite = true;
    }
    return memory;
  }

  return { read, write };
}
