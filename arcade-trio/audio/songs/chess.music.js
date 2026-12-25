// Long Think | Piano and harp in D Dorian, with space to calculate. Low drums and a held chord mark the pressure.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Dm9 G9 Cmaj9 Am7 Dm9 Em7 Fmaj7 Asus4>";
const hall = (p) => p.roomsize(3.6).roomlp(4800);

const left = chord(changes).rootNotes(2).struct("x@3 x").sound("grand").gain(0.34).room(0.24);
const right = note(`<[~ a4 e5 ~] [~ f5 ~ d5] [e5 ~ [d5 b4] ~] [~ c5 g4 ~] [~ [f4 a4] d5 ~] [e5 ~ ~ b4] [~ c5 a4 ~] [d5 ~ e4 ~]>`)
  .sound("grand").gain(0.36).room(0.3).pan(0.56);
const harp = chord(changes).voicing().arp("0 ~ 1 ~ 2 ~ 3 ~").sound("harp").gain(0.26).room(0.34).pan(0.36);
const pad = chord(changes).voicing("rootless").sound("warmPad").attack(0.6).gain(0.11).lpf(1300).room(0.4);

const drum = note("<[d2 ~ ~ d2] [~ ~ d2 ~] [c2 ~ ~ ~] [a2 ~ [a2 a2] ~]>").sound("timpani").gain(0.55).room(0.3);
const pulse = chord(changes).rootNotes(3).struct("x*8").sound("harp").accent("1 .55 .7 .55").gain(0.4).lpf(1900).pan(0.45);
const voices = chord(changes).voicing("close").sound("voxOo").attack(0.5).gain(0.2).room(0.5);

export default song({ title: "Long Think", bpm: 66, bars: 8, seed: 3, each: hall, master: { gain: 0.6, limiter: "none" } },
  { left, right, harp, pad, 0.5: { drum, pulse, voices } });
