/**
 * AI が書いた記事の品質評価（R4-C）。規則だけで決まる（同じ入力なら同じ結果）。
 *
 * 止める問題（blocking。1つでもあれば掲載できない）:
 *  - untraced        入力（スタッフの答え・修正・事例・料金表・既存記事・出典）にたどれない文
 *  - number          入力に無い数字（料金・時間・回数・割合など）
 *  - medical         医療・効果の断定（治る・改善します・副作用・発毛 など）
 *  - claim           根拠の無い言い切り（必ず・絶対・100%・日本一・No.1 など）
 *  - place-*         地名の機械的な挿入（題名・小見出しの地名、「草津で人気の」の形、本文での繰り返し）
 *  - duplicate-*     既存記事と同じ問い（新しい記事のとき）・本文がほぼ同じ
 *  - no-answer       冒頭の答えが無い
 * 題名・小見出しも、医療の断定・言い切り・数字・地名を確かめる（小見出しは定型の問いのため、たどれるかは確かめない）。
 * 気をつけること（warning。点数を下げるが止めない）: 短すぎる・長すぎる、問いの形でない小見出し・題名、長すぎる文、見出しの無い本文
 *
 * 点数 = 100 − 25 × 止める問題 − 5 × 気をつけること（0 未満は 0）
 */
import { baseNorm, splitSentences, ngrams, jaccard } from './text.mjs';
import { compareIntent } from './intent.mjs';

export const QUALITY_DEFAULTS = {
  places: ['南草津', '草津', '滋賀', '栗東', '守山', '大津', '瀬田', '琵琶湖', '近江'],
  maxPlaceMentions: 1,
  minChars: 80,
  maxChars: 6000,
  maxSentenceChars: 120,
  traceContainment: 0.85,
  duplicateBody: 0.5,
};

const MEDICAL = /治(る|り|ります|せ|療)|完治|改善(します|する|できます)|効(く|きます)|効果があり|副作用|医学的|医療|皮膚科|アレルギー(が出ない|になりません|は起き)|頭皮の(病気|炎症)|発毛|育毛|抜け毛が(止|減)|薄毛が(治|改善)|安全です|無害/;
const CLAIM = /必ず|絶対|100\s*[%％]|誰でも|日本一|No\.?\s*1|ナンバーワン|業界初|最高の|地域(最|一)|唯一の/i;

/** 数字のかたまり（NFKC 後）。カンマを除いた値で比べる */
const numbersIn = (s) => [...String(s ?? '').normalize('NFKC').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, ''));

/** 記事の文（場所つき） */
function articleSentences(draft) {
  const out = [];
  for (const s of splitSentences(draft.answer)) out.push({ where: '冒頭の答え', text: s });
  (draft.sections ?? []).forEach((sec, i) => {
    for (const p of sec.paras ?? []) for (const s of splitSentences(p)) out.push({ where: `本文${i + 1}${sec.h ? `「${sec.h}」` : ''}`, text: s });
    for (const l of sec.list ?? []) out.push({ where: `本文${i + 1}の箇条書き`, text: l });
  });
  return out;
}

/**
 * @param {{ draft: {title: string, answer: string, sections: {h?: string, paras: string[], list?: string[], cta?: boolean}[]},
 *   trace: { staff?: string[], works?: {slug?: string, title?: string, text: string}[], menu?: {name: string, price: number, minutes?: number}[], existing?: string[], sources?: {url: string, title?: string, summary?: string}[] },
 *   mode?: 'new'|'update', targetSlug?: string|null, existingArticles?: {slug: string, title: string, text?: string}[], config?: Partial<typeof QUALITY_DEFAULTS> }} o
 */
