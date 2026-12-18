// 画像を一枚の帳票に並べる。node designs/b/tools/sheet.mjs <out.jpg> <width> <cols> <img...>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sharp = require('sharp');
const [out, w, cols, ...files] = process.argv.slice(2);
const W = Number(w), C = Number(cols);
const bufs = await Promise.all(files.map((f) => sharp(f).resize({ width: W }).toBuffer()));
const metas = await Promise.all(bufs.map((b) => sharp(b).metadata()));
const H = Math.max(...metas.map((m) => m.height));
const rows = Math.ceil(bufs.length / C);
await sharp({ create: { width: C * (W + 6), height: rows * (H + 6), channels: 3, background: '#777' } })
  .composite(bufs.map((b, i) => ({ input: b, left: (i % C) * (W + 6), top: Math.floor(i / C) * (H + 6) })))
  .jpeg({ quality: 78 }).toFile(out);
console.log(out);
