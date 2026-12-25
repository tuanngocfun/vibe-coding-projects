/** A sign shop at night: pegboard floor, enamel tiles, bent glass tube. Drawn in 64-unit cells. */
export const CELL = 64;
const INK = Object.freeze({
  floor: "#231a1d", floorAlt: "#291f22", peg: "#171013", tile: "#0e1418", edge: "#4b4148",
  off: "#8a8084", bone: "#f4e8d3", brick: "#7c4a4d", brickLit: "#94595a", mortar: "#3b2529"
});

/** Each thing owns a tube colour, shared by its sign and its object. */
export const TUBE = Object.freeze({
  tinker: "#ff9d5c", crate: "#e0b96a", wall: "#e88a92", bulb: "#fff07a", puddle: "#6cc8ff", fuse: "#ff6a5e", cat: "#c8a2ff",
  verb: "#7df0c4"
});

function glow(g, color, amount, draw) {
  if (amount > 0) {
    g.save();
    g.shadowColor = color;
    g.shadowBlur = 16 * amount;
    draw();
    g.restore();
  }
  draw();
}

export function drawFloor(g, w, h) {
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      g.fillStyle = (x + y) % 2 ? INK.floor : INK.floorAlt;
      g.fillRect(x * CELL, y * CELL, CELL, CELL);
      g.fillStyle = INK.peg;
      g.beginPath();
      g.arc(x * CELL, y * CELL, 4, 0, Math.PI * 2);
      g.fill();
    }
  }
}

function drawSign(g, name, isVerb, lit, clock, calm) {
  const color = isVerb ? TUBE.verb : TUBE[name];
  const flicker = calm ? 1 : 0.86 + 0.14 * Math.sin(clock * 3 + name.length);
  g.fillStyle = INK.peg;
  g.fillRect(4, 8, 56, 52);
  g.fillStyle = lit ? "#18222a" : INK.tile;
  g.fillRect(3, 4, 58, 52);
  g.lineWidth = 3;
  g.strokeStyle = lit ? color : INK.edge;
  // Names have square corners; verbs have cut corners, so shape tells them apart too.
  const outline = () => {
    g.beginPath();
    if (isVerb) {
      g.moveTo(17, 8);
      g.lineTo(47, 8);
      g.lineTo(57, 18);
      g.lineTo(57, 42);
      g.lineTo(47, 52);
      g.lineTo(17, 52);
      g.lineTo(7, 42);
      g.lineTo(7, 18);
      g.closePath();
    } else g.rect(7, 8, 50, 44);
    g.stroke();
  };
  glow(g, color, lit ? flicker : 0, outline);
  g.font = '700 17px "Barlow Semi Condensed", sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = lit ? color : INK.off;
  glow(g, color, lit ? flicker * 0.7 : 0, () => g.fillText(name.toUpperCase(), 32, 31, isVerb ? 41 : 43));
}

