/**
 * コラム（指示書 R3-B「コラム」）。
 * 入口: AIにおまかせ（おすすめ）／カテゴリを選ぶ／この事例から／自分でテーマ入力。
 * 候補（通常3件・根拠が薄ければ減らす）→ 選ぶ →（足りなければ一問だけ補う・答えなくても進める）→ 下書き →
 * 確認画面（短く／説明を補う／この段落を直す／タイトル変更／プレビュー／掲載）。修正のたびに最新版を確認。
 */
import { text as textMsg, flex, box, t as tx, btn, sep } from '../msg.mjs';
import { journalTopicIds, journalTopicLabel, staffShort } from '../../site-data.mjs';
import { cleanText } from '../markdown.mjs';
import { paragraphs } from '../ai.mjs';
import { audit } from '../../db.mjs';
import { sendPreview, canTouch } from './manage.mjs';

const FOLLOW = {
  answer: 'この問いに、ひとことで答えるなら？',
  conditions: '実際にはどんな場合に勧めませんか？',
};

/** @type {Record<string, any>} */
export const columnSteps = {
  'j.entry': {
    ask(t) {
      t.q('コラムのテーマをどう決めますか？\n迷ったら「AIにおまかせ」がおすすめです。相談メモ・事例・既存の記事を見比べて候補を出します。', [
        t.choice('AIにおまかせ（おすすめ）', 'auto'), t.choice('カテゴリを選ぶ', 'cat'), t.choice('この事例から', 'case'), t.choice('自分でテーマ入力', 'theme'),
      ]);
    },
    async pick(t, v) {
      const ctx = t.session.ctx;
      Object.assign(ctx, { entry: v, topic: null, caseSlug: null, theme: null, offset: 0 });
      if (v === 'auto') return t.goto('j.cands');
      if (v === 'cat') return t.goto('j.cat');
      if (v === 'case') return t.goto('j.case');
      if (v === 'theme') return t.goto('j.theme');
      return t.ask();
    },
  },

  'j.cat': {
    ask(t) {
      t.q('カテゴリを選んでください。', journalTopicIds.map((id) => t.choice(journalTopicLabel(id), id)), ['back', 'cancel']);
    },
    async pick(t, v) {
      if (!journalTopicIds.includes(v)) return t.ask();
      t.session.ctx.topic = v;
      t.session.ctx.offset = 0;
      return t.goto('j.cands');
    },
  },

  'j.case': {
    ask(t) {
      const cases = t.e.topics.livePosts().cases.slice(0, 8);
      t.session.ctx.caseSlugs = cases.map((c) => c.slug);
      if (!cases.length) return t.q('公開中の事例がまだありません。', [t.choice('AIにおまかせ', 'auto'), t.choice('自分でテーマ入力', 'theme')], ['back', 'cancel']);
      t.q(`どの事例から書きますか？\n${cases.map((c, i) => `${i + 1}. ${c.title}`).join('\n')}`, cases.map((_, i) => t.choice(`${i + 1}`, String(i))));
    },
    async pick(t, v) {
      if (v === 'auto' || v === 'theme') return columnSteps['j.entry'].pick(t, v);
      const slug = t.session.ctx.caseSlugs?.[Number(v)];
      if (!slug) return t.ask();
      t.session.ctx.caseSlug = slug;
      return t.goto('j.cands');
    },
  },

  'j.theme': {
    ask(t) {
      t.q('書きたいテーマを、お客様の問いの形で送ってください。\n（例：結べるボブ、どこまで短くできる？）');
    },
    async text(t, s) {
      const v = cleanText(s, 60);
      if (v.length < 4) return t.ask();
      t.session.ctx.theme = v;
      t.session.ctx.offset = 0;
      return t.goto('j.cands');
    },
  },

  'j.cands': {
    ask(t) {
      const ctx = t.session.ctx;
      const r = t.e.topics.candidates({ staffId: t.staff.staffId, topic: ctx.topic, caseSlug: ctx.caseSlug, theme: ctx.theme, offset: ctx.offset ?? 0, allow: (c) => mayUpdate(t, c) });
      ctx.cands = r.list;
      if (!r.list.length) {
        return t.q(`いま根拠のある候補が見つかりませんでした（相談メモ・事例・検索データが足りません）。\nテーマを入力すると、そこから作れます。\n\n${r.sources.join('\n')}`, [t.choice('自分でテーマ入力', 'theme')], ['back', 'cancel']);
      }
      t.say(flex('コラムの候補', { type: 'carousel', contents: r.list.map((c, i) => candidateBubble(t, c, i)) }));
      const more = r.total > (ctx.offset ?? 0) + r.list.length;
      t.q(`候補を${r.list.length}件出しました。${r.list.length < 3 && !ctx.theme ? '（根拠のある候補が少ないため、件数を減らしています）' : ''}\n\n取得元：\n${r.sources.join('\n')}`, [
        ...r.list.map((c, i) => t.choice(`${c.no}を選ぶ`, `pick:${i}`)),
        ...(more ? [t.choice('別案', 'more')] : []),
      ]);
    },
    async pick(t, v) {
      const ctx = t.session.ctx;
      if (v === 'theme') return t.goto('j.theme');
      if (v === 'more') {
        ctx.offset = (ctx.offset ?? 0) + 3;
        return t.refresh();
      }
      const c = ctx.cands?.[Number(String(v).replace('pick:', ''))];
      if (!c) return t.ask();
      return chooseCandidate(t, c);
    },
  },

  'j.follow': {
    ask(t) {
      const f = t.data.followUp;
      t.q(`${f.q}\n（答えなくても進めます）`, [t.choice('答えずに進む', 'skip')]);
    },
    async text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      t.data.followUp.a = v;
      t.saveData();
      return t.goto('j.generate');
    },
    async pick(t, v) {
      if (v === 'skip') return t.goto('j.generate');
      return t.ask();
    },
  },

  'j.generate': {
    noHistory: true,
    async ask(t) {
      return generateColumn(t);
    },
    async pick(t, v) {
      if (v === 'retry') return t.refresh();
      return t.ask();
    },
  },

  'j.confirm': {
    noHistory: true,
    ask(t) {
      return sendPreview(t, t.post);
    },
  },

  'j.supp': {
    ask(t) {
      t.q('補いたい説明を送ってください。「判断が分かれるところ」に加えます。', [], ['back']);
    },
    async text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      const d = structuredClone(t.post.draft);
      const sec = d.sections.find((x) => x.h === '判断が分かれるところ');
      if (sec) sec.paras.push(v);
      else d.sections.unshift({ h: '判断が分かれるところ', paras: [v] });
      if (!d.answer) d.answer = v;
      return revise(t, d, '説明を補いました');
    },
  },

  'j.paraPick': {
    ask(t) {
      const ps = paragraphs(t.post.draft).slice(0, 12);
      t.session.ctx.refs = ps.map((p) => p.ref);
      t.q(`直す段落の番号を選んでください。\n${ps.map((p, i) => `${i + 1}. ${p.ref === 'answer' ? '［冒頭の答え］' : ''}${p.text.slice(0, 40)}${p.text.length > 40 ? '…' : ''}`).join('\n')}`, ps.map((_, i) => t.choice(`${i + 1}`, String(i))), ['back']);
    },
    async pick(t, v) {
      const ref = t.session.ctx.refs?.[Number(v)];
      if (!ref) return t.ask();
      t.session.ctx.ref = ref;
      return t.goto('j.paraInput');
    },
  },

  'j.paraInput': {
    ask(t) {
      const p = paragraphs(t.post.draft).find((x) => x.ref === t.session.ctx.ref);
      t.q(`新しい文章を送ってください。\nいま：${p?.text ?? ''}`, [], ['back']);
    },
    async text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      const d = structuredClone(t.post.draft);
      const ref = t.session.ctx.ref;
      if (ref === 'answer') d.answer = v;
      else {
        const [si, pi] = ref.split('.').map(Number);
        if (!d.sections[si]?.paras[pi]) return t.ask();
        d.sections[si].paras[pi] = v;
      }
      return revise(t, d, '段落を直しました');
    },
  },

  'j.title': {
    ask(t) {
      t.q(`新しいタイトル（読者の問い）を送ってください。\nいま：${t.post.draft.title}`, [], ['back']);
    },
    async text(t, s) {
      const v = cleanText(s, 60);
      if (v.length < 4) return t.ask();
      return revise(t, { ...t.post.draft, title: v }, 'タイトルを変えました');
    },
  },
};

