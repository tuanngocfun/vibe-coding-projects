// Low Orbit | A dark engine in E Phrygian. The full kit and a searching lead arrive with the swarm.
import { chord, note, song, sound } from "walzerjs";

const changes = "<Em Em Fmaj7 Fmaj7 Em Em Dm7 Fmaj7>";
const room = (p) => p.roomsize(3);

const kick = sound("kick*4").gain(0.27);
const bass = note("<[e2*8] [e2*7 g2] [f2*8] [f2*7 e2] [e2*8] [e2*6 b2 g2] [d2*8] [f2*8]>").fast(1).sound("sawtooth")
  .adsr(0.004, 0.13, 0.35, 0.05).lpf(1500, 5, 1.6).lpdecay(0.12).gain(0.2).duck(0.45, 0.16);
const drone = note("[e3, b3]").sound("supersaw").unison(4).detune(0.16).spread(0.8).adsr(0.05, 0.1, 1, 0.1)
  .lpf(1700).gain(0.17).duck(0.4, 0.2);
const radar = note("<[~ ~ ~ b5] ~ [~ ~ ~ c6] ~>").sound("bell").gain(0.2).delay(0.4, 0.326, 0.5).room(0.4).pan(0.7);
const hats = sound("~ hh ~ hh ~ hh ~ hh").gain(0.34).pan(0.58);

const snare = sound("~ snareElectronic ~ snareElectronic").gain(0.6).room(0.2);
const ride = sound("hh*16").accent("1 .4 .7 .5").gain(0.32);
const arp = chord(changes).voicing("close").anchor("e5").arp("0 1 2 1 0 2 1 2 0 1 2 1 2 1 0 2").sound("square")
  .adsr(0.002, 0.09, 0.1, 0.05).lpf(2300).gain(0.17).pan(0.34).delay(0.2, 0.163, 0.35);
const lead = note(`<[e5@3 g5] [f5@2 e5 b4] [c5@3 f5] [a5@2 g5 f5] [e5@3 b5] [a5 g5 f5 e5] [d5@2 f5 a5] [g5@2 f5@2]>`)
  .sound("sawtooth").adsr(0.02, 0.2, 0.6, 0.15).lpf(2600).vib(5.2, 0.12).gain(0.22).room(0.3).pan(0.55).delay(0.2, 0.326, 0.3);

export default song({ title: "Low Orbit", bpm: 138, bars: 16, seed: 9, each: room, master: { gain: 0.6, limiter: "none" } },
  { kick, bass, drone, radar, hats, 0.5: { snare, ride, arp, lead } });
