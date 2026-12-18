// 録画のコマを、台本の区切り（timeline）ごとの帳票にする。
//   node designs/b/tools/segsheets.mjs <outDir> <name> [fps=2] [max=16]
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const sharp = require('sharp');
const [dir, name, fpsA = '2', maxA = '16'] = process.argv.slice(2);
const fps = Number(fpsA), max = Number(maxA);
const meta = JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const fdir = path.join(dir, `frames-${name}`);
const frames = readdirSync(fdir).filter((f) => f.endsWith('.jpg')).sort();
const tl = meta.timeline;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
for (let k = 0; k < tl.length - 1; k++) {
  const a = Math.floor(tl[k].t * fps), b = Math.min(frames.length, Math.ceil(tl[k + 1].t * fps));
  let pick = frames.slice(a, b);
  if (pick.length > max) pick = Array.from({ length: max }, (_, i) => pick[Math.floor((i * pick.length) / max)]);
  if (!pick.length) continue;
  const bufs = await Promise.all(pick.map((f) => sharp(path.join(fdir, f)).toBuffer()));
  const m = await sharp(bufs[0]).metadata();
  const W = m.width, H = m.height, C = Math.min(8, bufs.length), R = Math.ceil(bufs.length / C);
  const head = 34;
  const label = Buffer.from(`<svg width="${C * (W + 6)}" height="${head}"><rect width="100%" height="100%" fill="#222"/><text x="10" y="23" font-size="18" fill="#fff" font-family="sans-serif">${esc(`${meta.name} ${String(k + 1).padStart(2, '0')}. ${tl[k].label}（${tl[k].t}s〜${tl[k + 1].t}s・左→右）`)}</text></svg>`);
  const out = path.join(dir, `${name}-seg${String(k + 1).padStart(2, '0')}.jpg`);
  await sharp({ create: { width: C * (W + 6), height: head + R * (H + 6), channels: 3, background: '#888' } })
    .composite([{ input: label, left: 0, top: 0 }, ...bufs.map((b, i) => ({ input: b, left: (i % C) * (W + 6), top: head + Math.floor(i / C) * (H + 6) }))])
    .jpeg({ quality: 80 }).toFile(out);
  console.log(out);
}
