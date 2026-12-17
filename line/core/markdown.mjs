import { classifyPair, PAIR_KIND, DEMO_BEFORE_ALT } from './pair-kind.mjs';

/**
 * 入力の無害化と、公開用 Markdown（src/content.config.ts のスキーマに合う frontmatter）の書き出し。
 * 自由入力は許可した項目にだけ入れ、HTML・制御文字・Markdown 記法を無害化する。
 * frontmatter の値は JSON 表記（YAML の flow スタイルとして有効）で書くので、引用符や改行で壊れない。
 */

/**
 * 自由入力の無害化（DB に入れる前に通す）。
 * @param {unknown} s
 * @param {number} [max]
 */
export function cleanText(s, max = 800) {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/<[^>]*>/g, '') // タグを除去
    .replace(/[<>]/g, (c) => (c === '<' ? '＜' : '＞'))
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[ \t\u3000]+/g, (m) => (m.includes('\u3000') ? '　' : ' '))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/** Markdown 本文に入れる1段落（行頭の記法・リンク・強調・コードを無効化） */
export function mdText(s) {
  return cleanText(s, 2000)
    .replace(/[`*_[\]|\\]/g, (c) => ({ '`': "'", '*': '＊', _: '＿', '[': '［', ']': '］', '|': '｜', '\\': '＼' })[c])
    .replace(/^\s*(#{1,6}|[-+>]|\d+[.)])\s*/gm, '')
    .replace(/\n/g, '\n\n');
}

const fm = (obj) =>
  Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : JSON.stringify(v)}`)
    .join('\n');

/**
 * 施術事例の Markdown（kind: case, origin: line）。画像は stage 内の相対パス。
 * @param {object} o
 * @param {object} o.post      posts 行（slug, staff_id, created_at）
 * @param {object} o.snap      確認画面の版（draft と data）
 * @param {number} o.revision
 * @param {{after: {rel: string, alt: string, focus?: string, source?: string}[], before?: {rel: string, alt: string, source?: string}}} o.images
 *   focus = 切り取りの位置（"50% 20%"。スタッフが選んだときだけ）、source = 原本の識別子（photo-source.mjs）
 * @param {boolean} o.isDemo
 */
export function workMarkdown({ post, snap, revision, images, isDemo }) {
  const { draft, data } = snap;
  const pair = data.pair ?? {};
  // 比較の種類（R4-B）: デモ＝同じ原本の表示確認／実運用＝同じ方の異なる前後写真（担当の確認あり）。どちらでもなければ書かない
  const { kind: pairKind } = classifyPair({ isDemo, pair, before: images.before, cover: images.after[0] });
  const before = images.before && pairKind
    ? {
      src: images.before.rel,
      alt: pairKind === PAIR_KIND.DEMO ? DEMO_BEFORE_ALT : images.before.alt,
      sameAngle: pair.sameAngle === true,
      pairConfirmed: true,
      pairKind,
      source: images.before.source,
    }
    : undefined;
  const front = {
    title: draft.title,
    kind: 'case',
    treatments: data.treatments,
    hairstyle: data.hairstyle,
    concerns: data.concerns ?? [],
    date: post.created_at.slice(0, 10),
    staffId: data.staffId,
    lead: draft.lead,
    photos: images.after.map((p) => ({ src: p.rel, alt: p.alt, ...(p.focus ? { focus: p.focus } : {}), ...(p.source ? { source: p.source } : {}) })),
    before,
    request: draft.request || undefined,
    judgment: draft.judgment,
    finish: draft.finish || undefined,
    care: draft.care || undefined,
    menu: data.price?.decision === 'hidden' ? [] : data.price?.menu ?? [],
    approvedPrice: data.price?.decision === 'approved' && data.price.price ? data.price.price : undefined,
    approvedMinutes: data.price?.decision === 'approved' && data.price.minutes ? data.price.minutes : undefined,
    exposure: data.consent.scope,
    origin: 'line',
    revision,
    updated: new Date().toISOString().slice(0, 10),
    isDemo,
    draft: false,
  };
  return `---\n${fm(front)}\n---\n\n<!-- trunk-line post=${post.id} rev=${revision} -->\n`;
}

/**
 * コラムの Markdown。本文は見出しと段落の配列から組む（記法は無害化済み）。
 * 末尾に反映確認用の版マーカー（HTML コメント。表示されない）を置く。
 */
export function journalMarkdown({ post, snap, revision, isDemo, liveSlugs }) {
  const { draft } = snap;
  const front = {
    title: draft.title,
    answer: draft.answer,
    topics: draft.topics,
    date: (draft.originalDate ?? post.created_at).slice(0, 10),
    updated: new Date().toISOString().slice(0, 10),
    authorId: draft.authorId,
    reviewerId: draft.reviewerId || undefined,
    relatedWorks: (draft.relatedWorks ?? []).filter((s) => liveSlugs.has(s)),
    relatedMenu: draft.relatedMenu ?? [],
    // 関連の理由（R4-C linking.mjs。表示には使わない。確認・監査用）。書き出す関連だけに絞る
    relationReasons: draft.relationReasons ? {
      works: Object.fromEntries(Object.entries(draft.relationReasons.works ?? {}).filter(([s]) => liveSlugs.has(s))),
      menu: draft.relationReasons.menu ?? {},
      author: draft.relationReasons.author,
    } : undefined,
    origin: 'line',
    revision,
    isDemo,
    draft: false,
  };
  return `---\n${fm(front)}\n---\n\n<!-- trunk-line post=${post.id} rev=${revision} -->\n\n${bodyMarkdown(draft.sections)}\n`;
}

/** @param {{h?: string, paras: string[], list?: string[]}[]} sections */
export function bodyMarkdown(sections = []) {
  return sections
    .map((s) => {
      const out = [];
      if (s.h) out.push(`## ${mdText(s.h).replace(/\n+/g, ' ')}`);
      for (const p of s.paras ?? []) out.push(mdText(p));
      if (s.list?.length) out.push(s.list.map((l) => `- ${mdText(l).replace(/\n+/g, ' ')}`).join('\n'));
      return out.join('\n\n');
    })
    .join('\n\n');
}

/** 既存記事（src/content/journal/*.md）を読む（frontmatter は簡易解析） */
export function parseFrontmatter(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(src);
  if (!m) return { data: {}, body: src };
  /** @type {Record<string, any>} */
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z]\w*):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith('[') && v.endsWith(']')) {
      data[kv[1]] = v.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    } else {
      data[kv[1]] = v.replace(/^["']|["']$/g, '');
    }
  }
  return { data, body: m[2] };
}

/** Markdown 本文を見出し・段落・箇条書きの配列に（既存記事の改善で使う） */
export function parseBody(body) {
  /** @type {{h?: string, paras: string[], list?: string[]}[]} */
  const sections = [];
  let cur = { paras: [] };
  for (const block of body.replace(/<!--[\s\S]*?-->/g, '').split(/\n{2,}/)) {
    const b = block.trim();
    if (!b) continue;
    if (b.startsWith('## ')) {
      if (cur.h || cur.paras.length || cur.list?.length) sections.push(cur);
      cur = { h: b.slice(3).trim(), paras: [] };
    } else if (/^- /m.test(b)) {
      cur.list = [...(cur.list ?? []), ...b.split('\n').map((l) => l.replace(/^- /, '').trim()).filter(Boolean)];
    } else {
      cur.paras.push(b.replace(/\n/g, ''));
    }
  }
  if (cur.h || cur.paras.length || cur.list?.length) sections.push(cur);
  return sections;
}
