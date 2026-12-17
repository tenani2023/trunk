// R5: 条件ごとの見え方を撮る（§14）。各案のトップ（と指定ページ）を 390×844 で:
//   slow-early   低速回線（Fast 3G 相当）で開いて 1.2 秒時点（写真・フォントが届く前の見え方）
//   slow-final   同じ条件で読み込み完了後
//   nofont       Web フォントを読ませない（代替書体での見え方）
//   nojs         JavaScript 無効
//   reduced      動き抑制
//   menu         メニューを開いた状態（data-r5="menu-open"）
//   revisit      同じセッションで2回目に開いたとき
//   webkit       WebKit
//   node scripts/shoot-conditions.mjs <baseUrl> <outDir> [pages=/]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require('@playwright/test');
const [base, out, pagesArg = '/'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const pages = pagesArg.split(',');
const vp = { width: 390, height: 844 };
const ctxOpts = { viewport: vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP' };
const nameOf = (pg, cond) => `${pg === '/' ? 'top' : pg.slice(1).replace(/[\/?=&]/g, '-')}-${cond}.png`;
const log = [];

const browser = await chromium.launch();
for (const pg of pages) {
  const url = new URL(pg, base).href;
  // slow network
  {
    const ctx = await browser.newContext(ctxOpts); const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
    const t0 = Date.now();
    await page.goto(url, { waitUntil: 'commit' });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(out, nameOf(pg, 'slow-early')) });
    await page.waitForLoadState('load', { timeout: 60000 }).catch(() => {});
    log.push(`${pg} slow: load ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, nameOf(pg, 'slow-final')) });
    await ctx.close();
  }
  // no web fonts
  {
    const ctx = await browser.newContext(ctxOpts); const page = await ctx.newPage();
    await page.route(/\.(woff2?|ttf|otf)(\?.*)?$/, (r) => r.abort());
    await page.goto(url, { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, nameOf(pg, 'nofont')) });
    await ctx.close();
  }
  // no JS
  {
    const ctx = await browser.newContext({ ...ctxOpts, javaScriptEnabled: false }); const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(out, nameOf(pg, 'nojs')) });
    const reserve = await page.locator('[data-r5="reserve"]').count();
    log.push(`${pg} nojs: reserve links ${reserve}`);
    await ctx.close();
  }
  // reduced motion
  {
    const ctx = await browser.newContext({ ...ctxOpts, reducedMotion: 'reduce' }); const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'networkidle' }); await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(out, nameOf(pg, 'reduced')) });
    await ctx.close();
  }
}
// menu open + revisit (top only)
{
  const ctx = await browser.newContext(ctxOpts); const page = await ctx.newPage();
  await page.goto(new URL('/', base).href, { waitUntil: 'networkidle' }); await page.waitForTimeout(2500);
  const btn = page.locator('[data-r5="menu-open"]').first();
  if (await btn.count()) { await btn.tap(); await page.waitForTimeout(1200); await page.screenshot({ path: path.join(out, 'top-menu.png') }); log.push('menu: opened'); }
  else log.push('menu: no [data-r5="menu-open"] on SP');
  await page.goto(new URL('/', base).href, { waitUntil: 'networkidle' }); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, 'top-revisit-0.4s.png') });
  await ctx.close();
}
await browser.close();
// WebKit
{
  const wk = await webkit.launch();
  const ctx = await wk.newContext({ ...ctxOpts, isMobile: false });
  const page = await ctx.newPage();
  for (const pg of pages) { await page.goto(new URL(pg, base).href, { waitUntil: 'networkidle' }); await page.waitForTimeout(2500); await page.screenshot({ path: path.join(out, nameOf(pg, 'webkit')) }); }
  await ctx.close(); await wk.close();
}
console.log(log.join('\n'));
