/**
 * R4-C: SEO・AIO のコンテンツ生成の基盤（サーバーを使わない単体の試験と、LINE の相談メモ・生成数の上限の会話）
 *  1 知見の抽出（原文の引用・出どころのリンク・実例とデモ／スタイルイメージを分けて数える）
 *  2 検索意図の重複判定（紛らわしい組み合わせ）
 *  3 相談メモ（個人情報を伏せる・話題と期間の集計・候補の根拠）
 *  7 新規か更新か（欠測は 0 とみなさない）
 *  8 追加質問（足りない項目だけ・最大3問）
 *  9 関連付け（事例・料金・担当と理由）
 * 10 品質評価（止める問題）と生成数の上限
 */
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PROJECT_ROOT } from '../config.mjs';
import { openDb } from '../db.mjs';
import { harness, USERS } from './helpers.mjs';
import { loadSiteWorks, fromLiveCases, extractInsights, materialsFor, parseWorkFrontmatter, insightSummary } from '../core/content/insights.mjs';
import { compareIntent, findIntentMatches } from '../core/content/intent.mjs';
import { analyzeQuestion, topicsOf } from '../core/content/text.mjs';
import { redactPersonal, MemoStore, aggregateText } from '../core/content/memos.mjs';
import { decideArticle, pagePerformance } from '../core/content/decision.mjs';
import { followUpQuestions, applyFollowUps } from '../core/content/followup.mjs';
import { computeRelations } from '../core/content/linking.mjs';
import { evaluateArticle, qualityText, GenerationLimiter } from '../core/content/quality.mjs';
import { journalMarkdown } from '../core/markdown.mjs';

const siteWorks = () => loadSiteWorks([path.join(PROJECT_ROOT, 'src/content/works')]);
const realCase = { slug: 'line-real-1', title: '赤みを抑えたボブのカラー', kind: 'case', isDemo: false, treatments: ['color', 'cut'], concerns: ['tone'], hairstyle: 'bob', staffId: 'rin',
  judgment: '赤みが出やすい髪なので、アッシュ寄りのベージュにしました。ブリーチはしていません。', care: '色持ちのため、乾かす前に毛先へオイルをなじませます。', menu: ['カラー（全体）', 'カット'] };

// ───────── 1 知見

test('知見: サイトの事例を読み、話題ごとに件数・担当・組み合わせ・原文の引用（出どころつき）を集める。実例とスタイルイメージを分ける', () => {
  const works = [...siteWorks(), realCase];
  assert.ok(works.length >= 12);
  const ins = extractInsights(works);
  const color = ins['treatment:color'];
  assert.ok(color.count.sample >= 1, 'サイトの事例はスタイルイメージ（sample）として数える');
  assert.equal(color.count.real, 1, '実例は1件（kind: case・isDemo でない）');
  assert.equal(color.staff.rin >= 1, true);
  assert.equal(color.concerns.tone >= 1, true);
  // 引用は原文の文そのもの（作らない）・出どころのリンク
  for (const q of color.quotes) {
    const src = works.find((w) => w.slug === q.slug);
    assert.ok(src[q.field].includes(q.text), `原文にある文: ${q.text}`);
    assert.equal(q.url, `/works/${q.slug}`);
  }
  // 記事の材料は既定で実例だけ
  const m = materialsFor(ins, ['color']);
  assert.ok(m.judgment.length >= 1 && m.judgment.every((q) => q.class === 'real'));
  assert.deepEqual(m.works, ['line-real-1']);
  const demo = materialsFor(extractInsights(siteWorks()), ['color']);
  assert.equal(demo.judgment.length, 0, '実例が無ければ材料なし（スタイルイメージを実例として使わない）');
  assert.match(demo.note, /実例の事例はまだありません/);
  const withDemo = materialsFor(extractInsights(siteWorks()), ['color'], { includeDemo: true });
  assert.ok(withDemo.judgment.length > 0 && withDemo.judgment.every((q) => /実例ではない/.test(q.label)), 'デモを使うときは「実例ではない」と付ける');
  assert.match(insightSummary(color), /実例 1件／デモ 0件／スタイルイメージ \d+件/);
  // LINE の公開中の事例（デモ反映）は demo として数える
  const live = extractInsights(fromLiveCases([{ slug: 'p1', title: 't', treatments: ['perm'], concerns: [], judgment: '根元から動きをつけました。' }]));
  assert.equal(live['treatment:perm'].count.demo, 1);
});

