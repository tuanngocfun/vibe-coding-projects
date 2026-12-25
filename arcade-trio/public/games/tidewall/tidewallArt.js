import { JUMP_TIME, LANE_WIDTH } from "./tidewallEngine.js";

/** Storm at dusk in five printed inks: ink navy, sea green, bone, rust and lamp yellow. */
export const INK = Object.freeze({
  night: "#101d33", dusk: "#26476b", glow: "#d9775a", sea: "#1b5160", foam: "#e9efe2",
  stone: "#8f8c80", stoneAlt: "#7f7d74", stoneSide: "#4b4d50", joint: "#5d5d5a",
  coat: "#f2b632", coatDark: "#c4861d", boot: "#1a2233", rust: "#c4472b", rustDark: "#7d2a1c",
  rope: "#d9c79a", wood: "#a5713f", woodDark: "#6b4425", glass: "#6fd3b8", bone: "#efe6cf"
});

const HALF = LANE_WIDTH * 1.62;
const NEAR = 0.6;
const FAR = 95;
const CAMERA_BACK = 6.4;
const CAMERA_UP = 4.1;

/**
 * Turns distance along the wall into a place in the world. Straight runs meet at
 * right angles, so a list of corner points is all the geometry there is.
 */
export function createCourse() {
  let legs = [{ s: 0, x: 0, z: 0, h: 0 }];
  return {
    reset() { legs = [{ s: 0, x: 0, z: 0, h: 0 }]; },
    sync(corners) {
      for (const corner of corners) {
        const tail = legs[legs.length - 1];
        if (corner.s <= tail.s) continue;
        const length = corner.s - tail.s;
        legs.push({ s: corner.s, x: tail.x + Math.sin(tail.h) * length, z: tail.z + Math.cos(tail.h) * length, h: tail.h + corner.dir * Math.PI / 2 });
      }
      if (legs.length > 12) legs.splice(0, legs.length - 12);
    },
    leg(s) {
      let found = legs[0];
      for (const leg of legs) if (leg.s <= s) found = leg;
      return found;
    },
    at(s, side = 0) {
      const leg = this.leg(s);
      const along = s - leg.s;
      const sin = Math.sin(leg.h);
      const cos = Math.cos(leg.h);
      return { x: leg.x + sin * along + cos * side, z: leg.z + cos * along - sin * side, h: leg.h };
    }
  };
}

export function createCamera(w, h) {
  const view = { x: 0, z: 0, h: 0, w, h2: h, focal: Math.min(w * 1.05, h * 0.82), horizon: h * 0.33 };
  return {
    view,
    follow(course, s, lateral, dt, snap = false) {
      const target = course.at(s, lateral * 0.55);
      const gap = target.h - view.h;
      view.h = snap ? target.h : view.h + gap * Math.min(1, dt * 9);
      view.x = target.x - Math.sin(view.h) * CAMERA_BACK;
      view.z = target.z - Math.cos(view.h) * CAMERA_BACK;
    },
    /** Returns [x, y, scale], or null behind the lens. */
    project(x, y, z) {
      const dx = x - view.x;
      const dz = z - view.z;
      const depth = dx * Math.sin(view.h) + dz * Math.cos(view.h);
      if (depth < NEAR) return null;
      const side = dx * Math.cos(view.h) - dz * Math.sin(view.h);
      const k = view.focal / depth;
      return [view.w / 2 + side * k, view.horizon + (CAMERA_UP - y) * k, k];
    }
  };
}

