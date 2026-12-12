// How long one input waits before the glass starts to move (request -> first scroll change),
// from the idle hand (lurk) and from a hand that just let go (retreat).
// usage: node tools/latency-probe.mjs [runs] [seed]
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const runs = Number(process.argv[2] ?? 20);
const seed = Number(process.argv[3] ?? 7);
const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const rig = new HandRig(smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2));
const m = new HandMotion(rig, {}, seed);
m.setView(48, 30);
const res = { lurk: [], retreat: [] };
const until = (f, max = 10) => { let n = 0; while (!f() && n++ < max * 120) m.step(1 / 120); return n / 120; };
for (let r = 0; r < runs; r++) {
  const from = r % 2 ? 'retreat' : 'lurk';
  until(() => m.phase === from && !m.busy, 15);
  if (from === 'lurk') m.step(0.5 + Math.random());
  const s0 = m.scroll;
  const t0 = m.t;
  m.request(1);
  let last = m.phase;
  const marks = [];
  res[from].push(until(() => {
    if (m.phase !== last) marks.push(`${(last = m.phase)} ${(m.t - t0).toFixed(2)}`);
    return Math.abs(m.scroll - s0) > 0.05;
  }));
  if (r < 2 || process.env.VERBOSE) console.log(`  from ${from}:`, marks.join(' > '), `> glass ${(m.t - t0).toFixed(2)}`);
  until(() => !m.busy);
}
for (const [k, v] of Object.entries(res)) {
  const s = v.slice().sort((a, b) => a - b);
  console.log(`from ${k.padEnd(8)} glass starts after: median ${s[s.length >> 1].toFixed(2)} s, worst ${s[s.length - 1].toFixed(2)} s`);
}
