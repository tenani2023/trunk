/**
 * 確認画面（プレビュー）・掲載・下書き・公開済みの管理。
 * 確認画面のボタンは投稿ID＋版を持つ。最新の版でない・掲載手続き中・権限なしは、何も変えずに断る。
 */
import { qualityText } from '../content/quality.mjs';
import { encodeData, text as textMsg, flex, box, t as tx, img, row, btn, uriBtn, sep } from '../msg.mjs';
import { STATUS } from '../posts.mjs';
import { audit, now } from '../../db.mjs';
import { recordWithdrawal, scrubServed } from '../revocation.mjs';
import { hairstyleLabel, treatmentLabel, staffById, staffShort, yen } from '../../site-data.mjs';
import { paragraphs } from '../ai.mjs';
import { pairValid, backCheckValid, hideApprovalValid, publishIds, focusCheckValid } from '../case-images.mjs';

const cmd = (post, v) => encodeData({ a: 'cmd', p: post.id, r: post.revision, v });
const kindLabel = (p) => (p.kind === 'case' ? '事例' : 'コラム');

export function postTitle(p) {
  if (p.draft?.title) return p.draft.title;
  if (p.kind === 'case') {
    const tr = (p.data.treatments ?? []).map(treatmentLabel).join('＋');
    return [p.data.hairstyle ? hairstyleLabel(p.data.hairstyle) : '', tr].filter(Boolean).join('・') || '（施術未選択）';
  }
  return p.data.candidate?.title ?? '（テーマ未定）';
}

function statusLabel(p) {
  const c = p.data.consent;
  if (p.kind === 'case' && (c?.scope === 'unconfirmed' || c?.guardian === 'unconfirmed')) return '下書き・許可待ち';
  return STATUS[p.status] ?? p.status;
}