test('知見: frontmatter の読み取り（flow の配列・JSON 表記・photos の入れ子）', () => {
  const d = parseWorkFrontmatter('---\ntitle: "a: b"\ntreatments: [cut, color]\nconcerns: ["tone"]\nphotos:\n  - src: x.jpg\n    alt: y\n  - src: z.jpg\nisDemo: true\nrevision: 2\n---\n');
  assert.deepEqual(d, { title: 'a: b', treatments: ['cut', 'color'], concerns: ['tone'], photos: null, photoCount: 2, isDemo: true, revision: 2 });
});

// ───────── 2 検索意図

const PAIRS = [
  // [新しい問い, 既存の問い, 期待, 何が紛らわしいか]
  ['縮毛矯正のあと、シャンプーはいつからしていい？', 'ストパー後、髪を洗うのは何日後から？', 'same', '同義語（ストパー＝縮毛矯正・髪を洗う＝シャンプー）'],
  ['結べるボブって、どこまで短くできますか？', '結べるボブ、どこまで短くできる？', 'same', '言い回しの違いだけ'],
  ['冬にパサつく髪、家でできることは？', '冬の乾燥で髪がパサパサ、自宅でのお手入れは？', 'same', 'カタカナ・ひらがな・同義語（乾燥＝パサつき・自宅＝家）'],
  ['前髪だけ縮毛矯正したいけど、全体とどう選ぶ？', '前髪だけの縮毛矯正と全体施術、どう選ぶ？', 'same', '語順'],
  ['赤みを抑えたい、ブリーチなしでできる？', 'ブリーチなしで赤みを抑えるには？', 'same', '否定が両方にある'],
  ['ブリーチなしで赤みを消せる？', 'ブリーチで赤みを消す方法は？', 'related', '否定と肯定（なしで／あり）'],
  ['縮毛矯正のあと、シャンプーはいつから？', '縮毛矯正とパーマの違いは？', 'related', '同じ施術だが問いの型が違う（いつ／違い）'],
  ['前髪だけ縮毛矯正したいけど、全体とどう選ぶ？', '前髪の縮毛矯正、いつからシャンプーできる？', 'related', '語の重なりは多いが別の問い'],
  ['白髪染めとおしゃれ染めの違いは？', '白髪をぼかすハイライトは？', 'related', '白髪の話題だが別の施術'],
  ['メンズパーマ、朝はどう乾かす？', 'パーマの日の乾かし方は？', 'related', 'メンズ・朝の有無'],
  ['耳を出すショートと隠すショート、どう選ぶ？', '結べるボブ、どこまで短くできる？', 'new', '長さの話題だが別'],
  ['冬にパサつく髪、家でできることは？', '結べるボブ、どこまで短くできる？', 'new', '無関係'],
];

test('検索意図: 紛らわしい組み合わせで same / related / new を判定し、理由を説明できる', () => {
  for (const [a, b, want, why] of PAIRS) {
    const r = compareIntent(a, b);
    assert.equal(r.verdict, want, `${why}: 「${a}」と「${b}」（${r.score} ${r.reasons.join(' / ')}）`);
    assert.ok(r.reasons.some((x) => /問いの型/.test(x)), '理由を返す');
  }
  const neg = compareIntent('ブリーチなしで赤みを消せる？', 'ブリーチで赤みを消す方法は？');
  assert.ok(neg.reasons.some((x) => /否定・肯定が逆/.test(x)), '同じ問いにしない理由を書く');
  assert.equal(analyzeQuestion('ストパー後、髪を洗うのは何日後から？').qtype, 'when');
  assert.deepEqual(topicsOf('冬の乾燥で髪がパサパサ').sort(), ['concern', 'season']);
});

test('検索意図: 既存のコラム（src/content/journal）から同じ問い・近い問いを探す', () => {
  const articles = [{ slug: 'bangs-straight', title: '前髪だけの縮毛矯正と全体施術、どう選ぶ？' }, { slug: 'bob-how-short', title: '結べるボブ、どこまで短くできる？' }, { slug: 'redness-no-bleach', title: '赤みを抑えたいとき、ブリーチなしでできること' }];
  assert.equal(findIntentMatches('ストパーは前髪だけと全体、どっちがいい？', articles)[0].article.slug, 'bangs-straight');
  assert.equal(findIntentMatches('ブリーチしないで赤みを抑えられる？', articles)[0].verdict, 'same');
  assert.equal(findIntentMatches('メンズの刈り上げ、何週間で伸びる？', articles).length, 0);
});

