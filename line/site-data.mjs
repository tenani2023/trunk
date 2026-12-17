/**
 * 公開サイトと同じ分類・スタッフ・メニューを読む（選択肢を二重管理しない）。
 * src/data/*.ts は Node 22.18+ の型除去（type stripping）でそのまま import できる。
 */
import { treatments, hairstyles, concerns, journalTopicIds, journalTopicLabel } from '../src/data/works.ts';
import { staff } from '../src/data/staff.ts';
import { menu } from '../src/data/menu.ts';

export { treatments, hairstyles, concerns, journalTopicIds, journalTopicLabel, staff, menu };

/** @param {string} id */
export const treatmentLabel = (id) => treatments.find((t) => t.id === id)?.label ?? id;
/** @param {string} id */
export const hairstyleLabel = (id) => hairstyles.find((h) => h.id === id)?.label ?? id;
/** @param {string} id */
export const concernLabel = (id) => concerns.find((c) => c.id === id)?.short ?? id;
/** @param {string} id */
export const staffById = (id) => staff.find((s) => s.id === id);
/** 呼びかけ用の短い名前（「水野 あおい」→「あおい」） @param {string} id */
export const staffShort = (id) => staffById(id)?.name.split(' ').pop() ?? id;

/** @param {string} name */
export function findMenuItem(name) {
  for (const c of menu) {
    const item = c.items.find((i) => i.name === name);
    if (item) return { ...item, categoryId: c.id };
  }
  return undefined;
}

/**
 * 施術 → 確認済みメニューの品名（候補表示用）。同じ品名は一度だけ数える（二重加算しない）。
 * 「その他」は品名が決まらないので候補を出さない（担当が金額を入れるか、載せない）。
 * @param {string[]} treatmentIds
 * @param {string} hairstyle
 */
export function proposeMenu(treatmentIds, hairstyle) {
  const mens = hairstyle === 'mens';
  /** @type {Record<string, string|null>} */
  const map = {
    cut: mens ? 'メンズカット' : 'カット',
    color: 'カラー（全体）',
    bleach: treatmentIds.includes('color') ? 'グラデーション・ハイライト' : 'ブリーチ（1回）',
    straight: '縮毛矯正',
    perm: mens ? 'メンズパーマ' : 'パーマ',
    treatment: 'トリートメント',
    spa: 'ヘッドスパ（20分）',
    other: null,
  };
  const names = [];
  let unknown = false;
  for (const t of treatmentIds) {
    const n = map[t];
    if (!n) { unknown = true; continue; }
    // カラー＋ブリーチは「グラデーション・ハイライト」1品に含まれるので、カラー（全体）と重ねない
    if (t === 'color' && treatmentIds.includes('bleach')) continue;
    if (!names.includes(n)) names.push(n);
  }
  const items = names.map((n) => findMenuItem(n)).filter(Boolean);
  if (!items.length) return { menu: [], price: null, minutes: null, unknown: true };
  const price = items.reduce((s, i) => s + i.price, 0);
  const minutes = items.every((i) => i.minutes) ? items.reduce((s, i) => s + (i.minutes ?? 0), 0) : null;
  return { menu: names, price: { price, from: items.some((i) => i.from) }, minutes, unknown };
}

export const yen = (p) => `¥${p.price.toLocaleString('ja-JP')}${p.from ? '〜' : ''}`;
