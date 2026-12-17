/**
 * 写真（plate）の共通データ。一覧・トップ・詳細・ビューアが同じ形で使う。
 * 番号は「展示番号」＝事例一覧での通し番号（新しい順で 01〜）。どのページでも同じ写真は同じ番号。
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import type { MediaR5 } from '@/data/media-r5';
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
  staffName: string | null;
  staffHref: string | null;
  menu: string;
  price: string | null;
  minutes: string | null;
  sample: boolean;
  sampleLabel: string;
  full: string;
  thumb: string;
  reserve: string;
  work: Work;
  /** 事例ではない写真（表紙など）のとき、その画像 */
  src?: ImageMetadata;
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
      const full = await getImage({ src: cover.src, width: 1600, format: 'webp', quality: 78 });
      const thumb = await getImage({ src: cover.src, width: 480, format: 'webp', quality: 74 });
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
        staffName: s?.name ?? null,
        staffHref: s ? `/staff/${s.id}` : null,
        menu: w.data.menu.join(' ＋ '),
        price: p ? formatYen(p) : null,
        minutes: min ? `${min}分` : null,
        sample: w.data.kind === 'sample',
        sampleLabel: SAMPLE_LABEL,
        full: full.src,
        thumb: thumb.src,
        reserve: `${reserveHref}?work=${encodeURIComponent(w.id)}`,
        work: w,
      } satisfies Plate;
    }),
  );
  return cache;
}

/** 事例ではない写真を、同じラベルの規則で掛ける（表紙など）。担当・料金は持たない */
export async function imagePlate(m: MediaR5, title: string, no = '00'): Promise<Plate> {
  const full = await getImage({ src: m.src, width: 1600, format: 'webp', quality: 78 });
  const thumb = await getImage({ src: m.src, width: 480, format: 'webp', quality: 74 });
  return {
    slug: m.key, no, href: '/works', title, lead: '', alt: m.alt, focus: m.focus,
    hairstyle: '', hairstyleEn: '', hairstyleId: m.length ?? '', treatment: '', staffName: null, staffHref: null,
    menu: '', price: null, minutes: null, sample: true, sampleLabel: SAMPLE_LABEL, full: full.src, thumb: thumb.src,
    reserve: reserveHref, work: undefined as unknown as Work, src: m.src,
  };
}

export const plateBySlug = async (slug: string) => (await getPlates()).find((p) => p.slug === slug)!;

/** ビューアに渡す最小限のデータ（JSON） */
export const viewerData = (plates: Plate[]) =>
  plates.map(({ work: _w, src: _s, ...p }) => p);
