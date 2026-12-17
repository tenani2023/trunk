/**
 * コラム（指示書 R3-B「コラム」）。
 * 入口: AIにおまかせ（おすすめ）／カテゴリを選ぶ／この事例から／自分でテーマ入力。
 * 候補（通常3件・根拠が薄ければ減らす）→ 選ぶ →（足りなければ一問だけ補う・答えなくても進める）→ 下書き →
 * 確認画面（短く／説明を補う／この段落を直す／タイトル変更／プレビュー／掲載）。修正のたびに最新版を確認。
 */
import { text as textMsg, flex, box, t as tx, btn, sep } from '../msg.mjs';
import { journalTopicIds, journalTopicLabel, staffShort } from '../../site-data.mjs';
import { cleanText } from '../markdown.mjs';
import { paragraphs, headingFor } from '../ai.mjs';
import { audit } from '../../db.mjs';
import { sendPreview, canTouch } from './manage.mjs';
import { followUpQuestions, applyFollowUps } from '../content/followup.mjs';
import { computeRelations } from '../content/linking.mjs';
import { findMenuItem } from '../../site-data.mjs';

/** R3-F1 の下書き（followUp が1問だけ）を、R4-C の形（followUps の配列）にそろえる */
function followList(d) {
  if (!d.followUps && d.followUp) {
    d.followUps = [{ ...d.followUp }];
    d.followIdx = d.followUp.a ? 1 : 0;
  }
  return d.followUps ?? [];
}

