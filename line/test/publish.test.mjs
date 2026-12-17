/**
 * デモ反映（実際に astro build を走らせる・時間がかかる）:
 *  - 端から端まで: 事例を投稿 → 掲載 → 生成された HTML の内容が DB の版と一致 → デモ配信で開ける
 *  - 二重押しでもジョブは1本
 *  - 事例からコラム → 掲載（関連事例のリンク）
 *  - 反映失敗 → 前回の成功版が残る → 再実行で反映確認済み
 *  - 取り下げ（コラム）と許可の撤回（事例: 一覧・関連・写真から外れ、原本・派生画像を削除）
 *  - リポジトリの src/content と dist/ には書き込まない
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { harness, USERS } from './helpers.mjs';
import { caseToPreview, publishAndWait } from './flows.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { recordWithdrawal, currentEpoch, distEpoch } from '../core/revocation.mjs';
import { tx } from '../db.mjs';

let h;
const state = {};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const distFile = (...p) => path.join(h.app.config.distDir, ...p, 'index.html');
const srcSnapshot = () => readdirSync(path.join(PROJECT_ROOT, 'src/content/works')).concat(readdirSync(path.join(PROJECT_ROOT, 'src/content/journal'))).sort().join(',');

before(async () => {
  h = await harness();
  state.src = srcSnapshot();
});
after(async () => h.stop());

test('端から端まで: 事例（カット＋カラー・仕上がり2枚・施術前と比較）を掲載し、生成HTMLが DB の版と一致する', { timeout: 600_000 }, async () => {
  h.app.config.markDemo = false; // 比較表示（実例かつ確認済みペア）まで確かめるため、この検証だけ isDemo を外す
  const post = await caseToPreview(h, 'aoi', { photos: 2, mode: '施術前と仕上がり', before: 1, pair: 'yes', angle: 'same' });
  await h.tap('aoi', '掲載する');
  await h.tap('aoi', '掲載する').catch(() => {}); // 二重押し（ボタンは同じ版）
  await h.app.publisher.idle();
  await h.idle();
  h.app.config.markDemo = true;
  assert.equal(h.app.db.prepare(`SELECT COUNT(*) n FROM jobs WHERE post_id = ? AND type = 'publish'`).get(post.id).n, 1, '二重押しでもジョブは1本');
  const p = h.app.posts.get(post.id);
  assert.equal(p.status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ?').get(post.id)?.log ?? '');
  assert.equal(p.live_revision, 1);
  const done = h.texts('aoi').find((t) => t.startsWith('デモ反映済み（版1）'));
  assert.ok(done, '確認できてから「デモ反映済み」を通知');
  const url = done.match(/http\S+/)[0];
  assert.equal(url, `${h.app.config.demoBase}/works/${p.slug}`);

  // 生成された HTML と DB の版の照合
  const snap = h.app.posts.snapshot(p.id, 1);
  const html = readFileSync(distFile('works', p.slug), 'utf8');
  assert.ok(html.includes(`>${esc(snap.draft.title)}<`) || html.includes(esc(snap.draft.title)), 'タイトル');
  assert.ok(html.includes(esc(snap.draft.lead)), '要約');
  assert.ok(html.includes(esc(snap.draft.judgment)), '担当の判断');
  assert.ok(html.includes(esc(snap.draft.request)), 'ご希望');
  assert.ok(html.includes(esc(snap.draft.care)), 'お手入れ');
  assert.ok(html.includes('¥14,850〜'), '担当が承認した料金');
  assert.match(html.replace(/<[^>]+>/g, ''), /約\s*150\s*分/, '承認した時間（テンプレートの組み方に依らず、文字として）');
  assert.ok(html.includes('水野 あおい'), '担当');
  assert.ok(html.includes(`/_astro/${p.id.toLowerCase()}-r1-a1.`) && html.includes(`/_astro/${p.id.toLowerCase()}-r1-a2.`), '版1の写真2枚');
  assert.ok(html.includes('data-ba') && html.includes('data-slider="yes"'), '確認済み・同角度のペアだけ比較（スライダー可）');
  assert.ok(html.includes(`/_astro/${p.id.toLowerCase()}-r1-b1.`), '施術前の写真');
  // 一覧からもつながる
  assert.ok(readFileSync(distFile('works'), 'utf8').includes(`href="/works/${p.slug}"`), '事例一覧に載る');
  // デモ配信で開ける
  const res = await fetch(url);
  assert.equal(res.status, 200);
  assert.ok((await res.text()).includes(esc(snap.draft.title)));
  // 公開した Markdown は stage にだけある
  const md = readFileSync(path.join(h.app.config.stageDir, 'content/works', `${p.slug}.md`), 'utf8');
  assert.match(md, /origin: "line"/);
  assert.match(md, /revision: 1/);
  assert.match(md, /pairConfirmed":true/);
  assert.match(md, /"pairKind":"confirmed-same-person"/, '実運用の比較（異なる前後写真・担当の確認あり）と明記');
  state.case = p;
});

test('比較のデモ経路: 同じ原本を前後に使った表示確認は demo-same-source として隔離ビルドにだけ出る', { timeout: 600_000 }, async () => {
  const { testImage } = await import('./helpers.mjs');
  const same = await testImage({ hue: 120 });
  const post = await caseToPreview(h, 'rin', { treat: ['カット'], style: 'ボブ', mode: '施術前と仕上がり', before: 1, pair: 'yes', angle: 'same', image: same, beforeImage: same });
  await publishAndWait(h, 'rin');
  const p = h.app.posts.get(post.id);
  assert.equal(p.status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ? ORDER BY id DESC').get(post.id)?.log ?? '');
  const md = readFileSync(path.join(h.app.config.stageDir, 'content/works', `${p.slug}.md`), 'utf8');
  assert.match(md, /isDemo: true/);
  assert.match(md, /"pairKind":"demo-same-source"/);
  assert.match(md, /実際の施術前ではありません/, 'デモの比較と分かる代替テキスト');
  const html = readFileSync(distFile('works', p.slug), 'utf8');
  assert.ok(html.includes('data-ba'), '隔離ビルドでは表示確認として比較を出す');
  // 後片付け（ほかの試験の数を変えない）
  h.app.publisher.enqueue('takedown', p.id, null, USERS.rin);
  await h.app.publisher.idle();
  await h.idle();
});

test('事例からコラム: 「この施術の判断をコラムにする」→ 掲載。関連事例へのリンクと版のしるし', { timeout: 600_000 }, async () => {
  await h.tap('aoi', 'この施術の判断をコラムにする');
  assert.match(h.lastText('aoi'), /^候補 1件/);
  await h.tap('aoi', '1を選ぶ');
  assert.match(h.lastText('aoi'), /ひとことで答えるなら/, '答えの材料が無いので一問だけ聞く');
  await h.text('aoi', 'アッシュ寄りの色にするのは、赤みが出やすい髪の方です。');
  // R4-C: 足りない材料の質問（最大3問）が続けば、残りは「答えずに進む」
  if (/（答えなくても進めます）/.test(h.lastText('aoi'))) await h.tap('aoi', '答えずに進む');
  const id = h.app.engine.getSession(USERS.aoi).postId;
  await h.tap('aoi', '説明を補う');
  await h.text('aoi', '明るさを大きく上げたい方には、ブリーチの相談からはじめます。');
  const post = h.app.posts.get(id);
  assert.equal(post.draft.answer, 'アッシュ寄りの色にするのは、赤みが出やすい髪の方です。');
  assert.deepEqual(post.draft.relatedWorks, [state.case.slug]);
  assert.equal(h.app.posts.get(id).revision, 2);
  await publishAndWait(h, 'aoi');
  const p = h.app.posts.get(id);
  assert.equal(p.status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ? ORDER BY id DESC').get(id)?.log ?? '');
  const html = readFileSync(distFile('journal', p.slug), 'utf8');
  assert.ok(html.includes(esc(p.draft.title)));
  assert.ok(html.includes(esc(p.draft.answer)));
  assert.ok(html.includes(`trunk-line post=${p.id} rev=2 `), '版のしるし（補足後の版2）');
  assert.ok(html.includes(`href="/works/${state.case.slug}"`), '関連事例へのリンク');
  assert.ok(html.includes('明るさを大きく上げたい方には'), '補足の答え');
  // 事例ページにも「この施術に関するコラム」として戻りのリンクが出る
  assert.ok(readFileSync(distFile('works', state.case.slug), 'utf8').includes(`href="/journal/${p.slug}"`));
  state.column = p;
});

test('反映失敗からの再実行: 失敗しても前回の成功版が残り、「再実行」で反映確認済みになる', { timeout: 600_000 }, async () => {
  const before = readFileSync(distFile('works', state.case.slug), 'utf8');
  const post = await caseToPreview(h, 'rin', { treat: ['パーマ'], style: 'ロング', photos: 1 });
  h.app.publisher.forceBuildFailure = true;
  try {
    await publishAndWait(h, 'rin');
  } finally {
    h.app.publisher.forceBuildFailure = false;
  }
  let p = h.app.posts.get(post.id);
  assert.equal(p.status, 'failed');
  assert.match(p.last_error, /astro build が失敗しました/);
  assert.match(h.lastText('rin'), /反映できませんでした（版1）。デモ環境は前の状態のまま残っています/);
  assert.equal(readFileSync(distFile('works', state.case.slug), 'utf8'), before, '前回の成功版の出力は変わらない');
  assert.ok(!existsSync(distFile('works', p.slug)), '失敗した版は出ていない');
  assert.ok(!existsSync(`${h.app.config.stageDir}.next`) && !existsSync(`${h.app.config.distDir}.next`), '作りかけは片付ける');
  // 再実行
  await h.tap('rin', '再実行');
  await h.app.publisher.idle();
  await h.idle();
  p = h.app.posts.get(post.id);
  assert.equal(p.status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ? ORDER BY id DESC').get(post.id)?.log ?? '');
  assert.ok(existsSync(distFile('works', p.slug)));
  assert.ok(existsSync(distFile('works', state.case.slug)), 'ほかの公開中の投稿も残っている');
  assert.match(h.lastText('rin'), /^デモ反映済み（版1）/);
  // 再実行ボタンをもう一度押しても何もしない
  await h.postback('rin', `a=retry&p=${p.id}&r=1`);
  assert.match(h.lastText('rin'), /再実行の必要はありません/);
  state.perm = p;
});

test('公開後の修正: 新しい版を掲載すると、ページが新しい版に置き換わる', { timeout: 600_000 }, async () => {
  await h.postback('rin', 'a=menu&v=manage');
  const list = h.lastText('rin').split('\n');
  await h.tap('rin', String(list.findIndex((l) => l.includes(state.perm.draft.title))));
  await h.tap('rin', '内容を直す');
  await h.tap('rin', 'お手入れ');
  await h.text('rin', '乾かすときは、毛先を手のひらで包むようにします。');
  const mid = h.app.posts.get(state.perm.id);
  assert.equal(mid.revision, 2);
  assert.equal(mid.live_revision, 1, '確認前は版1のまま公開');
  await publishAndWait(h, 'rin');
  const p = h.app.posts.get(state.perm.id);
  assert.equal(p.live_revision, 2);
  const html = readFileSync(distFile('works', p.slug), 'utf8');
  assert.ok(html.includes('毛先を手のひらで包むように'));
  assert.ok(html.includes(`/_astro/${p.id.toLowerCase()}-r2-a1.`) && !html.includes(`${p.id.toLowerCase()}-r1-a1.`), '版2のしるしに置き換わる');
});

test('同じ写真を別の事例でも使う: ビルドが画像を1つにまとめても、内容（SHA-256）で版の写真を確かめて反映できる', { timeout: 600_000 }, async () => {
  const { testImage } = await import('./helpers.mjs');
  const same = await testImage({ hue: 300 });
  const a = await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ボブ', image: same });
  await publishAndWait(h, 'aoi');
  const b = await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'メンズ', image: same });
  await publishAndWait(h, 'yuto');
  for (const p of [a, b]) assert.equal(h.app.posts.get(p.id).status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ? ORDER BY id DESC').get(p.id)?.log ?? '');
  // 後片付け: ほかの試験の数を変えないよう、この2件は取り下げる
  for (const [u, p] of [['aoi', a], ['yuto', b]]) {
    h.app.publisher.enqueue('takedown', p.id, null, USERS[u]);
  }
  await h.app.publisher.idle();
  await h.idle();
});

test('取り下げ（コラム）: ページが消え、事例ページの関連コラムからも外れる', { timeout: 600_000 }, async () => {
  await h.postback('aoi', 'a=menu&v=manage');
  const list = h.lastText('aoi').split('\n');
  await h.tap('aoi', String(list.findIndex((l) => l.includes(state.column.draft.title))));
  await h.tap('aoi', '取り下げる');
  await h.tap('aoi', '取り下げる');
  await h.app.publisher.idle();
  await h.idle();
  const p = h.app.posts.get(state.column.id);
  assert.equal(p.status, 'withdrawn');
  assert.equal(p.live_revision, null);
  assert.ok(!existsSync(distFile('journal', p.slug)));
  assert.ok(!readFileSync(distFile('works', state.case.slug), 'utf8').includes(`/journal/${p.slug}`));
  assert.match(h.lastText('aoi'), /デモから取り下げました/);
});

test('許可の撤回（事例）: 一覧・関連・サムネイル・配信画像から外し、原本と派生画像を削除。同意記録は撤回日時つきで残す', { timeout: 600_000 }, async () => {
  const p0 = h.app.posts.get(state.case.id);
  const img = h.app.posts.images(p0.id)[0];
  const mediaUrl = h.app.mediaUrl(img.id);
  assert.equal((await fetch(mediaUrl)).status, 200);
  await h.postback('aoi', 'a=menu&v=manage');
  const list = h.lastText('aoi').split('\n');
  await h.tap('aoi', String(list.findIndex((l) => l.includes(state.case.draft.title))));
  await h.tap('aoi', '許可の撤回');
  await h.tap('aoi', '撤回を記録して取り下げる');
  assert.equal((await fetch(mediaUrl)).status, 410, '撤回の時点で確認用の画像配信も止める');
  await h.app.publisher.idle();
  await h.idle();
  const p = h.app.posts.get(state.case.id);
  assert.equal(p.status, 'withdrawn');
  assert.ok(!existsSync(distFile('works', p.slug)));
  const dist = h.app.config.distDir;
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));
  const files = walk(dist);
  assert.ok(!files.some((f) => f.includes(p.id.toLowerCase())), '画像ファイルも出力に残らない');
  for (const f of files.filter((x) => x.endsWith('.html'))) assert.ok(!readFileSync(f, 'utf8').includes(`/works/${p.slug}`), `${path.relative(dist, f)} に残っていない`);
  assert.ok(!existsSync(path.join(h.app.config.uploadsDir, p.id)), '原本を削除');
  assert.ok(!existsSync(path.join(h.app.config.derivedDir, p.id)), '派生画像を削除');
  const c = h.app.posts.consent(p.id);
  assert.ok(c.withdrawn_at, '同意記録は撤回日時つきで残る');
  assert.match(h.lastText('aoi'), /写真の原本と加工画像も削除しました/);
  // ほかの公開中の投稿は残る
  assert.ok(existsSync(distFile('works', state.perm.slug)));
});

const walkFiles = (d) => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walkFiles(path.join(d, n)) : [path.join(d, n)]));

test('撤回後の再ビルドが失敗: 古い出力を配り続けず、事例のページ・画像は 410、一覧・関連・スタッフ・sitemap からも外して配る。成功したら通常配信に戻る', { timeout: 600_000 }, async () => {
  const post = await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ショート', request: '襟足をすっきりさせたい。' });
  await publishAndWait(h, 'aoi');
  const p0 = h.app.posts.get(post.id);
  assert.equal(p0.status, 'live');
  const dist = h.app.config.distDir;
  const base = h.app.config.demoBase;
  const title = esc(h.app.posts.snapshot(p0.id, 1).draft.title);
  const img = walkFiles(path.join(dist, '_astro')).map((f) => path.basename(f)).find((f) => f.startsWith(`${p0.id.toLowerCase()}-`));
  assert.ok(img, '反映済みの出力に事例の画像がある');
  // 点検: 古い出力のどこに事例が出ているか（一覧・関連枠・スタッフ・カテゴリ・sitemap・JSON）
  const holders = walkFiles(dist).filter((f) => /\.(html|xml|json|txt)$/.test(f) && readFileSync(f, 'utf8').includes(`/works/${p0.slug}`)).map((f) => path.relative(dist, f).split(path.sep).join('/'));
  assert.ok(holders.includes('works/index.html'), '一覧に載っている');
  state.revokedHolders = holders;

  h.app.publisher.forceBuildFailure = true;
  try {
    await h.postback('aoi', 'a=menu&v=manage');
    const list = h.lastText('aoi').split('\n');
    await h.tap('aoi', String(list.findIndex((l) => l.includes(h.app.posts.snapshot(p0.id, 1).draft.title))));
    await h.tap('aoi', '許可の撤回');
    await h.tap('aoi', '撤回を記録して取り下げる');
    await h.app.publisher.idle();
    await h.idle();
  } finally {
    h.app.publisher.forceBuildFailure = false;
  }
  let p = h.app.posts.get(post.id);
  assert.equal(p.status, 'failed', '取り下げの再ビルドは失敗');
  assert.ok(distEpoch(h.app.db) < currentEpoch(h.app.db), '配信中の出力は撤回より古い');
  assert.match(h.lastText('aoi'), /取り下げできませんでした。撤回した事例のページと写真は配信を止めたままです/);
  // 事例のページと画像: 410（ファイルも配信中の出力から消した）
  assert.equal((await fetch(`${base}/works/${p.slug}`)).status, 410);
  assert.equal((await fetch(`${base}/_astro/${img}`)).status, 410);
  assert.ok(!existsSync(path.join(dist, 'works', p.slug)) && !existsSync(path.join(dist, '_astro', img)), '配信中の出力からページと画像のファイルを削除');
  // ほかのページ: 撤回した事例を外した写しを配る（取り除けなければ 503）
  for (const rel of [...holders, 'sitemap.xml', 'index.html']) {
    const url = `${base}/${rel.replace(/index\.html$/, '')}`;
    const res = await fetch(url);
    const body = await res.text();
    if (res.status === 503) continue;
    assert.equal(res.status, 200, rel);
    assert.ok(!body.includes(`/works/${p.slug}`) && !body.includes(`${p.id.toLowerCase()}-`), `${rel}: リンク・画像が残っていない`);
    assert.ok(!body.includes(title), `${rel}: タイトルが残っていない`);
  }
  const listRes = await fetch(`${base}/works`);
  assert.equal(listRes.headers.get('x-trunk-guard'), 'sanitized', '一覧は撤回した事例を外した写し');
  assert.equal(listRes.headers.get('cache-control'), 'no-store');
  // 再実行: きれいなビルドが成功したら通常の配信に戻る
  await h.tap('aoi', '再実行');
  await h.app.publisher.idle();
  await h.idle();
  p = h.app.posts.get(post.id);
  assert.equal(p.status, 'withdrawn');
  assert.equal(distEpoch(h.app.db), currentEpoch(h.app.db));
  const after = await fetch(`${base}/works`);
  assert.equal(after.headers.get('x-trunk-guard'), null, '写しではなく出力そのもの');
  assert.ok(!(await after.text()).includes(`/works/${p.slug}`));
  for (const f of walkFiles(dist).filter((x) => /\.(html|xml|json)$/.test(x))) assert.ok(!readFileSync(f, 'utf8').includes(`/works/${p.slug}`), path.relative(dist, f));
  assert.ok(!existsSync(path.join(h.app.config.uploadsDir, p.id)), '原本を削除');
});

test('撤回前に始まったビルドが撤回後に終わっても、撤回した事例を復活させない（世代を比べて作り直す）', { timeout: 600_000 }, async () => {
  const a = await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ボブ', request: '首元を軽く見せたい。' });
  await publishAndWait(h, 'aoi');
  assert.equal(h.app.posts.get(a.id).status, 'live');
  const b = await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'メンズ' });
  let fired = false;
  h.app.publisher.hooks.beforeSwap = (job) => {
    if (fired || job.post_id !== b.id) return;
    fired = true;
    // B のビルドが終わって入れ替える直前に、A の許可が撤回された（A は B のビルドに含まれている）
    tx(h.app.db, () => {
      recordWithdrawal(h.app.db, a.id, new Date().toISOString());
      h.app.publisher.enqueue('takedown', a.id, null, USERS.aoi);
    });
  };
  try {
    await publishAndWait(h, 'yuto');
  } finally {
    h.app.publisher.hooks.beforeSwap = undefined;
  }
  assert.ok(fired);
  const pb = h.app.posts.get(b.id);
  assert.equal(pb.status, 'live', h.app.db.prepare('SELECT log FROM jobs WHERE post_id = ? ORDER BY id DESC').get(b.id)?.log ?? '');
  assert.ok(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'publish.requeued' AND post_id = ? AND detail LIKE '%世代%'`).get(b.id).n >= 1, '世代が変わったので作り直した');
  const dist = h.app.config.distDir;
  assert.ok(existsSync(distFile('works', pb.slug)));
  for (const f of walkFiles(dist).filter((x) => /\.(html|xml|json)$/.test(x))) assert.ok(!readFileSync(f, 'utf8').includes(`/works/${a.slug}`), `${path.relative(dist, f)} に撤回した事例が残っていない`);
  assert.ok(!walkFiles(dist).some((f) => path.basename(f).startsWith(`${a.id.toLowerCase()}-`)));
  assert.equal(h.app.posts.get(a.id).status, 'withdrawn');
  assert.equal(distEpoch(h.app.db), currentEpoch(h.app.db));
});

test('レビュー#3: ビルド中に依頼者が失効したら、反映（入れ替え）しない', { timeout: 600_000 }, async () => {
  const post = await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'メンズ' });
  await h.tap('yuto', '掲載する'); // ジョブは動き出している
  h.app.db.prepare('UPDATE staff_users SET status = ? WHERE line_user_id = ?').run('revoked', USERS.yuto);
  try {
    await h.app.publisher.idle();
    await h.idle();
  } finally {
    h.app.db.prepare('UPDATE staff_users SET status = ? WHERE line_user_id = ?').run('active', USERS.yuto);
  }
  const p = h.app.posts.get(post.id);
  assert.equal(p.status, 'failed');
  assert.equal(p.live_revision, null);
  assert.match(p.last_error, /権限を確認できません/);
  assert.ok(!existsSync(distFile('works', p.slug)), '反映していない');
  assert.ok(existsSync(distFile('works', state.perm.slug)), '前回の成功版は残る');
});

test('レビュー#12: ビルド中に許可が撤回されたら、その事例は反映しない（入れ替え直前に確認して作り直す）', { timeout: 600_000 }, async () => {
  const post = await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ショート' });
  await h.tap('aoi', '掲載する');
  h.app.db.prepare('UPDATE consents SET withdrawn_at = ? WHERE post_id = ?').run(new Date().toISOString(), post.id);
  assert.equal((await fetch(`${h.app.config.demoBase}/works/${post.slug}`)).status, 410, '撤回した時点で配信を止める');
  await h.app.publisher.idle();
  await h.idle();
  const p = h.app.posts.get(post.id);
  assert.equal(p.live_revision, null, '反映済みにならない');
  assert.notEqual(p.status, 'live');
  assert.ok(!existsSync(distFile('works', p.slug)), '撤回した事例のページは出ない');
  assert.ok(!h.texts('aoi').some((t) => t.startsWith('デモ反映済み') && t.includes(p.slug)), '成功の通知を出さない');
  assert.ok(existsSync(distFile('works', state.perm.slug)), 'ほかの公開中の投稿は残る');
});

test('リポジトリの src/content を変えず、dist/ に LINE 投稿を入れない', () => {
  assert.equal(srcSnapshot(), state.src);
  assert.ok(!srcSnapshot().includes('line-'));
  // dist/ は並行作業（リポジトリの pnpm build など）で更新されうるので、更新時刻ではなく中身で確かめる:
  // LINE 投稿のページ・版のしるし・画像が1つも入っていないこと
  const dist = path.join(PROJECT_ROOT, 'dist');
  if (existsSync(dist)) {
    const walk = (d) => readdirSync(d).flatMap((n) => (statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : [path.join(d, n)]));
    const files = walk(dist);
    assert.ok(!files.some((f) => /[\\/]works[\\/]line-|[\\/]journal[\\/]line-q-|[\\/]_astro[\\/]p[0-9a-f]{10}-r\d+-/.test(f)), 'LINE 投稿のページ・画像がない');
    for (const f of files.filter((x) => x.endsWith('.html'))) assert.ok(!readFileSync(f, 'utf8').includes('trunk-line post='), `${path.relative(dist, f)} に版のしるしがない`);
  }
});
