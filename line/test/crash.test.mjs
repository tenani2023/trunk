/**
 * 中断時の二重適用（R3_REPORT §5 / R3-F1 §3）: 処理の途中で強制停止 → 再起動 → 同じイベントを再送しても、
 *  - 次の質問に前の回答が入らない
 *  - 投稿が増えない
 *  - 返信が失われない（再起動後にちょうど1回届く。送信は at-least-once + 重複排除キー）
 *
 * 停止は故障注入（SimulatedCrash）で作る。受けた起動は「落ちた」扱いで以後なにもしない（life.dead）。
 * 再起動 = 同じ非公開領域（同じ SQLite）で新しくサーバーを起動する。
 */
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { harness, testImage, USERS } from './helpers.mjs';
import { startServers } from '../app.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { SimulatedCrash } from '../db.mjs';

const ANSWER = '結べる長さを残したい。前髪は目にかからないように。';
const opened = [];
afterEach(async () => {
  while (opened.length) await opened.shift()();
});

/** 事例の投稿を「ご希望」の質問まで進めた環境 */
async function atRequest() {
  const h = await harness();
  opened.push(() => h.stop());
  await h.postback('aoi', 'a=menu&v=case');
  await h.tap('aoi', 'カット');
  await h.tap('aoi', 'カットで進む');
  await h.tap('aoi', 'ボブ');
  await h.tap('aoi', '顔出し可（18歳以上）');
  await h.image('aoi', await testImage());
  await h.tap('aoi', '完了（仕上がりだけ）');
  assert.match(h.lastText('aoi'), /一番のご希望/);
  return h;
}

/** 同じ非公開領域で起動し直し、保存済みのイベント・送信予定・後続処理を再開させる */
async function restart(h) {
  const second = await startServers({ dataDir: h.dataDir, port: 0, demoPort: 0, settleMs: 40, astroCacheDir: path.join(PROJECT_ROOT, '.private', 'astro-cache-test') });
  opened.unshift(() => second.stop()); // 先に閉じる
  await second.app.receiver.idle();
  return second.app;
}

const postCount = (h) => h.app.db.prepare('SELECT COUNT(*) n FROM posts WHERE input_user_id = ?').get(USERS.aoi).n;
/** 利用者に届いたメッセージ（模擬の送信箱）のうち、文が re に合うものの数 */
const delivered = (h, re) => h.all('aoi').filter((m) => m.type === 'text' && re.test(m.text)).length;
const NEXT_Q = /どこまで切り/;

/** 送ったイベントの処理が「落ちる」まで待つ */
async function sendAndCrash(h, ev) {
  await h.app.platform.deliver([ev]);
  for (let i = 0; i < 100 && !h.app.life.dead; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.app.life.dead, true, '故障注入で停止した');
}

/** 共通の確認: 回答は「ご希望」に1回だけ、次の質問には入らない、投稿は1件、次の質問はちょうど1回届いた */
function assertAppliedOnce(h, app) {
  const s = app.engine.getSession(USERS.aoi);
  const p = app.posts.get(s.postId);
  assert.equal(p.data.request, ANSWER, '回答は「ご希望」に入る');
  assert.deepEqual(p.data.answers, {}, '次の質問（どこまで切り）には前の回答が入らない');
  assert.equal(s.step, 'c.extra');
  assert.equal(s.ctx.extra ?? 0, 0, 'いまは追加質問の1問目');
  assert.equal(postCount(h), 1, '投稿は増えない');
  assert.equal(delivered(h, NEXT_Q), 1, '次の質問はちょうど1回届く（失われず、重複もしない）');
}

