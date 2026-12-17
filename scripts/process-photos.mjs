// Prepares the demo photographs: crops to the ratios the layout expects, applies a
// light, uniform grade so photos from different photographers sit together, and writes
// 2000px-wide JPEGs into src/assets/photos/. Astro's image service generates the final
// srcset/AVIF/WebP variants at build time from these files.
//
// Run: node scripts/process-photos.mjs
// Source originals stay in src/assets/photos/_raw/ (see docs/ASSETS.md for credits).

import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const RAW = 'src/assets/photos/_raw';
const OUT = 'src/assets/photos';
// works/* jobs go to src/assets/works/ (a sibling folder) so the content collection can reference them.

// The shared "TRUNK grade": slightly lifted blacks, a touch less saturation, warm tint.
// Kept subtle on purpose — the brief forbids hiding weak photos behind heavy toning.
function grade(img, { warmth = 1, sat = 0.92, gamma = 1.0, bright = 1.0 } = {}) {
  // warmth: a very small channel recombination (red up, blue down) — keeps colour, avoids sharp.tint() which desaturates.
  const w = 0.03 * warmth;
  return img
    .modulate({ saturation: sat, brightness: bright })
    .gamma(gamma)
    .recomb([
      [1 + w, 0, 0],
      [0, 1, 0],
      [0, 0, 1 - w],
    ]);
}

/**
 * @typedef {Object} Job
 * @property {string} id      Unsplash id (file in _raw)
 * @property {string} out     output filename (without extension)
 * @property {[number, number]} ratio  target aspect ratio w:h
 * @property {number} [cx]    crop center x (0..1) in the source
 * @property {number} [cy]    crop center y (0..1) in the source
 * @property {number} [zoom]  1 = largest crop that fits; >1 zooms in
 * @property {object} [tone]  grade overrides
 * @property {number} [width] output width (default 2000)
 */

