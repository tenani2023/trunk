// スタッフ用LINE（模擬）の操作を 390×844 で撮影し、流れごとの操作数（タップ・入力）を記録する。pnpm line:capture
//
// 出力先: 既定は docs/review/r3-f1/line/。変えるときは `pnpm line:capture -- <フォルダ>` か LINE_CAPTURE_OUT。
// 専用の非公開領域（.private/line-capture）でサーバーを起動し、模擬LINE画面を Playwright で操作する:
//   case          事例（カット＋カラー／仕上がりだけ／写真2枚／追加質問3問）→ 掲載 →「デモ反映済み」
//   caseBefore    事例（施術前あり。施術前は仕上がりと同じ素材写真の切り抜き = 別人の組み合わせを作らない）
//   consentStop   許可「未確認」で写真の前に止まる
//   columnCandidates コラム「AIにおまかせ」の候補（全タイトルの一覧）→「根拠を見る」
//   column        コラム「AIにおまかせ」→ 候補 → 一問だけ補足 → 掲載 →「デモ反映済み」
//   revocation    公開済みを管理 → 許可の撤回（再ビルドを失敗させ、古い出力から外して配信していることも撮る）→ 再実行
// 写真は src/assets/works の素材写真（スタイルイメージ）と、その切り抜きだけを使う（実在のお客様の写真ではない）。
// 生成される事例は isDemo: true（デモ表示）。
// 記録: capture-summary.json（R3 の数との比較・内訳）、taps.md（内訳の表）、candidate-scenarios.md（候補の3条件）
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { startServers } from '../line/app.mjs';
import { PROJECT_ROOT } from '../line/config.mjs';
import { demoUserId } from '../line/db.mjs';
import { sharp } from '../line/core/images.mjs';
import { scenariosMarkdown } from '../line/tools/candidate-scenarios.mjs';

const argOut = process.argv.slice(2).find((a) => !a.startsWith('-'));
const OUT = path.resolve(PROJECT_ROOT, argOut ?? process.env.LINE_CAPTURE_OUT ?? 'docs/review/r3-f1/line');
if (path.resolve(OUT).startsWith(path.resolve(PROJECT_ROOT, 'docs/review/r3') + path.sep) || path.resolve(OUT) === path.resolve(PROJECT_ROOT, 'docs/review/r3')) {
  throw new Error('R3 の提出物（docs/review/r3）は上書きしません。出力先を変えてください。');
}
const DATA = path.join(PROJECT_ROOT, '.private/line-capture');
const TMP = path.join(DATA, 'photos');
rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
mkdirSync(TMP, { recursive: true });
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (/^\d\d-.*\.png$|^capture-summary\.json$|^taps\.md$|^candidate-scenarios\.md$/.test(f)) rmSync(path.join(OUT, f), { force: true });

// 1枚目は素材写真そのもの、2枚目は同じ写真の毛先まわりの寄り。施術前も同じ写真の切り抜き（別人の写真を同じ事例に混ぜない）
const stock = path.join(PROJECT_ROOT, 'src/assets/works/bob-window.jpg');
const stock2 = path.join(PROJECT_ROOT, 'src/assets/works/short-layer.jpg');
const photos = [path.join(TMP, 'demo-stock-front.jpg'), path.join(TMP, 'demo-stock-detail.jpg')];
const photosB = [path.join(TMP, 'demo-stock2-front.jpg'), path.join(TMP, 'demo-stock2-detail.jpg')];
const beforePhoto = path.join(TMP, 'demo-stock2-before.jpg');
copyFileSync(stock, photos[0]);
copyFileSync(stock2, photosB[0]);
async function detail(src, out, box) {
  const { width: w = 0, height: h = 0 } = await sharp(src).metadata();
  await sharp(src).extract({ left: Math.round(w * box[0]), top: Math.round(h * box[1]), width: Math.round(w * box[2]), height: Math.round(h * box[3]) }).jpeg({ quality: 88 }).toFile(out);
}
await detail(stock, photos[1], [0.42, 0.34, 0.5, 0.5]);
await detail(stock2, photosB[1], [0.3, 0.3, 0.6, 0.6]);
// 「施術前」の代わり: 仕上がりと同じ素材写真（撮影の確認用。実際の前後ではない）
{
  const { width: w = 0, height: h = 0 } = await sharp(stock2).metadata();
  // 施術前の表示確認には、仕上がりと同じ素材写真をそのまま使う（加工して別の状態に見せない。サイトは原本の識別子が一致するときだけ比較を出す）
  copyFileSync(stock2, beforePhoto);
}

