import { BOARD_HEIGHT, BOARD_WIDTH, PIECES, TetrisEngine } from "../games/tetris/tetrisEngine.js";
import { drawBlock, drawMiniPiece, drawWell } from "../games/tetris/tetrisArt.js";
import { AlienEngine, WORLD_HEIGHT, WORLD_WIDTH } from "../games/alien-shooter/alienEngine.js";
import { createStars, drawActors, drawBlast, drawSpace } from "../games/alien-shooter/alienArt.js";
import { ChessEngine } from "../games/chess/chessEngine.js";
import { pieceSVG } from "../games/chess/chessPieces.js";
import { TidewallEngine, runWall } from "../games/tidewall/tidewallEngine.js";
import { createCamera, createCourse, drawSea, drawSky, drawTide, drawWall } from "../games/tidewall/tidewallArt.js";
import { HockeyEngine, TABLE } from "../games/glide-hockey/hockeyEngine.js";
import { RAIL, drawMallet, drawPuck, drawTable } from "../games/glide-hockey/hockeyArt.js";
import { SignwrightEngine, VERBS } from "../games/signwright/signwrightEngine.js";
import { LEVELS as SIGN_LEVELS } from "../games/signwright/signwrightLevels.js";
import { CELL, drawFloor, drawPiece, layer } from "../games/signwright/signwrightArt.js";
import { QuarterEngine } from "../games/quarter-turn/quarterEngine.js";
import { LEVELS as QUARTER_LEVELS } from "../games/quarter-turn/quarterLevels.js";
import { createScene, viewSize } from "../games/quarter-turn/quarterArt.js";
import { QUARTER_SCRIPTS, SIGN_SCRIPTS } from "./demoScripts.js";
import { planTetris, steerMallet, steerShip, stepTetris } from "./bots.js";

const W = 320;
const H = 240;

/** Morphy vs the Duke of Brunswick and Count Isouard, Paris 1858. */
export const OPERA_GAME = ("e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 " +
  "c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8").split(" ");

function tetrisDemo() {
  const engine = new TetrisEngine();
  const cell = 11;
  const wellX = (W - BOARD_WIDTH * cell) / 2;
  const wellY = (H - BOARD_HEIGHT * cell) / 2;
  let plan = null;
  let thinkTimer = 0;
  let burst = null;

  function update(dt) {
    if (engine.gameOver || engine.lines > 60) engine.restart();
    if (burst && (burst.age += dt) > 0.3) burst = null;
    thinkTimer -= dt;
    if (thinkTimer > 0 || burst) return;
    plan ??= planTetris(engine);
    thinkTimer = 0.055;
    if (!plan || stepTetris(engine, plan)) {
      const { events } = engine.hardDrop();
      const clear = events.find((event) => event.clearedCells);
      if (clear) burst = { rows: clear.rows, cells: clear.clearedCells, age: 0 };
      plan = null;
      thinkTimer = 0.2;
    }
  }

  function draw(g) {
    const state = engine.getState();
    g.fillStyle = "#0a2325";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate(wellX, wellY);
    drawWell(g, BOARD_WIDTH * cell, BOARD_HEIGHT * cell, cell, state.level);
    state.board.forEach((row, r) => row.forEach((type, c) => {
      if (type) drawBlock(g, c * cell, r * cell, cell, type);
    }));
    for (const { x, y } of state.current?.cells ?? []) {
      if (y >= 0) drawBlock(g, x * cell, y * cell, cell, state.current.type);
    }
    if (burst) {
      const open = burst.age / 0.3;
      burst.rows.forEach((row, i) => burst.cells[i].forEach((type, c) => {
        if (Math.abs(c - 4.5) / 5 > open) drawBlock(g, c * cell, row * cell, cell, type, { lit: 0.5 });
      }));
    }
    g.restore();
    state.next.forEach((type, i) => drawMiniPiece(g, type, 234, 14 + i * 48, 70, 44, { alpha: i === 0 ? 1 : 0.6 }));
    g.fillStyle = "#a5ddd3";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = '700 15px "Barlow Semi Condensed", sans-serif';
    g.fillText("Lines", 52, 24);
    g.fillStyle = "#ffb648";
    g.font = '30px Bungee, "Arial Black", sans-serif';
    g.fillText(String(state.lines), 52, 48);
  }

  // Start mid-game so the very first frame already looks like Tetris.
  for (let i = 0; i < 26 && !engine.gameOver; i += 1) {
    const target = planTetris(engine);
    if (!target) break;
    const matrix = PIECES[engine.current.type].rotations[target.rotation];
    if (engine.isValidPosition(matrix, target.x, engine.current.y)) {
      Object.assign(engine.current, { x: target.x, rotation: target.rotation });
    }
    engine.hardDrop();
  }
  return { update, draw };
}

