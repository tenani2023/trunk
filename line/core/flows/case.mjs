/**
 * 施術事例の投稿（指示書 R3-B「施術事例」1〜5、R3-F1 §2 で手数を減らした版）。
 *
 * 施術（複数）→ 髪型 → 許可の範囲と年齢（「顔出し可（18歳以上）」などで1回に。18歳未満は範囲と保護者を別に聞く。
 * 未確認はここで止める）→ 仕上がり写真（複数。送り終えたら「完了（仕上がりだけ）」か「施術前の写真も送る」）→
 * 2枚以上なら表紙と切り取りの確認（表紙は1枚目を仮採用・変更は任意、2枚目以降は 上寄せ／中央／下寄せ）→
 * 施術前（別の段階）→ 顔を隠す加工の確認 → 前後の組み合わせを本人が確認 → ご希望 → 追加質問1〜3 →
 * （足りなければ工夫）→ 掲載前の確認（料金・時間の承認・担当・悩みを1画面で。担当は送った本人が初期値、
 * 悩みは入力した文に出てきたものが初期値）→ 下書き → プレビュー（掲載する／一部修正／担当を変える／保存）
 *
 * 削らないもの: 掲載の許可（と18歳未満の保護者確認）、写真の確認（顔を隠す加工・後ろ姿・前後の同一性・切り取り）、
 * 料金の確認（明示の「この内容で進む」）、最新版の明示の承認（確認画面の「掲載する」は版つき）。
 *
 * 質問の処理（ask/pick/text/image）は同期。画像の取得・検査・加工は prepareImage / preparePick（トランザクションの外）、
 * AI の下書きは後続処理（caseTasks）で行う。
 */
import { createHash, randomBytes } from 'node:crypto';
import { text as textMsg, flex, box, t as tx, img, btn, sep } from '../msg.mjs';
import { treatments, hairstyles, concerns, staff as staffList, treatmentLabel, hairstyleLabel, proposeMenu, yen, staffShort, staffById } from '../../site-data.mjs';
import { ImageError, HIDE_PRESETS } from '../images.mjs';
import { COMMON, extraQuestions, judgmentIsEnough, suggestConcerns } from '../questions.mjs';
import { cleanText } from '../markdown.mjs';
import { audit, now } from '../../db.mjs';
import { sendPreview } from './manage.mjs';
import { imageSetKey, syncPair, backCheckValid, hideApprovalValid, computePins, focusCheckValid, FOCUS, FOCUS_LABEL } from '../case-images.mjs';

const MAX_PHOTOS = 6;
const SCOPE_LABEL = { face: '顔出し可', 'face-hidden': '顔を隠す', 'back-only': '後ろ姿のみ', unconfirmed: '未確認' };
/** 18歳以上の方の許可（年齢の確認を同じボタンに含める） */
const ADULT_SCOPE = { face: '顔出し可（18歳以上）', 'face-hidden': '顔を隠して掲載（18歳以上）', 'back-only': '後ろ姿のみ（18歳以上）' };
/** 縦型の確認画面の補足（ボタンの下に小さく出す） */
const SCOPE_NOTE = { face: '顔が写った写真を、そのまま掲載', 'face-hidden': '目元などを隠す加工をして、確認してから掲載', 'back-only': '顔が写っていない写真だけを掲載' };
const MINOR_LABEL = '18歳未満のお客様（保護者の確認へ）';
const AGE_UNKNOWN_LABEL = '年齢がわからない（確認してから）';
const UNCONFIRMED_LABEL = '許可を確認できていない';
export { SCOPE_LABEL, ADULT_SCOPE, MINOR_LABEL, AGE_UNKNOWN_LABEL, UNCONFIRMED_LABEL };

/**
 * 縦型の確認画面（Flex のボタンを縦に並べる。すべての選択肢が最初から見える）。
 * ボタンは質問番号つきの postback（クイックリプライの選択肢と同じ形）。戻る／あとで／中止はクイックリプライに残す。
 * @param {any} t
 * @param {string} title
 * @param {({group: string} | {label: string, v: string, note?: string})[]} items
 */
function consentSheet(t, title, items) {
  const contents = [tx(title, { weight: 'bold', size: 'sm', color: '#232521' })];
  for (const it of items) {
    if ('group' in it) {
      contents.push(sep({ margin: 'md' }), tx(it.group, { size: 'xxs', color: '#8a8d84', margin: 'md' }));
      continue;
    }
    const c = t.choice(it.label, it.v);
    contents.push(box('vertical', [
      btn(it.label, c.data, { style: 'secondary' }),
      ...(it.note ? [tx(it.note, { size: 'xxs', color: '#5b5e57', margin: 'xs', align: 'center' })] : []),
    ], { margin: 'sm' }));
  }
  return flex(`${title}（${items.filter((i) => 'v' in i).map((i) => i.label).join('／')}）`, {
    type: 'bubble', size: 'mega',
    body: box('vertical', contents, { paddingAll: '12px', spacing: 'xs' }),
  }, t.nav());
}

