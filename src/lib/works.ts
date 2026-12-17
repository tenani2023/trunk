/**
 * 施術事例・スタイルイメージ・コラムの取得と整形。ページからはここを通す（getCollection を直接呼ばない）。
 */
import { getCollection, type CollectionEntry } from 'astro:content';
import { menu, type MenuItem } from '@/data/menu';
import type { ConcernId, HairstyleId, TreatmentId } from '@/data/works';

export type Work = CollectionEntry<'works'>;
export type Article = CollectionEntry<'journal'>;

let worksCache: Work[] | null = null;
let journalCache: Article[] | null = null;

/** 公開中の事例を新しい順に */
export async function getWorks(): Promise<Work[]> {
  if (!worksCache) {
    const all = await getCollection('works', ({ data }) => !data.draft);
    worksCache = all.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  }
  return worksCache;
}

export async function getJournal(): Promise<Article[]> {
  if (!journalCache) {
    const all = await getCollection('journal', ({ data }) => !data.draft);
    journalCache = all.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());
  }
  return journalCache;
}

export const primaryTreatment = (w: Work): TreatmentId => w.data.treatments[0]!;
export const getWorksByTreatment = async (id: TreatmentId) => (await getWorks()).filter((w) => w.data.treatments.includes(id));
export const getWorksByHairstyle = async (id: HairstyleId) => (await getWorks()).filter((w) => w.data.hairstyle === id);
export const getWorksByConcern = async (id: ConcernId) => (await getWorks()).filter((w) => w.data.concerns.includes(id));
export const getWorksByStaff = async (id: string) => (await getWorks()).filter((w) => w.data.staffId === id);
export const getJournalByAuthor = async (id: string) => (await getJournal()).filter((a) => a.data.authorId === id || a.data.reviewerId === id);

/**
 * トップの「今月の一例」。手動選出（pick）を優先し、足りなければ新しい順で補う。
 * 実例（case）が1件でもあれば実例だけを使い、無ければスタイルイメージの特集に切り替える。
 */
export async function getPicks(limit = 3): Promise<{ mode: 'case' | 'sample'; works: Work[] }> {
  const all = await getWorks();
  const cases = all.filter((w) => w.data.kind === 'case' && !w.data.isDemo);
  const pool = cases.length ? cases : all;
  const picked = pool.filter((w) => w.data.pick != null).sort((a, b) => a.data.pick! - b.data.pick!);
  const rest = pool.filter((w) => w.data.pick == null);
  return { mode: cases.length ? 'case' : 'sample', works: [...picked, ...rest].slice(0, limit) };
}

/** 同じ施術または髪型の他の事例 */
/** 写真の同一性の目印: 原本の識別子（source。LINE 投稿は原本から、サンプルは素材IDから）と同じファイル */
const photoKeyCache = new Map<string, string[]>();
function photoKeys(w: Work): string[] {
  const hit = photoKeyCache.get(w.id);
  if (hit) return hit;
  const keys = w.data.photos.flatMap((p) => {
    const k: string[] = [`file:${p.src.src.split('?')[0]}`];
    if (p.source) k.push(`source:${p.source}`);
    return k;
  });
  photoKeyCache.set(w.id, keys);
  return keys;
}
/** 同じ原本・派生画像を含まないか（自記事以外にも同じ写真を使っている事例を関連枠から外す） */
export function sharesPhoto(a: Work, b: Work): boolean {
  const ka = new Set(photoKeys(a));
  return photoKeys(b).some((k) => ka.has(k));
}

/** 近い事例。自分自身と、同じ写真（原本・派生）を使う事例は除く。足りなければ少ないまま返す */
export async function getRelatedWorks(work: Work, limit = 3): Promise<Work[]> {
  const all = (await getWorks()).filter((w) => w.id !== work.id && !sharesPhoto(work, w));
  const score = (w: Work) =>
    (w.data.treatments[0] === work.data.treatments[0] ? 3 : 0) +
    (w.data.hairstyle === work.data.hairstyle ? 2 : 0) +
    w.data.concerns.filter((c) => work.data.concerns.includes(c)).length;
  return all.sort((a, b) => score(b) - score(a)).slice(0, limit);
}

/** menu.ts から品名で引く */
export function findMenuItem(name: string): (MenuItem & { categoryId: string }) | undefined {
  for (const c of menu) {
    const item = c.items.find((i) => i.name === name);
    if (item) return { ...item, categoryId: c.id };
  }
  return undefined;
}

/** 料金の目安。担当が承認した金額があればそれ、無ければメニューの合計。品名が引けなければ出さない */
export function workPrice(work: Work): { price: number; from: boolean } | null {
  if (work.data.approvedPrice) return work.data.approvedPrice;
  if (!work.data.menu.length) return null;
  const items = work.data.menu.map(findMenuItem);
  if (items.some((i) => !i)) return null;
  const list = items as NonNullable<(typeof items)[number]>[];
  return { price: list.reduce((n, i) => n + i.price, 0), from: list.some((i) => i.from) };
}

export function workMinutes(work: Work): number | null {
  if (work.data.approvedMinutes) return work.data.approvedMinutes;
  const items = work.data.menu.map(findMenuItem);
  if (!items.length || items.some((i) => !i?.minutes)) return null;
  return items.reduce((n, i) => n + (i?.minutes ?? 0), 0);
}

export const formatYen = (p: { price: number; from?: boolean }) => `¥${p.price.toLocaleString('ja-JP')}${p.from ? '〜' : ''}`;
export const formatMonth = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}`;
export const formatDate = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
export const coverOf = (w: Work) => w.data.photos[0]!;
