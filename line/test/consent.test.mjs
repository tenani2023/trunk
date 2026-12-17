/**
 * 許可と年齢の確認（R4-B: 縦型の確認画面）
 *  - 6つの選択肢が1つの画面に最初から縦に並ぶ（横に隠れるクイックリプライではない）
 *  - 18歳以上の通常の流れは1タップのまま（R3-F1 と同じ手数）
 *  - 18歳未満 → 範囲 → 保護者の確認。年齢がわからない・許可を確認できていない → 写真の前で止めて保存（同意として記録しない）
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { harness, testImage, USERS } from './helpers.mjs';

let h;
before(async () => (h = await harness()));
after(async () => h.stop());

const LABELS = ['顔出し可（18歳以上）', '顔を隠して掲載（18歳以上）', '後ろ姿のみ（18歳以上）', '18歳未満のお客様（保護者の確認へ）', '年齢がわからない（確認してから）', '許可を確認できていない'];

async function toConsent(u) {
  await h.postback(u, 'a=menu&v=case');
  await h.tap(u, 'カット');
  await h.tap(u, 'カットで進む');
  await h.tap(u, 'ボブ');
}
const lastFlex = (u) => h.all(u).filter((m) => m.type === 'flex').at(-1);
function buttons(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'button') out.push(node.action.label);
  for (const v of Object.values(node)) if (v && typeof v === 'object') buttons(v, out);
  return out;
}

test('縦型の確認画面: 6つの選択肢が1つのカードに縦に並び、クイックリプライには戻る／あとで／中止だけ', async () => {
  await toConsent('aoi');
  const m = lastFlex('aoi');
  assert.equal(m.contents.type, 'bubble');
  assert.equal(m.contents.body.layout, 'vertical');
  assert.deepEqual(buttons(m.contents), LABELS, 'すべての選択肢を最初から縦に並べる（この順）');
  for (const l of LABELS) assert.ok(l.length <= 20, `ボタンの文字数（LINE の上限20）: ${l}`);
  assert.deepEqual(m.quickReply.items.map((i) => i.action.label), ['戻る', 'あとで', '中止']);
  assert.match(h.lastText('aoi'), /許可はどこまで確認できていますか/);
  // 18歳以上は1タップで許可と年齢の確認（手数は増えない）
  await h.tap('aoi', '顔出し可（18歳以上）');
  assert.match(h.texts('aoi').at(-2), /許可の内容を記録しました（顔出し可・18歳以上/);
  assert.match(h.lastText('aoi'), /仕上がりの写真を送ってください/);
  await h.postback('aoi', `a=nav&q=${h.app.engine.getSession(USERS.aoi).seq}&v=cancel`);
  await h.tap('aoi', '中止して破棄する');
});

test('18歳未満: 範囲（縦型）→ 保護者の確認。確認できたら未成年・保護者確認済みで記録', async () => {
  await toConsent('rin');
  await h.tap('rin', '18歳未満のお客様（保護者の確認へ）');
  assert.deepEqual(buttons(lastFlex('rin').contents), ['顔出し可', '顔を隠して掲載', '後ろ姿のみ', '許可を確認できていない']);
  await h.tap('rin', '後ろ姿のみ');
  assert.match(h.lastText('rin'), /保護者の方の許可も確認できましたか/);
  await h.tap('rin', '確認できた');
  const id = h.app.engine.getSession(USERS.rin).postId;
  const c = h.app.posts.consent(id);
  assert.equal(c.scope, 'back-only');
  assert.equal(c.minor, 1);
  assert.equal(c.guardian, 'confirmed');
  assert.match(h.lastText('rin'), /仕上がりの写真/);
});

test('年齢がわからない: 未確認と同じく写真の前で止め、同意として記録しない。あとで再開できる', async () => {
  await toConsent('yuto');
  await h.tap('yuto', '年齢がわからない（確認してから）');
  assert.match(h.lastText('yuto'), /年齢（18歳以上か）が確認できるまで、写真は受け付けません/);
  const id = h.app.db.prepare(`SELECT id FROM posts WHERE input_user_id = ? ORDER BY rowid DESC LIMIT 1`).get(USERS.yuto).id;
  assert.equal(h.app.posts.consent(id), undefined, '同意として記録しない');
  assert.equal(h.app.posts.get(id).data.consent.ageUnknown, true);
  await h.image('yuto', await testImage());
  assert.match(h.lastText('yuto'), /今は写真を受け付けていません/);
  assert.equal(h.app.posts.images(id).length, 0);
  // 再開すると同じ確認画面に戻る
  await h.postback('yuto', 'a=menu&v=drafts');
  await h.tap('yuto', '1');
  await h.tap('yuto', '続きから');
  assert.deepEqual(buttons(lastFlex('yuto').contents), LABELS);
});

test('許可を確認できていない: 写真の前で止めて保存（18歳未満の範囲の画面からも）', async () => {
  await toConsent('kanata');
  await h.tap('kanata', '18歳未満のお客様（保護者の確認へ）');
  await h.tap('kanata', '許可を確認できていない');
  assert.match(h.lastText('kanata'), /許可が確認できるまで、写真は受け付けません/);
  const id = h.app.db.prepare(`SELECT id FROM posts WHERE input_user_id = ? ORDER BY rowid DESC LIMIT 1`).get(USERS.kanata).id;
  assert.equal(h.app.posts.consent(id), undefined);
});

test('古い確認画面のボタン（前の質問番号）は効かない', async () => {
  await toConsent('aoi');
  const stale = h.findButton('aoi', '顔出し可（18歳以上）');
  await h.tap('aoi', '戻る');
  await h.postback('aoi', stale.data);
  assert.ok(h.texts('aoi').slice(-3).some((x) => /前の質問のものです/.test(x)));
  const id = h.app.engine.getSession(USERS.aoi).postId;
  assert.equal(h.app.posts.consent(id), undefined);
});
