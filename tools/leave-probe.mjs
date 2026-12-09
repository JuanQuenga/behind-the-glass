// Measures how long the skin stays on the glass once the hand starts leaving it (lift /
// retreat), and how far the wrist has already pulled back by then. Tips left on the glass
// while the palm pulls away read as the fingertips coming loose from the hand.
// usage: node tools/leave-probe.mjs [seconds] [seed]
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const seconds = Number(process.argv[2] ?? 120);
const seed = Number(process.argv[3] ?? 7);
const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const mesh = smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2);
const rig = new HandRig(mesh);
const m = new HandMotion(rig, {}, seed);
m.setView(48, 30);

const wristZ = () => rig.world[0].elements[14];
const events = { lift: [], retreat: [] };
let next = 2, burst = 0, open = null, prev = '';
for (let i = 0; i < seconds * 120; i++) {
  // alternate single inputs (hold -> retreat) and double inputs (hold -> lift -> push)
  if (m.t >= next) {
    m.request(1);
    next = m.t + (burst++ % 2 ? 1.9 : 6);
  }
  m.step(1 / 120);
  const leaving = m.phase === 'lift' || m.phase === 'retreat';
  if (leaving && prev !== m.phase && rig.contact.minDist <= 0) open = { kind: m.phase, t: m.t, z: wristZ() };
  if (open && (rig.contact.minDist > 0 || !leaving)) {
    events[open.kind].push({ s: m.t - open.t, cm: open.z - wristZ() });
    open = null;
  }
  prev = m.phase;
}
for (const [kind, ev] of Object.entries(events)) {
  if (!ev.length) continue;
  const mean = (k) => ev.reduce((a, e) => a + e[k], 0) / ev.length;
  const max = (k) => Math.max(...ev.map((e) => e[k]));
  console.log(
    kind.padEnd(8), 'n', ev.length,
    '| skin on glass after leaving: mean', mean('s').toFixed(2), 's, max', max('s').toFixed(2), 's',
    '| wrist already back: mean', mean('cm').toFixed(1), 'cm, max', max('cm').toFixed(1), 'cm',
  );
}
