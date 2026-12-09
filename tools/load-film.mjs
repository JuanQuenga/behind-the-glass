// Filmstrip of the page loading: screenshots at fixed times after navigation.
// usage: CHROME=/usr/bin/chromium node tools/load-film.mjs <url> <outdir>
import { chromium } from 'playwright';
import fs from 'node:fs';
const [url = 'http://localhost:4317/?gui=0', out = 'film'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
if (process.env.SLOW) {
  // roughly a slow 4G connection
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
}
const t0 = Date.now();
page.goto(url).catch(() => {});
const times = (process.env.TIMES ?? '150,400,800,1300,2000,3000,4500,6000,8000').split(',').map(Number);
for (const t of times) {
  await page.waitForTimeout(Math.max(0, t - (Date.now() - t0)));
  const phase = await page.evaluate(() => document.querySelector('[data-app]')?.dataset.phase ?? '-').catch(() => '?');
  await page.screenshot({ path: `${out}/t${String(t).padStart(5, '0')}.png` }).catch(() => {});
  console.log(t, phase);
}
await browser.close();