function alienDemo() {
  const engine = new AlienEngine();
  const stars = createStars();
  let blasts = [];
  let scroll = 0;

  function begin() {
    engine.restart();
    engine.spawnWave(2);
    engine.player.y = 318;
    engine.drainEvents();
  }

  function update(dt) {
    if (engine.status !== "playing" || engine.wave > 5) begin();
    steerShip(engine);
    engine.update(dt);
    scroll += dt;
    for (const event of engine.drainEvents()) {
      if (event.type !== "explosion") continue;
      const size = event.enemyType === "boss" ? 90 : 28;
      blasts.push({ x: event.x, y: event.y, age: 0, life: 0.5, size, color: "#f39a52", flash: 0.6, puffs: [{ x: 6, y: -4, r: size * 0.4 }] });
    }
    for (const blast of blasts) blast.age += dt;
    blasts = blasts.filter((blast) => blast.age < blast.life);
  }

  function draw(g) {
    // The cabinet screen is wide and the playfield tall, so the demo flies high
    // and the camera stays on the upper half, where the fighting is.
    const zoom = W / WORLD_WIDTH;
    g.save();
    g.scale(zoom, zoom);
    g.save();
    g.translate(0, H / zoom - WORLD_HEIGHT);
    drawSpace(g, stars, scroll);
    g.restore();
    drawActors(g, engine.getState());
    for (const blast of blasts) drawBlast(g, blast);
    g.restore();
  }

  begin();
  for (let i = 0; i < 170; i += 1) update(1 / 60);
  return { update, draw };
}

function chessDemo() {
  const engine = new ChessEngine();
  const images = new Map();
  const cell = 27;
  const boardX = (W - cell * 8) / 2;
  const boardY = (H - cell * 8) / 2;
  const HOLD = 1.15;
  let ply = 0;
  let timer = HOLD;
  let last = null;

  for (const color of ["w", "b"]) {
    for (const type of ["p", "n", "b", "r", "q", "k"]) {
      const image = new Image();
      const svg = pieceSVG(color, type).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90" ');
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      images.set(color + type, image);
    }
  }

  function advance() {
    if (ply >= OPERA_GAME.length) {
      engine.reset();
      ply = 0;
      last = null;
      return;
    }
    const uci = OPERA_GAME[ply];
    last = engine.makeMove(uci.slice(0, 2), uci.slice(2, 4));
    ply += 1;
  }

  function update(dt) {
    timer -= dt;
    if (timer > 0) return;
    advance();
    timer = ply === OPERA_GAME.length ? 4 : HOLD;
  }

  const point = (sq) => [(sq.charCodeAt(0) - 97) * cell, (8 - Number(sq[1])) * cell];

  function draw(g) {
    g.fillStyle = "#3b2414";
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#6b4428";
    g.fillRect(boardX - 7, boardY - 7, cell * 8 + 14, cell * 8 + 14);
    g.save();
    g.translate(boardX, boardY);
    for (let i = 0; i < 64; i += 1) {
      g.fillStyle = ((i >> 3) + i) % 2 === 0 ? "#eee3c6" : "#4f7d63";
      g.fillRect((i % 8) * cell, (i >> 3) * cell, cell, cell);
    }
    if (last) {
      g.fillStyle = "rgba(255, 190, 60, 0.45)";
      for (const sq of [last.from, last.to]) g.fillRect(...point(sq), cell, cell);
    }
    const age = HOLD - timer;
    const slide = last && age < 0.25 ? 1 - (1 - age / 0.25) ** 2 : 1;
    engine.getBoard().forEach((row, r) => row.forEach((piece, c) => {
      if (!piece) return;
      const image = images.get(piece.color + piece.type);
      if (!image.complete || image.naturalWidth === 0) return;
      let x = c * cell;
      let y = r * cell;
      if (last && slide < 1 && ply < OPERA_GAME.length && last.to === `${"abcdefgh"[c]}${8 - r}`) {
        const [fromX, fromY] = point(last.from);
        x = fromX + (x - fromX) * slide;
        y = fromY + (y - fromY) * slide;
      }
      g.drawImage(image, x + 1, y + 1, cell - 2, cell - 2);
    }));
    g.restore();
  }

  for (let i = 0; i < 18; i += 1) advance();
  return { update, draw, ready: Promise.all([...images.values()].map((image) => image.decode().catch(() => {}))) };
}

