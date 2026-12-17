/**
 * 施術事例の投稿（指示書 R3-B「施術事例」1〜5）。
 * 施術（複数）→ 髪型 → 許可の範囲（未確認はここで止める）→ 未成年なら保護者 → 写真の種類 →
 * 仕上がり写真（複数・表紙・並べ替え・撮り直し）→ 施術前（別の段階）→ 顔を隠す加工の確認 →
 * 前後の組み合わせを本人が確認 → 担当 → ご希望 → 追加質問1〜3 →（足りなければ工夫）→ 悩み →
 * 料金・時間の承認 → 下書き → プレビュー（掲載する／一部修正／保存）
 */
import { randomBytes } from 'node:crypto';
import { text as textMsg, flex, box, t as tx, img } from '../msg.mjs';
import { treatments, hairstyles, concerns, staff as staffList, treatmentLabel, hairstyleLabel, proposeMenu, yen, staffShort, staffById } from '../../site-data.mjs';
import { ImageError, HIDE_PRESETS } from '../images.mjs';
import { COMMON, extraQuestions, judgmentIsEnough } from '../questions.mjs';
import { cleanText } from '../markdown.mjs';
import { audit, now } from '../../db.mjs';
import { sendPreview } from './manage.mjs';
import { imageSetKey, syncPair, backCheckValid, hideApprovalValid, computePins } from '../case-images.mjs';

const MAX_PHOTOS = 6;
const SCOPE_LABEL = { face: '顔出し可', 'face-hidden': '顔を隠す', 'back-only': '後ろ姿のみ', unconfirmed: '未確認' };
export { SCOPE_LABEL };

/** 選んだ施術の表示（「カット＋カラー」） */
const trLabel = (ids) => ids.map(treatmentLabel).join('＋');

