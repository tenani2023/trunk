/**
 * 検索意図の重複判定（R4-C）。既存のコラム（src/content/journal + 公開済みの LINE コラム）と、新しい問いを比べる。
 *
 * 判定: same（同じ問い → 新しい記事にせず既存記事を更新）／ related（近い問い → 新しい記事にして相互にリンク）／ new
 * 根拠は説明できる形で返す（共通の概念・違う概念・問いの型・否定の違い・言い回しの一致度）。
 *
 * スコア = 0.55 × 概念の一致（Jaccard）＋ 0.30 × 言い回しの残り（文字2-gram の Dice）＋ 0.15 × 問いの型の一致
 * - 否定・肯定が逆（「ブリーチなしで」と「ブリーチで」）なら same にしない
 * - 問いの型が両方あって違う（「いつから」と「どう選ぶ」）なら same にしない
 * - 概念が片方にしか無い語を2つ以上含むなら same にしない（別の施術・別の悩み）
 */
import { analyzeQuestion, ngrams, dice, jaccard } from './text.mjs';

export const INTENT_THRESHOLDS = { same: 0.6, related: 0.34 };

/**
 * @param {string} a
 * @param {string} b
 * @returns {{ score: number, verdict: 'same'|'related'|'new', reasons: string[], detail: object }}
 */
export function compareIntent(a, b, th = INTENT_THRESHOLDS) {
  const A = analyzeQuestion(a);
  const B = analyzeQuestion(b);
  const shared = A.concepts.filter((c) => B.concepts.includes(c));
  const onlyA = A.concepts.filter((c) => !B.concepts.includes(c));
  const onlyB = B.concepts.filter((c) => !A.concepts.includes(c));
  const conceptScore = A.concepts.length || B.concepts.length ? jaccard(A.concepts, B.concepts) : 0;
  const restScore = dice(ngrams(A.rest), ngrams(B.rest));
  const wholeScore = dice(ngrams(A.norm), ngrams(B.norm));
  const qtypeScore = A.qtype && B.qtype ? (A.qtype === B.qtype ? 1 : 0) : 0.5;
  // 概念がどちらにも無い（同義語表に無い話題）ときは、言い回し全体で比べる
  const score = A.concepts.length + B.concepts.length === 0
    ? 0.85 * wholeScore + 0.15 * qtypeScore
    : 0.55 * conceptScore + 0.3 * Math.max(restScore, wholeScore * 0.8) + 0.15 * qtypeScore;
  const reasons = [];
  if (shared.length) reasons.push(`共通の概念：${shared.join('・')}`);
  if (onlyA.length || onlyB.length) reasons.push(`違う概念：${[...onlyA.map((c) => `${c}（新）`), ...onlyB.map((c) => `${c}（既存）`)].join('・')}`);
  reasons.push(`問いの型：${A.qtype ?? '不明'}／${B.qtype ?? '不明'}`);
  reasons.push(`言い回しの一致：${restScore.toFixed(2)}`);

  let verdict = score >= th.same ? 'same' : score >= th.related || (shared.length && conceptScore >= 0.2) ? 'related' : 'new';
  const blockers = [];
  if (A.negative !== B.negative && shared.length) blockers.push('否定・肯定が逆（「〜なしで」など）');
  if (A.qtype && B.qtype && A.qtype !== B.qtype) blockers.push('問いの型が違う');
  if (onlyA.length + onlyB.length >= 2) blockers.push('片方にしかない概念が2つ以上');
  if (verdict === 'same' && blockers.length) {
    verdict = 'related';
    reasons.push(`同じ問いにしない理由：${blockers.join('・')}`);
  }
  return {
    score: Math.round(score * 1000) / 1000,
    verdict,
    reasons,
    detail: { a: A, b: B, shared, onlyA, onlyB, conceptScore, restScore, qtypeScore },
  };
}

/**
 * 既存記事の中から、同じ問い・近い問いを探す（スコアの高い順）。
 * @param {string} question
 * @param {{slug: string, title: string}[]} articles
 */
export function findIntentMatches(question, articles, th = INTENT_THRESHOLDS) {
  return articles
    .filter((a) => a?.title)
    .map((a) => ({ article: a, ...compareIntent(question, a.title, th) }))
    .filter((m) => m.verdict !== 'new')
    .sort((x, y) => (x.verdict === y.verdict ? y.score - x.score : x.verdict === 'same' ? -1 : 1));
}

/** 一番近い「同じ問い」の記事（無ければ null） */
export function sameIntent(question, articles, th = INTENT_THRESHOLDS) {
  return findIntentMatches(question, articles, th).find((m) => m.verdict === 'same') ?? null;
}