/** 確認画面（スマホ用プレビューのURL＋LINEのカード＋掲載ボタン） */
export function sendPreview(t, post) {
  const flow = post.kind === 'case' ? 'case' : 'column';
  if (t.session.postId !== post.id || t.session.flow !== flow) t.begin(flow, post.id);
  t.session.step = post.kind === 'case' ? 'c.confirm' : 'j.confirm';
  t._post = null;
  const p = t.post;
  // 文字コマンド（「掲載」など）は、このユーザーに最後に見せた版に対して効く
  t.session.ctx.shown = { postId: p.id, revision: p.revision };
  const url = t.e.previewUrl(p.id, p.revision);
  if (p.kind === 'case') {
    const d = p.draft;
    const imgs = t.e.posts.images(p.id);
    const cover = p.data.afterOrder?.[0] ?? imgs.find((i) => i.role === 'after')?.id;
    const variant = p.data.consent?.scope === 'face-hidden' ? 'hidden' : 'clean';
    const pr = p.data.price;
    const priceText = pr?.decision === 'approved' && pr.price ? `${yen(pr.price)}${pr.minutes ? `・約${pr.minutes}分` : ''}` : '載せない';
    const compare = pairValid(p.data) ? `比較あり（${p.data.pair.sameAngle ? '同じ角度' : '別角度'}）` : 'なし';
    t.say(flex(`確認：${d.title}`, {
      type: 'bubble', size: 'mega',
      hero: cover ? img(t.e.mediaUrl(cover, variant, p.data.pins?.[cover]?.path), { aspectRatio: '4:5' }) : undefined,
      body: box('vertical', [
        tx(`版 ${p.revision}・未掲載のプレビュー`, { size: 'xxs', color: '#8a8d84' }),
        tx(d.title, { weight: 'bold', size: 'md', margin: 'sm' }),
        tx(d.lead, { size: 'xs', color: '#5b5e57', margin: 'sm', maxLines: 4 }),
        sep({ margin: 'md' }),
        box('vertical', [
          row('施術', p.data.treatments.map(treatmentLabel).join('＋')),
          row('担当', staffById(p.data.staffId)?.name ?? ''),
          row('料金', priceText),
          row('写真', `${p.data.afterOrder?.length ?? 0}枚・前後比較 ${compare}`),
        ], { margin: 'md', spacing: 'xs' }),
      ], { paddingAll: '14px' }),
      footer: box('vertical', [
        btn('掲載する', cmd(p, 'publish'), { style: 'primary', color: '#232521' }),
        box('horizontal', [btn('一部修正', cmd(p, 'edit'), { style: 'secondary' }), btn('保存', cmd(p, 'save'), { style: 'secondary' })], { spacing: 'sm' }),
        uriBtn('スマホで全体を見る', url, { style: 'link' }),
      ], { spacing: 'sm', paddingAll: '12px' }),
    }));
    t.say(textMsg(`全体のプレビュー：\n${url}\n担当は${staffShort(p.data.staffId)}さんです。違う場合は「担当を変える」から。`, [
      { label: '掲載する', data: cmd(p, 'publish') }, { label: '一部修正', data: cmd(p, 'edit') }, { label: '担当を変える', data: cmd(p, 'staff') }, { label: '保存', data: cmd(p, 'save') },
    ]));
    return;
  }
  const d = p.draft;
  const heads = d.sections.map((s) => s.h).filter(Boolean);
  t.say(flex(`確認：${d.title}`, {
    type: 'bubble', size: 'mega',
    body: box('vertical', [
      tx(`版 ${p.revision}・${p.data.candidate?.mode === 'update' ? '既存記事の改善' : '新しい記事'}・未掲載`, { size: 'xxs', color: '#8a8d84' }),
      box('baseline', [tx('Q.', { size: 'xl', color: '#5e664f', flex: 0, style: 'italic' }), tx(d.title, { weight: 'bold', size: 'md', flex: 1, margin: 'sm' })], { margin: 'sm' }),
      tx(d.answer || '（冒頭の答えがまだありません）', { size: 'xs', color: '#5b5e57', margin: 'md', maxLines: 5 }),
      sep({ margin: 'md' }),
      tx(heads.length ? heads.map((h, i) => `${i + 1}. ${h}`).join('\n') : '（本文の見出しなし）', { size: 'xs', margin: 'md', color: '#232521' }),
    ], { paddingAll: '14px' }),
    footer: box('vertical', [
      btn('掲載する', cmd(p, 'publish'), { style: 'primary', color: '#232521' }),
      uriBtn('スマホで全体を見る', url, { style: 'link' }),
    ], { spacing: 'sm', paddingAll: '12px' }),
  }));
  // 品質チェック（R4-C。規則だけで決まる。止める問題があれば掲載できない）
  const quality = t.e.content.evaluate(d, { mode: p.data.candidate?.mode ?? 'new', slug: p.slug, data: p.data });
  t.say(textMsg(`全体のプレビュー：\n${url}\n\n${qualityText(quality)}\n\n直したいところがあれば下から選んでください。`, [
    { label: '掲載する', data: cmd(p, 'publish') },
    { label: '短く', data: cmd(p, 'short') },
    { label: '説明を補う', data: cmd(p, 'supplement') },
    { label: 'この段落を直す', data: cmd(p, 'para') },
    { label: 'タイトル変更', data: cmd(p, 'title') },
    { label: 'プレビュー', data: cmd(p, 'preview') },
    { label: '保存', data: cmd(p, 'save') },
  ]));
}

/**
 * 確認画面のボタン・文字コマンド
 * @param {import('../engine.mjs').Turn} t
 */
