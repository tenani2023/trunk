// C 案（MONOGRAPH）の共通の取り決め。事例を「図版（Plate）」として番号づけし、仕様（表題欄）を作る。
// 番号は公開日の古い順に 01 から。新しい事例が増えても既存の番号は動かない。
import { getWorks, workPrice, workMinutes, formatYen, type Work } from '@/lib/works';
import { getTreatment, getHairstyle, SAMPLE_LABEL } from '@/data/works';
import { getStaff } from '@/data/staff';
import { location, area, contact } from '@/data/site';

export const pad = (n: number, w = 2) => String(n).padStart(w, '0');

let numbers: Map<string, number> | null = null;
export async function plateNo(w: Work): Promise<string> {
  if (!numbers) {
    const all = [...(await getWorks())].sort((a, b) => a.data.date.getTime() - b.data.date.getTime() || a.id.localeCompare(b.id));
    numbers = new Map(all.map((x, i) => [x.id, i + 1]));
  }
  return pad(numbers.get(w.id) ?? 0);
}

export interface SpecRow { k: string; en: string; v: string }

/** 表題欄の項目。値が無いものは出さない（推測で埋めない） */
export function spec(w: Work): SpecRow[] {
  const rows: SpecRow[] = [];
  rows.push({ k: '長さ', en: 'Length', v: getHairstyle(w.data.hairstyle).label });
  if (w.data.design.length) rows.push({ k: '要素', en: 'Elements', v: w.data.design.join('・') });
  rows.push({ k: '施術', en: 'Work', v: w.data.treatments.map((t) => getTreatment(t).label).join('＋') });
  const min = workMinutes(w);
  if (min) rows.push({ k: '時間', en: 'Time', v: `約${min}分` });
  const p = workPrice(w);
  if (p) rows.push({ k: '料金', en: 'Price', v: formatYen(p) });
  const st = w.data.staffId ? getStaff(w.data.staffId) : undefined;
  if (st) rows.push({ k: '担当', en: 'Stylist', v: st.name });
  return rows;
}

export const kindNote = (w: Work) => (w.data.kind === 'sample' ? SAMPLE_LABEL : '掲載許諾済みの施術例');

/** 写真の比率を髪の長さで決める（長い髪ほど縦に長く切る）。一覧の「崩した格子」の根拠 */
export const ratioOf = (w: Work): string =>
  ({ short: '4 / 5', bob: '4 / 5', medium: '3 / 4', long: '9 / 16', mens: '5 / 6', kids: '1 / 1' } as Record<string, string>)[w.data.hairstyle] ?? '4 / 5';

/** 目次（ナビ）。予約はヘッダーの別のボタン */
export const sections = [
  { href: '/works', jp: 'スタイル', sub: '施術事例・髪型の一例', n: '01' },
  { href: '/staff', jp: 'スタッフ', sub: '4人の担当', n: '02' },
  { href: '/menu', jp: '料金', sub: 'メニューと料金', n: '03' },
  { href: '/journal', jp: 'コラム', sub: '相談でよく聞かれること', n: '04' },
  { href: '/salon', jp: 'アクセス', sub: '場所と営業時間', n: '05' },
];

/** 第5版：伏せ字（○○・000）の店舗情報は、伏せ字のまま見せず「公開準備中」と書く（共有データは変えない） */
const ph = (v: string) => /○|〇|000/.test(v);
export const shop = {
  postal: ph(location.postal.value) ? '' : location.postal.value,
  address: ph(location.address.value) ? `${area.pref}${area.city}（所在地の詳細は公開準備中）` : location.address.value,
  access: ph(location.access.value) ? '最寄り駅と道順は公開準備中' : location.access.value,
  phone: ph(contact.phoneDisplay.value) ? '公開準備中' : contact.phoneDisplay.value,
};
