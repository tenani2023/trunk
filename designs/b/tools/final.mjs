// 提出用の静止画：SP/PC の最初の画面（開幕のあと）、ページ全体、動きを抑えた版。
//   node designs/b/tools/final.mjs <base> <outDir>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const [base, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const info = await (await fetch(new URL('/build-info.json', base))).json().catch(() => null);
const shots = [];
for (const kind of ['sp', 'pc']) {
  const sp = kind === 'sp';
  const vp = sp ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  for (const reduce of [false, true]) {
    const browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: sp ? 2 : 1, isMobile: sp, hasTouch: sp, locale: 'ja-JP', reducedMotion: reduce ? 'reduce' : 'no-preference' });
    const page = await ctx.newPage();
    await page.goto(new URL('/', base).href, { waitUntil: 'load' });
    await sleep(reduce ? 1500 : 5200);
    const tag = `${kind}${reduce ? '-reduced' : ''}`;
    await page.screenshot({ path: path.join(out, `${tag}-fv.png`) }); shots.push(`${tag}-fv.png`);
    // ページ全体（各面を順に通してから。止まる面は全体画像では縦に並ぶ）
    const H = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < H; y += vp.height * 0.6) { await page.evaluate((y) => scrollTo(0, y), y); await sleep(reduce ? 60 : 260); }
    await page.evaluate(() => scrollTo(0, 0)); await sleep(800);
    await page.screenshot({ path: path.join(out, `${tag}-full.png`), fullPage: true }); shots.push(`${tag}-full.png`);
    await browser.close();
  }
}
writeFileSync(path.join(out, 'shots.json'), JSON.stringify({ base, build: info, shots, at: new Date().toISOString() }, null, 2));
console.log(shots.join('\n'));
