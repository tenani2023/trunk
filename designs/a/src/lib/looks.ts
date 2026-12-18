/**
 * A 案「LOOKBOOK」: 施術事例（スタイルイメージ）を LOOK 番号つきで扱うための補助。
 * 番号は公開中の事例の新しい順（getWorks の順）で振る。データそのものは本体と共有。
 */
import { getWorks, coverOf, workPrice, workMinutes, formatYen, type Work } from '@/lib/works';
import { getHairstyle, getTreatment, SAMPLE_LABEL } from '@/data/works';
import { getStaff } from '@/data/staff';
import { texUrl } from './img';

export interface Look {
  work: Work;
  slug: string;
  no: number;
  nn: string;
  title: string;
  cover: ReturnType<typeof coverOf>;
  length: string;
  lengthId: string;
  treatments: string[];
  stylist: { id: string; name: string; nameEn: string } | null;
  price: string | null;
  minutes: number | null;
  sample: boolean;
  /** 詳細ページの全画面写真（広がる遷移の先読み用。Ph の srcset と同じ変換） */
  hero: { w900: string; w1200: string; w1600: string };
}

export const pad = (n: number) => String(n).padStart(2, '0');

let cache: Look[] | null = null;
export async function getLooks(): Promise<Look[]> {
  if (cache) return cache;
  const works = await getWorks();
  cache = await Promise.all(works.map(async (w, i) => {
    const s = w.data.staffId ? getStaff(w.data.staffId) : undefined;
    const p = workPrice(w);
    return {
      work: w,
      slug: w.id,
      no: i + 1,
      nn: pad(i + 1),
      title: w.data.title,
      cover: coverOf(w),
      length: getHairstyle(w.data.hairstyle).label,
      lengthId: w.data.hairstyle,
      treatments: w.data.treatments.map((t) => getTreatment(t).label),
      stylist: s ? { id: s.id, name: s.name, nameEn: s.nameEn } : null,
      price: p ? formatYen(p) : null,
      minutes: workMinutes(w),
      sample: w.data.kind === 'sample',
      hero: { w900: await texUrl(coverOf(w).src, 900, 74), w1200: await texUrl(coverOf(w).src, 1200, 74), w1600: await texUrl(coverOf(w).src, 1600, 74) },
    };
  }));
  return cache;
}

export const sampleLabel = SAMPLE_LABEL;
/** 担当 → LOOK 番号 */
export async function looksBy(staffId: string) {
  return (await getLooks()).filter((l) => l.stylist?.id === staffId);
}
