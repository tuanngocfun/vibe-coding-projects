/** Night woodcut: flat inked stone, brass, and warm lamplight against indigo. */
export const U = 36;
const HALF_PI = Math.PI / 2;
const INK = "#0c0f26";
const TOP = [120, 130, 176];
const TOP_NEAR = [242, 226, 190];
const LEFT = [74, 78, 130];
const RIGHT = [43, 45, 88];
const BRASS_TOP = [247, 196, 92];
const BRASS_LEFT = [184, 124, 44];
const BRASS_RIGHT = [122, 76, 30];
const WARM = [255, 214, 138];

const mix = (p, q, t) => p.map((v, i) => Math.round(v + (q[i] - v) * t));
const css = (c) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
/** Stable per-cell variety, so windows never jump when the building turns. */
const hash = (x, y, z, k) => (((x * 73856093) ^ (y * 19349663) ^ (z * 83492791) ^ (k * 2654435)) >>> 0) % 100;

export const viewSize = (size) => ({ w: size * 2 * U + 24, h: Math.round((size + 7.6) * U) });

/** Screen position of any point, with the building turned by `angle` radians. */
export function projector(size, angle) {
  const { w, h } = viewSize(size);
  const mid = size / 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const baseY = h - (size / 2) * U - 10;
  return (x, y, z) => {
    const X = (x - mid) * cos - (z - mid) * sin;
    const Z = (x - mid) * sin + (z - mid) * cos;
    return [w / 2 + (X - Z) * U, baseY + ((X + Z) / 2 - y) * U];
  };
}

function quad(g, points, fill) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  // A hairline of the same colour closes the seams between neighbours.
  g.strokeStyle = fill;
  g.lineWidth = 0.8;
  g.stroke();
}

function line(g, p, q, width = 2, color = INK) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(...p);
  g.lineTo(...q);
  g.stroke();
}

