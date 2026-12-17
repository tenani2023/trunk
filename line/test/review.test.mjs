/**
 * 独立レビュー（Codex）の指摘 15 件の回帰試験。番号は指摘の番号。
 * ビルドを伴う時間依存のもの（#3 の反映直前の再確認、#12 のビルド中の撤回）は publish.test.mjs にある。
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { deflateSync, crc32 } from 'node:zlib';
import { harness, testImage, USERS } from './helpers.mjs';
import { caseToPreview } from './flows.mjs';
import { startServers } from '../app.mjs';
import { ConflictError } from '../core/posts.mjs';
import { pairValid } from '../core/case-images.mjs';
import { PROJECT_ROOT } from '../config.mjs';

let h;
before(async () => (h = await harness()));
after(async () => h.stop());

const db = () => h.app.db;
const session = (u) => h.app.engine.getSession(USERS[u]);
/** 会話の位置をテストのために直接動かし、その質問を出し直させる（UI で「戻る」を何度も押すのと同じ状態） */
async function moveTo(u, step) {
  const s = session(u);
  s.step = step;
  s.seq += 1;
  h.app.engine.saveSession(s);
  await h.postback(u, 'a=ans&q=-1&v=x'); // 古いボタン扱い → いまの質問を出し直す
}
const setStatus = (key, status) => db().prepare('UPDATE staff_users SET status = ? WHERE line_user_id = ?').run(status, USERS[key]);
/** 失敗したジョブを作る（ビルドを走らせずに再実行の権限を試す） */
function failedJob(post, by) {
  h.app.posts.update(h.app.posts.get(post.id), { status: 'failed', last_error: 'テスト用の失敗' });
  db().prepare(`INSERT INTO jobs (type, post_id, revision, requested_by, status, created_at) VALUES ('publish', ?, ?, ?, 'failed', ?)`).run(post.id, post.revision, by, new Date().toISOString());
}
const jobCount = (id) => db().prepare('SELECT COUNT(*) n FROM jobs WHERE post_id = ?').get(id).n;

test('#1 再実行も通常の掲載と同じ確認: 操作権限・掲載権限・版・許可', async () => {
  const rinPost = await caseToPreview(h, 'rin', { treat: ['カラー'], style: 'ロング' });
  failedJob(rinPost, USERS.rin);
  const n = jobCount(rinPost.id);
  // 他人の投稿IDを知っている、掲載権限のないスタッフ
  await h.postback('kanata', `a=retry&p=${rinPost.id}&r=1`);
  assert.match(h.lastText('kanata'), /操作する権限がありません/);
  // 古い版のボタン
  await h.postback('rin', `a=retry&p=${rinPost.id}&r=0`);
  assert.match(h.lastText('rin'), /古いもの/);
  // 許可が撤回されている
  db().prepare('UPDATE consents SET withdrawn_at = ? WHERE post_id = ?').run(new Date().toISOString(), rinPost.id);
  await h.postback('rin', `a=retry&p=${rinPost.id}&r=1`);
  assert.match(h.lastText('rin'), /許可が撤回されています/);
  db().prepare('UPDATE consents SET withdrawn_at = NULL WHERE post_id = ?').run(rinPost.id);
  // 自分の投稿でも、掲載権限がなければ再実行できない
  const own = await caseToPreview(h, 'kanata', { treat: ['トリートメント'], style: 'ロング' });
  failedJob(own, USERS.kanata);
  await h.postback('kanata', `a=retry&p=${own.id}&r=1`);
  assert.match(h.lastText('kanata'), /掲載は確認できるスタッフが行います/);
  assert.equal(jobCount(rinPost.id), n, '新しいジョブは作られない');
  assert.equal(jobCount(own.id), 1);
});

