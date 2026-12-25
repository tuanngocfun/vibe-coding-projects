import { createCoach } from "../../js/coach.js";
import { createLevelPicker } from "../../js/levels.js";
import { createStage } from "../../js/stage.js";
import { CELL, TUBE, drawFloor, drawPiece, layer } from "./signwrightArt.js";
import { SignwrightEngine, VERBS } from "./signwrightEngine.js";
import { LEVELS } from "./signwrightLevels.js";

const SLIDE_S = 0.11;
const SWIPE_PX = 26;
const MEANINGS = [
  ["walks", "You steer it"], ["rolls", "It can be pushed"], ["blocks", "Nothing gets through"],
  ["shines", "Reach it to finish"], ["shorts", "Burns out with what touches it"], ["swaps", "Step on it to trade kinds"]
];

export function mount(container, ctx = {}) {
  const { sound, storage, settings, tokens } = ctx;
  const engine = new SignwrightEngine(LEVELS[0]);
  let from = new Map();
  let slide = 1;
  let clock = 0;
  let sparks = [];
  let bump = null;
  let resultDelay = 0;
  let swipe = null;
  let queued = null;
  const calm = () => settings?.get("reduceMotion") ?? false;

  const go = (direction) => () => step(direction);
  const stage = createStage(container, {
    id: "signwright",
    label: "Signwright workshop floor",
    world: () => ({ w: engine.w * CELL, h: engine.h * CELL }),
    pausable: false,
    actions: { up: go("up"), down: go("down"), left: go("left"), right: go("right"), undo, restart, next: () => picker.pick(picker.index + 1) },
    keys: {
      ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
      KeyZ: "undo", KeyU: "undo", Backspace: "undo", repeatable: new Set(["up", "down", "left", "right", "undo"])
    },
    legend: [["Move", "←", "↑", "↓", "→"], ["Undo", "Z"], ["Restart", "R"]],
    panel: `
      <div class="puzzle-head">
        <h2 data-role="level-name"></h2>
        <p data-role="level-note"></p>
      </div>
      <div class="level-grid" data-role="levels" role="group" aria-label="Levels"></div>
      <p class="puzzle-moves">Moves <strong data-role="moves" data-testid="signwright-moves">0</strong> <span data-role="best"></span></p>
      <p class="puzzle-stuck" data-role="stuck" role="status"></p>
      <div class="stage-buttons">
        <button type="button" class="key-btn is-primary" data-action="undo">Undo</button>
        <button type="button" class="key-btn" data-action="restart">Restart</button>
      </div>
      <details class="stage-legend verb-key"><summary>What the verbs mean</summary><dl>
        ${MEANINGS.map(([verb, text]) => `<div><dt>${verb}</dt><dd>${text}</dd></div>`).join("")}
      </dl></details>
      <p class="sr-only" data-role="rules" role="status"></p>`
  });
  const coach = settings ? createCoach(stage.$(".stage-frame"), {
    settings,
    steps: [{ id: "sign-move", keys: "<kbd>←</kbd><kbd>↑</kbd><kbd>↓</kbd><kbd>→</kbd> Walk, and push signs around", touch: "Swipe to walk, and push signs around" }]
  }) : null;
  const picker = createLevelPicker(stage.$('[data-role="levels"]'), {
    levels: LEVELS,
    solved: () => storage?.getStats().signwright ?? {},
    slotKey: "arcade-trio:signwright:v1",
    onPick: open
  });

  function open(level) {
    engine.load(level);
    settle();
    stage.hideResult();
    resultDelay = 0;
    stage.show("level-name", level.name);
    stage.show("level-note", level.note);
    stage.fit();
    sync();
  }

  function settle() {
    slide = 1;
    from.clear();
    sparks = [];
    queued = null;
  }

  function sync() {
    const best = (storage?.getStats().signwright ?? {})[engine.level.id];
    stage.show("moves", String(engine.moves));
    stage.show("best", best ? `Best ${best}` : "");
    stage.show("stuck", engine.stuck ? "Nobody is walking. Undo to get back." : "");
    stage.show("rules", [...engine.rules].filter(([, verbs]) => verbs.size).map(([name, verbs]) => `${name} ${[...verbs].join(", ")}`).join(". "));
    stage.$('.stage-panel [data-action="undo"]').disabled = engine.moves === 0;
  }

  function step(direction) {
    if (engine.won) return;
    if (slide < 1) {
      queued = direction;
      return;
    }
    const before = new Map(engine.pieces.map((piece) => [piece.id, [piece.x, piece.y]]));
    const { moved, events } = engine.move(direction);
    if (moved) {
      from = before;
      slide = calm() ? 1 : 0;
      coach?.done("sign-move");
    } else {
      bump = { direction, age: 0 };
    }
    for (const event of events) {
      if (event.type === "step") sound?.play(event.pushed ? "drop" : "move");
      else if (event.type === "blocked") sound?.play("lock");
      else if (event.type === "rewire") sound?.play("buzz");
      else if (event.type === "swap") sound?.play("powerup");
      else if (event.type === "short") {
        sound?.play("explosion");
        for (const spot of event.at) spray(spot.x, spot.y, "#ffd27a", 18);
      } else if (event.type === "win") finish();
    }
    sync();
  }

  function finish() {
    const { level, moves } = engine;
    storage?.recordLevel?.("signwright", level.id, moves);
    ctx.onStatsChange?.();
    picker.sync();
    sound?.play("win");
    for (const walker of engine.walkers()) spray(walker.x, walker.y, TUBE.bulb, 34);
    tokens?.award("sign-first");
    const solved = Object.keys(storage?.getStats().signwright ?? {});
    if (LEVELS.every(({ id }) => solved.includes(id))) tokens?.award("sign-all");
    if (level.id === "self-made" && engine.rules.get("tinker").has("shines")) tokens?.award("sign-self");
    resultDelay = 0.7;
  }

  function spray(x, y, color, count) {
    if (calm()) return;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 190;
      sparks.push({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 60, life: 0.7, color });
    }
  }

  function undo() {
    if (!engine.undo()) return;
    settle();
    stage.hideResult();
    resultDelay = 0;
    sound?.play("click");
    sync();
  }

  function restart() {
    open(engine.level);
    sound?.play("click");
  }

  function frame(g, dt) {
    clock += dt;
    slide = Math.min(1, slide + dt / SLIDE_S);
    if (slide === 1 && queued) {
      const direction = queued;
      queued = null;
      step(direction);
    }
    if (bump && (bump.age += dt) > 0.12) bump = null;
    for (const spark of sparks) {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.vy += 420 * dt;
      spark.life -= dt;
    }
    sparks = sparks.filter((spark) => spark.life > 0);
    if (resultDelay > 0 && (resultDelay -= dt) <= 0) {
      stage.showResult({
        title: picker.isLast ? "Shift over" : "All lit up",
        rows: [["Moves", engine.moves], ["Best", (storage?.getStats().signwright ?? {})[engine.level.id] ?? engine.moves]],
        buttons: picker.isLast ? [["restart", "Play it again"]] : [["next", "Next level"], ["restart", "Replay"]]
      });
    }

    drawFloor(g, engine.w, engine.h);
    const ease = 1 - (1 - slide) ** 2;
    const nudge = bump ? Math.sin((bump.age / 0.12) * Math.PI) * 0.09 : 0;
    const [bx, by] = bump ? { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[bump.direction] : [0, 0];
    for (const piece of [...engine.pieces].sort((a, b) => layer(a) - layer(b))) {
      const [fx, fy] = from.get(piece.id) ?? [piece.x, piece.y];
      const walks = engine.does(piece, "walks");
      drawPiece(g, piece, fx + (piece.x - fx) * ease + (walks ? bx * nudge : 0), fy + (piece.y - fy) * ease + (walks ? by * nudge : 0), {
        lit: engine.lit.has(piece.id), walks, clock, calm: calm(), verb: VERBS.includes(piece.name)
      });
    }
    for (const spark of sparks) {
      g.globalAlpha = Math.min(1, spark.life * 2);
      g.fillStyle = spark.color;
      g.fillRect(spark.x - 3, spark.y - 3, 6, 6);
    }
    g.globalAlpha = 1;
  }

  stage.listen(stage.canvas, "pointerdown", (event) => {
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.canvas.setPointerCapture?.(event.pointerId);
  });
  // Keep dragging to keep walking, one step per stretch of travel.
  stage.listen(stage.canvas, "pointermove", (event) => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    swipe.x = event.clientX;
    swipe.y = event.clientY;
    step(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up");
  });
  for (const type of ["pointerup", "pointercancel"]) stage.listen(stage.canvas, type, () => { swipe = null; });

  open(picker.level);
  stage.start(frame);
  return {
    /** No clock to stop, but a queued step must not carry on behind Settings. */
    pause() {
      queued = null;
      swipe = null;
    },
    unmount() {
      coach?.destroy();
      stage.destroy();
    }
  };
}