// ───────── 3 相談メモ

test('相談メモ: 名前・電話・メール・住所・年齢などを伏せる（お客様・娘さんなどは名前にしない）', () => {
  const r = redactPersonal('田中さん(35歳)から。電話090-1234-5678、mail a.b@example.com、草津市大路1丁目2-3、LINE ID: hana_77。お客様の娘さんはブリーチなしで明るくしたい');
  assert.doesNotMatch(r.text, /田中|090|example|大路1丁目|hana_77|35歳|-3/);
  assert.match(r.text, /〇〇さん/);
  assert.match(r.text, /お客様の娘さん/, '一般の呼び方は残す');
  assert.match(r.text, /ブリーチなしで明るくしたい/);
  for (const k of ['名前', '電話番号', 'メール', '住所', 'LINE ID', '年齢']) assert.ok(r.redactions[k] >= 1, k);
});

test('相談メモ: 保存・話題と期間（直近28日／前の28日）の集計。同じ意図の問いはまとめて数え、候補の根拠の形にする', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE consult_memos (id TEXT PRIMARY KEY, staff_id TEXT NOT NULL, input_user TEXT, topics TEXT NOT NULL, text TEXT NOT NULL, redactions TEXT, created_at TEXT NOT NULL)');
  const store = new MemoStore(db);
  const now = Date.parse('2026-12-18T12:00:00Z');
  const at = (d) => new Date(now - d * 86_400_000).toISOString();
  assert.equal(store.add({ staffId: 'aoi', topics: ['straight', 'homecare'], text: '縮毛矯正のあと、シャンプーはいつからしていい？', at: at(3) }).ok, true);
  store.add({ staffId: 'rin', topics: ['straight'], text: 'ストパー後、髪を洗うのは何日後から？', at: at(10) });
  store.add({ staffId: 'rin', topics: ['straight'], text: '矯正したあと、いつから洗っていい？', at: at(40) });
  store.add({ staffId: 'yuto', topics: ['color'], text: 'ブリーチなしでどこまで明るくできる？', at: at(5) });
  assert.equal(store.add({ staffId: 'aoi', topics: ['cut'], text: '山田様', at: at(1) }).ok, false, '内容が無い（名前だけ）は記録しない');
  assert.equal(store.add({ staffId: 'aoi', topics: [], text: 'テスト' }).ok, false, '話題が必要');
  const agg = store.aggregate({ now });
  assert.deepEqual(agg.total, { current: 3, previous: 1 });
  const st = agg.topics.find((t) => t.topic === 'straight');
  assert.equal(st.current, 2);
  assert.equal(st.previous, 1);
  assert.equal(st.questions[0].current, 2, '同じ意図の問い（言い回し違い）を1つにまとめる');
  assert.equal(st.questions[0].previous, 1);
  const notes = store.asNotes({ now });
  const n = notes.find((x) => x.topics.includes('straight'));
  assert.equal(n.count28, 2);
  assert.equal(n.count28prev, 1);
  assert.equal(n.source, 'memo');
  assert.equal(n.answer, undefined, '答えは作らない（担当に聞く）');
  assert.match(aggregateText(agg), /縮毛矯正・ストレート：2件（前 1件）/);
  assert.match(aggregateText(agg), /来店数ではありません/);
});