export function evaluateArticle({ draft, trace = {}, mode = 'new', targetSlug = null, existingArticles = [], config = {} }) {
  const cfg = { ...QUALITY_DEFAULTS, ...config };
  /** @type {{code: string, severity: 'blocking'|'warning', message: string, where?: string}[]} */
  const issues = [];
  const block = (code, message, where) => issues.push({ code, severity: 'blocking', message, where });
  const warn = (code, message, where) => issues.push({ code, severity: 'warning', message, where });

  // ── 入力（たどれる先）
  const inputTexts = [
    ...(trace.staff ?? []),
    ...(trace.works ?? []).flatMap((w) => [w.title ?? '', w.text ?? '']),
    ...(trace.existing ?? []),
    ...(trace.sources ?? []).flatMap((s) => [s.title ?? '', s.summary ?? '']),
  ].filter(Boolean);
  const inputSentences = inputTexts.flatMap(splitSentences).map(baseNorm).filter((x) => x.length >= 4);
  const inputNumbers = new Set([
    ...inputTexts.flatMap(numbersIn),
    ...(trace.menu ?? []).flatMap((m) => [String(m.price), m.minutes != null ? String(m.minutes) : null].filter(Boolean)),
  ]);

  const sentences = articleSentences(draft);
  if (!String(draft.answer ?? '').trim()) block('no-answer', '冒頭の答えがありません');

  // ── 1. 文が入力にたどれるか
  const traced = [];
  for (const s of sentences) {
    const core = s.text.replace(/^「[^」]+」では、/, ''); // 事例の題名の前置き（題名は入力）
    const n = baseNorm(core);
    if (n.length < 6) continue;
    // 記事の文が入力の文の一部（そのまま・短くしたもの）ならたどれる。入力の文に何かを書き足した文は、
    // 足した部分が短い（つなぎの語程度・6文字まで）ときだけ認める（「入力の文＋作った主張」を通さない）
    let ok = inputSentences.some((x) => x.length >= 6 && (x.includes(n) || (n.includes(x) && n.length - x.length <= 6)));
    if (!ok) {
      const tri = ngrams(n, 3);
      ok = inputSentences.some((x) => {
        const xt = ngrams(x, 3);
        let k = 0;
        for (const g of tri) if (xt.has(g)) k++;
        return tri.size > 0 && k / tri.size >= cfg.traceContainment;
      });
    }
    traced.push({ ...s, traced: ok });
    if (!ok) block('untraced', `入力（答え・事例・料金表・出典）にたどれない文：「${s.text.slice(0, 40)}」`, s.where);
  }

  // ── 2. 入力に無い数字
  for (const s of [{ where: '題名', text: draft.title }, ...sentences, ...(draft.sections ?? []).map((x, i) => ({ where: `小見出し${i + 1}`, text: x.h ?? '' }))]) {
    for (const v of numbersIn(s.text)) if (!inputNumbers.has(v)) block('number', `入力に無い数字「${v}」`, s.where);
  }

  // ── 3. 医療・効果の断定、根拠の無い言い切り
  const headings = (draft.sections ?? []).map((x, i) => ({ where: `小見出し${i + 1}`, text: x.h ?? '' }));
  for (const s of [{ where: '題名', text: draft.title }, ...headings, ...sentences]) {
    const m = MEDICAL.exec(s.text);
    if (m) block('medical', `医療・効果の断定「${m[0]}」は書けません`, s.where);
    const c = CLAIM.exec(s.text);
    if (c) block('claim', `根拠の無い言い切り「${c[0]}」`, s.where);
  }

  // ── 4. 地名の機械的な挿入（店の案内・予約の案内の節 cta だけは地名を許す）
  const placeRe = new RegExp(cfg.places.join('|'), 'g');
  const count = (t) => (String(t ?? '').match(placeRe) ?? []).length;
  if (count(draft.title)) block('place-title', '題名に地名を入れない（読者の問いの形にする）', '題名');
  (draft.sections ?? []).forEach((s, i) => { if (!s.cta && count(s.h)) block('place-heading', `小見出しに地名「${s.h}」`, `小見出し${i + 1}`); });
  const bodyText = [draft.answer, ...(draft.sections ?? []).filter((s) => !s.cta).flatMap((s) => [...(s.paras ?? []), ...(s.list ?? [])])].join('\n');
  const n = count(bodyText);
  if (n > cfg.maxPlaceMentions) block('place-repeat', `本文に地名が ${n}回（上限 ${cfg.maxPlaceMentions}回。地名は店の案内の節だけ）`);
  const stuffing = new RegExp(`(${cfg.places.join('|')})(で|の|エリアで|周辺で)(人気|おすすめ|評判|話題|一番|No|美容室|美容院|ヘアサロン)`);
  if (stuffing.test(bodyText)) block('place-pattern', '「草津で人気の」「草津の美容室」のような地名の決まり文句');

  // ── 5. 既存記事との重複
  const others = existingArticles.filter((a) => a.slug !== targetSlug);
  if (mode === 'new') {
    for (const a of others) {
      const r = compareIntent(draft.title, a.title);
      if (r.verdict === 'same') block('duplicate-intent', `既存記事「${a.title}」と同じ問い（新しい記事にせず更新する）`);
    }
  }
  const myShingles = ngrams(baseNorm(bodyText), 4);
  for (const a of others) {
    if (!a.text) continue;
    const j = jaccard(myShingles, ngrams(baseNorm(a.text), 4));
    if (j >= cfg.duplicateBody) block('duplicate-body', `既存記事「${a.title}」と本文がほぼ同じ（一致 ${j.toFixed(2)}）`);
  }

  // ── 6. 読みやすさ
  const chars = baseNorm(bodyText).length;
  if (chars < cfg.minChars) warn('too-short', `本文が短い（${chars}文字）。答えと条件を補うと読みやすくなります`);
  if (chars > cfg.maxChars) warn('too-long', `本文が長い（${chars}文字）`);
  if (!/[？?]$/.test(String(draft.title ?? '').trim()) && !/こと$|とき$|方法$/.test(String(draft.title ?? '').trim())) warn('title-not-question', '題名が読者の問いの形になっていません');
  (draft.sections ?? []).forEach((s, i) => {
    if (s.cta) return;
    if (!s.h) warn('no-heading', `本文${i + 1}に小見出しがありません`);
    else if (!/[？?]$/.test(s.h.trim())) warn('heading-not-question', `小見出し「${s.h}」が問いの形ではありません`);
  });
  for (const s of sentences) if (s.text.length > cfg.maxSentenceChars) warn('long-sentence', `長い文（${s.text.length}文字）`, s.where);

  const blocking = issues.filter((i) => i.severity === 'blocking');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const score = Math.max(0, 100 - 25 * blocking.length - 5 * warnings.length);
  return {
    score, publishable: blocking.length === 0, blocking, warnings,
    stats: { sentences: sentences.length, traced: traced.filter((x) => x.traced).length, checked: traced.length, chars, placeMentions: n },
  };
}

