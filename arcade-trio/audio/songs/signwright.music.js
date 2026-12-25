// Tube Bender | A curious little workshop in G Lydian: marimba, plucked bass, and a transformer humming in tune.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Gmaj7 A7 Gmaj7 Em7 Cmaj7 A7 Bm7 D9>";
const room = (p) => p.roomsize(1.5);

const hum = note("[g2, d3]").sound("sawtooth").adsr(0.05, 0.1, 1, 0.05).lpf(260).tremolo(6, 0.12).gain(0.05);
const bass = chord(changes).rootNotes(2).struct("x ~ ~ x ~ x ~ ~").sound("pluck").lpf(1100).gain(0.34);
const marimba = note(`<[g4 ~ b4 d5 ~ c#5 ~ b4] [~ a4 ~ c#5 e5 ~ g4 ~] [b4 ~ d5 f#5 ~ e5 d5 ~] [~ e4 g4 ~ b4 ~ ~ d5]
  [e5 ~ c5 ~ g4 ~ b4 ~] [~ c#5 e5 ~ a4 ~ g4 ~] [f#4 ~ b4 d5 ~ f#5 ~ d5] [e5 ~ c5 a4 ~ f#4 ~ ~]>`)
  .sound("marimba").gain(0.46).room(0.14).pan(0.42);
const answer = note(`<~ [~ ~ ~ ~ ~ ~ a5 g5] ~ [~ ~ ~ ~ f#5 ~ e5 ~] ~ [~ ~ ~ ~ ~ ~ c#6 a5] ~ [~ ~ ~ ~ ~ d5 f#5 a5]>`)
  .sound("kalimba").gain(0.32).room(0.24).pan(0.66);
const chords = chord(changes).voicing("rootless").struct("~ x ~ x").sound("keys").gate(0.45).gain(0.12).pan(0.3);
const tap = sound("rimclick ~ [~ rimclick] ~").gain(0.2).pan(0.6);
const brush = sound("shaker*8").accent("1 .5 .8 .5").gain(0.17).swing(0.2, 4);
const thump = sound("kickSoft ~ ~ [~ kickSoft]").gain(0.38);

export default song({ title: "Tube Bender", bpm: 92, bars: 16, seed: 13, each: room, master: { gain: 0.6, limiter: "none" } },
  { hum, bass, marimba, answer, chords, tap, brush, thump });
