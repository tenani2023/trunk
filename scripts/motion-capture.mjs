// 操作動画の撮影（R4・R5）。R5 の各案は data-r5="menu-open|menu-close|work-link|staff-link|reserve|nav" の目印で操作する。
//静止画では分からない動き（入場・スクロール・遷移・メニュー・予約バー・ホバー）を確かめる。
//   node scripts/motion-capture.mjs <baseUrl> <outDir> [--device sp|pc|both] [--prefix name-] [--reduce] [--frames]
// - Playwright の recordVideo（webm）で撮り、ffmpeg があれば mp4（H.264）に変換する。
// - --frames: 主要な瞬間（入場・遷移・メニュー）を 10fps のコマ送り画像（1枚の帳票）にする。評価用。
// - 各操作の時刻を <name>.timeline.json に残す（動画のどこで何をしたか）。
// - 撮影元のビルド情報（dist/build-info.json の commit）を動画と同じ名前の .json に記録する。
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, outDir, ...flags] = process.argv.slice(2);
if (!base || !outDir) { console.error('usage: motion-capture.mjs <baseUrl> <outDir> [--device sp|pc|both] [--prefix p-] [--reduce] [--frames]'); process.exit(1); }
const val = (k, d) => flags.find((f) => f.startsWith(k + '='))?.split('=')[1] ?? (flags.includes(k) ? flags[flags.indexOf(k) + 1] : d);
const device = val('--device', 'both');
const prefix = val('--prefix', '');
const reduce = flags.includes('--reduce');
const frames = flags.includes('--frames');
mkdirSync(outDir, { recursive: true });

const ffmpeg = (() => {
  for (const c of [process.env.FFMPEG, 'C:/ffmpeg/bin/ffmpeg.exe', 'ffmpeg']) {
    if (!c) continue;
    try { execFileSync(c, ['-version'], { stdio: 'ignore' }); return c; } catch {}
  }
  return null;
})();

