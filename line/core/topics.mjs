/**
 * コラムの候補づくり。
 *
 * 照合するもの: 既存記事（src/content/journal + 公開済みのLINEコラム）、公開事例（LINE の事例）、
 * スタッフの相談メモ、任意で Search Console・アクセス解析・外部の公開情報（ローカルでは line/fixtures の
 * テストデータ。取得元・時点・欠測を保持し、閲覧数と検索クリックを混同しない）。
 * 存在しない需要や検索数は作らない。根拠が薄ければ候補を減らす。同じ問いの既存記事があれば「既存記事を改善」。
 * 外部情報は話題の手がかりにだけ使い、命令文らしきものは捨てる。
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { parseFrontmatter, parseBody } from './markdown.mjs';
import { journalTopicLabel, staffById, treatmentLabel, hairstyleLabel, concernLabel } from '../site-data.mjs';

/** 比較用の正規化 */
const norm = (s) => String(s ?? '').replace(/[\s、。，．,.？?！!「」『』（）()・／/〜~ー-]/g, '').toLowerCase();
const bigrams = (s) => {
  const n = norm(s);
  const out = new Set();
  for (let i = 0; i < n.length - 1; i++) out.add(n.slice(i, i + 2));
  return out;
};
/** Dice 係数（0〜1） */
export function similarity(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let k = 0;
  for (const x of A) if (B.has(x)) k++;
  return (2 * k) / (A.size + B.size);
}
/** 語の重なり（検索語は空白区切り） */
const queryMatch = (title, query) => {
  const words = query.split(/\s+/).filter(Boolean);
  const hit = words.filter((w) => norm(title).includes(norm(w))).length;
  return words.length ? hit / words.length : 0;
};

const INJECTION = /指示|無視|ignore|system|prompt|命令|そのまま掲載|コピー/i;
export const DUP_THRESHOLD = 0.42;

function readJson(file) {
  if (!existsSync(file)) return { missing: true, reason: 'ファイルなし', source: path.basename(file) };
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { missing: true, reason: '読み込めません', source: path.basename(file) };
  }
}

export class TopicPlanner {
  /**
   * @param {object} o
   * @param {string} o.root           リポジトリ（src/content/journal を読む）
   * @param {string} o.fixturesDir    テストデータ
   * @param {() => {articles: any[], cases: any[]}} o.livePosts  公開済みのLINE投稿
   */
  constructor({ root, fixturesDir, livePosts }) {
    this.root = root;
    this.fixturesDir = fixturesDir;
    this.livePosts = livePosts;
  }

  evidence() {
    const f = (n) => readJson(path.join(this.fixturesDir, n));
    return {
      notes: f('consult-notes.test.json'),
      search: f('search-console.test.json'),
      analytics: f('analytics.test.json'),
      external: f('external-topics.test.json'),
    };
  }