test('相談メモ（LINE）: メニュー → 話題 → 一言で、2タップ＋1入力。伏せて保存し、コラムの候補の根拠になる', async () => {
  const h = await harness();
  try {
    await h.postback('rin', 'a=menu&v=memo');
    assert.match(h.lastText('rin'), /相談メモ/);
    await h.tap('rin', 'ホームケア');
    await h.text('rin', '佐藤さんに聞かれた：ヘアオイルは乾かす前と後、どっちにつける？ 080-1111-2222');
    assert.match(h.lastText('rin'), /記録しました/);
    assert.match(h.lastText('rin'), /電話番号・名前を伏せました/);
    const rows = h.app.db.prepare('SELECT * FROM consult_memos').all();
    assert.equal(rows.length, 1);
    assert.doesNotMatch(rows[0].text, /佐藤|080/);
    assert.equal(rows[0].input_user.startsWith('u_'), true, '入力者は userId のハッシュ');
    const transcript = h.app.db.prepare('SELECT payload FROM mock_transcript').all().map((r) => r.payload).join('\n');
    assert.doesNotMatch(transcript, /佐藤|080-1111/, '模擬画面の会話の記録にも元の文を残さない');
    const events = h.app.db.prepare('SELECT payload FROM webhook_events WHERE payload IS NOT NULL').all();
    assert.equal(events.length, 0, '処理済みのイベントの本文は消えている');
    await h.tap('rin', '集計を見る');
    assert.match(h.lastText('rin'), /相談メモの集計/);
    // 候補: LINE の相談メモから出た候補には「テストデータ」を付けない
    await h.tap('rin', '終わる');
    const r = h.app.topics.candidates({ staffId: 'rin', topic: 'homecare', allow: () => true });
    const c = r.list.find((x) => x.noteIds.some((id) => String(id).startsWith('memo:')));
    assert.ok(c, '相談メモから候補ができる');
    assert.ok(c.why.some((w) => /LINEの相談メモ/.test(w)));
  } finally {
    await h.stop();
  }
});

// ───────── 7 新規か更新か

test('新規か更新か: 同じ問い→更新（成績・新しさの理由つき）。欠測は欠測と書き 0 にしない。近い問いだけ→新規＋相互リンク', () => {
  const articles = [{ slug: 'straight-shampoo', title: '縮毛矯正のあと、シャンプーはいつから？', date: '2025-10-01' }, { slug: 'perm-vs', title: '縮毛矯正とパーマの違いは？', date: '2026-12-01' }];
  const now = Date.parse('2026-12-18');
  const missing = decideArticle({ question: 'ストパー後、髪を洗うのは何日後から？', articles, search: { missing: true, reason: 'Search Console は未接続' }, analytics: { missing: true, reason: 'GA4 は未接続' }, now });
  assert.equal(missing.action, 'update');
  assert.equal(missing.target.slug, 'straight-shampoo');
  assert.deepEqual(missing.missing, ['検索（Search Console）', 'アクセス解析（GA4）']);
  assert.ok(missing.reasons.some((r) => /欠測.*0 とはみなさず/.test(r)));
  assert.ok(!missing.reasons.some((r) => /表示 0回/.test(r)), '欠測から 0 回を作らない');
  assert.equal(missing.priority, 'high', '1年以上前の記事は見直しを優先');
  const search = { missing: false, real: false, pages: [{ page: 'https://example.jp/journal/straight-shampoo/', impressions: { current: 400, previous: 300 }, clicks: { current: 2, previous: 1 } }] };
  const withData = decideArticle({ question: 'ストパー後、髪を洗うのは何日後から？', articles, search, analytics: { missing: false, pages: [] }, now });
  assert.ok(withData.reasons.some((r) => /表示 400回（前期間 300回）・クリック 2回/.test(r)));
  assert.ok(withData.reasons.some((r) => /クリックが少ない/.test(r)));
  assert.ok(withData.reasons.some((r) => /閲覧：取得したデータにこのページの行なし/.test(r)));
  assert.equal(pagePerformance('straight-shampoo', { search }).search.found, true, 'URL の形（絶対URL・末尾の / ）に依らず照合');
  const fresh = decideArticle({ question: '縮毛矯正とパーマ、どっちが違う？', articles: [{ ...articles[1] }], now });
  assert.equal(fresh.priority, 'low', '最近更新した記事は急がない');
  const rel = decideArticle({ question: '縮毛矯正の前日、何に気をつける？', articles, now });
  assert.equal(rel.action, 'new');
  assert.ok(rel.related.length >= 1);
  assert.match(rel.reasons[0], /新しい記事にし、相互にリンク/);
});

// ───────── 8 追加質問