/** @type {Record<string, any>} */
export const columnSteps = {
  'j.entry': {
    ask(t) {
      t.q('コラムのテーマをどう決めますか？\n迷ったら「AIにおまかせ」がおすすめです。相談メモ・事例・既存の記事を見比べて候補を出します。', [
        t.choice('AIにおまかせ（おすすめ）', 'auto'), t.choice('カテゴリを選ぶ', 'cat'), t.choice('この事例から', 'case'), t.choice('自分でテーマ入力', 'theme'),
      ]);
    },
    pick(t, v) {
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
    pick(t, v) {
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
    pick(t, v) {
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
    text(t, s) {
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
      ctx.sources = r.sources;
      if (!r.list.length) {
        return t.q(`いま根拠のある候補が見つかりませんでした（相談メモ・事例・検索データが足りません）。\nテーマを入力すると、そこから作れます。\n\n${r.sources.join('\n')}`, [t.choice('自分でテーマ入力', 'theme')], ['back', 'cancel']);
      }
      // 横のカード（タイトル・今書く理由・関連記事・新規か更新か）。取得日や数値は「根拠を見る」に
      t.say(flex('コラムの候補', { type: 'carousel', contents: r.list.map((c, i) => candidateBubble(t, c, i)) }));
      const more = r.total > (ctx.offset ?? 0) + r.list.length;
      const test = r.list.some((c) => c.testData);
      // カードが横に隠れても全部のタイトルを比べられる一覧
      t.q([
        `候補 ${r.list.length}件${r.list.length < 3 && !ctx.theme ? '（根拠のある候補が少ないため、件数を減らしています）' : ''}`,
        ...r.list.map((c) => `${c.no}. 【${c.mode === 'update' ? '更新' : '新規'}】${c.title}`),
        test ? '※根拠にテストデータを含みます（実測値ではありません）。取得日と数値は「根拠を見る」で。' : '取得日と数値は「根拠を見る」で。',
      ].join('\n'), candidateChips(t, r.list, more));
    },
    pick(t, v) {
      const ctx = t.session.ctx;
      if (v === 'theme') return t.goto('j.theme');
      if (v === 'more') {
        ctx.offset = (ctx.offset ?? 0) + 3;
        return t.refresh();
      }
      if (String(v).startsWith('why')) {
        // 根拠（取得元・取得日・数値）。質問は進めない（カードのボタンもそのまま使える）
        const i = String(v).split(':')[1];
        const list = i == null ? ctx.cands ?? [] : [ctx.cands?.[Number(i)]].filter(Boolean);
        t.say(textMsg(evidenceText(list, ctx.sources ?? []), candidateChips(t, ctx.cands ?? [], false)));
        return;
      }
      const c = ctx.cands?.[Number(String(v).replace('pick:', ''))];
      if (!c) return t.ask();
      return chooseCandidate(t, c);
    },
  },

  /**
   * 担当への追加質問（R4-C: 足りない項目だけ、最大3問。どれも飛ばせる）。
   * 「答えずに進む」は残りもすべて飛ばして下書きへ。「この質問は飛ばす」は次の質問へ。
   */
  'j.follow': {
    ask(t) {
      const list = followList(t.data);
      const i = t.data.followIdx ?? 0;
      const f = list[i];
      if (!f) return t.goto('j.generate');
      const head = list.length > 1 ? `追加の質問 ${i + 1}/${list.length}（足りない材料だけ聞いています）\n` : '';
      t.q(`${head}${f.q}\n（答えなくても進めます）`, [
        t.choice('答えずに進む', 'skip'),
        ...(i + 1 < list.length ? [t.choice('この質問は飛ばす', 'next')] : []),
      ]);
    },
    text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      const list = followList(t.data);
      const i = t.data.followIdx ?? 0;
      if (!list[i]) return t.goto('j.generate');
      list[i].a = v;
      if (list[i].kind === (t.data.followUp?.kind ?? null)) t.data.followUp = { ...t.data.followUp, a: v }; // R3-F1 の形にも残す
      t.data.followIdx = i + 1;
      t.saveData();
      return t.data.followIdx < list.length ? t.refresh() : t.goto('j.generate');
    },
    pick(t, v) {
      const list = followList(t.data);
      const i = t.data.followIdx ?? 0;
      if (v === 'skip') {
        for (const f of list.slice(i)) f.skipped = true;
        t.data.followIdx = list.length;
        t.saveData();
        return t.goto('j.generate');
      }
      if (v === 'next' && list[i]) {
        list[i].skipped = true;
        t.data.followIdx = i + 1;
        t.saveData();
        return t.data.followIdx < list.length ? t.refresh() : t.goto('j.generate');
      }
      return t.ask();
    },
  },

  'j.generate': {
    noHistory: true,
    ask(t) {
      const ctx = t.session.ctx;
      if (ctx.genState === 'failed' && ctx.genSeq === t.session.seq) return genFailed(t);
      if (ctx.genState === 'pending' && ctx.genSeq === t.session.seq) {
        t.say(textMsg('下書きを作っています。少しお待ちください。'));
        return;
      }
      // 大量生成をしない: 直近7日の下書きの生成数が上限なら作らない（入力は下書きに保存したまま）
      // 確認と1件分の確保を、この操作のトランザクションの中で同時に行う（同時に作る人がいても上限を超えない）
      const lim = t.e.content.limiter.reserve({ postId: t.post.id, staffId: t.staff.staffId });
      if (!lim.ok) {
        audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'ai.limited', postId: t.post.id, detail: { used: lim.used, max: lim.max } });
        t.save({ resume: { flow: 'column', step: 'j.generate', ctx: { history: [] } } });
        t.end();
        t.say(textMsg(`今週の記事の下書きは上限（${lim.max}件）に達しています（記事を量産しないための上限です）。\n選んだテーマと答えは下書きに保存しました。${lim.nextAt ? `${lim.nextAt.slice(0, 10)} 以降に` : 'あとで'}「下書き・修正」から作れます。`, [
          { label: '下書き・修正', data: 'a=menu&v=drafts' },
        ]));
        return;
      }
      ctx.genState = 'pending';
      ctx.genSeq = t.session.seq;
      ctx.genReservation = lim.id;
      t.task('generate-column', { postId: t.post.id, staffId: t.staff.staffId, reservation: lim.id });
    },
    pick(t, v) {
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
      t.q('補いたい説明を送ってください。内容に合う小見出し（問いの形）をつけて本文に加えます。', [], ['back']);
    },
    text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      const d = withStaffText(t.post.draft, v);
      if (!d.answer) d.answer = v;
      else {
        const h = headingFor('supplement', v);
        const sec = d.sections.find((x) => x.h === h);
        if (sec) sec.paras.push(v);
        else d.sections.push({ h, paras: [v] });
      }
      return revise(t, d, '説明を補いました');
    },
  },

  'j.paraPick': {
    ask(t) {
      const ps = paragraphs(t.post.draft).slice(0, 12);
      t.session.ctx.refs = ps.map((p) => p.ref);
      t.q(`直す段落の番号を選んでください。\n${ps.map((p, i) => `${i + 1}. ${p.ref === 'answer' ? '［冒頭の答え］' : ''}${p.text.slice(0, 40)}${p.text.length > 40 ? '…' : ''}`).join('\n')}`, ps.map((_, i) => t.choice(`${i + 1}`, String(i))), ['back']);
    },
    pick(t, v) {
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
    text(t, s) {
      const v = cleanText(s, 600);
      if (!v) return t.ask();
      const d = withStaffText(t.post.draft, v);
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
    text(t, s) {
      const v = cleanText(s, 60);
      if (v.length < 4) return t.ask();
      return revise(t, { ...withStaffText(t.post.draft, v), title: v }, 'タイトルを変えました');
    },
  },
};

function candidateBubble(t, c, i) {
  const badge = (text, color) => ({ type: 'text', text, size: 'xxs', color, flex: 0, margin: 'md' });
  return {
    type: 'bubble', size: 'kilo',
    body: box('vertical', [
      box('baseline', [
        tx(`${c.no}`, { size: 'xl', color: '#5e664f', flex: 0 }),
        badge(c.mode === 'update' ? '既存記事を更新' : '新しい記事', c.mode === 'update' ? '#9a5b2e' : '#5b5e57'),
        ...(c.testData ? [badge('テストデータ', '#8a8d84')] : []),
      ]),
      tx(c.title, { weight: 'bold', size: 'sm', margin: 'sm' }),
      tx(`今書く理由：${c.whyNow}`, { size: 'xxs', color: '#232521', margin: 'md' }),
      tx(`関連記事：${c.related ? `「${c.related.title}」${c.mode === 'update' ? '（この記事を更新）' : ''}` : 'なし'}`, { size: 'xxs', color: '#5b5e57', margin: 'sm' }),
    ], { paddingAll: '12px', spacing: 'xs' }),
    footer: box('vertical', [
      btn(c.mode === 'update' ? 'この記事を更新する' : 'この案で書く', `a=ans&q=${t.session.seq}&v=pick:${i}`, { style: 'secondary' }),
      btn('根拠を見る', `a=ans&q=${t.session.seq}&v=why:${i}`, { style: 'link' }),
    ], { paddingAll: '8px', spacing: 'xs' }),
  };
}

function candidateChips(t, list, more) {
  return [
    ...list.map((c, i) => t.choice(`${c.no}を選ぶ`, `pick:${i}`)),
    t.choice('根拠を見る', 'why'),
    ...(more ? [t.choice('別案', 'more')] : []),
  ];
}

/** 根拠の詳細（取得元・取得日・数値）。テストデータはそう書く */
export function evidenceText(list, sources) {
  const out = [];
  for (const c of list) {
    out.push(`${c.no}. ${c.title}（${c.mode === 'update' ? `既存記事「${c.target.title}」を更新` : '新しい記事'}）`);
    for (const w of c.why) out.push(`・${w}`);
  }
  out.push('', '取得元：', ...sources);
  return out.join('\n');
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

function chooseCandidate(t, c) {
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
  // 足りない材料だけを担当に聞く（R4-C。実例の事例の判断・お手入れの文があれば聞かない）
  const existing = c.mode === 'update' ? e.topics.articles().find((a) => a.slug === c.target?.slug) : null;
  const qs = followUpQuestions({
    topics: c.topics ?? [], mode: c.mode, materials: c.materials, existing,
    insights: e.content.materials(c.topics ?? []), max: e.config.followupMax ?? 3,
  });
  if (qs.length) {
    t.data.followUps = qs.map((q) => ({ ...q, a: null, skipped: false }));
    t.data.followIdx = 0;
    t.data.followUp = { kind: qs[0].kind, q: qs[0].q, a: null }; // R3-F1 の形（1問目）も残す
    t.saveData();
    return t.goto('j.follow');
  }
  return t.goto('j.generate');
}

function genFailed(t) {
  t.q('下書きの作成に失敗しました。選んだテーマと回答は保存されています。', [t.choice('もう一度作る', 'retry')], ['later', 'cancel']);
}

/** 後続処理（コミット後）: コラムの下書き */
export const columnTasks = {
  'generate-column': {
    async compute(e, p) {
      const post = e.posts.get(p.postId);
      if (!post) return null;
      const d = post.data;
      const c = d.candidate;
      const materials = applyFollowUps(c.materials, followList(structuredClone(d)));
      const existing = c.mode === 'update' ? e.topics.articles().find((a) => a.slug === c.target.slug) : null;
      const topics = (c.topics ?? []).filter((x) => journalTopicIds.includes(x));
      const draft = await e.ai.writeColumn({
        title: cleanText(c.title, 60),
        topics: topics.length ? topics : ['concern'],
        authorId: existing?.authorId && existing.source === 'site' ? existing.authorId : p.staffId ?? post.input_staff_id,
        mode: existing ? 'update' : 'new',
        existing: existing ? { title: existing.title, answer: existing.answer, sections: existing.sections, date: existing.date } : undefined,
        materials,
      });
      // 関連（事例・料金・担当）を計算して理由つきで書く（R4-C linking.mjs）。既存記事の関連は残す
      const text = [draft.answer, ...draft.sections.flatMap((x) => [x.h ?? '', ...x.paras, ...(x.list ?? [])])].join('\n');
      const rel = computeRelations({
        title: draft.title, topics: draft.topics, text, materialWorks: materials.cases.map((x) => x.slug), authorStaffId: draft.authorId,
        existing: existing ? { relatedWorks: existing.relatedWorks, relatedMenu: existing.relatedMenu, authorId: existing.authorId, source: existing.source } : null,
        works: e.content.works(),
      });
      draft.relatedWorks = rel.relatedWorks;
      draft.relatedMenu = rel.relatedMenu;
      draft.authorId = rel.authorId;
      draft.relationReasons = rel.reasons;
      // 品質評価のための入力の控え（どの文も、ここにたどれる必要がある）
      draft.trace = {
        staff: [...materials.answer, ...materials.conditions, ...materials.care, ...materials.beforeConsult, ...(materials.judgment ?? [])],
        works: materials.cases.map((x) => ({ slug: x.slug, title: x.title, text: [x.judgment, x.care].filter(Boolean).join('\n') })),
        existing: existing ? [existing.title, existing.answer, ...(existing.sections ?? []).flatMap((x) => [x.h ?? '', ...(x.paras ?? []), ...(x.list ?? [])])].filter(Boolean) : [],
        menu: rel.relatedMenu.map((n) => findMenuItem(n)).filter(Boolean).map((i) => ({ name: i.name, price: i.price, minutes: i.minutes })),
        sources: [],
      };
      return { draft, version: post.version, existing: existing ? { title: existing.title, source: existing.source, authorId: existing.authorId } : null };
    },
    apply(t, p, r, error) {
      const e = t.e;
      if (!t.post || t.post.id !== p.postId) {
        e.content.limiter.release(p.reservation);
        return;
      }
      // AI を待つ間に、別の端末がこの投稿を更新していたら、その結果は使わず作り直す
      if (r && r.version !== t.post.version && (p.attempt ?? 0) < 3) {
        t.task('generate-column', { postId: p.postId, staffId: p.staffId, reservation: p.reservation, attempt: (p.attempt ?? 0) + 1 });
        return;
      }
      if (error || !r?.draft) {
        e.content.limiter.release(p.reservation); // 作れなかった分は上限の数に入れない
        audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'ai.failed', postId: t.post.id, detail: { message: String(error?.message ?? error).slice(0, 200) } });
        t.session.ctx.genState = 'failed';
        return genFailed(t);
      }
      const { draft, existing } = r;
      e.posts.newRevision(t.post, draft, t.userId); // 生成数は j.generate で確保済み（reservation）
      t.session.ctx.history = [];
      t.session.ctx.genState = null;
      t.session.step = 'j.confirm';
      t.say(textMsg(`下書きができました（版${t.post.revision}${existing ? '・既存記事の改善' : ''}）。${existing ? `\n元の記事：${existing.title}（${existing.source === 'site' ? '執筆 ' + staffShort(existing.authorId) : 'LINE'}）` : ''}`));
      return sendPreview(t, t.post);
    },
  },
};

/** スタッフが修正で入れた文を、品質評価の入力の控えに足した下書きの写し */
function withStaffText(draft, v) {
  const d = structuredClone(draft);
  d.trace = { ...(d.trace ?? {}), staff: [...(d.trace?.staff ?? []), v] };
  return d;
}

function revise(t, draft, label) {
  t.e.posts.newRevision(t.post, draft, t.userId);
  t.say(textMsg(`${label}（版${t.post.revision}）。最新の版を確認してください。`));
  t.session.ctx.history = [];
  return t.goto('j.confirm', { history: false });
}