export function handleCommand(t, post, r, c) {
  const e = t.e;
  if (!post) return t.say(textMsg('この投稿は見つかりませんでした。'));
  if (c === 'retry') return retry(t, post, r);
  if (c === 'colfrom') {
    if (post.kind !== 'case' || post.live_revision == null) return t.say(textMsg('公開中の事例からだけ作れます。'));
    e.startFlow(t, 'column');
    t.session.ctx.caseSlug = post.slug;
    t.session.ctx.entry = 'case';
    return t.goto('j.cands');
  }
  if (!post.revision || !e.posts.snapshot(post.id, post.revision)) {
    return t.say(textMsg('質問がまだ終わっていないため、掲載できません。「下書き・修正」から続きをどうぞ。'));
  }
  if (!canTouch(t, post)) return t.say(textMsg('この投稿を操作する権限がありません。'));
  // 古い確認画面のボタン（版が違う）
  if (r !== post.revision) {
    audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'confirm.stale', postId: post.id, detail: { r, current: post.revision } });
    t.say(textMsg(`このボタンは古い版（版${r}）のものです。最新の版${post.revision}を確認してください。`));
    return sendPreview(t, post);
  }
  switch (c) {
    case 'preview':
      return sendPreview(t, post);
    case 'save':
      t.end();
      return t.say(textMsg(`保存しました（版${post.revision}・${STATUS[post.status]}）。「下書き・修正」からいつでも開けます。`, [{ label: '下書き・修正', data: 'a=menu&v=drafts' }]));
    case 'publish':
      return publish(t, post);
    case 'edit':
      if (post.kind !== 'case') return sendPreview(t, post);
      t.begin('case', post.id);
      return t.goto('c.editField', { history: false });
    case 'staff':
      // 最終確認で担当を変える（新しい版になる）
      if (post.kind !== 'case') return sendPreview(t, post);
      t.begin('case', post.id);
      t.session.ctx.afterPrice = true;
      return t.goto('c.staffPick', { history: false });
    case 'short': {
      if (post.kind !== 'column') return t.ask();
      // AI はコミット後の後続処理で（結果は、会話がこの確認画面・この版のままのときだけ使う）
      sendPreview(t, post);
      t.out = [];
      t.task('shorten', { postId: post.id, revision: post.revision });
      return;
    }
    case 'supplement':
    case 'para':
    case 'title':
      if (post.kind !== 'column') return t.ask();
      t.begin('column', post.id);
      return t.goto({ supplement: 'j.supp', para: 'j.paraPick', title: 'j.title' }[c], { history: false });
    default:
      t.say(textMsg('このボタンは使えません。'));
  }
}

export function canTouch(t, post) {
  return t.staff.canPublish || post.input_staff_id === t.staff.staffId || post.staff_id === t.staff.staffId;
}

/** 掲載（ここで初めて公開処理に入る。質問の途中では呼ばれない） */
function publish(t, post) {
  const e = t.e;
  if (post.status === 'queued' || e.publisher.isPending('publish', post.id, post.revision)) {
    return t.say(textMsg(`この版（版${post.revision}）は掲載の手続き中です。終わったらお知らせします。`));
  }
  if (post.live_revision === post.revision && post.status === 'live') {
    return t.say(textMsg(`この版（版${post.revision}）は掲載済みです。`));
  }
  const problem = publishProblem(e, post);
  if (problem) return t.say(textMsg(`まだ掲載できません。${problem}`));
  if (!t.staff.canPublish) {
    e.posts.update(post, { status: 'review' });
    t.end();
    t.say(textMsg('掲載は確認できるスタッフが行います。確認待ちにして、知らせました。'));
    const publishers = e.db.prepare(`SELECT line_user_id FROM staff_users WHERE can_publish = 1 AND status = 'active' AND line_user_id != ?`).all(t.userId);
    for (const u of publishers) {
      e.outbox.schedulePush(u.line_user_id, [
        textMsg(`${staffShort(t.staff.staffId)}さんから確認待ちの${kindLabel(post)}があります（版${post.revision}）。`, [
          { label: '確認画面を開く', data: cmd(post, 'preview') }, { label: '掲載する', data: cmd(post, 'publish') },
        ]),
      ]);
    }
    return;
  }
  e.posts.update(post, { status: 'queued', last_error: null });
  const { duplicate } = e.publisher.enqueue('publish', post.id, post.revision, t.userId);
  audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'publish.request', postId: post.id, detail: { revision: post.revision, duplicate } });
  t.end();
  t.say(textMsg(`掲載の準備をしています（版${post.revision}）。デモ環境への反映を確認できたらお知らせします。`));
}