/** 確認画面に出す短い文 */
export function qualityText(q) {
  const head = `品質チェック：${q.score}点・止める問題 ${q.blocking.length}件・気をつけること ${q.warnings.length}件（入力にたどれる文 ${q.stats.traced}/${q.stats.checked}）`;
  const lines = [head, ...q.blocking.slice(0, 4).map((i) => `✕ ${i.message}${i.where ? `（${i.where}）` : ''}`), ...q.warnings.slice(0, 3).map((i) => `△ ${i.message}`)];
  if (!q.publishable) lines.push('止める問題を直すまで掲載できません（「この段落を直す」などで直せます）。');
  return lines.join('\n');
}

/**
 * 記事の下書きの生成の上限（大量生成をしない）。直近7日の生成数が上限に達したら作らない。
 */
export class GenerationLimiter {
  /** @param {import('node:sqlite').DatabaseSync} db @param {{ maxPerWeek: number, now?: () => number }} o */
  constructor(db, { maxPerWeek, now = Date.now }) {
    this.db = db;
    this.maxPerWeek = maxPerWeek;
    this.now = now;
  }
  check(kind = 'column-draft') {
    const since = new Date(this.now() - 7 * 86_400_000).toISOString();
    const rows = this.db.prepare('SELECT created_at FROM generation_log WHERE kind = ? AND created_at >= ? ORDER BY created_at').all(kind, since);
    const used = rows.length;
    const nextAt = used >= this.maxPerWeek ? new Date(Date.parse(rows[used - this.maxPerWeek].created_at) + 7 * 86_400_000).toISOString() : null;
    return { ok: used < this.maxPerWeek, used, max: this.maxPerWeek, nextAt };
  }
  record({ kind = 'column-draft', postId, staffId }) {
    const r = this.db.prepare('INSERT INTO generation_log (kind, post_id, staff_id, created_at) VALUES (?,?,?,?)').run(kind, postId ?? null, staffId ?? null, new Date(this.now()).toISOString());
    return Number(r.lastInsertRowid);
  }
  /**
   * 確かめて、空きがあればその場で1件分を押さえる（同じトランザクションの中で。同時に何人が作っても上限を超えない）。
   * 生成に失敗したら release で戻す。
   */
  reserve({ kind = 'column-draft', postId, staffId }) {
    const c = this.check(kind);
    if (!c.ok) return { ...c, id: null };
    return { ...c, ok: true, id: this.record({ kind, postId, staffId }) };
  }
  release(id) {
    if (id != null) this.db.prepare('DELETE FROM generation_log WHERE id = ?').run(id);
  }
}
