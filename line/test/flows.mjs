/**
 * テストで使う会話の操作（模擬画面で人が押すのと同じボタンを、ラベルで押す）。
 */
import { testImage, USERS } from './helpers.mjs';

/**
 * 施術事例を確認画面まで進める
 * @param {any} h
 * @param {string} u
 * @param {{ treat?: string[], style?: string, consent?: string, minor?: boolean, mode?: string, photos?: number, before?: number,
 *   pair?: 'yes'|'no', angle?: 'same'|'diff', hide?: string, staff?: string, image?: Buffer, beforeImage?: Buffer, request?: string|null, answers?: string[], concerns?: string[], price?: 'approve'|'hide' }} [o]
 */
export async function caseToPreview(h, u, o = {}) {
  const {
    treat = ['カット', 'カラー'], style = 'ボブ', consent = '顔出し可', mode = '仕上がりだけ', photos = 1, before = 0,
    pair = 'yes', angle = 'same', hide = '目元から上をぼかす', request = '結べる長さを残したい。赤みが気になる。',
    answers = ['後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。', '赤みを抑えるアッシュ寄りのベージュにしました。ブリーチはなしです。', '根元から乾かし、毛先は内に軽く入れるだけです。'],
    concerns = ['赤み・色落ち'], price = 'approve',
  } = o;
  await h.postback(u, 'a=menu&v=case');
  for (const t of treat) await h.tap(u, t);
  await h.tap(u, /で進む$/);
  await h.tap(u, style);
  // 縦型の確認画面（R4-B）のボタン。「顔を隠す」は画面では「顔を隠して掲載」
  const scopeLabel = consent === '顔を隠す' ? '顔を隠して掲載' : consent;
  if (o.minor) {
    await h.tap(u, '18歳未満のお客様（保護者の確認へ）');
    await h.tap(u, scopeLabel);
    await h.tap(u, '確認できた');
  } else await h.tap(u, `${scopeLabel}（18歳以上）`);
  for (let i = 0; i < photos; i++) await h.image(u, o.image ?? (await testImage({ hue: 20 + i * 60 })));
  await h.tap(u, mode === '施術前と仕上がり' ? '施術前の写真も送る' : '完了（仕上がりだけ）');
  if (photos > 1) await h.tap(u, '表紙・切り取りOK');
  if (mode === '施術前と仕上がり') {
    for (let i = 0; i < before; i++) await h.image(u, o.beforeImage ?? (await testImage({ hue: 200 + i * 30 })));
    await h.tap(u, before ? '写真はこれで完了' : '施術前は載せない');
    if (before > 1) await h.tap(u, '施術前1');
  }
  if (consent === '顔を隠す') {
    await h.tap(u, hide);
    await h.tap(u, 'この加工でOK');
  }
  if (consent === '後ろ姿のみ') await h.tap(u, '顔は写っていない');
  if (mode === '施術前と仕上がり' && before) {
    await h.tap(u, pair === 'yes' ? '同じ方・同じ施術' : '違う／わからない');
    if (pair === 'yes') await h.tap(u, angle === 'same' ? '同じ角度' : '角度が違う');
  }
  if (request) await h.text(u, request);
  else await h.tap(u, 'スキップ');
  // 追加質問（1〜3問）と、必要なら工夫の質問
  let i = 0;
  for (let guard = 0; guard < 6; guard++) {
    const last = h.lastText(u);
    if (/掲載前の確認/.test(last)) break;
    await h.text(u, answers[i++] ?? '毛先の重さを残して、まとまりを優先しました。');
  }
  // 悩み: 入力した文から選ばれた初期値を、指定の組み合わせに切り替える（押すたびに切り替わる）
  const id = h.app.engine.getSession(USERS[u] ?? u).postId;
  const want = concerns;
  for (let g = 0; g < 10; g++) {
    const cur = (h.app.posts.get(id).data.concerns ?? []).map((c) => CONCERN_SHORT[c]);
    const diff = [...want.filter((c) => !cur.includes(c)), ...cur.filter((c) => !want.includes(c))];
    if (!diff.length) break;
    await h.tap(u, new RegExp(`^(✓ )?${diff[0]}$`));
  }
  if (o.staff) {
    await h.tap(u, '担当を変える');
    await h.tap(u, o.staff);
  }
  await h.tap(u, price === 'approve' ? 'この内容で進む' : '料金は載せない');
  return h.app.posts.get(h.app.engine.getSession(USERS[u] ?? u).postId);
}

const CONCERN_SHORT = { frizz: 'うねり・広がり', damage: 'パサつき・傷み', time: '朝の手間', length: '似合う長さ', volume: '毛量・ボリューム', tone: '赤み・色落ち', gray: '白髪' };

/** 確認画面の「掲載する」を押して、反映ジョブが終わるまで待つ */
export async function publishAndWait(h, u) {
  await h.tap(u, '掲載する');
  await h.app.publisher.idle();
  await h.idle();
}
