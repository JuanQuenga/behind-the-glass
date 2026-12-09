// Measures high-frequency shake of the fingertips/wrist (what reads as trembling):
// position minus its 0.15 s moving average, RMS in mm, by phase.
// usage: node tools/shake-probe.mjs [tremor] [seconds] [seed]
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const tremor = Number(process.argv[2] ?? 1.2);
const seconds = Number(process.argv[3] ?? 90);
const seed = Number(process.argv[4] ?? 7);
const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const mesh = smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2);
const rig = new HandRig(mesh);
const m = new HandMotion(rig, { tremor }, seed);
m.setView(48, 30);
const JOINTS = { wrist: 0, thumbTip: 4, indexTip: 9, middleTip: 14, pinkyTip: 24 };
const track = [];
let next = 2;
for (let i = 0; i < seconds * 120; i++) {
  if (m.t >= next) { m.request(1); next = m.t + 6; }
  m.step(1 / 120);
  const row = { phase: m.phase, minDist: rig.contact.minDist };
  for (const [k, j] of Object.entries(JOINTS)) { const e = rig.world[j].elements; row[k] = [e[12], e[13], e[14]]; }
  row.curl = rig.curlOut.slice();
  track.push(row);
}
const W = 9; // ±9 ticks = 0.15 s window
const acc = {};
for (let i = W; i < track.length - W; i++) {
  const ph = track[i].phase;
  const a = (acc[ph] ??= { n: 0, ...Object.fromEntries(Object.keys(JOINTS).map((k) => [k, 0])), curl: 0 });
  a.n++;
  for (const k of Object.keys(JOINTS)) {
    const avg = [0, 0, 0];
    for (let d = -W; d <= W; d++) for (let c = 0; c < 3; c++) avg[c] += track[i + d][k][c] / (2 * W + 1);
    a[k] += track[i][k].reduce((s, v, c) => s + (v - avg[c]) ** 2, 0);
  }
  for (let f = 0; f < 5; f++) {
    let avg = 0;
    for (let d = -W; d <= W; d++) avg += track[i + d].curl[f] / (2 * W + 1);
    a.curl += (track[i].curl[f] - avg) ** 2 / 5;
  }
}
console.log(`tremor ${tremor}: high-frequency shake, RMS (mm; curl in mrad)`);
for (const [ph, a] of Object.entries(acc)) {
  console.log(ph.padEnd(9), Object.keys(JOINTS).map((k) => `${k} ${(10 * Math.sqrt(a[k] / a.n)).toFixed(2)}`).join('  '), ` curl ${(1000 * Math.sqrt(a.curl / a.n)).toFixed(1)}`);
}