export function drawNight(g, w, h, clock) {
  g.fillStyle = "#151938";
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#1c2148";
  g.beginPath();
  g.arc(w * 0.76, h * 0.17, 92, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#f3e4bd";
  g.beginPath();
  g.arc(w * 0.76, h * 0.17, 42, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#d9c391";
  for (const [x, y, r] of [[-13, -8, 9], [12, 13, 6], [15, -14, 4]]) {
    g.beginPath();
    g.arc(w * 0.76 + x, h * 0.17 + y, r, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 46; i += 1) {
    const x = (i * 137.5) % w;
    const y = (i * 71.3) % (h * 0.8);
    g.fillStyle = `rgba(214, 220, 255, ${0.35 + 0.25 * Math.sin(clock * 1.2 + i)})`;
    g.fillRect(x, y, i % 5 ? 2 : 3, i % 5 ? 2 : 3);
  }
  // Cut clouds drift across the lower sky.
  g.fillStyle = "#20264f";
  for (let i = 0; i < 4; i += 1) {
    const x = ((i * 190 + clock * 5) % (w + 240)) - 120;
    const y = h * (0.42 + i * 0.13);
    g.beginPath();
    g.roundRect(x - 80, y, 160, 9, 5);
    g.roundRect(x - 46, y - 10, 104, 9, 5);
    g.roundRect(x - 100, y + 11, 90, 6, 3);
    g.fill();
  }
}

const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];

function drawBlock(g, at, block, { cos, sin, has, near, warm, y }) {
  const { x, z, lift } = block;
  const brass = lift !== -1;
  const wx = x;
  const corners = [[wx, z], [wx + 1, z], [wx + 1, z + 1], [wx, z + 1]];
  const edges = { "1,0": [1, 2], "0,1": [2, 3], "-1,0": [3, 0], "0,-1": [0, 1] };
  SIDES.forEach(([nx, nz], side) => {
    const X = nx * cos - nz * sin;
    const Z = nx * sin + nz * cos;
    if (X + Z <= 0.02 || (!brass && has(x + nx, y, z + nz))) return;
    const [i, j] = edges[`${nx},${nz}`];
    const [p, q] = [corners[i], corners[j]];
    const tone = Math.min(1, Math.max(0, (X - Z + 1) / 2));
    const face = [at(p[0], y + 1, p[1]), at(q[0], y + 1, q[1]), at(q[0], y, q[1]), at(p[0], y, p[1])];
    const color = brass ? mix(BRASS_LEFT, BRASS_RIGHT, tone) : mix(mix(LEFT, RIGHT, tone), WARM, warm * 0.28);
    quad(g, face, css(color));
    const on = (u, v) => [
      face[0][0] + (face[1][0] - face[0][0]) * u + (face[3][0] - face[0][0]) * v,
      face[0][1] + (face[1][1] - face[0][1]) * u + (face[3][1] - face[0][1]) * v
    ];
    const cut = css(mix(color, [12, 15, 38], 0.42));
    if (brass) {
      line(g, on(0, 0.3), on(1, 0.3), 3, css(mix(color, BRASS_TOP, 0.5)));
      line(g, on(0, 0.7), on(1, 0.7), 3, cut);
    } else {
      const pick = hash(x, y, z, side);
      if (pick < 13 && y > 0) {
        // A lit window, slightly arched.
        g.beginPath();
        [on(0.32, 0.8), on(0.32, 0.38), on(0.5, 0.2), on(0.68, 0.38), on(0.68, 0.8)].forEach((pt, n) => (n ? g.lineTo(...pt) : g.moveTo(...pt)));
        g.closePath();
        g.fillStyle = "#ffc766";
        g.fill();
        g.strokeStyle = INK;
        g.lineWidth = 2;
        g.stroke();
        line(g, on(0.5, 0.2), on(0.5, 0.8), 1.6);
      } else {
        // Gouge marks: a few short cuts instead of a texture.
        const shift = (pick % 5) * 0.08;
        for (const [u, v, len] of [[0.12 + shift, 0.3, 0.34], [0.3, 0.55, 0.26 + shift], [0.14, 0.8, 0.22]]) line(g, on(u, v), on(u + len, v), 1.6, cut);
      }
    }
    // Ink only the outside of the building, never the joins inside a wall.
    const beside = (s) => !brass && has(x + s * Math.abs(nz), y, z + s * Math.abs(nx));
    const towards = nx ? q[1] - p[1] : q[0] - p[0];
    if (!beside(towards)) line(g, face[1], face[2]);
    if (!beside(-towards)) line(g, face[0], face[3]);
    if (!has(x, y - 1, z) || brass) line(g, face[3], face[2]);
    line(g, face[0], face[1]);
  });
  if (has(x, y + 1, z)) return;
  const top = corners.map(([p, q]) => at(p, y + 1, q));
  const base = brass ? BRASS_TOP : mix(TOP, TOP_NEAR, near);
  quad(g, top, css(mix(base, WARM, warm * 0.6)));
  const seam = css(mix(base, [12, 15, 38], 0.34));
  if (!brass) {
    SIDES.forEach(([nx, nz]) => {
      const [i, j] = edges[`${nx},${nz}`];
      if (has(x + nx, y, z + nz)) line(g, top[i], top[j], 1.4, seam);
      else if ((nx * cos - nz * sin) + (nx * sin + nz * cos) <= 0.02) line(g, top[i], top[j], 2);
    });
  } else {
    const c = at(x + 0.5, y + 1, z + 0.5);
    g.strokeStyle = "#7a4c1e";
    g.lineWidth = 2.5;
    g.beginPath();
    for (const dy of [-5, 2]) {
      g.moveTo(c[0] - 8, c[1] + dy + 4);
      g.lineTo(c[0], c[1] + dy - 2);
      g.lineTo(c[0] + 8, c[1] + dy + 4);
    }
    g.stroke();
  }
}

function drawLamp(g, [x, y], lit, clock) {
  if (lit > 0) {
    const halo = g.createRadialGradient(x, y - 26, 2, x, y - 26, 54);
    halo.addColorStop(0, `rgba(255, 206, 110, ${0.6 * lit})`);
    halo.addColorStop(1, "rgba(255, 206, 110, 0)");
    g.fillStyle = halo;
    g.fillRect(x - 54, y - 80, 108, 108);
  }
  g.fillStyle = INK;
  g.fillRect(x - 2, y - 20, 4, 20);
  g.fillRect(x - 6, y - 3, 12, 4);
  g.fillStyle = lit > 0 ? "#ffe08a" : "#39407a";
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(x - 7, y - 36);
  g.lineTo(x + 7, y - 36);
  g.lineTo(x + 5, y - 20);
  g.lineTo(x - 5, y - 20);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = INK;
  g.beginPath();
  g.moveTo(x - 9, y - 36);
  g.lineTo(x, y - 43);
  g.lineTo(x + 9, y - 36);
  g.fill();
  if (lit > 0) {
    g.fillStyle = "#ff8f3d";
    g.beginPath();
    g.ellipse(x, y - 27, 2.4, 4.5 + Math.sin(clock * 9), 0, 0, Math.PI * 2);
    g.fill();
  }
}

function drawDoor(g, [x, y], open) {
  g.fillStyle = "#5b2f2a";
  g.strokeStyle = INK;
  g.lineWidth = 3;
  const arch = (r, top, bottom) => {
    g.beginPath();
    g.moveTo(x - r, y + bottom);
    g.lineTo(x - r, y - top);
    g.arc(x, y - top, r, Math.PI, 0);
    g.lineTo(x + r, y + bottom);
    g.closePath();
  };
  arch(15, 28, 3);
  g.fillStyle = "#8c94c8";
  g.fill();
  g.stroke();
  arch(10, 27, 3);
  g.fillStyle = open ? "#ffd987" : "#6b2f35";
  g.fill();
  g.stroke();
  if (open) {
    g.fillStyle = "rgba(255, 217, 135, 0.2)";
    arch(24, 30, 6);
    g.fill();
  } else {
    line(g, [x, y - 37], [x, y + 3], 2);
    g.fillStyle = "#f7c45c";
    g.fillRect(x - 5, y - 18, 3, 5);
    g.fillRect(x + 2, y - 18, 3, 5);
  }
}

/** The lamplighter: long coat, tall hat, a pole with a flame at its tip. */
export function drawLamplighter(g, x, y, { clock = 0, stride = 0, face = 1 } = {}) {
  const bob = stride ? Math.abs(Math.sin(stride * Math.PI)) * 3 : Math.sin(clock * 2) * 0.6;
  const swing = Math.sin(stride * Math.PI * 2) * 4;
  g.save();
  g.translate(x, y);
  g.fillStyle = "rgba(12, 15, 38, 0.45)";
  g.beginPath();
  g.ellipse(0, 0, 11, 5, 0, 0, Math.PI * 2);
  g.fill();
  g.scale(face, 1);
  g.lineJoin = "round";
  g.strokeStyle = INK;
  g.lineWidth = 2.5;
  g.fillStyle = INK;
  g.fillRect(-5 + swing * 0.5, -7, 4, 7);
  g.fillRect(1 - swing * 0.5, -7, 4, 7);
  g.translate(0, -bob);
  g.fillStyle = "#d8412f";
  g.beginPath();
  g.moveTo(-5, -26);
  g.lineTo(5, -26);
  g.lineTo(10, -6);
  g.lineTo(-10, -6);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "#f3d3ac";
  g.beginPath();
  g.arc(0, -30, 6.5, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = "#f7c45c";
  g.fillRect(-7, -27, 14, 4);
  g.fillStyle = INK;
  g.fillRect(-9, -36, 18, 3.5);
  g.fillRect(-5.5, -47, 11, 12);
  g.fillStyle = "#d8412f";
  g.fillRect(-5.5, -39, 11, 2.5);
  line(g, [9, -4], [14, -46], 2.6, "#8a5a2a");
  g.fillStyle = "#ffcf63";
  g.beginPath();
  g.ellipse(14.4, -50, 3, 5 + Math.sin(clock * 11), 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * Draw one frame. `actor` is { x, y, over, stride, face }: a screen point plus
 * the block names it must be drawn after.
 */
export function drawBuilding(g, engine, { angle, near, warmth, actor, liftY, clock }) {
  const { size } = engine;
  const at = projector(size, angle);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const has = (x, y, z) => {
    const block = engine.blocks.get(`${x},${y},${z}`);
    return Boolean(block) && block.lift === -1;
  };
  // Back to front along each axis is always a safe order for unit cubes.
  const xs = [...Array(size).keys()];
  const zs = [...Array(size).keys()];
  if (cos + sin < 0) xs.reverse();
  if (cos - sin < 0) zs.reverse();
  const order = [];
  const all = [...engine.blocks.entries()];
  const columns = new Map();
  for (const entry of all) {
    const key = `${entry[1].x},${entry[1].z}`;
    if (!columns.has(key)) columns.set(key, []);
    columns.get(key).push(entry);
  }
  const maxY = 9;
  for (let y = 0; y < maxY; y += 1) for (const x of xs) for (const z of zs) {
    const entry = columns.get(`${x},${z}`)?.find(([, block]) => block.y === y);
    if (entry) order.push(entry);
  }
  const last = actor ? Math.max(...actor.over.map((name) => order.findIndex(([key]) => key === name))) : -1;
  const lampAt = (name) => engine.lamps.indexOf(name);
  order.forEach(([name, block], i) => {
    const y = block.lift === -1 ? block.y : liftY[block.lift];
    if (block.lift !== -1) {
      // The rail a lift runs on.
      const { x, z, low, high } = engine.lifts[block.lift];
      line(g, at(x + 0.5, low, z + 0.5), at(x + 0.5, high + 0.5, z + 0.5), 5, "#5d4a3a");
    }
    drawBlock(g, at, block, { cos, sin, has, near: near.has(name) ? 1 : 0, warm: warmth(block), y });
    const lamp = lampAt(name);
    const spot = () => at(block.x + 0.5, y + 1, block.z + 0.5);
    if (lamp !== -1) {
      const [px, py] = spot();
      drawLamp(g, [px - 17, py - 1], engine.lit & (1 << lamp) ? 1 : 0, clock);
    }
    if (name === engine.door) {
      const [px, py] = spot();
      drawDoor(g, [px, py - 8], engine.lit === (1 << engine.lamps.length) - 1);
    }
    if (i === last) drawLamplighter(g, actor.x, actor.y, { clock, stride: actor.stride, face: actor.face });
  });
  if (actor?.ghost) {
    // Behind a wall, the flame still shows where you are.
    g.globalAlpha = 0.55;
    drawLamplighter(g, actor.x, actor.y, { clock, stride: actor.stride, face: actor.face });
    g.globalAlpha = 1;
  }
}

/** Centre of a top face on screen, for the current whole quarter turn. */
export function topPoint(engine, name, angle, y) {
  const { x, z, y: own } = engine.blocks.get(name);
  return projector(engine.size, angle)(x + 0.5, (y ?? own) + 1, z + 0.5);
}

/** The top drawn under a screen point, even when only part of it shows, or null. */
export function topAt(engine, px, py) {
  const angle = engine.turn * HALF_PI;
  for (const [name, [a, b]] of engine.keys) {
    const [x, y] = topPoint(engine, name, angle);
    if (Math.abs(px - x) / U + Math.abs(py - y) / (U / 2) > 1) continue;
    const owner = engine.halves.get(`${px < x ? "L" : "R"}${a},${b}`).owner;
    return owner && engine.isTop(owner) ? owner : null;
  }
  return null;
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);
const TIMES = Object.freeze({ turn: 0.42, walk: 0.19, ride: 0.5 });

/** Animates one engine. Actions snap when `calm`; `busy` is true while something moves. */
export function createScene(engine) {
  let motion = null;
  let angle = 0;
  let clock = 0;
  let face = 1;
  let warm = { key: "", map: new Map() };
  let near = new Set();

  function sync() {
    motion = null;
    angle = engine.turn * HALF_PI;
    near = new Set(engine.reach().keys());
  }

  function warmth(block) {
    if (warm.key !== `${engine.level.id}${engine.lit}`) {
      warm = { key: `${engine.level.id}${engine.lit}`, map: new Map() };
      engine.lamps.forEach((lamp, i) => {
        if (!(engine.lit & (1 << i))) return;
        const [x, y, z] = lamp.split(",").map(Number);
        for (const [name, b] of engine.blocks) {
          const glow = Math.max(0, 1 - Math.hypot(b.x - x, b.y - y, b.z - z) / 2.6);
          warm.map.set(name, Math.max(glow, warm.map.get(name) ?? 0));
        }
      });
    }
    return warm.map.get(`${block.x},${block.y},${block.z}`) ?? 0;
  }

  return {
    sync,
    get busy() { return motion !== null; },
    /** Run an engine action and set up its animation. */
    act(action, calm = false) {
      const from = engine.at;
      const wasY = engine.lifts.map((_, i) => liftLevel(i));
      const result = engine.act(action);
      if (!result.moved) return result;
      const { type } = result.events[0];
      if (type === "step") {
        const [ax] = topPoint(engine, from, angle);
        const [bx] = topPoint(engine, engine.at, angle);
        face = bx >= ax ? 1 : -1;
      }
      if (calm) sync();
      else motion = { type: { step: "walk" }[type] ?? type, age: 0, from, wasY, by: result.events[0].by };
      return result;
    },
    update(dt) {
      clock += dt;
      if (motion && (motion.age += dt) >= TIMES[motion.type]) sync();
    },
    draw(g) {
      const { w, h } = viewSize(engine.size);
      drawNight(g, w, h, clock);
      const t = motion ? ease(Math.min(1, motion.age / TIMES[motion.type])) : 1;
      const now = motion?.type === "turn" ? (engine.turn - motion.by * (1 - t)) * HALF_PI : engine.turn * HALF_PI;
      const liftY = engine.lifts.map((_, i) => (motion?.type === "ride" ? motion.wasY[i] + (liftLevel(i) - motion.wasY[i]) * t : liftLevel(i)));
      const own = engine.player;
      const [bx, by] = topPoint(engine, engine.at, now, own.lift === -1 ? own.y : liftY[own.lift]);
      const actor = { x: bx, y: by, over: [engine.at], stride: 0, face, ghost: !motion && engine.visible.get(engine.keys.get(engine.at).join()) !== engine.at };
      if (motion?.type === "walk") {
        const [ax, ay] = topPoint(engine, motion.from, now);
        Object.assign(actor, { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, over: [motion.from, engine.at], stride: t });
      }
      drawBuilding(g, engine, { angle: now, near: motion?.type === "turn" ? new Set() : near, warmth, actor, liftY, clock });
    }
  };

  function liftLevel(i) {
    const { low, high } = engine.lifts[i];
    return engine.raised & (1 << i) ? high : low;
  }
}
