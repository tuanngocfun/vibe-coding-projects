/** Count calls on a game engine's prototype and keep a handle on the live instance. */
export async function spyOnEngine(page, modulePath, className, methods) {
  await page.evaluate(
    async ([path, cls, names]) => {
      const mod = await import(path);
      window.__calls = {};
      for (const name of names) {
        const original = mod[cls].prototype[name];
        window.__calls[name] = 0;
        mod[cls].prototype[name] = function (...args) {
          window.__calls[name] += 1;
          window.__engine = this;
          return original.apply(this, args);
        };
      }
    },
    [modulePath, className, methods]
  );
}

export const spyTetris = (page, methods) => spyOnEngine(page, "/games/tetris/tetrisEngine.js", "TetrisEngine", methods);
export const spyAlien = (page, methods) => spyOnEngine(page, "/games/alien-shooter/alienEngine.js", "AlienEngine", methods);
