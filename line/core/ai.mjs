/**
 * 文章の下書き（AiWriter）。
 *
 * MockAiWriter はスタッフが実際に入力した文章を並べ替え・要約するだけで、新しい事実を足さない。
 * （顧客の年齢・住所・声・効果・薬剤・技術履歴・医療的な断定・架空の監修者は作らない）
 * 画像は AI に渡さない（引数に画像が無い設計）。
 * ClaudeAiWriter は承認後に差し替えるための無効な雛形（キー無し・呼ばない）。
 *
 * @typedef {object} AiWriter
 * @property {(input: CaseInput) => Promise<CaseDraft>} writeCase
 * @property {(input: ColumnInput) => Promise<ColumnDraft>} writeColumn
 *
 * @typedef {{ treatments: string[], hairstyle: string, request?: string, answers: Record<string,string>, staffName: string }} CaseInput
 * @typedef {{ title: string, lead: string, request?: string, judgment: string, finish?: string, care?: string }} CaseDraft
 * @typedef {{ h?: string, paras: string[], list?: string[] }} Section
 * @typedef {{ title: string, topics: string[], authorId: string, mode: 'new'|'update', existing?: {title: string, answer: string, sections: Section[], date?: string},
 *   materials: { answer: string[], conditions: string[], cases: {slug: string, title: string, judgment: string, care?: string, menu?: string[]}[], care: string[], beforeConsult: string[] } }} ColumnInput
 * @typedef {{ title: string, answer: string, sections: Section[], topics: string[], relatedWorks: string[], relatedMenu: string[], authorId: string, originalDate?: string }} ColumnDraft
 */

export class AiError extends Error {}

/** 文に分ける（。！？改行） */
export function sentences(s) {
  return String(s ?? '')
    .split(/(?<=[。！？!?])|\n+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => (/[。！？!?」）)]$/.test(x) ? x : x + '。'));
}
const join = (arr) => arr.filter(Boolean).join('');
const normSentence = (x) => String(x).replace(/[\s。、！？!?「」]/g, '');

const PRODUCTS = ['洗い流さないトリートメント', 'トリートメント', 'オイル', 'ワックス', 'バーム', 'スタイリング剤', 'ミルク'];
const FALLBACK = {
  answer: 'もう少しくわしく',
  conditions: '向き・不向きは？',
  care: '家では、どうする？',
  beforeConsult: '相談のときに伝えることは？',
  supplement: 'ほかに気をつけることは？',
};

/**
 * 段落に合う小見出し（読者の問いの形）。段落の中にある言葉が条件を満たすときだけ、その問いを使う
 * （段落が答えになっている問いだけ。言葉が無ければ種類ごとの一般的な問い）。新しい事実は足さない。
 * @param {'answer'|'conditions'|'care'|'beforeConsult'|'supplement'} kind
 * @param {string} text
 */
export function headingFor(kind, text) {
  const s = String(text ?? '');
  const product = PRODUCTS.find((p) => s.includes(p));
  const dry = /乾かす|乾かし|乾かして|ドライヤー/.test(s);
  if (dry && /先に|最後に|から先|順番|順に/.test(s)) return '乾かす順番は？';
  if (product && /つけすぎ|つける量|量を|少しだけ|たっぷり/.test(s)) return `${product}は、どのくらいつける？`;
  if (product && /(毛先|根元|中間|表面)(に|へ|だけ)/.test(s) && /つけ|なじませ|のば/.test(s)) return `${product}は、どこにつける？`;
  if (/根元/.test(s) && /ぺたん|つぶれ/.test(s)) return '根元がぺたんとするときは？';
  if (dry) return 'どう乾かす？';
  if (/メガネ|眼鏡/.test(s)) return 'メガネをよく使う人は？';
  if (/境目/.test(s)) return '境目が出やすいのは、どんなとき？';
  if (/勧め(ません|ない)|向いていない|おすすめしない|避け/.test(s)) return '勧めないのは、どんなとき？';
  return FALLBACK[kind] ?? FALLBACK.supplement;
}
const firstClause = (s) => String(s ?? '').split(/[、。,.！？!?\n]/)[0].trim();
const noPeriod = (s) => String(s ?? '').trim().replace(/[。.]+$/, '');

