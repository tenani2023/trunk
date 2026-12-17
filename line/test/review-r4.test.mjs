/**
 * R4 統合後の独立レビュー（Codex）の指摘への回帰試験
 *  1 相談メモの入力は、Webhook の永続キューに保存する前に伏せる（処理の前に落ちても元の文が残らない）
 *  2 スタッフ用プレビューの比較もサイトと同じ規則（pair-kind.mjs）。原本の違うデモは比較を出さない
 *  3 空白で区切った姓名・括弧や空白で区切った電話番号・+81・全角数字を伏せる。会話の記録・送信箱にも伏せた文だけ
 *  4 外部情報: 無効・許可リストの外なら、robots.txt を含めて要求を一度も出さない
 *  5 GA4・Search Console: 指標が欠けた行は 0 ではなく null（欠測）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { harness, testImage, USERS } from './helpers.mjs';
import { caseToPreview } from './flows.mjs';
import { startServers } from '../app.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { redactPersonal } from '../core/content/memos.mjs';
import { ExternalFetcher } from '../adapters/external-fetcher.mjs';
import { Ga4DataClient } from '../adapters/ga4.mjs';
import { SearchConsoleClient } from '../adapters/search-console.mjs';
import { decideArticle } from '../core/content/decision.mjs';
import { mockServer } from './mock-http.mjs';

const PII = /山田|太郎|1234|5678|佐藤/;
/** DB の個人情報が入りうる場所すべて */
const dump = (db) => [
  ...db.prepare('SELECT payload FROM webhook_events WHERE payload IS NOT NULL').all().map((r) => r.payload),
  ...db.prepare('SELECT payload FROM mock_transcript').all().map((r) => r.payload),
  ...db.prepare('SELECT message FROM outbox').all().map((r) => r.message),
  ...db.prepare('SELECT messages FROM outbound').all().map((r) => r.messages),
  ...db.prepare('SELECT text FROM consult_memos').all().map((r) => r.text),
  ...db.prepare('SELECT detail FROM audit WHERE detail IS NOT NULL').all().map((r) => r.detail),
].join('\n');

test('1: 相談メモの文は永続キューに伏せて保存。処理の前に落ちて再起動しても、DB に元の名前・電話番号が残らない', { timeout: 120_000 }, async () => {
  const h = await harness();
  let second;
  try {
    await h.postback('rin', 'a=menu&v=memo');
    await h.tap('rin', 'ホームケア');
    // Webhook が保存した直後（処理の前）に「落ちた」状態を作る
    const ev = h.app.platform.textEvent(USERS.rin, '山田 太郎さんから。090(1234)5678 に折り返し。ヘアオイルはいつつける？');
    h.app.receiver.persist({ events: [ev] });
    h.app.life.dead = true;
    const stored = h.app.db.prepare('SELECT payload FROM webhook_events WHERE event_id = ?').get(ev.webhookEventId).payload;
    assert.doesNotMatch(stored, PII, '永続キューの本文は伏せてある');
    assert.match(stored, /〇〇さん/);
    // 同じ非公開領域で起動し直すと、伏せた文で処理を再開する
    second = await startServers({ dataDir: h.dataDir, port: 0, demoPort: 0, settleMs: 40, astroCacheDir: path.join(PROJECT_ROOT, '.private', 'astro-cache-test') });
    await second.app.receiver.idle();
    const memo = second.app.db.prepare('SELECT text, redactions FROM consult_memos').get();
    assert.ok(memo, '再起動後に記録された');
    assert.match(memo.text, /ヘアオイルはいつつける/);
    assert.doesNotMatch(dump(second.app.db), PII);
    assert.match(memo.redactions, /名前/);
  } finally {
    if (second) await second.stop();
    await h.stop();
  }
});

test('3: 空白の姓名・括弧や空白の電話番号・+81・全角数字を伏せる。会話の記録・送信箱・メモには伏せた文だけ', async () => {
  const cases = [
    ['山田 太郎さんの相談', '山田'], ['ヤマダ　タロウ様', 'ヤマダ'], ['田中 花子ちゃん', '花子'],
    ['電話は090(1234)5678', '1234'], ['090 1234 5678', '5678'], ['+81 90-1234-5678', '1234'], ['(090)1234-5678', '1234'],
    ['０９０－１２３４－５６７８', '１２３４'], ['０９０（１２３４）５６７８', '５６７８'],
  ];
  for (const [input, gone] of cases) {
    const r = redactPersonal(input);
    assert.ok(!r.text.includes(gone) && !r.text.includes(gone.normalize('NFKC')), `${input} → ${r.text}`);
    assert.ok(Object.keys(r.redactions).length >= 1, input);
  }
  assert.equal(redactPersonal('お客様の娘さん').text, 'お客様の娘さん');
  // 伏せ済みの文をもう一度通しても、伏せた件数を失わない（キューで伏せたあとメモで再び通るため）
  assert.deepEqual(redactPersonal(redactPersonal('佐藤さん 090-1234-5678').text).redactions, { 電話番号: 1, 名前: 1 });

  const h = await harness();
  try {
    await h.postback('aoi', 'a=menu&v=memo');
    await h.tap('aoi', '悩み');
    await h.text('aoi', '佐藤 太郎さん（０９０（１２３４）５６７８）から：くせ毛は乾かし方で変わる？');
    assert.match(h.lastText('aoi'), /記録しました/);
    assert.match(h.lastText('aoi'), /名前/);
    assert.match(h.lastText('aoi'), /電話番号/);
    assert.doesNotMatch(dump(h.app.db), PII, '会話の記録・送信箱・メモ・監査に元の文が無い');
  } finally {
    await h.stop();
  }
});

