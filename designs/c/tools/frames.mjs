// C 案の確認用：トップを歩いたコマ、各ページ、作品への飛び込みを撮る（評価用。公開物ではない）。
//   node designs/c/tools/frames.mjs <baseUrl> <outDir> [--device sp|pc|both] [--only top|pages|fly] [--reduce]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, out, ...flags] = process.argv.slice(2);
const val = (k, d) => (flags.includes(k) ? flags[flags.indexOf(k) + 1] : d);
const device = val('--device', 'both');
const only = val('--only', 'all');
const reduce = flags.includes('--reduce');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run(kind) {
  const sp = kind === 'sp';
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: sp ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: sp ? 2 : 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); });
  const shot = (name) => page.screenshot({ path: path.join(out, `${kind}${reduce ? '-rm' : ''}-${name}.png`), timeout: 8000 }).catch((e) => console.log('shot fail', name, e.message.split('\n')[0]));
  if (only === 'all' || only === 'top') {
    await page.goto(new URL('/', base).href);
    await sleep(500); await shot('00-loader');
    await sleep(2200); await shot('01-intro');
    await sleep(2200); await shot('02-entry');
    const info = await page.evaluate(() => ({ h: document.documentElement.scrollHeight, cls: document.documentElement.className }));
    console.log(kind, info);
    const offs = await page.evaluate(() => window.__walk?.offsets() ?? []);
    for (let i = 1; i < offs.length; i++) {
      await page.evaluate((y) => window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y), offs[i]);
      await sleep(1500);
      await shot(`10-stop-${String(i).padStart(2, '0')}`);
      if (i === 2) { await page.evaluate((y) => window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y), (offs[i] + offs[i + 1]) / 2); await sleep(700); await shot('10-stop-02b-between'); }
    }
    // 相談から歩く
    const ask = page.locator('[data-ask]').first();
    if (await ask.count()) {
      await page.evaluate(() => window.__lenis ? window.__lenis.scrollTo(0, { immediate: true }) : scrollTo(0, 0)); await sleep(1200);
      await ask.click({ force: true }); await sleep(3200); await shot('15-ask');
      await page.locator('[data-focus-step="1"]').click({ force: true }).catch(() => {}); await sleep(2800); await shot('16-ask-next');
      await page.locator('[data-focus-clear]').click({ force: true }).catch(() => {}); await sleep(600);
      // 気になるを2点 → 出口で比較
      const offs2 = await page.evaluate(() => window.__walk?.offsets() ?? []);
      const ks = page.locator('[data-stop] .keep');
      for (const [k, si] of [[0, 2], [3, 6]]) {
        await page.evaluate((y) => window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y), offs2[si]); await sleep(1400);
        await ks.nth(k).click({ force: true }).catch(() => {}); await sleep(300);
      }
      await shot('17-toast');
      await page.evaluate((y) => window.__lenis ? window.__lenis.scrollTo(y, { immediate: true }) : scrollTo(0, y), offs2[offs2.length - 1]);
      await sleep(1800); await shot('18-exit-compare');
    }
    await page.evaluate(() => document.querySelector('#after')?.scrollIntoView()); await sleep(1600); await shot('20-after');
    await page.evaluate(() => scrollBy(0, innerHeight * 1.2)); await sleep(1600); await shot('21-after2');
    await page.evaluate(() => scrollBy(0, innerHeight * 1.2)); await sleep(1600); await shot('22-after3');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await sleep(1600); await shot('23-footer');
  }
  if (only === 'all' || only === 'fly') {
    await page.goto(new URL('/', base).href); await sleep(3500);
    await page.evaluate(() => { const o = window.__walk?.offsets() ?? []; window.__lenis ? window.__lenis.scrollTo(o[2], { immediate: true }) : scrollTo(0, o[2]); });
    await sleep(1600);
    const hit = page.locator('[data-stop="work"] [data-hit]').first();
    const box = await hit.boundingBox();
    console.log('hit box', box);
    if (box) {
      if (sp) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2); else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      for (let k = 0; k < 8; k++) { await sleep(220); await shot(`30-fly-${k}`); }
      await sleep(1200); await shot('31-detail');
    }
  }
  if (only === 'all' || only === 'pages') {
    for (const p of ['/works', '/works/bob-window', '/staff', '/staff/rin', '/menu', '/journal', '/journal/bob-how-short', '/salon', '/reserve']) {
      await page.goto(new URL(p, base).href); await sleep(1800);
      const nm = p.replace(/\//g, '_') || 'top';
      await shot(`40${nm}`);
      await page.evaluate(() => scrollBy(0, innerHeight * 0.9)); await sleep(1500);
      await shot(`41${nm}`);
      await page.evaluate(() => scrollBy(0, innerHeight * 1.1)); await sleep(1500);
      await shot(`42${nm}`);
    }
  }
  if (errs.length) console.log(kind, 'ERRORS', [...new Set(errs)].slice(0, 12));
  await browser.close();
}
for (const k of device === 'both' ? ['sp', 'pc'] : [device]) await run(k);
