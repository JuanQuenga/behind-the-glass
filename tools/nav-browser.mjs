// Drives ?menu&fast in Chromium: opens the index, jumps, then scrolls fast with the wheel and a finger.
// usage: CHROME=/usr/bin/chromium node tools/nav-browser.mjs <url> <outdir>
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] ?? 'http://localhost:4318/';
const out = process.argv[3] ?? 'shots';
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const logs = [];
async function open(viewport, extra = {}) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, ...extra });
  page.on('console', (m) => m.type() === 'error' && logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(url + '?menu&fast&gui=0&wave=0&seed=7');
  await page.waitForFunction(() => window.__moveByHand?.ready, null, { timeout: 60000 });
  await page.addStyleTag({ content: '.loader{display:none!important}' });
  return page;
}
const st = (page) => page.evaluate(() => { const s = window.__moveByHand.state(); return `${s.phase} pane ${(s.scroll / s.pane).toFixed(3)} busy ${s.busy}`; });
const page = await open({ width: 900, height: 560 });
await page.click('[data-index-toggle]');
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/menu-open.png` });
await page.click('[data-pane="5"]');
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/menu-gliding.png` });
console.log('after click 05, 0.7 s:', await st(page));
await page.waitForFunction(() => !window.__moveByHand.state().busy, null, { timeout: 15000 });
console.log('landed:', await st(page), 'current item', await page.evaluate(() => document.querySelector('[aria-current]')?.textContent));
await page.click('[data-index-toggle]');
await page.click('[data-pane="1"]');
await page.waitForFunction(() => !window.__moveByHand.state().busy, null, { timeout: 15000 });
console.log('back up to 01:', await st(page));
// wheel: one notch, then keep spinning while the hand is busy
await page.mouse.move(450, 280);
await page.mouse.wheel(0, 100);
await page.waitForTimeout(300);
// (dispatched in the page: swiftshader frames are slow, and the hand counts time in frames)
await page.evaluate(() => new Promise((done) => {
  let i = 0;
  const id = setInterval(() => {
    dispatchEvent(new WheelEvent('wheel', { deltaY: 60, cancelable: true, bubbles: true }));
    if (++i === 25) { clearInterval(id); done(); }
  }, 16);
}));
await page.waitForTimeout(100);
console.log('fast wheel, mid:', await st(page), 'following', await page.evaluate(() => window.__moveByHand.motion.following), JSON.stringify(await page.evaluate(() => [window.__moveByHand.asked().slice(-3), window.__moveByHand.stats().wheelGestures, window.__moveByHand.motion.counts])));
await page.screenshot({ path: `${out}/fast-wheel.png` });
await page.waitForFunction(() => !window.__moveByHand.state().busy, null, { timeout: 15000 });
console.log('fast wheel, landed:', await st(page));
await page.close();

// phone: swipe, then a second swipe held mid-drag
const phone = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
await phone.screenshot({ path: `${out}/phone-bar.png` });
const cdp = await phone.context().newCDPSession(phone);
const touch = async (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y }] });
async function swipe(from, to, steps, hold = false) {
  await touch('touchStart', from);
  for (let i = 1; i <= steps; i++) { await touch('touchMove', from + ((to - from) * i) / steps); await phone.waitForTimeout(16); }
  if (!hold) await touch('touchEnd');
}
await swipe(600, 450, 6);
console.log('phone, after 1st swipe:', await st(phone));
await phone.waitForTimeout(250);
await swipe(700, 300, 20, true);
await phone.waitForTimeout(300);
console.log('phone, finger held:', await st(phone), 'following', await phone.evaluate(() => window.__moveByHand.motion.following));
await phone.screenshot({ path: `${out}/phone-drag.png` });
await touch('touchEnd');
await phone.waitForFunction(() => !window.__moveByHand.state().busy, null, { timeout: 15000 });
console.log('phone, released:', await st(phone));
console.log(logs.length ? logs.join('\n') : 'no console errors');
await browser.close();