const { app, stop } = await startServers({ dataDir: DATA, port: 0, demoPort: 0, astroCacheDir: path.join(PROJECT_ROOT, '.private/astro-cache') });
const base = app.config.publicBase;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ja-JP' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

let shot = 0;
const shots = [];
async function snap(name, p = page, full = false) {
  shot += 1;
  const file = `${String(shot).padStart(2, '0')}-${name}.png`;
  await p.waitForTimeout(250);
  // 署名つきのプレビューURL（推測できない鍵）は撮影画像に残さない（R3-F1 引き渡し条件）
  await p.evaluate(() => {
    const re = /(https?:\/\/[^\s"<>]*\/(?:preview|img|media)\/)[^\s"<>]+/g;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (re.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(re, '$1（鍵は伏せています）');
  }).catch(() => {});
  if (full) {
    // walk the page so lazy images and reveals load before a full-page shot (capture artefact otherwise)
    await p.evaluate(async () => { const H = document.documentElement.scrollHeight; for (let y = 0; y < H; y += Math.round(innerHeight * 0.6)) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 200)); } scrollTo(0, 0); await new Promise((r) => setTimeout(r, 400)); });
    await p.evaluate(() => document.querySelectorAll('[data-reveal]').forEach((e) => e.classList.add('is-in')));
    // fixed UI (header, reserve bar, skip link) would otherwise be stamped mid-page in a full-page shot
    await p.addStyleTag({ content: '.rbar,.skip-link{display:none!important}.header{position:relative!important}' }).catch(() => {});
  }
  await p.screenshot({ path: path.join(OUT, file), fullPage: full });
  shots.push(file);
  console.log('  ', file);
}

/** 操作数（タップと入力）を流れごとに数え、押した順の内訳も残す */
const counts = {};
let flow = null;
const count = (k, label) => {
  if (!flow) return;
  counts[flow][k] += 1;
  counts[flow].steps.push(`${k === 'taps' ? 'タップ' : '入力'}：${label}`);
};
const begin = (name) => { flow = name; counts[name] = { taps: 0, inputs: 0, photosSelected: 0, steps: [] }; };

async function settle(timeout = 30_000) {
  await page.waitForFunction(() => !document.querySelector('.typing'), null, { timeout });
  await page.waitForTimeout(450);
}
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
async function chip(label) {
  const b = page.locator('#quick .chip').filter({ hasText: new RegExp(`^${reEsc(label)}$`) });
  await b.first().click();
  count('taps', label);
  await settle();
}
const hasChip = async (label) => (await page.locator('#quick .chip').filter({ hasText: new RegExp(`^${reEsc(label)}$`) }).count()) > 0;
/** カードのボタン（Flex） */
async function cardButton(label) {
  await page.locator('#log .fb__footer button, #log .fb__footer [role=button], #log .fb__footer a').filter({ hasText: label }).last().click();
  count('taps', `${label}（カード）`);
  await settle();
}
/** リッチメニュー（撮影時の見やすさのため、押したあとは畳む。開閉は操作数に数えない） */
async function setRich(open) {
  const cur = (await page.getAttribute('#menubar', 'aria-expanded')) === 'true';
  if (cur !== open) await page.click('#menubar');
}
async function rich(label) {
  await setRich(true);
  await page.locator('.rich button', { hasText: label }).click();
  count('taps', `メニュー「${label}」`);
  await settle();
  await setRich(false);
}
async function say(text) {
  await page.fill('#text', text);
  await page.press('#text', 'Enter');
  count('inputs', `文「${text.slice(0, 14)}…」`);
  await settle();
}
const receivedCount = () => page.evaluate(() => (document.querySelector('#log').textContent.match(/枚目を受け取りました/g) ?? []).length);
async function sendPhotos(files) {
  const before = await receivedCount();
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#quick .chip', { hasText: '写真を選ぶ' }).click();
  count('taps', '写真を選ぶ');
  (await chooser).setFiles(files);
  count('inputs', `写真${files.length}枚を選んで送る`);
  counts[flow].photosSelected += files.length;
  await page.waitForFunction((n) => (document.querySelector('#log').textContent.match(/枚目を受け取りました/g) ?? []).length >= n, before + files.length, { timeout: 30_000 });
  await settle();
}
async function waitText(re, timeout = 300_000) {
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#log').textContent), re.source, { timeout });
  await settle();
}
async function asUser(staffId) {
  await page.goto(`${base}/?user=${demoUserId(staffId)}`);
  await page.waitForTimeout(600);
}
const lastUrl = async (re) => (await page.locator('#log .bubble a').evaluateAll((as, src) => as.map((a) => a.href).filter((h) => new RegExp(src).test(h)), re.source)).at(-1);
/** 悩みを R3 の撮影と同じ組み合わせ（似合う長さ・朝の手間）にそろえる（入力した文から選ばれた初期値との差だけ押す） */
async function concernsLike(want) {
  for (const c of ['うねり・広がり', 'パサつき・傷み', '朝の手間', '似合う長さ', '毛量・ボリューム', '赤み・色落ち', '白髪']) {
    const on = await hasChip(`✓ ${c}`);
    if (on !== want.includes(c)) await chip(on ? `✓ ${c}` : c);
  }
}

