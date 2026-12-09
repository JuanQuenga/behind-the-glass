// Compares how fast the hand comes to the glass with how fast it leaves it: time for the
// nearest skin to cover the middle 10-90% of the way between its lurk gap and the glass,
// and its peak speed, approaching (reach/touch) and leaving (retreat).
// usage: node tools/approach-probe.mjs [seconds] [seed]
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const seconds = Number(process.argv[2] ?? 90);
const seed = Number(process.argv[3] ?? 7);
const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const rig = new HandRig(smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2));
const m = new HandMotion(rig, { presence: 0 }, seed);
m.setView(48, 30);
const out = { approach: [], leave: [] };
let next = 2, seg = null;
const gap = () => rig.contact.minDist;
for (let i = 0; i < seconds * 120; i++) {
  if (m.t >= next && m.phase === 'lurk') { m.request(1); next = m.t + 7; }
  const before = m.phase;
  m.step(1 / 120);
  if (before === 'lurk' && m.phase !== 'lurk') seg = { kind: 'approach', from: gap(), track: [] };
  if (before !== 'retreat' && m.phase === 'retreat') seg = { kind: 'leave', track: [] };
  if (seg) {
    seg.track.push([m.t, gap()]);
    const done = seg.kind === 'approach' ? gap() <= 0 : m.phase === 'lurk';
    if (done) {
      const tr = seg.track;
      const far = seg.kind === 'approach' ? tr[0][1] : tr[tr.length - 1][1];
      const at = (frac) => tr.find(([, g]) => (seg.kind === 'approach' ? g <= far * (1 - frac) : g >= far * frac))?.[0];
      const t10 = at(0.1), t90 = at(0.9);
      let vmax = 0;
      for (let k = 1; k < tr.length; k++) vmax = Math.max(vmax, Math.abs(tr[k][1] - tr[k - 1][1]) * 120);
      out[seg.kind].push({ gap: far, s: Math.abs(t90 - t10), v: vmax });
      seg = null;
    }
  }
}
for (const [k, ev] of Object.entries(out)) {
  const mean = (f) => ev.reduce((a, e) => a + e[f], 0) / ev.length;
  console.log(k.padEnd(9), 'n', ev.length, '| gap', mean('gap').toFixed(1), 'cm | 10-90% in', mean('s').toFixed(2), 's | peak', mean('v').toFixed(0), 'cm/s');
}
