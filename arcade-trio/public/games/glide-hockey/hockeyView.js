import { createCoach } from "../../js/coach.js";
import { createStage } from "../../js/stage.js";
import { HockeyEngine, LEVELS, TABLE } from "./hockeyEngine.js";
import { HOCKEY_INK, RAIL, SIDE_COLORS, burst, drawMallet, drawPuck, drawSparks, drawTable } from "./hockeyArt.js";

const KEY_SPEED = 620;
const MOVES = [
  { KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] },
  { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }
];
const TITLE = { easy: "Easy", medium: "Medium", hard: "Hard" };

export function mount(container, ctx = {}) {
  const { sound, storage, settings, tokens } = ctx;
  const engine = new HockeyEngine();
  const held = new Set();
  const pointers = new Map();
  let trail = [];
  let sparks = [];
  let clock = 0;
  let trauma = 0;
  let flash = 0;
  let hitstop = 0;
  let callout = null;
  let resultDelay = 0;
  let level = "medium";
  let mode = "solo";

  // On a wide screen the table lies on its side and you play from the left.
  const wide = () => innerWidth > 760;
  const long = TABLE.h + RAIL * 2;
  const across = TABLE.w + RAIL * 2;
  const world = () => (wide() ? { w: long, h: across } : { w: across, h: long });

  const stage = createStage(container, {
    id: "hockey",
    label: "Glide Hockey table",
    world,
    isLive: () => engine.winner === null,
    onPause: () => { held.clear(); pointers.clear(); },
    actions: {
      restart: () => begin(),
      "mode-solo": () => begin("solo"),
      "mode-duo": () => begin("duo"),
      ...Object.fromEntries(Object.keys(LEVELS).map((id) => [`level-${id}`, () => begin("solo", id)]))
    },
    legend: [["Player one", "W", "A", "S", "D"], ["Player two", "←", "↑", "↓", "→"], ["Pause", "P"], ["Restart", "R"]],
    panel: `
      <div class="hockey-score" role="status" aria-label="Score">
        <span class="is-you"><small data-role="name-0">You</small><strong data-role="score-0" data-testid="hockey-score-0">0</strong></span>
        <span class="is-them"><small data-role="name-1">AI</small><strong data-role="score-1" data-testid="hockey-score-1">0</strong></span>
      </div>
      <p class="hockey-note">First to 7. After eight hits the puck runs hot and a goal counts double.</p>
      <div class="stage-segments" role="group" aria-label="Players">
        <button type="button" data-action="mode-solo">Play the AI</button><button type="button" data-action="mode-duo">Two players</button>
      </div>
      <div class="stage-segments" role="group" aria-label="AI level" data-role="levels">
        ${Object.keys(LEVELS).map((id) => `<button type="button" data-action="level-${id}">${TITLE[id]}</button>`).join("")}
      </div>
      <div class="stage-buttons">
        <button type="button" class="key-btn is-primary" data-action="pause">Pause</button>
        <button type="button" class="key-btn" data-action="restart">Restart</button>
      </div>`
  });
  const coach = settings ? createCoach(stage.$(".stage-frame"), {
    settings,
    steps: [{ id: "hockey-move", keys: "Move the mouse to steer your striker", touch: "Drag anywhere on your half" }]
  }) : null;

  function begin(nextMode = mode, nextLevel = level) {
    mode = nextMode;
    level = nextLevel;
    engine.restart({ mode, level });
    trail = [];
    sparks = [];
    resultDelay = 0;
    callout = null;
    stage.setPaused(false);
    stage.hideResult();
    sound?.play("click");
    syncButtons();
  }

  function syncButtons() {
    for (const button of stage.root.querySelectorAll(".stage-segments button")) {
      const action = button.dataset.action;
      button.setAttribute("aria-pressed", String(action === `mode-${mode}` || action === `level-${level}`));
    }
    stage.$('[data-role="levels"]').hidden = mode !== "solo";
    stage.show("name-0", mode === "solo" ? "You" : "Player one");
    stage.show("name-1", mode === "solo" ? `AI, ${TITLE[level]}` : "Player two");
  }

  /** Screen position to table position, undoing the sideways layout. */
  function toTable(event) {
    const { x, y } = stage.toWorld(event);
    return wide() ? { x: y - RAIL, y: TABLE.h - (x - RAIL) } : { x: x - RAIL, y: y - RAIL };
  }

  function sideFor(event, point) {
    if (mode === "solo") return 0;
    // Two people on one screen: whoever's half was touched owns that finger.
    return pointers.get(event.pointerId) ?? (point.y >= TABLE.h / 2 ? 0 : 1);
  }

  function follow(event) {
    if (stage.paused || engine.winner !== null) return;
    const mouse = event.pointerType === "mouse";
    if (!mouse && !pointers.has(event.pointerId)) return;
    const point = toTable(event);
    const side = sideFor(event, point);
    if (mouse && mode === "duo" && side === 1) return;
    // Lift the striker ahead of a finger so the hand does not cover it.
    const lift = mouse ? 0 : side === 0 ? -34 : 34;
    engine.aim(side, point.x, point.y + lift);
    coach?.done("hockey-move");
  }

  stage.listen(stage.canvas, "pointerdown", (event) => {
    pointers.set(event.pointerId, sideFor(event, toTable(event)));
    stage.canvas.setPointerCapture?.(event.pointerId);
    follow(event);
  });
  stage.listen(stage.canvas, "pointermove", follow);
  for (const type of ["pointerup", "pointercancel"]) stage.listen(stage.canvas, type, (event) => pointers.delete(event.pointerId));

  stage.listen(window, "keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || stage.paused) return;
    if (!MOVES.some((map) => map[event.code])) return;
    event.preventDefault();
    held.add(event.code);
  });
  stage.listen(window, "keyup", (event) => held.delete(event.code));

  function steerByKeys(dt) {
    MOVES.forEach((map, player) => {
      // Alone, either set of keys moves you.
      const side = mode === "solo" ? 0 : player;
      let dx = 0;
      let dy = 0;
      for (const [code, [x, y]] of Object.entries(map)) if (held.has(code)) { dx += x; dy += y; }
      if (dx === 0 && dy === 0) return;
      const size = Math.hypot(dx, dy);
      const step = (KEY_SPEED * dt) / size;
      const mallet = engine.mallets[side];
      // Keys follow the screen, so turn them with the table.
      if (wide()) engine.aim(side, mallet.x + dy * step, mallet.y - dx * step);
      else engine.aim(side, mallet.x + dx * step, mallet.y + dy * step);
      coach?.done("hockey-move");
    });
  }

  function handleEvents() {
    for (const event of engine.drainEvents()) {
      if (event.type === "hit" || event.type === "wall") {
        sound?.play("puck");
        burst(sparks, event.x, event.y, Math.round(event.power * 9), engine.hot ? HOCKEY_INK.hot : HOCKEY_INK.bone);
        if (event.type === "hit") trauma = Math.min(1, trauma + event.power * 0.28);
      } else if (event.type === "hot") {
        sound?.play("powerup");
        callout = { text: "Hot puck", sub: "Next goal counts double", life: 1.3 };
        tokens?.award("hockey-hot");
      } else if (event.type === "goal") {
        const won = event.side === 0;
        sound?.play(mode === "duo" || won ? "tetris" : "hit");
        burst(sparks, TABLE.w / 2, won ? 0 : TABLE.h, 46, SIDE_COLORS[event.side], 330);
        trauma = 1;
        flash = 1;
        hitstop = 0.09;
        trail = [];
        callout = { text: event.points === 2 ? "Double goal" : "Goal", sub: `${engine.score[0]} – ${engine.score[1]}`, life: 1.1 };
      } else if (event.type === "pinned") {
        trail = [];
        callout = { text: "Held too long", sub: "The puck changes sides", life: 1.3 };
      } else if (event.type === "win") {
        settleMatch();
        resultDelay = 0.8;
      }
    }
  }

  /** Save on the winning goal itself: the player may restart or leave before the result card. */
  function settleMatch() {
    if (mode !== "solo") return;
    const won = engine.winner === 0;
    storage?.recordHockey?.(won);
    ctx.onStatsChange?.();
    if (!won) return;
    tokens?.award("hockey-win");
    if (level === "hard") tokens?.award("hockey-hard");
  }

  function finish() {
    const won = engine.winner === 0;
    const title = mode === "solo" ? (won ? "You win" : "The AI wins") : won ? "Player one wins" : "Player two wins";
    sound?.play(mode === "duo" || won ? "win" : "gameover");
    stage.showResult({
      title,
      rows: [["Score", `${engine.score[0]} – ${engine.score[1]}`], ["Longest rally", engine.longestRally]],
      buttons: [["restart", "Play again"]]
    });
  }

  function frame(g, dt) {
    clock += dt;
    if (hitstop > 0) hitstop -= dt;
    else {
      steerByKeys(dt);
      engine.update(dt);
    }
    handleEvents();
    if (dt > 0) {
      trail.push({ x: engine.puck.x, y: engine.puck.y });
      if (trail.length > 11) trail.shift();
    }
    for (const spark of sparks) {
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;
      spark.life -= dt;
    }
    sparks = sparks.filter((spark) => spark.life > 0);
    trauma = Math.max(0, trauma - dt * 2.4);
    flash = Math.max(0, flash - dt * 1.4);
    if (callout && (callout.life -= dt) <= 0) callout = null;
    if (resultDelay > 0 && (resultDelay -= dt) <= 0) finish();

    const { w, h } = world();
    const shake = trauma * trauma * 9 * (settings?.get("shake") ?? 0.7);
    g.fillStyle = "#160a1c";
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(Math.sin(clock * 73) * shake, Math.sin(clock * 97) * shake);
    if (wide()) {
      g.translate(0, h);
      g.rotate(-Math.PI / 2);
      // Mirror across the table so "up" on screen is up for the player.
      g.translate(h, 0);
      g.scale(-1, 1);
      g.translate(RAIL, w - RAIL - TABLE.h);
      g.translate(0, TABLE.h);
      g.scale(1, -1);
    } else {
      g.translate(RAIL, RAIL);
    }
    drawTable(g, { score: engine.score, hot: engine.hot, clock, flash: settings?.get("reduceFlashes") ? 0 : flash });
    engine.mallets.forEach((mallet, side) => drawMallet(g, mallet, side));
    drawPuck(g, engine.puck, trail, engine.rally);
    drawSparks(g, sparks);
    g.restore();

    if (callout) {
      g.globalAlpha = Math.min(1, callout.life / 0.25);
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineJoin = "round";
      g.lineWidth = 9;
      g.strokeStyle = "#160a1c";
      for (const [text, font, color, y] of [
        [callout.text, '40px Bungee, "Arial Black", sans-serif', HOCKEY_INK.hot, h / 2 - 12],
        [callout.sub, '700 23px "Barlow Semi Condensed", sans-serif', HOCKEY_INK.bone, h / 2 + 24]
      ]) {
        g.font = font;
        g.strokeText(text, w / 2, y);
        g.fillStyle = color;
        g.fillText(text, w / 2, y);
      }
      g.globalAlpha = 1;
    }
    stage.show("score-0", String(engine.score[0]));
    stage.show("score-1", String(engine.score[1]));
    sound?.setIntensity?.(engine.winner === null ? Math.min(1, 0.2 + engine.rally * 0.09 + Math.max(...engine.score) * 0.05) : 0);
  }

  syncButtons();
  stage.start(frame);
  return {
    pause: () => stage.setPaused(true),
    unmount() {
      coach?.destroy();
      stage.destroy();
    }
  };
}
