/**
 * コラム: AIにおまかせの候補、記事重複（→既存記事を改善）、データ欠測、一問だけの補足、修正コマンドと版、
 * 外部情報の命令文の無視、AI（模擬）が入力以外を書かないこと。
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { harness, USERS } from './helpers.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { similarity } from '../core/topics.mjs';

let h;
before(async () => (h = await harness()));
after(async () => h.stop());

const session = (u) => h.app.engine.getSession(USERS[u]);
const cands = (u) => session(u).ctx.cands ?? [];

test('AIにおまかせ: 候補は3件まで。カードはタイトル・今書く理由・関連記事・新規/更新だけ、数値と取得日は「根拠を見る」に', async () => {
  await h.postback('rin', 'a=menu&v=column');
  await h.tap('rin', 'AIにおまかせ（おすすめ）');
  const list = cands('rin');
  assert.ok(list.length >= 1 && list.length <= 3);
  // 全タイトルを比べられる一覧（横のカードで隠れても）
  const text = h.lastText('rin');
  for (const c of list) assert.ok(text.includes(`${c.no}. 【${c.mode === 'update' ? '更新' : '新規'}】${c.title}`), `一覧に全タイトル: ${c.title}`);
  assert.match(text, /テストデータを含みます（実測値ではありません）/);
  assert.doesNotMatch(text, /\d+回|\d{4}-\d{2}-\d{2}/, '一覧には数値・取得日を出さない');
  for (const c of list) {
    assert.ok(c.title && c.worry && c.why.length && c.whyNow, 'タイトル・悩み・理由');
    assert.doesNotMatch(c.whyNow, /\d/, '今書く理由は一行・数値なし');
    assert.ok(['new', 'update'].includes(c.mode));
    assert.ok(!/指示|無視|競合/.test(JSON.stringify(c)), '外部の命令文は候補に入れない');
    for (const w of c.why) if (/検索/.test(w)) assert.match(w, /テストデータ.*表示 \d+回.*クリック \d+回/, '表示とクリックを分けて書く');
    assert.ok(!c.why.some((w) => /閲覧/.test(w)), '未接続のアクセス解析から閲覧数を作らない');
  }
  const flex = h.all('rin').filter((m) => m.type === 'flex').at(-1);
  assert.equal(flex.contents.type, 'carousel');
  assert.equal(flex.contents.contents.length, list.length);
  const card = JSON.stringify(flex.contents.contents[0].body);
  assert.match(card, /今書く理由：/);
  assert.match(card, /関連記事：/);
  assert.match(card, /新しい記事|既存記事を更新/);
  assert.match(card, /テストデータ/, 'テストデータの表示を残す');
  assert.doesNotMatch(card, /\d+回|\d+件|\d{4}-\d{2}-\d{2}/, 'カードには数値・取得日を出さない');
  // 根拠を見る: 取得元・取得日・数値（質問は進めない）
  const seq = session('rin').seq;
  await h.tap('rin', '根拠を見る');
  const ev = h.lastText('rin');
  assert.match(ev, /相談メモ（テストデータ）：直近28日 \d+件/);
  assert.match(ev, /相談メモ：テストデータ（2026-12-16時点）/);
  assert.match(ev, /アクセス解析（閲覧）：欠測/, '欠測をそのまま示す');
  assert.equal(session('rin').seq, seq, '根拠を見ても候補のボタンはそのまま使える');
  // カードの「根拠を見る」は1件だけ
  await h.tap('rin', /^根拠を見る$/);
});

/** 追加質問（R4-C: 最大3問）が出ていれば「答えずに進む」で残りを飛ばす */
async function skipRestFollowUps(u) {
  if (/（答えなくても進めます）/.test(h.lastText(u))) await h.tap(u, '答えずに進む');
}

