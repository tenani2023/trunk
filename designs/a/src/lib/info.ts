/**
 * 店舗情報の表示用（共有データ src/data/site.ts は変えない）。
 * 未確定の伏せ字（○○・000-0000 など）はそのまま出さず「掲載準備中」と書く。確定値が入れば、その値を出す。
 */
import { location, contact, area } from '@/data/site';

const masked = (v: string) => /[○〇]|0{3}/.test(v);
export const addressLines: string[] = masked(location.address.value) || masked(location.postal.value)
  ? [`${area.pref}${area.city}`, '詳しい住所は掲載準備中です']
  : [location.postal.value, location.address.value];
export const accessText = masked(location.access.value) ? '最寄り駅からの行き方は掲載準備中です' : location.access.value;
export const phoneText = masked(contact.phoneDisplay.value) ? '掲載準備中' : contact.phoneDisplay.value;
