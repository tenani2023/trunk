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
import { importSearchConsoleExport, importGa4Export } from './sources.mjs';
import { decideArticle } from './content/decision.mjs';
import { findIntentMatches } from './content/intent.mjs';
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
    const o = JSON.parse(readFileSync(file, 'utf8'));
    // line/fixtures/*.test.json は固定例（テストデータ）。real: true と明記された取り込み結果だけを実データとして扱う
    return { ...o, real: o.real === true, label: o.real === true ? (o.label ?? '実データ') : 'テストデータ' };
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
   * @param {string[]} [o.extraJournalDirs]  既存記事として一緒に読むフォルダ（試験の「既存記事と重複」の条件用）
   * @param {{ asNotes: () => any[] }} [o.memos]  LINE で記録した相談メモ（R4-C）
   * @param {{ asExternal: () => any }} [o.registry]  外部情報の出典台帳（R4-C。取得したものがあれば固定例の代わりに使う）
   * @param {string} [o.metricsDir]  Search Console・GA4 の取得結果（.private/metrics。line/tools/fetch-metrics.mjs が書く）。あれば固定例より優先
   */
  constructor({ root, fixturesDir, livePosts, extraJournalDirs = [], memos = null, registry = null, metricsDir = null }) {
    this.root = root;
    this.fixturesDir = fixturesDir;
    this.livePosts = livePosts;
    this.extraJournalDirs = extraJournalDirs;
    this.memos = memos;
    this.registry = registry;
    this.metricsDir = metricsDir;
  }

  /**
   * 根拠データ。取得結果（metricsDir）→ エクスポートのフォルダ → 固定例の JSON の順に使う。
   * 相談メモは、固定例（テストデータ）と LINE で記録したもの（実際の記録）を、それぞれの表示つきで合わせる。
   */
  evidence() {
    const f = (n) => readJson(path.join(this.fixturesDir, n));
    const pick = (name) => [this.metricsDir && path.join(this.metricsDir, name), path.join(this.fixturesDir, `${name}-export`)].find((d) => d && existsSync(d));
    const sc = pick('search-console');
    const ga = pick('ga4');
    const fixtureNotes = f('consult-notes.test.json');
    const memoNotes = this.memos?.asNotes() ?? [];
    const notes = [
      ...(fixtureNotes.missing ? [] : (fixtureNotes.notes ?? []).map((n) => ({ ...n, _real: fixtureNotes.real, _label: fixtureNotes.label }))),
      ...memoNotes.map((n) => ({ ...n, _real: true, _label: 'LINEの相談メモ' })),
    ];
    const notesEv = {
      source: 'consult-notes', missing: !notes.length, reason: notes.length ? undefined : '相談メモなし',
      real: !!memoNotes.length && fixtureNotes.missing, label: memoNotes.length ? (fixtureNotes.missing ? 'LINEの相談メモ' : 'LINEの相談メモ＋テストデータ') : fixtureNotes.label,
      fetchedAt: memoNotes.length ? new Date().toISOString() : fixtureNotes.fetchedAt, notes,
    };
    return {
      notes: notesEv,
      search: sc ? importSearchConsoleExport(sc) : f('search-console.test.json'),
      analytics: ga ? importGa4Export(ga) : f('analytics.test.json'),
      external: this.registry?.asExternal() ?? f('external-topics.test.json'),
    };
  }

  /** 既存記事（手書き + 公開済みLINEコラム。LINE で改善済みならそちらを優先） */
  articles() {
    // 過去記事は実取得: リポジトリの src/content/journal を毎回読む（+ 公開済みの LINE コラム）
    const list = [path.join(this.root, 'src/content/journal'), ...this.extraJournalDirs].flatMap((dir) => (existsSync(dir)
      ? readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
        const { data, body } = parseFrontmatter(readFileSync(path.join(dir, f), 'utf8'));
        return { slug: f.replace(/\.md$/, ''), title: data.title, answer: data.answer, topics: data.topics ?? [], date: data.date, updated: data.updated, sections: parseBody(body), relatedWorks: data.relatedWorks ?? [], relatedMenu: data.relatedMenu ?? [], authorId: data.authorId, source: 'site' };
      })
      : []));
    const live = this.livePosts().articles;
    const bySlug = new Map(list.map((a) => [a.slug, a]));
    for (const a of live) bySlug.set(a.slug, { ...bySlug.get(a.slug), ...a, source: 'line' });
    return [...bySlug.values()];
  }

  /** 同じ問いの既存記事（R4-C: 検索意図の判定 intent.mjs。同義語・問いの型・否定まで見る） */
  findDuplicate(title) {
    const m = findIntentMatches(title, this.articles()).find((x) => x.verdict === 'same');
    return m ? { article: m.article, score: m.score, reasons: m.reasons } : null;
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
    // さらに同点なら、相談メモの件数（直近28日）が多いほうを先に
    for (const c of scored.sort((a, b) => b.score - a.score || rank[a.origin] - rank[b.origin] || b.noteCount - a.noteCount)) {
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
    /** 今書く理由（一行・数値なし）の候補 [優先度, 文]。季節 > 検索の増加 > 既存記事の閲覧 > 相談の増加 > 事例 > 検索 > 相談 > 公開情報 > 自分のテーマ */
    const now = [];
    let score = 0;
    let testData = false;
    // 近い問いの相談メモ（言い回しの一致だけで拾わないよう、弱い一致はカテゴリの重なりも条件にする）
    const near = (n) => { const s = similarity(n.question, seed.title); return s >= DUP_THRESHOLD || (s >= 0.3 && (n.topics ?? []).some((x) => seed.topics.includes(x))); };
    const ns = seed.note ? [seed.note] : notes.filter(near);
    for (const n of ns) {
      score += 3;
      testData ||= !n._real;
      why.push(`相談メモ（${n._label ?? ev.notes.label}）：直近28日 ${n.count28}件（前28日 ${n.count28prev ?? '不明'}件）・${staffById(n.staffId)?.name ?? n.staffId}`);
      if (n.season?.includes(month)) { score += 1; now.push([1, '今の季節の相談に多い話題']); why.push(`季節：${month}月の相談に多い話題（相談メモより）`); }
      if (n.count28prev != null && n.count28 > n.count28prev) now.push([4, '相談メモで最近増えている質問']);
      else now.push([7, '相談メモにある質問']);
    }
    // 公開事例
    const cs = seed.case ? [seed.case] : cases.filter((c) => seed.topics.some((t) => c.treatments.includes(t)) || similarity(c.title, seed.title) >= 0.3).slice(0, 3);
    if (cs.length) {
      score += 2;
      why.push(`公開事例：${cs.map((c) => `「${c.title}」`).join('、')}`);
      now.push([5, seed.case ? `公開した事例「${seed.case.title}」の判断を説明できる` : '近い公開事例がある']);
    }
    // 検索。表示回数とクリックを分けて書く。欠測なら書かない（作らない）
    if (!ev.search.missing) {
      const hits = (ev.search.queries ?? []).filter((r) => queryMatch(seed.title, r.query) >= 0.5);
      if (hits.length) {
        // 合計。不明（null。取得が途中までの期間）が1つでもあれば合計も不明（0 にしない）
        const sum = (k, p) => (hits.some((r) => r[k]?.[p] == null) ? null : hits.reduce((s, r) => s + r[k][p], 0));
        const show = (v) => (v == null ? '不明' : `${v}回`);
        score += (sum('clicks', 'current') ?? 0) > 0 ? 2 : 1;
        testData ||= !ev.search.real;
        const per = ev.search.periods?.current;
        why.push(`検索（${ev.search.label}${per ? ` ${per.start}〜${per.end}` : ''}）：表示 ${show(sum('impressions', 'current'))}（前期間 ${show(sum('impressions', 'previous'))}）・クリック ${show(sum('clicks', 'current'))}／検索語「${hits.map((r) => r.query).join('」「')}」`);
        const ic = sum('impressions', 'current');
        const ip = sum('impressions', 'previous');
        now.push(ic != null && ip != null && ic > ip ? [2, '検索での表示が増えている'] : [6, '検索で表示されている']);
      }
    }
    // 外部の公開情報（テーマと日付だけ）
    const ex = seed.ext ? [seed.ext] : external.filter((x) => similarity(x.question, seed.title) >= 0.3 || similarity(x.theme, seed.title) >= 0.3);
    for (const x of ex) {
      score += 1;
      testData ||= !ev.external.real;
      why.push(`公開情報（${ev.external.label}）：${x.theme}（確認日 ${x.checkedAt}）`);
      now.push([8, `公開情報で話題（${x.theme}）`]);
    }
    if (seed.origin === 'theme') now.push([9, 'ご自身で入力したテーマ']);

    const dup = this.findDuplicate(seed.title);
    // 関連記事: 同じ問いの記事（更新の対象）か、近い内容の記事
    let related = dup ? dup.article : null;
    if (!related) {
      // 近い内容: 検索意図が「近い」（related）で、カテゴリも重なる記事だけ（言い回しの偶然の一致で関連にしない）
      const near = findIntentMatches(seed.title, this.articles()).find((m) => m.verdict === 'related' && (m.article.topics ?? []).some((x) => seed.topics.includes(x)));
      related = near?.article ?? null;
    }
    // 閲覧（アクセス解析）。対象の記事のページだけ。検索のクリックとは別に書く
    if (related && !ev.analytics.missing) {
      const pg = (ev.analytics.pages ?? []).find((p) => p.page.replace(/\/$/, '') === `/journal/${related.slug}`);
      if (pg) {
        testData ||= !ev.analytics.real;
        const per = ev.analytics.periods?.current;
        why.push(`閲覧（${ev.analytics.label}${per ? ` ${per.start}〜${per.end}` : ''}）：/journal/${related.slug} ${pg.views.current == null ? '不明（欠測）' : `${pg.views.current}回`}（前期間 ${pg.views.previous == null ? "不明" : `${pg.views.previous}回`}）`);
        if (dup) { score += 1; now.push([3, '既存の記事が読まれている']); }
      }
    }
    if (dup) why.push(`既存記事：「${dup.article.title}」と同じ問い（一致度 ${dup.score.toFixed(2)}）→ 新しい記事にせず更新`);
    // 新規か更新かの判断（意図の重複＋既存ページの成績＋新しさ。欠測は欠測と書く）
    const decision = decideArticle({ question: seed.title, articles: this.articles(), search: ev.search, analytics: ev.analytics });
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
      related: related ? { slug: related.slug, title: related.title } : null,
      whyNow: now.sort((x, y) => x[0] - y[0])[0]?.[1] ?? '根拠データなし（ご自身のテーマ）',
      testData,
      why: why.length ? why : ['根拠データなし（ご自身のテーマ）'],
      relatedWorks: materials.cases.map((c) => c.slug),
      noteIds: ns.map((n) => n.id),
      noteCount: ns.reduce((a, n) => a + (n.count28 ?? 0), 0),
      decision: { action: decision.action, priority: decision.priority, reasons: decision.reasons, missing: decision.missing },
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
  const line = (label, x) => x.missing ? `${label}：欠測（${x.reason ?? '未取得'}）` : `${label}：${x.label ?? 'テストデータ'}（${String(x.fetchedAt ?? '').slice(0, 10)}時点）`;
  return [
    line('相談メモ', ev.notes),
    line('検索', ev.search),
    line('アクセス解析（閲覧）', ev.analytics),
    line('公開情報', ev.external),
  ];
}

export const topicLabel = journalTopicLabel;
