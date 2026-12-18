// C 案の操作動画（評価用）。SP は指（タップ・横なぞり）、PC はマウス（ホバー・クリック）で、
// 入場 → 空間を歩く → 見回す → 作品へ飛び込む → 詳細で一歩さがる → 横に引く → 一覧 → スタッフ → 料金 を通しで撮る。
//   node designs/c/tools/record.mjs <baseUrl> <outDir> [--device sp|pc|both] [--reduce]
// 出力：<device>.mp4（H.264）、<device>.timeline.json、<device>-f/NNN.jpg（2fps のコマ）
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, out, ...flags] = process.argv.slice(2);
const val = (k, d) => (flags.includes(k) ? flags[flags.indexOf(k) + 1] : d);
const device = val('--device', 'both');
const reduce = flags.includes('--reduce');
const FF = 'C:/ffmpeg/bin/ffmpeg.exe';
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function glide(page, to, ms) {
  await page.evaluate(async ({ to, ms }) => {
    const y0 = scrollY, t0 = performance.now();
    const e = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    await new Promise((res) => { const st = (n) => { const t = Math.min(1, (n - t0) / ms); scrollTo(0, y0 + (to - y0) * e(t)); t < 1 ? requestAnimationFrame(st) : res(); }; requestAnimationFrame(st); });
  }, { to, ms });
}