test('コミット前に停止: 何も反映されず、再起動で最初から1回だけ反映。再送は重複として捨てる', async () => {
  const h = await atRequest();
  const ev = h.app.platform.textEvent(USERS.aoi, ANSWER);
  h.app.hooks.beforeCommit = (e) => { if (e.webhookEventId === ev.webhookEventId) throw new SimulatedCrash('beforeCommit'); };
  await sendAndCrash(h, ev);
  // 落ちた時点: 回答も会話の状態も変わっていない（トランザクションごと取り消し）
  const db = h.app.db;
  assert.equal(db.prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).status, 'pending');
  const s0 = h.app.engine.getSession(USERS.aoi);
  assert.equal(s0.step, 'c.request');
  assert.equal(h.app.posts.get(s0.postId).data.request, undefined);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM outbound WHERE event_id = ?`).get(ev.webhookEventId).n, 0, '送信予定も残らない');
  const app = await restart(h);
  // LINE の再送（同じ webhookEventId・isRedelivery）
  await app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  await app.receiver.idle();
  assertAppliedOnce(h, app);
  const row = db.prepare('SELECT status, applied_to FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId);
  assert.equal(row.status, 'done');
  assert.deepEqual({ ...JSON.parse(row.applied_to), postId: undefined }, { postId: undefined, step: 'c.request', seq: s0.seq }, '処理済みの記録に、当たった質問の版');
});

test('コミット後・送信前に停止: 回答は反映済み。再起動で返信だけを送り、再送しても二重に適用しない', async () => {
  const h = await atRequest();
  const ev = h.app.platform.textEvent(USERS.aoi, ANSWER);
  h.app.hooks.afterCommit = (e) => { if (e.webhookEventId === ev.webhookEventId) throw new SimulatedCrash('afterCommit'); };
  await sendAndCrash(h, ev);
  const db = h.app.db;
  assert.equal(db.prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).status, 'done');
  assert.equal(db.prepare(`SELECT status FROM outbound WHERE event_id = ?`).get(ev.webhookEventId).status, 'pending', '返信は送信予定として残っている');
  assert.equal(delivered(h, NEXT_Q), 0, 'まだ届いていない');
  const app = await restart(h);
  await app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  await app.receiver.idle();
  assertAppliedOnce(h, app);
});

test('返信の送信直前に停止: 再起動で送る（返信トークンが古くても push で）', async () => {
  const h = await atRequest();
  const ev = h.app.platform.textEvent(USERS.aoi, ANSWER);
  h.app.hooks.beforeSend = (row) => { if (row.event_id === ev.webhookEventId) throw new SimulatedCrash('beforeSend'); };
  await sendAndCrash(h, ev);
  assert.equal(delivered(h, NEXT_Q), 0);
  const app = await restart(h);
  await app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  await app.receiver.idle();
  assertAppliedOnce(h, app);
});

test('LINE が受け取った直後・送信済みの記録の前に停止: 同じ重複排除キーで送り直し、届くのは1回', async () => {
  const h = await atRequest();
  const ev = h.app.platform.textEvent(USERS.aoi, ANSWER);
  h.app.hooks.afterSend = (row) => { if (row.event_id === ev.webhookEventId) throw new SimulatedCrash('afterSend'); };
  await sendAndCrash(h, ev);
  const db = h.app.db;
  assert.equal(delivered(h, NEXT_Q), 1, '1回目は届いている');
  assert.equal(db.prepare(`SELECT status FROM outbound WHERE event_id = ?`).get(ev.webhookEventId).status, 'sending', '送れたか不明のまま');
  const app = await restart(h);
  await app.receiver.idle();
  const row = db.prepare(`SELECT status, attempts FROM outbound WHERE event_id = ?`).get(ev.webhookEventId);
  assert.equal(row.status, 'sent');
  assert.equal(row.attempts, 2, '送り直した（at-least-once）');
  const via = h.app.db.prepare(`SELECT via FROM outbox WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(USERS.aoi).via;
  assert.equal(via, 'reply', '模擬の送信箱には、最初の1回だけが残る（同じキーの2回目は捨てた）');
  assertAppliedOnce(h, app);
});

test('同時の再送: 同じイベントが同時に2回届いても・処理の列に2回入っても、反映は1回', async () => {
  const h = await atRequest();
  const ev = h.app.platform.textEvent(USERS.aoi, ANSWER);
  const [a, b] = await Promise.all([
    h.app.platform.deliver([ev]),
    h.app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]),
  ]);
  assert.deepEqual([a.status, b.status], [200, 200]);
  await h.idle();
  // 同じ非公開領域の別の起動が、未処理の保存分から同時に再開しても（列に二重に入っても）反映は1回
  const second = await startServers({ dataDir: h.dataDir, port: 0, demoPort: 0, settleMs: 40, astroCacheDir: path.join(PROJECT_ROOT, '.private', 'astro-cache-test') });
  opened.unshift(() => second.stop());
  const ev2 = h.app.platform.textEvent(USERS.aoi, '後ろは肩につく長さを残しました。');
  h.app.receiver.persist({ events: [ev2] });
  second.app.receiver.resume();
  h.app.receiver.resume();
  await Promise.all([h.idle(), second.app.receiver.idle()]);
  const p = h.app.posts.get(h.app.engine.getSession(USERS.aoi).postId);
  assert.equal(p.data.request, ANSWER);
  assert.equal(p.data.answers.cut, '後ろは肩につく長さを残しました。', '2つ目の回答は次の質問に1回だけ');
  assert.equal(h.app.engine.getSession(USERS.aoi).ctx.extra, 1);
  assert.equal(delivered(h, NEXT_Q), 1);
  assert.equal(postCount(h), 1);
});

