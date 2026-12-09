// Runs the hand simulation for a long session at 120 Hz and reports split-second glitches:
// per-tick joint jumps (snaps), NaNs, and zero-length mesh normals.
// usage: node tools/glitch-probe.mjs [seconds] [seed]
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const seconds = Number(process.argv[2] ?? 120);
const seed = Number(process.argv[3] ?? 7);
const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const mesh = smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2);
let zero = 0;
for (let i = 0; i < mesh.normal.length; i += 3) if (Math.hypot(mesh.normal[i], mesh.normal[i + 1], mesh.normal[i + 2]) < 0.5) zero++;
console.log('vertices', mesh.position.length / 3, 'zero-length normals', zero);

const rig = new HandRig(mesh);
const m = new HandMotion(rig, {}, seed, { greet: process.env.GREET === '1' });
m.setView(48, 30);
const dt = 1 / 120;
const prev = rig.world.map((w) => [w.elements[12], w.elements[13], w.elements[14]]);
const prevRoot = [0, 0, 0];
let nan = 0;
let maxJump = 0;
const spikes = [];
let rand = seed;
const rnd = () => ((rand = (rand * 16807) % 2147483647) / 2147483647);
let nextAsk = 1;
for (let i = 0; i < seconds * 120; i++) {
  if (m.t >= nextAsk) {
    m.request(rnd() < 0.7 ? 1 : -1);
    if (rnd() < 0.3) m.request(1);
    nextAsk = m.t + 0.3 + rnd() * 5;
  }
  const phase = m.phase;
  m.step(dt);
  const w0 = rig.world[0].elements;
  const root = [w0[12], w0[13], w0[14]];
  // finger joints' motion relative to the wrist (what reads as a snap or deformation)
  let worst = 0, worstJ = -1;
  for (let j = 1; j < 25; j++) {
    const e = rig.world[j].elements;
    const p = [e[12], e[13], e[14]];
    if (!p.every(Number.isFinite)) nan++;
    const d = Math.hypot(p[0] - root[0] - (prev[j][0] - prevRoot[0]), p[1] - root[1] - (prev[j][1] - prevRoot[1]), p[2] - root[2] - (prev[j][2] - prevRoot[2]));
    if (d > worst) { worst = d; worstJ = j; }
    prev[j] = p;
  }
  prevRoot.splice(0, 3, ...root);
  // a finger joint moving > 0.6 cm in 1/120 s relative to the wrist (> 72 cm/s) is a snap
  if (i > 2) maxJump = Math.max(maxJump, worst);
  if (i > 2 && worst > 0.6) spikes.push({ t: m.t.toFixed(3), from: phase, phase: m.phase, joint: worstJ, cm: worst.toFixed(2), curl: rig.curlOut.map((c) => c.toFixed(2)).join(' '), minDist: rig.contact.minDist.toFixed(2) });
}
console.log("NaN joint positions:", nan, "| worst finger-joint move in one tick (cm):", maxJump.toFixed(3));
console.log('snaps (finger joint > 0.6 cm in one 1/120 s tick, relative to wrist):', spikes.length);
const byPhase = {};
for (const s of spikes) byPhase[s.phase] = (byPhase[s.phase] ?? 0) + 1;
console.log('by phase', byPhase);
console.log(spikes.slice(0, 25).map((s) => JSON.stringify(s)).join('\n'));