test('#2 既存記事の改善: 直せる人だけに候補を出し、選んだときも確認する', async () => {
  // aoi の公開中の LINE コラム（版の控えつき）を用意
  const col = h.app.posts.create({ kind: 'column', staff: { userId: USERS.aoi, staffId: 'aoi' }, data: { candidate: { title: 'くせ毛のボブ、乾かし方のこつは？' } } });
  h.app.posts.newRevision(col, { title: 'くせ毛のボブ、乾かし方のこつは？', answer: '根元から乾かします。', sections: [], topics: ['cut'], relatedWorks: [], relatedMenu: [], authorId: 'aoi' }, USERS.aoi);
  h.app.posts.update(h.app.posts.get(col.id), { live_revision: 1, status: 'live' });
  // 掲載権限のない kanata: aoi の記事と同じ問い → 改善の候補は出さない
  await h.postback('kanata', 'a=menu&v=column');
  await h.tap('kanata', '自分でテーマ入力');
  await h.text('kanata', 'くせ毛のボブ、乾かし方のこつは？');
  assert.equal((session('kanata').ctx.cands ?? []).length, 0);
  assert.match(h.lastText('kanata'), /根拠のある候補が見つかりませんでした/);
  // rin が書いた手書き記事（bangs-straight）の改善も kanata には出さない
  await h.tap('kanata', '自分でテーマ入力');
  await h.text('kanata', '前髪だけの縮毛矯正と全体施術、どう選ぶ？');
  assert.ok(!(session('kanata').ctx.cands ?? []).some((c) => c.target?.slug === 'bangs-straight'));
  // 担当の aoi には「既存記事を改善」として出る
  await h.postback('aoi', 'a=menu&v=column');
  await h.tap('aoi', '自分でテーマ入力');
  await h.text('aoi', 'くせ毛のボブ、乾かし方のこつは？');
  const [c] = session('aoi').ctx.cands;
  assert.equal(c.mode, 'update');
  assert.equal(c.target.slug, col.slug);
  await h.tap('aoi', '中止');
  await h.tap('aoi', '続ける');
});

test('#3 キューにある間に失効したら処理しない / 掲載ジョブは開始時に権限を確認', async () => {
  const ev = h.app.platform.postbackEvent(USERS.kanata, 'a=menu&v=case');
  const r = await h.app.platform.deliver([ev]); // 200 の時点では有効
  setStatus('kanata', 'revoked'); // 処理の前に失効
  await h.idle();
  setStatus('kanata', 'active');
  assert.equal(r.status, 200);
  assert.match(h.lastText('kanata'), /投稿権限は終了/);
  assert.equal(db().prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).status, 'refused:revoked');
  assert.notEqual(session('kanata').step, 'c.treat', '会話は始まらない');

  const post = await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'メンズ' });
  h.app.publisher.enqueue('publish', post.id, post.revision, USERS.yuto);
  setStatus('yuto', 'revoked'); // ジョブが動き出す前に失効
  await h.app.publisher.idle();
  setStatus('yuto', 'active');
  const job = db().prepare('SELECT * FROM jobs WHERE post_id = ?').get(post.id);
  assert.equal(job.status, 'failed');
  assert.match(job.log, /権限を確認できません/);
  assert.equal(h.app.posts.get(post.id).live_revision, null);
});

test('#4 画像の本体は、写真を受け付ける段階（許可あり）のときだけ取得する', async () => {
  const client = h.app.client;
  const orig = client.getContent.bind(client);
  let calls = 0;
  client.getContent = async (id) => { calls++; return orig(id); };
  try {
    await h.postback('aoi', 'a=menu&v=drafts'); // 写真の質問ではない
    await h.image('aoi', await testImage());
    assert.equal(calls, 0, '取得しない');
    assert.match(h.lastText('aoi'), /今は写真を受け付けていません/);
    // 許可が未確認で止まった投稿でも取得しない
    await h.postback('aoi', 'a=menu&v=case');
    await h.tap('aoi', 'カット');
    await h.tap('aoi', 'カットで進む');
    await h.tap('aoi', 'ボブ');
    await h.tap('aoi', '許可を確認できていない');
    await h.image('aoi', await testImage());
    assert.equal(calls, 0);
    // 写真の段階なら取得し、一時ファイルは処理後に消す
    await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ボブ' });
    assert.equal(calls, 1);
    assert.deepEqual(readdirSync(h.app.config.incomingDir), []);
    // 取得に失敗しても一時ファイルを残さず、もう一度送るよう案内
    await moveTo('aoi', 'c.after');
    client.getContent = async () => { throw new Error('expired'); };
    await h.image('aoi', await testImage());
    assert.match(h.texts('aoi').at(-2), /写真を受け取れませんでした/);
    assert.deepEqual(readdirSync(h.app.config.incomingDir), []);
  } finally {
    client.getContent = orig;
  }
  await h.tap('aoi', 'あとで');
});