function tidewallDemo() {
  const engine = new TidewallEngine();
  const w = W * 2;
  const h = H * 2;
  let course;
  let camera;
  let clock = 0;

  function begin() {
    engine.restart();
    course = createCourse();
    camera = createCamera(w, h);
    course.sync(engine.corners);
    camera.follow(course, engine.s, engine.x, 0, true);
  }

  function update(dt) {
    if (engine.status !== "running" || engine.s > 900) begin();
    clock += dt;
    runWall(engine);
    engine.update(dt);
    engine.drainEvents();
    course.sync(engine.corners);
    camera.follow(course, engine.s, engine.x, dt);
  }

  function draw(g) {
    g.save();
    g.scale(0.5, 0.5);
    drawSky(g, w, h, camera.view.horizon, camera.view.h, clock, false);
    drawSea(g, w, h, camera.view.horizon, clock);
    drawWall(g, engine, course, camera, clock);
    drawTide(g, w, h, engine.tide, clock);
    g.restore();
  }

  begin();
  for (let i = 0; i < 150; i += 1) update(1 / 30);
  return { update, draw };
}

function hockeyDemo() {
  const engine = new HockeyEngine({ level: "hard" });
  const tableW = TABLE.w + RAIL * 2;
  const tableH = TABLE.h + RAIL * 2;
  const zoom = W / tableH;
  let trail = [];
  let clock = 0;
  let rest = 0;

  function update(dt) {
    clock += dt;
    if (engine.winner !== null && (rest += dt) > 1.5) {
      rest = 0;
      engine.restart();
    }
    steerMallet(engine);
    engine.update(dt);
    if (engine.drainEvents().some((event) => event.type === "goal")) trail = [];
    trail.push({ x: engine.puck.x, y: engine.puck.y });
    if (trail.length > 7) trail.shift();
  }

  function draw(g) {
    g.fillStyle = "#160a1c";
    g.fillRect(0, 0, W, H);
    g.save();
    // The table lies on its side to fill a wide screen.
    g.translate(0, (H - tableW * zoom) / 2);
    g.scale(zoom, zoom);
    g.transform(0, 1, -1, 0, tableH, 0);
    g.translate(RAIL, RAIL);
    drawTable(g, { score: engine.score, hot: engine.hot, clock, flash: 0 });
    engine.mallets.forEach((mallet, side) => drawMallet(g, mallet, side));
    drawPuck(g, engine.puck, trail, engine.rally);
    g.restore();
  }

  for (let i = 0; i < 120; i += 1) update(1 / 30);
  return { update, draw };
}

/** Puzzle demos replay a recorded answer, then move on to the next level. */
function replay(allLevels, scripts, begin) {
  const levels = allLevels.filter((level) => level.id in scripts);
  let index = -1;
  let path = [];
  return {
    next() {
      if (path.length === 0) {
        index = (index + 1) % levels.length;
        path = scripts[levels[index].id].split(" ");
        begin(levels[index]);
        return null;
      }
      return path.shift();
    }
  };
}