export class MockAiWriter {
  constructor() {
    /** true の間は必ず失敗（テスト・模擬画面の「AI失敗」スイッチ） */
    this.forceFail = false;
  }
  #maybeFail() {
    if (this.forceFail) throw new AiError('mock: AI の生成に失敗しました（テスト用の強制失敗）');
  }

  /** @param {CaseInput} i @returns {Promise<CaseDraft>} */
  async writeCase(i) {
    this.#maybeFail();
    const tr = i.treatments.join('＋');
    const judgmentParts = [i.answers.judgment, ...Object.entries(i.answers).filter(([k]) => !['judgment', 'care', 'request'].includes(k)).map(([, v]) => v)];
    const judgment = join(judgmentParts.flatMap(sentences));
    const request = i.request ? join(sentences(i.request)) : undefined;
    const care = i.answers.care ? join(sentences(i.answers.care)) : undefined;
    const clause = firstClause(i.request);
    const title = clause && clause.length <= 22 ? `${clause}、${i.hairstyle}の${tr}` : `${i.hairstyle}の${tr}`;
    const lead = ((request ? `ご希望は「${noPeriod(sentences(i.request)[0])}」。` : '') + (sentences(judgment)[0] ?? '')).slice(0, 140);
    return { title, lead, request, judgment, care };
  }

  /**
   * コラムの下書き（模擬）。生成仕様は README「コラム本文の生成仕様（模擬）」。
   * - 冒頭の答え = 相談メモ／補足の答えの最初の2文。3文目以降は本文へ
   * - 本文 = スタッフの答え（条件・お手入れ・相談の前に・事例の判断）を、それぞれ内容に合う「問いの小見出し」の下に置く。
   *   小見出しは段落の中にある言葉だけから選ぶ（headingFor）。新しい事実は足さない
   * - 冒頭の答えと同じ文は本文に繰り返さない
   * - 追加の材料が無ければ本文は空（問いと短い答えだけの Q&A）
   * @param {ColumnInput} i @returns {Promise<ColumnDraft>}
   */
  async writeColumn(i) {
    this.#maybeFail();
    const m = i.materials;
    /** @type {Section[]} */
    let sections = [];
    if (i.mode === 'update' && i.existing) sections = structuredClone(i.existing.sections);
    const first = m.answer.length ? sentences(m.answer[0]) : [];
    const answer = first.length ? join(first.slice(0, 2)) : i.existing?.answer ?? '';
    const inAnswer = new Set(sentences(answer).map(normSentence));
    const seen = new Set(sections.flatMap((x) => x.paras.flatMap(sentences)).map(normSentence));
    const add = (h, para) => {
      // 冒頭の答え・既にある文と同じ文は入れない（結論の繰り返しをしない）
      const ss = sentences(para).filter((x) => !inAnswer.has(normSentence(x)) && !seen.has(normSentence(x)));
      if (!ss.length) return;
      ss.forEach((x) => seen.add(normSentence(x)));
      const p = join(ss);
      const sec = sections.find((x) => x.h === h);
      if (sec) sec.paras.push(p);
      else sections.push({ h, paras: [p] });
    };
    if (first.length > 2) add(headingFor('answer', join(first.slice(2))), join(first.slice(2)));
    for (const c of m.conditions) add(headingFor('conditions', c), c);
    // 追加質問で担当が答えた「実際の施術で見ていること」（R4-C）
    for (const c of m.judgment ?? []) add(headingFor('supplement', c), c);
    for (const c of m.care) add(headingFor('care', c), c);
    for (const c of m.cases) {
      const j = join(sentences(c.judgment).slice(0, 2));
      if (j) add(`事例「${c.title}」では、どうした？`, `「${c.title}」では、${j}`);
      if (c.care) add(headingFor('care', c.care), c.care);
    }
    for (const c of m.beforeConsult) add(headingFor('beforeConsult', c), c);
    return {
      title: i.mode === 'update' && i.existing ? i.existing.title : i.title,
      answer,
      sections,
      topics: i.topics,
      relatedWorks: [...new Set(m.cases.map((c) => c.slug))],
      relatedMenu: [...new Set(m.cases.flatMap((c) => c.menu ?? []))],
      authorId: i.authorId,
      originalDate: i.existing?.date,
    };
  }

  /** 「短く」: 各段落を最初の1文に、箇条書きは3つまで（新しい文は足さない） @param {ColumnDraft} d */
  async shorten(d) {
    this.#maybeFail();
    return {
      ...d,
      answer: sentences(d.answer)[0] ?? d.answer,
      sections: d.sections.map((s) => ({ ...s, paras: s.paras.map((p) => sentences(p)[0] ?? p), list: s.list?.slice(0, 3) })),
    };
  }
}

/** 承認後の差し替え用（無効）。画像は送らない設計。呼ぶと例外。 */
export class ClaudeAiWriter {
  async writeCase() {
    throw new AiError('ClaudeAiWriter は無効です（外部AIへの送信は承認後。ANTHROPIC_API_KEY は設定しない）');
  }
  async writeColumn() {
    throw new AiError('ClaudeAiWriter は無効です');
  }
  async shorten() {
    throw new AiError('ClaudeAiWriter は無効です');
  }
}

/** 段落の一覧（「この段落を直す」用）。answer を 0 番、本文を 1.. 番にする @param {ColumnDraft} d */
export function paragraphs(d) {
  const out = [{ ref: 'answer', text: d.answer }];
  d.sections.forEach((s, si) => s.paras.forEach((p, pi) => out.push({ ref: `${si}.${pi}`, text: p, h: s.h })));
  return out;
}