let buildInfo = null;
try { buildInfo = await (await fetch(new URL('/build-info.json', base))).json(); } catch {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** smooth, human-like scroll (no jumps) */
async function glide(page, dy, ms = 1600) {
  await page.evaluate(async ({ dy, ms }) => {
    const y0 = scrollY, t0 = performance.now();
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    await new Promise((res) => { const step = (now) => { const t = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + dy * ease(t)); t < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
  }, { dy, ms });
}

async function run(kind) {
  const sp = kind === 'sp';
  const size = sp ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const name = `${prefix}${kind}${reduce ? '-reduced' : ''}`;
  const tmp = path.join(outDir, `.tmp-${name}`);
  rmSync(tmp, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference', recordVideo: { dir: tmp, size } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const timeline = [];
  const mark = (label) => timeline.push({ t: +((Date.now() - t0) / 1000).toFixed(2), label });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const snaps = [];
  const burst = async (label, ms = 1400, every = 100) => {
    if (!frames) return sleep(ms);
    const start = Date.now(); let i = 0;
    while (Date.now() - start < ms) { try { snaps.push({ label, i: i++, buf: await page.screenshot({ scale: "css", timeout: 2000 }) }); } catch { /* mid-navigation */ } await sleep(every); }
  };
  const tap = async (loc) => { await loc.scrollIntoViewIfNeeded(); await sleep(250); sp ? await loc.tap() : (await loc.hover(), await sleep(350), await loc.click()); };

  // 1. first view (cold, first visit)
  mark('トップを開く（初回）');
  await page.goto(new URL('/', base).href, { waitUntil: 'commit' });
  await burst('入場', 1800, 100);
  await sleep(500);
  // 2. scroll through the top page
  mark('トップをスクロール');
  const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  const stops = sp ? 9 : 6;
  for (let k = 0; k < stops; k++) { await glide(page, Math.min(H / stops, sp ? 760 : 820), 1400); await sleep(sp ? 650 : 550); }
  if (!sp) {
    // PC hovers on the way back up
    mark('PC：ホバー');
    await page.evaluate(() => scrollTo(0, 0)); await sleep(500);
    for (const sel of ['[data-r5="nav"] a', '[data-r5="reserve"]', '.header a[href="/works"]', '.cover__btn', '.cover__link']) { const l = page.locator(sel).first(); if (await l.count()) { await l.hover(); await sleep(700); } }
    await page.evaluate(() => document.querySelector('#feat-title')?.scrollIntoView({ block: 'start' })); await sleep(900);
    const cards = page.locator('[data-r5="work-link"], [data-r5="staff-link"], .feat a, .wcard a, .staff-card a').filter({ has: page.locator('img') });
    for (let k = 0; k < Math.min(3, await cards.count()); k++) { await cards.nth(k).hover(); await sleep(800); }
    await page.mouse.move(5, 5); await sleep(400);
  }
  // 3. menu (SP)
  if (sp) {
    await page.evaluate(() => scrollTo(0, 0)); await sleep(600);
    mark('メニューを開く'); await page.locator('[data-r5="menu-open"], [data-menu-open]').first().tap(); await burst('メニュー開', 900, 90);
    await sleep(500);
    mark('メニューを閉じる'); await page.locator('[data-r5="menu-close"], [data-menu-close]').first().tap(); await burst('メニュー閉', 700, 90);
    await sleep(400);
  }
  // 4. works list → detail → back
  mark('施術事例の一覧'); await page.goto(new URL('/works', base).href); await sleep(1200);
  await glide(page, sp ? 420 : 300, 900); await sleep(500);
  mark('一覧→詳細');
  const card = page.locator('[data-r5="work-link"], .wcard a').nth(1);
  if (sp) { await card.scrollIntoViewIfNeeded(); await sleep(300); await card.tap(); } else { await card.hover(); await sleep(400); await card.click(); }
  await burst('一覧→詳細', 1200, 80);
  await sleep(600); await glide(page, sp ? 700 : 500, 1400); await sleep(800);
  mark('詳細→一覧（戻る）'); await page.goBack(); await burst('戻る', 1000, 80); await sleep(600);
  // 5. staff list → detail
  mark('スタッフ一覧'); await page.goto(new URL('/staff', base).href); await sleep(1000);
  mark('スタッフ一覧→詳細');
  const st = page.locator('[data-r5="staff-link"], .staff-card a').nth(2);
  if (sp) { await st.scrollIntoViewIfNeeded(); await sleep(300); await st.tap(); } else { await st.hover(); await sleep(400); await st.click(); }
  await burst('スタッフ→詳細', 1200, 80);
  await sleep(900); await glide(page, sp ? 600 : 400, 1200); await sleep(700);
  // 6. revisit top (same session) and the reserve bar (SP)
  mark('トップへ戻る（再訪）'); await page.goto(new URL('/', base).href); await sleep(1200);
  if (sp) {
    mark('予約バーの出現'); await glide(page, 700, 1200); await burst('予約バー出現', 900, 90);
    mark('予約バーの退場（フッター）'); await page.evaluate(() => document.querySelector('#footer')?.scrollIntoView({ block: 'start', behavior: 'instant' })); await burst('予約バー退場', 700, 90);
  }
  mark('終了'); await sleep(600);
  const video = page.video();
  await ctx.close(); await browser.close();
  const webm = path.join(outDir, `${name}.webm`);
  renameSync(await video.path(), webm);
  rmSync(tmp, { recursive: true, force: true });
  let mp4 = null;
  if (ffmpeg) {
    mp4 = path.join(outDir, `${name}.mp4`);
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4]);
  }
  if (frames && snaps.length) await sheets(name, snaps, sp);
  writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify({ name, base, device: kind, viewport: size, reducedMotion: reduce, build: buildInfo, recordedAt: new Date().toISOString(), timeline, errors }, null, 2));
  console.log(name, mp4 ?? webm, errors.length ? `ERRORS ${errors.join(' | ')}` : '');
}

/** one contact sheet per labelled burst: frames left→right, 100ms apart */
async function sheets(name, snaps, sp) {
  const sharp = require('sharp');
  const groups = new Map();
  for (const s of snaps) groups.set(s.label, [...(groups.get(s.label) ?? []), s]);
  for (const [label, list] of groups) {
    const W = sp ? 195 : 360;
    const imgs = await Promise.all(list.slice(0, 16).map((s) => sharp(s.buf).resize({ width: W }).toBuffer()));
    const h = (await sharp(imgs[0]).metadata()).height;
    const cols = Math.min(8, imgs.length), rows = Math.ceil(imgs.length / cols);
    const comp = imgs.map((b, k) => ({ input: b, left: (k % cols) * (W + 6), top: Math.floor(k / cols) * (h + 6) }));
    const file = path.join(outDir, `${name}-frames-${label}.jpg`);
    await sharp({ create: { width: cols * (W + 6), height: rows * (h + 6), channels: 3, background: '#cfcfca' } }).composite(comp).jpeg({ quality: 80 }).toFile(file);
  }
}

for (const k of device === 'both' ? ['sp', 'pc'] : [device]) await run(k);
for (const f of readdirSync(outDir)) if (f.startsWith('.tmp-')) rmSync(path.join(outDir, f), { recursive: true, force: true });
