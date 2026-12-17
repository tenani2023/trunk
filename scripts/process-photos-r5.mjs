// R5 demo photo set: crops, one shared grade, and contact sheets.
//
// Originals (Pexels, see docs/R5_PHOTO_SOURCES.md) live in src/assets/photos/_raw/r5/ and are
// NOT tracked by git. This script writes the graded working files to src/assets/photos/r5/
// (tracked) and, with --sheets, contact sheets to docs/review/r5/photos/ (untracked).
//
//   node scripts/process-photos-r5.mjs            # process all jobs
//   node scripts/process-photos-r5.mjs --sheets   # process + before/after contact sheets
//   node scripts/process-photos-r5.mjs --only=style-bob-01,hero-long-wind
//
// The look we are matching: one studio, charcoal-to-mid-grey seamless backdrops, black / grey /
// white wardrobe, soft directional key light, skin kept natural. The grade below only nudges the
// sources toward that: slightly cooler-than-tungsten neutral white balance, gentle desaturation,
// a little contrast and a small black lift (matte, not faded). No skin smoothing, no retouching.

import sharp from 'sharp';
import { mkdir, access } from 'node:fs/promises';
import path from 'node:path';

const RAW = 'src/assets/photos/_raw/r5';
const OUT = 'src/assets/photos/r5';
const SHEETS = 'docs/review/r5/photos';
const LONG_EDGE = 2400;
const QUALITY = 86;

/** Shared "R5 grade". Per-job `tone` overrides any of these. */
const BASE_TONE = {
  sat: 0.86, // global saturation multiplier (0 = monochrome)
  temp: 0, // + warmer (R up, B down), − cooler. 1.0 ≈ ±3% channel gain
  tint: 0, // + magenta (G down), − green
  contrast: 1.05, // slope around mid-grey
  lift: 6, // black lift in 8-bit levels (matte toe)
  bright: 1.0, // overall brightness multiplier
};

function grade(img, tone = {}) {
  const t = { ...BASE_TONE, ...tone };
  const w = 0.03 * t.temp;
  const g = 0.02 * t.tint;
  // contrast around 128, then lift blacks: y = (1 - l/255) * (c*x + 128(1-c)) + l
  const k = 1 - t.lift / 255;
  const a = t.contrast * k;
  const b = 128 * (1 - t.contrast) * k + t.lift;
  let p = img
    .recomb([
      [1 + w, 0, 0],
      [0, 1 - g, 0],
      [0, 0, 1 - w],
    ])
    .modulate({ saturation: t.sat, brightness: t.bright })
    .linear(a, b);
  return p;
}

/**
 * @typedef {Object} Job
 * @property {string} out     output name without extension
 * @property {string} id      Pexels photo id (raw file: pexels-<id>.jpg)
 * @property {string} kind    hero | style | staff | space | detail
 * @property {[number, number]} ratio  output aspect ratio w:h
 * @property {number} [cx]    crop centre x in the source (0..1)
 * @property {number} [cy]    crop centre y in the source (0..1)
 * @property {number} [zoom]  1 = largest crop of that ratio; >1 zooms in
 * @property {object} [tone]  overrides of BASE_TONE
 */

