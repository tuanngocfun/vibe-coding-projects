import { PIECES } from "./tetrisEngine.js";

/** Enamel tiles. Hue and symbol both identify a piece, so color is never the only cue. */
export const TILE = Object.freeze({
  I: { face: "#56cfd6", lit: "#b9f3f2", edge: "#1f7f88" },
  O: { face: "#f2c14b", lit: "#ffe9a6", edge: "#a17414" },
  T: { face: "#b98ad8", lit: "#e6cff6", edge: "#6d4490" },
  S: { face: "#77c26a", lit: "#c6eebc", edge: "#3a7a31" },
  Z: { face: "#ea5f57", lit: "#ffb9ae", edge: "#96281f" },
  J: { face: "#5b8fe0", lit: "#b7d3ff", edge: "#28508f" },
  L: { face: "#f08c3e", lit: "#ffcb9b", edge: "#9c4f12" }
});

function drawSymbol(ctx, type, cx, cy, r) {
  ctx.beginPath();
  if (type === "I") {
    ctx.rect(cx - r * 0.28, cy - r, r * 0.56, r * 2);
  } else if (type === "O") {
    ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
  } else if (type === "T") {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy + r * 0.8);
    ctx.lineTo(cx - r, cy + r * 0.8);
  } else if (type === "S") {
    ctx.rect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6);
  } else if (type === "Z") {
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r, cy);
    ctx.lineTo(cx, cy + r);
    ctx.lineTo(cx - r, cy);
  } else {
    // J and L mirror each other: a corner pointing left or right.
    const dir = type === "J" ? 1 : -1;
    ctx.moveTo(cx + dir * r * 0.8, cy - r);
    ctx.lineTo(cx + dir * r * 0.8, cy + r * 0.8);
    ctx.lineTo(cx - dir * r, cy + r * 0.8);
  }
  ctx.closePath();
  ctx.fill();
}

export function drawBlock(ctx, px, py, size, type, { alpha = 1, symbols = false, lit = 0 } = {}) {
  const tile = TILE[type] || TILE.I;
  const gap = Math.max(0.5, size * 0.03);
  const x = px + gap;
  const y = py + gap;
  const s = size - gap * 2;
  const bevel = Math.max(1.5, s * 0.12);

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = tile.edge;
  ctx.fillRect(x, y, s, s);
  ctx.fillStyle = tile.lit;
  ctx.fillRect(x, y, s, bevel);
  ctx.fillRect(x, y, bevel, s - bevel);
  ctx.fillStyle = tile.face;
  ctx.fillRect(x + bevel, y + bevel, s - bevel * 2, s - bevel * 2);
  // Kiln-glaze highlight, top left like every light in the room.
  ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
  ctx.fillRect(x + bevel * 1.7, y + bevel * 1.7, s * 0.24, Math.max(1, bevel * 0.7));
  if (symbols) {
    ctx.fillStyle = "rgba(20, 12, 6, 0.72)";
    drawSymbol(ctx, type, x + s / 2, y + s / 2, s * 0.24);
  }
  if (lit > 0) {
    ctx.fillStyle = `rgba(255, 255, 255, ${lit})`;
    ctx.fillRect(x, y, s, s);
  }
  ctx.restore();
}

export function drawGhostBlock(ctx, px, py, size, type) {
  const tile = TILE[type] || TILE.I;
  const inset = Math.max(1.5, size * 0.08);
  ctx.save();
  ctx.fillStyle = tile.face;
  ctx.globalAlpha = 0.13;
  ctx.fillRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = tile.face;
  ctx.lineWidth = Math.max(1.2, size * 0.055);
  ctx.strokeRect(px + inset, py + inset, size - inset * 2, size - inset * 2);
  ctx.restore();
}

function getPieceTightBounds(type) {
  const matrix = PIECES[type].rotations[0];
  let minR = matrix.length;
  let maxR = -1;
  let minC = matrix[0].length;
  let maxC = -1;
  matrix.forEach((row, r) => row.forEach((filled, c) => {
    if (!filled) return;
    minR = Math.min(minR, r);
    maxR = Math.max(maxR, r);
    minC = Math.min(minC, c);
    maxC = Math.max(maxC, c);
  }));
  return { matrix, minR, minC, rows: maxR - minR + 1, cols: maxC - minC + 1 };
}

export function drawMiniPiece(ctx, type, boxX, boxY, boxW, boxH, options) {
  if (!type || !PIECES[type]) return;
  const { matrix, minR, minC, rows, cols } = getPieceTightBounds(type);
  const cell = Math.floor(Math.min((boxW - 10) / 4, (boxH - 8) / 2.6, 22));
  const startX = boxX + (boxW - cols * cell) / 2;
  const startY = boxY + (boxH - rows * cell) / 2;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (matrix[minR + r][minC + c]) {
        drawBlock(ctx, startX + c * cell, startY + r * cell, cell, type, options);
      }
    }
  }
}

/** Well interior. `level` warms the back wall slowly, so progress is felt as light. */
export function drawWell(ctx, w, h, cell, level) {
  const hue = (172 + (level - 1) * 26) % 360;
  ctx.fillStyle = "#081110";
  ctx.fillRect(0, 0, w, h);
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, `hsla(${hue}, 45%, 34%, 0.34)`);
  wash.addColorStop(0.7, `hsla(${hue}, 45%, 18%, 0.12)`);
  wash.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(220, 236, 226, 0.07)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = cell; x < w - 1; x += cell) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, h);
  }
  for (let y = cell; y < h - 1; y += cell) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(w, Math.round(y) + 0.5);
  }
  ctx.stroke();
}
