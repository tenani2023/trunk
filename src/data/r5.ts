/**
 * R5 のデザイン案が共通で使う対応表（デモ）。実写真に差し替えるときはここと media-r5.ts を更新する。
 */
import { mediaR5ByKey } from './media-r5';
import type { StaffMember } from './staff';

/** スタッフ → デモ用プロフィール写真（実際のスタッフではない） */
export const staffPhotoKey: Record<string, string> = { aoi: 'staff-01', rin: 'staff-02', yuto: 'staff-03', kanata: 'staff-04' };
export const staffPhoto = (s: Pick<StaffMember, 'id'>) => mediaR5ByKey[staffPhotoKey[s.id] ?? ''];