test('記事重複: 既存と同じ問いは「既存記事を改善」になる（新規を作らない）', async () => {
  const bangs = cands('rin').find((c) => c.target?.slug === 'bangs-straight');
  assert.ok(bangs, '相談メモ「前髪だけ縮毛矯正…」は既存記事 bangs-straight と同じ問い');
  assert.equal(bangs.mode, 'update');
  assert.equal(bangs.title, '前髪だけの縮毛矯正と全体施術、どう選ぶ？');

  await h.postback('aoi', 'a=menu&v=column');
  await h.tap('aoi', '自分でテーマ入力');
  await h.text('aoi', '結べるボブって、どこまで短くできますか？');
  const [c] = cands('aoi');
  assert.equal(c.mode, 'update');
  assert.equal(c.target.slug, 'bob-how-short');
  assert.ok(similarity('結べるボブって、どこまで短くできますか？', '結べるボブ、どこまで短くできる？') > 0.42);
  assert.ok(similarity('冬にパサつく髪、家でできることは？', '結べるボブ、どこまで短くできる？') < 0.2);
  // 改善を選ぶ → 一問だけ補足（勧めない場合）→ 既存の本文を残した下書き
  await h.tap('aoi', '1を選ぶ');
  assert.match(h.lastText('aoi'), /実際にはどんな場合に勧めませんか/);
  await h.text('aoi', '襟足のくせがとても強い方には、結べる長さより少し長めを勧めます。');
  await skipRestFollowUps('aoi'); // R4-C: 足りない材料の質問が続けば、残りは飛ばす
  const p = h.app.posts.get(session('aoi').postId);
  assert.equal(p.slug, 'bob-how-short', '既存記事と同じURLを更新');
  assert.equal(p.draft.title, '結べるボブ、どこまで短くできる？');
  const body = JSON.stringify(p.draft.sections);
  assert.ok(body.includes('結べるかどうかは、後ろの長さで決まる'), '既存の見出しを残す');
  assert.ok(body.includes('襟足のくせがとても強い方には'), '補足を加える');
  assert.equal(p.draft.authorId, 'aoi');
  assert.deepEqual(p.draft.relatedWorks.slice(0, 2), ['bob-window', 'medium-profile'], '既存の関連事例を保つ');
  await h.tap('aoi', '保存');
});

test('一問だけ補う: 答えなくても下書きを作れる。修正コマンドのたびに版が上がり、最新版を確認する', async () => {
  await h.postback('yuto', 'a=menu&v=column');
  await h.tap('yuto', 'カテゴリを選ぶ');
  await h.tap('yuto', 'パーマ');
  const list = cands('yuto');
  assert.equal(list.length, 1, '根拠のある候補が1件だけなら1件だけ');
  assert.equal(list[0].title, 'メンズパーマ、朝はどう乾かす？');
  await h.tap('yuto', '1を選ぶ');
  assert.match(h.lastText('yuto'), /勧めませんか.*\n（答えなくても進めます）/);
  await h.tap('yuto', '答えずに進む');
  const id = session('yuto').postId;
  let p = h.app.posts.get(id);
  assert.equal(p.revision, 1);
  assert.equal(p.draft.answer, '根元を指でこするように乾かし、毛先は最後に手でにぎって形を戻します。');
  assert.equal(p.draft.authorId, 'yuto');
  assert.equal(p.draft.reviewerId, undefined, '読んでいない確認者を作らない');
  // 短く
  await h.tap('yuto', '短く');
  p = h.app.posts.get(id);
  assert.equal(p.revision, 2);
  // タイトル変更
  const stale = h.findButton('yuto', '掲載する');
  await h.tap('yuto', 'タイトル変更');
  await h.text('yuto', 'メンズパーマ、朝の乾かし方は？');
  p = h.app.posts.get(id);
  assert.equal(p.revision, 3);
  assert.equal(p.draft.title, 'メンズパーマ、朝の乾かし方は？');
  assert.match(h.texts('yuto').at(-1), /全体のプレビュー/, '修正後は最新の確認画面を出す');
  // この段落を直す（冒頭の答え）
  await h.tap('yuto', 'この段落を直す');
  await h.tap('yuto', '1');
  await h.text('yuto', '根元を指でこするように乾かすと、動きが戻ります。');
  p = h.app.posts.get(id);
  assert.equal(p.revision, 4);
  assert.equal(p.draft.answer, '根元を指でこするように乾かすと、動きが戻ります。');
  // 説明を補う
  await h.tap('yuto', '説明を補う');
  await h.text('yuto', 'くせが強い方は、スタイリング剤を少しだけ足します。<b>太字</b>');
  p = h.app.posts.get(id);
  assert.equal(p.revision, 5);
  assert.ok(JSON.stringify(p.draft.sections).includes('スタイリング剤を少しだけ足します。太字'), 'HTML は無害化');
  // 古い版のボタン
  await h.postback('yuto', stale.data);
  assert.ok(h.texts('yuto').some((t) => t.includes('古い版（版2）')));
  // 版ごとの控え
  assert.equal(h.app.db.prepare('SELECT COUNT(*) n FROM post_revisions WHERE post_id = ?').get(id).n, 5);
  await h.tap('yuto', '保存');
});