/** @type {Job[]} */
export const jobs = [
  // ---------------------------------------------------------------- hero (full-screen capable)
  { out: 'hero-long-wind', id: '26760740', kind: 'hero', ratio: [4, 5], cx: 0.5, cy: 0.46, tone: { temp: -0.6, sat: 0.84 } },
  { out: 'hero-long-wind-tall', id: '26760740', kind: 'hero', ratio: [9, 16], cx: 0.5, cy: 0.53, zoom: 1.07, tone: { temp: -0.6, sat: 0.84 } },
  { out: 'hero-back-long', id: '29254098', kind: 'hero', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { temp: -0.3 } },
  { out: 'hero-back-long-tall', id: '29254098', kind: 'hero', ratio: [9, 16], cx: 0.5, cy: 0.5, tone: { temp: -0.3 } },
  { out: 'hero-short-wide', id: '26951489', kind: 'hero', ratio: [16, 9], cx: 0.5, cy: 0.5, tone: { temp: 0.2 } },
  { out: 'hero-mens', id: '20279543', kind: 'hero', ratio: [4, 5], cx: 0.5, cy: 0.42, tone: { temp: 0.2 } },
  { out: 'hero-bob-wide', id: '34685023', kind: 'hero', ratio: [16, 9], cx: 0.5, cy: 0.5, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'hero-shoji-wide', id: '14430782', kind: 'hero', ratio: [16, 9], cx: 0.5, cy: 0.5, tone: { sat: 0.7, temp: 0.2 } },

  // ---------------------------------------------------------------- style
  { out: 'style-short-01', id: '26951487', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.42, tone: { temp: 0.2 } },
  { out: 'style-short-02', id: '26951488', kind: 'style', ratio: [4, 5], cx: 0.45, cy: 0.42, tone: { temp: 0.2 } },
  { out: 'style-bob-01', id: '4927365', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.45, tone: { sat: 0.82, temp: 0.4, bright: 0.97 } },
  { out: 'style-bob-02', id: '34684996', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.5, zoom: 1.12, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'style-bob-03', id: '34685017', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.42, zoom: 1.1, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'style-bob-04', id: '20304296', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.4, tone: { sat: 0.8, temp: 0.3, bright: 0.97 } },
  { out: 'style-medium-01', id: '31599627', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0, temp: 0.4, lift: 8, bright: 0.96 } },
  { out: 'style-medium-02', id: '10745861', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.78, temp: 0.1, bright: 0.96 } },
  { out: 'style-medium-03', id: '11016914', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.6, zoom: 1.2, tone: { sat: 0.78, temp: -0.7 } },
  { out: 'style-long-01', id: '26760722', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.46, tone: { temp: -0.6, sat: 0.84 } },
  { out: 'style-long-02', id: '23024993', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { temp: 0.3 } },
  { out: 'style-perm-01', id: '25950554', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.48, tone: { temp: 0.5, sat: 0.84 } },
  { out: 'style-perm-02', id: '28802066', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.42, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'style-perm-03', id: '4584409', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.42, tone: { temp: 0.3, tint: 0.4, sat: 0.8 } },
  { out: 'style-color-01', id: '10483489', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.52, tone: { temp: 0.3, sat: 0.84 } },
  { out: 'style-color-02', id: '7703309', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { temp: -0.8, sat: 0.8 } },
  { out: 'style-mens-01', id: '20359839', kind: 'style', ratio: [4, 5], cx: 0.42, cy: 0.33, zoom: 1.7, tone: { temp: 0.3 } },
  { out: 'style-mens-02', id: '7956486', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.35, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'style-mens-03', id: '15799468', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.4, tone: { temp: 0.3, sat: 0.8 } },
  { out: 'style-mens-04', id: '4016611', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.4, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'style-mens-05', id: '4041087', kind: 'style', ratio: [4, 5], cx: 0.5, cy: 0.45, tone: { temp: 1.3, sat: 0.72 } },

  // ---------------------------------------------------------------- staff (demo profiles; all clearly placeholders)
  { out: 'staff-01', id: '20051635', kind: 'staff', ratio: [4, 5], cx: 0.5, cy: 0.33, zoom: 1.25, tone: { temp: 0.3 } },
  { out: 'staff-02', id: '31191758', kind: 'staff', ratio: [4, 5], cx: 0.5, cy: 0.42, zoom: 1.08, tone: { temp: 0.2, bright: 0.88, contrast: 1.07, sat: 0.8 } },
  { out: 'staff-03', id: '30120552', kind: 'staff', ratio: [4, 5], cx: 0.5, cy: 0.42, zoom: 1.08, tone: { temp: 0.5, sat: 0.8 } },
  { out: 'staff-04', id: '28446958', kind: 'staff', ratio: [4, 5], cx: 0.5, cy: 0.41, zoom: 1.9, tone: { temp: 0.4 } },

  // ---------------------------------------------------------------- space
  { out: 'space-concrete', id: '29078961', kind: 'space', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.7, temp: 0.3 } },
  { out: 'space-chairs', id: '18641848', kind: 'space', ratio: [4, 5], cx: 0.5, cy: 0.6, tone: { sat: 0.72, temp: 0.2, bright: 0.96 } },
  { out: 'space-mirror', id: '8987437', kind: 'space', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.7, temp: 0.2, bright: 0.96 } },
  { out: 'space-shoji', id: '32911574', kind: 'space', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.72, temp: -0.2 } },
  { out: 'space-light-wall', id: '33143525', kind: 'space', ratio: [4, 5], cx: 0.55, cy: 0.33, zoom: 1.35, tone: { sat: 0.58, temp: -1.2 } },
  { out: 'space-floor-light', id: '8101097', kind: 'space', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.5, temp: 0.3 } },

  // ---------------------------------------------------------------- detail
  { out: 'detail-comb-part', id: '11262382', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0, temp: 0.4, lift: 8 } },
  { out: 'detail-cut', id: '3993453', kind: 'detail', ratio: [4, 5], cx: 0.55, cy: 0.5, tone: { sat: 0.72, temp: 0.1 } },
  { out: 'detail-scissors', id: '6487885', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.7, temp: -0.9 } },
  { out: 'detail-comb-light', id: '6487878', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.7, temp: -0.9 } },
  { out: 'detail-tools', id: '7465903', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.5, tone: { sat: 0.6, temp: 0.2 } },
  { out: 'detail-bottle', id: '7006153', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.6, temp: -1.0 } },
  { out: 'detail-bottles', id: '11560696', kind: 'detail', ratio: [4, 5], cx: 0.5, cy: 0.55, tone: { sat: 0.78, temp: 0.1 } },
];