test('メニュー「事例を投稿」の直後に停止しても、再送で投稿が2件にならない', async () => {
  const h = await harness();
  opened.push(() => h.stop());
  const ev = h.app.platform.postbackEvent(USERS.aoi, 'a=menu&v=case');
  h.app.hooks.afterCommit = (e) => { if (e.webhookEventId === ev.webhookEventId) throw new SimulatedCrash('afterCommit'); };
  await sendAndCrash(h, ev);
  const app = await restart(h);
  await app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  await app.platform.deliver([ev]);
  await app.receiver.idle();
  assert.equal(postCount(h), 1);
  assert.equal(delivered(h, /^施術を選んでください/), 1);
});

test('下書き（AI）を作る前に停止: 再起動で後続処理を1回だけ行い、確認画面を1回だけ送る', async () => {
  const h = await atRequest();
  await h.text('aoi', ANSWER);
  await h.text('aoi', '後ろは肩につく長さを残しました。顔まわりはあごの線で。');
  await h.text('aoi', '根元から乾かすだけで内に入ります。');
  assert.match(h.lastText('aoi'), /掲載前の確認/);
  const btn = h.findButton('aoi', 'この内容で進む');
  const ev = h.app.platform.postbackEvent(USERS.aoi, btn.data);
  h.app.hooks.afterCommit = (e) => { if (e.webhookEventId === ev.webhookEventId) throw new SimulatedCrash('afterCommit'); };
  await sendAndCrash(h, ev);
  const db = h.app.db;
  assert.equal(db.prepare(`SELECT status FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(USERS.aoi).status, 'pending');
  const id = h.app.engine.getSession(USERS.aoi).postId;
  assert.equal(h.app.posts.get(id).revision, 0, '下書きはまだ');
  const app = await restart(h);
  await app.platform.deliver([{ ...ev, deliveryContext: { isRedelivery: true } }]);
  await app.receiver.idle();
  const p = app.posts.get(id);
  assert.equal(p.revision, 1, '版は1つだけ');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM post_revisions WHERE post_id = ?').get(id).n, 1);
  assert.equal(delivered(h, /^下書きができました（版1）/), 1, '確認画面は1回');
  assert.equal(app.engine.getSession(USERS.aoi).step, 'c.confirm');
});

// ───────── 独立レビュー（Codex）の指摘の回帰試験

test('起動時の再開: 保存済みの古いイベントは、再開中に届いた新しいイベントより先に処理する', async () => {
  const h = await atRequest();
  const t0 = h.app.platform.ts();
  const ev1 = h.app.platform.textEvent(USERS.aoi, ANSWER, t0 + 1);
  const ev2 = h.app.platform.textEvent(USERS.aoi, '後ろは肩につく長さを残しました。', t0 + 2);
  h.app.receiver.persist({ events: [ev1] }); // 保存したところで落ちた想定（処理していない）
  const slow = h.app.outbox.runAll.bind(h.app.outbox);
  h.app.outbox.runAll = () => new Promise((r) => setTimeout(() => r(slow()), 400)); // 再開に時間がかかる
  h.app.receiver.resume();
  await h.app.platform.deliver([ev2]); // 再開中に新しい回答が届く
  await h.idle();
  const p = h.app.posts.get(h.app.engine.getSession(USERS.aoi).postId);
  assert.equal(p.data.request, ANSWER, '古い回答は「ご希望」に');
  assert.equal(p.data.answers.cut, '後ろは肩につく長さを残しました。', '新しい回答は次の質問に');
});

test('準備（画像の取得）の間に失効したら、トランザクションの中で確かめ直して反映しない', async () => {
  const h = await atRequest();
  await h.postback('aoi', 'a=menu&v=case');
  await h.tap('aoi', 'カット');
  await h.tap('aoi', 'カットで進む');
  await h.tap('aoi', 'ボブ');
  await h.tap('aoi', '顔出し可（18歳以上）');
  const id = h.app.engine.getSession(USERS.aoi).postId;
  const orig = h.app.client.getContent.bind(h.app.client);
  h.app.client.getContent = async (mid) => {
    h.app.db.prepare('UPDATE staff_users SET status = ? WHERE line_user_id = ?').run('revoked', USERS.aoi);
    return orig(mid);
  };
  try {
    await h.image('aoi', await testImage());
  } finally {
    h.app.client.getContent = orig;
    h.app.db.prepare('UPDATE staff_users SET status = ? WHERE line_user_id = ?').run('active', USERS.aoi);
  }
  assert.equal(h.app.posts.images(id).length, 0, '写真は保存しない');
  assert.match(h.lastText('aoi'), /投稿権限は終了/);
});

test('AI を待つ間に別の端末が投稿を更新したら、その結果は使わず最新の内容で作り直す', async () => {
  const h = await atRequest();
  await h.text('aoi', ANSWER);
  await h.text('aoi', '後ろは肩につく長さを残しました。顔まわりはあごの線で。');
  await h.text('aoi', '根元から乾かすだけで内に入ります。');
  const id = h.app.engine.getSession(USERS.aoi).postId;
  const orig = h.app.ai.writeCase.bind(h.app.ai);
  let calls = 0;
  h.app.ai.writeCase = async (i) => {
    calls++;
    if (calls === 1) {
      const p = h.app.posts.get(id); // 別の端末の更新（ご希望を直した）
      h.app.posts.update(p, { data: { ...p.data, request: '別の端末で直したご希望。' } });
    }
    return orig(i);
  };
  try {
    await h.tap('aoi', 'この内容で進む');
  } finally {
    h.app.ai.writeCase = orig;
  }
  assert.equal(calls, 2, '作り直した');
  const p = h.app.posts.get(id);
  assert.equal(p.revision, 1);
  assert.equal(p.draft.request, '別の端末で直したご希望。', '最新の内容の下書き');
});

test('送信の一時的な失敗は、少し待って自動で送り直す（ほかの入力を待たない）', async () => {
  const h = await atRequest();
  const orig = h.app.client.reply.bind(h.app.client);
  let fails = 1;
  h.app.client.reply = async (...a) => {
    if (fails-- > 0) throw new Error('LINE API 500');
    return orig(...a);
  };
  try {
    await h.text('aoi', ANSWER);
    assert.equal(delivered(h, NEXT_Q), 0, '1回目は失敗');
    for (let i = 0; i < 60 && delivered(h, NEXT_Q) === 0; i++) await new Promise((r) => setTimeout(r, 100));
  } finally {
    h.app.client.reply = orig;
  }
  assert.equal(delivered(h, NEXT_Q), 1, '自動で送り直して届いた');
});

test('起動時の片付け: 後続処理の無い held の送信を送り、投稿の無い原本・派生画像を消す', async () => {
  const h = await atRequest();
  const { mkdirSync, writeFileSync, existsSync } = await import('node:fs');
  const orphan = path.join(h.app.config.uploadsDir, 'P0123456789');
  mkdirSync(orphan, { recursive: true });
  writeFileSync(path.join(orphan, 'x.jpg'), 'x');
  const keep = path.join(h.app.config.uploadsDir, h.app.engine.getSession(USERS.aoi).postId);
  h.app.db.prepare(`INSERT INTO outbound (user_id, messages, status, send_key, created_at) VALUES (?, ?, 'held', 'k-held-1', ?)`)
    .run(USERS.aoi, JSON.stringify([{ type: 'text', text: '保持されたままの送信' }]), new Date().toISOString());
  const app = await restart(h);
  await app.receiver.idle();
  assert.equal(h.app.db.prepare(`SELECT status FROM outbound WHERE send_key = 'k-held-1'`).get().status, 'sent');
  assert.equal(delivered(h, /保持されたままの送信/), 1);
  assert.ok(!existsSync(orphan), '投稿の無い原本は消す');
  assert.ok(existsSync(keep), 'ある投稿の原本は残す');
});
