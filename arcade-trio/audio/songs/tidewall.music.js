// Ahead of the Water | A rowing six in D minor over a real swell. Brass and heavy drums when the tide is close.
import { chord, note, sine, song, sound } from "walzerjs";

const changes = "<Dm Dm Bb C Dm F Gm A7>";
const air = (p) => p.roomsize(2.4);

const sea = sound("pink").adsr(0.02, 0.1, 1, 0.02).lpf(sine.slow(4).range(420, 1500)).hpf(150).gain(sine.slow(4).range(0.035, 0.085));
const drum = sound("[lt ~ ~ mt ~ lt] [lt ~ ~ mt ~ ~]").gain(0.42).room(0.16);
const shaker = sound("shaker*12").accent("1 .4 .6").gain(0.2).pan(0.62);
const bass = chord(changes).rootNotes(2).struct("[x ~ ~ x ~ x] [x ~ ~ x ~ ~]").sound("bass").gain(0.26).lpf(900);
const harp = note(`<[d4 a4 d5 f5 d5 a4 e4 a4 d5 f5 d5 a4] [d4 a4 d5 g5 d5 a4 f4 a4 d5 f5 e5 d5] [bb3 f4 bb4 d5 bb4 f4 d4 f4 bb4 f5 d5 bb4]
  [c4 g4 c5 e5 c5 g4 e4 g4 c5 g5 e5 c5] [d4 a4 d5 f5 d5 a4 e4 a4 d5 a5 f5 d5] [f4 a4 c5 f5 c5 a4 f4 a4 c5 g5 f5 c5]
  [g4 bb4 d5 g5 d5 bb4 f4 bb4 d5 a5 g5 d5] [a3 e4 a4 c#5 a4 e4 g4 a4 c#5 e5 g5 e5]>`)
  .sound("harp").accent("1 .6 .7").gain(0.36).room(0.2).pan(0.4);
const tune = note(`<~ [~@6 a4@2 d5@2 e5@2] [f5@6 d5@4 f5@2] [e5@6 g4@4 c5@2] [d5@8 ~@4] [~@6 c5@2 f5@2 g5@2] [bb5@4 a5@2 g5@4 d5@2] [e5@6 c#5@4 ~@2]>`)
  .sound("kalimba").gain(0.38).room(0.3).pan(0.58);

const thunder = sound("[kick ~ ~ kick ~ ~] [kick ~ ~ ~ kick ~]").gain(0.3);
const crack = sound("[~ ~ ~ snare ~ ~] [~ ~ ~ snare ~ snare?0.5]").gain(0.3).room(0.18);
const horns = chord(changes).struct("x@3 ~ x ~").sound("brassChord").gain(0.15).room(0.3).lpf(3200);
const call = note(`<[d5@6 a4@6] [f5@4 e5@2 d5@6] [d5@6 f5@6] [e5@4 d5@2 c5@6] [a5@6 f5@6] [c6@4 a5@2 f5@6] [bb5@6 g5@6] [a5@4 g5@2 e5@6]>`)
  .sound("brassLead").gain(0.15).room(0.3).pan(0.46);

export default song({ title: "Ahead of the Water", bpm: 112, bars: 16, seed: 21, each: air, master: { gain: 0.6, limiter: "none" } },
  { sea, drum, shaker, bass, harp, tune, 0.5: { thunder, crack, horns, call } });
