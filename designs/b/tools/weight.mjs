// 初回の転送量（SP 390×844、スクロールなし・最初の画面のまま 4 秒）と LCP。node designs/b/tools/weight.mjs <base>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');
const base = process.argv[2];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
const page = await ctx.newPage();
const sizes = new Map();
page.on('response', async (r) => { try { const b = await r.body(); sizes.set(r.url(), { n: b.length, t: r.headers()['content-type'] || '' }); } catch {} });
await page.goto(base, { waitUntil: 'load' });
await page.waitForTimeout(4000);
const lcp = await page.evaluate(() => new Promise((res) => { new PerformanceObserver((l) => { const e = l.getEntries().at(-1); res(e ? Math.round(e.startTime) : null); }).observe({ type: 'largest-contentful-paint', buffered: true }); setTimeout(() => res(null), 1000); }));
const by = {};
let total = 0;
for (const [, v] of sizes) { const k = v.t.split(';')[0].split('/')[0] + '/' + (v.t.split(';')[0].split('/')[1] || ''); by[k] = (by[k] || 0) + v.n; total += v.n; }
console.log(JSON.stringify({ totalKB: Math.round(total / 1024), requests: sizes.size, byType: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v / 1024)])), lcpMs: lcp }, null, 1));
await browser.close();
