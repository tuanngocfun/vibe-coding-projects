import { createCoach } from "../../js/coach.js";
import { createLevelPicker } from "../../js/levels.js";
import { createStage } from "../../js/stage.js";
import { createScene, topAt, topPoint, viewSize } from "./quarterArt.js";
import { QuarterEngine } from "./quarterEngine.js";
import { LEVELS } from "./quarterLevels.js";

const DRAG_PX = 42;
/** Laid out as the paths run on screen, so each button points the way you walk. */
const PAD = [["left", "↖", "up and left"], ["up", "↗", "up and right"], ["down", "↙", "down and left"], ["right", "↘", "down and right"]];

export function mount(container, ctx = {}) {
  const { sound, storage, settings, tokens } = ctx;
  const engine = new QuarterEngine(LEVELS[0]);
  const scene = createScene(engine);
  let plan = [];
  let miss = null;
  let press = null;
  let resultDelay = 0;
  const calm = () => settings?.get("reduceMotion") ?? false;
  const saved = () => storage?.getStats().quarterTurn ?? {};

  const go = (action) => () => { plan = [action]; };
  const stage = createStage(container, {
    id: "quarter",
    label: "Quarter Turn building at night",
    world: () => viewSize(engine.size),
    pausable: false,
    actions: {
      up: go("up"), down: go("down"), left: go("left"), right: go("right"), cw: go("cw"), ccw: go("ccw"), ride: go("ride"),
      undo, restart, next: () => picker.pick(picker.index + 1)
    },
    keys: {
      ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
      KeyE: "cw", KeyQ: "ccw", Space: "ride", KeyZ: "undo", KeyU: "undo", Backspace: "undo",
      repeatable: new Set(["up", "down", "left", "right", "undo"])
    },
    legend: [["Walk", "←", "↑", "↓", "→"], ["Turn building", "Q", "E"], ["Ride brass lift", "Space"], ["Undo", "Z"], ["Restart", "R"]],
    panel: `
      <div class="puzzle-head">
        <h2 data-role="level-name"></h2>
        <p data-role="level-note"></p>
      </div>
      <div class="turn-buttons">
        <button type="button" class="key-btn is-primary" data-action="ccw" aria-label="Turn the building anticlockwise"><span aria-hidden="true">↺</span> Turn</button>
        <div class="walk-pad" role="group" aria-label="Walk">
          ${PAD.map(([action, arrow, label]) => `<button type="button" class="key-btn" data-action="${action}" aria-label="Walk ${label}"><span aria-hidden="true">${arrow}</span></button>`).join("")}
        </div>
        <button type="button" class="key-btn is-primary" data-action="cw" aria-label="Turn the building clockwise">Turn <span aria-hidden="true">↻</span></button>
        <button type="button" class="key-btn" data-action="ride" data-role="ride" hidden>Ride the lift</button>
      </div>
      <p class="puzzle-moves">Lamps <strong data-role="lamps" data-testid="quarter-lamps">0</strong> <span>Turns <strong data-role="turns" data-testid="quarter-turns">0</strong></span> <span data-role="best"></span></p>
      <div class="level-grid quarter-levels" data-role="levels" role="group" aria-label="Levels"></div>
      <div class="stage-buttons">
        <button type="button" class="key-btn" data-action="undo">Undo</button>
        <button type="button" class="key-btn" data-action="restart">Restart</button>
      </div>`
  });
  const coach = settings ? createCoach(stage.$(".stage-frame"), {
    settings,
    steps: [
      { id: "quarter-turn", keys: "<kbd>Q</kbd> <kbd>E</kbd> Turn the building until paths join", touch: "Swipe sideways to turn the building" },
      { id: "quarter-walk", keys: "Click pale stone to walk there", touch: "Tap pale stone, or use the arrows, to walk" }
    ]
  }) : null;
  const picker = createLevelPicker(stage.$('[data-role="levels"]'), {
    levels: LEVELS, solved: saved, slotKey: "arcade-trio:quarter-turn:v1", onPick: open
  });

  function open(level) {
    engine.load(level);
    settle();
    stage.show("level-name", level.name);
    stage.show("level-note", level.note);
    stage.fit();
    sync();
  }

  function settle() {
    plan = [];
    miss = null;
    resultDelay = 0;
    scene.sync();
    stage.hideResult();
  }

  function sync() {
    const best = saved()[engine.level.id];
    const total = engine.lamps.length;
    const lit = engine.lamps.filter((_, i) => engine.lit & (1 << i)).length;
    stage.show("lamps", `${lit}/${total}`);
    sound?.setIntensity?.(lit / total);
    stage.show("turns", String(engine.turns));
    stage.show("best", best ? `Best ${best}` : "");
    stage.$('[data-role="ride"]').hidden = engine.lifts.length === 0;
    stage.$('[data-role="ride"]').disabled = engine.onLift === -1;
    stage.$('.stage-panel [data-action="undo"]').disabled = engine.history.length === 0;
  }

  function perform(action) {
    if (engine.won) return;
    const { moved, events } = scene.act(action, calm());
    if (!moved) plan = [];
    for (const event of events) {
      if (event.type === "blocked") sound?.play("lock");
      else if (event.type === "step") {
        sound?.play("move");
        coach?.done("quarter-walk");
      } else if (event.type === "turn") {
        sound?.play("turn");
        coach?.done("quarter-turn");
      } else if (event.type === "ride") sound?.play("hold");
      else if (event.type === "lamp") sound?.play(event.last ? "levelup" : "powerup");
      else if (event.type === "win") finish();
    }
    sync();
  }

  function finish() {
    storage?.recordLevel?.("quarterTurn", engine.level.id, engine.turns);
    ctx.onStatsChange?.();
    picker.sync();
    sound?.play("win");
    tokens?.award("quarter-first");
    const solved = saved();
    if (LEVELS.every(({ id }) => id in solved)) tokens?.award("quarter-all");
    if (engine.turns <= engine.level.par && LEVELS.indexOf(engine.level) >= 3) tokens?.award("quarter-par");
    resultDelay = 0.8;
  }

  function undo() {
    if (!engine.undo()) return;
    settle();
    sound?.play("click");
    sync();
  }

  function restart() {
    open(engine.level);
    sound?.play("click");
  }

  function frame(g, dt) {
    scene.update(dt);
    if (!scene.busy && plan.length) perform(plan.shift());
    if (resultDelay > 0 && (resultDelay -= dt) <= 0) {
      const { turns, level } = engine;
      stage.showResult({
        title: picker.isLast ? "The city is lit" : "Lamps lit",
        badge: turns <= level.par ? "Fewest turns" : "",
        rows: [["Turns", turns], ["Target", level.par]],
        buttons: picker.isLast ? [["restart", "Play it again"]] : [["next", "Next building"], ["restart", "Replay"]]
      });
    }
    scene.draw(g);
    if (miss && (miss.age += dt) < 0.4) {
      g.strokeStyle = `rgba(255, 120, 100, ${1 - miss.age / 0.4})`;
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(miss.x - 8, miss.y - 5);
      g.lineTo(miss.x + 8, miss.y + 5);
      g.moveTo(miss.x + 8, miss.y - 5);
      g.lineTo(miss.x - 8, miss.y + 5);
      g.stroke();
    } else miss = null;
  }

  function tap(event) {
    if (scene.busy && plan.length === 0) return;
    const point = stage.toWorld(event);
    const name = topAt(engine, point.x, point.y);
    if (!name) return;
    if (name === engine.at && !scene.busy) {
      if (engine.onLift !== -1) plan = ["ride"];
      return;
    }
    const path = engine.reach().get(name);
    if (path) plan = [...path];
    else {
      const [x, y] = topPoint(engine, name, engine.turn * (Math.PI / 2));
      miss = { x, y, age: 0 };
      sound?.play("lock");
    }
  }

  // Drag sideways to turn, tap to walk.
  stage.listen(stage.canvas, "pointerdown", (event) => {
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, turned: false };
    stage.canvas.setPointerCapture?.(event.pointerId);
  });
  stage.listen(stage.canvas, "pointermove", (event) => {
    if (press?.id !== event.pointerId || press.turned) return;
    const dx = event.clientX - press.x;
    if (Math.abs(dx) < DRAG_PX) return;
    press.turned = true;
    plan = [dx < 0 ? "cw" : "ccw"];
  });
  stage.listen(stage.canvas, "pointerup", (event) => {
    if (press?.id !== event.pointerId) return;
    const still = Math.hypot(event.clientX - press.x, event.clientY - press.y) < 14;
    if (!press.turned && still) tap(event);
    press = null;
  });
  stage.listen(stage.canvas, "pointercancel", () => { press = null; });

  open(picker.level);
  stage.start(frame);
  return {
    /** No clock to stop, but a walk in progress must not carry on behind Settings. */
    pause() {
      plan = [];
      press = null;
    },
    unmount() {
      coach?.destroy();
      stage.destroy();
    }
  };
}
