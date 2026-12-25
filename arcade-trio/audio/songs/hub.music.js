// After Hours | The menu: a late, unhurried room. Electric keys, vibraphone, brushed drums.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Cm9 Fm9 Abmaj9 G7b13 Cm9 Ebmaj7 Fm9 G7b13>";
const room = (p) => p.roomsize(2.2).roomlp(5200);

const kick = sound("kickSoft ~ [~ kickSoft] ~").gain(0.46);
const snare = sound("~ snareSoft ~ snareSoft").gain(0.3).room(0.16);
const hats = sound("shaker*8").accent("1 .5 .75 .5 1 .5 .8 .6").gain(0.2).swing(0.16, 4).pan(0.62);
const bass = chord(changes).rootNotes(2).struct("x ~ ~ x ~ ~ x ~").sound("bass").lpf(520).gain(0.34);
const keys = chord(changes).voicing("rootless").struct("x@3 x@5").sound("keys").lpf(1900).gain(0.2)
  .tremolo(4.2, 0.18).room(0.28).pan(0.42);
const vibes = note(`<[g4 ~ eb5 ~] [~ c5 ~ [bb4 ab4]] [g4 ~ ~ eb4] [~ [f4 g4] b4 ~]
  [~ g5 ~ eb5] [d5 ~ [bb4 g4] ~] [~ ab4 c5 ~] [b4 ~ g4 ~]>`).sound("vibraphone").gain(0.38).room(0.34).pan(0.6)
  .delay(0.16, 0.357, 0.3);
const glint = note("<~ ~ [~@3 c6] ~ ~ [~ g5@3] ~ [~@2 d6 ~]>").sound("glass").gain(0.1).room(0.5).pan(0.25);
// The hum of machines nobody has switched off.
const hum = note("[c2, g2]").sound("triangle").lpf(190).adsr(0.05, 0.1, 1, 0.05).gain(0.05);

export default song({ title: "After Hours", bpm: 84, bars: 16, seed: 11, each: room, master: { gain: 0.6, limiter: "none" } },
  { kick, snare, hats, bass, keys, vibes, glint, hum });