/** 掲載前の確認（許可・加工の確認・写真・本文） */
export function publishProblem(e, post) {
  const d = post.draft;
  if (post.kind === 'column') {
    if (!d?.answer) return '冒頭の答えが空です。「説明を補う」か「この段落を直す」で入れてください。';
    // 品質評価（R4-C）: 入力にたどれない文・入力に無い数字・医療の断定・地名の機械的な挿入・既存記事との重複は掲載しない
    const q = e.content.evaluate(d, { mode: post.data?.candidate?.mode ?? 'new', slug: post.slug, data: post.data });
    if (!q.publishable) return `品質チェックで止める問題があります（${q.blocking.length}件）。\n${q.blocking.slice(0, 3).map((i) => `・${i.message}`).join('\n')}`;
    return null;
  }
  // 掲載するのは確認画面の版の控え。写真の確認もその控えで判断する
  const data = e.posts.snapshot(post.id, post.revision)?.data ?? post.data;
  if (!e.posts.consentOk(post.id)) {
    return e.posts.consent(post.id)?.withdrawn_at ? '許可が撤回されています。' : 'お客様の許可の記録がありません。';
  }
  const c = e.posts.consent(post.id);
  if (!data.afterOrder?.length) return '仕上がりの写真がありません。';
  if (!focusCheckValid(data)) return '2枚目以降の写真の切り取りを確認してください（写真や並びが変わった場合は確認し直してください）。';
  if (c.scope === 'face-hidden' && !hideApprovalValid(data)) return '顔を隠した写真の確認が済んでいません（写真が変わった場合は確認し直してください）。';
  if (c.scope === 'back-only' && !backCheckValid(data)) return '後ろ姿だけの写真か、確認が済んでいません（写真が変わった場合は確認し直してください）。';
  if (data.pair?.beforeId && data.pair.confirmed === true && !pairValid(data)) return '施術前と仕上がりの組み合わせが変わりました。並べて確認し直してください。';
  const ids = publishIds(data);
  if (ids.some((id) => !data.pins?.[id])) return '公開する写真が版に固定されていません。確認画面を作り直してください。';
  if (!d?.judgment) return '担当の判断が空です。';
  return null;
}

/**
 * 再実行。通常の掲載と同じ確認（操作権限・掲載権限・許可・版）を通す。
 * @param {number} r  ボタンに入っていた版（失敗したジョブの版と一致しなければ断る）
 */
function retry(t, post, r) {
  if (!canTouch(t, post)) return t.say(textMsg('この投稿を操作する権限がありません。'));
  const job = t.e.db.prepare(`SELECT * FROM jobs WHERE post_id = ? ORDER BY id DESC LIMIT 1`).get(post.id);
  if (!job || job.status !== 'failed' || post.status !== 'failed') {
    return t.say(textMsg(job && ['queued', 'running'].includes(job.status) ? '再実行中です。終わったらお知らせします。' : '再実行の必要はありません。'));
  }
  if ((job.revision ?? 0) !== r) {
    return t.say(textMsg('このボタンは古いものです。最新の状態を「下書き・修正」から確認してください。'));
  }
  if (job.type === 'publish') {
    if (job.revision !== post.revision) {
      t.say(textMsg('その後に新しい版ができています。最新の版を確認してください。'));
      return sendPreview(t, post);
    }
    if (!t.staff.canPublish) return t.say(textMsg('掲載は確認できるスタッフが行います。再実行もお願いしてください。'));
    const problem = publishProblem(t.e, post);
    if (problem) return t.say(textMsg(`まだ掲載できません。${problem}`));
  }
  t.e.posts.update(post, { status: job.type === 'publish' ? 'queued' : post.status, last_error: null });
  t.e.publisher.enqueue(job.type, post.id, job.revision, t.userId);
  t.say(textMsg('再実行しています。終わったらお知らせします。'));
}

/**
 * 反映ジョブの結果を知らせる（確認できるまで成功とは言わない）。
 * ジョブの状態の更新と同じトランザクションの中で呼ばれ、通知は送信予定として記録する（送るのはコミット後）。
 */
