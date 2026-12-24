import test from "node:test";
import assert from "node:assert/strict";
import { TetrisEngine } from "../../public/games/tetris/tetrisEngine.js";
import { mount } from "../../public/games/tetris/tetrisView.js";

// Model the event order at the mounted view boundary. Canvas drawing is a
// no-op here; browser E2E remains responsible for layout and native input.
function createMockDom() {
  const context = new Proxy({}, {
    get(target, key) {
      return target[key] ?? (() => ({ addColorStop() {} }));
    }
  });
  class Element {
    constructor() {
      this.tagName = "BUTTON";
      this.style = {};
      this.classList = { add() {}, remove() {}, toggle() {} };
      this.parentElement = { clientWidth: 150 };
      this.elements = new Map();
      this.listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.set(type, (this.listeners.get(type) ?? []).filter((listener) => listener !== fn));
    }
    appendChild(el) { this.child = el; }
    getAttribute() { return this.action; }
    getContext() { return context; }
    contains(el) { return el === this; }
    querySelector(selector) {
      if (!this.elements.has(selector)) this.elements.set(selector, new Element());
      return this.elements.get(selector);
    }
    querySelectorAll(selector) {
      if (selector !== "[data-touch]") return [];
      return ["hard-drop", "right"].map((action) => {
        const button = this.querySelector(`[data-touch="${action}"]`);
        button.action = action;
        return button;
      });
    }
    dispatch(type, props = {}) {
      for (const listener of this.listeners.get(type) ?? []) {
        listener({ type, button: 0, target: this, preventDefault() {}, ...props });
      }
    }
  }
  const document = new Element();
  document.createElement = () => new Element();
  return { Element, document, window: new Element(), container: new Element() };
}

test("a single touch activation drops once even when lost capture precedes click; cancel preserves keyboard activation", async (t) => {
  const dom = createMockDom();
  const mocked = {
    Node: dom.Element,
    Element: dom.Element,
    document: dom.document,
    window: dom.window,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    innerWidth: 390,
    innerHeight: 844
  };
  const saved = new Map();
  for (const [key, value] of Object.entries(mocked)) {
    saved.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const originalHardDrop = TetrisEngine.prototype.hardDrop;
  const originalMoveRight = TetrisEngine.prototype.moveRight;
  let drops = 0;
  let moves = 0;
  TetrisEngine.prototype.hardDrop = function () {
    drops += 1;
    return originalHardDrop.call(this);
  };
  TetrisEngine.prototype.moveRight = function () {
    moves += 1;
    return originalMoveRight.call(this);
  };
  let game;
  t.after(() => {
    game?.unmount();
    TetrisEngine.prototype.hardDrop = originalHardDrop;
    TetrisEngine.prototype.moveRight = originalMoveRight;
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });

  game = mount(dom.container);
  const drop = dom.container.child.querySelector('[data-touch="hard-drop"]');
  const right = dom.container.child.querySelector('[data-touch="right"]');

  async function tap(button, withCapture = true) {
    button.dispatch("pointerdown", { pointerType: "touch" });
    dom.window.dispatch("pointerup", { target: button, pointerType: "touch" });
    if (withCapture) button.dispatch("lostpointercapture", { pointerType: "touch" });
    // Do not assume a zero-delay timer always runs after the synthesized click.
    await new Promise((resolve) => setTimeout(resolve, 10));
    button.dispatch("click", { detail: 1 });
  }

  await tap(drop);
  assert.equal(drops, 1, "ordinary touch release must not lock two pieces");
  await tap(drop, false);
  assert.equal(drops, 2, "pointerup without capture must also deduplicate");
  await tap(right);
  assert.equal(moves, 1, "a tap must move one cell, not two");
  drop.dispatch("pointerdown", { pointerType: "touch" });
  drop.dispatch("pointercancel", { pointerType: "touch" });
  dom.window.dispatch("pointercancel", { target: drop, pointerType: "touch" });
  drop.dispatch("click", { detail: 0 });
  assert.equal(drops, 4, "first keyboard activation after pointercancel must execute");
});
