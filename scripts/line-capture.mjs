// スタッフ用LINE（模擬）の操作を 390×844 で撮影する。pnpm line:capture
//
// 専用の非公開領域（.private/line-capture）でサーバーを起動し、模擬LINE画面を Playwright で操作する:
//   1. 事例の投稿（カット＋カラー／仕上がりだけ／写真2枚）→ 確認画面 → プレビュー → 掲載 →「デモ反映済み」
//   2. 許可「未確認」で写真の前に止まる
//   3. コラム「AIにおまかせ」→ 候補 → 一問だけ補足 → 確認画面 → 掲載 →「デモ反映済み」
//   4. デモ反映されたページ（.private/line-capture/demo-dist）を 390×844 で開く
// 写真は src/assets/works の素材写真（スタイルイメージ）1枚と、その寄りの切り抜きを一時フォルダに用意して使う。
// 実在のお客様の写真ではないため、生成される事例は isDemo: true（デモ表示）になる。
// 画像は docs/review/r3/line/NN-*.png、操作数は capture-summary.json に保存する。
import { chromium } from '@playwright/test';
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startServers } from '../line/app.mjs';
import { PROJECT_ROOT } from '../line/config.mjs';
import { demoUserId } from '../line/db.mjs';
import { sharp } from '../line/core/images.mjs';

const OUT = path.join(PROJECT_ROOT, 'docs/review/r3/line');
const DATA = path.join(PROJECT_ROOT, '.private/line-capture');
const TMP = path.join(DATA, 'photos');
rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
mkdirSync(TMP, { recursive: true });
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
// 1枚目は素材写真そのもの、2枚目は同じ写真の毛先まわりの寄り（別人の写真を同じ事例に混ぜない）
const stock = path.join(PROJECT_ROOT, 'src/assets/works/bob-window.jpg');
const photos = [path.join(TMP, 'demo-stock-front.jpg'), path.join(TMP, 'demo-stock-detail.jpg')];
copyFileSync(stock, photos[0]);
{
  const { width: w = 0, height: h = 0 } = await sharp(stock).metadata();
  await sharp(stock).extract({ left: Math.round(w * 0.42), top: Math.round(h * 0.34), width: Math.round(w * 0.5), height: Math.round(h * 0.5) }).jpeg({ quality: 88 }).toFile(photos[1]);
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
  await p.screenshot({ path: path.join(OUT, file), fullPage: full });
  shots.push(file);
  console.log('  ', file);
}

/** 操作数（タップと入力）を流れごとに数える */
const counts = {};
let flow = null;
const count = (k) => { if (flow) counts[flow][k] += 1; };
const begin = (name) => { flow = name; counts[name] = { taps: 0, inputs: 0, photosSelected: 0 }; };

async function settle(timeout = 20_000) {
  await page.waitForFunction(() => !document.querySelector('.typing'), null, { timeout });
  await page.waitForTimeout(450);
}
async function chip(label) {
  const b = page.locator('#quick .chip', { hasText: label }).filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });
  await b.first().click();
  count('taps');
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
  count('taps');
  await settle();
  await setRich(false);
}
async function say(text) {
  await page.fill('#text', text);
  await page.press('#text', 'Enter');
  count('inputs');
  await settle();
}
async function sendPhotos(files) {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#quick .chip', { hasText: '写真を選ぶ' }).click();
  count('taps');
  (await chooser).setFiles(files);
  count('inputs');
  counts[flow].photosSelected += files.length;
  await page.waitForFunction((n) => (document.querySelector('#log').textContent.match(/枚目を受け取りました/g) ?? []).length >= n, files.length, { timeout: 30_000 });
  await settle();
}
async function waitText(re, timeout = 240_000) {
  await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#log').textContent), re.source, { timeout });
  await settle();
}
async function asUser(staffId) {
  await page.goto(`${base}/?user=${demoUserId(staffId)}`);
  await page.waitForTimeout(600);
}
const lastUrl = async (re) => (await page.locator('#log .bubble a').evaluateAll((as, src) => as.map((a) => a.href).filter((h) => new RegExp(src).test(h)), re.source)).at(-1);

