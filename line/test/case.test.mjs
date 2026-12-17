/**
 * 施術事例の会話: 複合施術、Afterのみ、未許諾（未確認で停止）、未成年、別人・未確認ペア、
 * 二重送信・古いボタン、画像の検証とメタデータ除去、顔を隠す加工、AI失敗（入力保持）、同時更新、権限。
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, testImage, USERS } from './helpers.mjs';
import { caseToPreview } from './flows.mjs';
import { sharp } from '../core/images.mjs';
import { workMarkdown } from '../core/markdown.mjs';
import { proposeMenu } from '../site-data.mjs';
import { extraQuestions } from '../core/questions.mjs';
import { publishProblem } from '../core/flows/manage.mjs';
import { ConflictError } from '../core/posts.mjs';
import { hideApprovalValid } from '../core/case-images.mjs';

let h;
before(async () => (h = await harness()));
after(async () => h.stop());

const session = (u) => h.app.engine.getSession(USERS[u]);

test('複合施術（カット＋カラー）: 1つの事例・主施術の変更・追加質問の絞り込み・料金の候補', async () => {
  await h.postback('aoi', 'a=menu&v=case');
  await h.tap('aoi', 'カラー');
  await h.tap('aoi', 'カット');
  assert.ok(h.findButton('aoi', 'カラー＋カットで進む'), '「カラー＋カットで進む」を表示');
  await h.tap('aoi', '主な施術を変える');
  await h.tap('aoi', 'カット');
  assert.ok(h.findButton('aoi', 'カット＋カラーで進む'), '主施術を入れ替えられる');
  const id = session('aoi').postId;
  // 残りは共通の手順で
  await h.tap('aoi', 'カット＋カラーで進む');
  await h.tap('aoi', 'ボブ');
  await h.tap('aoi', '顔出し可');
  await h.tap('aoi', 'いいえ');
  await h.tap('aoi', '仕上がりだけ');
  await h.image('aoi', await testImage());
  await h.tap('aoi', '写真はこれで完了');
  await h.tap('aoi', 'あおい（自分）');
  await h.text('aoi', '結べる長さを残したい。赤みが気になる。');
  const asked = [];
  for (const a of ['後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。', '赤みを抑えるアッシュ寄りのベージュ。ブリーチはなし。', '根元から乾かすだけで内に入ります。']) {
    asked.push(h.lastText('aoi'));
    await h.text('aoi', a);
  }
  assert.match(asked[0], /どこまで切り/);
  assert.match(asked[1], /選んだ色と、ブリーチの有無/);
  assert.match(asked[2], /家での仕上げ/);
  assert.match(h.lastText('aoi'), /どんな悩みの方に/, '十分な答えがあるので「工夫」の質問は省く');
  await h.tap('aoi', '赤み・色落ち');
  await h.tap('aoi', 'これで進む');
  assert.match(h.lastText('aoi'), /カット、カラー（全体）[\s\S]*¥14,850〜[\s\S]*約150分/);
  await h.tap('aoi', 'この内容で載せる');
  const post = h.app.posts.get(id);
  assert.equal(post.kind, 'case');
  assert.deepEqual(post.data.treatments, ['cut', 'color']);
  assert.equal(post.status, 'review');
  assert.equal(post.revision, 1);
  assert.equal(post.input_staff_id, 'aoi', '入力者');
  assert.equal(post.data.staffId, 'aoi', '担当者');
  // AI（模擬）は入力を並べ替えるだけ
  const d = post.draft;
  assert.equal(d.judgment, '後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。赤みを抑えるアッシュ寄りのベージュ。ブリーチはなし。');
  assert.equal(d.care, '根元から乾かすだけで内に入ります。');
  assert.ok(!/歳|代の|住|効果|治|監修|口コミ|お客様の声/.test(JSON.stringify(d)), '年齢・住所・効果・声などを作らない');
  // プレビューURL
  const url = h.texts('aoi').find((t) => t.includes('/preview/')).match(/http\S+/)[0];
  const html = await (await fetch(url)).text();
  assert.ok(html.includes(d.title) && html.includes('¥14,850〜') && html.includes('水野 あおい'));
  assert.equal((await fetch(url.replace(/t=\w+/, 't=bad'))).status, 403, '署名のないプレビューは見られない');
});

test('追加質問と料金の単体: 既回答の省略・二重加算しない', () => {
  assert.equal(extraQuestions({ treatments: ['cut'] }).length, 2, 'カットのみ: 1問 + 朝のセット');
  const qs = extraQuestions({ treatments: ['color', 'bleach', 'cut'] });
  assert.equal(qs.length, 3);
  assert.doesNotMatch(qs[0].text, /ブリーチの有無/, 'ブリーチを選んでいれば有無は聞かない');
  assert.doesNotMatch(extraQuestions({ treatments: ['color'], request: 'ブリーチなしで明るく' })[0].text, /ブリーチの有無/, 'ご希望で答えていれば聞かない');
  const p = proposeMenu(['color', 'bleach'], 'long');
  assert.deepEqual(p.menu, ['グラデーション・ハイライト'], 'カラー＋ブリーチを重ねて数えない');
  assert.equal(proposeMenu(['cut', 'cut'], 'mens').menu.length, 1);
  assert.equal(proposeMenu(['other'], 'bob').price, null, '不明なら金額を出さない');
});

test('Afterのみ: 施術前なし。比較も欠損枠も出さない', async () => {
  const post = await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'メンズ', photos: 2 });
  assert.equal(post.data.mode, 'after');
  assert.equal(post.data.afterOrder.length, 2);
  assert.equal(post.data.pair ?? null, null);
  const md = workMarkdown({ post, snap: { draft: post.draft, data: post.data }, revision: 1, images: { after: [{ rel: 'a.jpg', alt: 'a' }, { rel: 'b.jpg', alt: 'b' }] }, isDemo: true });
  assert.doesNotMatch(md, /before:/);
  assert.match(md, /menu: \["メンズカット"\]/);
  assert.equal(publishProblem(h.app, post), null);
});

test('未許諾: 「未確認」は写真の前で止め、下書きに保存。写真は受け付けない。あとで再開できる', async () => {
  await h.postback('rin', 'a=menu&v=case');
  await h.tap('rin', 'カラー');
  await h.tap('rin', 'カラーで進む');
  await h.tap('rin', 'ロング');
  await h.tap('rin', '未確認');
  assert.match(h.lastText('rin'), /許可が確認できるまで、写真は受け付けません/);
  const id = h.app.db.prepare(`SELECT id FROM posts WHERE input_user_id = ? ORDER BY created_at DESC LIMIT 1`).get(USERS.rin).id;
  await h.image('rin', await testImage());
  assert.match(h.lastText('rin'), /今は写真を受け付けていません/);
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM images WHERE post_id = ?').get(id).n, 0);
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM consents WHERE post_id = ?').get(id).n, 0, '未確認は同意として記録しない');
  // 掲載はできない（質問の途中）
  const post = h.app.posts.get(id);
  assert.equal(post.status, 'draft');
  await h.postback('rin', `a=cmd&p=${id}&r=0&v=publish`);
  assert.match(h.lastText('rin'), /質問がまだ終わっていないため、掲載できません/);
  // 下書きから再開 → 許可の質問に戻る
  await h.postback('rin', 'a=menu&v=drafts');
  assert.match(h.lastText('rin'), /下書き・許可待ち/);
  await h.tap('rin', '1');
  await h.tap('rin', '続きから');
  assert.match(h.lastText('rin'), /許可はどこまで確認/);
  await h.tap('rin', '顔出し可');
  assert.match(h.lastText('rin'), /18歳未満/);
});

test('未成年: 保護者の確認が「まだ」なら止める。確認できたら同意を記録（目的・確認者・日時）', async () => {
  await h.postback('rin', 'a=menu&v=case');
  await h.tap('rin', 'カット');
  await h.tap('rin', 'カットで進む');
  await h.tap('rin', 'キッズ');
  await h.tap('rin', '顔を隠す');
  await h.tap('rin', 'はい（未成年）');
  await h.tap('rin', 'まだ');
  assert.match(h.lastText('rin'), /保護者の方の許可が確認できるまで/);
  const id = h.app.db.prepare(`SELECT id FROM posts WHERE input_user_id = ? ORDER BY rowid DESC LIMIT 1`).get(USERS.rin).id;
  assert.equal(h.app.posts.consent(id), undefined);
  await h.postback('rin', 'a=menu&v=drafts');
  const list = h.lastText('rin').split('\n');
  const n = list.findIndex((l) => l.includes('キッズ')) ;
  await h.tap('rin', String(n));
  await h.tap('rin', '続きから');
  await h.tap('rin', '確認できた');
  const c = h.app.posts.consent(id);
  assert.equal(c.scope, 'face-hidden');
  assert.equal(c.minor, 1);
  assert.equal(c.guardian, 'confirmed');
  assert.equal(c.confirmer_staff_id, 'rin');
  assert.ok(c.purpose.includes('施術事例'));
  assert.ok(c.confirmed_at);
});

test('別人・未確認ペア: 「違う／わからない」なら比較を出さない。確認できたペアだけ pairConfirmed', async () => {
  const no = await caseToPreview(h, 'yuto', { mode: '施術前と仕上がり', before: 1, pair: 'no' });
  assert.equal(no.data.pair.confirmed, false);
  const mdNo = workMarkdown({ post: no, snap: { draft: no.draft, data: no.data }, revision: 1, images: { after: [{ rel: 'a.jpg', alt: 'a' }], before: { rel: 'b.jpg', alt: 'b' } }, isDemo: true });
  assert.doesNotMatch(mdNo, /before:/, '確認していないペアは書き出さない');
  assert.match(h.texts('yuto').join('\n'), /比較は載せず、仕上がりの写真だけで進めます/);

  const yes = await caseToPreview(h, 'yuto', { mode: '施術前と仕上がり', before: 2, pair: 'yes', angle: 'diff' });
  assert.equal(yes.data.pair.confirmed, true);
  assert.equal(yes.data.pair.sameAngle, false);
  const mdYes = workMarkdown({ post: yes, snap: { draft: yes.draft, data: yes.data }, revision: 1, images: { after: [{ rel: 'a.jpg', alt: 'a' }], before: { rel: 'b.jpg', alt: 'b' } }, isDemo: true });
  assert.match(mdYes, /before: \{"src":"b.jpg","alt":"b","sameAngle":false,"pairConfirmed":true\}/);
  assert.ok(yes.data.beforeIds.length === 2 && yes.data.pair.beforeId === yes.data.beforeIds[0], '送った順ではなく、選んだ1枚を組み合わせる');
});

test('二重送信・古いボタン: 同じボタンの二度押しは1回だけ効く。前の質問のボタンは断る', async () => {
  await h.postback('kanata', 'a=menu&v=case');
  const btn = h.findButton('kanata', 'カット');
  await h.postback('kanata', btn.data);
  await h.postback('kanata', btn.data); // 二度押し
  const s = session('kanata');
  assert.deepEqual(h.app.posts.get(s.postId).data.treatments, ['cut'], 'トグルは1回だけ');
  assert.match(h.texts('kanata').at(-2), /前の質問のもの/);
  // 先に進んだあとで、前の質問のボタン（ボブ）を押す
  await h.tap('kanata', 'カットで進む');
  const old = h.findButton('kanata', 'ボブ');
  await h.tap('kanata', 'ショート');
  const before = h.app.posts.get(s.postId).data.hairstyle;
  await h.postback('kanata', old.data);
  assert.equal(h.app.posts.get(s.postId).data.hairstyle, before, '古いボタンでは変わらない');
  assert.match(h.texts('kanata').at(-2), /前の質問のもの/);
  await h.tap('kanata', '中止');
  await h.tap('kanata', '中止して破棄する');
  assert.equal(h.app.posts.get(s.postId), undefined, '中止で破棄');
});

test('古い確認画面: 修正で版が上がったあと、前の版の「掲載する」は断る', async () => {
  const post = await caseToPreview(h, 'aoi', { treat: ['パーマ'], style: 'ミディアム' });
  const oldPublish = h.findButton('aoi', '掲載する');
  await h.tap('aoi', '一部修正');
  await h.tap('aoi', 'タイトル');
  await h.text('aoi', '乾かすだけで揺れる、ミディアムのパーマ');
  const fresh = h.app.posts.get(post.id);
  assert.equal(fresh.revision, 2);
  assert.equal(fresh.draft.title, '乾かすだけで揺れる、ミディアムのパーマ');
  await h.postback('aoi', oldPublish.data);
  assert.ok(h.texts('aoi').some((t) => t.includes('古い版（版1）')));
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM jobs WHERE post_id = ?').get(post.id).n, 0, '古いボタンでは掲載しない');
  await h.tap('aoi', '保存');
});

test('画像の検証: 偽装ファイル・小さすぎる画像は断る。PNG/WebP は受け付け、公開用は EXIF・GPS を消す', async () => {
  await h.postback('rin', 'a=menu&v=case');
  await h.tap('rin', 'トリートメント');
  await h.tap('rin', 'トリートメントで進む');
  await h.tap('rin', 'ロング');
  await h.tap('rin', '顔出し可');
  await h.tap('rin', 'いいえ');
  await h.tap('rin', '仕上がりだけ');
  const id = session('rin').postId;
  await h.image('rin', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('<script>alert(1)</script>')]));
  assert.match(h.texts('rin').at(-2), /受け付けられませんでした.*壊れている/);
  await h.image('rin', Buffer.from('GIF89a......'));
  assert.match(h.texts('rin').at(-2), /JPEG・PNG・WebP/);
  await h.image('rin', await testImage({ w: 120, h: 120 }));
  assert.match(h.texts('rin').at(-2), /小さすぎます/);
  await h.image('rin', await testImage({ format: 'png' }));
  await h.image('rin', await testImage({ format: 'webp' }));
  await h.image('rin', await testImage({ gps: true }));
  const imgs = h.app.posts.images(id);
  assert.equal(imgs.length, 3);
  const orig = await sharp(readFileSync(imgs[2].original_path)).metadata();
  assert.ok(orig.exif, 'テスト画像の原本には EXIF（GPS）がある');
  for (const im of imgs) {
    const m = await sharp(im.clean_path).metadata();
    assert.equal(m.exif, undefined, 'EXIF/GPS なし');
    assert.equal(m.xmp, undefined);
    assert.equal(m.iptc, undefined);
    assert.equal(m.format, 'jpeg');
  }
  await h.tap('rin', 'あとで');
});

test('顔を隠す: 加工した派生画像を確認するまで進めない。確認前は掲載不可', async () => {
  const post = await caseToPreview(h, 'yuto', { consent: '顔を隠す', photos: 1, hide: '顔の範囲をモザイク' });
  const [im] = h.app.posts.images(post.id);
  assert.equal(post.data.hide.approved.key, im.id, '承認は画像の集合に結びつく');
  assert.equal(post.data.hide.approved.files[im.id].path, im.hidden_path, '承認したファイル');
  assert.ok(im.hidden_path && im.hidden_path !== im.clean_path);
  const a = await sharp(im.clean_path).raw().toBuffer();
  const b = await sharp(im.hidden_path).raw().toBuffer();
  assert.notDeepEqual(a, b, '加工した画像は元と異なる');
  assert.equal(publishProblem(h.app, post), null);
  assert.equal(hideApprovalValid({ ...post.data, hide: { ...post.data.hide, approved: null } }), false, '未承認なら無効');
  const html = await (await fetch(h.texts('yuto').find((t) => t.includes(`/preview/${post.id}`)).match(/http\S+/)[0])).text();
  assert.ok(html.includes('v=pin') && html.includes(encodeURIComponent(im.hidden_path.split(/[\\/]/).pop())), 'プレビューは版に固定した加工後の画像');
  await h.tap('yuto', '保存');
});

test('AI失敗: 入力はすべて残り、「もう一度作る」で続けられる', async () => {
  h.app.ai.forceFail = true;
  let post;
  try {
    post = await caseToPreview(h, 'rin', { treat: ['縮毛矯正・ストレート'], style: 'ロング' });
  } finally {
    h.app.ai.forceFail = false;
  }
  assert.match(h.lastText('rin'), /下書きの作成に失敗しました。入力した内容はすべて保存されています/);
  assert.equal(post.revision, 0);
  assert.equal(post.draft, null);
  assert.ok(post.data.request && Object.keys(post.data.answers).length >= 1, '回答は保存済み');
  assert.ok(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'ai.failed' AND post_id = ?`).get(post.id).n >= 1);
  await h.tap('rin', 'もう一度作る');
  const again = h.app.posts.get(post.id);
  assert.equal(again.revision, 1);
  assert.ok(again.draft.judgment);
  await h.tap('rin', '保存');
});

test('同時更新: 読み込んだ後に別の端末が更新していたら ConflictError（上書きしない）', () => {
  const [p] = h.app.posts.list({ statuses: ['review'], limit: 1 });
  const a = h.app.posts.get(p.id);
  const b = h.app.posts.get(p.id);
  h.app.posts.update(a, { data: { ...a.data, note: 'A' } });
  assert.throws(() => h.app.posts.update(b, { data: { ...b.data, note: 'B' } }), ConflictError);
  assert.equal(h.app.posts.get(p.id).data.note, 'A');
});

test('掲載権限のないスタッフ: 「確認待ち」にして、掲載できるスタッフに知らせる', async () => {
  const post = await caseToPreview(h, 'kanata', { treat: ['トリートメント'], style: 'ロング' });
  const before = h.all('aoi').length;
  await h.tap('kanata', '掲載する');
  assert.match(h.lastText('kanata'), /確認待ちにして、知らせました/);
  assert.equal(h.app.posts.get(post.id).status, 'review');
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM jobs WHERE post_id = ?').get(post.id).n, 0);
  const note = h.all('aoi').slice(before).map((m) => m.text).join('\n');
  assert.match(note, /かなたさんから確認待ちの事例があります/);
});

test('戻る: 1つ前の質問に戻り、入力は残る', async () => {
  await h.postback('yuto', 'a=menu&v=case');
  await h.tap('yuto', 'パーマ');
  await h.tap('yuto', 'パーマで進む');
  await h.tap('yuto', 'ロング');
  await h.tap('yuto', '戻る');
  assert.match(h.lastText('yuto'), /髪型（長さ）/);
  await h.tap('yuto', '戻る');
  assert.match(h.lastText('yuto'), /選択中：パーマ/);
  await h.tap('yuto', 'あとで');
  assert.match(h.lastText('yuto'), /保存しました/);
});

test('確認画面では文字でも操作できる（「プレビュー」「保存」）', async () => {
  await caseToPreview(h, 'yuto', { treat: ['カット'], style: 'ショート' });
  const flexBefore = h.all('yuto').filter((m) => m.type === 'flex').length;
  await h.text('yuto', 'プレビュー');
  assert.equal(h.all('yuto').filter((m) => m.type === 'flex').length, flexBefore + 1, '確認カードを出し直す');
  await h.text('yuto', '保存');
  assert.match(h.lastText('yuto'), /^保存しました（版1・確認待ち）/);
});