/** 選んだ施術の表示（「カット＋カラー」） */
const trLabel = (ids) => ids.map(treatmentLabel).join('＋');
const concernShort = (id) => concerns.find((c) => c.id === id)?.short ?? id;

/** イベントIDから画像IDを決める（落ちてやり直しても同じ ID・同じファイルになる） */
export const imageIdFor = (eventId) => 'I' + createHash('sha256').update(String(eventId ?? randomBytes(8).toString('hex'))).digest('hex').slice(0, 12);

/** 履歴の中の step まで戻って、その質問を出し直す */
function backTo(t, step) {
  const h = t.session.ctx.history ?? [];
  const i = h.lastIndexOf(step);
  if (i >= 0) t.session.ctx.history = h.slice(0, i);
  t.session.step = step;
  return t.refresh();
}

/** @type {Record<string, any>} */
export const caseSteps = {
  'c.treat': {
    ask(t) {
      const sel = t.data.treatments;
      // 最初だけ説明。選ぶたびには、選択の結果だけを短く出す
      const head = sel.length
        ? `選択中：${trLabel(sel)}${sel.length > 1 ? `（主：${treatmentLabel(sel[0])}）` : ''}`
        : '施術を選んでください（複数可）。押すたびに選択が切り替わります。';
      const go = `${trLabel(sel)}で進む`;
      t.q(head, [
        ...treatments.map((x) => t.choice(`${sel.includes(x.id) ? '✓ ' : ''}${x.label}`, `t:${x.id}`)),
        ...(sel.length ? [t.choice(go.length <= 20 ? go : `${sel.length}つの施術で進む`, 'next', go)] : []),
        ...(sel.length > 1 ? [t.choice('主な施術を変える', 'primary')] : []),
      ]);
    },
    pick(t, v) {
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
    pick(t, v) {
      const sel = t.data.treatments;
      if (!sel.includes(v)) return t.ask();
      t.data.treatments = [v, ...sel.filter((x) => x !== v)];
      t.saveData();
      return backTo(t, 'c.treat');
    },
  },

  'c.style': {
    ask(t) {
      t.q('髪型（長さ）はどれに近いですか？', hairstyles.map((h) => t.choice(h.label, h.id)));
    },
    pick(t, v) {
      if (!hairstyles.some((h) => h.id === v)) return t.ask();
      t.data.hairstyle = v;
      t.saveData();
      return t.goto('c.consent');
    },
  },

  /**
   * 許可と年齢の確認（R4-B: 縦型の確認画面）。すべての選択肢を最初から縦に並べる（横に隠れるクイックリプライにしない）。
   * 18歳以上の3つは1タップで許可と年齢の確認を兼ねる。18歳未満は範囲と保護者の確認へ。
   * 年齢がわからない・許可を確認できていない は、写真の前で止めて下書きに保存（同意として記録しない）。
   */
  'c.consent': {
    ask(t) {
      t.say(textMsg('撮影とWeb掲載の許可はどこまで確認できていますか？\n下の一覧から1つ選んでください（年齢の確認も兼ねます）。'));
      t.say(consentSheet(t, '許可と年齢の確認', [
        { group: '18歳以上のお客様' },
        ...Object.entries(ADULT_SCOPE).map(([k, l]) => ({ label: l, v: k, note: SCOPE_NOTE[k] })),
        { group: '確認が必要なとき' },
        { label: MINOR_LABEL, v: 'minor', note: '掲載の範囲と、保護者の方の許可を確認します' },
        { label: AGE_UNKNOWN_LABEL, v: 'ageUnknown', note: '確認できるまで写真の前で止めて、下書きに保存します' },
        { label: UNCONFIRMED_LABEL, v: 'unconfirmed', note: '写真の前で止めて、下書きに保存します' },
      ]));
    },
    pick(t, v) {
      if (v === 'unconfirmed') {
        t.data.consent = { scope: 'unconfirmed' };
        t.saveData();
        return stopForConsent(t, 'c.consent', 'お客様の許可が確認できるまで、写真は受け付けません。');
      }
      if (v === 'ageUnknown') {
        // 年齢がわからない = 18歳以上と確認できていない。未確認と同じく写真の前で止める（同意として記録しない）
        t.data.consent = { scope: 'unconfirmed', ageUnknown: true };
        t.saveData();
        return stopForConsent(t, 'c.consent', 'お客様の年齢（18歳以上か）が確認できるまで、写真は受け付けません。18歳未満なら保護者の方の許可も必要です。');
      }
      if (v === 'minor') return t.goto('c.minorScope');
      if (!ADULT_SCOPE[v]) return t.ask();
      // 「18歳以上」をボタンで明示して選んだ = 年齢の確認も済み
      t.data.consent = { scope: v, minor: false, guardian: 'n/a', adultConfirmed: true };
      recordConsent(t);
      return t.goto('c.after');
    },
  },

  'c.minorScope': {
    ask(t) {
      t.say(textMsg('18歳未満のお客様です。掲載の許可はどこまで確認できていますか？\n（このあと保護者の方の許可を確認します）'));
      t.say(consentSheet(t, '18歳未満のお客様の許可', [
        { label: '顔出し可', v: 'face', note: SCOPE_NOTE.face },
        { label: '顔を隠して掲載', v: 'face-hidden', note: SCOPE_NOTE['face-hidden'] },
        { label: '後ろ姿のみ', v: 'back-only', note: SCOPE_NOTE['back-only'] },
        { label: UNCONFIRMED_LABEL, v: 'unconfirmed', note: '写真の前で止めて、下書きに保存します' },
      ]));
    },
    pick(t, v) {
      if (!(v in SCOPE_LABEL)) return t.ask();
      if (v === 'unconfirmed') {
        t.data.consent = { scope: 'unconfirmed', minor: true };
        t.saveData();
        return stopForConsent(t, 'c.consent', 'お客様の許可が確認できるまで、写真は受け付けません。');
      }
      t.data.consent = { scope: v, minor: true };
      t.saveData();
      return t.goto('c.guardian');
    },
  },

  /** R3 の下書きの再開用（新しい流れでは c.consent に含めた） */
  'c.minor': {
    ask(t) {
      t.q('お客様は18歳未満ですか？', [t.choice('いいえ', 'no'), t.choice('はい（未成年）', 'yes')]);
    },
    pick(t, v) {
      if (v === 'yes') {
        t.data.consent.minor = true;
        t.saveData();
        return t.goto('c.guardian');
      }
      t.data.consent.minor = false;
      t.data.consent.guardian = 'n/a';
      recordConsent(t);
      return t.goto('c.after');
    },
  },

  'c.guardian': {
    ask(t) {
      t.q('保護者の方の許可も確認できましたか？', [t.choice('確認できた', 'yes'), t.choice('まだ', 'no')]);
    },
    pick(t, v) {
      if (v !== 'yes') {
        t.data.consent.guardian = 'unconfirmed';
        t.saveData();
        return stopForConsent(t, 'c.guardian', '保護者の方の許可が確認できるまで、写真は受け付けません。');
      }
      t.data.consent.guardian = 'confirmed';
      recordConsent(t);
      return t.goto('c.after');
    },
  },

  /** R3 の下書きの再開用（新しい流れでは写真の完了ボタンで選ぶ） */
  'c.mode': {
    ask(t) {
      t.q('載せる写真は？', [t.choice('仕上がりだけ', 'after'), t.choice('施術前と仕上がり', 'both')]);
    },
    pick(t, v) {
      if (!['after', 'both'].includes(v)) return t.ask();
      t.data.mode = v;
      if (v === 'after') clearBefore(t);
      t.saveData();
      return t.goto('c.after');
    },
  },

  'c.after': photoStep('after'),

  /** 表紙と切り取りの確認（2枚以上のとき）。表紙は1枚目を仮採用。2枚目以降はサイトの枠で切った見え方を出す */
  'c.afterReview': {
    ask(t) {
      const ids = t.data.afterOrder;
      t.say(photoCarousel(t, ids, (i, id) => (i === 0 ? '表紙' : `${i + 1}枚目・${FOCUS_LABEL[t.data.focus?.[id] ?? 'center']}`), 'clean', true));
      t.q(`仕上がり ${ids.length}枚。1枚目を表紙にしています（変えるのは任意）。\n2枚目以降は、サイトでこの切り取りになります。髪が見えているか確認してください。`, [
        t.choice('表紙・切り取りOK', 'ok'), t.choice('切り取りを直す', 'focus'), t.choice('表紙を変える', 'cover'), t.choice('並べ替え', 'reorder'), t.choice('1枚撮り直す', 'retake'),
      ]);
    },
    pick(t, v) {
      const ids = t.data.afterOrder;
      if (v === 'ok') {
        // 確認は、いまの写真の並びに結びつける（並び・写真が変わったら確認し直し）
        t.data.focusChecked = { key: ids.join(','), at: now() };
        t.saveData();
        return t.goto(nextAfterPhotos(t));
      }
      if (v === 'focus') {
        if (ids.length === 2) {
          t.session.ctx.focusTarget = ids[1];
          return t.goto('c.focusSet');
        }
        return t.goto('c.focusPick');
      }
      if (v === 'cover') return t.goto('c.cover');
      if (v === 'reorder') {
        t.session.ctx.order = [];
        return t.goto('c.reorder');
      }
      if (v === 'retake') return t.goto('c.retake');
      return t.ask();
    },
  },

  'c.focusPick': {
    ask(t) {
      t.q('切り取りを直す写真を選んでください。', t.data.afterOrder.slice(1).map((_, i) => t.choice(`${i + 2}枚目`, String(i + 1))), ['back']);
    },
    pick(t, v) {
      const id = t.data.afterOrder[Number(v)];
      if (!id || Number(v) < 1) return t.ask();
      t.session.ctx.focusTarget = id;
      return t.goto('c.focusSet');
    },
  },

  'c.focusSet': {
    ask(t) {
      const id = t.session.ctx.focusTarget;
      const n = t.data.afterOrder.indexOf(id) + 1;
      // 3つの切り取りを並べて見せる
      t.say(flex('切り取りの候補', {
        type: 'carousel',
        contents: Object.keys(FOCUS).map((k) => ({
          type: 'bubble', size: 'nano',
          hero: img(t.e.mediaUrl(id, 'clean', undefined, { focus: FOCUS[k] })),
          body: box('vertical', [tx(FOCUS_LABEL[k], { size: 'xs', align: 'center', color: '#232521' })], { paddingAll: '6px' }),
        })),
      }));
      t.q(`${n}枚目は、どの位置で切り取りますか？（髪がいちばん見える位置に）`, Object.keys(FOCUS).map((k) => t.choice(FOCUS_LABEL[k], k)), ['back']);
    },
    pick(t, v) {
      const id = t.session.ctx.focusTarget;
      if (!FOCUS[v] || !t.data.afterOrder.includes(id)) return t.ask();
      t.data.focus = { ...(t.data.focus ?? {}), [id]: v };
      t.saveData();
      return backTo(t, 'c.afterReview');
    },
  },

  'c.cover': {
    ask(t) {
      t.q('表紙にする写真の番号を選んでください。', t.data.afterOrder.map((_, i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    pick(t, v) {
      const ids = t.data.afterOrder;
      const i = Number(v);
      if (!(i >= 0 && i < ids.length)) return t.ask();
      t.data.afterOrder = [ids[i], ...ids.filter((_, k) => k !== i)];
      syncPair(t.data);
      t.saveData();
      return backTo(t, 'c.afterReview');
    },
  },

  'c.reorder': {
    ask(t) {
      const ids = t.data.afterOrder;
      const chosen = t.session.ctx.order ?? [];
      const rest = ids.map((_, i) => i).filter((i) => !chosen.includes(i));
      t.q(`先頭にしたい順に番号を押してください。${chosen.length ? `\nいま：${chosen.map((i) => `${i + 1}`).join('→')}` : ''}`, rest.map((i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    pick(t, v) {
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
        return backTo(t, 'c.afterReview');
      }
      return t.refresh();
    },
  },

  'c.retake': {
    ask(t) {
      t.q('撮り直す写真の番号を選んでください。', t.data.afterOrder.map((_, i) => t.choice(`${i + 1}枚目`, String(i))), ['back']);
    },
    pick(t, v) {
      const ids = t.data.afterOrder;
      const i = Number(v);
      if (!(i >= 0 && i < ids.length)) return t.ask();
      removeImage(t, ids[i]);
      t.say(textMsg(`${i + 1}枚目を外しました。`));
      t.session.ctx.history = t.session.ctx.history.filter((s) => s !== 'c.afterReview');
      return backTo(t, 'c.after');
    },
  },

  'c.before': photoStep('before'),

  'c.beforePick': {
    ask(t) {
      const ids = t.data.beforeIds;
      t.say(photoCarousel(t, ids, (i) => `施術前${i + 1}`));
      t.q('仕上がりの表紙と比べる施術前の写真を、1枚選んでください。', ids.map((_, i) => t.choice(`施術前${i + 1}`, String(i))));
    },
    pick(t, v) {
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
    /** 加工（トランザクションの外。ファイルは毎回新しい名前で作るので、やり直しても上書きしない） */
    async preparePick(ctx, v) {
      if (!HIDE_PRESETS[v] || !ctx.post) return null;
      const generated = {};
      for (const im of ctx.e.posts.images(ctx.post.id)) generated[im.id] = await ctx.e.images.hide(im.clean_path, v);
      return { preset: v, generated };
    },
    pick(t, v, prep) {
      if (!HIDE_PRESETS[v]) return t.ask();
      if (!prep || prep.preset !== v) {
        t.say(textMsg('加工できませんでした。もう一度選んでください。'));
        return t.ask();
      }
      for (const [id, out] of Object.entries(prep.generated)) t.e.db.prepare('UPDATE images SET hidden_path = ? WHERE id = ?').run(out.path, id);
      t.data.hide = { preset: v, generated: prep.generated, approved: null };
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
    pick(t, v) {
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
    pick(t, v) {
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
    pick(t, v) {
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
      return t.goto(nextAfterPhotos(t));
    },
  },

  'c.angle': {
    ask(t) {
      t.q('同じ角度で撮っていますか？（同じ角度なら、重ねて比べる表示も使えます）', [t.choice('同じ角度', 'same'), t.choice('角度が違う', 'diff')]);
    },
    pick(t, v) {
      t.data.pair.sameAngle = v === 'same';
      t.saveData();
      return t.goto(nextAfterPhotos(t));
    },
  },

  /** R3 の下書きの再開用（新しい流れでは担当は本人が初期値。掲載前の確認・確認画面で変える） */
  'c.staff': {
    ask(t) {
      const me = t.staff.staffId;
      t.q(`担当（ページに載る名前）は、${staffShort(me)}さんでよいですか？`, [
        t.choice(`${staffShort(me)}（自分）`, me),
        ...staffList.filter((s) => s.id !== me).map((s) => t.choice(staffShort(s.id), s.id)),
      ]);
    },
    pick(t, v) {
      if (!staffById(v)) return t.ask();
      t.data.staffId = v;
      t.save({ data: t.data, staff_id: v });
      return t.goto('c.request');
    },
  },

  /** 担当を変える（掲載前の確認から、または確認画面の「担当を変える」から） */
  'c.staffPick': {
    ask(t) {
      t.q('担当（ページに載る名前）を選んでください。', staffList.map((s) => t.choice(`${staffShort(s.id)}${s.id === t.staff.staffId ? '（自分）' : ''}`, s.id)), ['back']);
    },
    pick(t, v) {
      if (!staffById(v)) return t.ask();
      t.data.staffId = v;
      // 担当者は posts.staff_id にも反映（一覧・権限と食い違わないように）。入力者（input_*）は変えない
      t.save({ data: t.data, staff_id: v });
      if ((t.session.ctx.history ?? []).includes('c.review')) return backTo(t, 'c.review');
      // 確認画面から: 新しい版にして確認し直す
      reviseCase(t, t.post.draft);
      t.say(textMsg(`担当を${staffShort(v)}さんにしました（版${t.post.revision}）。最新の版を確認してください。`));
      t.session.ctx = { history: [] };
      return t.goto('c.confirm', { history: false });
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
    next: () => 'c.review',
  }),

  /** R3 の下書きの再開用（新しい流れでは c.review に含めた） */
  'c.concerns': {
    ask(t) {
      t.q('悩みは、このあとの「掲載前の確認」で選べます。', [t.choice('進む', 'next')]);
    },
    pick(t) {
      return t.goto('c.review');
    },
  },

  /**
   * 掲載前の確認（料金・時間の承認、担当、悩み を1つの画面で）。
   * 悩みのボタンは押すたびに切り替わり、そのときは結果だけを短く出す（同じ長文を繰り返さない）。
   */
  'c.review': {
    ask(t) {
      const d = t.data;
      let changed = false;
      if (!d.price) {
        const p = proposeMenu(d.treatments, d.hairstyle);
        d.price = { menu: p.menu, price: p.price, minutes: p.minutes, unknown: p.unknown, decision: null };
        changed = true;
      }
      if (!d.concernsInit) {
        // 入力した文（ご希望・答え）に出てきた悩みを初期値に
        const sug = suggestConcerns([d.request, ...Object.values(d.answers ?? {})]);
        d.concernsSuggested = sug;
        d.concerns = [...new Set([...(d.concerns ?? []), ...sug])];
        d.concernsInit = true;
        changed = true;
      }
      if (changed) t.saveData();
      const p = d.price;
      const sel = d.concerns ?? [];
      const selText = sel.length ? sel.map(concernShort).join('・') : 'なし';
      const brief = t.session.ctx.reviewBrief;
      t.session.ctx.reviewBrief = false;
      let head;
      if (brief) head = `悩み：${selText}`;
      else {
        const staff = staffById(d.staffId);
        const lines = ['掲載前の確認（料金・担当・悩みをまとめて確認します）'];
        if (p.price) {
          lines.push(`料金：${yen(p.price)}（税込）${p.minutes ? `・約${p.minutes}分` : '・時間は未定'}`);
          lines.push(`　メニュー：${p.menu.join('、') || '（担当が入力）'}${p.unknown ? '\n　※「その他」は含めていません' : ''}${p.edited ? '\n　※担当が修正した値です' : ''}`);
        } else lines.push('料金：確認済みのメニューから出せませんでした（金額を入れるか、載せないを選んでください）');
        lines.push(`担当：${staff?.name ?? d.staffId}${d.staffId === t.staff.staffId ? '（あなた）' : ''}`);
        const fromInput = sel.filter((c) => (d.concernsSuggested ?? []).includes(c));
        lines.push(`悩み：${selText}${!fromInput.length ? '' : fromInput.length === sel.length ? '（入力した文から）' : `（${fromInput.map(concernShort).join('・')}は入力した文から）`}`);
        if (p.price) lines.push('「この内容で進む」で、この料金・時間を載せます。');
        head = lines.join('\n');
      }
      t.q(head, [
        p.price ? t.choice('この内容で進む', 'ok') : t.choice('金額を入力', 'editPrice'),
        ...concerns.map((c) => t.choice(`${sel.includes(c.id) ? '✓ ' : ''}${c.short}`, `c:${c.id}`)),
        ...(p.price ? [t.choice('料金・時間を直す', 'price')] : []),
        t.choice('担当を変える', 'staff'),
        t.choice('料金は載せない', 'hide'),
      ], ['back', 'later']);
    },
    pick(t, v) {
      const d = t.data;
      if (v.startsWith('c:')) {
        const id = v.slice(2);
        if (!concerns.some((c) => c.id === id)) return t.ask();
        const sel = d.concerns ?? [];
        d.concerns = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
        t.saveData();
        t.session.ctx.reviewBrief = true;
        return t.refresh();
      }
      if (v === 'ok' && d.price?.price) return reviewDone(t, 'approved');
      if (v === 'hide') return reviewDone(t, 'hidden');
      if (v === 'price') return t.goto('c.priceEdit');
      if (v === 'editPrice') {
        t.session.ctx.priceBack = 'c.review';
        return t.goto('c.priceInput');
      }
      if (v === 'staff') return t.goto('c.staffPick');
      return t.ask();
    },
  },

  'c.priceEdit': {
    ask(t) {
      t.q('どちらを直しますか？', [t.choice('金額を直す', 'editPrice'), t.choice('時間を直す', 'editMin')], ['back']);
    },
    pick(t, v) {
      t.session.ctx.priceBack = 'c.review';
      if (v === 'editPrice') return t.goto('c.priceInput');
      if (v === 'editMin') return t.goto('c.minInput');
      return t.ask();
    },
  },

  /** R3 の下書きの再開用（新しい流れでは c.review） */
  'c.price': {
    ask(t) {
      return backTo(t, 'c.review');
    },
  },

  'c.priceInput': {
    ask(t) {
      t.q('税込の金額を数字で送ってください。\n（長さで変わるなら「〜」を付けて。例：14850〜）', [], ['back']);
    },
    text(t, s) {
      const m = /([\d,，]+)\s*(円)?\s*([〜~～])?/.exec(s.normalize('NFKC'));
      const n = m ? Number(m[1].replace(/[,，]/g, '')) : NaN;
      if (!(n >= 500 && n <= 200000)) {
        t.say(textMsg('数字を読み取れませんでした。例：14850〜'));
        return t.ask();
      }
      t.data.price = { ...t.data.price, price: { price: n, from: !!m[3] }, edited: true, menu: t.data.price?.menu?.length ? t.data.price.menu : [] };
      t.saveData();
      return backTo(t, 'c.review');
    },
  },

  'c.minInput': {
    ask(t) {
      t.q('時間の目安（分）を数字で送ってください。例：150', [], ['back']);
    },
    text(t, s) {
      const n = Number((/(\d+)/.exec(s.normalize('NFKC')) ?? [])[1]);
      if (!(n >= 10 && n <= 600)) {
        t.say(textMsg('数字を読み取れませんでした。例：150'));
        return t.ask();
      }
      t.data.price = { ...t.data.price, minutes: n, edited: true };
      t.saveData();
      return backTo(t, 'c.review');
    },
  },

  /** 下書きの作成（AI はコミット後の後続処理。結果は、会話がこの質問のままのときだけ使う） */
  'c.generate': {
    noHistory: true,
    ask(t) {
      const ctx = t.session.ctx;
      if (ctx.genState === 'failed' && ctx.genSeq === t.session.seq) return genFailed(t);
      if (ctx.genState === 'pending' && ctx.genSeq === t.session.seq) {
        t.say(textMsg('下書きを作っています。少しお待ちください。'));
        return;
      }
      ctx.genState = 'pending';
      ctx.genSeq = t.session.seq;
      t.task('generate-case', { postId: t.post.id });
    },
    pick(t, v) {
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
      t.q('どこを直しますか？', [...fields.map(([k, l]) => t.choice(l, k)), t.choice('料金・担当・悩み', 'review')], ['back', 'later']);
    },
    pick(t, v) {
      if (v === 'review' || v === 'price') {
        t.session.ctx.afterPrice = true;
        return t.goto('c.review');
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
    text(t, s) {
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

/** 掲載前の確認が済んだ: 料金の扱いを記録して下書きへ（確認画面からの修正なら新しい版へ） */
function reviewDone(t, decision) {
  const d = t.data;
  d.price.decision = decision;
  d.reviewed = { at: now(), staffId: d.staffId, concerns: d.concerns ?? [], decision };
  t.saveData();
  if (!t.session.ctx.afterPrice) return t.goto('c.generate');
  reviseCase(t, t.post.draft);
  t.say(textMsg(`版${t.post.revision}に更新しました。最新の版を確認してください。`));
  t.session.ctx = { history: [] };
  return t.goto('c.confirm', { history: false });
}

function genFailed(t) {
  t.q('下書きの作成に失敗しました。入力した内容はすべて保存されています。', [t.choice('もう一度作る', 'retry')], ['later', 'cancel']);
}

/** 自由入力の質問（スキップ可否つき） */
function textStep({ question, optional, save, next }) {
  const isOptional = (t) => (typeof optional === 'function' ? optional(t) : optional);
  return {
    ask(t) {
      t.q(question(t), isOptional(t) ? [t.choice('スキップ', 'skip')] : []);
    },
    text(t, s) {
      const v = cleanText(s);
      if (!v) return t.ask();
      save(t, v);
      t.saveData();
      return t.goto(next(t));
    },
    pick(t, v) {
      if (v === 'skip' && isOptional(t)) return t.goto(next(t));
      return t.ask();
    },
  };
}

function currentExtra(t) {
  const qs = extraQuestions({ treatments: t.data.treatments, request: t.data.request });
  return qs[t.session.ctx.extra ?? 0];
}

/** 次の質問（追加質問 → 工夫の質問は十分なら省く → 掲載前の確認）。既に答えのある質問は飛ばす */
function nextQuestion(t) {
  const qs = extraQuestions({ treatments: t.data.treatments, request: t.data.request });
  let i = t.session.ctx.extra ?? 0;
  while (i < qs.length && t.data.answers[qs[i].id]) i++;
  t.session.ctx.extra = i;
  if (i < qs.length) return 'c.extra';
  if (!t.data.answers.judgment && !judgmentIsEnough(t.data.answers)) return 'c.judgment';
  return 'c.review';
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
  t.say(textMsg(`許可の内容を記録しました（${SCOPE_LABEL[c.scope]}・${c.minor ? '18歳未満・保護者確認済み' : '18歳以上'}／確認：${staffShort(t.staff.staffId)}）。この記録は公開されません。`));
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
        ? `仕上がりの写真を送ってください（${MAX_PHOTOS}枚まで）。1枚目が表紙になります。${hint}`
        : `次は施術前の写真です。仕上がりと比べたい写真を送ってください。${hint}`;
      t.q(n ? `${name} ${n}枚を受け取っています。続けて送るか、下から選んでください。` : intro, photoChips(t, n, role));
    },
    /** 取得した画像の検査・保存（トランザクションの外）。画像IDはイベントIDから決める */
    async prepareImage(ctx, content) {
      const post = ctx.post;
      if ((post.data[key] ?? []).length >= MAX_PHOTOS) return { full: true };
      let r;
      try {
        r = await ctx.e.images.accept(content.buf, post.id, { id: imageIdFor(ctx.eventId) });
      } catch (e) {
        if (!(e instanceof ImageError)) throw e;
        return { error: e.message };
      }
      // 後から追加した写真にも同じ加工を作り、改めて確認してもらう
      const hidden = post.data.hide?.preset ? await ctx.e.images.hide(r.clean, post.data.hide.preset) : null;
      return { r, hidden, preset: post.data.hide?.preset ?? null };
    },
    image(t, prep) {
      const scope = t.data.consent?.scope;
      if (!scope || scope === 'unconfirmed' || t.e.posts.consent(t.post.id) == null) {
        t.say(textMsg('許可の記録がないため、写真は受け付けません。'));
        return;
      }
      const list = t.data[key] ?? [];
      if (prep.full || list.length >= MAX_PHOTOS) {
        t.say(textMsg(`写真は${MAX_PHOTOS}枚までです。`));
        return;
      }
      if (prep.error) {
        t.say(textMsg(`この写真は受け付けられませんでした。${prep.error}`));
        return t.ask();
      }
      const r = prep.r;
      if (!r || list.includes(r.id)) {
        t.say(textMsg('写真を受け取れませんでした。もう一度送ってください。'));
        return t.ask();
      }
      t.e.db.prepare(
        `INSERT INTO images (id, post_id, role, ord, original_path, clean_path, format, width, height, sha256, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(r.id, t.post.id, role, list.length, r.original, r.clean, r.format, r.width, r.height, r.sha256, r.source, now());
      t.data[key] = [...list, r.id];
      syncPair(t.data);
      if (t.data.hide && prep.hidden && prep.preset === t.data.hide.preset) {
        t.e.db.prepare('UPDATE images SET hidden_path = ? WHERE id = ?').run(prep.hidden.path, r.id);
        (t.data.hide.generated ??= {})[r.id] = prep.hidden;
      }
      t.saveData();
      const n = t.data[key].length;
      t.q(`${name} ${n}枚目を受け取りました（位置情報などの記録は消してあります）。続けて送るか、下から選んでください。`, photoChips(t, n, role));
    },
    pick(t, v) {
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
      if (!list.length) return t.ask();
      if (role === 'after') {
        // 送り終えたボタンで「仕上がりだけ」か「施術前も」を選ぶ（別の質問にしない）
        if (v === 'done') {
          t.data.mode = 'after';
          clearBefore(t);
        } else if (v === 'withBefore') t.data.mode = 'both';
        else return t.ask();
        t.saveData();
        return t.goto(nextAfterPhotos(t));
      }
      if (v !== 'done') return t.ask();
      if (list.length > 1) return t.goto('c.beforePick');
      t.data.pair = { beforeId: list[0], afterId: null, confirmed: null, sameAngle: null };
      t.saveData();
      return t.goto(nextAfterPhotos(t));
    },
  };
}

function photoChips(t, n, role) {
  if (role === 'after') {
    return [
      { type: 'cameraRoll', label: '写真を選ぶ' },
      { type: 'camera', label: 'カメラ' },
      ...(n ? [t.choice('完了（仕上がりだけ）', 'done'), t.choice('施術前の写真も送る', 'withBefore'), t.choice('直前の1枚を取り消す', 'undo')] : []),
    ];
  }
  return [
    { type: 'cameraRoll', label: '写真を選ぶ' },
    { type: 'camera', label: 'カメラ' },
    ...(n ? [t.choice('写真はこれで完了', 'done'), t.choice('直前の1枚を取り消す', 'undo')] : []),
    t.choice('施術前は載せない', 'skip'),
  ];
}

/** 写真がそろったあと: 切り取りの確認 → 施術前 → 加工の確認 → 前後の確認 → ご希望 */
function nextAfterPhotos(t) {
  const d = t.data;
  if (!focusCheckValid(d)) return 'c.afterReview';
  if (d.mode === 'both' && !(d.beforeIds ?? []).length) return 'c.before';
  const scope = d.consent.scope;
  if (scope === 'face-hidden' && !hideApprovalValid(d)) return 'c.hide';
  if (scope === 'back-only' && !backCheckValid(d)) return 'c.backcheck';
  if (d.pair?.beforeId && d.pair.confirmed == null) return 'c.pair';
  return 'c.request';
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

/** 写真の一覧（横に並ぶカード）。crop = 2枚目以降をサイトの枠（4:5・選んだ位置）で切った見え方で出す */
function photoCarousel(t, ids, caption, variant = 'clean', crop = false) {
  return flex('写真の確認', {
    type: 'carousel',
    contents: ids.slice(0, 10).map((id, i) => ({
      type: 'bubble', size: 'nano',
      hero: img(crop && i > 0 ? t.e.mediaUrl(id, variant, undefined, { focus: FOCUS[t.data.focus?.[id] ?? 'center'] }) : t.e.mediaUrl(id, variant)),
      body: box('vertical', [tx(caption(i, id), { size: 'xs', align: 'center', color: '#232521' })], { paddingAll: '6px' }),
    })),
  });
}

/** 後続処理（コミット後）: 事例の下書き */
export const caseTasks = {
  'generate-case': {
    async compute(e, p) {
      const post = e.posts.get(p.postId);
      if (!post) return null;
      const d = post.data;
      const version = post.version;
      const draft = await e.ai.writeCase({
        treatments: d.treatments.map(treatmentLabel),
        hairstyle: hairstyleLabel(d.hairstyle),
        request: d.request,
        answers: d.answers,
        staffName: staffById(d.staffId)?.name ?? '',
      });
      return { draft, version };
    },
    apply(t, p, r, error) {
      if (!t.post || t.post.id !== p.postId) return;
      // AI を待つ間に、別の端末がこの投稿を更新していたら、その結果は使わず作り直す
      if (r && r.version !== t.post.version && (p.attempt ?? 0) < 3) {
        t.task('generate-case', { postId: p.postId, attempt: (p.attempt ?? 0) + 1 });
        return;
      }
      const draft = r?.draft;
      if (error || !draft?.judgment) {
        audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'ai.failed', postId: t.post.id, detail: { message: String(error?.message ?? '判断の材料がありません').slice(0, 200) } });
        t.session.ctx.genState = 'failed';
        return genFailed(t);
      }
      reviseCase(t, draft);
      t.session.ctx.history = [];
      t.session.ctx.genState = null;
      t.session.step = 'c.confirm';
      t.say(textMsg(`下書きができました（版${t.post.revision}）。スマホで見た目を確認してください。`));
      return sendPreview(t, t.post);
    },
  },
};