function quad(g, points, fill) {
  if (points.some((point) => !point)) return;
  g.beginPath();
  g.moveTo(points[0][0], points[0][1]);
  for (const [x, y] of points.slice(1)) g.lineTo(x, y);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

export function drawSky(g, w, h, horizon, heading, clock, calm) {
  g.fillStyle = INK.night;
  g.fillRect(0, 0, w, horizon);
  // Flat printed bands instead of a gradient.
  const bands = [["#17294a", 0.34], [INK.dusk, 0.6], ["#5b5a78", 0.8], [INK.glow, 0.92]];
  for (const [color, top] of bands) {
    g.fillStyle = color;
    g.fillRect(0, horizon * top, w, horizon * (1 - top) + 1);
  }
  const drift = -(heading / (Math.PI / 2)) * w * 0.9;
  const wrap = (x, span) => ((x % span) + span) % span;
  g.fillStyle = INK.bone;
  g.beginPath();
  g.arc(wrap(w * 0.72 + drift * 0.6, w * 2) - w * 0.4, horizon * 0.36, h * 0.034, 0, Math.PI * 2);
  g.fill();
  // Storm clouds: scalloped slabs cut from one shape.
  g.fillStyle = "#0b1526";
  for (let i = 0; i < 6; i += 1) {
    const x = wrap(i * w * 0.42 + drift + (calm ? 0 : clock * 5), w * 2.5) - w * 0.7;
    const y = horizon * (0.13 + (i % 3) * 0.15);
    const size = w * (0.16 + (i % 2) * 0.07);
    g.beginPath();
    for (let k = 0; k < 4; k += 1) {
      const cx = x + k * size * 0.42;
      const cy = y - (k % 2) * size * 0.05;
      g.moveTo(cx + size * 0.33, cy);
      g.ellipse(cx, cy, size * 0.33, size * 0.09, 0, 0, Math.PI * 2);
    }
    g.fill();
  }
  // The lighthouse you are running to.
  const lx = wrap(w * 0.5 + drift, w * 4);
  const base = horizon + 2;
  g.fillStyle = "#0d1626";
  g.fillRect(lx - 4, base - 46, 8, 46);
  g.fillRect(lx - 7, base - 50, 14, 5);
  g.fillStyle = INK.coat;
  g.fillRect(lx - 3, base - 57, 6, 7);
  if (!calm) {
    const sweep = Math.sin(clock * 0.9);
    g.globalAlpha = 0.16;
    g.beginPath();
    g.moveTo(lx, base - 54);
    g.lineTo(lx + sweep * w, base - 54 - h * 0.05);
    g.lineTo(lx + sweep * w, base - 54 + h * 0.03);
    g.closePath();
    g.fill();
    g.globalAlpha = 1;
  }
}

export function drawSea(g, w, h, horizon, clock) {
  g.fillStyle = INK.sea;
  g.fillRect(0, horizon, w, h - horizon);
  g.strokeStyle = "#3b7f86";
  for (let i = 0; i < 15; i += 1) {
    const t = ((i / 15 + clock * 0.05) % 1) ** 2.3;
    const y = horizon + 3 + t * (h - horizon);
    g.lineWidth = 1 + t * 5;
    g.globalAlpha = 0.25 + t * 0.4;
    g.beginPath();
    for (let x = -20; x <= w + 20; x += 20) {
      const dy = Math.sin(x * 0.02 * (1.6 - t) + i * 2 + clock * 1.6) * (1.5 + t * 9);
      if (x < 0) g.moveTo(x, y + dy);
      else g.lineTo(x, y + dy);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}

/** One course of stone, with lane joints and a drop to the sea on both sides. */
function drawSlab(g, camera, course, s, length, gaps) {
  const sides = [-HALF, -LANE_WIDTH / 2, LANE_WIDTH / 2, HALF];
  // Both ends use this leg, so the last slab before a corner stays straight.
  const leg = course.leg(s + length / 2);
  const place = (at, side, y) => {
    const along = at - leg.s;
    return camera.project(leg.x + Math.sin(leg.h) * along + Math.cos(leg.h) * side, y, leg.z + Math.cos(leg.h) * along - Math.sin(leg.h) * side);
  };
  const odd = Math.round(s / length) % 2 !== 0;
  for (const side of [-HALF, HALF]) {
    quad(g, [place(s, side, 0), place(s + length, side, 0), place(s + length, side, -4.4), place(s, side, -4.4)], INK.stoneSide);
  }
  for (let lane = 0; lane < 3; lane += 1) {
    if (gaps.has(lane - 1)) continue;
    const inset = lane === 1 ? 0.05 : 0;
    quad(g, [
      place(s, sides[lane] + inset, 0), place(s + length * 0.97, sides[lane] + inset, 0),
      place(s + length * 0.97, sides[lane + 1] - inset, 0), place(s, sides[lane + 1] - inset, 0)
    ], (lane + (odd ? 1 : 0)) % 2 ? INK.stone : INK.stoneAlt);
  }
  // A parapet lip gives the edge a bright line to steer by.
  for (const side of [-HALF, HALF]) {
    const inner = side - Math.sign(side) * 0.28;
    quad(g, [place(s, side, 0.32), place(s + length, side, 0.32), place(s + length, inner, 0.32), place(s, inner, 0.32)], INK.bone);
    quad(g, [place(s, inner, 0.32), place(s + length, inner, 0.32), place(s + length, inner, 0), place(s, inner, 0)], INK.joint);
  }
}

function sprite(g, point, draw) {
  if (!point) return;
  g.save();
  g.translate(point[0], point[1]);
  g.scale(point[2], point[2]);
  draw(g);
  g.restore();
}

const DRAW = {
  crate(g) {
    g.fillStyle = INK.woodDark;
    g.fillRect(-0.92, -1.02, 1.84, 1.02);
    g.fillStyle = INK.wood;
    for (const y of [-0.98, -0.64, -0.3]) g.fillRect(-0.88, y, 1.76, 0.27);
    g.fillStyle = INK.rust;
    g.fillRect(-0.88, -0.98, 0.2, 0.95);
    g.fillRect(0.68, -0.98, 0.2, 0.95);
    // Up chevron: jump this.
    g.strokeStyle = INK.bone;
    g.lineWidth = 0.13;
    g.beginPath();
    g.moveTo(-0.3, -0.36);
    g.lineTo(0, -0.66);
    g.lineTo(0.3, -0.36);
    g.stroke();
  },
  net(g) {
    g.fillStyle = INK.woodDark;
    g.fillRect(-1, -3, 0.17, 3);
    g.fillRect(0.83, -3, 0.17, 3);
    g.fillStyle = "rgba(217, 199, 154, 0.35)";
    g.fillRect(-0.86, -2.8, 1.72, 1.72);
    g.strokeStyle = INK.rope;
    g.lineWidth = 0.07;
    g.beginPath();
    for (let i = 0; i <= 6; i += 1) {
      const x = -0.84 + i * 0.28;
      g.moveTo(x, -2.8);
      g.lineTo(x + (i % 2 ? 0.1 : -0.1), -1.05);
      g.moveTo(-0.84, -2.8 + i * 0.29);
      g.lineTo(0.84, -2.8 + i * 0.29);
    }
    g.stroke();
    g.fillStyle = INK.rust;
    g.fillRect(-0.9, -1.16, 1.8, 0.16);
    g.strokeStyle = INK.bone;
    g.lineWidth = 0.14;
    g.beginPath();
    g.moveTo(-0.3, -2.1);
    g.lineTo(0, -1.8);
    g.lineTo(0.3, -2.1);
    g.stroke();
  },
  winch(g) {
    g.fillStyle = "#23303f";
    g.fillRect(-0.95, -2.7, 0.32, 2.7);
    g.fillRect(0.63, -2.7, 0.32, 2.7);
    g.fillStyle = INK.rustDark;
    g.beginPath();
    g.ellipse(0, -1.4, 0.92, 1.05, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.rust;
    g.beginPath();
    g.ellipse(0, -1.4, 0.72, 0.84, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = INK.bone;
    g.lineWidth = 0.17;
    g.beginPath();
    g.moveTo(-0.3, -1.7);
    g.lineTo(0.3, -1.1);
    g.moveTo(0.3, -1.7);
    g.lineTo(-0.3, -1.1);
    g.stroke();
  },
  float(g) {
    g.fillStyle = "#184f4f";
    g.beginPath();
    g.arc(0, -0.72, 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.glass;
    g.beginPath();
    g.arc(0, -0.72, 0.32, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.foam;
    g.beginPath();
    g.arc(-0.1, -0.84, 0.09, 0, Math.PI * 2);
    g.fill();
  },
  buoy(g) {
    g.lineWidth = 0.3;
    for (let i = 0; i < 6; i += 1) {
      g.strokeStyle = i % 2 ? INK.bone : INK.rust;
      g.beginPath();
      g.arc(0, -0.95, 0.52, (i * Math.PI) / 3, ((i + 1) * Math.PI) / 3);
      g.stroke();
    }
  },
  whistle(g) {
    g.fillStyle = INK.coat;
    g.beginPath();
    g.arc(-0.12, -0.8, 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-0.12, -1.2, 0.85, 0.34);
    g.fillStyle = INK.boot;
    g.beginPath();
    g.arc(-0.12, -0.8, 0.14, 0, Math.PI * 2);
    g.fill();
  }
};

/** Marin, the keeper: yellow oilskin, sou'wester and a lamp that swings with each stride. */
export function drawKeeper(g, point, engine, clock) {
  sprite(g, point, () => {
    const sliding = engine.slideTimer > 0;
    const airborne = engine.jumpTimer > 0;
    const stride = airborne ? 0.7 : Math.sin(engine.s * 1.15);
    g.fillStyle = "rgba(10, 18, 30, 0.42)";
    g.beginPath();
    g.ellipse(0, engine.y, 0.62, 0.17, 0, 0, Math.PI * 2);
    g.fill();
    if (engine.graceTimer > 0 && Math.floor(clock * 14) % 2) g.globalAlpha = 0.45;
    const lean = Math.max(-0.22, Math.min(0.22, (engine.lane * LANE_WIDTH - engine.x) * 0.14));
    g.rotate(lean);
    if (sliding) {
      g.translate(0, 0.12);
      g.scale(1.18, 0.5);
    } else {
      g.translate(0, -Math.abs(stride) * 0.08);
      const t = 1 - engine.jumpTimer / JUMP_TIME;
      if (airborne) g.scale(1 - 0.1 * Math.sin(t * Math.PI), 1 + 0.1 * Math.sin(t * Math.PI));
    }
    // Boots
    g.fillStyle = INK.boot;
    g.fillRect(-0.36, -0.62 + Math.max(0, stride) * -0.28, 0.27, 0.62);
    g.fillRect(0.09, -0.62 + Math.max(0, -stride) * -0.28, 0.27, 0.62);
    // Coat: a flared bell, split at the back.
    g.fillStyle = INK.coat;
    g.beginPath();
    g.moveTo(-0.34, -1.72);
    g.lineTo(0.34, -1.72);
    g.lineTo(0.62, -0.44);
    g.lineTo(0.06, -0.52);
    g.lineTo(0, -0.8);
    g.lineTo(-0.06, -0.52);
    g.lineTo(-0.62, -0.44);
    g.closePath();
    g.fill();
    g.fillStyle = INK.coatDark;
    g.beginPath();
    g.moveTo(0.1, -1.72);
    g.lineTo(0.34, -1.72);
    g.lineTo(0.62, -0.44);
    g.lineTo(0.3, -0.49);
    g.closePath();
    g.fill();
    // Arms, the right one carrying the lamp.
    g.strokeStyle = INK.coat;
    g.lineWidth = 0.21;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-0.34, -1.5);
    g.lineTo(-0.62, -1.12 + stride * 0.24);
    g.moveTo(0.34, -1.5);
    g.lineTo(0.66, -1.14 - stride * 0.24);
    g.stroke();
    const lampY = -0.92 - stride * 0.24;
    g.fillStyle = "rgba(255, 214, 110, 0.25)";
    g.beginPath();
    g.arc(0.72, lampY, 0.46, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.boot;
    g.fillRect(0.58, lampY - 0.2, 0.28, 0.4);
    g.fillStyle = "#ffe08a";
    g.fillRect(0.63, lampY - 0.13, 0.18, 0.26);
    // Hat, wide at the back.
    g.fillStyle = INK.coatDark;
    g.beginPath();
    g.ellipse(0, -1.8, 0.5, 0.2, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.coat;
    g.beginPath();
    g.arc(0, -1.88, 0.33, Math.PI, 0);
    g.fill();
    g.fillStyle = INK.rust;
    g.fillRect(-0.33, -1.93, 0.66, 0.1);
    if (engine.shield) {
      g.globalAlpha = 1;
      g.lineWidth = 0.13;
      for (let i = 0; i < 8; i += 1) {
        g.strokeStyle = i % 2 ? INK.bone : INK.rust;
        g.beginPath();
        g.ellipse(0, -1, 0.78, 0.24, 0, (i * Math.PI) / 4, ((i + 1) * Math.PI) / 4);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  });
}

function drawCornerSign(g, camera, course, corner) {
  const leg = course.leg(corner.s - 0.01);
  const along = corner.s - leg.s + HALF + 0.4;
  const place = (side, y) => camera.project(leg.x + Math.sin(leg.h) * along + Math.cos(leg.h) * side, y, leg.z + Math.cos(leg.h) * along - Math.sin(leg.h) * side);
  quad(g, [place(-HALF, 0), place(HALF, 0), place(HALF, 2.5), place(-HALF, 2.5)], corner.ready ? INK.coat : INK.rust);
  for (const offset of [-1.7, 0, 1.7]) {
    const tip = offset + corner.dir * 0.55;
    const tail = offset - corner.dir * 0.35;
    quad(g, [place(tail, 2.1), place(tail + corner.dir * 0.4, 2.1), place(tip, 1.25), place(tail + corner.dir * 0.4, 0.4), place(tail, 0.4), place(tip - corner.dir * 0.4, 1.25)], INK.bone);
  }
}

export function drawWall(g, engine, course, camera, clock, { keeper = true } = {}) {
  const length = 4;
  const first = Math.floor((engine.s - CAMERA_BACK) / length) * length;
  const pieces = [];
  const depthAt = (s, side = 0) => {
    const { x, z } = course.at(s, side);
    return (x - camera.view.x) * Math.sin(camera.view.h) + (z - camera.view.z) * Math.cos(camera.view.h);
  };
  const gapRows = new Map();
  for (const item of engine.items) {
    if (item.type !== "gap") continue;
    if (!gapRows.has(item.s)) gapRows.set(item.s, new Set());
    gapRows.get(item.s).add(item.lane);
  }
  for (let s = first; s < engine.s + FAR; s += length) {
    const gaps = new Set();
    for (const [at, lanes] of gapRows) if (Math.abs(at - (s + length / 2)) < length / 2 + 0.01) for (const lane of lanes) gaps.add(lane);
    pieces.push({ depth: depthAt(s + length / 2) + 1.5, draw: () => drawSlab(g, camera, course, s, length, gaps) });
  }
  for (const corner of engine.corners) {
    if (corner.taken || corner.s > engine.s + FAR) continue;
    pieces.push({ depth: depthAt(corner.s - 0.01) + HALF, draw: () => drawCornerSign(g, camera, course, corner) });
  }
  for (const item of engine.items) {
    if (item.done && item.pickup) continue;
    if (item.type === "gap" || item.s > engine.s + FAR || item.s < engine.s - 5) continue;
    const { x, z } = course.at(item.s, item.lane * LANE_WIDTH);
    const bob = item.pickup ? 0.12 * Math.sin(clock * 4 + item.s) : 0;
    pieces.push({ depth: depthAt(item.s) - 0.2, draw: () => sprite(g, camera.project(x, (item.height ?? 0) + bob, z), DRAW[item.type]) });
  }
  if (keeper) {
    const { x, z } = course.at(engine.s, engine.x);
    pieces.push({ depth: depthAt(engine.s) - 0.4, draw: () => drawKeeper(g, camera.project(x, engine.y, z), engine, clock) });
  }
  pieces.sort((a, b) => b.depth - a.depth);
  for (const piece of pieces) piece.draw();
}

/** The chasing tide: a comb of foam that climbs the bottom of the screen as it gains. */
export function drawTide(g, w, h, tide, clock) {
  const rise = h * (0.03 + 0.27 * Math.min(1, tide));
  for (const [color, lift, speed] of [["#123c4a", 26, 1.1], [INK.sea, 10, 1.7], [INK.foam, 0, 2.4]]) {
    const top = h - rise - lift * (0.4 + tide);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w; x += w / 14) {
      const curl = Math.sin(x * 0.03 + clock * speed * 2) * 7 + Math.abs(Math.sin(x * 0.021 - clock * speed)) * -16;
      g.quadraticCurveTo(x - w / 28, top + curl - 12, x, top + curl);
    }
    g.lineTo(w, h);
    g.closePath();
    g.fill();
    if (color === INK.foam) {
      g.fillStyle = INK.sea;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w; x += w / 14) g.lineTo(x, top + 15 + Math.sin(x * 0.03 + clock * speed * 2) * 7);
      g.lineTo(w, h);
      g.closePath();
      g.fill();
    }
  }
}
