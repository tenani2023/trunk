// B の操作動画（Playwright の録画 → mp4）とコマ抜き。
//   node designs/b/tools/capture.mjs <base> <outDir> [sp|pc|both] [--reduce] [--fps=2]
// 流れ：トップ初回（開幕）→ 全体をスクロール → (PC) 目録でホバー・束をドラッグ / (SP) 目次の開閉・束をスワイプ
//       → 一覧 → 詳細（共有要素の遷移）→ 次の髪型の額 → 戻る → スタッフ一覧 → 詳細 → サロン（額がひらく）
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, outDir, dev = 'both', ...flags] = process.argv.slice(2);
const reduce = flags.includes('--reduce');
const fps = Number((flags.find((f) => f.startsWith('--fps=')) ?? '--fps=2').split('=')[1]);
const FF = 'C:/ffmpeg/bin/ffmpeg.exe';
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function glide(page, dy, ms) {
  await page.evaluate(async ({ dy, ms }) => {
    const y0 = scrollY, t0 = performance.now();
    const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
    await new Promise((res) => { const step = (now) => { const t = Math.min(1, (now - t0) / ms); scrollTo(0, y0 + dy * ease(t)); t < 1 ? requestAnimationFrame(step) : res(); }; requestAnimationFrame(step); });
  }, { dy, ms });
}
async function wheel(page, total, step = 120, gap = 28) {
  for (let s = 0; Math.abs(s) < Math.abs(total); s += step * Math.sign(total)) { await page.mouse.wheel(0, step * Math.sign(total)); await sleep(gap); }
}

