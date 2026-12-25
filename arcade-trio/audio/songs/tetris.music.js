// Stacking Up | Clockwork mallets over a walking bass. Drums and a counter-line join as the stack climbs.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Am7 Am7 Fmaj7 Fmaj7 Dm9 Dm9 E7b9 E7>";
const room = (p) => p.roomsize(1.6);

const bass = chord(changes).rootNotes(2).struct("x ~ x x ~ x x ~").sound("bass").gain(0.28).lpf(950);
const mallets = note(`<[a4 e4 c5 e4 b4 e4 c5 e5] [a4 e4 c5 e4 d5 c5 b4 g4] [a4 f4 c5 f4 e5 c5 a4 f4] [g4 f4 c5 a4 e5 d5 c5 a4]
  [f4 d4 a4 d5 e5 d5 a4 f4] [e5 d5 a4 f4 g4 a4 f4 d4] [g#4 e4 b4 e4 d5 b4 g#4 e4] [f5 d5 b4 g#4 e4 g#4 b4 d5]>`)
  .sound("marimba").accent("1 .6 .8 .6").gain(0.4).room(0.14).pan(0.4);
const pulse = sound("kickSoft ~ ~ ~ kickSoft ~ ~ ~").gain(0.38);
const tick = sound("rimclick*4").accent(".5 1 .5 .8").gain(0.16).pan(0.64);
const pad = chord(changes).voicing().sound("warmPad").gain(0.13).room(0.3).lpf(1700);

const kick = sound("bd ~ ~ bd bd ~ ~ ~").gain(0.4);
const snare = sound("~ ~ sd ~ ~ ~ sd [~ sd?0.3]").gain(0.38).room(0.1);
const hats = sound("hh*16").accent("1 .4 .7 .4").gain(0.17).pan(0.6);
const answer = note(`<[~ ~ e5 ~ ~ a5 g5 ~] [e5 ~ ~ ~ c5 d5 e5 ~] [~ ~ f5 ~ ~ a5 c6 ~] [a5 ~ g5 f5 ~ e5 ~ ~]
  [~ ~ d5 ~ ~ f5 a5 ~] [f5 ~ e5 d5 ~ a4 ~ ~] [~ ~ e5 ~ ~ g#5 b5 ~] [d6 ~ b5 ~ g#5 ~ e5 ~]>`)
  .sound("pluck").gain(0.2).room(0.22).pan(0.66).delay(0.18, 0.242, 0.3);

export default song({ title: "Stacking Up", bpm: 124, bars: 16, seed: 4, each: room, master: { gain: 0.6, limiter: "none" } },
  { bass, mallets, pulse, tick, pad, 0.5: { kick, snare, hats, answer } });