test('#5 遅れて届いた写真は、別の段階（施術前）として保存しない。最後の時刻は保存する', async () => {
  await h.postback('rin', 'a=menu&v=case');
  await h.tap('rin', 'カット');
  await h.tap('rin', 'カットで進む');
  await h.tap('rin', 'ボブ');
  await h.tap('rin', '顔出し可（18歳以上）');
  const sentAt = h.app.platform.ts(); // 仕上がりの段階で送った写真（届くのが遅れる）
  const lateImg = await h.app.platform.imageEvent(USERS.rin, await testImage({ hue: 90 }), sentAt);
  await h.image('rin', await testImage());
  await h.tap('rin', '施術前の写真も送る'); // ここで施術前の段階へ
  assert.match(h.lastText('rin'), /施術前の写真/);
  await h.app.platform.deliver([lateImg]);
  await h.idle();
  const p = h.app.posts.get(session('rin').postId);
  assert.equal(p.data.afterOrder.length, 1);
  assert.equal((p.data.beforeIds ?? []).length, 0, '施術前として保存しない');
  assert.ok(h.texts('rin').some((t) => /遅れて届いた/.test(t)));
  assert.equal(db().prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(lateImg.webhookEventId).status, 'done:late');
  const row = db().prepare('SELECT last_ts, step_ts FROM sessions WHERE line_user_id = ?').get(USERS.rin);
  assert.ok(row.last_ts >= row.step_ts && row.step_ts > sentAt, '時刻を保存');
  await h.tap('rin', 'あとで');
});

test('#6 前後の確認は施術前と表紙の両方の画像IDに結びつく。表紙の変更・「仕上がりだけ」で無効', async () => {
  const post = await caseToPreview(h, 'yuto', { photos: 2, mode: '施術前と仕上がり', before: 1, pair: 'yes' });
  assert.equal(post.data.pair.afterId, post.data.afterOrder[0]);
  assert.equal(pairValid(post.data), true);
  // 表紙を2枚目に変える
  await moveTo('yuto', 'c.afterReview');
  await h.tap('yuto', '表紙を変える');
  await h.tap('yuto', '2枚目');
  let d = h.app.posts.get(post.id).data;
  assert.equal(d.pair.confirmed, null, '確認は無効');
  assert.equal(pairValid(d), false);
  assert.match(h.lastText('yuto'), /1枚目を表紙にしています/, '表紙・切り取りの確認に戻る');
  assert.equal(d.focusChecked.key === d.afterOrder.join(','), false, '並びが変わったので切り取りの確認もやり直し');
  await h.tap('yuto', '表紙・切り取りOK');
  assert.match(h.lastText('yuto'), /同じお客様の、今回の施術の前後/, 'もう一度確認を求める');
  // 「仕上がりだけ」に変えたら施術前とペアを外す
  await moveTo('yuto', 'c.after');
  await h.tap('yuto', '完了（仕上がりだけ）');
  d = h.app.posts.get(post.id).data;
  assert.equal(d.pair, null);
  assert.deepEqual(d.beforeIds, []);
  assert.equal(h.app.posts.images(post.id, 'before').length, 0);
  await h.tap('yuto', 'あとで');
});

test('#7 「後ろ姿のみ」の確認は写真の集合に結びつく。写真が増えたら確認し直す', async () => {
  const post = await caseToPreview(h, 'aoi', { consent: '後ろ姿のみ', treat: ['カット'], style: 'ショート' });
  assert.ok(post.data.backCheck?.key);
  await moveTo('aoi', 'c.after');
  await h.image('aoi', await testImage({ hue: 140 }));
  await h.tap('aoi', '完了（仕上がりだけ）');
  await h.tap('aoi', '表紙・切り取りOK');
  assert.match(h.lastText('aoi'), /後ろ姿のみ/, '確認をもう一度求める');
  await h.tap('aoi', 'あとで');
});