const OBJECT = {
  wall(g) {
    g.fillStyle = INK.mortar;
    g.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 4; row += 1) {
      for (let i = -1; i < 3; i += 1) {
        const x = i * 32 + (row % 2 ? 16 : 0);
        const left = Math.max(1, x + 1);
        const right = Math.min(63, x + 31);
        if (right <= left) continue;
        g.fillStyle = (i + row) % 3 ? INK.brick : INK.brickLit;
        g.fillRect(left, row * 16 + 1, right - left, 14);
      }
    }
  },
  crate(g) {
    g.fillStyle = "#5d4322";
    g.fillRect(7, 9, 50, 50);
    g.fillStyle = "#b98a45";
    g.fillRect(10, 12, 44, 44);
    g.strokeStyle = "#5d4322";
    g.lineWidth = 4;
    g.strokeRect(17, 19, 30, 30);
    g.beginPath();
    g.moveTo(18, 48);
    g.lineTo(46, 20);
    g.stroke();
  },
  bulb(g, clock) {
    g.fillStyle = "rgba(255, 240, 122, 0.16)";
    g.beginPath();
    g.arc(32, 27, 28 + Math.sin(clock * 2.4) * 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = TUBE.bulb;
    g.beginPath();
    g.arc(32, 26, 17, 0, Math.PI * 2);
    g.fill();
    g.fillRect(25, 38, 14, 8);
    g.strokeStyle = "#b0781c";
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(25, 40);
    g.lineTo(27, 26);
    g.lineTo(32, 32);
    g.lineTo(37, 26);
    g.lineTo(39, 40);
    g.stroke();
    g.fillStyle = "#8f97a0";
    g.fillRect(24, 45, 16, 11);
    g.fillStyle = "#4e565e";
    g.fillRect(24, 49, 16, 2);
  },
  puddle(g, clock) {
    g.fillStyle = "#1f5b86";
    g.beginPath();
    g.ellipse(32, 34, 29, 24, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2f7db3";
    g.beginPath();
    g.ellipse(30, 32, 22, 17, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = TUBE.puddle;
    g.lineWidth = 3;
    g.beginPath();
    for (const [y, phase] of [[26, 0], [37, 2]]) {
      g.moveTo(17, y);
      for (let x = 17; x <= 45; x += 4) g.lineTo(x, y + Math.sin(x * 0.3 + clock * 2 + phase) * 2.4);
    }
    g.stroke();
  },
  fuse(g) {
    g.save();
    g.translate(32, 33);
    g.rotate(-0.5);
    g.fillStyle = "rgba(255, 210, 190, 0.3)";
    g.fillRect(-16, -10, 32, 20);
    g.strokeStyle = TUBE.fuse;
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(-15, 0);
    for (let i = 0; i <= 6; i += 1) g.lineTo(-12 + i * 4, i % 2 ? -6 : 6);
    g.lineTo(15, 0);
    g.stroke();
    g.fillStyle = "#c9a35a";
    g.fillRect(-26, -13, 11, 26);
    g.fillRect(15, -13, 11, 26);
    g.restore();
  },
  cat(g, clock) {
    g.strokeStyle = "#6f5a92";
    g.lineWidth = 6;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(46, 50);
    g.quadraticCurveTo(62, 44, 54 + Math.sin(clock * 1.7) * 3, 28);
    g.stroke();
    g.fillStyle = "#6f5a92";
    g.beginPath();
    g.ellipse(31, 46, 18, 13, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(14, 12);
    g.lineTo(24, 19);
    g.lineTo(37, 19);
    g.lineTo(47, 12);
    g.lineTo(46, 32);
    g.quadraticCurveTo(31, 47, 15, 32);
    g.closePath();
    g.fill();
    g.fillStyle = "#e6ff8a";
    g.beginPath();
    g.ellipse(24, 28, 4, 5, 0, 0, Math.PI * 2);
    g.ellipse(38, 28, 4, 5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = INK.tile;
    g.fillRect(23, 24, 2, 8);
    g.fillRect(37, 24, 2, 8);
  },
  /** The tinker: leather apron, brass welding goggles, tool belt. */
  tinker(g, clock) {
    const bob = Math.sin(clock * 3) * 1;
    g.fillStyle = "rgba(0, 0, 0, 0.35)";
    g.beginPath();
    g.ellipse(32, 58, 17, 5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#2b3440";
    g.fillRect(21, 46, 9, 12);
    g.fillRect(34, 46, 9, 12);
    g.fillStyle = "#3f6f86";
    g.fillRect(15, 29 + bob, 34, 20);
    g.fillStyle = "#c56a35";
    g.fillRect(21, 31 + bob, 22, 19);
    g.fillStyle = INK.bone;
    g.fillRect(25, 39 + bob, 14, 3);
    g.fillStyle = "#e2b08c";
    g.beginPath();
    g.arc(32, 20 + bob, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#4a2a22";
    g.beginPath();
    g.arc(32, 17 + bob, 14.5, Math.PI, 0);
    g.fill();
    g.fillStyle = "#4a2a22";
    g.fillRect(16, 17 + bob, 32, 4);
    for (const x of [25, 39]) {
      g.fillStyle = "#d9a441";
      g.beginPath();
      g.arc(x, 20 + bob, 7, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1c2a33";
      g.beginPath();
      g.arc(x, 20 + bob, 4.6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#9fe6ff";
      g.fillRect(x - 3, 16.5 + bob, 3, 3);
    }
  }
};

/** Flat things lie under standing ones; signs stay readable on top. */
export function layer(piece) {
  if (piece.sign) return 3;
  return { puddle: 0, wall: 1, tinker: 4 }[piece.name] ?? 2;
}

export function drawPiece(g, piece, x, y, { lit = false, walks = false, clock = 0, calm = false, verb = false } = {}) {
  g.save();
  g.translate(x * CELL, y * CELL);
  if (piece.sign) drawSign(g, piece.name, verb, lit, clock, calm);
  else {
    OBJECT[piece.name](g, calm ? 0 : clock);
    if (walks && piece.name !== "tinker") {
      // Whatever you control wears a small arrow, since it may not look like you.
      g.fillStyle = TUBE.tinker;
      g.beginPath();
      g.moveTo(24, 0);
      g.lineTo(40, 0);
      g.lineTo(32, 9);
      g.fill();
    }
  }
  g.restore();
}
