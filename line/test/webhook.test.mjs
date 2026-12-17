/**
 * Webhook の受け口: 署名不正、webhookEventId の重複（再送）、順不同、誤ったユーザー・失効。
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { harness, testImage, USERS } from './helpers.mjs';
import { verifySignature, sign } from '../webhook.mjs';

let h;
before(async () => (h = await harness()));
after(async () => h.stop());

test('verifySignature: 正しい署名だけを通す（定数時間比較・長さ違い・空）', () => {
  const body = Buffer.from('{"events":[]}');
  const good = sign(body, 'secret-a');
  assert.equal(verifySignature(body, good, 'secret-a'), true);
  assert.equal(verifySignature(body, good, 'secret-b'), false);
  assert.equal(verifySignature(Buffer.from('{"events":[] }'), good, 'secret-a'), false, '本文が1バイトでも違えば不一致');
  assert.equal(verifySignature(body, 'AAAA', 'secret-a'), false);
  assert.equal(verifySignature(body, undefined, 'secret-a'), false);
});

test('署名不正: 401 で拒否し、何も処理しない', async () => {
  const ev = h.app.platform.textEvent(USERS.aoi, '事例を投稿');
  const before = h.all('aoi').length;
  const r1 = await h.app.platform.deliver([ev], { secret: 'not-the-channel-secret' });
  const r2 = await h.app.platform.deliver([ev], { signature: '' });
  await h.idle();
  assert.equal(r1.status, 401);
  assert.equal(r2.status, 401);
  assert.equal(h.all('aoi').length, before, '返信なし');
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).n, 0, 'イベントも記録しない');
  assert.ok(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'webhook.bad_signature'`).get().n >= 2);
});

test('webhookEventId の重複（再送 isRedelivery を含む）は1回だけ処理する', async () => {
  const ev = h.app.platform.postbackEvent(USERS.rin, 'a=menu&v=case');
  const r1 = await h.app.platform.deliver([ev]);
  const r2 = await h.app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  const r3 = await h.app.platform.deliver([ev, ev]);
  await h.idle();
  assert.deepEqual([r1.status, r2.status, r3.status], [200, 200, 200], '重複でも 200 を返す（LINE の再送を止める）');
  const posts = h.app.db.prepare(`SELECT COUNT(*) n FROM posts WHERE input_user_id = ?`).get(USERS.rin).n;
  assert.equal(posts, 1, '投稿は1件だけ作られる');
  assert.equal(h.texts('rin').filter((t) => t.startsWith('施術を選んでください')).length, 1, '返信も1回');
  assert.ok(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'webhook.duplicate'`).get().n >= 2);
});

test('順不同: timestamp 順に並べ替えてから処理する（後の操作が先に届いても正しく進む）', async () => {
  // rin は写真の受付まで進める
  await h.tap('rin', 'カット');
  await h.tap('rin', 'カットで進む');
  await h.tap('rin', 'ショート');
  await h.tap('rin', '顔出し可');
  await h.tap('rin', 'いいえ');
  await h.tap('rin', '仕上がりだけ');
  const seq = h.app.engine.getSession(USERS.rin).seq;
  const t0 = Date.now() + 1000;
  const img = await h.app.platform.imageEvent(USERS.rin, await testImage(), t0 + 1);
  const done = h.app.platform.postbackEvent(USERS.rin, `a=ans&q=${seq}&v=done`, t0 + 2);
  // 「完了」が先、写真が後に届く（別々の HTTP 要求）
  await h.app.platform.deliver([done]);
  await h.app.platform.deliver([img]);
  await h.idle();
  const s = h.app.engine.getSession(USERS.rin);
  const post = h.app.posts.get(s.postId);
  assert.equal(post.data.afterOrder.length, 1, '写真は受け付けられている');
  assert.equal(s.step, 'c.staff', '写真の受付のあとに「完了」が処理され、担当の質問へ進んでいる');
  assert.equal(readdirSync(h.app.config.incomingDir).length, 0, '早期取得した一時ファイルは処理後に消す');
});

test('誤ったユーザー: 未登録は丁寧に断り、内容を保存しない', async () => {
  await h.postback('unknown', 'a=menu&v=case');
  await h.image('unknown', await testImage());
  await h.text('unknown', '予約したいです');
  const msgs = h.texts('unknown');
  assert.equal(msgs.length, 3);
  assert.ok(msgs.every((m) => m.includes('スタッフ専用')));
  assert.ok(msgs[0].includes('お客様用のLINE'), 'お客様用の窓口へ案内');
  const db = h.app.db;
  assert.equal(db.prepare('SELECT COUNT(*) n FROM posts WHERE input_user_id = ?').get(USERS.unknown).n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions WHERE line_user_id = ?').get(USERS.unknown).n, 0);
  assert.equal(readdirSync(h.app.config.incomingDir).length, 0, '画像は取得しない');
  const logged = db.prepare(`SELECT * FROM audit WHERE action = 'refused.unknown'`).all();
  assert.equal(logged.length, 3);
  assert.ok(logged.every((r) => !String(r.actor).startsWith('U')), 'userId はハッシュでだけ記録');
  assert.ok(logged.every((r) => !/予約/.test(r.detail ?? '')), '本文は記録しない');
});

test('失効したユーザー: 権限終了を伝えて断る', async () => {
  await h.postback('revoked', 'a=menu&v=case');
  assert.match(h.lastText('revoked'), /投稿権限は終了/);
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM posts WHERE input_user_id = ?').get(USERS.revoked).n, 0);
  assert.equal(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'refused.revoked'`).get().n, 1);
});

test('グループ・複数人トークのイベントは扱わない（1対1のみ）', async () => {
  const ev = h.app.platform.textEvent(USERS.aoi, '事例を投稿');
  ev.source = { type: 'group', groupId: 'Cgroup', userId: USERS.aoi };
  const n = h.all('aoi').length;
  await h.app.platform.deliver([ev]);
  await h.idle();
  assert.equal(h.all('aoi').length, n);
});
