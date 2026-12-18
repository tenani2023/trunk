/**
 * E案「KINETIC EDITORIAL」の誌面データ。
 * 施術事例（works）とコラム（journal）を一冊の雑誌の記事として扱い、古い順に通し番号（No.）を振る。
 * 号数・件数・季節はすべて、このビルドに含まれるコンテンツから計算する（作った数字は使わない）。
 */
import type { ImageMetadata } from 'astro';
import { getWorks, getJournal, coverOf, workPrice, workMinutes, formatYen, type Work, type Article } from '@/lib/works';
import { getTreatment, getHairstyle, journalTopicLabel, workPath, journalPath, hairstyles, concerns, type HairstyleId } from '@/data/works';
import { getStaff, staff } from '@/data/staff';

export interface Entry {
  no: number;
  kind: 'work' | 'journal';
  id: string;
  href: string;
  date: Date;
  title: string;
  cats: string[];
  staffId: string | null;
  staffName: string | null;
  img: { src: ImageMetadata; alt: string; focus?: string } | null;
  sample: boolean;
  lead: string;
  /** 事例のみ */
  style?: HairstyleId;
  styleEn?: string;
  styleJa?: string;
  price?: string;
  minutes?: number | null;
  menu?: string[];
  concerns?: string[];
  judgment?: string;
}

const pad = (n: number, d = 3) => String(n).padStart(d, '0');
export const no = (n: number) => pad(n);
export const p2 = (n: number) => pad(n, 2);
export const ymd = (d: Date) => `${d.getFullYear()}.${pad(d.getMonth() + 1, 2)}.${pad(d.getDate(), 2)}`;
/** 英字の見出し用（MEN'S など）。Archivo は大文字で組む */
export const styleWord = (id: HairstyleId) => getHairstyle(id).en.toUpperCase();

let cache: Entry[] | null = null;

/** 新しい順。no は古い順の通し番号 */
export async function getEntries(): Promise<Entry[]> {
  if (cache) return cache;
  const works = await getWorks();
  const journal = await getJournal();
  const list: Omit<Entry, 'no'>[] = [
    ...works.map((w: Work) => {
      const c = coverOf(w);
      const st = w.data.staffId ? getStaff(w.data.staffId) : undefined;
      const p = workPrice(w);
      return {
        kind: 'work' as const,
        id: w.id,
        href: workPath(w.id),
        date: w.data.date,
        title: w.data.title,
        cats: w.data.treatments.map((t) => getTreatment(t).label),
        staffId: st?.id ?? null,
        staffName: st?.name ?? null,
        img: { src: c.src, alt: c.alt, focus: c.focus },
        sample: w.data.kind === 'sample',
        lead: w.data.lead,
        style: w.data.hairstyle,
        styleEn: styleWord(w.data.hairstyle),
        styleJa: getHairstyle(w.data.hairstyle).label,
        price: p ? formatYen(p) : undefined,
        minutes: workMinutes(w),
        menu: [...w.data.menu],
        concerns: [...w.data.concerns],
        judgment: w.data.judgment,
      };
    }),
    ...journal.map((a: Article) => {
      const st = getStaff(a.data.authorId);
      return {
        kind: 'journal' as const,
        id: a.id,
        href: journalPath(a.id),
        date: a.data.date,
        title: a.data.title,
        cats: a.data.topics.map((t) => journalTopicLabel(t)),
        staffId: st?.id ?? null,
        staffName: st?.name ?? null,
        img: a.data.photo ? { src: a.data.photo.src, alt: a.data.photo.alt } : null,
        sample: false,
        lead: a.data.answer,
      };
    }),
  ];
  const asc = [...list].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  cache = asc.map((e, i) => ({ ...e, no: i + 1 })).reverse();
  return cache;
}

export const worksOf = async () => (await getEntries()).filter((e) => e.kind === 'work');
export const journalOf = async () => (await getEntries()).filter((e) => e.kind === 'journal');
export async function entryOf(kind: Entry['kind'], id: string) {
  return (await getEntries()).find((e) => e.kind === kind && e.id === id)!;
}

/** 号の情報：最新の記録の番号が号数、最新の日付の月から季節 */
export async function getIssue() {
  const e = await getEntries();
  const d = e[0]!.date;
  const m = d.getMonth() + 1;
  const season = m === 12 || m <= 2 ? 'WINTER' : m <= 5 ? 'SPRING' : m <= 8 ? 'SUMMER' : 'AUTUMN';
  const works = e.filter((x) => x.kind === 'work');
  return {
    vol: e[0]!.no,
    year: d.getFullYear(),
    month: pad(m, 2),
    season,
    nWorks: works.length,
    nJournal: e.length - works.length,
    nStaff: staff.length,
  };
}

/** 髪型ごとの件数（事例のある髪型だけ） */
export async function getStyles() {
  const works = await worksOf();
  return hairstyles
    .map((h) => ({ id: h.id, en: h.en.toUpperCase(), ja: h.label, lead: h.lead, items: works.filter((w) => w.style === h.id) }))
    .filter((h) => h.items.length > 0);
}

/** 悩みごとの件数（事例のある悩みだけ）。絞り込みの二つ目の軸 */
export async function getConcerns() {
  const works = await worksOf();
  return concerns
    .map((c) => ({ id: c.id, ja: c.short, n: works.filter((w) => w.concerns?.includes(c.id)).length }))
    .filter((c) => c.n > 0);
}