/** @type {Record<string, any>} */
export const caseSteps = {
  'c.treat': {
    ask(t) {
      const sel = t.data.treatments;
      const lines = ['施術を選んでください（複数可）。押すたびに選択が切り替わります。'];
      if (sel.length) lines.push(`選択中：${trLabel(sel)}${sel.length > 1 ? `\n主な施術：${treatmentLabel(sel[0])}` : ''}`);
      const go = `${trLabel(sel)}で進む`;
      t.q(lines.join('\n'), [
        ...treatments.map((x) => t.choice(`${sel.includes(x.id) ? '✓ ' : ''}${x.label}`, `t:${x.id}`)),
        ...(sel.length ? [t.choice(go.length <= 20 ? go : `${sel.length}つの施術で進む`, 'next', go)] : []),
        ...(sel.length > 1 ? [t.choice('主な施術を変える', 'primary')] : []),
      ]);
    },
    async pick(t, v) {
      const sel = t.data.treatments;
      if (v.startsWith('t:')) {
        const id = v.slice(2);
        if (!treatments.some((x) => x.id === id)) return t.ask();
        t.data.treatments = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
        t.saveData();
        return t.refresh();
      }
      if (v === 'primary' && sel.length > 1) return t.goto('c.primary');
      if (v === 'next' && sel.length) return t.goto('c.style');
      return t.ask();
    },
  },

  'c.primary': {
    ask(t) {
      t.q('主な施術はどれですか？（一覧の分類と、記事の書き出しに使います）', t.data.treatments.map((id) => t.choice(treatmentLabel(id), id)), ['back']);
    },
    async pick(t, v) {
      const sel = t.data.treatments;
      if (!sel.includes(v)) return t.ask();
      t.data.treatments = [v, ...sel.filter((x) => x !== v)];
      t.saveData();
      t.session.ctx.history.pop();
      t.session.step = 'c.treat';
      return t.refresh();
    },
  },

  'c.style': {
    ask(t) {
      t.q('髪型（長さ）はどれに近いですか？', hairstyles.map((h) => t.choice(h.label, h.id)));
    },
    async pick(t, v) {
      if (!hairstyles.some((h) => h.id === v)) return t.ask();
      t.data.hairstyle = v;
      t.saveData();
      return t.goto('c.consent');
    },
  },

  'c.consent': {
    ask(t) {
      t.q('撮影とWeb掲載について、お客様の許可はどこまで確認できていますか？', [
        t.choice('顔出し可', 'face'), t.choice('顔を隠す', 'face-hidden'), t.choice('後ろ姿のみ', 'back-only'), t.choice('未確認', 'unconfirmed'),
      ]);
    },
    async pick(t, v) {
      if (!(v in SCOPE_LABEL)) return t.ask();
      t.data.consent = { scope: v };
      t.saveData();
      if (v === 'unconfirmed') return stopForConsent(t, 'c.consent', 'お客様の許可が確認できるまで、写真は受け付けません。');
      return t.goto('c.minor');
    },
  },

  'c.minor': {
    ask(t) {
      t.q('お客様は18歳未満ですか？', [t.choice('いいえ', 'no'), t.choice('はい（未成年）', 'yes')]);
    },
    async pick(t, v) {
      if (v === 'yes') {
        t.data.consent.minor = true;
        t.saveData();
        return t.goto('c.guardian');
      }
      t.data.consent.minor = false;
      t.data.consent.guardian = 'n/a';
      recordConsent(t);
      return t.goto('c.mode');
    },
  },

  'c.guardian': {
    ask(t) {
      t.q('保護者の方の許可も確認できましたか？', [t.choice('確認できた', 'yes'), t.choice('まだ', 'no')]);
    },
    async pick(t, v) {
      if (v !== 'yes') {
        t.data.consent.guardian = 'unconfirmed';
        t.saveData();
        return stopForConsent(t, 'c.guardian', '保護者の方の許可が確認できるまで、写真は受け付けません。');
      }
      t.data.consent.guardian = 'confirmed';
      recordConsent(t);
      return t.goto('c.mode');
    },
  },

  'c.mode': {
    ask(t) {
      t.q('載せる写真は？', [t.choice('仕上がりだけ', 'after'), t.choice('施術前と仕上がり', 'both')]);
    },
    async pick(t, v) {
      if (!['after', 'both'].includes(v)) return t.ask();
      t.data.mode = v;
      if (v === 'after') clearBefore(t);
      t.saveData();
      return t.goto('c.after');
    },
  },

  'c.after': photoStep('after'),

  'c.afterReview': {
    ask(t) {
      const ids = t.data.afterOrder;
      t.say(photoCarousel(t, ids, (i) => (i === 0 ? '表紙' : `${i + 1}枚目`)));
      t.q(`仕上がり ${ids.length}枚。1枚目が表紙になります。`, [
        t.choice('この並びでOK', 'ok'), t.choice('表紙を選ぶ', 'cover'), t.choice('並べ替え', 'reorder'), t.choice('1枚撮り直す', 'retake'),
      ]);
    },
    async pick(t, v) {
      if (v === 'ok') return afterPhotosDone(t);
      if (v === 'cover') return t.goto('c.cover');
      if (v === 'reorder') {
        t.session.ctx.order = [];
        return t.goto('c.reorder');
      }
      if (v === 'retake') return t.goto('c.retake');
      return t.ask();
    },
  },

  'c.cover': {
    ask(t) {
      t.q('表紙にする写真の番号を選んでください。', t.data.afterOrder.map((_, i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    async pick(t, v) {
      const ids = t.data.afterOrder;
      const i = Number(v);
      if (!(i >= 0 && i < ids.length)) return t.ask();
      t.data.afterOrder = [ids[i], ...ids.filter((_, k) => k !== i)];
      syncPair(t.data);
      t.saveData();
      t.session.ctx.history.pop();
      t.session.step = 'c.afterReview';
      return t.refresh();
    },
  },

  'c.reorder': {
    ask(t) {
      const ids = t.data.afterOrder;
      const chosen = t.session.ctx.order ?? [];
      const rest = ids.map((_, i) => i).filter((i) => !chosen.includes(i));
      t.q(`先頭にしたい順に番号を押してください。${chosen.length ? `\nいま：${chosen.map((i) => `${i + 1}`).join('→')}` : ''}`, rest.map((i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    async pick(t, v) {
      const ids = t.data.afterOrder;
      const order = (t.session.ctx.order ??= []);
      const i = Number(v);
      if (!(i >= 0 && i < ids.length) || order.includes(i)) return t.ask();
      order.push(i);
      const rest = ids.map((_, k) => k).filter((k) => !order.includes(k));
      if (rest.length <= 1) {
        t.data.afterOrder = [...order, ...rest].map((k) => ids[k]);
        syncPair(t.data);
        t.saveData();
        t.session.ctx.history.pop();
        t.session.step = 'c.afterReview';
        return t.refresh();
      }
      return t.refresh();
    },
  },

  'c.retake': {
    ask(t) {
      t.q('撮り直す写真の番号を選んでください。', t.data.afterOrder.map((_, i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    async pick(t, v) {
      const ids = t.data.afterOrder;
      const i = Number(v);
      if (!(i >= 0 && i < ids.length)) return t.ask();
      removeImage(t, ids[i]);
      t.say(textMsg(`${i + 1}枚目を外しました。`));
      t.session.ctx.history = t.session.ctx.history.filter((s) => s !== 'c.afterReview');
      t.session.ctx.history.pop();
      t.session.step = 'c.after';
      return t.refresh();
    },
  },

  'c.before': photoStep('before'),

  'c.beforePick': {
    ask(t) {
      const ids = t.data.beforeIds;
      t.say(photoCarousel(t, ids, (i) => `施術前${i + 1}`));
      t.q('仕上がりの表紙と比べる施術前の写真を、1枚選んでください。', ids.map((_, i) => t.choice(`施術前${i + 1}`, String(i))));
    },
    async pick(t, v) {
      const id = t.data.beforeIds[Number(v)];
      if (!id) return t.ask();
      t.data.pair = { beforeId: id, afterId: null, confirmed: null, sameAngle: null };
      t.saveData();
      return t.goto(nextAfterPhotos(t));
    },
  },

  'c.hide': {
    ask(t) {
      t.q('顔の隠し方を選んでください。加工した写真を確認してから進みます。', Object.entries(HIDE_PRESETS).map(([k, p]) => t.choice(p.label, k)));
    },
    async pick(t, v) {
      if (!HIDE_PRESETS[v]) return t.ask();
      const generated = {};
      for (const im of t.e.posts.images(t.post.id)) {
        const out = await t.e.images.hide(im.clean_path, v);
        t.e.db.prepare('UPDATE images SET hidden_path = ? WHERE id = ?').run(out.path, im.id);
        generated[im.id] = out;
      }
      t.data.hide = { preset: v, generated, approved: null };
      t.saveData();
      return t.goto('c.hideOk');
    },
  },

  'c.hideOk': {
    ask(t) {
      const ids = [...t.data.afterOrder, ...(t.data.beforeIds ?? [])];
      t.say(photoCarousel(t, ids, (i) => (i < t.data.afterOrder.length ? (i === 0 ? '表紙' : `${i + 1}枚目`) : '施術前'), 'hidden'));
      t.q(`「${HIDE_PRESETS[t.data.hide.preset].label}」で加工しました。この写真で公開してよいですか？`, [t.choice('この加工でOK', 'ok'), t.choice('別の隠し方', 'again')]);
    },
    async pick(t, v) {
      if (v === 'again') return t.goto('c.hide');
      if (v !== 'ok') return t.ask();
      // 承認は、いま見せた加工画像（ファイルとハッシュ）と画像の集合に結びつける
      const ids = [...t.data.afterOrder, ...(t.data.beforeIds ?? [])];
      const files = Object.fromEntries(ids.map((id) => [id, t.data.hide.generated?.[id]]).filter(([, f]) => f));
      if (Object.keys(files).length !== ids.length) return t.goto('c.hide');
      t.data.hide.approved = { key: imageSetKey(t.data), files, at: now() };
      t.saveData();
      audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'hide.approved', postId: t.post.id, detail: { preset: t.data.hide.preset } });
      return t.goto(nextAfterPhotos(t));
    },
  },

  'c.backcheck': {
    ask(t) {
      t.q('許可は「後ろ姿のみ」です。顔が写っている写真はありませんか？', [t.choice('顔は写っていない', 'ok'), t.choice('写真を撮り直す', 'retake')]);
    },
    async pick(t, v) {
      if (v === 'retake') {
        for (const id of [...t.data.afterOrder, ...(t.data.beforeIds ?? [])]) removeImage(t, id);
        t.data.pair = null;
        t.saveData();
        return t.goto('c.after');
      }
      // 確認は、いまの写真の集合に結びつける（写真が増減したら確認し直し）
      t.data.backCheck = { key: imageSetKey(t.data), at: now() };
      t.saveData();
      return t.goto(nextAfterPhotos(t));
    },
  },

  'c.pair': {
    ask(t) {
      const variant = t.data.consent.scope === 'face-hidden' ? 'hidden' : 'clean';
      const b = t.data.pair.beforeId;
      const a = t.data.afterOrder[0];
      t.say(flex('施術前と仕上がり', {
        type: 'bubble', size: 'mega',
        body: box('vertical', [
          box('horizontal', [
            box('vertical', [img(t.e.mediaUrl(b, variant)), tx('施術前', { size: 'xs', color: '#5b5e57', align: 'center', margin: 'sm' })], { flex: 1 }),
            box('vertical', [img(t.e.mediaUrl(a, variant)), tx('仕上がり', { size: 'xs', color: '#5b5e57', align: 'center', margin: 'sm' })], { flex: 1 }),
          ], { spacing: 'sm' }),
        ], { paddingAll: '8px' }),
      }));
      t.q('並べて確認してください。同じお客様の、今回の施術の前後ですか？\n（送った順番では判断しません）', [t.choice('同じ方・同じ施術', 'yes'), t.choice('違う／わからない', 'no')]);
    },
    async pick(t, v) {
      if (v === 'yes') {
        t.data.pair.confirmed = true;
        t.data.pair.afterId = t.data.afterOrder[0]; // 確認したのは「この施術前」と「この表紙」の組み合わせ
        t.data.pair.confirmedAt = now();
        t.saveData();
        return t.goto('c.angle');
      }
      t.data.pair.confirmed = false;
      t.data.pair.afterId = t.data.afterOrder[0];
      t.data.pair.sameAngle = null;
      t.saveData();
      t.say(textMsg('比較は載せず、仕上がりの写真だけで進めます。'));
      return t.goto('c.staff');
    },
  },

  'c.angle': {
    ask(t) {
      t.q('同じ角度で撮っていますか？（同じ角度なら、重ねて比べる表示も使えます）', [t.choice('同じ角度', 'same'), t.choice('角度が違う', 'diff')]);
    },
    async pick(t, v) {
      t.data.pair.sameAngle = v === 'same';
      t.saveData();
      return t.goto('c.staff');
    },
  },

  'c.staff': {
    ask(t) {
      const me = t.staff.staffId;
      const others = staffList.filter((s) => s.id !== me);
      t.q(`担当（ページに載る名前）は、${staffShort(me)}さんでよいですか？`, [
        t.choice(`${staffShort(me)}（自分）`, me),
        ...others.map((s) => t.choice(staffShort(s.id), s.id)),
      ]);
    },
    async pick(t, v) {
      if (!staffById(v)) return t.ask();
      t.data.staffId = v;
      // 担当者は posts.staff_id にも反映（一覧・権限と食い違わないように）。入力者（input_*）は変えない
      t.save({ data: t.data, staff_id: v });
      return t.goto('c.request');
    },
  },

  'c.request': textStep({
    question: () => COMMON.request.text,
    optional: true,
    save: (t, s) => { t.data.request = s; },
    next: (t) => nextQuestion(t),
  }),

  'c.extra': textStep({
    question: (t) => currentExtra(t).text,
    optional: (t) => !!currentExtra(t).optional,
    save: (t, s) => { t.data.answers[currentExtra(t).id] = s; },
    next: (t) => {
      t.session.ctx.extra = (t.session.ctx.extra ?? 0) + 1;
      return nextQuestion(t);
    },
  }),

  'c.judgment': textStep({
    question: () => COMMON.judgment.text,
    optional: false,
    save: (t, s) => { t.data.answers.judgment = s; },
    next: () => 'c.concerns',
  }),

  'c.concerns': {
    ask(t) {
      const sel = t.data.concerns ?? [];
      t.q(`どんな悩みの方に役立つ事例ですか？（複数可）${sel.length ? `\n選択中：${sel.map((c) => concerns.find((x) => x.id === c)?.short).join('・')}` : ''}`, [
        ...concerns.map((c) => t.choice(`${sel.includes(c.id) ? '✓ ' : ''}${c.short}`, `c:${c.id}`)),
        t.choice(sel.length ? 'これで進む' : '当てはまらない', 'next'),
      ]);
    },
    async pick(t, v) {
      const sel = t.data.concerns ?? [];
      if (v.startsWith('c:')) {
        const id = v.slice(2);
        if (!concerns.some((c) => c.id === id)) return t.ask();
        t.data.concerns = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
        t.saveData();
        return t.refresh();
      }
      if (v === 'next') {
        t.data.concerns = sel;
        t.saveData();
        return t.goto('c.price');
      }
      return t.ask();
    },
  },

  'c.price': {
    ask(t) {
      if (!t.data.price) {
        const p = proposeMenu(t.data.treatments, t.data.hairstyle);
        t.data.price = { menu: p.menu, price: p.price, minutes: p.minutes, unknown: p.unknown, decision: null };
        t.saveData();
      }
      const p = t.data.price;
      if (!p.price) {
        t.q('確認済みのメニューから金額を出せませんでした。金額を入れるか、載せないを選んでください。', [t.choice('金額を入力', 'editPrice'), t.choice('載せない', 'hide')]);
        return;
      }
      const lines = [
        '料金と時間の目安を確認してください（税込）。',
        `メニュー：${p.menu.join('、')}`,
        `料金：${yen(p.price)}`,
        `時間：${p.minutes ? `約${p.minutes}分` : '未定'}`,
      ];
      if (p.unknown) lines.push('※「その他」は含めていません。');
      if (p.edited) lines.push('※担当が修正した値です。');
      t.q(lines.join('\n'), [t.choice('この内容で載せる', 'approve'), t.choice('金額を直す', 'editPrice'), t.choice('時間を直す', 'editMin'), t.choice('載せない', 'hide')]);
    },
    async pick(t, v) {
      const decide = async (decision) => {
        t.data.price.decision = decision;
        t.saveData();
        if (!t.session.ctx.afterPrice) return t.goto('c.generate');
        // 確認画面からの修正: 文章はそのまま、料金だけ変えた新しい版
        reviseCase(t, t.post.draft);
        t.say(textMsg(`版${t.post.revision}に更新しました。最新の版を確認してください。`));
        t.session.ctx = { history: [] };
        return t.goto('c.confirm', { history: false });
      };
      if (v === 'approve' && t.data.price.price) return decide('approved');
      if (v === 'hide') return decide('hidden');
      if (v === 'editPrice') return t.goto('c.priceInput');
      if (v === 'editMin') return t.goto('c.minInput');
      return t.ask();
    },
  },

  'c.priceInput': {
    ask(t) {
      t.q('税込の金額を数字で送ってください。\n（長さで変わるなら「〜」を付けて。例：14850〜）', [], ['back']);
    },
    async text(t, s) {
      const m = /([\d,，]+)\s*(円)?\s*([〜~～])?/.exec(s.normalize('NFKC'));
      const n = m ? Number(m[1].replace(/[,，]/g, '')) : NaN;
      if (!(n >= 500 && n <= 200000)) {
        t.say(textMsg('数字を読み取れませんでした。例：14850〜'));
        return t.ask();
      }
      t.data.price = { ...t.data.price, price: { price: n, from: !!m[3] }, edited: true, menu: t.data.price.menu?.length ? t.data.price.menu : [] };
      t.saveData();
      t.session.ctx.history.pop();
      t.session.step = 'c.price';
      return t.refresh();
    },
  },

  'c.minInput': {
    ask(t) {
      t.q('時間の目安（分）を数字で送ってください。例：150', [], ['back']);
    },
    async text(t, s) {
      const n = Number((/(\d+)/.exec(s.normalize('NFKC')) ?? [])[1]);
      if (!(n >= 10 && n <= 600)) {
        t.say(textMsg('数字を読み取れませんでした。例：150'));
        return t.ask();
      }
      t.data.price = { ...t.data.price, minutes: n, edited: true };
      t.saveData();
      t.session.ctx.history.pop();
      t.session.step = 'c.price';
      return t.refresh();
    },
  },

  'c.generate': {
    noHistory: true,
    async ask(t) {
      return generateCase(t);
    },
    async pick(t, v) {
      if (v === 'retry') return t.refresh();
      return t.ask();
    },
  },

  /** 確認画面（ボタンは cmd: 投稿ID＋版で判定） */
  'c.confirm': {
    noHistory: true,
    ask(t) {
      return sendPreview(t, t.post);
    },
  },

  /** 一部修正: 直す欄を選ぶ */
  'c.editField': {
    ask(t) {
      const fields = [['title', 'タイトル'], ['lead', '要約'], ['request', 'ご希望'], ['judgment', '担当の判断'], ['finish', '仕上がり'], ['care', 'お手入れ']];
      t.q('どこを直しますか？', [...fields.map(([k, l]) => t.choice(l, k)), t.choice('料金・時間', 'price')], ['back', 'later']);
    },
    async pick(t, v) {
      if (v === 'price') {
        t.session.ctx.afterPrice = true;
        return t.goto('c.price');
      }
      if (!['title', 'lead', 'request', 'judgment', 'finish', 'care'].includes(v)) return t.ask();
      t.session.ctx.field = v;
      return t.goto('c.editInput');
    },
  },

  'c.editInput': {
    ask(t) {
      const f = t.session.ctx.field;
      const cur = t.post.draft?.[f];
      t.q(`新しい文章を送ってください。${cur ? `\nいま：${cur}` : ''}`, [], ['back']);
    },
    async text(t, s) {
      const f = t.session.ctx.field;
      const v = cleanText(s, f === 'title' ? 60 : 600);
      if (!v && ['title', 'lead', 'judgment'].includes(f)) {
        t.say(textMsg('空にはできません。'));
        return t.ask();
      }
      const draft = { ...t.post.draft, [f]: v || undefined };
      reviseCase(t, draft);
      t.say(textMsg(`版${t.post.revision}に更新しました。最新の版を確認してください。`));
      t.session.ctx.history = [];
      return t.goto('c.confirm', { history: false });
    },
  },
};

// ───────────────────────── 共通の部品

/** 自由入力の質問（スキップ可否つき） */
function textStep({ question, optional, save, next }) {
  const isOptional = (t) => (typeof optional === 'function' ? optional(t) : optional);
  return {
    ask(t) {
      t.q(question(t), isOptional(t) ? [t.choice('スキップ', 'skip')] : []);
    },
    async text(t, s) {
      const v = cleanText(s);
      if (!v) return t.ask();
      save(t, v);
      t.saveData();
      return t.goto(next(t));
    },
    async pick(t, v) {
      if (v === 'skip' && isOptional(t)) return t.goto(next(t));
      return t.ask();
    },
  };
}

function currentExtra(t) {
  const qs = extraQuestions({ treatments: t.data.treatments, request: t.data.request });
  return qs[t.session.ctx.extra ?? 0];
}

/** 次の質問（追加質問 → 工夫の質問は十分なら省く → 悩み）。既に答えのある質問は飛ばす */
function nextQuestion(t) {
  const qs = extraQuestions({ treatments: t.data.treatments, request: t.data.request });
  let i = t.session.ctx.extra ?? 0;
  while (i < qs.length && t.data.answers[qs[i].id]) i++;
  t.session.ctx.extra = i;
  if (i < qs.length) return 'c.extra';
  if (!t.data.answers.judgment && !judgmentIsEnough(t.data.answers)) return 'c.judgment';
  return 'c.concerns';
}

/** 許可が未確認: 写真を受け付ける前に止めて下書き保存 */
function stopForConsent(t, step, reason) {
  t.save({ resume: { flow: 'case', step, ctx: { history: [] } } });
  audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'consent.stop', postId: t.post.id, detail: { step } });
  t.end();
  t.say(textMsg(`${reason}\n下書きに保存しました。確認できたら「下書き・修正」から続きをどうぞ。`, [
    { label: '下書き・修正', data: 'a=menu&v=drafts' }, { label: '事例を投稿', data: 'a=menu&v=case' },
  ]));
}

/** 許可の記録（非公開。目的・確認者・日時） */
function recordConsent(t) {
  const c = t.data.consent;
  const id = 'C' + randomBytes(5).toString('hex');
  t.e.db.prepare(
    `INSERT INTO consents (id, post_id, scope, minor, guardian, purpose, confirmer_staff_id, confirmer_user_id, confirmed_at) VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(id, t.post.id, c.scope, c.minor ? 1 : 0, c.guardian ?? 'n/a', 'TRUNK 公式サイト（施術事例）への写真・文章の掲載', t.staff.staffId, t.userId, now());
  c.recordId = id;
  t.saveData();
  t.say(textMsg(`許可の内容を記録しました（${SCOPE_LABEL[c.scope]}${c.minor ? '・保護者確認済み' : ''}／確認：${staffShort(t.staff.staffId)}）。この記録は公開されません。`));
}

/** 写真の受付（仕上がり／施術前） */
function photoStep(role) {
  const key = role === 'after' ? 'afterOrder' : 'beforeIds';
  const name = role === 'after' ? '仕上がり' : '施術前';
  return {
    ask(t) {
      const n = (t.data[key] ?? []).length;
      const scope = t.data.consent?.scope;
      const hint = scope === 'face-hidden' ? '\n顔はこのあと隠し方を選べます。' : scope === 'back-only' ? '\n後ろ姿の写真だけを送ってください。' : '';
      const intro = role === 'after'
        ? `仕上がりの写真を送ってください。正面・横・後ろなど、${MAX_PHOTOS}枚まで送れます。${hint}`
        : `次は施術前の写真です。仕上がりと比べたい写真を送ってください。${hint}`;
      t.q(n ? `${name} ${n}枚を受け取っています。続けて送るか「写真はこれで完了」を押してください。` : intro, photoChips(t, n, role));
    },
    async image(t, content) {
      const scope = t.data.consent?.scope;
      if (!scope || scope === 'unconfirmed' || t.e.posts.consent(t.post.id) == null) {
        t.say(textMsg('許可の記録がないため、写真は受け付けません。'));
        return;
      }
      const list = t.data[key] ?? [];
      if (list.length >= MAX_PHOTOS) {
        t.say(textMsg(`写真は${MAX_PHOTOS}枚までです。`));
        return;
      }
      let r;
      try {
        r = await t.e.images.accept(content.buf, t.post.id);
      } catch (e) {
        if (!(e instanceof ImageError)) throw e;
        t.say(textMsg(`この写真は受け付けられませんでした。${e.message}`));
        return t.ask();
      }
      t.e.db.prepare(
        `INSERT INTO images (id, post_id, role, ord, original_path, clean_path, format, width, height, sha256, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(r.id, t.post.id, role, list.length, r.original, r.clean, r.format, r.width, r.height, r.sha256, now());
      t.data[key] = [...list, r.id];
      syncPair(t.data);
      if (t.data.hide) {
        // 後から追加した写真にも同じ加工を作り、改めて確認してもらう
        const out = await t.e.images.hide(r.clean, t.data.hide.preset);
        t.e.db.prepare('UPDATE images SET hidden_path = ? WHERE id = ?').run(out.path, r.id);
        (t.data.hide.generated ??= {})[r.id] = out;
      }
      t.saveData();
      const n = t.data[key].length;
      t.q(`${name} ${n}枚目を受け取りました（位置情報などの記録は消してあります）。続けて送るか「写真はこれで完了」を押してください。`, photoChips(t, n, role));
    },
    async pick(t, v) {
      const list = t.data[key] ?? [];
      if (v === 'undo' && list.length) {
        removeImage(t, list[list.length - 1]);
        t.say(textMsg('直前の1枚を取り消しました。'));
        return t.ask();
      }
      if (v === 'skip' && role === 'before') {
        t.data.mode = 'after';
        clearBefore(t);
        t.saveData();
        return t.goto(nextAfterPhotos(t));
      }
      if (v !== 'done' || !list.length) return t.ask();
      if (role === 'after') return list.length > 1 ? t.goto('c.afterReview') : afterPhotosDone(t);
      if (list.length > 1) return t.goto('c.beforePick');
      t.data.pair = { beforeId: list[0], afterId: null, confirmed: null, sameAngle: null };
      t.saveData();
      return t.goto(nextAfterPhotos(t));
    },
  };
}

function photoChips(t, n, role) {
  return [
    { type: 'cameraRoll', label: '写真を選ぶ' },
    { type: 'camera', label: 'カメラ' },
    ...(n ? [t.choice('写真はこれで完了', 'done'), t.choice('直前の1枚を取り消す', 'undo')] : []),
    ...(role === 'before' ? [t.choice('施術前は載せない', 'skip')] : []),
  ];
}

function afterPhotosDone(t) {
  if (t.data.mode === 'both') return t.goto('c.before');
  return t.goto(nextAfterPhotos(t));
}

/** 写真がそろったあと: 加工の確認 → 前後の確認 → 担当 */
function nextAfterPhotos(t) {
  const scope = t.data.consent.scope;
  if (scope === 'face-hidden' && !hideApprovalValid(t.data)) return 'c.hide';
  if (scope === 'back-only' && !backCheckValid(t.data)) return 'c.backcheck';
  if (t.data.pair?.beforeId && t.data.pair.confirmed == null) return 'c.pair';
  return 'c.staff';
}

function removeImage(t, id) {
  t.e.db.prepare(`UPDATE images SET status = 'removed' WHERE id = ? AND post_id = ?`).run(id, t.post.id);
  t.data.afterOrder = (t.data.afterOrder ?? []).filter((x) => x !== id);
  t.data.beforeIds = (t.data.beforeIds ?? []).filter((x) => x !== id);
  syncPair(t.data);
  t.saveData();
}

/** 「仕上がりだけ」にしたら施術前の写真とペアの確認を外す */
function clearBefore(t) {
  for (const id of t.data.beforeIds ?? []) t.e.db.prepare(`UPDATE images SET status = 'removed' WHERE id = ? AND post_id = ?`).run(id, t.post.id);
  t.data.beforeIds = [];
  t.data.pair = null;
}

/**
 * 事例の新しい版（公開する画像のファイルとハッシュを版に固定してから控えを作る）
 * @param {import('../engine.mjs').Turn} t
 */
export function reviseCase(t, draft) {
  t.data.pins = computePins(t.data, (id) => t.e.db.prepare('SELECT * FROM images WHERE id = ?').get(id));
  t.e.posts.newRevision(t.post, draft, t.userId);
}

/** 写真の一覧（横に並ぶカード） */
function photoCarousel(t, ids, caption, variant = 'clean') {
  return flex('写真の確認', {
    type: 'carousel',
    contents: ids.slice(0, 10).map((id, i) => ({
      type: 'bubble', size: 'nano',
      hero: img(t.e.mediaUrl(id, variant)),
      body: box('vertical', [tx(caption(i), { size: 'xs', align: 'center', color: '#232521' })], { paddingAll: '6px' }),
    })),
  });
}

/** 下書きを作る（AI 失敗時も入力は保持） */
export async function generateCase(t) {
  const d = t.data;
  const staff = staffById(d.staffId);
  try {
    const draft = await t.e.ai.writeCase({
      treatments: d.treatments.map(treatmentLabel),
      hairstyle: hairstyleLabel(d.hairstyle),
      request: d.request,
      answers: d.answers,
      staffName: staff?.name ?? '',
    });
    if (!draft.judgment) throw new Error('判断の材料がありません');
    reviseCase(t, draft);
    t.session.ctx.history = [];
    t.session.step = 'c.confirm';
    t.say(textMsg(`下書きができました（版${t.post.revision}）。スマホで見た目を確認してください。`));
    return sendPreview(t, t.post);
  } catch (e) {
    audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'ai.failed', postId: t.post.id, detail: { message: String(e?.message ?? e).slice(0, 200) } });
    t.q('下書きの作成に失敗しました。入力した内容はすべて保存されています。', [t.choice('もう一度作る', 'retry')], ['later', 'cancel']);
  }
}
