import { HOT_RALLY, TABLE } from "./hockeyEngine.js";

/** A pub table after closing: plum felt, brass rails, two turned-wood strikers. */
const INK = Object.freeze({
  felt: "#3c1f4a", feltAlt: "#43254f", line: "#c79be0", brass: "#d9a441", brassDark: "#7a5317", brassLit: "#ffe2a0",
  wood: "#2a1420", bone: "#f6ead2", mint: "#5fe0b0", mintDark: "#1d7d63", coral: "#ff7f5c", coralDark: "#a63a22", hot: "#ffce4a"
});
const SIDES = [{ face: INK.mint, dark: INK.mintDark }, { face: INK.coral, dark: INK.coralDark }];

export const RAIL = 26;

function disc(g, x, y, r, fill) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
}

export function drawTable(g, { score, hot, clock, flash }) {
  const { w, h, goal } = TABLE;
  g.fillStyle = INK.wood;
  g.fillRect(-RAIL, -RAIL, w + RAIL * 2, h + RAIL * 2);
  g.fillStyle = INK.brassDark;
  g.fillRect(-9, -9, w + 18, h + 18);
  g.fillStyle = INK.brass;
  g.fillRect(-6, -6, w + 12, h + 12);
  g.fillStyle = INK.felt;
  g.fillRect(0, 0, w, h);
  // Diamond weave, big enough to read as pattern and quiet enough to sit under a fast puck.
  g.save();
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.fillStyle = INK.feltAlt;
  g.beginPath();
  for (let y = 0; y < h; y += 40) {
    for (let x = (y / 40) % 2 ? 0 : 30; x < w + 30; x += 60) {
      g.moveTo(x, y);
      g.lineTo(x + 30, y + 20);
      g.lineTo(x, y + 40);
      g.lineTo(x - 30, y + 20);
    }
  }
  g.fill();
  g.restore();
  g.strokeStyle = INK.line;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.lineTo(w, h / 2);
  g.stroke();
  g.beginPath();
  g.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
  g.stroke();
  for (const [side, y] of [[0, h], [1, 0]]) {
    g.strokeStyle = SIDES[side].face;
    g.lineWidth = 3;
    g.beginPath();
    g.arc(w / 2, y, goal * 0.62, side === 0 ? Math.PI : 0, side === 0 ? 0 : Math.PI);
    g.stroke();
    // Goal slot: a dark mouth with a lit lip in the defender's colour.
    const top = side === 0 ? h : -RAIL + 4;
    g.fillStyle = "#0b0610";
    g.fillRect(w / 2 - goal / 2, top, goal, RAIL - 4);
    g.fillStyle = flash > 0 && flash > Math.abs(Math.sin(clock * 20)) ? INK.bone : SIDES[side].face;
    g.fillRect(w / 2 - goal / 2, side === 0 ? h : -5, goal, 5);
  }
  // Score pegs along the rail, like a cribbage board: seven holes a side.
  for (const side of [0, 1]) {
    for (let i = 0; i < 7; i += 1) {
      const y = side === 0 ? h / 2 + 44 + i * 34 : h / 2 - 44 - i * 34;
      disc(g, -17, y, 6, "#0b0610");
      if (i < score[side]) disc(g, -17, y, 6, SIDES[side].face);
    }
  }
  if (hot) {
    g.strokeStyle = INK.hot;
    g.lineWidth = 4;
    g.globalAlpha = 0.6 + 0.3 * Math.sin(clock * 9);
    g.strokeRect(-3, -3, w + 6, h + 6);
    g.globalAlpha = 1;
  }
}

export function drawMallet(g, mallet, side) {
  const r = TABLE.mallet;
  const { face, dark } = SIDES[side];
  disc(g, mallet.x + 3, mallet.y + 6, r, "rgba(8, 2, 14, 0.5)");
  disc(g, mallet.x, mallet.y, r, dark);
  disc(g, mallet.x, mallet.y, r - 3, face);
  disc(g, mallet.x, mallet.y, r - 10, dark);
  disc(g, mallet.x - 1, mallet.y - 2, r - 13, face);
  disc(g, mallet.x - 5, mallet.y - 7, 4, INK.bone);
  // Side marks differ in shape as well as colour.
  g.strokeStyle = INK.wood;
  g.lineWidth = 3.5;
  g.beginPath();
  if (side === 0) g.arc(mallet.x, mallet.y, 6, 0, Math.PI * 2);
  else {
    g.moveTo(mallet.x - 6, mallet.y - 6);
    g.lineTo(mallet.x + 6, mallet.y + 6);
    g.moveTo(mallet.x + 6, mallet.y - 6);
    g.lineTo(mallet.x - 6, mallet.y + 6);
  }
  g.stroke();
}

export function drawPuck(g, puck, trail, rally) {
  const heat = Math.min(1, rally / HOT_RALLY);
  const hot = heat >= 1;
  trail.forEach((point, i) => {
    const t = (i + 1) / trail.length;
    g.globalAlpha = t * (hot ? 0.5 : 0.24);
    disc(g, point.x, point.y, TABLE.puck * (0.35 + 0.6 * t), hot ? (i % 2 ? INK.hot : INK.coral) : INK.brassLit);
  });
  g.globalAlpha = 1;
  disc(g, puck.x + 2, puck.y + 4, TABLE.puck, "rgba(8, 2, 14, 0.5)");
  disc(g, puck.x, puck.y, TABLE.puck, hot ? INK.coralDark : INK.brassDark);
  disc(g, puck.x, puck.y, TABLE.puck - 2.5, hot ? INK.hot : INK.bone);
  // The rim fills like a gauge as the rally grows.
  g.strokeStyle = INK.coral;
  g.lineWidth = 4;
  g.beginPath();
  g.arc(puck.x, puck.y, TABLE.puck - 5, -Math.PI / 2, -Math.PI / 2 + heat * Math.PI * 2);
  g.stroke();
}

export function drawSparks(g, sparks) {
  for (const spark of sparks) {
    g.globalAlpha = Math.max(0, spark.life / spark.max);
    g.fillStyle = spark.color;
    g.fillRect(spark.x - 2, spark.y - 2, 4, 4);
  }
  g.globalAlpha = 1;
}

export function burst(sparks, x, y, count, color, force = 160) {
  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = force * (0.4 + Math.random());
    const max = 0.2 + Math.random() * 0.3;
    sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: max, max, color });
  }
}

export const SIDE_COLORS = SIDES.map((side) => side.face);
export { INK as HOCKEY_INK };
