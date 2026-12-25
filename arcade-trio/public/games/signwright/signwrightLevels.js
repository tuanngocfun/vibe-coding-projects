const LEGEND = Object.freeze({
  t: "tinker", c: "crate", w: "wall", b: "bulb", p: "puddle", f: "fuse", k: "cat",
  T: "TINKER", C: "CRATE", W: "WALL", B: "BULB", P: "PUDDLE", F: "FUSE", K: "CAT",
  "1": "WALKS", "2": "ROLLS", "3": "BLOCKS", "4": "SHINES", "5": "SHORTS", "6": "SWAPS"
});

/** The night shift, in order. `note` is the only instruction a level gives. */
export const LEVELS = Object.freeze([
  {
    id: "first-shift", name: "First Shift", note: "Reach the bulb. Lit signs are true.",
    rows: ["T1....B4", "........", "wwwwwwww", ".t..c.b.", "wwwwwwww", "........", "C2....W3"]
  },
  {
    id: "loose-wire", name: "Loose Wire", note: "The bulb is not wired up. A verb has to follow its name.",
    rows: ["T1......", "........", "...B....", ".t...4..", "........", "......b.", "W3......"]
  },
  {
    id: "open-late", name: "Open Late", note: "Push a sign out of line and it stops being true.",
    rows: ["T1.w....", "...w....", ".t.w..b.", "...w....", ".W3w..B4", "...w...."]
  },
  {
    id: "stock-swap", name: "Stock Swap", note: "Step onto a thing that swaps and the two trade kinds, everywhere.",
    rows: ["T1.w..b.", "...w.k..", ".t.w....", "...wwwww", ".k......", "........", "K6.W3.B4"]
  },
  {
    id: "self-made", name: "Self-Made", note: "Nobody said the bulb has to do the shining.",
    rows: ["w........", "wT1......", "w........", "w.t.4....", "w........", "wwwwwwwww", "W3......."]
  },
  {
    id: "cat-nap", name: "Cat Nap", note: "Who walks is only a sign, too.",
    rows: ["w.....w...", "w.T1..w.k.", "w.....w...", "w.t.K.w.b.", "w.....w...", "wwwwwwwwww", "B4......W3"]
  },
  {
    id: "short-circuit", name: "Short Circuit", note: "A dead fuse is only a lump of brass. Wire it up to be useful.",
    rows: ["T1...wP5", ".....w..", ".t.f.p.b", ".....w..", ".F.2.www", ".....wB4", ".....wW3"]
  },
  {
    id: "crate-expectations", name: "Crate Expectations", note: "One verb can serve two names, across and down.",
    rows: ["T1...www", ".....w.b", ".t.C.c..", ".....w..", "..2..www", "........", "W3..C3B4"]
  },
  {
    id: "wet-floor", name: "Wet Floor", note: "Water shorts out with whatever touches it. Both are gone after.",
    rows: ["T1.ww.B4", "...ww...", ".t.ww.b.", "...ww...", ".c.pp...", "...ww...", "C2.ww.P5", "...ww.W3"]
  },
  {
    id: "closing-time", name: "Closing Time", note: "Everything you know, one last job.",
    rows: ["T1..p.www", "....p.wbw", ".t..p.www", "....p....", ".C.2p..W3", "..c.p....", "P5..p..B4"]
  }
].map((level) => Object.freeze({ legend: LEGEND, ...level })));
