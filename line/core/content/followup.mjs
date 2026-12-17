/**
 * 担当の美容師への適応型の追加質問（R4-C）。
 *
 * 選んだ話題（コラムの候補）に対して、手元の根拠（相談メモの答え・条件・お手入れ、公開事例の判断、既存記事の本文）に
 * 足りない項目だけを聞く。最大3問（設定で1〜3）。どの質問も飛ばせる（「答えずに進む」で残りも飛ばす）。
 * 答えはそのまま記事の材料になる（AI に推測させない）。
 *
 * 項目（優先順）:
 *   answer        この問いに、ひとことで答えるなら？                 … 答えが無いとき（必須）
 *   conditions    実際にはどんな場合に勧めませんか？                 … 向き・不向きが無いとき
 *   judgment      実際の施術で、何を見て決めていますか？             … 実例の事例も、判断の文も無いとき（施術の話題）
 *   care          家では、どう手入れすると持ちますか？               … お手入れの話題・季節の話題で、お手入れの文が無いとき
 *   beforeConsult 相談のとき、お客様に伝えてほしいことは？           … 悩みの話題で、相談前の文が無いとき
 */

export const FOLLOW_QUESTIONS = {
  answer: 'この問いに、ひとことで答えるなら？',
  conditions: '実際にはどんな場合に勧めませんか？',
  judgment: '実際の施術で、何を見て決めていますか？（どこを見て、どう判断したか）',
  care: '家では、どう手入れすると持ちますか？',
  beforeConsult: '相談のとき、お客様に伝えてほしいことは？',
};

const TREATMENT_TOPICS = ['cut', 'color', 'bleach', 'straight', 'perm', 'treatment', 'spa'];
const CARE_WORDS = /乾かし|乾かす|洗|手入れ|つけ|なじませ|ドライヤー|ブラシ/;

/**
 * 足りない項目（質問の候補）を優先順に返す
 * @param {{ topics: string[], mode: 'new'|'update', materials: {answer: string[], conditions: string[], care: string[], beforeConsult: string[], cases: any[], judgment?: string[]},
 *   existing?: {answer?: string, sections?: {h?: string, paras: string[]}[]} | null, insights?: {count: {real: number}, judgment: any[], care: any[]} | null, max?: number }} o
 * @returns {{ kind: string, q: string, why: string }[]}
 */
export function followUpQuestions({ topics, mode, materials: m, existing = null, insights = null, max = 3 }) {
  const existingText = (existing?.sections ?? []).flatMap((s) => [s.h ?? '', ...(s.paras ?? [])]).join('\n');
  const has = {
    answer: m.answer.length > 0 || (mode === 'update' && !!existing?.answer),
    // 向き・不向きは、既存記事の更新でも新しく聞く（更新の目的になりやすい。既存の文では判断しない）
    conditions: m.conditions.length > 0,
    judgment: m.cases.some((c) => c.judgment) || (m.judgment ?? []).length > 0 || (insights?.judgment?.length ?? 0) > 0,
    care: m.care.length > 0 || m.cases.some((c) => c.care) || CARE_WORDS.test(existingText) || (insights?.care?.length ?? 0) > 0,
    beforeConsult: m.beforeConsult.length > 0 || /相談|伝え/.test(existingText),
  };
  const isTreatment = topics.some((t) => TREATMENT_TOPICS.includes(t));
  const need = [
    ['answer', !has.answer, '冒頭の答えの材料が無い'],
    ['conditions', !has.conditions, '勧めない場合（向き・不向き）の材料が無い'],
    ['judgment', isTreatment && !has.judgment, '実例の判断（事例）の材料が無い'],
    ['care', (topics.includes('homecare') || topics.includes('season')) && !has.care, 'お手入れの材料が無い'],
    ['beforeConsult', topics.includes('concern') && !has.beforeConsult, '相談の前に伝えることの材料が無い'],
  ];
  const n = Math.max(1, Math.min(3, max));
  return need.filter(([, missing]) => missing).slice(0, n).map(([kind, , why]) => ({ kind: String(kind), q: FOLLOW_QUESTIONS[kind], why: String(why) }));
}

/** 答えを材料に足す（answer は先頭に、そのほかは末尾に） */
export function applyFollowUps(materials, followUps) {
  const m = structuredClone(materials);
  m.judgment ??= [];
  for (const f of followUps ?? []) {
    if (!f.a) continue;
    if (f.kind === 'answer') m.answer.unshift(f.a);
    else (m[f.kind] ??= []).push(f.a);
  }
  return m;
}
