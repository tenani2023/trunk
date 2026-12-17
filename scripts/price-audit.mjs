// 料金表記の根拠を照合する（R3-F1）。
//   node scripts/price-audit.mjs [dist]
// - 施術事例・スタイルイメージの menu の品名がメニュー表に実在するか
// - 同じ料金を二重に数えていないか（例: グラデーション・ハイライト と カラー／ブリーチ、カット と メンズカット）
// - ビルドしたページの「料金の目安」「時間の目安」が、承認額またはメニュー表の合計と一致するか
// - トップの「はじめての方の目安」の組合せ金額が、メニュー表の合計と一致するか
// - 説明文の加算・割引の金額が、menu.ts の adjustments と一致するか
import fs from 'node:fs';
import path from 'node:path';

const dist = process.argv[2] ?? 'dist';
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
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

for (const f of fs.readdirSync('src/content/works').filter((f) => f.endsWith('.md'))) {
  const id = f.replace(/\.md$/, '');
  const md = fs.readFileSync(path.join('src/content/works', f), 'utf8');
  const menu = (md.match(/^menu: \[(.*)\]/m)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const approved = md.match(/approvedPrice:[\s\S]*?price: (\d+)/);
  for (const n of menu) if (!items.has(n)) issues.push(`${id}: メニュー表に無い品名「${n}」`);
  for (const [a, b] of overlaps) if (menu.includes(a) && menu.includes(b)) issues.push(`${id}: 「${a}」と「${b}」を重ねて数えている`);
  const list = menu.map((n) => items.get(n)).filter(Boolean);
  const expected = approved ? { price: +approved[1], from: false } : list.length === menu.length && list.length ? { price: list.reduce((s, i) => s + i.price, 0), from: list.some((i) => i.from) } : null;
  const minutes = list.length === menu.length && list.every((i) => i.minutes) ? list.reduce((s, i) => s + i.minutes, 0) : null;
  const htmlPath = path.join(dist, 'works', id, 'index.html');
  if (!fs.existsSync(htmlPath)) { issues.push(`${id}: ビルド結果が無い`); continue; }
  const t = text(fs.readFileSync(htmlPath, 'utf8'));
  const shown = t.match(/料金の目安 (¥[\d,]+〜?)/)?.[1] ?? null;
  const shownMin = t.match(/時間の目安 約 ?(\d+) ?分/)?.[1] ?? null;
  if ((expected ? yen(expected) : null) !== shown) issues.push(`${id}: 表示 ${shown} ≠ 根拠 ${expected ? yen(expected) : 'なし'}`);
  if (String(minutes ?? '') !== String(shownMin ?? '') && !/approvedMinutes/.test(md)) issues.push(`${id}: 時間 ${shownMin} ≠ 根拠 ${minutes}`);
  rows.push(`| ${id} | ${menu.join(' ＋ ')} | ${shown ?? '—'} | ${approved ? '担当の承認額' : 'メニュー表の合計'} | ${shownMin ? `約${shownMin}分` : '—'} |`);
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
// adjustments are written once (menu.ts) and rendered from there
for (const lit of ['+¥1,100', '−¥550']) {
  const raw = menuSrc.split('\n').filter((l) => l.includes(lit) && !l.trim().startsWith('//'));
  if (raw.length) issues.push(`menu.ts に金額「${lit}」が直書きされている（adjustments から作る）: ${raw[0].trim()}`);
}

console.log('| 掲載 | 品目 | 表示 | 根拠 | 時間 |\n|---|---|---|---|---|\n' + rows.join('\n'));
console.log(issues.length ? `\nISSUES (${issues.length})\n- ${issues.join('\n- ')}` : '\nprice-audit: issues 0');
process.exit(issues.length ? 1 : 0);