test('AI（模擬）は入力された文章だけで書く（新しい事実を足さない）', async () => {
  // rin は「AIにおまかせ」の候補を表示したまま。材料（答え・条件・相談前）がそろった候補を選ぶ
  const c = cands('rin').find((x) => x.mode === 'new' && x.materials.answer.length && x.materials.conditions.length);
  assert.ok(c, '材料のそろった候補がある');
  await h.tap('rin', `${c.no}を選ぶ`);
  // R4-C: 答え・条件がそろっていても、実例の判断などが足りなければ聞く（飛ばせる）
  const asked = h.app.posts.get(session('rin').postId).data.followUps ?? [];
  assert.ok(asked.every((f) => !['answer', 'conditions'].includes(f.kind)), '材料にある項目（答え・条件）は聞かない');
  await skipRestFollowUps('rin');
  const p = h.app.posts.get(session('rin').postId);
  assert.equal(p.revision, 1, '飛ばしても下書きができる');
  const material = JSON.stringify(p.data.candidate.materials) + (p.data.followUp?.a ?? '');
  for (const s of p.draft.sections) for (const para of s.paras) {
    const core = para.replace(/^「[^」]+」では、/, '');
    for (const sentence of core.split(/(?<=。)/).filter(Boolean)) {
      if (/太字|スタイリング剤|動きが戻ります/.test(sentence)) continue; // スタッフが修正で入れた文
      assert.ok(material.includes(sentence.replace(/。$/, '')), `入力にない文: ${sentence}`);
    }
  }
});

test('データ欠測: 検索・解析・外部情報が無くても動く。根拠が無ければ候補を出さない', async () => {
  const dir = path.join(h.dataDir, 'fixtures-missing');
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(PROJECT_ROOT, 'line/fixtures/consult-notes.test.json'), path.join(dir, 'consult-notes.test.json'));
  writeFileSync(path.join(dir, 'search-console.test.json'), '{ broken json');
  const r = h.app.topics.constructor;
  const planner = new r({ root: PROJECT_ROOT, fixturesDir: dir, livePosts: () => ({ cases: [], articles: [] }) });
  const res = planner.candidates({ staffId: 'aoi' });
  assert.ok(res.sources.some((s) => /検索：欠測（読み込めません）/.test(s)));
  assert.ok(res.sources.some((s) => /公開情報：欠測（ファイルなし）/.test(s)));
  assert.ok(res.list.length >= 1);
  assert.ok(res.list.every((c) => c.why.every((w) => !/検索|公開情報/.test(w))), '欠測のデータから需要を作らない');

  const empty = path.join(h.dataDir, 'fixtures-empty');
  mkdirSync(empty, { recursive: true });
  const none = new r({ root: PROJECT_ROOT, fixturesDir: empty, livePosts: () => ({ cases: [], articles: [] }) }).candidates({ staffId: 'aoi' });
  assert.equal(none.list.length, 0, '相談・事例・需要のどれも無ければ候補なし');
  assert.ok(none.sources.every((s) => /欠測/.test(s)));
});

test('候補なしの画面: 自分でテーマ入力へ案内', async () => {
  await h.postback('kanata', 'a=menu&v=column');
  await h.tap('kanata', 'カテゴリを選ぶ');
  await h.tap('kanata', 'その他');
  assert.match(h.lastText('kanata'), /根拠のある候補が見つかりませんでした/);
  assert.ok(h.findButton('kanata', '自分でテーマ入力'));
  await h.tap('kanata', '自分でテーマ入力');
  await h.text('kanata', 'シャンプーの泡立ちが悪いとき、どうする？');
  const [c] = cands('kanata');
  assert.equal(c.mode, 'new');
  await h.tap('kanata', '1を選ぶ');
  assert.match(h.lastText('kanata'), /ひとことで答えるなら/, '答えの材料が無ければ答えを一問だけ聞く');
  await h.tap('kanata', '答えずに進む');
  const p = h.app.posts.get(session('kanata').postId);
  assert.equal(p.draft.answer, '');
  await h.tap('kanata', '掲載する');
  assert.match(h.lastText('kanata'), /冒頭の答えが空です/, '答えが空のままでは掲載できない');
});