function cropBox(w, h, [rw, rh], cx = 0.5, cy = 0.5, zoom = 1) {
  let cw, ch;
  if (w / h > rw / rh) {
    ch = h;
    cw = (h * rw) / rh;
  } else {
    cw = w;
    ch = (w * rh) / rw;
  }
  cw = Math.round(cw / zoom);
  ch = Math.round(ch / zoom);
  const left = Math.min(Math.max(0, Math.round(cx * w - cw / 2)), w - cw);
  const top = Math.min(Math.max(0, Math.round(cy * h - ch / 2)), h - ch);
  return { left, top, width: cw, height: ch };
}

async function cropped(job) {
  const file = path.join(RAW, `pexels-${job.id}.jpg`);
  const meta = await sharp(file).metadata();
  const box = cropBox(meta.width, meta.height, job.ratio, job.cx, job.cy, job.zoom);
  const scale = Math.min(1, LONG_EDGE / Math.max(box.width, box.height));
  return sharp(file)
    .rotate()
    .extract(box)
    .resize(Math.round(box.width * scale), Math.round(box.height * scale), { kernel: 'lanczos3' });
}

async function processJob(job) {
  const img = grade(await cropped(job), job.tone);
  const out = path.join(OUT, `${job.out}.jpg`);
  // sharp drops EXIF/XMP/ICC unless withMetadata() is called; output is sRGB.
  await img.jpeg({ quality: QUALITY, mozjpeg: true, chromaSubsampling: '4:2:0' }).toFile(out);
  return out;
}

async function sheet(list, file, graded, title) {
  const W = 300;
  const H = 375 + 22;
  const cols = 8;
  const tiles = [];
  for (const [i, job] of list.entries()) {
    let img = await cropped(job);
    if (graded) img = grade(img, job.tone);
    const buf = await img.resize(W, 375, { fit: 'contain', background: '#1c1c1c' }).toBuffer();
    const x = (i % cols) * W;
    const y = 40 + Math.floor(i / cols) * H;
    tiles.push({ input: buf, left: x, top: y });
    tiles.push({
      input: Buffer.from(
        `<svg width="${W}" height="22"><rect width="100%" height="100%" fill="#111"/><text x="6" y="15" font-size="13" fill="#ddd" font-family="Arial">${job.out}</text></svg>`,
      ),
      left: x,
      top: y + 375,
    });
  }
  const rows = Math.ceil(list.length / cols);
  tiles.push({
    input: Buffer.from(
      `<svg width="${cols * W}" height="40"><text x="10" y="27" font-size="20" fill="#eee" font-family="Arial">${title}</text></svg>`,
    ),
    left: 0,
    top: 0,
  });
  await sharp({ create: { width: cols * W, height: 40 + rows * H, channels: 3, background: '#2a2a2a' } })
    .composite(tiles)
    .jpeg({ quality: 82 })
    .toFile(file);
  return file;
}

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const selected = only ? jobs.filter((j) => only.includes(j.out)) : jobs;

await mkdir(OUT, { recursive: true });
for (const job of selected) {
  try {
    await access(path.join(RAW, `pexels-${job.id}.jpg`));
  } catch {
    console.error(`missing original for ${job.out} (pexels-${job.id}.jpg) — see docs/R5_PHOTO_SOURCES.md`);
    process.exitCode = 1;
    continue;
  }
  console.log('wrote', await processJob(job));
}

if (args.includes('--sheets')) {
  await mkdir(SHEETS, { recursive: true });
  console.log('sheet', await sheet(jobs, path.join(SHEETS, 'contact-before.jpg'), false, 'R5 photo set — BEFORE grade (same crops)'));
  console.log('sheet', await sheet(jobs, path.join(SHEETS, 'contact-after.jpg'), true, 'R5 photo set — AFTER grade'));
  for (const kind of ['hero', 'style', 'staff', 'space', 'detail']) {
    const list = jobs.filter((j) => j.kind === kind);
    console.log('sheet', await sheet(list, path.join(SHEETS, `contact-${kind}.jpg`), true, `R5 — ${kind} (graded)`));
  }
}