async function run(kind) {
  const sp = kind === 'sp';
  const size = sp ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const name = `${kind}${reduce ? '-reduced' : ''}`;
  const tmp = path.join(outDir, `.tmp-${name}`);
  rmSync(tmp, { recursive: true, force: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference', recordVideo: { dir: tmp, size } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const timeline = [];
  const mark = (label) => { timeline.push({ t: +((Date.now() - t0) / 1000).toFixed(2), label }); };
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const tap = async (loc) => { await loc.scrollIntoViewIfNeeded(); await sleep(300); if (sp) await loc.tap(); else { await loc.hover(); await sleep(400); await loc.click(); } };

  mark('トップ（初回・開幕）');
  await page.goto(new URL('/?capture', base).href, { waitUntil: 'commit' });
  await sleep(4200);
  if (!sp) { mark('表紙でカーソル'); for (const [x, y] of [[900, 300], [700, 420], [1000, 500], [820, 380]]) { await page.mouse.move(x, y, { steps: 12 }); await sleep(250); } }
  mark('表紙：この写真を相談の束へ');
  const fk = page.locator('[data-fv-keep]');
  if (await fk.count()) { if (sp) await fk.tap(); else await fk.click(); await sleep(2200); }
  mark('トップを下へ');
  const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (sp) {
    let y = 0;
    while (y < H) { const d = Math.min(420, H - y); await glide(page, d, 900); y += d; await sleep(350); }
  } else {
    await page.mouse.move(720, 450);
    // 目録まで
    await wheel(page, 1700, 100, 26); await sleep(500);
    await wheel(page, 3200, 100, 26); await sleep(900);
    mark('PC：目録でホバー（写真が追従）');
    const rows = page.locator('.wl .il__row');
    await rows.first().scrollIntoViewIfNeeded(); await sleep(900);
    for (let k = 0; k < Math.min(6, await rows.count()); k++) { const bb = await rows.nth(k).boundingBox(); if (bb) await page.mouse.move(bb.x + bb.width * (0.3 + 0.08 * k), bb.y + bb.height / 2, { steps: 10 }); await sleep(450); }
    await page.mouse.move(1300, 120, { steps: 8 }); await sleep(400);
    mark('PC：束をドラッグ');
    const deck = page.locator('.dk__cards');
    await deck.scrollIntoViewIfNeeded(); await sleep(900);
    const db = await deck.boundingBox();
    if (db) { await page.mouse.move(db.x + db.width / 2, db.y + db.height / 2, { steps: 6 }); await page.mouse.down(); await page.mouse.move(db.x + db.width * 1.4, db.y + db.height / 2 - 20, { steps: 10 }); await page.mouse.up(); await sleep(1100); }
    await wheel(page, H, 120, 24); await sleep(800);
  }
  if (sp) {
    mark('SP：束をスワイプ');
    const deck = page.locator('.dk__cards');
    await page.evaluate(() => { const el = document.querySelector('.pp .dk'); const y = window.__b.naturalTop(el) - 160; window.__b.lenis ? window.__b.lenis.scrollTo(y, { immediate: true, force: true }) : scrollTo(0, y); }); await sleep(1500);
    const db = await deck.boundingBox();
    if (db) {
      const cdp = await ctx.newCDPSession(page);
      const pts = (x) => [{ x, y: db.y + db.height / 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(db.x + db.width * 0.5) });
      for (let i = 1; i <= 8; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(db.x + db.width * (0.5 - i * 0.08)) }); await sleep(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(1200);
    }
    mark('SP：目次の開閉');
    await page.locator('[data-r5="menu-open"]').first().tap(); await sleep(1500);
    const st = await page.evaluate(() => document.querySelector('[data-menu]').className);
    if (!st.includes('is-open')) errors.push('menu did not open: ' + st);
    await page.locator('[data-r5="menu-close"]').first().tap({ timeout: 5000 }).catch((e) => errors.push('menu close: ' + e.message.split('\n')[0]));
    await sleep(1100);
  }
  mark('一覧');
  await page.goto(new URL('/works', base).href); await sleep(1800);
  if (sp) { await glide(page, 1100, 1400); await sleep(500); await glide(page, 500, 1200); await sleep(600); }
  else { await page.mouse.move(720, 450); await wheel(page, 1000, 100, 30); await sleep(900); }
  mark('一覧→詳細（共有要素）');
  const card = page.locator('.wx [data-r5="work-link"]').nth(sp ? 4 : 3);
  if (sp) { await card.tap(); } else { const bb = await card.boundingBox(); await page.mouse.move(bb.x + bb.width * 0.35, bb.y + bb.height / 2, { steps: 12 }); await sleep(700); await page.mouse.click(bb.x + bb.width * 0.35, bb.y + bb.height / 2); }
  await sleep(2000);
  mark('相談の束に加える→束をひらく');
  const kb = page.locator('.wd__keep').first();
  await kb.scrollIntoViewIfNeeded(); await sleep(500);
  if (sp) await kb.tap(); else { await kb.hover(); await sleep(300); await kb.click(); }
  await sleep(1600);
  const fab = page.locator('[data-keep-open]');
  if (sp) await fab.tap(); else await fab.click();
  await sleep(1500);
  const tg = page.locator('[data-keep-tag]').nth(1);
  if (sp) await tg.tap(); else await tg.click();
  await sleep(900);
  const ex = page.locator('[data-keep-extra]').first();
  if (await ex.count()) { await ex.scrollIntoViewIfNeeded(); if (sp) await ex.tap(); else await ex.click(); await sleep(900); }
  mark('束→予約ページ（写真と印を引き継ぐ）');
  const kr = page.locator('[data-keep-reserve]');
  if (sp) await kr.tap(); else await kr.click();
  await sleep(4200);
  mark('（予約ページから戻る）');
  await page.goBack(); await sleep(1500);
  mark('詳細を下へ（次の髪型の額）');
  const H2 = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  if (sp) { let y = 0; while (y < H2 - 900) { await glide(page, 480, 900); y += 480; await sleep(300); } }
  else { await wheel(page, H2 - 600, 110, 26); await sleep(800); }
  mark('次の髪型へ（額→詳細）');
  const nx = page.locator('.ap__title[href]').last();
  await nx.scrollIntoViewIfNeeded().catch(() => {}); await sleep(600);
  if (sp) await nx.tap().catch(() => {}); else await nx.click().catch(() => {});
  await sleep(2000);
  mark('戻る'); await page.goBack(); await sleep(1800);
  mark('スタッフ一覧'); await page.goto(new URL('/staff', base).href); await sleep(1800);
  if (sp) { await glide(page, 900, 1300); await sleep(700); } else { await page.mouse.move(720, 450); await wheel(page, 900, 100, 30); await sleep(800); }
  mark('スタッフ→詳細（共有要素）');
  const st = page.locator('.sm .sm__go [data-r5="staff-link"]').first();
  await tap(st); await sleep(2200);
  mark('サロン（額がひらく）'); await page.goto(new URL('/salon', base).href); await sleep(1500);
  if (sp) { let y = 0; while (y < 1700) { await glide(page, 340, 800); y += 340; await sleep(200); } }
  else { await page.mouse.move(720, 450); await wheel(page, 2000, 90, 30); }
  await sleep(1200);
  mark('終了');
  const video = page.video();
  await ctx.close(); await browser.close();
  const webm = path.join(outDir, `${name}.webm`);
  renameSync(await video.path(), webm);
  rmSync(tmp, { recursive: true, force: true });
  const mp4 = path.join(outDir, `${name}.mp4`);
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-movflags', '+faststart', mp4]);
  rmSync(webm);
  const fdir = path.join(outDir, `frames-${name}`);
  rmSync(fdir, { recursive: true, force: true }); mkdirSync(fdir);
  execFileSync(FF, ['-y', '-loglevel', 'error', '-i', mp4, '-vf', `fps=${fps},scale=${sp ? 260 : 480}:-1`, path.join(fdir, '%04d.jpg')]);
  writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify({ name, base, viewport: size, reducedMotion: reduce, recordedAt: new Date().toISOString(), timeline, errors }, null, 2));
  console.log(name, mp4, errors.length ? `ERRORS ${errors.join(' | ')}` : 'no errors');
}
for (const k of dev === 'both' ? ['sp', 'pc'] : [dev]) await run(k);
