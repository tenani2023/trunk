/**
 * E案「TRUNK INDEX」の目次データ。
 * 施術事例（works）とコラム（journal）を一本の記録として日付順に並べ、古い順に通し番号（No.）を振る。
 * 番号・件数・期間・年輪はすべて、このビルドに含まれるデモのコンテンツから計算する（作った数字は使わない）。
 * LINE から投稿が公開されると、ここに行が一本増え、最新の写真が「表紙」になる。
 */
import type { ImageMetadata } from 'astro';
import { getWorks, getJournal, coverOf, primaryTreatment, type Work, type Article } from '@/lib/works';
import { getTreatment, journalTopicLabel, workPath, journalPath } from '@/data/works';
import { getStaff } from '@/data/staff';

export interface Entry {
  no: number;
  kind: 'work' | 'journal';
  id: string;
  href: string;
  date: Date;
  title: string;
  /** 分類の語（施術名・コラムの話題） */
  cats: string[];
  /** 絞り込み用のキー（施術 id） */
  catIds: string[];
  staffId: string | null;
  staffName: string | null;
  img: { src: ImageMetadata; alt: string; focus?: string } | null;
  sample: boolean;
  lead: string;
  hairstyle?: string;
}

const pad = (n: number, d = 3) => String(n).padStart(d, '0');
export const no = (n: number) => pad(n);
export const ymd = (d: Date) => `${d.getFullYear()}.${pad(d.getMonth() + 1, 2)}.${pad(d.getDate(), 2)}`;
export const md = (d: Date) => `${pad(d.getMonth() + 1, 2)}.${pad(d.getDate(), 2)}`;
export const kindLabel = (k: Entry['kind']) => (k === 'work' ? '事例' : 'コラム');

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
      return {
        kind: 'work' as const,
        id: w.id,
        href: workPath(w.id),
        date: w.data.date,
        title: w.data.title,
        cats: w.data.treatments.map((t) => getTreatment(t).label),
        catIds: [...w.data.treatments],
        staffId: st?.id ?? null,
        staffName: st?.name ?? null,
        img: { src: c.src, alt: c.alt, focus: c.focus },
        sample: w.data.kind === 'sample',
        lead: w.data.lead,
        hairstyle: w.data.hairstyle,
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
        catIds: [...a.data.topics],
        staffId: st?.id ?? null,
        staffName: st?.name ?? null,
        img: a.data.photo ? { src: a.data.photo.src, alt: a.data.photo.alt } : null,
        sample: false,
        lead: a.data.answer,
      };
    }),
  ];
  const asc = [...list].sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
  const numbered = asc.map((e, i) => ({ ...e, no: i + 1 }));
  cache = numbered.reverse();
  return cache;
}

/**
 * 表紙のシリーズ：同じ光・同じ背景で撮った写真だけを表紙にする（デモでは、しわのある布を背にしたモノクロの一連）。
 * 本番では「店内の同じ壁・同じ窓光で撮った仕上がり写真」に印を付ける運用を想定。
 * 表紙＝シリーズの写真を持つ、いちばん新しい記録（日替わりではないので「最近の表紙」と呼ぶ）。
 */
export const COVER_SERIES = ['style-bob-02', 'style-bob-03', 'style-medium-01'];
export const inCoverSeries = (e: Entry) => !!e.img && COVER_SERIES.some((k) => e.img!.src.src.includes(`/${k}.`));
/** 写真の光（デモ素材のカタログ media-r5 の mood）。表紙と並べる写真を同じ調子で揃えるために使う */
import { mediaR5 } from '@/data/media-r5';
export const isMonochrome = (e: Entry) => !!e.img && mediaR5.some((m) => m.mood.includes('monochrome') && e.img!.src.src.includes(`/${m.key}.`));
export async function getCover(): Promise<Entry> {
  const e = await getEntries();
  return e.find(inCoverSeries) ?? e.find((x) => x.img)!;
}

export async function entryOf(kind: Entry['kind'], id: string) {
  return (await getEntries()).find((e) => e.kind === kind && e.id === id)!;
}

/** 月ごとの件数（年輪）。古い月が内側 */
export async function getRings() {
  const e = await getEntries();
  const map = new Map<string, number>();
  for (const x of [...e].reverse()) {
    const k = `${x.date.getFullYear()}.${pad(x.date.getMonth() + 1, 2)}`;
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return [...map.entries()].map(([month, count]) => ({ month, count }));
}

export const firstTreatmentLabel = (w: Work) => getTreatment(primaryTreatment(w)).label;
