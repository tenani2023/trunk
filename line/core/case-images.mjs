/**
 * 事例の写真まわりの「確認」の整合性（会話・掲載前チェック・反映で同じ規則を使う）。
 *
 * - 前後のペアの確認は、施術前の画像IDと仕上がり（表紙）の画像IDの両方に結びつける。
 *   表紙の変更・撮り直し・「仕上がりだけ」への変更で確認は無効になる。
 * - 「後ろ姿のみ」の確認と「顔を隠す」加工の承認は、その時点の画像IDの集合に結びつける。
 *   写真が増減したら無効（もう一度確認）。
 * - 確認画面の版には、公開する画像ID・ファイル・SHA-256 を固定（pins）し、反映はその固定したファイルだけを使う。
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** 公開候補のすべての画像（仕上がり + 施術前） */
export const imageSetKey = (data) => [...(data.afterOrder ?? []), ...(data.beforeIds ?? [])].slice().sort().join(',');

/** ペアが今の写真に対して確認済みか */
export function pairValid(data) {
  const p = data.pair;
  return !!p && p.confirmed === true && !!p.afterId && p.afterId === data.afterOrder?.[0] && (data.beforeIds ?? []).includes(p.beforeId);
}

/** 写真の並びが変わったら、確認済みのペアを未確認に戻す */
export function syncPair(data) {
  const p = data.pair;
  if (!p) return;
  if (!(data.beforeIds ?? []).includes(p.beforeId)) {
    data.pair = null;
    return;
  }
  if (p.confirmed === true && p.afterId !== data.afterOrder?.[0]) {
    p.confirmed = null;
    p.sameAngle = null;
    p.afterId = null;
  }
}

export const backCheckValid = (data) => !!data.backCheck && data.backCheck.key === imageSetKey(data);

export function hideApprovalValid(data) {
  const a = data.hide?.approved;
  if (!a || a.key !== imageSetKey(data)) return false;
  return (data.afterOrder ?? []).concat(data.beforeIds ?? []).every((id) => a.files?.[id]?.path);
}

/** 公開する画像ID（仕上がりの順 + 確認済みペアの施術前） */
export const publishIds = (data) => [...(data.afterOrder ?? []), ...(pairValid(data) ? [data.pair.beforeId] : [])];

export const sha256File = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * 版に固定するファイル。顔を隠す場合は承認した加工画像、それ以外はメタデータを除いた公開用画像。
 * @param {any} data
 * @param {(id: string) => any} imageRow
 */
export function computePins(data, imageRow) {
  const pins = {};
  for (const id of publishIds(data)) {
    const row = imageRow(id);
    const source = row?.source ?? undefined;
    if (data.consent?.scope === 'face-hidden') {
      const f = data.hide?.approved?.files?.[id];
      if (!f) continue;
      pins[id] = { path: f.path, sha256: f.sha256, source };
    } else {
      if (!row?.clean_path) continue;
      pins[id] = { path: row.clean_path, sha256: sha256File(row.clean_path), source };
    }
  }
  return pins;
}

/** 切り取りの位置（サイトの photos[].focus に書く object-position） */
export const FOCUS = { top: '50% 20%', center: '50% 50%', bottom: '50% 80%' };
export const FOCUS_LABEL = { top: '上寄せ', center: '中央', bottom: '下寄せ' };

/** 2枚目以降の切り取りの確認が、いまの写真の並びに対して済んでいるか（1枚だけなら確認不要） */
export const focusCheckValid = (data) => (data.afterOrder?.length ?? 0) < 2 || data.focusChecked?.key === (data.afterOrder ?? []).join(',');
