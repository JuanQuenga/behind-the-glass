// Headless verification: drives the page in Chromium and saves screenshots.
// usage: CHROME=/usr/bin/chromium node tools/shoot.mjs <url> <outdir> [phases|layouts|stain|input|tall]
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4317/';
const out = process.argv[3] ?? 'shots';
const what = process.argv[4] ?? 'phases';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const tall = what === 'tall';
const viewport = tall ? { width: 390, height: 844 } : what === 'input' ? { width: 640, height: 400 } : { width: 1280, height: 800 };
const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const query = `gui=0&wave=0&seed=7${what === 'stain' ? '&mode=stain' : ''}`;
await page.goto(url + (url.includes('?') ? '&' : '?') + query);
await page.waitForFunction(() => window.__moveByHand?.ready, null, { timeout: 60000 }).catch(() => {});
if (!(await page.evaluate(() => !!window.__moveByHand?.ready))) {
  console.log('NOT READY', await page.evaluate(() => document.querySelector('[data-error]')?.textContent), logs.join('\n'));
  await browser.close();
  process.exit(1);
}
await page.addStyleTag({ content: '.loader{display:none!important}' });
await page.waitForTimeout(Number(process.env.SETTLE_MS ?? 0));
const H = (fn, arg) => page.evaluate(fn, arg);
const M = (fn, arg) => page.evaluate(`(${fn})(window.__moveByHand, ${JSON.stringify(arg ?? null)})`);
const line = (name, s) =>
  console.log(
    name.padEnd(12), s.phase.padEnd(9), 'scroll', s.scroll.toFixed(4), 'section', s.section, 'snapPx', s.snapPx.toFixed(4),
    'minDist', s.contact.minDist.toFixed(2), 'palm', s.contact.palm.toFixed(2), 'tips', s.contact.tips.map(Number).join(''),
  );
const snap = async (name) => {
  await page.waitForTimeout(60);
  await page.screenshot({ path: `${out}/${name}.png` });
  line(name, await M((h) => h.state()));
};

if (what === 'phases' || what === 'tall' || what === 'stain') {
  await M((h) => h.pause(true));
  await M((h) => h.advance(1.5));
  await snap('1-lurk');
  await M((h) => h.request(1));
  await M((h) => h.until('touch'));
  await M((h) => h.advance(0.14));
  await snap('2-touch');
  await M((h) => h.until('push'));
  await M((h) => h.advance(0.35));
  await snap('3-push');
  await M((h) => h.until('hold'));
  await M((h) => h.advance(0.1));
  await snap('4-hold');
  console.log('panes', JSON.stringify(await M((h) => h.panes())));
  await M((h) => h.until('lurk', 10));
  await M((h) => h.advance(1));
  await snap('5-after');
  if (what === 'stain') {
    // go on one, then come back: the marks should still be there
    await M((h) => h.request(1));
    await M((h) => h.settle());
    await M((h) => h.until('lurk', 10));
    await M((h) => h.advance(2));
    await snap('6-next');
    await M((h) => h.request(-1));
    await M((h) => h.settle());
    await M((h) => h.until('lurk', 10));
    await M((h) => h.advance(2));
    await snap('7-back');
    console.log('stats', JSON.stringify(await M((h) => h.stats())));
  }
}

if (what === 'layouts') {
  await M((h) => h.pause(true));
  await M((h) => h.set('presence', 0));
  for (let i = 0; i < 6; i++) {
    await M((h) => h.until('lurk', 10));
    await M((h) => h.advance(3));
    await snap(`layout-${i}`);
    await M((h) => h.request(1));
    await M((h) => h.settle());
  }
}

if (what === 'input') {
  // real events, real time: one wheel gesture (many events) / one key / one swipe -> one pane each
  const wait = async () => {
    await page.waitForFunction(() => { const s = window.__moveByHand.state(); return !s.busy && !s.pending && s.phase !== 'push' && s.phase !== 'hold'; }, null, { timeout: 120000 });
  };
  const s0 = await M((h) => h.state());
  // a trackpad-like flick: 40 events with decaying delta, 16ms apart
  for (let i = 0; i < 40; i++) {
    await page.mouse.wheel(0, Math.max(1, 60 * Math.exp(-i / 10)));
    await page.waitForTimeout(16);
  }
  await wait();
  const s1 = await M((h) => h.state());
  line('wheel-flick', s1);
  await page.keyboard.press('ArrowDown');
  await wait();
  const s2 = await M((h) => h.state());
  line('arrow-down', s2);
  await page.keyboard.press('PageUp');
  await wait();
  const s3 = await M((h) => h.state());
  line('page-up', s3);
  // two quick inputs while moving: both play (one queued), third is dropped
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(700);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await wait();
  const s4 = await M((h) => h.state());
  line('3 fast keys', s4);
  console.log('sections', s0.section, '->', s1.section, s2.section, s3.section, s4.section, 'pane', s4.pane.toFixed(3), 'cm');
  console.log('asked', JSON.stringify((await M((h) => h.asked())).map((a) => `${a.dir > 0 ? '+' : '-'}${a.result}`)));
  console.log('gestures', (await M((h) => h.stats())).wheelGestures, 'stats', JSON.stringify(await M((h) => h.stats())));
}

const errs = logs.filter((l) => /error|warn/i.test(l));
if (errs.length) console.log(errs.slice(0, 20).join('\n'));
await browser.close();