function candidateBubble(t, c, i) {
  return {
    type: 'bubble', size: 'kilo',
    body: box('vertical', [
      box('baseline', [
        tx(`${c.no}`, { size: 'xl', color: '#5e664f', flex: 0 }),
        tx(c.mode === 'update' ? '既存記事を改善' : '新しい記事', { size: 'xxs', color: c.mode === 'update' ? '#9a5b2e' : '#5b5e57', margin: 'md' }),
      ]),
      tx(c.title, { weight: 'bold', size: 'sm', margin: 'sm' }),
      tx(`読者の悩み：${c.worry}`, { size: 'xxs', color: '#5b5e57', margin: 'md' }),
      sep({ margin: 'md' }),
      tx('今すすめる理由', { size: 'xxs', color: '#8a8d84', margin: 'md' }),
      ...c.why.slice(0, 4).map((w) => tx(`・${w}`, { size: 'xxs', color: '#232521' })),
      tx(`関連事例：${c.materials.cases.length ? c.materials.cases.map((x) => x.title).join('、') : 'なし'}`, { size: 'xxs', color: '#5b5e57', margin: 'md' }),
    ], { paddingAll: '12px', spacing: 'xs' }),
    footer: box('vertical', [btn(c.mode === 'update' ? 'この記事を改善する' : 'この案で書く', `a=ans&q=${t.session.seq}&v=pick:${i}`, { style: 'secondary' })], { paddingAll: '8px' }),
  };
}

