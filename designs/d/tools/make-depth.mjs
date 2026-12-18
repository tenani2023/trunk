// D案: 写真の「疑似の奥行き」マップを作る（2.5D の視差用）。
// 機械学習は使わない。背景色（四辺の中央値）からの色の差＝被写体らしさ、明るさ、上下の位置を混ぜ、強くぼかす。
// 出力: designs/d/src/assets/depth/<写真名>.png（幅 160px のグレースケール。白 = 手前）
//   node designs/d/tools/make-depth.mjs
import sharp from 'sharp';
import { readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = path.join(ROOT, 'src', 'assets', 'photos', 'r5');
const OUT = path.join(ROOT, 'designs', 'd', 'src', 'assets', 'depth');
mkdirSync(OUT, { recursive: true });

const W = 160;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

for (const f of readdirSync(SRC).filter((x) => x.endsWith('.jpg'))) {
  const { data, info } = await sharp(path.join(SRC, f)).resize({ width: W }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  // 背景色 = 四辺（6%）の画素の中央値
  const edge = []; const m = Math.max(2, Math.round(w * 0.06));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x < m || x >= w - m || y < m) { const i = (y * w + x) * 3; edge.push([data[i], data[i + 1], data[i + 2]]); }
  }
  const med = [0, 1, 2].map((c) => edge.map((p) => p[c]).sort((a, b) => a - b)[edge.length >> 1]);
  const space = f.startsWith('space-') || f.includes('shoji');
  // 1) 被写体らしさ（背景色との差）
  const fgBuf = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    const diff = Math.hypot(data[i] - med[0], data[i + 1] - med[1], data[i + 2] - med[2]) / 255;
    fgBuf[y * w + x] = Math.round(smooth(0.05, 0.25, diff) * 255);
  }
  // 2) 大きくぼかして閉じた塊（シルエット）にする＝髪の暗部や肌の抜けを埋める
  const blob = await sharp(fgBuf, { raw: { width: w, height: h, channels: 1 } }).blur(6).raw().toBuffer();
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
    const vy = y / h, vx = x / w;
    const b = smooth(0.12, 0.5, blob[y * w + x] / 255);
    // 人物の中心（顔〜肩）がいちばん手前という弱い前提
    const prior = 1 - Math.min(1, Math.hypot((vx - 0.5) / 0.42, (vy - 0.45) / 0.55));
    const d = space ? 0.6 * vy + 0.25 * b + 0.15 * lum : 0.62 * b + 0.23 * prior + 0.15 * vy;
    out[y * w + x] = Math.round(Math.min(1, Math.max(0, d)) * 255);
  }
  const name = f.replace(/\.jpg$/, '.png');
  await sharp(out, { raw: { width: w, height: h, channels: 1 } }).blur(3).normalise().png({ compressionLevel: 9 }).toFile(path.join(OUT, name));
  process.stdout.write(name + ' ');
}
console.log('\n[d depth] done');
