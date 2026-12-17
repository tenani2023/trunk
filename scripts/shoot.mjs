// 画面の静止画を撮る（R4: scripts/review-capture.mjs から使う）
// node scripts/shoot.mjs <base> <outDir> <prefix> <pages,comma> <vps: 375x667,390x844,1440x900> [--full] [--reduce] [--cold] [--webkit] [--wait=ms] [--scroll=y]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, webkit } = require('@playwright/test');
const [base, out, prefix, pagesArg, vpArg, ...flags] = process.argv.slice(2);
const has = (f) => flags.includes(f); const val = (k, d) => (flags.find((f) => f.startsWith(k + '='))?.split('=')[1] ?? d);
const fs = require('fs'); fs.mkdirSync(out, { recursive: true });
const browser = await (has('--webkit') ? webkit : chromium).launch();
for (const vp of vpArg.split(',')) {
  const [w, h] = vp.split('x').map(Number);
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: w < 900 ? 2 : 1, isMobile: w < 900 && !has('--webkit'), hasTouch: w < 900, locale: 'ja-JP', reducedMotion: has('--reduce') ? 'reduce' : 'no-preference' });
  if (!has('--cold')) { const p = await ctx.newPage(); await p.goto(base + '/', { waitUntil: 'load' }); await p.mouse.move(3, 3); await p.waitForTimeout(3600); await p.close(); }
  for (const pg of pagesArg.split(',')) {
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await page.goto(base + pg, { waitUntil: 'networkidle' });
    await page.waitForTimeout(+val('--wait', 2200));
    const name = `${prefix === '-' ? '' : prefix}${pg === '/' ? 'top' : pg.slice(1).replace(/[\/?=&]/g, '-')}-${w}x${h}`;
    if (val('--scroll', null)) { await page.evaluate((y) => window.scrollTo(0, +y), val('--scroll')); await page.waitForTimeout(1200); }
    if (has('--full')) {
      // walk the page slowly so lazy images and reveals settle, then shoot
      await page.evaluate(async () => { const H = document.documentElement.scrollHeight; for (let y = 0; y < H; y += Math.round(innerHeight * 0.6)) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 260)); } scrollTo(0, H); await new Promise((r) => setTimeout(r, 600)); });
      await page.evaluate(() => document.querySelectorAll('[data-reveal]').forEach((e) => e.classList.add('is-in')));
      await page.evaluate(async () => { scrollTo(0, 0); await new Promise((r) => setTimeout(r, 700)); });
      await page.addStyleTag({ content: '.rbar,.skip-link{display:none!important}.header:not(.header--overlay){position:relative!important}.header--overlay{position:absolute!important;left:0;right:0}' });
      await page.screenshot({ path: `${out}/${name}-full.png`, fullPage: true });
    } else {
      await page.screenshot({ path: `${out}/${name}.png` });
    }
    const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    console.log(name, ov > 0 ? `OVERFLOW ${ov}` : '', errs.length ? 'ERR ' + errs.join(' | ') : '');
    await page.close();
  }
  await ctx.close();
}
await browser.close();
