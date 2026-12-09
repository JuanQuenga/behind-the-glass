// Screenshot every pane at a viewport: node tools/panes.mjs <url> <outdir> <w> <h> [count]
import { chromium } from 'playwright';
import fs from 'node:fs';
const [url, out, w, h, count = 8] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
await page.goto(url + (url.includes('?') ? '&' : '?') + 'wave=0&seed=7');
await page.waitForFunction(() => window.__moveByHand?.ready, null, { timeout: 90000 });
await page.addStyleTag({ content: '.loader{display:none!important}' });
await page.evaluate(() => { const h = window.__moveByHand; h.pause(true); h.set('presence', 0); });
await page.waitForTimeout(1600); // let the page finish fading in
for (let i = 0; i < +count; i++) {
  await page.evaluate(() => { const h = window.__moveByHand; h.until('lurk', 10); h.advance(2.5); });
  await page.waitForTimeout(80);
  await page.screenshot({ path: `${out}/pane-${i}.png` });
  await page.evaluate(() => { const h = window.__moveByHand; h.request(1); h.settle(); });
}
// links really are clickable on the current pane
const hit = await page.evaluate(() => {
  const a = [...document.querySelectorAll('.pane:not([inert]) .ink--links a')][0];
  if (!a) return 'no link on this pane';
  const r = a.getBoundingClientRect();
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return `${a.textContent} -> topmost element at its centre is ${top === a ? 'the link' : top?.tagName}`;
});
console.log(hit);
await browser.close();