const R3 = {
  case: { taps: 17, inputs: 5, source: 'R3 の撮影（docs/review/r3/line/capture-summary.json）' },
  caseBefore: { taps: 21, inputs: 6, source: 'R3 のコードの手順から算出（撮影なし）: case に「写真を選ぶ」「写真はこれで完了」「同じ方・同じ施術」「同じ角度」の4タップと写真の選択1回を加えたもの' },
  consentStop: { taps: 5, inputs: 0, source: 'R3 の撮影' },
  columnCandidates: { taps: null, inputs: null, source: 'R3 には無い操作（R3 は候補の文に取得日・数値を直接並べていた）' },
  column: { taps: 4, inputs: 1, source: 'R3 の撮影' },
  revocation: { taps: 4, inputs: 0, source: 'R3 のコードの手順から算出（撮影なし）: 公開済みを管理・番号・許可の撤回・撤回を記録して取り下げる' },
};

try {
  // ───────── 1. 事例（仕上がりだけ・写真2枚）（あおい）
  console.log('事例の投稿（仕上がりだけ）');
  await asUser('aoi');
  await snap('chat-start');
  begin('case');
  await rich('事例を投稿');
  await chip('カット');
  await chip('カラー');
  await snap('case-treatments');
  await chip('カット＋カラーで進む');
  await chip('ボブ');
  await snap('case-consent');
  await chip('顔出し可（18歳以上）');
  await sendPhotos(photos);
  await snap('case-photos');
  await chip('完了（仕上がりだけ）');
  await snap('case-photo-review-crop');
  await chip('表紙・切り取りOK');
  await say('結べる長さを残したい。顔まわりは軽く見せたい。');
  await say('後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。');
  await snap('case-question');
  await say('肌になじむ落ち着いたベージュ。ブリーチはなしです。');
  await say('根元から乾かすと、毛先が内に入ります。');
  await snap('case-review-price-staff-concerns');
  await concernsLike(['似合う長さ', '朝の手間']);
  await chip('この内容で進む');
  await waitText(/下書きができました/);
  await snap('case-confirm');
  const previewUrl = await lastUrl(/\/preview\//);
  const pv = await ctx.newPage();
  await pv.goto(previewUrl, { waitUntil: 'networkidle' });
  await snap('case-preview-page', pv);
  await snap('case-preview-page-full', pv, true);
  await pv.close();
  await page.bringToFront();
  await chip('掲載する');
  await waitText(/デモ反映済み/);
  flow = null;
  await snap('case-demo-published');
  const caseUrl = await lastUrl(/\/works\//);

  // ───────── 2. 事例（施術前あり）（ゆうと）
  console.log('事例の投稿（施術前あり）');
  await asUser('yuto');
  begin('caseBefore');
  await rich('事例を投稿');
  await chip('カット');
  await chip('カラー');
  await chip('カット＋カラーで進む');
  await chip('ショート');
  await chip('顔出し可（18歳以上）');
  await sendPhotos(photosB);
  await chip('施術前の写真も送る');
  await chip('表紙・切り取りOK');
  await sendPhotos([beforePhoto]);
  await chip('写真はこれで完了');
  await snap('case-before-pair-check');
  await chip('同じ方・同じ施術');
  await chip('同じ角度');
  await say('結べる長さを残したい。顔まわりは軽く見せたい。');
  await say('後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。');
  await say('肌になじむ落ち着いたベージュ。ブリーチはなしです。');
  await say('根元から乾かすと、毛先が内に入ります。');
  await concernsLike(['似合う長さ', '朝の手間']);
  await chip('この内容で進む');
  await waitText(/下書きができました/);
  await snap('case-before-confirm');
  await chip('掲載する');
  await waitText(/デモ反映済み/);
  flow = null;
  const caseBeforeUrl = await lastUrl(/\/works\//);

  // ───────── 3. 許可「未確認」で止まる（りん）
  console.log('許可「未確認」');
  await asUser('rin');
  begin('consentStop');
  await rich('事例を投稿');
  await chip('カラー');
  await chip('カラーで進む');
  await chip('ロング');
  await chip('未確認');
  flow = null;
  await snap('consent-unconfirmed-stop');

  // ───────── 4. コラムの候補: 全タイトルの一覧と「根拠を見る」（かなた）
  console.log('コラムの候補');
  await asUser('kanata');
  begin('columnCandidates');
  await rich('コラムを書く');
  await chip('AIにおまかせ（おすすめ）');
  await page.locator('#log .carousel').last().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await snap('column-candidates-cards');
  await page.locator('#log .bubble').last().evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await snap('column-candidates-list');
  await chip('根拠を見る');
  flow = null;
  await snap('column-candidates-evidence');

  // ───────── 5. コラム「AIにおまかせ」→ 掲載（りん）
  console.log('コラム');
  await asUser('rin');
  begin('column');
  await rich('コラムを書く');
  await snap('column-entry');
  await chip('AIにおまかせ（おすすめ）');
  await chip('1を選ぶ');
  await snap('column-follow-up');
  await say('静電気が気になる時期でも、オイルのつけすぎは勧めません。根元がぺたんとしやすくなります。');
  await waitText(/下書きができました/);
  await snap('column-confirm');
  const colPreview = await lastUrl(/\/preview\//);
  const pv2 = await ctx.newPage();
  await pv2.goto(colPreview, { waitUntil: 'networkidle' });
  await snap('column-preview-page-full', pv2, true);
  await pv2.close();
  await page.bringToFront();
  await chip('掲載する');
  await waitText(/デモ反映済み/);
  flow = null;
  await snap('column-demo-published');
  const columnUrl = await lastUrl(/\/journal\//);

  // ───────── 6. 未登録のユーザー
  await page.goto(`${base}/?user=${demoUserId('unknown')}`);
  await page.waitForTimeout(500);
  await page.locator('.rich button', { hasText: '事例を投稿' }).click();
  await settle();
  await snap('unknown-user-refused');

  // ───────── 7. デモ反映されたページ（390×844）
  console.log('デモ反映のページ');
  const demo = await ctx.newPage();
  const reveal = () => demo.evaluate(() => { for (const el of document.querySelectorAll('[data-reveal], .reveal')) el.classList.add('is-in'); });
  for (const [name, url] of [['demo-case-page', caseUrl], ['demo-case-before-page', caseBeforeUrl], ['demo-column-page', columnUrl]]) {
    await demo.goto(url, { waitUntil: 'networkidle' });
    await demo.waitForTimeout(600);
    await snap(name, demo);
    await reveal();
    await snap(`${name}-full`, demo, true);
  }
  await demo.goto(`${app.config.demoBase}/works`, { waitUntil: 'networkidle' });
  await snap('demo-works-list', demo);

  // ───────── 8. 許可の撤回（あおいの事例）。再ビルドを失敗させても、古い出力から外して配る → 再実行
  console.log('許可の撤回');
  await asUser('aoi');
  app.publisher.forceBuildFailure = true;
  begin('revocation');
  await rich('公開済みを管理');
  const caseSlug = new URL(caseUrl).pathname.split('/').pop();
  const caseTitle = app.posts.snapshot(app.posts.bySlug(caseSlug).id, 1).draft.title;
  const n = (await page.locator('#log .bubble').last().textContent()).split('\n').map((l) => l.trim()).find((l) => l.includes(caseTitle))?.match(/^(\d+)\./)?.[1]
    ?? (await page.locator('#log .bubble').last().textContent()).match(/(\d+)\.\s*事例｜/)?.[1];
  await chip(String(n));
  await chip('許可の撤回');
  await snap('revocation-confirm');
  await chip('撤回を記録して取り下げる');
  flow = null;
  await snap('revocation-stopped');
  await waitText(/取り下げできませんでした/);
  app.publisher.forceBuildFailure = false;
  await snap('revocation-rebuild-failed');
  const caseRes = await demo.goto(caseUrl, { waitUntil: 'load' });
  const caseStatus = caseRes?.status() ?? null;
  await snap('revocation-demo-case-410', demo);
  const listRes = await demo.goto(`${app.config.demoBase}/works`, { waitUntil: 'networkidle' });
  const guardHeader = listRes?.headers()['x-trunk-guard'] ?? null;
  await snap('revocation-demo-works-list-sanitized', demo);
  await chip('再実行');
  await waitText(/デモから取り下げました/);
  await snap('revocation-done');

  const ops = {};
  for (const [k, v] of Object.entries(counts)) ops[k] = { before: R3[k], after: { taps: v.taps, inputs: v.inputs, photosSelected: v.photosSelected }, steps: v.steps };
  const summary = {
    capturedAt: new Date().toISOString(),
    viewport: '390x844 @2x (chromium, isMobile)',
    note: '模擬LINE（ローカル）。写真は src/assets/works の素材写真（スタイルイメージ）とその切り抜きで、実在のお客様ではありません。施術前ありの事例の「施術前」も同じ素材写真の切り抜きで、実際の施術の前後ではありません。生成した事例は isDemo: true。',
    counting: 'タップ = ボタン・チップ・メニュー・カードのボタン（「写真を選ぶ」も1タップ）。入力 = 文章の送信と写真の選択（1回の選択で複数枚を送れる）。リッチメニューの開閉は数えない。「掲載する」まで。',
    conditionsCase: 'R3 と同じ入力文・同じ写真2枚・同じ悩み（似合う長さ・朝の手間）。悩みは入力した文から選ばれた初期値（似合う長さ）との差だけ押す。',
    operations: ops,
    revocation: { demoCaseStatusAfterRevocation: caseStatus, worksListGuardHeader: guardHeader },
    urls: { case: caseUrl, caseBefore: caseBeforeUrl, column: columnUrl },
    screenshots: shots,
    pageErrors: errors,
  };
  writeFileSync(path.join(OUT, 'capture-summary.json'), JSON.stringify(summary, null, 2));
  const label = { case: '事例（仕上がりだけ・写真2枚・追加質問3問）', caseBefore: '事例（施術前あり・仕上がり2枚＋施術前1枚）', consentStop: '許可「未確認」で停止', columnCandidates: 'コラム候補の一覧＋根拠を見る', column: 'コラム AIにおまかせ → 掲載', revocation: '許可の撤回（停止まで）' };
  const md = ['# 投稿の手数（R3 → R3-F1）', '', `撮影 ${summary.capturedAt}・${summary.viewport}`, '', summary.counting, '', '| 流れ | R3 タップ＋入力 | R3-F1 タップ＋入力 | R3 の数の出どころ |', '|---|---|---|---|'];
  for (const [k, v] of Object.entries(ops)) md.push(`| ${label[k] ?? k} | ${v.before?.taps == null ? '—' : `${v.before.taps}＋${v.before.inputs}`} | ${v.after.taps}＋${v.after.inputs} | ${v.before?.source ?? ''} |`);
  md.push('', '## 内訳（R3-F1）', '');
  for (const [k, v] of Object.entries(ops)) md.push(`### ${label[k] ?? k}`, '', ...v.steps.map((s, i) => `${i + 1}. ${s}`), '');
  writeFileSync(path.join(OUT, 'taps.md'), md.join('\n'));
  writeFileSync(path.join(OUT, 'candidate-scenarios.md'), `# コラム候補の3条件（テストデータ）\n\n${scenariosMarkdown()}`);
  console.log(JSON.stringify(Object.fromEntries(Object.entries(ops).map(([k, v]) => [k, v.after])), null, 2));
  if (errors.length) console.log('page errors:', errors);
} finally {
  await browser.close();
  await stop();
}
