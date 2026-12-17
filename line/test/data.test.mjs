/**
 * サーバーを使わない単体の試験:
 *  - コラム候補の3条件（検索実績あり／欠測／既存記事と重複）で、順序・根拠・新規か更新かが変わる（F）
 *  - 根拠データの取り込み（Search Console・GA4 のエクスポート形式。未接続の API は欠測を返す）
 *  - コラム本文の生成仕様（模擬 AI）: 具体的な問いの小見出し・結論を繰り返さない・材料が無ければ Q&A だけ（E）
 *  - 悩みの初期値は入力した文に出てきたものだけ（C）
 *  - 撤回した事例を古い出力から取り除く写し（B）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScenarios, scenariosMarkdown } from '../tools/candidate-scenarios.mjs';
import { parseCsv, parseSearchConsoleQueriesCsv, parseSearchConsoleApiJson, parseGa4PagesCsv, parseGa4ApiJson, mergePeriods, SearchConsoleApiSource, Ga4DataApiSource } from '../core/sources.mjs';
import { MockAiWriter, headingFor, sentences } from '../core/ai.mjs';
import { suggestConcerns } from '../core/questions.mjs';
import { sanitizeHtml, sanitizeXml, findStructural } from '../core/revocation.mjs';
import { workMarkdown } from '../core/markdown.mjs';

test('候補の3条件: 検索実績あり→検索のある問いが1位／欠測→相談の多い問いが1位・検索の根拠なし／重複→同じ問いは「更新」', () => {
  const [search, missing, dup] = runScenarios();
  const short = (r) => r.list.map((c) => `${c.mode}:${c.title}`);
  assert.deepEqual(short(search), ['new:縮毛矯正のあと、シャンプーはいつからしていい？', 'new:くせを活かすか、縮毛矯正でまっすぐにするか、どう決める？']);
  assert.equal(search.list[0].whyNow, '検索での表示が増えている');
  assert.match(search.list[0].why.join('\n'), /検索（テストデータ 2026-11-19〜2026-12-16）：表示 165回（前期間 40回）・クリック 7回/);
  // 欠測: 検索の根拠を作らない。順序は相談の件数で入れ替わる
  assert.deepEqual(short(missing), ['new:くせを活かすか、縮毛矯正でまっすぐにするか、どう決める？', 'new:縮毛矯正のあと、シャンプーはいつからしていい？']);
  assert.ok(missing.list.every((c) => c.why.every((w) => !/検索|閲覧/.test(w))));
  assert.ok(missing.sources.includes('検索：欠測（Search Console は未接続）'));
  // 重複: 新しい記事を作らず既存記事の更新。閲覧は検索のクリックと別の行
  assert.equal(dup.list[0].mode, 'update');
  assert.equal(dup.list[0].target.slug, 'straight-shampoo');
  assert.equal(dup.list[0].title, '縮毛矯正のあと、シャンプーはいつから？', 'タイトルは既存記事のもの');
  assert.match(dup.list[0].why.join('\n'), /閲覧（テストデータ[^）]*）：\/journal\/straight-shampoo 210回（前期間 150回）/);
  assert.match(dup.list[0].why.join('\n'), /新しい記事にせず更新/);
  assert.equal(dup.list[0].related.slug, 'straight-shampoo');
  // すべてテストデータとして表示する
  for (const r of [search, missing, dup]) for (const c of r.list) assert.equal(c.testData, true);
  const md = scenariosMarkdown([search, missing, dup]);
  assert.match(md, /\| 検索実績あり \| 1 \|/);
  assert.match(md, /実測値ではありません/);
});

test('取り込み: Search Console（UI の Queries.csv・API の JSON）と GA4（CSV・Data API の JSON）。API は未接続なら欠測', () => {
  assert.deepEqual(parseCsv('a,"b,c",d\n"e""f",g,h\n'), [['a', 'b,c', 'd'], ['e"f', 'g', 'h']]);
  const q = parseSearchConsoleQueriesCsv('\uFEFFTop queries,Clicks,Impressions,CTR,Position\n"縮毛矯正 前髪",3,"1,200",0.25%,7.1\n');
  assert.deepEqual(q, [{ query: '縮毛矯正 前髪', clicks: 3, impressions: 1200 }]);
  assert.deepEqual(parseSearchConsoleQueriesCsv('上位のクエリ,クリック数,表示回数,CTR,掲載順位\nボブ,1,20,5%,3\n'), [{ query: 'ボブ', clicks: 1, impressions: 20 }]);
  assert.throws(() => parseSearchConsoleQueriesCsv('Page,Views\n/a,1\n'), /形式ではありません/);
  assert.deepEqual(parseSearchConsoleApiJson({ rows: [{ keys: ['ボブ'], clicks: 2, impressions: 30, ctr: 0.06, position: 4 }] }), [{ query: 'ボブ', clicks: 2, impressions: 30 }]);
  assert.deepEqual(mergePeriods([{ query: 'a', clicks: 1, impressions: 10 }], [{ query: 'a', clicks: 0, impressions: 4 }, { query: 'b', clicks: 1, impressions: 2 }]), [
    { query: 'a', impressions: { current: 10, previous: 4 }, clicks: { current: 1, previous: 0 } },
    { query: 'b', impressions: { current: 0, previous: 2 }, clicks: { current: 0, previous: 1 } },
  ]);
  assert.deepEqual(parseGa4PagesCsv('# comment\n# Start date: 20261119\nPage path and screen class,Views,Users\n/journal/a,12,10\n(other),3,3\n'), [{ page: '/journal/a', views: 12 }]);
  assert.deepEqual(parseGa4ApiJson({ rows: [{ dimensionValues: [{ value: '/journal/a' }], metricValues: [{ value: '7' }] }] }), [{ page: '/journal/a', views: 7 }]);
  assert.equal(new SearchConsoleApiSource().load().missing, true);
  assert.equal(new Ga4DataApiSource().load().missing, true);
});

test('コラム本文（模擬AI）: スタッフの答えから具体的な問いの小見出し。結論を繰り返さない。新しい事実を足さない', async () => {
  const ai = new MockAiWriter();
  const materials = {
    answer: ['乾かす前に毛先へ洗い流さないトリートメントをなじませ、根元から先に乾かすと、パサつきが目立ちにくくなります。'],
    conditions: ['静電気が気になる時期でも、オイルのつけすぎは勧めません。根元がぺたんとしやすくなります。'],
    care: ['毛先は最後に、風を上から当てて乾かしてください。', '乾かす前に毛先へ洗い流さないトリートメントをなじませ、根元から先に乾かすと、パサつきが目立ちにくくなります。'],
    beforeConsult: ['普段メガネをかけるか教えてください。'],
    cases: [],
  };
  const d = await ai.writeColumn({ title: '冬にパサつく髪、家でできることは？', topics: ['homecare'], authorId: 'rin', mode: 'new', materials });
  assert.deepEqual(d.sections.map((s) => s.h), ['オイルは、どのくらいつける？', '乾かす順番は？', 'メガネをよく使う人は？']);
  assert.ok(!d.sections.some((s) => /判断が分かれるところ|お手入れ/.test(s.h)), '一般的な見出しだけにしない');
  // 結論（冒頭の答え）と同じ文は本文に繰り返さない
  const body = d.sections.flatMap((s) => s.paras).join('');
  assert.ok(!body.includes('パサつきが目立ちにくくなります'));
  // 本文の文はすべて入力にある
  const input = JSON.stringify(materials);
  for (const sn of sentences(body)) assert.ok(input.includes(sn.replace(/。$/, '')), `入力にない文: ${sn}`);
  // 小見出しの言葉は、その段落にある
  for (const s of d.sections) {
    const words = s.h.match(/オイル|乾か|メガネ/g) ?? [];
    for (const w of words) assert.ok(s.paras.join('').includes(w), `${s.h} の「${w}」は段落にある`);
  }
  // 材料が答えだけなら、本文なしの短い Q&A
  const qa = await ai.writeColumn({ title: 'メンズパーマ、朝はどう乾かす？', topics: ['perm'], authorId: 'yuto', mode: 'new', materials: { answer: ['根元を指でこするように乾かし、毛先は最後に手でにぎって形を戻します。'], conditions: [], care: [], beforeConsult: [], cases: [] } });
  assert.equal(qa.answer, '根元を指でこするように乾かし、毛先は最後に手でにぎって形を戻します。');
  assert.deepEqual(qa.sections, []);
  // 言葉が無いときは、種類ごとの問い（作らない）
  assert.equal(headingFor('conditions', '前回から3か月以上あいた方に向いています。'), '向き・不向きは？');
});

test('悩みの初期値: 入力した文に出てきた言葉だけ（「軽く」だけでは毛量にしない）', () => {
  assert.deepEqual(suggestConcerns(['結べる長さを残したい。顔まわりは軽く見せたい。', '後ろは肩につく長さを残しました。', '根元から乾かすと、毛先が内に入ります。']), ['length']);
  assert.deepEqual(suggestConcerns(['赤みが気になる', '根元から乾かすだけで内に入ります。']), ['time', 'tone']);
  assert.deepEqual(suggestConcerns([undefined, '']), []);
});

test('撤回: 古い出力の HTML・sitemap から事例のリンク・画像・タイトルを除いた写しを作る。除けなければ ok: false', () => {
  const items = [{ postId: 'Pabc', slug: 'line-abc', structural: ['/works/line-abc', '/_astro/pabc-'], titles: ['結べるボブのカット'] }];
  const html = `<ul><li class="card"><a href="/works/line-abc"><img src="/_astro/pabc-r1-a1.X.webp" srcset="/_astro/pabc-r1-a1.Y.webp 2x" alt=""><h3>結べるボブのカット</h3></a></li><li><a href="/works/line-abcd">別の事例</a></li></ul>
<meta property="og:image" content="https://example.test/_astro/pabc-r1-a1.Z.jpg"><p>関連：結べるボブのカット</p>`;
  const r = sanitizeHtml(html, items);
  assert.equal(r.ok, true);
  assert.ok(!r.html.includes('line-abc"') && !r.html.includes('pabc-') && !r.html.includes('結べるボブのカット'));
  assert.ok(r.html.includes('/works/line-abcd'), '似た slug の別の事例は残す');
  assert.equal(findStructural('<a href="/works/line-abcd">', items), null);
  // 構造に依らない部分（JSON-LD など）に残れば ok: false → 配信側で 503
  assert.equal(sanitizeHtml('<script type="application/ld+json">{"url":"/works/line-abc"}</script>', items).ok, false);
  const xml = sanitizeXml('<urlset><url><loc>https://x/works/line-abc</loc></url><url><loc>https://x/works/a</loc></url></urlset>', items);
  assert.equal(xml.ok, true);
  assert.ok(!xml.html.includes('line-abc') && xml.html.includes('/works/a'));
});

test('photos[].focus と source: 選んだときだけ focus、source は毎回', () => {
  const md = workMarkdown({
    post: { id: 'P1', slug: 'line-1', created_at: '2026-12-17T00:00:00Z' },
    snap: { draft: { title: 't', lead: 'l', judgment: 'j' }, data: { treatments: ['cut'], hairstyle: 'bob', consent: { scope: 'face' } } },
    revision: 1,
    images: { after: [{ rel: 'a.jpg', alt: 'a', source: 'raw:Phz4l-BWJnY' }, { rel: 'b.jpg', alt: 'b', focus: '50% 20%', source: 'sha256:0123456789abcdef' }] },
    isDemo: true,
  });
  assert.match(md, /photos: \[\{"src":"a.jpg","alt":"a","source":"raw:Phz4l-BWJnY"\},\{"src":"b.jpg","alt":"b","focus":"50% 20%","source":"sha256:0123456789abcdef"\}\]/);
});

test('photos[].source: 素材写真とバイト単位で同じなら raw:<id>（見本と関連枠で並ばない）。それ以外は SHA-256 の先頭', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const { PROJECT_ROOT } = await import('../config.mjs');
  const { photoSource } = await import('../core/photo-source.mjs');
  assert.equal(photoSource(readFileSync(path.join(PROJECT_ROOT, 'src/assets/works/bob-window.jpg'))), 'raw:Phz4l-BWJnY');
  assert.match(photoSource(Buffer.from('not a stock photo')), /^sha256:[0-9a-f]{16}$/);
});
