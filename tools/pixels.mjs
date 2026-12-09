// prints a grid of red-channel values from a PNG: node tools/pixels.mjs file x0 x1 dx y0 y1 dy
import fs from 'node:fs';
import { PNG } from 'pngjs';
const [file, x0, x1, dx, y0, y1, dy] = process.argv.slice(2);
const png = PNG.sync.read(fs.readFileSync(file));
for (let y = +y0; y < +y1; y += +dy) {
  const row = [];
  for (let x = +x0; x < +x1; x += +dx) row.push(String(png.data[(y * png.width + x) * 4]).padStart(3));
  console.log(String(y).padStart(4), row.join(' '));
}
