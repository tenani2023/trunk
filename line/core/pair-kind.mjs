/**
 * 施術前後の比較（ビフォーアフター）の2つの経路（R4-B）。混ぜないために、frontmatter の before.pairKind に種類を明記する。
 *
 * | pairKind | 何か | 書き出す条件 | サイトで表示する条件 |
 * |---|---|---|---|
 * | demo-same-source | 表示確認用のデモ。仕上がりと**同じ原本**を施術前の枠にも入れたもの（実際の前後ではない） | isDemo かつ 施術前と表紙の原本の識別子（source）が一致 | isDemo かつ 隔離したデモ反映ビルド（stage）かつ source が一致 |
 * | confirmed-same-person | 実運用。同じ方・同じ施術の**異なる**前後写真を、担当が並べて確認したもの（確認は画像IDに結びつく） | isDemo でない かつ 本人の確認あり かつ source が両方あり、異なる | isDemo でない かつ source が両方あり、異なる |
 *
 * どちらにも当てはまらない組み合わせ（デモで原本が違う＝別人の可能性、実運用で確認なし、実運用で同じ写真）は before を書き出さない。
 * 別人の写真を比較として並べる経路は無い。
 */

export const PAIR_KIND = /** @type {const} */ ({ DEMO: 'demo-same-source', REAL: 'confirmed-same-person' });

/** デモの比較の代替テキスト（実際の施術前ではないことを明記） */
export const DEMO_BEFORE_ALT = '表示確認用のデモ：仕上がりと同じ写真です（実際の施術前ではありません）';

/**
 * 書き出す前の判定。
 * @param {{ isDemo: boolean, pair?: {confirmed?: boolean|null, beforeId?: string, afterId?: string|null} | null,
 *   before?: {source?: string} | null, cover?: {source?: string} | null }} o
 * @returns {{ kind: 'demo-same-source'|'confirmed-same-person'|null, reason: string }}
 */
export function classifyPair({ isDemo, pair, before, cover }) {
  if (!before) return { kind: null, reason: '施術前の写真なし' };
  if (pair?.confirmed !== true) return { kind: null, reason: '担当が「同じ方・同じ施術」と確認していない' };
  if (!pair.beforeId || !pair.afterId) return { kind: null, reason: '確認が画像に結びついていない' };
  const b = before.source;
  const c = cover?.source;
  if (!b || !c) return { kind: null, reason: '原本の識別子が無く、同じ写真か別の写真かを判定できない' };
  if (isDemo) {
    if (b === c) return { kind: PAIR_KIND.DEMO, reason: 'デモ：施術前の枠に仕上がりと同じ原本を使った表示確認' };
    return { kind: null, reason: 'デモでは、仕上がりと同じ原本のときだけ比較を出す（別の写真はデモで並べない）' };
  }
  if (b === c) return { kind: null, reason: '施術前と仕上がりが同じ写真（実際の前後ではない）' };
  return { kind: PAIR_KIND.REAL, reason: '同じ方・同じ施術の異なる前後写真（担当が確認済み）' };
}

/**
 * サイトのテンプレート（src/pages/works/[slug].astro）が使う表示条件と同じ判定（テストでテンプレートの条件を固定するため）。
 * @param {{ kind: string, isDemo?: boolean, before?: {pairConfirmed?: boolean, pairKind?: string, source?: string} }} d frontmatter
 * @param {{ source?: string }} cover 表紙（photos[0]）
 * @param {{ stageBuild: boolean }} env
 */
export function shouldShowPair(d, cover, { stageBuild }) {
  const b = d.before;
  if (!b || !b.pairConfirmed || d.kind === 'sample') return false;
  const same = !!b.source && !!cover?.source && b.source === cover.source;
  const differ = !!b.source && !!cover?.source && b.source !== cover.source;
  if (b.pairKind === PAIR_KIND.REAL) return !d.isDemo && differ;
  if (b.pairKind === PAIR_KIND.DEMO) return !!d.isDemo && stageBuild && same;
  return false; // 種類の無い比較は出さない
}