test('追加質問: 話題に足りない項目だけ、優先順に最大3問。材料があれば聞かない。答えは材料に足す', () => {
  const empty = { answer: [], conditions: [], care: [], beforeConsult: [], cases: [] };
  const q = followUpQuestions({ topics: ['straight', 'homecare', 'concern'], mode: 'new', materials: empty, max: 3 });
  assert.deepEqual(q.map((x) => x.kind), ['answer', 'conditions', 'judgment'], '最大3問・優先順');
  assert.equal(followUpQuestions({ topics: ['straight'], mode: 'new', materials: empty, max: 1 }).length, 1);
  const full = { answer: ['a'], conditions: ['b'], care: ['c'], beforeConsult: ['d'], cases: [{ slug: 'x', title: 't', judgment: 'j' }] };
  assert.deepEqual(followUpQuestions({ topics: ['straight', 'homecare', 'concern'], mode: 'new', materials: full }), [], '材料がそろえば聞かない');
  // 実例の事例の判断が知見にあれば、判断は聞かない
  const ins = { count: { real: 1 }, judgment: [{ text: 'x' }], care: [] };
  assert.deepEqual(followUpQuestions({ topics: ['color'], mode: 'new', materials: { ...empty, answer: ['a'] }, insights: ins }).map((x) => x.kind), ['conditions']);
  // 更新: 既存記事の答えがあれば答えは聞かない
  assert.equal(followUpQuestions({ topics: ['cut'], mode: 'update', materials: empty, existing: { answer: '既存の答え', sections: [] } })[0].kind, 'conditions');
  const m = applyFollowUps(empty, [{ kind: 'answer', a: '答え' }, { kind: 'care', a: '手入れ' }, { kind: 'conditions', a: null, skipped: true }]);
  assert.deepEqual([m.answer, m.care, m.conditions], [['答え'], ['手入れ'], []]);
});

// ───────── 9 関連付け

