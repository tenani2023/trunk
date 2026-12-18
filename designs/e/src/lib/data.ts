/**
 * E案「HAND — 手の線」で使う表示用のデータ。すべて共有データ（src/data・src/lib・コンテンツ）から作る。
 */
import type { ImageMetadata } from 'astro';
import { getWorks, getJournal, coverOf, workPrice, workMinutes, formatYen, formatDate, type Work } from '@/lib/works';
import { getHairstyle, getTreatment, workPath, journalPath, hairstyles, type HairstyleId } from '@/data/works';
import { getStaff } from '@/data/staff';

export interface Card {
  id: string;
  href: string;
  title: string;
  style: HairstyleId;
  styleJa: string;
  styleEn: string;
  staffId: string | null;
  staffName: string | null;
  price: string | null;
  minutes: number | null;
  treat: string[];
  img: { src: ImageMetadata; alt: string; focus?: string };
  sample: boolean;
  date: string;
  lead: string;
  /** 切るときの判断の一文目（カード用） */
  judge: string;
}

export const toCard = (w: Work): Card => {
  const c = coverOf(w);
  const st = w.data.staffId ? getStaff(w.data.staffId) : undefined;
  const p = workPrice(w);
  const h = getHairstyle(w.data.hairstyle);
  return {
    id: w.id,
    href: workPath(w.id),
    title: w.data.title,
    style: w.data.hairstyle,
    styleJa: h.label,
    styleEn: h.en,
    staffId: st?.id ?? null,
    staffName: st?.name ?? null,
    price: p ? formatYen(p) : null,
    minutes: workMinutes(w),
    treat: w.data.treatments.map((t) => getTreatment(t).label),
    img: { src: c.src, alt: c.alt, focus: c.focus },
    sample: w.data.kind === 'sample',
    date: formatDate(w.data.date),
    lead: w.data.lead,
    judge: (w.data.judgment.split('。')[0] ?? '').replace(/、$/, '') + '。',
  };
};

export async function cards() {
  return (await getWorks()).map(toCard);
}

export async function styleGroups() {
  const all = await cards();
  return hairstyles.map((h) => ({ id: h.id, ja: h.label, en: h.en, lead: h.lead, items: all.filter((c) => c.style === h.id) })).filter((g) => g.items.length);
}

export async function articles() {
  return (await getJournal()).map((a) => {
    const au = getStaff(a.data.authorId);
    return { id: a.id, href: journalPath(a.id), title: a.data.title, answer: a.data.answer, date: formatDate(a.data.date), author: au?.name ?? '', photo: a.data.photo ?? null };
  });
}

/** 数字を全角にしない・2桁 */
export const n2 = (n: number) => String(n).padStart(2, '0');