/** 候補を選んだら投稿を作り、足りなければ一問だけ補ってから下書きへ */
/**
 * 既存記事を改善してよいか（事例・下書きと同じ権限: 掲載権限がある、または自分が担当・入力した記事）
 * 手書きの既存記事は執筆者（authorId）を担当として扱う。
 */
export function mayUpdate(t, c) {
  if (c.mode !== 'update' || !c.target) return true;
  const post = t.e.posts.bySlug(c.target.slug);
  if (post) return canTouch(t, post);
  return t.staff.canPublish || c.target.authorId === t.staff.staffId;
}

async function chooseCandidate(t, c) {
  const e = t.e;
  if (!mayUpdate(t, c)) {
    audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'column.update.denied', detail: { slug: c.target?.slug } });
    return t.say(textMsg('この記事を直す権限がありません。担当のスタッフか、掲載できるスタッフにお願いしてください。'));
  }
  let post = null;
  if (c.mode === 'update' && c.target) post = e.posts.bySlug(c.target.slug);
  const data = { entry: t.session.ctx.entry, candidate: c, followUp: null };
  if (post) {
    e.posts.update(post, { data: { ...post.data, ...data } });
  } else {
    post = e.posts.create({ kind: 'column', staff: t.staff, slug: c.mode === 'update' ? c.target.slug : undefined, data });
  }
  t.session.postId = post.id;
  t._post = null;
  const m = c.materials;
  const hasAnswer = m.answer.length || (c.mode === 'update');
  const kind = !hasAnswer ? 'answer' : !m.conditions.length ? 'conditions' : null;
  if (kind) {
    t.data.followUp = { kind, q: FOLLOW[kind], a: null };
    t.saveData();
    return t.goto('j.follow');
  }
  return t.goto('j.generate');
}

async function generateColumn(t) {
  const e = t.e;
  const d = t.data;
  const c = d.candidate;
  const materials = structuredClone(c.materials);
  if (d.followUp?.a) {
    if (d.followUp.kind === 'answer') materials.answer.unshift(d.followUp.a);
    else materials.conditions.push(d.followUp.a);
  }
  const existing = c.mode === 'update' ? e.topics.articles().find((a) => a.slug === c.target.slug) : null;
  const topics = (c.topics ?? []).filter((x) => journalTopicIds.includes(x));
  try {
    const draft = await e.ai.writeColumn({
      title: cleanText(c.title, 60),
      topics: topics.length ? topics : ['concern'],
      authorId: existing?.authorId && existing.source === 'site' ? existing.authorId : t.staff.staffId,
      mode: existing ? 'update' : 'new',
      existing: existing ? { title: existing.title, answer: existing.answer, sections: existing.sections, date: existing.date } : undefined,
      materials,
    });
    if (existing) {
      draft.relatedWorks = [...new Set([...(existing.relatedWorks ?? []), ...draft.relatedWorks])];
      draft.relatedMenu = [...new Set([...(existing.relatedMenu ?? []), ...draft.relatedMenu])];
    }
    e.posts.newRevision(t.post, draft, t.userId);
    t.session.ctx.history = [];
    t.session.step = 'j.confirm';
    t.say(textMsg(`下書きができました（版${t.post.revision}${existing ? '・既存記事の改善' : ''}）。${existing ? `\n元の記事：${existing.title}（${existing.source === 'site' ? '執筆 ' + staffShort(existing.authorId) : 'LINE'}）` : ''}`));
    return sendPreview(t, t.post);
  } catch (err) {
    audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'ai.failed', postId: t.post.id, detail: { message: String(err?.message ?? err).slice(0, 200) } });
    t.q('下書きの作成に失敗しました。選んだテーマと回答は保存されています。', [t.choice('もう一度作る', 'retry')], ['later', 'cancel']);
  }
}

async function revise(t, draft, label) {
  t.e.posts.newRevision(t.post, draft, t.userId);
  t.say(textMsg(`${label}（版${t.post.revision}）。最新の版を確認してください。`));
  t.session.ctx.history = [];
  return t.goto('j.confirm', { history: false });
}