export function notifyPublished(e, job, result) {
  const post = e.posts.get(job.post_id);
  if (!post) return;
  const to = [...new Set([job.requested_by, post.input_user_id].filter(Boolean))];
  const title = e.posts.snapshot(post.id, job.revision ?? post.live_revision ?? post.revision)?.draft.title ?? postTitle(post);
  let msgs;
  if (result.ok && job.type === 'publish') {
    const chips = post.kind === 'case'
      ? [{ label: 'この施術の判断をコラムにする', data: encodeData({ a: 'colfrom', p: post.id, r: job.revision }) }, { label: '公開済みを管理', data: 'a=menu&v=manage' }]
      : [{ label: '公開済みを管理', data: 'a=menu&v=manage' }, { label: 'コラムを書く', data: 'a=menu&v=column' }];
    msgs = [textMsg(`デモ反映済み（版${job.revision}）\n「${title}」\n${result.url}\n※ローカルのデモ環境への反映です。実際のサイトには公開していません。`, chips)];
  } else if (result.ok) {
    const withdrawn = post.kind === 'case' && e.posts.consent(post.id)?.withdrawn_at;
    if (withdrawn) {
      // 原本・派生画像の削除はコミット後（afterPublished）。ここでは記録だけ
      e.db.prepare(`UPDATE images SET status = 'purged', original_path = NULL, clean_path = NULL, hidden_path = NULL WHERE post_id = ?`).run(post.id);
      audit(e.db, { action: 'consent.purged', postId: post.id });
    }
    msgs = [textMsg(`デモから取り下げました。「${title}」は一覧・関連記事・写真からも外れたことを確認しました。${withdrawn ? '\n許可の撤回により、写真の原本と加工画像も削除しました。' : ''}`, [{ label: '公開済みを管理', data: 'a=menu&v=manage' }])];
  } else {
    const reason = String(result.error ?? '').split('\n')[0].slice(0, 120);
    const revoked = job.type === 'takedown' && post.kind === 'case' && e.posts.consent(post.id)?.withdrawn_at;
    msgs = [textMsg(`${job.type === 'publish' ? `反映できませんでした（版${job.revision}）` : '取り下げできませんでした'}。${revoked ? '撤回した事例のページと写真は配信を止めたままです（一覧などからも外して配信しています）。' : 'デモ環境は前の状態のまま残っています。'}\n理由：${reason}`, [
      { label: '再実行', data: encodeData({ a: 'retry', p: post.id, r: job.revision ?? 0 }) },
    ])];
  }
  for (const u of to) e.outbox.schedulePush(u, msgs);
}

/** 反映ジョブのコミット後: 撤回した事例の原本・派生画像の削除（何度やっても同じ）と通知の送信 */
export async function afterPublished(e, job) {
  const post = e.posts.get(job.post_id);
  if (post?.kind === 'case' && e.posts.consent(post.id)?.withdrawn_at && post.status === 'withdrawn') e.images.purge(post.id);
  const users = e.db.prepare(`SELECT DISTINCT user_id FROM outbound WHERE status IN ('pending','sending')`).all().map((r) => r.user_id);
  await Promise.all(users.map((u) => e.outbox.run(u)));
}

// ───────────────────────── 下書き・修正 / 公開済みを管理