test('#8 顔を隠した画像は上書きしない。反映は版に固定したファイルとハッシュだけを使う', async () => {
  const post = await caseToPreview(h, 'rin', { consent: '顔を隠す', treat: ['カット'], style: 'ボブ', hide: '目元から上をぼかす' });
  const snap = h.app.posts.snapshot(post.id, post.revision);
  const [id] = snap.data.afterOrder;
  const pinned = snap.data.pins[id];
  assert.ok(pinned.path.includes('.hidden-blur-upper-'));
  // 後から別の加工を作っても（会話で「別の隠し方」を選んだ場合など）固定したファイルは変わらない
  const im = db().prepare('SELECT * FROM images WHERE id = ?').get(id);
  const again = await h.app.images.hide(im.clean_path, 'mosaic-face');
  assert.notEqual(again.path, pinned.path);
  assert.ok(existsSync(pinned.path));
  assert.equal(h.app.publisher.filesFor(snap).after[0].path, pinned.path, '反映は固定したファイル');
  // 固定したファイルが書き換えられていたら反映しない
  appendFileSync(pinned.path, Buffer.from([0]));
  assert.throws(() => h.app.publisher.filesFor(snap), /固定した画像が変わっています/);
  await h.tap('rin', '保存');
});

test('#9 版の控えと楽観ロックは同じトランザクション。衝突しても控えが残らず、次の版を作れる', async () => {
  const [p] = h.app.posts.list({ statuses: ['review'], limit: 1 });
  const stale = h.app.posts.get(p.id);
  h.app.posts.update(h.app.posts.get(p.id), { data: { ...p.data, other: 1 } }); // 別の端末の更新
  assert.throws(() => h.app.posts.newRevision(stale, { ...p.draft, title: '衝突' }, USERS.aoi), ConflictError);
  assert.equal(db().prepare('SELECT COUNT(*) n FROM post_revisions WHERE post_id = ? AND revision = ?').get(p.id, p.revision + 1).n, 0, '孤立した控えはない');
  const fresh = h.app.posts.get(p.id);
  h.app.posts.newRevision(fresh, { ...p.draft, title: '最新' }, USERS.aoi);
  assert.equal(h.app.posts.get(p.id).revision, p.revision + 1);
});

test('#10 #11 受け付けたイベントと途中のジョブは、再起動しても失わずに再開する', async () => {
  // 200 を返した直後に落ちた想定: 保存だけして処理しない
  const ev = h.app.platform.postbackEvent(USERS.yuto, 'a=menu&v=drafts');
  const saved = h.app.receiver.persist({ events: [ev] });
  assert.equal(saved.accepted.length, 1);
  assert.equal(db().prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).status, 'pending');
  // 実行中のまま止まった反映ジョブ（依頼者は失効 → 再開後すぐに権限の確認で終わるので、ビルドは走らない）
  const [p] = h.app.posts.list({ statuses: ['review'], limit: 1 });
  const jr = db().prepare(`INSERT INTO jobs (type, post_id, revision, requested_by, status, created_at) VALUES ('publish', ?, ?, ?, 'running', ?)`).run(p.id, p.revision, USERS.revoked, new Date().toISOString());
  mkdirSync(`${h.app.config.stageDir}.next`, { recursive: true });
  const before = h.all('yuto').length;
  // 同じ非公開領域で起動し直す
  const second = await startServers({ dataDir: h.dataDir, port: 0, demoPort: 0, settleMs: 40, astroCacheDir: path.join(PROJECT_ROOT, '.private', 'astro-cache-test') });
  await second.app.receiver.idle();
  await second.app.publisher.idle();
  const row = db().prepare('SELECT status, payload, user_id FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId);
  assert.equal(row.status, 'done');
  assert.equal(row.payload, null, '処理後は本文を消す');
  assert.equal(row.user_id, null);
  assert.ok(h.all('yuto').length > before, '再開した処理の返信');
  const job = db().prepare('SELECT * FROM jobs WHERE id = ?').get(jr.lastInsertRowid);
  assert.equal(job.status, 'failed', 'ジョブは列に戻って最後まで動いた');
  assert.match(job.log, /権限を確認できません/);
  assert.ok(!existsSync(`${h.app.config.stageDir}.next`), '作りかけを片付けた');
  // 同じイベントの再送は重複として扱う
  const n = h.all('yuto').length;
  await second.app.platform.deliver([ev]);
  await second.app.receiver.idle();
  assert.equal(h.all('yuto').length, n, '再送には返信しない');
  await second.stop();
});

