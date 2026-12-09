// node tools/montage.mjs out.png img1.png img2.png ... -> 2-column contact sheet
import { chromium } from 'playwright';
import path from 'node:path';
const [outFile, ...imgs] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const page = await browser.newPage({ viewport: { width: 1600, height: 400 } });
const q = imgs.map((i) => 'i=' + encodeURIComponent('file://' + path.resolve(i))).join('&');
await page.goto('file://' + path.resolve('tools/montage.html') + '?' + q);
await page.waitForFunction(() => [...document.images].every((i) => i.complete));
await page.screenshot({ path: outFile, fullPage: true });
await browser.close();
