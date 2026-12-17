/**
 * 過去の施術事例からの知見の抽出（R4-C）。
 *
 * 読むもの: src/content/works/*.md（サイトの事例・スタイルイメージ）と、公開中の LINE の事例（版の控え）。
 * 話題（施術・悩み）ごとに、件数・担当・悩みと施術の組み合わせ・メニュー、担当の判断とお手入れの文を
 * **原文のまま**（文単位で引用し、出どころの事例へのリンクを付けて）集める。要約・言い換え・推測はしない。
 *
 * 実例かどうかを分けて数える:
 *   real   … kind: case かつ isDemo でない（実際の施術例。記事の材料に使える）
 *   demo   … kind: case だが isDemo（LINE のデモ反映など。表示確認用）
 *   sample … kind: sample（素材写真の「スタイルイメージ」。実際の施術例ではない）
 * 記事の材料（materialsFor）は既定で real だけ。デモ・試験では includeDemo で明示して使い、出どころに「デモ」と書く。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { splitSentences } from './text.mjs';
import { treatmentLabel, concernLabel, hairstyleLabel } from '../../site-data.mjs';

/**
 * 事例の Markdown の frontmatter（必要な項目だけ）。flow 形式の配列・JSON 表記の値・ブロックの入れ子（photos）に対応する簡易版。
 * @param {string} src
 */
export function parseWorkFrontmatter(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(src));
  if (!m) return {};
  /** @type {Record<string, any>} */
  const d = {};
  let block = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (/^\s/.test(line)) {
      // ブロックの入れ子（photos の各項目など）。photos は件数だけ数える
      if (block === 'photos' && /^\s*-\s/.test(line)) d.photoCount = (d.photoCount ?? 0) + 1;
      continue;
    }
    const kv = /^([A-Za-z]\w*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const [, k, raw] = kv;
    block = raw.trim() === '' ? k : null;
    d[k] = parseValue(raw.trim());
  }
  return d;
}