/** @type {Job[]} */
const jobs = [
  // ---- R3 cover (表紙). One photograph, three crops: SP tall, PC wide (案1), PC split (案2).
  { id: 'CwDiph-y_TQ', out: 'hero-sp', ratio: [9, 16], cx: 0.5, cy: 0.42, zoom: 1.0, tone: { sat: 0.9 } },
  { id: 'CwDiph-y_TQ', out: 'hero-pc', ratio: [16, 10], cx: 0.5, cy: 0.43, zoom: 1.0, tone: { sat: 0.9 }, width: 2400 },
  { id: 'CwDiph-y_TQ', out: 'hero-split', ratio: [4, 5], cx: 0.6, cy: 0.42, zoom: 1.12, tone: { sat: 0.9 } },

  // ---- Staff (4:5). R3: four portraits under the same conditions — pale wall, soft daylight,
  // light-coloured tops, bust framing. Head width ≈ 38–42% of the frame, eyes at ≈ 40% height.
  { id: 'kmFsL9-e5bs', out: 'staff-01', ratio: [4, 5], cx: 0.5, cy: 0.62, zoom: 1.0, tone: { sat: 0.86, bright: 1.02 } },
  { id: 'QGECZ9lT8F0', out: 'staff-02', ratio: [4, 5], cx: 0.66, cy: 0.617, zoom: 1.5, tone: { sat: 0.86, bright: 1.03 } },
  // R3-F1: 3 and 4 brought to the same eye line (≈40%) and head size; 4 cropped tighter and calmed so the outdoor wall recedes
  { id: 'JddS3Gig2kU', out: 'staff-03', ratio: [4, 5], cx: 0.53, cy: 0.505, zoom: 1.35, tone: { sat: 0.86, bright: 1.0 } },
  { id: 'OFSQ6bHjFjs', out: 'staff-04', ratio: [4, 5], cx: 0.46, cy: 0.49, zoom: 1.42, tone: { sat: 0.68, bright: 1.05 } },

  // ---- Salon / light
  { id: 'Obm20i8OEX4', out: 'salon-light', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.72, warmth: 0 } },
  { id: 'wmS0POWkVrg', out: 'salon-main', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.88 } },
  { id: 'wmS0POWkVrg', out: 'salon-main-wide', ratio: [16, 10], cx: 0.5, cy: 0.55, tone: { sat: 0.88 }, width: 2400 },
  { id: 'QjUsb_ir3II', out: 'salon-detail', ratio: [4, 3], cx: 0.5, cy: 0.5, tone: { sat: 0.9 } },
  { id: 'gI9rvJK61L8', out: 'salon-products', ratio: [4, 5], cx: 0.42, cy: 0.5, tone: { sat: 0.9 } },
  { id: 'EIk0I03OrEo', out: 'salon-mirror', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.9 } },

  // ---- Style images (スタイルイメージ). 4:5, after-only. Stock photographs — NOT TRUNK's work,
  // never paired with a "before". Written to src/assets/works/ so the content collection can reference them.
  { id: 'HjxY9EE9eVY', out: 'works/long-light', ratio: [4, 5], cx: 0.5, cy: 0.62, zoom: 1.25, tone: { sat: 0.9 } },
  { id: '0NN4f10YE5g', out: 'works/medium-profile', ratio: [4, 5], cx: 0.45, cy: 0.45, zoom: 1.0, tone: { sat: 0.9 } },
  { id: '0b_7r_dNjFs', out: 'works/long-wave', ratio: [4, 5], cx: 0.5, cy: 0.55, zoom: 1.0, tone: { sat: 0.7 } },
  { id: 'Phz4l-BWJnY', out: 'works/bob-window', ratio: [4, 5], cx: 0.5, cy: 0.45, zoom: 1.0, tone: { sat: 0.86 } },
  { id: 'B6urSV4bhLA', out: 'works/short-layer', ratio: [4, 5], cx: 0.45, cy: 0.42, zoom: 1.0, tone: { sat: 0.88 } },
  { id: 'qMclM6hzlCI', out: 'works/color-gradation', ratio: [4, 5], cx: 0.5, cy: 0.5, zoom: 1.0, tone: { sat: 0.9 } },
  { id: '-67sdrvMjx4', out: 'works/medium-layer', ratio: [4, 5], cx: 0.42, cy: 0.42, zoom: 1.0, tone: { sat: 0.7 } },
  { id: 'bm-ySgfMeAc', out: 'works/mens-part', ratio: [4, 5], cx: 0.5, cy: 0.38, zoom: 1.0, tone: { sat: 0.68 } },
  { id: 'n4KewLKFOZw', out: 'works/mens-short', ratio: [4, 5], cx: 0.5, cy: 0.5, zoom: 1.0, tone: { sat: 0.95 } },
  { id: 'lxsduAdWXy4', out: 'works/perm-curl', ratio: [4, 5], cx: 0.5, cy: 0.45, zoom: 1.0, tone: { sat: 0.74 } },
  { id: 'G9f4Enb8XVM', out: 'works/straight-long', ratio: [4, 5], cx: 0.5, cy: 0.45, zoom: 1.0, tone: { sat: 0.88, bright: 1.04 } },
  { id: 'Defp8o9qtJQ', out: 'works/short-fringe', ratio: [4, 5], cx: 0.45, cy: 0.5, zoom: 1.0, tone: { sat: 0.74 } },
];

// `node scripts/process-photos.mjs works` → only the works/ jobs (keeps the other files' mtimes untouched).
const only = process.argv[2];
const selected = only ? jobs.filter((j) => j.out.startsWith(only + '/') || j.out === only || only.split(',').includes(j.out)) : jobs;

await mkdir(OUT, { recursive: true });

for (const job of selected) {
  const src = path.join(RAW, `${job.id}.jpg`);
  const meta = await sharp(src).metadata();
  const W = meta.width, H = meta.height;
  const [rw, rh] = job.ratio;
  const target = rw / rh;
  let cw = W, ch = Math.round(W / target);
  if (ch > H) { ch = H; cw = Math.round(H * target); }
  const zoom = job.zoom ?? 1;
  cw = Math.round(cw / zoom); ch = Math.round(ch / zoom);
  const cx = (job.cx ?? 0.5) * W, cy = (job.cy ?? 0.5) * H;
  let left = Math.round(cx - cw / 2), top = Math.round(cy - ch / 2);
  left = Math.max(0, Math.min(W - cw, left));
  top = Math.max(0, Math.min(H - ch, top));
  const width = job.width ?? 2000;
  const outPath = job.out.startsWith('works/') ? path.join('src/assets', `${job.out}.jpg`) : path.join(OUT, `${job.out}.jpg`);
  await mkdir(path.dirname(outPath), { recursive: true });
  let img = sharp(src).rotate().extract({ left, top, width: cw, height: ch }).resize({ width, withoutEnlargement: true });
  img = grade(img, job.tone);
  await img.jpeg({ quality: 88, mozjpeg: true }).toFile(outPath);
  const o = await sharp(outPath).metadata();
  console.log(`${job.out}.jpg  ${o.width}x${o.height}  (crop ${cw}x${ch} @${left},${top} from ${W}x${H})`);
}
