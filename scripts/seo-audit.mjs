// SEO / 公開前点検（R3-C）。dist/ を走査して、ページごとの title・description・h1・alt・noindex・canonical を確認する。
// 使い方: node scripts/seo-audit.mjs [distDir]
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
const dist = process.argv[2] ?? 'dist';
const files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.html')) files.push(p); } })(dist);
const pick = (s, re) => (s.match(re)?.[1] ?? '').trim();
const rows = [], issues = [];
for (const f of files) {
  const html = readFileSync(f, 'utf8');
  if (/http-equiv="refresh"/i.test(html)) continue; // 転送ページ
  const url = '/' + path.relative(dist, f).replace(/\\/g, '/').replace(/index\.html$/, '').replace(/\.html$/, '');
  const title = pick(html, /<title>([^<]*)<\/title>/);
  const desc = pick(html, /<meta name="description" content="([^"]*)"/);
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;
  const noindex = /<meta name="robots" content="noindex/.test(html);
  const canonical = pick(html, /<link rel="canonical" href="([^"]*)"/);
  const imgNoAlt = (html.match(/<img(?![^>]*\balt=)[^>]*>/g) ?? []).length;
  const ld = (html.match(/application\/ld\+json/g) ?? []).length;
  rows.push({ url, title, desc, h1, noindex, canonical, ld });
  if (!title) issues.push(`${url}: title が空`);
  if (!desc) issues.push(`${url}: description が空`);
  if (desc.length > 160) issues.push(`${url}: description が長い (${desc.length})`);
  if (url !== '/404' && h1 !== 1) issues.push(`${url}: h1 が ${h1} 個`);
  if (imgNoAlt) issues.push(`${url}: alt の無い img ${imgNoAlt}`);
}
const dup = (k) => { const m = new Map(); rows.forEach((r) => m.set(r[k], [...(m.get(r[k]) ?? []), r.url])); return [...m].filter(([v, u]) => v && u.length > 1); };
for (const [v, u] of dup('title')) issues.push(`title 重複「${v}」: ${u.join(', ')}`);
for (const [v, u] of dup('desc')) issues.push(`description 重複: ${u.join(', ')}`);
const robots = existsSync(path.join(dist, 'robots.txt')) ? readFileSync(path.join(dist, 'robots.txt'), 'utf8') : '(なし)';
const sitemap = existsSync(path.join(dist, 'sitemap.xml')) ? (readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').match(/<loc>/g) ?? []).length : -1;
// noindex のページを robots.txt で拒否すると noindex が読まれない（R3-F1）
const disallowAll = /^Disallow:\s*\/\s*$/m.test(robots);
if (disallowAll && rows.some((r) => r.noindex)) issues.push('robots.txt が全体を Disallow しているため、各ページの noindex を検索エンジンが読めない');
const noindexPaths = new Set(rows.filter((r) => r.noindex).map((r) => r.url));
if (sitemap > 0) {
  const locs = [...readFileSync(path.join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname.replace(/\/$/, '') || '/');
  for (const l of locs) if (noindexPaths.has(l)) issues.push(`sitemap に noindex のページ: ${l}`);
}
console.log(`pages: ${rows.length} / noindex: ${rows.filter((r) => r.noindex).length} / canonical: ${rows.filter((r) => r.canonical).length} / JSON-LD: ${rows.reduce((n, r) => n + r.ld, 0)}`);
console.log(`robots.txt: ${robots.trim().replace(/\n/g, ' | ')}`);
console.log(`sitemap.xml URLs: ${sitemap}`);
console.log(issues.length ? `issues (${issues.length}):\n - ` + issues.join('\n - ') : 'issues: 0');
process.exitCode = issues.length ? 1 : 0;
