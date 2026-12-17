// 料金表記の根拠を照合する（R3-F1）。
//   node scripts/price-audit.mjs [dist] [contentRoot]
//   contentRoot の既定は TRUNK_CONTENT_ROOT（LINE の隔離ビルドと同じ）→ ./src
// - 施術事例・スタイルイメージの menu の品名がメニュー表に実在するか
// - 同じ料金を二重に数えていないか（例: グラデーション・ハイライト と カラー／ブリーチ、カット と メンズカット）
// - ビルドしたページの「料金の目安」「時間の目安」が、担当の承認値（approvedPrice / approvedMinutes）または
//   メニュー表の合計と一致するか（「〜」の有無まで）
// - トップの「はじめての方の目安」の組合せ金額が、メニュー表の合計と一致するか
// - 加算・割引（menu.ts の adjustments）が、トップとメニューページに同じ金額で表示されているか
// frontmatter は YAML として読む（LINE が書く JSON 形式の値も YAML として正しく読める）。下書き（draft: true）は対象外。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const req = createRequire(createRequire(import.meta.url).resolve('astro/package.json'));
const yaml = req('js-yaml');

const dist = process.argv[2] ?? 'dist';
const contentRoot = process.argv[3] ?? process.env.TRUNK_CONTENT_ROOT ?? './src';
const menuSrc = fs.readFileSync('src/data/menu.ts', 'utf8');
const items = new Map();
for (const m of menuSrc.matchAll(/\{ name: '([^']+)', price: (\d+)(, from: true)?(?:, minutes: (\d+))?/g)) {
  items.set(m[1], { price: +m[2], from: !!m[3], minutes: m[4] ? +m[4] : null });
}
const overlaps = [
  ['グラデーション・ハイライト', 'ブリーチ（1回）'],
  ['グラデーション・ハイライト', 'カラー（全体）'],
  ['カット', 'メンズカット'],
  ['カット', 'カット（学生）'],
  ['パーマ', 'メンズパーマ'],
  ['カラー（全体）', 'リタッチ（根元）'],
];
const issues = [];
const rows = [];
const yen = (p) => `¥${p.price.toLocaleString('ja-JP')}${p.from ? '〜' : ''}`;
const signed = (n) => `${n < 0 ? '−' : '+'}¥${Math.abs(n).toLocaleString('ja-JP')}`;
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const frontmatter = (src) => {
  const m = src.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? yaml.load(m[1]) ?? {} : {};
};
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.mdx?$/.test(e.name) ? [path.join(dir, e.name)] : [])) : []);

const worksDir = path.join(contentRoot, 'content/works');
const files = walk(worksDir);
if (!files.length) issues.push(`事例が見つからない: ${worksDir}`);
for (const file of files) {
  const id = path.relative(worksDir, file).replace(/\\/g, '/').replace(/\.mdx?$/, '');
  const fm = frontmatter(fs.readFileSync(file, 'utf8'));
  if (fm.draft === true) continue;
  const menu = Array.isArray(fm.menu) ? fm.menu.map(String) : [];
  for (const n of menu) if (!items.has(n)) issues.push(`${id}: メニュー表に無い品名「${n}」`);
  for (const [a, b] of overlaps) if (menu.includes(a) && menu.includes(b)) issues.push(`${id}: 「${a}」と「${b}」を重ねて数えている`);
  const list = menu.map((n) => items.get(n)).filter(Boolean);
  const complete = list.length > 0 && list.length === menu.length;
  const ap = fm.approvedPrice;
  const expected = ap && typeof ap.price === 'number' ? { price: ap.price, from: ap.from === true } : complete ? { price: list.reduce((s, i) => s + i.price, 0), from: list.some((i) => i.from) } : null;
  const minutes = typeof fm.approvedMinutes === 'number' ? fm.approvedMinutes : complete && list.every((i) => i.minutes) ? list.reduce((s, i) => s + i.minutes, 0) : null;
  const htmlPath = path.join(dist, 'works', id, 'index.html');
  if (!fs.existsSync(htmlPath)) { issues.push(`${id}: ビルド結果が無い（${htmlPath}）`); continue; }
  const t = text(fs.readFileSync(htmlPath, 'utf8'));
  const shown = t.match(/料金の目安 (¥[\d,]+〜?)/)?.[1] ?? null;
  const shownMin = t.match(/時間の目安 約 ?(\d+) ?分/)?.[1] ?? null;
  if ((expected ? yen(expected) : null) !== shown) issues.push(`${id}: 料金 表示 ${shown ?? 'なし'} ≠ 根拠 ${expected ? yen(expected) : 'なし'}`);
  if (String(minutes ?? '') !== String(shownMin ?? '')) issues.push(`${id}: 時間 表示 ${shownMin ?? 'なし'} ≠ 根拠 ${minutes ?? 'なし'}`);
  rows.push(`| ${id} | ${menu.join(' ＋ ') || '—'} | ${shown ?? '—'} | ${ap ? '担当の承認額' : 'メニュー表の合計'} | ${shownMin ? `約${shownMin}分` : '—'} |`);
}