test('#12 許可を撤回したら、デモ配信は取り下げの反映を待たずにページと画像を止める', async () => {
  const post = await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ボブ' });
  const dist = h.app.config.distDir;
  mkdirSync(path.join(dist, 'works', post.slug), { recursive: true });
  mkdirSync(path.join(dist, '_astro'), { recursive: true });
  writeFileSync(path.join(dist, 'works', post.slug, 'index.html'), '<h1>case</h1>');
  writeFileSync(path.join(dist, '_astro', `${post.id.toLowerCase()}-r1-a1.abc.webp`), 'x');
  writeFileSync(path.join(dist, 'index.html'), '<h1>top</h1>');
  const base = h.app.config.demoBase;
  assert.equal((await fetch(`${base}/works/${post.slug}`)).status, 200);
  db().prepare('UPDATE consents SET withdrawn_at = ? WHERE post_id = ?').run(new Date().toISOString(), post.id);
  assert.equal((await fetch(`${base}/works/${post.slug}`)).status, 410);
  assert.equal((await fetch(`${base}/works/${post.slug}/`)).status, 410);
  assert.equal((await fetch(`${base}/_astro/${post.id.toLowerCase()}-r1-a1.abc.webp`)).status, 410);
  assert.equal((await fetch(`${base}/`)).status, 200, 'ほかのページは配信を続ける');
  await h.tap('aoi', '保存');
});

test('#13 担当を変えると posts.staff_id も変わる（入力者はそのまま）', async () => {
  const post = await caseToPreview(h, 'kanata', { treat: ['トリートメント'], style: 'ロング', staff: 'りん' });
  const p = h.app.posts.get(post.id);
  assert.equal(p.data.staffId, 'rin');
  assert.equal(p.staff_id, 'rin');
  assert.equal(p.input_staff_id, 'kanata');
  assert.equal(p.input_user_id, USERS.kanata);
  assert.ok(h.app.posts.list({ staffId: 'rin', statuses: ['review'] }).some((x) => x.id === post.id), '担当の一覧に出る');
  await h.tap('kanata', '保存');
});

/** 寸法だけ巨大な PNG（ヘッダーは正しく、画素データは無い） */
function hugePng(w, hgt) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(hgt, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.alloc(64))), chunk('IEND', Buffer.alloc(0))]);
}

test('#14 解凍爆弾: 全体をデコードする前に寸法と総画素数で断る', async () => {
  await h.postback('yuto', 'a=menu&v=case');
  await h.tap('yuto', 'カット');
  await h.tap('yuto', 'カットで進む');
  await h.tap('yuto', 'メンズ');
  await h.tap('yuto', '顔出し可（18歳以上）');
  const id = session('yuto').postId;
  const t0 = Date.now();
  await h.image('yuto', hugePng(30000, 30000)); // 9億画素（展開すると約2.7GB）
  assert.match(h.texts('yuto').at(-2), /大きすぎます/);
  await h.image('yuto', hugePng(8000, 8000)); // 1辺は範囲内でも総画素数（6400万）で断る
  assert.match(h.texts('yuto').at(-2), /大きすぎます/);
  assert.ok(Date.now() - t0 < 5000, 'デコードせずにすぐ断る');
  assert.equal(h.app.posts.images(id).length, 0);
  await h.tap('yuto', 'あとで');
});

test('#15 文字の「掲載」は、そのユーザーに最後に見せた版に対して効く', async () => {
  const post = await caseToPreview(h, 'rin', { treat: ['パーマ'], style: 'ミディアム' });
  assert.deepEqual(session('rin').ctx.shown, { postId: post.id, revision: 1 });
  // 別の端末で版2ができた（rin はまだ版1しか見ていない）
  const p = h.app.posts.get(post.id);
  h.app.posts.newRevision(p, { ...p.draft, title: '別の端末で直したタイトル' }, USERS.aoi);
  await h.text('rin', '掲載');
  assert.ok(h.texts('rin').some((t) => t.includes('古い版（版1）')));
  assert.equal(jobCount(post.id), 0, '見ていない版は掲載しない');
  assert.deepEqual(session('rin').ctx.shown, { postId: post.id, revision: 2 }, '最新の版を見せ直した');
  await h.text('rin', '保存');
});
