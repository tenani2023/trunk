/**
 * 写真（plate）の共通データ。一覧・トップ・詳細が同じ形で使う。
 * 番号は事例一覧での通し番号（新しい順で 01〜）。どのページでも同じ写真は同じ番号。
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { getWorks, coverOf, workPrice, workMinutes, formatYen, type Work } from '@/lib/works';
import { getStaff } from '@/data/staff';
import { getHairstyle, getTreatment, workPath, SAMPLE_LABEL } from '@/data/works';
import { reserveHref } from '@/data/site';

export interface Plate {
  slug: string;
  no: string;
  href: string;
  title: string;
  lead: string;
  alt: string;
  focus: string;
  hairstyle: string;
  hairstyleEn: string;
  hairstyleId: string;
  treatment: string;
  staffId: string | null;
  staffName: string | null;
  menu: string;
  price: string | null;
  minutes: string | null;
  sample: boolean;
  sampleLabel: string;
  /** WebGL のテクスチャ・SP の舞台に使う中くらいの画像（webp） */
  tex: string;
  reserve: string;
  src: ImageMetadata;
  work: Work;
}

let cache: Plate[] | null = null;

export async function getPlates(): Promise<Plate[]> {
  if (cache) return cache;
  const works = await getWorks();
  cache = await Promise.all(
    works.map(async (w, i) => {
      const cover = coverOf(w);
      const s = w.data.staffId ? getStaff(w.data.staffId) : undefined;
      const p = workPrice(w);
      const min = workMinutes(w);
      const tex = await getImage({ src: cover.src, width: 720, format: 'webp', quality: 74 });
      const hs = getHairstyle(w.data.hairstyle);
      return {
        slug: w.id,
        no: String(i + 1).padStart(2, '0'),
        href: workPath(w.id),
        title: w.data.title,
        lead: w.data.lead,
        alt: cover.alt,
        focus: cover.focus ?? '50% 40%',
        hairstyle: hs.label,
        hairstyleEn: hs.en,
        hairstyleId: hs.id,
        treatment: w.data.treatments.map((t) => getTreatment(t).label).join('・'),
        staffId: s?.id ?? null,
        staffName: s?.name ?? null,
        menu: w.data.menu.join(' ＋ '),
        price: p ? formatYen(p) : null,
        minutes: min ? `${min}分` : null,
        sample: w.data.kind === 'sample',
        sampleLabel: SAMPLE_LABEL,
        tex: tex.src,
        reserve: `${reserveHref}?work=${encodeURIComponent(w.id)}`,
        src: cover.src,
        work: w,
      } satisfies Plate;
    }),
  );
  return cache;
}

export const plateBySlug = async (slug: string) => (await getPlates()).find((p) => p.slug === slug)!;

/** 中くらいの webp（テクスチャ・舞台用） */
export const texOf = async (src: ImageMetadata, width = 720) => (await getImage({ src, width, format: 'webp', quality: 74 })).src;
