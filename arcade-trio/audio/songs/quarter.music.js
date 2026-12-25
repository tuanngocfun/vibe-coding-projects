// Lamplight | Harp and music box in E minor, slow as a turning building. Bells and voices join with each lamp.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Em9 Cmaj7 G Bm7 Am9 Cmaj7 Em7 Dsus4>";
const hall = (p) => p.roomsize(4.2).roomlp(6200);

const harp = chord(changes).voicing().arp("0 1 2 3 2 1 3 2").sound("harp").accent("1 .7 .8 .9 .7 .6 .8 .7").gain(0.34).room(0.36).pan(0.4);
const low = chord(changes).rootNotes(2).struct("x@3 x").sound("harp").gain(0.42).room(0.26);
const box = note(`<[b5 ~ ~ g5] [~ e5 ~ ~] [d5 ~ b5 ~] [~ a5 f#5 ~] [e5 ~ ~ c5] [~ g5 ~ b5] [b5 ~ e5 ~] [~ d5 ~ a5]>`)
  .sound("glass").gain(0.24).room(0.46).pan(0.62).delay(0.24, 0.454, 0.35);
const pad = chord(changes).voicing("rootless").sound("warmPad").attack(0.7).gain(0.12).lpf(1500).room(0.4);

const voices = chord(changes).voicing("close").sound("voxAh").attack(0.6).gain(0.11).room(0.55);
const bells = note("<[e4 ~ ~ ~] ~ [~ ~ g4 ~] ~ [a4 ~ ~ ~] ~ [~ ~ b4 ~] [d5 ~ ~ ~]>").sound("tubularBells").gain(0.22).room(0.5).pan(0.55);
const vibes = note(`<[e5@2 g5 f#5] [e5@3 b4] [d5@2 g5 a5] [f#5@4] [e5@2 a5 g5] [e5@3 g5] [b5@2 g5 e5] [d5@4]>`).sound("vibraphone").gain(0.3).room(0.4).pan(0.46);

export default song({ title: "Lamplight", bpm: 72, bars: 8, seed: 17, each: hall, master: { gain: 0.6, limiter: "none" } },
  { harp, low, box, pad, 0.5: { voices, bells, vibes } });