// top page combos
const guide = menuSrc.slice(menuSrc.indexOf('export const priceGuide'));
const top = text(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'));
for (const m of guide.matchAll(/\{ label: '([^']+)', items: \[([^\]]+)\] \}/g)) {
  const names = m[2].split(',').map((s) => s.trim().replace(/'/g, ''));
  const list = names.map((n) => items.get(n));
  if (list.some((i) => !i)) { issues.push(`トップ ${m[1]}: 品名が無い`); continue; }
  const exp = yen({ price: list.reduce((s, i) => s + i.price, 0), from: list.some((i) => i.from) });
  if (!top.includes(`${m[1]} ${exp}`)) issues.push(`トップ ${m[1]}: ${exp} が表示されていない`);
  rows.push(`| トップ「${m[1]}」 | ${names.join(' ＋ ')} | ${exp} | メニュー表の合計 | — |`);
}

// adjustments: the amounts in menu.ts must be what the built pages say, and must not be hard-coded elsewhere
const adj = {};
for (const m of menuSrc.matchAll(/(\w+): \{ amount: (-?\d+), label: '([^']+)' \}/g)) adj[m[1]] = { amount: +m[2], label: m[3] };
if (!Object.keys(adj).length) issues.push('menu.ts に adjustments が見つからない');
const menuPage = fs.existsSync(path.join(dist, 'menu/index.html')) ? text(fs.readFileSync(path.join(dist, 'menu/index.html'), 'utf8')) : '';
for (const [k, a] of Object.entries(adj)) {
  const s = signed(a.amount);
  if (!top.includes(s)) issues.push(`トップに加算・割引「${k} ${s}」が表示されていない`);
  if (!menuPage.includes(s)) issues.push(`メニューページに加算・割引「${k} ${s}」が表示されていない`);
  rows.push(`| 加算・割引「${a.label}」 | — | ${s} | menu.ts adjustments（トップ・メニューに表示） | — |`);
}
const nomination = items.get('指名料');
if (nomination && !top.includes(`指名料 ¥${nomination.price.toLocaleString('ja-JP')}`)) issues.push('トップの指名料がメニュー表と一致しない');
for (const line of menuSrc.split('\n')) {
  if (line.trim().startsWith('//') || /amount:/.test(line)) continue;
  if (/[+−-]¥\d/.test(line)) issues.push(`menu.ts に金額が直書きされている（adjustments から作る）: ${line.trim()}`);
}

console.log(`content: ${worksDir}（${files.length}件） / dist: ${dist}\n`);
console.log('| 掲載 | 品目 | 表示 | 根拠 | 時間 |\n|---|---|---|---|---|\n' + rows.join('\n'));
console.log(issues.length ? `\nISSUES (${issues.length})\n- ${issues.join('\n- ')}` : '\nprice-audit: issues 0');
process.exit(issues.length ? 1 : 0);
