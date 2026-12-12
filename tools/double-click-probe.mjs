// A wheel click, then a second one in the same direction while the hand is still reaching
// (the "I clicked again because nothing happened" case): should move one pane, not two.
// usage: node tools/double-click-probe.mjs
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const rig = new HandRig(smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2));
const m = new HandMotion(rig, {}, 7);
m.setView(48, 30);
const settle = () => { let n = 0; while ((m.busy || m.pending || m.phase === "hold") && n++ < 120 * 15) m.step(1 / 120); };
const wait = (sec) => { for (let i = 0; i < sec * 120; i++) m.step(1 / 120); };
const pane = () => Math.round(m.scroll / 30);
for (const [label, gap, second] of [
  ['2nd click after 0.15 s', 0.15, 1], ['2nd click after 0.35 s', 0.35, 1], ['2nd click after 0.55 s', 0.55, 1],
  ['2nd click after 0.9 s (glass moving)', 0.9, 1], ['reverse after 0.2 s', 0.2, -1],
]) {
  wait(3.5);
  const from = pane();
  const r1 = m.request(1);
  wait(gap);
  const r2 = m.request(second);
  settle();
  console.log(label.padEnd(38), r1, r2, '-> moved', pane() - from, 'pane(s)');
}
