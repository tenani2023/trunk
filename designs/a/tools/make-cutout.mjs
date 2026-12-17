// A 案: 表紙のワードマークを「髪の後ろ」に置くための切り抜き（髪の暖色の筋だけを残したアルファ付き画像）。
// 元はデモ写真（Pexels・media-r5.ts の hero-long-wind / hero-long-wind-tall）。本番の写真に差し替えたら作り直す。
//   node designs/a/tools/make-cutout.mjs
import sharp from 'sharp';
const jobs = [
  // [元, 出力, 上端（高さの割合）, 右端（幅の割合。腕・手の肌が混ざる側は使わない）]
  ['src/assets/photos/r5/hero-long-wind-tall.jpg', 'designs/a/src/assets/cover-hair-tall.webp', 0.6, 0.56],
  ['src/assets/photos/r5/hero-long-wind.jpg', 'designs/a/src/assets/cover-hair.webp', 0.5, 0.5],
];
for (const [src, out, fromY, toX] of jobs) {
  const { data, info } = await sharp(src).raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const a = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W);
    if (y < H * fromY) continue; // 文字の重なる下側だけ
    const x = i % W;
    const edge = Math.max(0, Math.min(1, (W * toX - x) / (W * 0.04)));
    if (edge <= 0) continue;
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const warm = r - (g + b) / 2; // 背景（灰）・黒い服は 0 付近、光の当たった髪は 15〜30
    const t = Math.max(0, Math.min(1, (warm - 10) / 6));
    const L = 0.3 * r + 0.59 * g + 0.11 * b;
    const skin = Math.max(0, Math.min(1, (L - 62) / 12)); // 明るい肌は前に出さない（髪の筋だけ）
    const fade = Math.min(1, (y - H * fromY) / (H * 0.06));
    a[i] = Math.round(t * (1 - skin) * fade * edge * 255);
  }
  const alpha = await sharp(a, { raw: { width: W, height: H, channels: 1 } }).median(11).blur(1.2).linear(2.6, -234).blur(0.6).extractChannel(0).raw().toBuffer();
  await sharp(data, { raw: { width: W, height: H, channels: 3 } }).joinChannel(alpha, { raw: { width: W, height: H, channels: 1 } }).webp({ quality: 80, alphaQuality: 70 }).toFile(out);
  console.log(out);
}