function parseValue(v) {
  if (v === '') return null;
  if (/^[[{"]/.test(v)) {
    try {
      return JSON.parse(v);
    } catch {
      if (v.startsWith('[') && v.endsWith(']')) return v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    }
  }
  if (v === 'true' || v === 'false') return v === 'true';
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v.replace(/^["']|["']$/g, '');
}

/** 事例の実例・デモ・スタイルイメージの別 */
export const workClass = (w) => (w.kind === 'sample' ? 'sample' : w.isDemo ? 'demo' : 'real');
export const CLASS_LABEL = { real: '実例', demo: 'デモ（実例ではない）', sample: 'スタイルイメージ（実例ではない）' };

/**
 * サイトの事例を読む
 * @param {string[]} dirs  src/content/works など
 */
export function loadSiteWorks(dirs) {
  const out = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md')).sort()) {
      const d = parseWorkFrontmatter(readFileSync(path.join(dir, f), 'utf8'));
      if (d.draft === true) continue;
      out.push({
        slug: f.replace(/\.md$/, ''), title: d.title, kind: d.kind ?? 'sample', isDemo: d.isDemo === true,
        treatments: d.treatments ?? [], concerns: d.concerns ?? [], hairstyle: d.hairstyle ?? null, staffId: d.staffId ?? null,
        judgment: d.judgment ?? '', care: d.care ?? '', request: d.request ?? '', menu: d.menu ?? [], date: d.date ?? null, origin: d.origin ?? 'manual',
      });
    }
  }
  return out;
}

/** LINE の公開中の事例（app.mjs の livePosts().cases）を同じ形に */
export function fromLiveCases(cases, { isDemo = true } = {}) {
  return cases.map((c) => ({
    slug: c.slug, title: c.title, kind: 'case', isDemo, treatments: c.treatments ?? [], concerns: c.concerns ?? [], hairstyle: c.hairstyle ?? null,
    staffId: c.staffId ?? null, judgment: c.judgment ?? '', care: c.care ?? '', request: c.request ?? '', menu: c.menu ?? [], date: c.date ?? null, origin: 'line',
  }));
}

const inc = (o, k) => { if (k) o[k] = (o[k] ?? 0) + 1; };

/**
 * 話題ごとの知見
 * @param {any[]} works  loadSiteWorks + fromLiveCases（同じ slug は後のものを使う）
 * @returns {Record<string, {topic: string, kind: 'treatment'|'concern', label: string, count: {real: number, demo: number, sample: number},
 *   staff: Record<string, number>, concerns: Record<string, number>, treatments: Record<string, number>, hairstyles: Record<string, number>, menu: Record<string, number>,
 *   quotes: {field: 'judgment'|'care'|'request', text: string, slug: string, url: string, class: string, staffId: string|null}[], works: string[]}>}
 */
export function extractInsights(works) {
  const bySlug = new Map();
  for (const w of works) bySlug.set(w.slug, w);
  /** @type {Record<string, any>} */
  const topics = {};
  const get = (id, kind) => (topics[`${kind}:${id}`] ??= {
    topic: id, kind, label: kind === 'treatment' ? treatmentLabel(id) : concernLabel(id),
    count: { real: 0, demo: 0, sample: 0 }, staff: {}, concerns: {}, treatments: {}, hairstyles: {}, menu: {}, quotes: [], works: [],
  });
  for (const w of bySlug.values()) {
    const cls = workClass(w);
    const keys = [...(w.treatments ?? []).map((t) => [t, 'treatment']), ...(w.concerns ?? []).map((c) => [c, 'concern'])];
    for (const [id, kind] of keys) {
      const g = get(id, kind);
      g.count[cls] += 1;
      g.works.push(w.slug);
      inc(g.staff, w.staffId);
      inc(g.hairstyles, w.hairstyle);
      for (const c of w.concerns ?? []) if (!(kind === 'concern' && c === id)) inc(g.concerns, c);
      for (const t of w.treatments ?? []) if (!(kind === 'treatment' && t === id)) inc(g.treatments, t);
      for (const m of w.menu ?? []) inc(g.menu, m);
      for (const field of /** @type {const} */ (['judgment', 'care', 'request'])) {
        for (const text of splitSentences(w[field])) g.quotes.push({ field, text, slug: w.slug, url: `/works/${w.slug}`, class: cls, staffId: w.staffId });
      }
    }
  }
  return topics;
}

/**
 * 話題の知見を、記事の材料（引用と出どころ）にする。既定は実例だけ。
 * @param {ReturnType<typeof extractInsights>} insights
 * @param {string[]} topicIds  施術ID・悩みID（コラムのカテゴリ）
 * @param {{ includeDemo?: boolean, max?: number }} [o]
 */
export function materialsFor(insights, topicIds, { includeDemo = false, max = 6 } = {}) {
  const ok = (q) => q.class === 'real' || (includeDemo && q.class !== 'real');
  const groups = Object.values(insights).filter((g) => topicIds.includes(g.topic));
  const seen = new Set();
  const quotes = [];
  for (const g of groups) for (const q of g.quotes) {
    if (!ok(q) || seen.has(q.text)) continue;
    seen.add(q.text);
    quotes.push({ ...q, topic: g.topic, label: CLASS_LABEL[q.class] });
  }
  const count = groups.reduce((a, g) => ({ real: a.real + g.count.real, demo: a.demo + g.count.demo, sample: a.sample + g.count.sample }), { real: 0, demo: 0, sample: 0 });
  return {
    count,
    judgment: quotes.filter((q) => q.field === 'judgment').slice(0, max),
    care: quotes.filter((q) => q.field === 'care').slice(0, max),
    works: [...new Set(quotes.map((q) => q.slug))],
    note: count.real ? null : `実例の事例はまだありません（${includeDemo ? 'デモ・スタイルイメージの文を、実例ではないと明記して表示しています' : 'デモ・スタイルイメージは材料にしません'}）`,
  };
}

/** 知見を人が読める短い要約（集計だけ。文章は作らない） */
export function insightSummary(g) {
  const top = (o, f = (x) => x) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${f(k)} ${n}`).join('・') || 'なし';
  return [
    `${g.label}：実例 ${g.count.real}件／デモ ${g.count.demo}件／スタイルイメージ ${g.count.sample}件`,
    `　担当：${top(g.staff)}`,
    `　一緒に多い悩み：${top(g.concerns, concernLabel)}`,
    `　一緒の施術：${top(g.treatments, treatmentLabel)}`,
    `　髪型：${top(g.hairstyles, hairstyleLabel)}`,
  ].join('\n');
}
