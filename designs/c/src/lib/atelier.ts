// C 案「ATELIER — 空間を歩く」の共通データ。
// 共有データ（src/data・src/lib・src/content）を読むだけで、書き換えない。
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { getWorks, getWorksByStaff, workPrice, workMinutes, formatYen, coverOf, type Work } from '@/lib/works';
import { getHairstyle, SAMPLE_LABEL } from '@/data/works';
import { getStaff, staff } from '@/data/staff';
import { location, area, contact } from '@/data/site';

export const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** 作品番号：公開日の古い順に 01 から（新しい事例が増えても既存の番号は動かない） */
let numbers: Map<string, number> | null = null;
export async function workNo(w: Work): Promise<string> {
  if (!numbers) {
    const all = [...(await getWorks())].sort((a, b) => a.data.date.getTime() - b.data.date.getTime() || a.id.localeCompare(b.id));
    numbers = new Map(all.map((x, i) => [x.id, i + 1]));
  }
  return pad(numbers.get(w.id) ?? 0);
}

export interface WorkView {
  id: string;
  no: string;
  title: string;
  lead: string;
  length: string;
  stylist?: string;
  stylistId?: string;
  price?: string;
  minutes?: number;
  img: ImageMetadata;
  alt: string;
  focus: string;
  sample: boolean;
}

export async function viewOf(w: Work): Promise<WorkView> {
  const c = coverOf(w);
  const st = w.data.staffId ? getStaff(w.data.staffId) : undefined;
  const p = workPrice(w);
  return {
    id: w.id,
    no: await workNo(w),
    title: w.data.title,
    lead: w.data.lead,
    length: getHairstyle(w.data.hairstyle).label,
    stylist: st?.name,
    stylistId: st?.id,
    price: p ? formatYen(p) : undefined,
    minutes: workMinutes(w) ?? undefined,
    img: c.src,
    alt: c.alt,
    focus: c.focus ?? '50% 35%',
    sample: w.data.kind === 'sample',
  };
}

/** WebGL のテクスチャ用 URL（SP 用と PC 用の 2 サイズ。webp） */
export async function texOf(img: ImageMetadata) {
  const [sp, pc] = await Promise.all([
    getImage({ src: img, width: 640, format: 'webp', quality: 70 }),
    getImage({ src: img, width: 1000, format: 'webp', quality: 76 }),
  ]);
  return { sp: sp.src, pc: pc.src, ratio: img.width / img.height };
}

/** トップの「人と作品の部屋」：担当ごとに 3 点（手動選出 → 新しい順）。施術例のない人は部屋だけ */
export async function rooms() {
  return Promise.all(
    staff.map(async (s) => {
      const ws = [...(await getWorksByStaff(s.id))].sort((a, b) => (a.data.pick ?? 99) - (b.data.pick ?? 99) || b.data.date.getTime() - a.data.date.getTime());
      // 同じ長さが続かないように並べ替える
      const picked: Work[] = [];
      for (const w of ws) { if (picked.length >= 3) break; if (!picked.some((p) => p.data.hairstyle === w.data.hairstyle)) picked.push(w); }
      for (const w of ws) { if (picked.length >= 3) break; if (!picked.includes(w)) picked.push(w); }
      return { member: s, works: picked, total: ws.length };
    }),
  );
}

/** ナビ */
export const sections = [
  { href: '/works', jp: 'スタイル', en: 'Works' },
  { href: '/staff', jp: 'スタッフ', en: 'People' },
  { href: '/menu', jp: '料金', en: 'Price' },
  { href: '/journal', jp: 'コラム', en: 'Journal' },
  { href: '/salon', jp: 'サロン', en: 'Salon' },
];

/** 伏せ字（○○・000）の店舗情報は、伏せ字のまま見せず「公開準備中」と書く（共有データは変えない） */
const ph = (v: string) => /○|〇|000/.test(v);
export const shop = {
  postal: ph(location.postal.value) ? '' : location.postal.value,
  address: ph(location.address.value) ? `${area.pref}${area.city}（所在地の詳細は公開準備中）` : location.address.value,
  access: ph(location.access.value) ? '最寄り駅と道順は公開準備中' : location.access.value,
  phone: ph(contact.phoneDisplay.value) ? '公開準備中' : contact.phoneDisplay.value,
};

export { SAMPLE_LABEL };

/** 部屋の見方と空気（担当者の得意に合わせた光と霧の色。WebGL の data-mood：霧の色 床の光 光の筋） */
export const roomMeta: Record<string, { look: string; mood: string; layout: string }> = {
  aoi: { look: '輪郭を見る部屋', mood: '#d2d2ce 0.05 0.12', layout: 'axis' },
  rin: { look: '光で色を見る部屋', mood: '#ddcfbb 0.17 0.4', layout: 'light' },
  yuto: { look: '質感と、朝の手間を見る部屋', mood: '#ccd0cb 0.08 0.18', layout: 'texture' },
  kanata: { look: '手ざわりを整える場所', mood: '#e1ddd5 0.12 0.28', layout: 'soft' },
};

/** 相談ごとに、その作品の記録（判断・仕上がり・お手入れ）のどれを先に見せるか。新しい文は作らない */
export function whyFor(w: Work, c: string): string {
  const d = w.data;
  const first = (t?: string) => (t ? (t.split('。')[0] ?? t) + '。' : '');
  if (c === 'time' || c === 'damage') return first(d.care) || first(d.finish) || first(d.judgment);
  if (c === 'length') return first(d.finish) || first(d.judgment);
  return first(d.judgment);
}

/** 「気になる」の一覧に使う、全スタイルの表示情報（id → 番号・名前・小さな写真・料金） */
export async function keepData() {
  const all = await getWorks();
  const out: Record<string, { id: string; no: string; title: string; img: string; price?: string; length: string; minutes?: number; care?: string; why: Record<string, string> }> = {};
  for (const w of all) {
    const v = await viewOf(w);
    const im = await getImage({ src: v.img, width: 160, height: 200, fit: 'cover', format: 'webp', quality: 70 });
    out[w.id] = { id: w.id, no: v.no, title: v.title, img: im.src, price: v.price, length: v.length, minutes: v.minutes, care: w.data.care ? (w.data.care.split('。')[0] ?? '') + '。' : undefined, why: Object.fromEntries(w.data.concerns.map((c) => [c, whyFor(w, c)])) };
  }
  return out;
}