/** @type {Record<string, any>} */
export const manageSteps = {
  'd.list': {
    ask(t) {
      const list = t.e.posts.list({ staffId: t.staff.staffId, statuses: ['draft', 'review', 'failed'] });
      t.session.ctx.ids = list.map((p) => p.id);
      if (!list.length) {
        t.end();
        return t.say(textMsg('下書きはありません。', [{ label: '事例を投稿', data: 'a=menu&v=case' }, { label: 'コラムを書く', data: 'a=menu&v=column' }]));
      }
      const lines = list.map((p, i) => `${i + 1}. ${kindLabel(p)}｜${postTitle(p)}（${statusLabel(p)}）`);
      t.q(`下書き・確認待ち\n${lines.join('\n')}`, list.map((_, i) => t.choice(`${i + 1}`, String(i))), ['cancel']);
    },
    pick(t, v) {
      const id = t.session.ctx.ids?.[Number(v)];
      if (!id) return t.ask();
      t.session.postId = id;
      t._post = null;
      return t.goto('d.item');
    },
  },
  'd.item': {
    ask(t) {
      const p = t.post;
      const ch = [];
      if (p.status === 'draft' || p.resume) ch.push(t.choice('続きから', 'resume'));
      if (p.revision > 0) ch.push(t.choice('確認画面を開く', 'open'));
      if (p.status === 'failed') ch.push(t.choice('再実行', 'retry'));
      if (p.live_revision == null) ch.push(t.choice('削除する', 'delete'));
      t.q(`${kindLabel(p)}｜${postTitle(p)}\n状態：${statusLabel(p)}${p.revision ? `（版${p.revision}）` : ''}${p.last_error ? `\n前回の失敗：${p.last_error.split('\n')[0]}` : ''}`, ch, ['back', 'cancel']);
    },
    pick(t, v) {
      const p = t.post;
      if (v === 'resume') {
        if (!p.resume) p.resume = p.kind === 'case' ? { flow: 'case', step: 'c.treat', ctx: { history: [] } } : null;
        if (!p.resume) return sendPreview(t, p);
        return t.e.resume(t, p);
      }
      if (v === 'open' && p.revision > 0) return sendPreview(t, p);
      if (v === 'retry') {
        const job = t.e.db.prepare('SELECT revision FROM jobs WHERE post_id = ? ORDER BY id DESC LIMIT 1').get(p.id);
        return retry(t, p, job?.revision ?? 0);
      }
      if (v === 'delete' && p.live_revision == null) return t.goto('d.delete');
      return t.ask();
    },
  },
  'd.delete': {
    ask(t) {
      t.q(`「${postTitle(t.post)}」を削除しますか？写真と許可の記録も消えます。`, [t.choice('削除する', 'yes'), t.choice('やめる', 'no')], false);
    },
    pick(t, v) {
      if (v !== 'yes') {
        t.session.step = t.session.ctx.history.pop() ?? 'd.list';
        return t.refresh();
      }
      const p = t.post;
      if (p.live_revision != null || p.status === 'queued') return t.say(textMsg('公開中・掲載中の投稿は削除できません。「公開済みを管理」から取り下げてください。'));
      const pid = p.id;
      t.afterCommit(() => t.e.images.purge(pid));
      t.e.db.prepare('DELETE FROM posts WHERE id = ?').run(p.id);
      audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'post.delete', postId: p.id });
      t.end();
      t.say(textMsg('削除しました。', [{ label: '下書き・修正', data: 'a=menu&v=drafts' }]));
    },
  },

  'm.list': {
    ask(t) {
      const all = t.e.posts.live();
      const list = (t.staff.canPublish ? all : all.filter((p) => p.staff_id === t.staff.staffId || p.input_staff_id === t.staff.staffId)).slice(0, 10);
      t.session.ctx.ids = list.map((p) => p.id);
      if (!list.length) {
        t.end();
        return t.say(textMsg('公開中の投稿はまだありません。', [{ label: '事例を投稿', data: 'a=menu&v=case' }, { label: 'コラムを書く', data: 'a=menu&v=column' }]));
      }
      const lines = list.map((p, i) => `${i + 1}. ${kindLabel(p)}｜${e2title(t, p)}（版${p.live_revision}${p.revision !== p.live_revision ? `・版${p.revision}が${STATUS[p.status]}` : ''}）`);
      t.q(`公開中（デモ環境）\n${lines.join('\n')}`, list.map((_, i) => t.choice(`${i + 1}`, String(i))), ['cancel']);
    },
    pick(t, v) {
      const id = t.session.ctx.ids?.[Number(v)];
      if (!id) return t.ask();
      t.session.postId = id;
      t._post = null;
      return t.goto('m.item');
    },
  },
  'm.item': {
    ask(t) {
      const p = t.post;
      const url = `${t.e.config.demoBase}/${p.kind === 'case' ? 'works' : 'journal'}/${p.slug}`;
      t.q(`${kindLabel(p)}｜${e2title(t, p)}\n公開中：版${p.live_revision}／状態：${STATUS[p.status]}\n${url}`, [
        t.choice('内容を直す', 'edit'),
        t.choice('取り下げる', 'takedown'),
        ...(p.kind === 'case' ? [t.choice('許可の撤回', 'withdraw')] : []),
      ], ['back', 'cancel']);
    },
    pick(t, v) {
      const p = t.post;
      if (!canTouch(t, p)) return t.say(textMsg('この投稿を操作する権限がありません。'));
      if (v === 'edit') {
        if (p.kind === 'case') {
          t.begin('case', p.id);
          return t.goto('c.editField', { history: false });
        }
        return sendPreview(t, p);
      }
      if (v === 'takedown') return t.goto('m.takedown');
      if (v === 'withdraw' && p.kind === 'case') return t.goto('m.withdraw');
      return t.ask();
    },
  },
  'm.takedown': {
    ask(t) {
      t.q(`「${e2title(t, t.post)}」をデモ環境から取り下げますか？（下書きは残ります）`, [t.choice('取り下げる', 'yes'), t.choice('やめる', 'no')], false);
    },
    pick(t, v) {
      if (v !== 'yes') {
        t.session.step = t.session.ctx.history.pop() ?? 'm.list';
        return t.refresh();
      }
      return requestTakedown(t, t.post, false);
    },
  },
  'm.withdraw': {
    ask(t) {
      t.q('お客様から掲載の許可を撤回されましたか？\n事例を取り下げ、一覧・関連記事・写真から外し、写真の原本と加工画像を削除します。', [t.choice('撤回を記録して取り下げる', 'yes'), t.choice('やめる', 'no')], false);
    },
    pick(t, v) {
      if (v !== 'yes') {
        t.session.step = t.session.ctx.history.pop() ?? 'm.list';
        return t.refresh();
      }
      return requestTakedown(t, t.post, true);
    },
  },
};