test('2: スタッフ用プレビューも pair-kind の規則。原本の違うデモは比較を出さず理由を書く、同じ原本ならデモと明記して出す', async () => {
  const h = await harness();
  try {
    const page = async (post) => (await fetch(h.app.previewUrl(post.id, post.revision))).text();
    const diff = await caseToPreview(h, 'aoi', { mode: '施術前と仕上がり', before: 1, pair: 'yes', image: await testImage({ hue: 10 }), beforeImage: await testImage({ hue: 200 }) });
    await h.tap('aoi', '保存');
    const htmlDiff = await page(diff);
    assert.doesNotMatch(htmlDiff, /<div class="ba">/, '別の写真の組（別人の可能性）は並べない');
    assert.match(htmlDiff, /比較は表示しません（デモでは同じ原本の場合だけ）/);
    assert.doesNotMatch(htmlDiff, /同一の方・同一施術と確認済み/);
    const same = await testImage({ hue: 90 });
    const sameP = await caseToPreview(h, 'rin', { mode: '施術前と仕上がり', before: 1, pair: 'yes', image: same, beforeImage: same });
    await h.tap('rin', '保存');
    const htmlSame = await page(sameP);
    assert.match(htmlSame, /<div class="ba">/);
    assert.match(htmlSame, /デモの表示確認です（仕上がりと同じ写真。実際の施術前ではありません）/);
  } finally {
    await h.stop();
  }
});

test('4: 外部情報: 無効・許可リストの外なら fetch を一度も呼ばない（robots.txt も含む）。robots.txt の取得は外から呼べない', async () => {
  let calls = 0;
  const spy = async () => { calls++; return new Response('', { status: 200 }); };
  const disabled = new ExternalFetcher({ fetchImpl: spy, config: { enabled: false, sources: [{ origin: 'http://127.0.0.1:9' }] } });
  assert.equal((await disabled.fetchArticle('http://127.0.0.1:9/a')).ok, false);
  assert.equal(typeof /** @type {any} */ (disabled).robotsFor, 'undefined', 'robots.txt の取得は非公開');
  const enabled = new ExternalFetcher({ fetchImpl: spy, sleep: async () => {}, config: { enabled: true, sources: [{ origin: 'http://127.0.0.1:9', pathPrefix: '/ok/' }] } });
  assert.match((await enabled.fetchArticle('http://127.0.0.1:10/ok/a')).reason, /許可リストにない/);
  assert.match((await enabled.fetchArticle('http://127.0.0.1:9/ng/a')).reason, /許可リストにない/);
  assert.equal(calls, 0, 'ネットワークに出ていない');
  // 許可された発行元・パスなら robots.txt と本文の2回（robots.txt は同じ origin のものだけ）
  await enabled.fetchArticle('http://127.0.0.1:9/ok/a');
  assert.equal(calls, 2);
});

test('5: GA4・Search Console: 指標の欠けた行は null（欠測）。0 にしない。判断の理由にも「不明（欠測）」と書く', async () => {
  const srv = await mockServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    const b = JSON.parse(req.body);
    if (req.url.includes('runReport')) {
      return res.end(JSON.stringify({ rowCount: 2, rows: [
        { dimensionValues: [{ value: '/journal/a' }], metricValues: [] },
        { dimensionValues: [{ value: '/journal/b' }], metricValues: [{ value: '12' }, { value: 'NaN' }] },
      ] }));
    }
    const rows = b.dimensions[0] === 'query' ? [{ keys: ['q1'] }, { keys: ['q2'], clicks: 1, impressions: '' }] : [{ keys: ['/journal/a'], ctr: 0.1 }];
    res.end(JSON.stringify({ rows }));
  });
  try {
    const ga = await new Ga4DataClient({ propertyId: '1', tokenProvider: { token: async () => 't' }, endpoint: srv.origin }).loadEvidence({ end: '2026-12-15' });
    const a = ga.pages.find((p) => p.page === '/journal/a');
    assert.deepEqual(a.views, { current: null, previous: null });
    assert.equal(a.incomplete, true);
    const b = ga.pages.find((p) => p.page === '/journal/b');
    assert.equal(b.views.current, 12);
    assert.equal(b.sessions.current, null);
    assert.ok(ga.incompleteRows >= 2);
    const sc = await new SearchConsoleClient({ siteUrl: 'sc-domain:x', tokenProvider: { token: async () => 't' }, endpoint: srv.origin }).loadEvidence({ end: '2026-12-15' });
    assert.deepEqual(sc.queries.find((q) => q.query === 'q1').clicks, { current: null, previous: null });
    assert.equal(sc.queries.find((q) => q.query === 'q2').impressions.current, null, '空文字は 0 ではない');
    assert.equal(sc.pages[0].impressions.current, null);
    // 判断の理由
    const d = decideArticle({ question: 'q', articles: [{ slug: 'a', title: 'q', date: '2026-12-01' }], search: sc, analytics: ga, now: Date.parse('2026-12-18') });
    assert.ok(d.reasons.some((r) => /表示 不明（欠測）/.test(r)), d.reasons.join('\n'));
    assert.ok(d.reasons.some((r) => /閲覧：不明（欠測）/.test(r)));
    assert.ok(!d.reasons.some((r) => /表示 0回|閲覧：0回/.test(r)));
  } finally {
    await srv.close();
  }
});
