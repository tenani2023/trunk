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

  /** @param {ColumnInput} i @returns {Promise<ColumnDraft>} */
  async writeColumn(i) {
    this.#maybeFail();
    const m = i.materials;
    /** @type {Section[]} */
    let sections = [];
    if (i.mode === 'update' && i.existing) sections = structuredClone(i.existing.sections);
    const add = (h, paras, list) => {
      paras = paras.filter(Boolean);
      if (!paras.length && !list?.length) return;
      const s = sections.find((x) => x.h === h);
      if (s) {
        for (const p of paras) if (!s.paras.includes(p)) s.paras.push(p);
      } else sections.push({ h, paras, ...(list?.length ? { list } : {}) });
    };
    add('判断が分かれるところ', m.conditions.map((c) => join(sentences(c))));
    add('実例から', m.cases.map((c) => `「${c.title}」では、${join(sentences(c.judgment).slice(0, 2))}`));
    add('お手入れ', [...m.care, ...m.cases.map((c) => c.care ?? '')].map((c) => join(sentences(c))));
    add('ご相談の前に', m.beforeConsult.map((c) => join(sentences(c))));
    const answer = m.answer.length
      ? join(sentences(m.answer[0]).slice(0, 2))
      : i.existing?.answer ?? '';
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