function signwrightDemo() {
  const engine = new SignwrightEngine(SIGN_LEVELS[1]);
  const script = replay(SIGN_LEVELS, SIGN_SCRIPTS, (level) => {
    engine.load(level);
    from = new Map();
  });
  let from = new Map();
  let clock = 0;
  let timer = 0;
  const PACE = 0.42;

  function advance() {
    const direction = script.next();
    if (!direction) return;
    from = new Map(engine.pieces.map((piece) => [piece.id, [piece.x, piece.y]]));
    engine.move(direction);
    timer = engine.won ? 2 : PACE;
  }

  function update(dt) {
    clock += dt;
    timer -= dt;
    if (timer <= 0) {
      timer = PACE;
      advance();
    }
  }

  function draw(g) {
    const zoom = Math.min(W / (engine.w * CELL), H / (engine.h * CELL));
    const slide = Math.min(1, ((engine.won ? 2 : PACE) - timer) / 0.12);
    g.fillStyle = "#171013";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate((W - engine.w * CELL * zoom) / 2, (H - engine.h * CELL * zoom) / 2);
    g.scale(zoom, zoom);
    drawFloor(g, engine.w, engine.h);
    for (const piece of [...engine.pieces].sort((a, b) => layer(a) - layer(b))) {
      const [fx, fy] = from.get(piece.id) ?? [piece.x, piece.y];
      drawPiece(g, piece, fx + (piece.x - fx) * slide, fy + (piece.y - fy) * slide, {
        lit: engine.lit.has(piece.id), walks: engine.does(piece, "walks"), clock, verb: VERBS.includes(piece.name)
      });
    }
    g.restore();
  }

  for (let i = 0; i < 4; i += 1) advance();
  timer = PACE;
  return { update, draw };
}

function quarterDemo() {
  const engine = new QuarterEngine(QUARTER_LEVELS[1]);
  const scene = createScene(engine);
  const script = replay(QUARTER_LEVELS, QUARTER_SCRIPTS, (level) => {
    engine.load(level);
    scene.sync();
  });
  let timer = 0.6;

  function update(dt) {
    scene.update(dt);
    if (scene.busy || (timer -= dt) > 0) return;
    const action = script.next();
    if (action) scene.act(action);
    timer = !action || engine.won ? 1.8 : action.endsWith("cw") ? 0.35 : 0.06;
  }

  function draw(g) {
    const { w, h } = viewSize(engine.size);
    // Closer than a full fit: the sky can run off the top.
    const zoom = (H / h) * 1.16;
    g.fillStyle = "#151938";
    g.fillRect(0, 0, W, H);
    g.save();
    g.translate((W - w * zoom) / 2, (H - h * zoom) * 0.62);
    g.scale(zoom, zoom);
    scene.draw(g);
    g.restore();
  }

  for (let i = 0; i < 90; i += 1) update(1 / 10);
  return { update, draw };
}

const DEMOS = {
  tetris: tetrisDemo, "alien-shooter": alienDemo, chess: chessDemo,
  tidewall: tidewallDemo, "glide-hockey": hockeyDemo, signwright: signwrightDemo, "quarter-turn": quarterDemo
};

/**
 * Run every cabinet screen from one animation loop at about 30 FPS.
 * With `still`, draw a single frame and stop. Returns a stop function.
 */
export function runAttract(root, { still = false } = {}) {
  const screens = [...root.querySelectorAll("[data-attract]")].map((canvas) => {
    const scale = Math.min(3, Math.max(1, (canvas.clientWidth / W) * (globalThis.devicePixelRatio || 1)));
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const g = canvas.getContext("2d");
    g.scale(canvas.width / W, canvas.height / H);
    return { canvas, g, demo: DEMOS[canvas.dataset.attract](), visible: true };
  });

  let rafId = 0;
  let stopped = false;
  let last = 0;

  const observer = typeof IntersectionObserver === "function"
    ? new IntersectionObserver((entries) => {
        for (const entry of entries) screens.find((screen) => screen.canvas === entry.target).visible = entry.isIntersecting;
      })
    : null;

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    if (last === 0) last = now;
    const dt = (now - last) / 1000;
    if (dt > 0 && dt < 0.031) return;
    last = now;
    for (const { g, demo, visible } of screens) {
      if (!visible) continue;
      demo.update(Math.min(dt, 0.05));
      demo.draw(g);
    }
  }

  const paint = () => {
    if (!stopped) for (const { g, demo } of screens) demo.draw(g);
  };
  paint();
  if (still) {
    // Piece images and the web font arrive a moment later.
    Promise.all([...screens.map(({ demo }) => demo.ready), document.fonts?.ready]).then(paint);
  } else {
    for (const { canvas } of screens) observer?.observe(canvas);
    rafId = requestAnimationFrame(frame);
  }

  return () => {
    stopped = true;
    cancelAnimationFrame(rafId);
    observer?.disconnect();
  };
}
