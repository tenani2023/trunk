/** D案の表示用の整形（データは本体の src/data・src/lib を使う） */
import { getWorks, workPrice, workMinutes, formatYen, coverOf, type Work } from '@/lib/works';
import { getStaff } from '@/data/staff';
import { getHairstyle, getTreatment } from '@/data/works';

/** 索引の語。髪型（長さ）と、パーマ・カラー（施術）を一つの索引に並べる */
export const indexKeys = [
  { id: 'short', en: 'Short', ja: 'ショート' },
  { id: 'bob', en: 'Bob', ja: 'ボブ' },
  { id: 'medium', en: 'Medium', ja: 'ミディアム' },
  { id: 'long', en: 'Long', ja: 'ロング' },
  { id: 'perm', en: 'Perm', ja: 'パーマ' },
  { id: 'color', en: 'Colour', ja: 'カラー' },
  { id: 'mens', en: "Men's", ja: 'メンズ' },
] as const;
export type IndexId = (typeof indexKeys)[number]['id'];

export const keysOf = (w: Work): IndexId[] => {
  const k: IndexId[] = [];
  if (['short', 'bob', 'medium', 'long', 'mens'].includes(w.data.hairstyle)) k.push(w.data.hairstyle as IndexId);
  if (w.data.treatments.includes('perm')) k.push('perm');
  if (w.data.treatments.includes('color') || w.data.treatments.includes('bleach')) k.push('color');
  return k;
};

export async function indexGroups() {
  const works = await getWorks();
  return indexKeys.map((k) => ({ ...k, works: works.filter((w) => keysOf(w).includes(k.id)) }));
}

/** 写真の View Transition 名（一覧→詳細で同じ写真がつながる） */
export const vtName = (w: Work) => `w-${w.id}`;

export function workFacts(w: Work) {
  const p = workPrice(w);
  const min = workMinutes(w);
  const st = w.data.staffId ? getStaff(w.data.staffId) : undefined;
  return {
    style: getHairstyle(w.data.hairstyle),
    treatment: getTreatment(w.data.treatments[0]!),
    price: p ? formatYen(p) : null,
    minutes: min,
    staff: st,
    cover: coverOf(w),
  };
}

export const pad2 = (n: number) => String(n).padStart(2, '0');
/** 写真の焦点（object-position） */
export const focusOf = (w: Work) => coverOf(w).focus ?? '50% 35%';

/** 色の仕事（カラー・ブリーチ）だけは、一覧でも色で見せる */
export const isColour = (w: Work) => w.data.treatments.includes('color') || w.data.treatments.includes('bleach');

/**
 * 和文を文節に近い単位に分ける（Safari は word-break: auto-phrase に未対応のため、ことばの途中で改行しないように）。
 * 句読点の後・漢字やカタカナに続く助詞の後で区切る。
 */
const PARTICLE = 'をにがはのとでもへや';
const isKanjiKana = (c: string) => /[\u4e00-\u9fff\u30a0-\u30ff々ー]/.test(c);
export function phrases(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  const ch = [...s];
  for (let i = 0; i < ch.length; i++) {
    const c = ch[i]!, prev = ch[i - 1] ?? '', next = ch[i + 1] ?? '';
    cur += c;
    const brk = '、。」）'.includes(c) && !'、。」）'.includes(next)
      || (PARTICLE.includes(c) && isKanjiKana(prev) && next && !PARTICLE.includes(next) && !'、。'.includes(next));
    if (brk) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  return out;
}
