// Hot Puck | A strutting F minor groove with holes in it. Brass and claps pile in during long rallies.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Fm7 Fm7 Bbm7 Bbm7 Dbmaj7 Dbmaj7 C7#9 C7#9>";
const room = (p) => p.roomsize(1.4);

const kick = sound("bd ~ [~ bd] ~ ~ bd ~ ~").gain(0.48);
const snare = sound("~ sd ~ sd").gain(0.42).room(0.1);
const hats = sound("hh*16").accent("1 .4 .75 .5 1 .4 .75 .9").gain(0.2).swing(0.12, 8).pan(0.6);
const bass = note(`<[f2 ~ ~ f2 ~ f3 ~ eb2] [~ f2 ab2 ~ bb2 ~ c3 ~] [bb1 ~ ~ bb1 ~ bb2 ~ ab2] [~ bb1 db2 ~ eb2 ~ f2 ~]
  [db2 ~ ~ db2 ~ db3 ~ c3] [~ db2 f2 ~ ab2 ~ bb2 ~] [c2 ~ ~ c2 ~ c3 ~ bb2] [~ c2 eb2 ~ e2 ~ g2 ~]>`)
  .sound("sawtooth").adsr(0.003, 0.16, 0.3, 0.05).lpf(780, 3, 1.6).lpdecay(0.13).gain(0.27);
const keys = chord(changes).voicing("rootless").struct("~ ~ x ~ ~ x ~ ~").sound("keys").gate(0.5).gain(0.22).pan(0.36).room(0.12);
const hook = note(`<[~ ~ c5 ~ eb5 ~ c5 ~] ~ [~ ~ db5 ~ f5 ~ db5 bb4] ~ [~ ~ c5 ~ f5 ~ ab5 ~] ~ [~ ~ bb4 ~ eb5 ~ e5 ~] [g5 ~ e5 ~ c5 ~ ~ ~]>`)
  .sound("vibraphone").gain(0.3).room(0.2).pan(0.62);

const claps = sound("~ cp ~ [cp ~ ~ cp]").gain(0.46).room(0.14);
const cow = sound("cb ~ cb ~ cb cb ~ cb").gain(0.22).pan(0.7);
const horns = note(`<[[f4,ab4,c5] ~ ~ [f4,ab4,c5] ~ ~ ~ ~] [~ ~ ~ ~ [ab4,c5,eb5] ~ [f4,ab4,c5] ~] [[f4,bb4,db5] ~ ~ [f4,bb4,db5] ~ ~ ~ ~] [~ ~ ~ ~ [ab4,db5,f5] ~ [f4,bb4,db5] ~]
  [[f4,ab4,db5] ~ ~ [f4,ab4,db5] ~ ~ ~ ~] [~ ~ ~ ~ [ab4,c5,f5] ~ [f4,ab4,db5] ~] [[e4,bb4,eb5] ~ ~ [e4,bb4,eb5] ~ ~ ~ ~] [[e4,g4,c5] ~ [g4,bb4,eb5] ~ [bb4,e5,g5] ~ ~ ~]>`)
  .sound("brassLead").gate(0.6).gain(0.3).room(0.14).pan(0.44);

export default song({ title: "Hot Puck", bpm: 112, bars: 16, seed: 7, each: room, master: { gain: 0.6, limiter: "none" } },
  { kick, snare, hats, bass, keys, hook, 0.5: { claps, cow, horns } });
