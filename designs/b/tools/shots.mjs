// 確認用の静止画（スクロール位置ごと）。
//   node designs/b/tools/shots.mjs <base> <outDir> <sp|pc|both> p=works,works/bob-window,... [steps=5] [--reduce] [--nojs]
// （Git Bash がスラッシュ始まりの引数を書き換えるため、パスは p= に先頭スラッシュなしで渡す。トップは p=top）
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, out, dev = 'both', ...rest] = process.argv.slice(2);
const paths = (rest.find((r) => r.startsWith('p=')) ?? 'p=top').slice(2).split(',').map((p) => (p === 'top' ? '/' : '/' + p));
const reduce = rest.includes('--reduce');
const nojs = rest.includes('--nojs');
const stepsArg = rest.find((r) => r.startsWith('steps='));
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const kind of dev === 'both' ? ['sp', 'pc'] : [dev]) {
  const sp = kind === 'sp';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: sp ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference', javaScriptEnabled: !nojs });
  for (const pagePath of paths) {
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(new URL(pagePath, base).href, { waitUntil: 'load' });
    await sleep(pagePath === '/' ? 3600 : 1800);
    const H = await page.evaluate(() => document.documentElement.scrollHeight);
    const vh = sp ? 844 : 900;
    const n = stepsArg ? Number(stepsArg.split('=')[1]) : Math.ceil(H / (vh * 0.5));
    const tag = pagePath.replace(/\W+/g, '_');
    for (let i = 0; i <= n; i++) {
      const y = Math.round((i * (H - vh)) / n);
      await page.evaluate((y) => window.scrollTo(0, y), y);
      await sleep(900);
      await page.screenshot({ path: path.join(out, `${kind}${tag}${reduce ? '-rm' : ''}${nojs ? '-nojs' : ''}-${String(i).padStart(2, '0')}.jpg`), quality: 70, type: 'jpeg' });
    }
    console.log(kind, pagePath, 'H', H, 'shots', n + 1, errs.length ? 'ERR ' + errs.join(' | ') : 'ok');
    await page.close();
  }
  await browser.close();
}
