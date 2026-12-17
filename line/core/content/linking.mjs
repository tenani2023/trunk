/**
 * コラムと事例・料金（メニュー）・スタッフの関連付け（R4-C）。
 *
 * 計算した関連を、生成する記事の frontmatter（relatedWorks・relatedMenu・authorId）に書き、理由を relationReasons に残す。
 *  - relatedWorks: 既存の関連（維持）→ 記事の材料にした事例 → 同じ施術・同じ悩みの実例。最大3件。
 *    デモ・スタイルイメージは、材料にした・既存の関連のときだけ（理由に「実例ではない」と書く）
 *  - relatedMenu: 話題の施術に対応する料金表の品名（src/data/menu.ts に実在するものだけ）、本文に出てくる品名、材料の事例で承認された品名
 *  - authorId: 答えを書いた担当（既存の手書き記事の更新なら元の執筆者）。確認者（reviewerId）は自動では付けない（実際に読んだ人だけ）
 * 新しい事実・料金は作らない（料金は料金表から引くだけ）。
 */
import { analyzeQuestion } from './text.mjs';
import { workClass, CLASS_LABEL } from './insights.mjs';
import { findMenuItem, menu as menuData, staffById, treatmentLabel, concernLabel, yen } from '../../site-data.mjs';

/** 施術 → 料金表の基本の品名 */
const TREATMENT_MENU = { cut: 'カット', color: 'カラー（全体）', bleach: 'ブリーチ（1回）', straight: '縮毛矯正', perm: 'パーマ', treatment: 'トリートメント', spa: 'ヘッドスパ（20分）' };
/** 概念 → 悩みID */
const CONCEPT_CONCERN = { くせ: 'frizz', パサつき: 'damage', ダメージ: 'damage', 赤み: 'tone', 色持ち: 'tone', 白髪: 'gray', 毛量: 'volume', 長さ: 'length', 朝: 'time' };

/**
 * @param {{ title: string, topics: string[], text: string, materialWorks?: string[], authorStaffId: string,
 *   existing?: { relatedWorks?: string[], relatedMenu?: string[], authorId?: string, source?: string } | null,
 *   works: any[], max?: number }} o
 * @returns {{ relatedWorks: string[], relatedMenu: string[], authorId: string, reasons: { works: Record<string,string>, menu: Record<string,string>, author: string } }}
 */
export function computeRelations({ title, topics, text, materialWorks = [], authorStaffId, existing = null, works, max = 3 }) {
  const concepts = analyzeQuestion(`${title} ${text}`).concepts;
  const concernIds = [...new Set(concepts.map((c) => CONCEPT_CONCERN[c]).filter(Boolean))];
  const live = new Map(works.map((w) => [w.slug, w]));
  /** @type {Map<string, {score: number, why: string[]}>} */
  const cand = new Map();
  const add = (slug, s, why) => {
    if (!live.has(slug)) return; // 取り下げ・撤回された事例にはつながない
    const c = cand.get(slug) ?? { score: 0, why: [] };
    c.score += s;
    c.why.push(why);
    cand.set(slug, c);
  };
  for (const slug of existing?.relatedWorks ?? []) add(slug, 10, '既存記事の関連事例（維持）');
  for (const slug of materialWorks) add(slug, 6, '記事の材料にした事例');
  for (const w of works) {
    // 話題だけでつなぐのは実例だけ（デモ・スタイルイメージは、材料にした・既存の関連のときだけ）
    if (workClass(w) !== 'real') continue;
    const tr = (w.treatments ?? []).filter((t) => topics.includes(t));
    if (tr.length) add(w.slug, 2 * tr.length, `同じ施術（${tr.map(treatmentLabel).join('・')}）`);
    const cn = (w.concerns ?? []).filter((c) => concernIds.includes(c));
    if (cn.length && tr.length) add(w.slug, cn.length, `同じ悩み（${cn.map(concernLabel).join('・')}）`);
  }
  const ranked = [...cand.entries()]
    .sort((a, b) => b[1].score - a[1].score || (workClass(live.get(a[0])) === 'real' ? -1 : 1) || a[0].localeCompare(b[0]))
    .slice(0, max);
  const relatedWorks = ranked.map(([slug]) => slug);
  const worksWhy = Object.fromEntries(ranked.map(([slug, c]) => {
    const cls = workClass(live.get(slug));
    return [slug, `${[...new Set(c.why)].join('・')}${cls === 'real' ? '' : `（${CLASS_LABEL[cls]}）`}`];
  }));

  /** @type {Map<string, string[]>} */
  const menus = new Map();
  const addMenu = (name, why) => {
    if (!findMenuItem(name)) return; // 料金表に実在する品名だけ
    menus.set(name, [...(menus.get(name) ?? []), why]);
  };
  for (const n of existing?.relatedMenu ?? []) addMenu(n, '既存記事の関連メニュー（維持）');
  for (const t of topics) if (TREATMENT_MENU[t]) addMenu(TREATMENT_MENU[t], `話題の施術（${treatmentLabel(t)}）`);
  for (const c of menuData) for (const it of c.items) if (it.name.length >= 3 && text.includes(it.name)) addMenu(it.name, '本文に品名がある');
  for (const slug of materialWorks) for (const n of live.get(slug)?.menu ?? []) addMenu(n, `材料の事例「${live.get(slug).title}」のメニュー`);
  const relatedMenu = [...menus.keys()].slice(0, 4);
  const menuWhy = Object.fromEntries(relatedMenu.map((n) => {
    const it = findMenuItem(n);
    return [n, `${[...new Set(menus.get(n))].join('・')}／料金表 ${yen({ price: it.price, from: !!it.from })}`];
  }));

  const keepAuthor = existing?.source === 'site' && existing.authorId && staffById(existing.authorId);
  const authorId = keepAuthor ? existing.authorId : authorStaffId;
  const author = keepAuthor
    ? `既存の手書き記事の執筆者（${staffById(existing.authorId)?.name}）を維持`
    : `答え・判断を入力した担当（${staffById(authorStaffId)?.name ?? authorStaffId}）`;
  return { relatedWorks, relatedMenu, authorId, reasons: { works: worksWhy, menu: menuWhy, author } };
}
