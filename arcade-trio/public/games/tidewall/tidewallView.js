import { createCoach } from "../../js/coach.js";
import { createStage } from "../../js/stage.js";
import { TidewallEngine } from "./tidewallEngine.js";
import { INK, createCamera, createCourse, drawSea, drawSky, drawTide, drawWall } from "./tidewallArt.js";

const WORLD = { w: 540, h: 720 };
const WIDE = { w: 960, h: 640 };
const SWIPE_PX = 24;
const CAUSES = { tide: "The tide caught you", "missed-turn": "You ran off the corner", fell: "You fell through the gap" };

export function mount(container, ctx = {}) {
  const { sound, storage, settings, tokens } = ctx;
  const engine = new TidewallEngine();
  const course = createCourse();
  let camera = null;
  let started = false;
  let clock = 0;
  let trauma = 0;
  let splash = 0;
  let resultDelay = 0;
  let recorded = false;
  let swipe = null;
  const calm = () => settings?.get("reduceMotion") ?? false;
  const world = () => (innerWidth > 760 ? WIDE : WORLD);

  const actions = {
    left: () => steer(-1),
    right: () => steer(1),
    jump: () => act("jump"),
    slide: () => act("slide"),
    restart
  };

  const stage = createStage(container, {
    id: "tidewall",
    label: "Tidewall: a lighthouse keeper running along a sea wall",
    world,
    actions,
    isLive: () => started && engine.status === "running",
    onPause: () => { swipe = null; },
    keys: {
      ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
      ArrowUp: "jump", KeyW: "jump", Space: "jump", ArrowDown: "slide", KeyS: "slide"
    },
    legend: [["Lanes and corners", "←", "→"], ["Jump", "↑"], ["Slide", "↓"], ["Pause", "P"], ["Restart", "R"]],
    panel: `
      <dl class="stage-stats">
        <div class="is-main"><dt>Distance</dt><dd data-role="distance" data-testid="tidewall-distance">0 m</dd></div>
        <div><dt>Floats</dt><dd data-role="floats">0</dd></div>
        <div><dt>Best</dt><dd data-role="best">0 m</dd></div>
      </dl>
      <div class="tide-gauge" role="img" aria-label="How close the tide is"><span>Tide</span><i><b data-role="tide-fill"></b></i></div>
      <div class="stage-buttons">
        <button type="button" class="key-btn is-primary" data-action="pause">Pause</button>
        <button type="button" class="key-btn" data-action="restart">Restart</button>
      </div>`
  });
  const tideFill = stage.$('[data-role="tide-fill"]');
  const coach = settings ? createCoach(stage.$(".stage-frame"), {
    settings,
    steps: [
      { id: "tide-lane", keys: '<kbd>←</kbd><kbd>→</kbd> Change lane, or turn at a corner', touch: "Swipe left or right to change lane or turn" },
      { id: "tide-jump", keys: '<kbd>↑</kbd> Jump crates and gaps', touch: "Swipe up to jump crates and gaps" },
      { id: "tide-slide", keys: '<kbd>↓</kbd> Slide under nets', touch: "Swipe down to slide under nets" }
    ]
  }) : null;

  function best() {
    return storage?.getStats().tidewall ?? { bestDistance: 0, bestFloats: 0 };
  }

  function restart() {
    record();
    engine.restart();
    course.reset();
    camera = null;
    started = true;
    recorded = false;
    trauma = 0;
    splash = 0;
    resultDelay = 0;
    stage.hideResult();
    sound?.play("click");
  }

  function steer(dir) {
    started = true;
    if (engine.steer(dir)) coach?.done("tide-lane");
  }

  function act(name) {
    started = true;
    if (engine[name]()) coach?.done(`tide-${name}`);
  }

  /** Keep the best run even if the player leaves or restarts mid-way. */
  function record() {
    if (recorded || engine.s < 1) return false;
    recorded = true;
    const before = best().bestDistance;
    storage?.recordTidewall?.(engine.s, engine.floats);
    ctx.onStatsChange?.();
    return Math.floor(engine.s) > before && before > 0;
  }

  function handleEvents() {
    for (const event of engine.drainEvents()) {
      if (event.type === "step") sound?.play("move");
      else if (event.type === "jump") sound?.play("rotate");
      else if (event.type === "slide") sound?.play("drop");
      else if (event.type === "turn") sound?.play("clear");
      else if (event.type === "float") {
        sound?.play("glass");
        if (event.total === 100) tokens?.award("tide-floats");
      } else if (event.type === "pickup") sound?.play("powerup");
      else if (event.type === "saved" || event.type === "stumble") {
        sound?.play("explosion");
        trauma = 0.8;
      } else if (event.type === "over") {
        sound?.play("splash");
        sound?.play("gameover");
        resultDelay = 0.9;
        splash = 0.001;
      }
    }
    if (engine.s >= 500) tokens?.award("tide-500");
    if (engine.turned >= 10) tokens?.award("tide-corners");
  }

  function finish() {
    const isBest = record();
    stage.showResult({
      title: CAUSES[engine.cause],
      badge: isBest ? "New best" : "",
      rows: [["Distance", `${Math.floor(engine.s)} m`], ["Floats", engine.floats], ["Best", `${best().bestDistance} m`]],
      buttons: [["restart", "Run again"]]
    });
  }

  function frame(g, dt, paused) {
    const { w, h } = world();
    if (!camera || camera.view.w !== w) {
      camera = createCamera(w, h);
      course.sync(engine.corners);
      camera.follow(course, engine.s, engine.x, 0, true);
    }
    clock += dt;
    if (started) engine.update(dt);
    handleEvents();
    course.sync(engine.corners);
    if (!paused) camera.follow(course, engine.s, engine.x, dt);
    trauma = Math.max(0, trauma - dt * 1.8);
    if (splash > 0) splash = Math.min(1, splash + dt * 1.6);
    if (resultDelay > 0 && (resultDelay -= dt) <= 0) finish();

    const shake = trauma * trauma * 14 * (settings?.get("shake") ?? 0.7);
    g.save();
    g.translate(Math.sin(clock * 70) * shake, Math.sin(clock * 91) * shake);
    drawSky(g, w, h, camera.view.horizon, camera.view.h, clock, calm());
    drawSea(g, w, h, camera.view.horizon, calm() ? 0 : clock);
    drawWall(g, engine, course, camera, clock, { keeper: splash < 0.5 });
    g.restore();
    drawTide(g, w, h, splash > 0 ? Math.max(engine.tide, 0.4) + splash * 3 : engine.tide, calm() ? 0 : clock);
    if (!started) {
      g.fillStyle = INK.night;
      g.fillRect(0, h * 0.4, w, h * 0.17);
      g.fillStyle = INK.coat;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = `${w === WIDE.w ? 58 : 46}px Bungee, "Arial Black", sans-serif`;
      g.fillText("Tidewall", w / 2, h * 0.465);
      g.fillStyle = INK.bone;
      g.font = '700 22px "Barlow Semi Condensed", sans-serif';
      g.fillText(matchMedia("(pointer: coarse)").matches ? "Swipe to start running" : "Press any arrow to start running", w / 2, h * 0.53);
    }

    stage.show("distance", `${Math.floor(engine.s)} m`);
    stage.show("floats", String(engine.floats));
    stage.show("best", `${Math.max(best().bestDistance, Math.floor(engine.s))} m`);
    tideFill.style.transform = `scaleX(${Math.min(1, engine.tide).toFixed(3)})`;
    sound?.setIntensity?.(started && engine.status === "running" ? Math.min(1, engine.tide * 0.6 + engine.s / 1500) : 0);
  }

  stage.listen(stage.canvas, "pointerdown", (event) => {
    if (stage.paused) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    stage.canvas.setPointerCapture?.(event.pointerId);
  });
  // Act as soon as the direction is clear, then let one touch chain more moves.
  stage.listen(stage.canvas, "pointermove", (event) => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_PX) return;
    swipe.x = event.clientX;
    swipe.y = event.clientY;
    if (Math.abs(dx) > Math.abs(dy)) {
      if (swipe.acted === "x") return;
      swipe.acted = "x";
      steer(Math.sign(dx));
    } else {
      swipe.acted = "y";
      act(dy < 0 ? "jump" : "slide");
    }
  });
  for (const type of ["pointerup", "pointercancel"]) stage.listen(stage.canvas, type, () => { swipe = null; });

  stage.start(frame);
  return {
    pause: () => stage.setPaused(true),
    unmount() {
      record();
      coach?.destroy();
      stage.destroy();
    }
  };
}