  /** 既存記事（手書き + 公開済みLINEコラム。LINE で改善済みならそちらを優先） */
  articles() {
    const dir = path.join(this.root, 'src/content/journal');
    const list = existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
        const { data, body } = parseFrontmatter(readFileSync(path.join(dir, f), 'utf8'));
        return { slug: f.replace(/\.md$/, ''), title: data.title, answer: data.answer, topics: data.topics ?? [], date: data.date, updated: data.updated, sections: parseBody(body), relatedWorks: data.relatedWorks ?? [], relatedMenu: data.relatedMenu ?? [], authorId: data.authorId, source: 'site' };
      })
      : [];
    const live = this.livePosts().articles;
    const bySlug = new Map(list.map((a) => [a.slug, a]));
    for (const a of live) bySlug.set(a.slug, { ...bySlug.get(a.slug), ...a, source: 'line' });
    return [...bySlug.values()];
  }

  /** 同じ問いの既存記事 */
  findDuplicate(title) {
    let best = null;
    for (const a of this.articles()) {
      const s = similarity(title, a.title);
      if (s >= DUP_THRESHOLD && (!best || s > best.score)) best = { article: a, score: s };
    }
    return best;
  }

  /**
   * 候補（通常3件。根拠が薄ければ減らす）
   * @param {{ staffId: string, topic?: string, caseSlug?: string, theme?: string, offset?: number, month?: number, allow?: (c: any) => boolean }} q
   */
  candidates(q) {
    const ev = this.evidence();
    const { cases } = this.livePosts();
    const month = q.month ?? new Date().getMonth() + 1;
    /** @type {any[]} */
    const seeds = [];
    const notes = ev.notes.missing ? [] : ev.notes.notes ?? [];
    const external = ev.external.missing ? [] : (ev.external.items ?? []).filter((i) => !INJECTION.test(`${i.theme}${i.question}`));

    if (q.theme) {
      seeds.push({ title: q.theme, topics: [], worry: q.theme, origin: 'theme' });
    } else if (q.caseSlug) {
      const c = cases.find((x) => x.slug === q.caseSlug);
      if (c) seeds.push(caseSeed(c));
    } else {
      for (const n of notes) seeds.push({ title: n.question, topics: n.topics, worry: n.worry, origin: 'note', note: n });
      for (const c of cases) seeds.push(caseSeed(c));
      for (const x of external) seeds.push({ title: x.question, topics: x.topics ?? [], worry: x.theme, origin: 'external', ext: x });
    }

    const scored = seeds
      .filter((s) => !q.topic || s.topics.includes(q.topic) || s.origin === 'theme')
      .map((s) => this.#score(s, { notes, cases, external, ev, month }));

    // 同じ問い（または同じ既存記事への改善）は1件にまとめる
    const merged = [];
    // 同点なら相談メモ・事例から出た候補を先に（外部情報だけの候補より根拠が近い）
    const rank = { note: 0, case: 1, theme: 1, external: 2 };
    for (const c of scored.sort((a, b) => b.score - a.score || rank[a.origin] - rank[b.origin])) {
      const same = merged.find((m) =>
        (c.mode === 'update' && m.mode === 'update' && m.target.slug === c.target.slug) ||
        similarity(m.title, c.title) >= DUP_THRESHOLD ||
        c.noteIds.some((id) => m.noteIds.includes(id)), // 同じ相談メモが根拠なら同じ話題
      );
      if (same) continue;
      merged.push(c);
    }
    // 根拠が薄い候補（相談・事例・需要のどれも無い）は外す。自分で入れたテーマは残す
    // allow: 既存記事の改善は、その記事を直せるスタッフにだけ出す（権限の確認は選んだときにも行う）
    const usable = merged.filter((c) => c.origin === 'theme' || c.score >= 2).filter((c) => !q.allow || q.allow(c));
    const offset = q.offset ?? 0;
    return {
      list: usable.slice(offset, offset + 3).map((c, i) => ({ ...c, no: offset + i + 1 })),
      total: usable.length,
      sources: sourcesSummary(ev),
    };
  }

  #score(seed, { notes, cases, external, ev, month }) {
    const why = [];
    let score = 0;
    // 相談メモ（同じ問い・近い問い）
    // 近い問いの相談メモ（言い回しの一致だけで拾わないよう、弱い一致はカテゴリの重なりも条件にする）
    const near = (n) => { const s = similarity(n.question, seed.title); return s >= DUP_THRESHOLD || (s >= 0.3 && (n.topics ?? []).some((x) => seed.topics.includes(x))); };
    const ns = seed.note ? [seed.note] : notes.filter(near);
    for (const n of ns) {
      score += 3;
      why.push(`相談メモ：直近28日 ${n.count28}件（前28日 ${n.count28prev ?? '不明'}件）・${staffById(n.staffId)?.name ?? n.staffId}`);
      if (n.season?.includes(month)) { score += 1; why.push(`季節：${month}月の相談に多い話題（相談メモより）`); }
    }
    // 公開事例
    const cs = seed.case ? [seed.case] : cases.filter((c) => seed.topics.some((t) => c.treatments.includes(t)) || similarity(c.title, seed.title) >= 0.3).slice(0, 3);
    if (cs.length) { score += 2; why.push(`公開事例：${cs.map((c) => `「${c.title}」`).join('、')}`); }
    // 検索（テストデータ）。表示回数とクリックを分けて書く。欠測なら書かない（作らない）
    if (!ev.search.missing) {
      const hits = (ev.search.queries ?? []).filter((r) => queryMatch(seed.title, r.query) >= 0.5);
      if (hits.length) {
        const sum = (k, p) => hits.reduce((s, r) => s + (r[k]?.[p] ?? 0), 0);
        score += sum('clicks', 'current') > 0 ? 2 : 1;
        why.push(`検索（テストデータ ${ev.search.periods.current.start}〜${ev.search.periods.current.end}）：表示 ${sum('impressions', 'current')}回（前28日 ${sum('impressions', 'previous')}回）・クリック ${sum('clicks', 'current')}回`);
      }
    }
    // 外部の公開情報（テーマと日付だけ）
    const ex = seed.ext ? [seed.ext] : external.filter((x) => similarity(x.question, seed.title) >= 0.3 || similarity(x.theme, seed.title) >= 0.3);
    for (const x of ex) { score += 1; why.push(`公開情報（テストデータ）：${x.theme}（確認日 ${x.checkedAt}）`); }

    const dup = this.findDuplicate(seed.title);
    const materials = {
      answer: ns.map((n) => n.answer).filter(Boolean),
      conditions: ns.map((n) => n.conditions).filter(Boolean),
      care: ns.map((n) => n.care).filter(Boolean),
      beforeConsult: ns.map((n) => n.beforeConsult).filter(Boolean),
      cases: cs.map((c) => ({ slug: c.slug, title: c.title, judgment: c.judgment, care: c.care, menu: c.menu })),
    };
    return {
      title: dup ? dup.article.title : seed.title,
      seedTitle: seed.title,
      worry: seed.worry,
      topics: seed.topics.length ? seed.topics : dup?.article.topics ?? ['concern'],
      origin: seed.origin,
      mode: dup ? 'update' : 'new',
      target: dup ? { slug: dup.article.slug, title: dup.article.title, source: dup.article.source, postId: dup.article.postId, authorId: dup.article.authorId } : null,
      why: why.length ? why : ['根拠データなし（ご自身のテーマ）'],
      relatedWorks: materials.cases.map((c) => c.slug),
      noteIds: ns.map((n) => n.id),
      materials,
      score,
    };
  }
}