const e2title = (t, p) => t.e.posts.snapshot(p.id, p.live_revision ?? p.revision)?.draft.title ?? postTitle(p);

function requestTakedown(t, post, withdraw) {
  const e = t.e;
  if (withdraw) {
    // 撤回は即時に記録し（世代を進める）、確認用の画像配信も止める（反映の完了を待たない）。
    // コミット後すぐに、配信中のデモ出力と stage からこの事例のページ・画像ファイルを消す
    recordWithdrawal(e.db, post.id, now());
    audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'consent.withdrawn', postId: post.id });
    const snap = { id: post.id, slug: post.slug };
    t.afterCommit(() => scrubServed(e.config, snap));
  }
  const { duplicate } = e.publisher.enqueue('takedown', post.id, null, t.userId);
  audit(e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'takedown.request', postId: post.id, detail: { withdraw, duplicate } });
  t.end();
  t.say(textMsg(duplicate ? '取り下げの手続き中です。終わったらお知らせします。' : '取り下げています。デモ環境から外れたことを確認できたらお知らせします。'));
}

export { paragraphs };

/** 後続処理（コミット後）: コラムの「短く」 */
export const manageTasks = {
  shorten: {
    async compute(e, p) {
      const post = e.posts.get(p.postId);
      return post ? e.ai.shorten(post.draft) : null;
    },
    apply(t, p, d, error) {
      const post = t.e.posts.get(p.postId);
      if (!post) return;
      if (error || !d || post.revision !== p.revision) {
        t.say(textMsg(post.revision !== p.revision ? 'その間に別の版ができたため、短くしませんでした。最新の版を確認してください。' : '短くできませんでした。いまの版はそのまま残っています。'));
        return sendPreview(t, post);
      }
      t.e.posts.newRevision(post, d, t.userId);
      t.say(textMsg(`短くしました（版${post.revision}）。最新の版を確認してください。`));
      return sendPreview(t, post);
    },
  },
};