try {
  // ───────── 1. 事例の投稿（あおい）
  console.log('事例の投稿');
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
  await chip('顔出し可');
  await chip('いいえ');
  await chip('仕上がりだけ');
  await sendPhotos(photos);
  await snap('case-photos');
  await chip('写真はこれで完了');
  await snap('case-photo-review');
  await chip('この並びでOK');
  await chip('あおい（自分）');
  await say('結べる長さを残したい。顔まわりは軽く見せたい。');
  await say('後ろは肩につく長さを残し、顔まわりだけあごの線で切りました。');
  await snap('case-question');
  await say('肌になじむ落ち着いたベージュ。ブリーチはなしです。');
  await say('根元から乾かすと、毛先が内に入ります。');
  await chip('似合う長さ');
  await chip('朝の手間');
  await chip('これで進む');
  await snap('case-price');
  await chip('この内容で載せる');
  await snap('case-confirm');
  // スマホ用プレビュー（確認用・未掲載）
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

  // ───────── 2. 許可「未確認」で止まる（りん）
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

  // ───────── 3. コラム「AIにおまかせ」（りん）
  console.log('コラム');
  begin('column');
  await rich('コラムを書く');
  await snap('column-entry');
  await chip('AIにおまかせ（おすすめ）');
  await page.locator('#log .carousel').last().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await snap('column-candidates');
  await chip('1を選ぶ');
  await snap('column-follow-up');
  await say('静電気が気になる時期でも、オイルのつけすぎは勧めません。根元がぺたんとしやすくなります。');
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

  // ───────── 4. 未登録のユーザー
  await page.goto(`${base}/?user=${demoUserId('unknown')}`);
  await page.waitForTimeout(500);
  await page.locator('.rich button', { hasText: '事例を投稿' }).click();
  await settle();
  await snap('unknown-user-refused');

  // ───────── 5. デモ反映されたページ（390×844）
  console.log('デモ反映のページ');
  const demo = await ctx.newPage();
  for (const [name, url] of [['demo-case-page', caseUrl], ['demo-column-page', columnUrl]]) {
    await demo.goto(url, { waitUntil: 'networkidle' });
    await demo.waitForTimeout(600);
    await snap(name, demo);
    await demo.evaluate(() => { for (const el of document.querySelectorAll('[data-reveal], .reveal')) el.classList.add('is-in'); });
    await snap(`${name}-full`, demo, true);
  }
  await demo.goto(`${app.config.demoBase}/works`, { waitUntil: 'networkidle' });
  await snap('demo-works-list', demo);

  const summary = {
    capturedAt: new Date().toISOString(),
    viewport: '390x844 @2x (chromium, isMobile)',
    note: '模擬LINE（ローカル）。写真は src/assets/works の素材写真（スタイルイメージ）で、実在のお客様ではありません。生成した事例は isDemo: true。',
    operations: {
      case: { ...counts.case, description: 'メニュー「事例を投稿」から「デモ反映済み」まで（カット＋カラー／仕上がりだけ／写真2枚／追加質問3問）。タップ = ボタン・チップ・メニュー、入力 = 文章の送信と写真の選択' },
      consentStop: { ...counts.consentStop, description: '許可「未確認」で止まるまで' },
      column: { ...counts.column, description: 'メニュー「コラムを書く」→「AIにおまかせ」→ 候補 → 一問の補足 → 掲載 →「デモ反映済み」' },
    },
    urls: { case: caseUrl, column: columnUrl },
    screenshots: shots,
    pageErrors: errors,
  };
  writeFileSync(path.join(OUT, 'capture-summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary.operations, null, 2));
  if (errors.length) console.log('page errors:', errors);
} finally {
  await browser.close();
  await stop();
}