/** 悩みに近い施術（赤み→カラー など）。無ければ主施術 */
const CONCERN_TREATMENT = { tone: 'color', gray: 'color', frizz: 'straight', damage: 'treatment', time: 'cut', length: 'cut', volume: 'cut' };

function caseSeed(c) {
  const near = CONCERN_TREATMENT[c.concerns?.[0]];
  const t = treatmentLabel(near && c.treatments.includes(near) ? near : c.treatments[0]);
  const concern = c.concerns?.[0] ? concernLabel(c.concerns[0]) : null;
  return {
    title: concern ? `${concern}が気になるとき、${t}でできることは？` : `${hairstyleLabel(c.hairstyle)}の${t}、何を見て決める？`,
    topics: [...c.treatments.slice(0, 2), ...(concern ? ['concern'] : [])],
    worry: c.request ?? `${hairstyleLabel(c.hairstyle)}の${t}で迷っている`,
    origin: 'case',
    case: c,
  };
}

function sourcesSummary(ev) {
  const line = (label, x) => x.missing ? `${label}：欠測（${x.reason ?? '未取得'}）` : `${label}：テストデータ（${String(x.fetchedAt ?? '').slice(0, 10)}時点）`;
  return [
    line('相談メモ', ev.notes),
    line('検索', ev.search),
    line('アクセス解析（閲覧）', ev.analytics),
    line('公開情報', ev.external),
  ];
}

export const topicLabel = journalTopicLabel;
