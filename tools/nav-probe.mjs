// Exercises the menu jump (goTo) and fast scrolling (drag/release) headlessly: checks the glass
// lands exactly on a pane, how long it takes, and that the scroll never jumps between ticks.
// usage: node tools/nav-probe.mjs
import fs from 'node:fs';
import { readGlb, smoothHand } from '../src/hand/geometry.js';
import { HandRig } from '../src/hand/rig.js';
import { HandMotion } from '../src/hand/motion.js';

const b = fs.readFileSync(new URL('../public/hand-left.glb', import.meta.url));
const mesh = smoothHand(readGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), 2);
const rig = new HandRig(mesh);
const m = new HandMotion(rig, {}, 7);
m.setView(48, 30);
const H = 30;
let worst = 0, worstAt = '';
function run(sec, each) {
  for (let i = 0; i < sec * 120; i++) {
    each?.(i);
    const before = m.scroll;
    m.step(1 / 120);
    const d = Math.abs(m.scroll - before);
    if (d > worst) { worst = d; worstAt = m.phase + (m.following ? ' (follow)' : ''); }
  }
}
function settle(max = 15) {
  let n = 0;
  while (m.busy && n < max * 120) {
    const before = m.scroll;
    m.step(1 / 120);
    n++;
    const d = Math.abs(m.scroll - before);
    if (d > worst) { worst = d; worstAt = m.phase + (m.following ? ' (follow)' : ''); }
  }
  return n / 120;
}
const report = (label, s) => console.log(label.padEnd(26), 'took', s.toFixed(2), 's  at pane', (m.scroll / H).toFixed(4), ' phase', m.phase);

run(2);
for (const n of [6, 2, 3, -1, 7]) {
  m.goTo(n);
  report(`goTo(${n})`, settle());
  run(1.5);
}
// a jump asked for mid-move waits its turn
m.request(1); run(0.4); m.goTo(0); report('step then goTo(0)', settle());
run(3);
// fast wheel: ~40 px-ish (1.3 cm) deltas at 60 Hz for 0.8 s, then quiet
const start = m.scroll / H;
run(0.8, (i) => { if (i % 2 === 0) m.drag(1.3); });
report(`wheel drag from ${start}`, settle());
// a touch drag up 0.3 pane, held, then released slowly: back? (barely crossed: 0.3 > 0.2 -> next)
run(2);
run(0.5, (i) => { if (i % 2 === 0) m.drag(-0.3 * H / 30, false); });
run(0.5);
const held = m.scroll / H;
m.release(0);
report(`touch drag, held at ${held.toFixed(2)}`, settle());
// tiny drag: snaps back
run(2);
run(0.1, (i) => { if (i % 2 === 0) m.drag(0.1 * H / 6, false); });
m.release(0);
report('tiny drag', settle());
// fast scroll that starts while a step is mid-push
run(3);
m.request(1);
let k = 0; while (m.phase !== 'push' && k++ < 2000) m.step(1 / 120);
run(0.6, (i) => { if (i % 2 === 0) m.drag(2); });
report('drag during push', settle());
console.log('largest scroll change in one tick', worst.toFixed(3), 'cm in', worstAt, ' counts', JSON.stringify(m.counts));