async function run(kind) {
  const sp = kind === 'sp';
  const size = sp ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const name = `${kind}${reduce ? '-reduced' : ''}`;
  const tmp = path.join(out, `.tmp-${name}`);
  rmSync(tmp, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference', recordVideo: { dir: tmp, size } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  const tl = [];
  const mark = (l) => tl.push({ t: +((Date.now() - t0) / 1000).toFixed(2), label: l });
  const touchDrag = async (x0, y0, dx, steps = 14) => {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let k = 1; k <= steps; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * k) / steps, y: y0 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  mark('トップ（初回）'); await page.goto(new URL('/', base).href);
  await sleep(reduce ? 1500 : 5200);
  const vh = size.height;
  const offs = await page.evaluate(() => window.__walk?.offsets() ?? []);
  const n = Math.max(1, offs.length - 1);
  if (!sp) { await page.mouse.move(900, 500); await sleep(300); await page.mouse.move(500, 380, { steps: 30 }); await sleep(600); }
  mark('空間を歩く');
  for (let i = 1; i <= Math.min(n, 4); i++) {
    await glide(page, offs[i] ?? i * vh, 1500); await sleep(900);
    if (!sp && i === 2) { mark('PC：作品にホバー'); const h = page.locator('[data-stop="work"] [data-hit]').first(); const b = await h.boundingBox(); if (b) { await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.45, { steps: 25 }); await sleep(1400); await page.mouse.move(300, 450, { steps: 25 }); } }
    if (sp && i === 3) { mark('SP：横になぞって見回す'); await touchDrag(320, 420, -220); await sleep(900); await touchDrag(80, 420, 260); await sleep(1600); }
  }
  mark('相談から歩く');
  await glide(page, 0, 1600); await sleep(900);
  const ask = page.locator('[data-ask]').nth(1);
  if (await ask.count()) { if (sp) await ask.tap({ force: true }); else { await ask.hover({ force: true }); await sleep(300); await ask.click({ force: true }); } await sleep(3600); const nx = page.locator('[data-focus-step="1"]'); if (await nx.isVisible()) { await nx.click({ force: true }); await sleep(3000); } await page.locator('[data-focus-clear]').click({ force: true }).catch(() => {}); await sleep(800); }
  mark('気になる');
  await glide(page, offs[2] ?? vh, 1400); await sleep(1100);
  const kb = page.locator('[data-stop="work"] .keep').first();
  if (await kb.count()) { const b = await kb.boundingBox(); if (b) { if (sp) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); } await sleep(900); }
  mark('出口（選んだスタイル）');
  await glide(page, offs[offs.length - 1] ?? vh, 2600); await sleep(1800);
  mark('作品へ飛び込む');
  await glide(page, offs[2] ?? vh, 2400); await sleep(1200);
  const hit = page.locator('[data-stop="work"] [data-hit]').first();
  const bb = await hit.boundingBox();
  if (bb) { if (sp) await page.touchscreen.tap(bb.x + bb.width / 2, bb.y + bb.height / 2); else { await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 12 }); await sleep(500); await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); } }
  await sleep(3200);
  mark('詳細：一歩さがる'); await glide(page, vh * 0.95, 1800); await sleep(1200);
  await glide(page, vh * 1.8, 1600); await sleep(1100);
  await glide(page, vh * 3.2, 2000); await sleep(1000);
  mark('近いスタイルを横に引く');
  await page.evaluate(() => document.querySelector('[data-rail-drag]')?.scrollIntoView({ block: 'center' })); await sleep(1200);
  const rail = await page.locator('[data-rail-drag]').first().boundingBox();
  if (rail) {
    if (sp) { await touchDrag(rail.x + rail.width * 0.8, rail.y + rail.height * 0.4, -240); }
    else { await page.mouse.move(rail.x + rail.width * 0.7, rail.y + rail.height * 0.4, { steps: 10 }); await sleep(500); await page.mouse.down(); await page.mouse.move(rail.x + rail.width * 0.25, rail.y + rail.height * 0.4, { steps: 18 }); await page.mouse.up(); }
    await sleep(1800);
  }
  mark('戻る'); await page.goBack(); await sleep(2600);
  mark('スタイル一覧'); await page.goto(new URL('/works', base).href); await sleep(2200);
  if (!sp) {
    const rows = page.locator('.wx-a');
    for (let k = 0; k < 4; k++) { const b = await rows.nth(k).boundingBox(); if (b) { await page.mouse.move(b.x + b.width * 0.35, b.y + b.height / 2, { steps: 14 }); await sleep(650); } }
  }
  mark('長さで絞る'); await page.locator('[data-f="bob"]').click(); await sleep(1600); await page.locator('[data-f="all"]').click(); await sleep(1400);
  await glide(page, vh * 1.2, 1600); await sleep(800);
  mark('スタッフ'); await page.goto(new URL('/staff', base).href); await sleep(2200);
  await glide(page, vh * (sp ? 1.6 : 1.4), 2400); await sleep(900); await glide(page, vh * (sp ? 3.2 : 2.6), 2400); await sleep(1000);
  mark('料金：組み合わせ'); await page.goto(new URL('/menu', base).href); await sleep(1800);
  await page.evaluate(() => document.querySelector('[data-calc]')?.scrollIntoView({ block: 'center' })); await sleep(900);
  for (const t of ['カラー（全体）', 'トリートメント']) { await page.locator('.chip', { hasText: t }).first().click(); await sleep(1100); }
  await glide(page, vh * 2.2, 2000); await sleep(800);
  mark('フッター'); await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(1800);
  mark('終了');
  const video = page.video();
  await ctx.close(); await browser.close();
  const webm = await video.path();
  const mp4 = path.join(out, `${name}.mp4`);
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', '-movflags', '+faststart', mp4]);
  const fdir = path.join(out, `${name}-f`);
  rmSync(fdir, { recursive: true, force: true }); mkdirSync(fdir, { recursive: true });
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'fps=2,scale=' + (sp ? 390 : 720) + ':-1', path.join(fdir, '%03d.jpg')]);
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(path.join(out, `${name}.timeline.json`), JSON.stringify({ timeline: tl, errors }, null, 1));
  console.log(kind, 'done', tl.length, 'marks', errors.length ? 'ERRORS ' + errors.join(' | ') : 'no page errors', readdirSync(fdir).length, 'frames');
}
for (const k of device === 'both' ? ['sp', 'pc'] : [device]) await run(k);