test('関連付け: 材料の事例・同じ施術の実例・料金表の品名・担当を、理由つきで記事の frontmatter に書く', () => {
  const works = [...siteWorks(), realCase];
  const rel = computeRelations({
    title: '赤みを抑えたいとき、カラーで何ができる？', topics: ['color', 'concern'], text: '赤みが出やすい髪には、アッシュ寄りの色を勧めます。カラー（全体）の時間は約90分です。',
    materialWorks: [], authorStaffId: 'rin', works,
  });
  assert.equal(rel.relatedWorks[0], 'line-real-1', '同じ施術・同じ悩みの実例');
  assert.match(rel.reasons.works['line-real-1'], /同じ施術（カラー）・同じ悩み（赤み・色落ち）/);
  assert.ok(!rel.relatedWorks.some((s) => works.find((w) => w.slug === s).kind === 'sample'), 'スタイルイメージは話題だけではつながない');
  assert.deepEqual(rel.relatedMenu, ['カラー（全体）']);
  assert.match(rel.reasons.menu['カラー（全体）'], /料金表 ¥8,250〜/, '料金は料金表から引く');
  assert.equal(rel.authorId, 'rin');
  assert.match(rel.reasons.author, /答え・判断を入力した担当/);
  // 既存の手書き記事の更新: 既存の関連と執筆者を保つ
  const upd = computeRelations({ title: '結べるボブ、どこまで短くできる？', topics: ['cut'], text: '', authorStaffId: 'yuto', works, existing: { relatedWorks: ['bob-window', 'medium-profile'], relatedMenu: ['カット'], authorId: 'aoi', source: 'site' } });
  assert.deepEqual(upd.relatedWorks.slice(0, 2), ['bob-window', 'medium-profile']);
  assert.match(upd.reasons.works['bob-window'], /既存記事の関連事例（維持）（スタイルイメージ（実例ではない））/);
  assert.equal(upd.authorId, 'aoi');
  // 存在しない品名・事例は書かない
  const none = computeRelations({ title: 'x', topics: ['other'], text: '', authorStaffId: 'aoi', works, existing: { relatedWorks: ['gone'], relatedMenu: ['ない品名'] } });
  assert.deepEqual([none.relatedWorks, none.relatedMenu], [[], []]);
  // frontmatter
  const md = journalMarkdown({ post: { id: 'P1', created_at: '2026-12-18' }, snap: { draft: { title: 't', answer: 'a', topics: ['color'], authorId: 'rin', relatedWorks: rel.relatedWorks, relatedMenu: rel.relatedMenu, relationReasons: rel.reasons, sections: [] } }, revision: 1, isDemo: true, liveSlugs: new Set(['line-real-1']) });
  assert.match(md, /relatedWorks: \["line-real-1"\]/);
  assert.match(md, /relationReasons: \{"works":\{"line-real-1":"同じ施術/);
  assert.match(md, /authorId: "rin"/);
  assert.doesNotMatch(md, /reviewerId/, '確認者は自動で付けない');
});

// ───────── 10 品質評価

const okDraft = {
  title: '縮毛矯正のあと、シャンプーはいつから？',
  answer: '当日の夜から洗って大丈夫です。乾かすときに根元を押さえつけないことのほうが大事です。',
  sections: [{ h: '乾かす順番は？', paras: ['乾かすときは、根元から先に風を当て、毛先は最後に手ぐしで整えます。'] }],
};
const okTrace = { staff: ['当日の夜から洗って大丈夫です。乾かすときに根元を押さえつけないことのほうが大事です。', '乾かすときは、根元から先に風を当て、毛先は最後に手ぐしで整えます。'] };

test('品質評価: 入力にたどれる記事は止めない。点数と理由を返す（同じ入力なら同じ結果）', () => {
  const q = evaluateArticle({ draft: okDraft, trace: okTrace });
  assert.equal(q.publishable, true, JSON.stringify(q.blocking));
  assert.equal(q.stats.traced, q.stats.checked);
  assert.deepEqual(evaluateArticle({ draft: okDraft, trace: okTrace }), q, '決定的');
  assert.match(qualityText(q), /品質チェック：\d+点・止める問題 0件/);
});

test('品質評価: 入力に無い文・数字・料金、医療の断定、言い切り、地名の詰め込み、既存記事との重複は止める', () => {
  const codes = (draft, o = {}) => evaluateArticle({ draft, trace: okTrace, ...o }).blocking.map((i) => i.code);
  const add = (p) => ({ ...okDraft, sections: [...okDraft.sections, { h: 'ほかには？', paras: [p] }] });
  assert.ok(codes(add('この方法で髪の広がりが半分になったという声が多くあります。')).includes('untraced'), '入力にない文（作った声）');
  assert.ok(codes(add('乾かすときは、根元から先に風を3分当て、毛先は最後に手ぐしで整えます。')).includes('number'), '入力に無い数字');
  assert.ok(codes(add('料金は¥5,500です。')).includes('number'), '料金表・入力に無い料金');
  assert.deepEqual(evaluateArticle({ draft: add('カラー（全体）は¥8,250からです。'), trace: { ...okTrace, staff: [...okTrace.staff, 'カラー（全体）は¥8,250からです。'], menu: [{ name: 'カラー（全体）', price: 8250, minutes: 90 }] } }).blocking, [], '料金表と入力にある数字は通す');
  assert.ok(codes(add('このトリートメントで頭皮の炎症が治ります。'), {}).includes('medical'));
  assert.ok(codes({ ...okDraft, answer: `${okDraft.answer}必ずまっすぐになります。` }, {}).includes('claim'));
  // 地名: 題名・小見出し・決まり文句・繰り返し
  assert.ok(codes({ ...okDraft, title: '草津で縮毛矯正のあと、シャンプーはいつから？' }).includes('place-title'));
  assert.ok(codes({ ...okDraft, sections: [{ h: '草津の美容室で聞く、乾かし方は？', paras: okDraft.sections[0].paras }] }).includes('place-heading'));
  const stuffed = { ...okDraft, sections: [...okDraft.sections, { h: 'どこで相談できる？', paras: ['草津で人気の美容室です。草津駅から近く、滋賀の方にも。'] }] };
  const sc = codes(stuffed, { trace: { staff: [...okTrace.staff, '草津で人気の美容室です。草津駅から近く、滋賀の方にも。'] } });
  assert.ok(sc.includes('place-repeat') && sc.includes('place-pattern'), sc.join(','));
  // 店の案内の節（cta）の地名1回は許す
  const cta = { ...okDraft, sections: [...okDraft.sections, { h: 'ご予約', cta: true, paras: ['TRUNK（草津）へのご予約はLINEから。'] }] };
  assert.ok(!codes(cta, { trace: { staff: [...okTrace.staff, 'TRUNK（草津）へのご予約はLINEから。'] } }).some((c) => c.startsWith('place')));
  // 既存記事と同じ問い（新しい記事）・本文がほぼ同じ
  const existing = [{ slug: 'straight-shampoo', title: 'ストパー後、髪を洗うのは何日後から？', text: `${okDraft.answer}\n${okDraft.sections[0].paras[0]}` }];
  const dup = codes(okDraft, { existingArticles: existing });
  assert.ok(dup.includes('duplicate-intent') && dup.includes('duplicate-body'));
  assert.ok(!codes(okDraft, { existingArticles: existing, mode: 'update', targetSlug: 'straight-shampoo' }).length, '更新の対象そのものとは比べない');
  assert.ok(codes({ ...okDraft, answer: '' }).includes('no-answer'));
});

test('品質評価: 読みやすさ（問いの形の小見出し・長すぎる文）は止めずに点数を下げる', () => {
  const long = 'あ'.repeat(130) + '。';
  const q = evaluateArticle({ draft: { ...okDraft, sections: [{ h: 'お手入れ', paras: [okDraft.sections[0].paras[0], long] }] }, trace: { staff: [...okTrace.staff, long] } });
  assert.equal(q.publishable, true);
  assert.ok(q.warnings.some((w) => w.code === 'heading-not-question'));
  assert.ok(q.warnings.some((w) => w.code === 'long-sentence'));
  assert.ok(q.score < 100);
});

test('生成数の上限: 直近7日の下書きの生成が上限に達したら作らない（LINE では入力を下書きに保存して断る）', async () => {
  const db = openDb(':memory:');
  let now = Date.parse('2026-12-18T00:00:00Z');
  const lim = new GenerationLimiter(db, { maxPerWeek: 2, now: () => now });
  lim.record({ postId: 'a' });
  lim.record({ postId: 'b' });
  assert.equal(lim.check().ok, false);
  assert.equal(lim.check().nextAt, '2026-12-25T00:00:00.000Z');
  now += 7 * 86_400_000 + 1;
  assert.equal(lim.check().ok, true, '7日たてばまた作れる');

  const h = await harness({ config: { maxDraftsPerWeek: 1 } });
  try {
    const make = async (u, theme) => {
      await h.postback(u, 'a=menu&v=column');
      await h.tap(u, '自分でテーマ入力');
      await h.text(u, theme);
      await h.tap(u, '1を選ぶ');
      while (/（答えなくても進めます）/.test(h.lastText(u))) await h.tap(u, '答えずに進む');
    };
    await make('aoi', 'メンズの刈り上げ、何週間で伸びる？');
    assert.equal(h.app.posts.get(h.app.engine.getSession(USERS.aoi).postId).revision, 1, '1件目は作る');
    await make('rin', '夏の紫外線、髪にはどう影響する？');
    assert.match(h.lastText('rin'), /今週の記事の下書きは上限（1件）に達しています/);
    const p = h.app.db.prepare(`SELECT * FROM posts WHERE input_user_id = ? AND kind = 'column' ORDER BY rowid DESC LIMIT 1`).get(USERS.rin);
    assert.equal(p.revision, 0, '下書きは作らない');
    assert.ok(JSON.parse(p.resume).step === 'j.generate', '入力は保存して、あとで再開できる');
    assert.equal(h.app.db.prepare(`SELECT COUNT(*) n FROM audit WHERE action = 'ai.limited'`).get().n, 1);
  } finally {
    await h.stop();
  }
});

test('LINE のコラム: 確認画面に品質チェックを出し、止める問題があれば掲載しない', async () => {
  const h = await harness();
  try {
    await h.postback('yuto', 'a=menu&v=column');
    await h.tap('yuto', 'カテゴリを選ぶ');
    await h.tap('yuto', 'パーマ');
    await h.tap('yuto', '1を選ぶ');
    while (/（答えなくても進めます）/.test(h.lastText('yuto'))) await h.tap('yuto', '答えずに進む');
    assert.match(h.lastText('yuto'), /品質チェック：\d+点・止める問題 0件/);
    const id = h.app.engine.getSession(USERS.yuto).postId;
    let p = h.app.posts.get(id);
    assert.ok(p.draft.trace.staff.length >= 1, '入力の控えを下書きに残す');
    assert.ok(p.draft.relationReasons.author, '関連の理由');
    // スタッフが直した文は入力として扱う（止めない）
    await h.tap('yuto', 'この段落を直す');
    await h.tap('yuto', '1');
    await h.text('yuto', '根元を指でこするように乾かすと、動きが戻ります。');
    assert.match(h.lastText('yuto'), /止める問題 0件/);
    // 入力に無い文（例: 書き換えられた下書き）は止める
    p = h.app.posts.get(id);
    const bad = structuredClone(p.draft);
    bad.sections.push({ h: 'どのくらい持つ？', paras: ['パーマは必ず3か月持ちます。'] });
    h.app.posts.newRevision(p, bad, USERS.yuto);
    await h.postback('yuto', `a=cmd&p=${id}&r=${h.app.posts.get(id).revision}&v=publish`);
    assert.match(h.lastText('yuto'), /品質チェックで止める問題があります/);
    assert.notEqual(h.app.posts.get(id).status, 'queued');
  } finally {
    await h.stop();
  }
});

// ───────── 独立レビュー（Codex）の指摘への回帰試験

test('回帰: 「お」「ご」で始まる名前・「子」で終わる名前も伏せる。「〜の」の前の名前も伏せ、一般の呼び方は残す', () => {
  for (const [input, gone] of [['おおたさんの相談', 'おおた'], ['金子さんから', '金子'], ['ご本人の田中様', '田中'], ['高橋のお母さんが同席', '高橋'], ['あいのお母さん', 'あい'], ['ゆきの娘さん', 'ゆき']]) {
    const r = redactPersonal(input);
    assert.ok(!r.text.includes(gone), `${input} → ${r.text}`);
    assert.equal(r.redactions['名前'], 1, input);
  }
  assert.match(redactPersonal('高橋のお母さんが同席').text, /〇〇のお母さん/);
  for (const keep of ['このお客様は', 'うちの娘さん', 'お子さん', '保護者の方', '担当さん']) assert.equal(redactPersonal(keep).text, keep, keep);
});

test('回帰: 話題ごとの件数は、その話題のメモだけを数える（複数の話題のメモがまとまっても）', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE consult_memos (id TEXT PRIMARY KEY, staff_id TEXT NOT NULL, input_user TEXT, topics TEXT NOT NULL, text TEXT NOT NULL, redactions TEXT, created_at TEXT NOT NULL)');
  const store = new MemoStore(db);
  const now = Date.parse('2026-12-18T12:00:00Z');
  store.add({ staffId: 'aoi', topics: ['color', 'homecare'], text: '色持ちをよくする家でのお手入れは？', at: new Date(now - 86_400_000).toISOString() });
  store.add({ staffId: 'rin', topics: ['homecare'], text: '色持ちをよくする、自宅のお手入れは？', at: new Date(now - 86_400_000).toISOString() });
  const agg = store.aggregate({ now });
  assert.equal(agg.topics.find((t) => t.topic === 'color').questions[0].current, 1);
  assert.equal(agg.topics.find((t) => t.topic === 'homecare').questions[0].current, 2);
});

test('回帰: 入力の文に作った主張を書き足した文・小見出しの医療の断定は止める', () => {
  const appended = { ...okDraft, answer: '当日の夜から洗って大丈夫です。乾かすときに根元を押さえつけないことのほうが大事で、ダメージもすべてなくなります。' };
  assert.ok(evaluateArticle({ draft: appended, trace: okTrace }).blocking.some((i) => i.code === 'untraced'));
  const heading = { ...okDraft, sections: [{ h: '副作用なしで発毛しますか？', paras: okDraft.sections[0].paras }] };
  assert.ok(evaluateArticle({ draft: heading, trace: okTrace }).blocking.some((i) => i.code === 'medical' && /小見出し/.test(i.where)));
  // 句読点の違い・つなぎの語だけなら通す
  const tiny = { ...okDraft, answer: '当日の夜から洗って大丈夫です！また、乾かすときに、根元を押さえつけないことのほうが大事です。' };
  assert.equal(evaluateArticle({ draft: tiny, trace: okTrace }).blocking.length, 0);
  // 短い書き足し・似ているだけの文は通さない
  for (const a of ['当日の夜から洗って大丈夫です。傷みも消える。', '当日の夜から洗って大丈夫なので、色落ちも防げます。', '当日の夜から洗って大丈夫です、傷みも消える。']) {
    assert.ok(evaluateArticle({ draft: { ...okDraft, answer: a }, trace: okTrace }).blocking.some((i) => i.code === 'untraced'), a);
  }
});

test('回帰: 生成数の上限は、確かめると同時に1件分を確保する（続けて確保しても超えない）。失敗したら戻す', () => {
  const db = openDb(':memory:');
  const lim = new GenerationLimiter(db, { maxPerWeek: 1 });
  const a = lim.reserve({ postId: 'a' });
  const b = lim.reserve({ postId: 'b' });
  assert.equal(a.ok, true);
  assert.equal(b.ok, false, '確保の時点で数に入るので、2人目は作れない');
  lim.release(a.id);
  assert.equal(lim.reserve({ postId: 'b' }).ok, true, '失敗して戻した分はまた使える');
});
