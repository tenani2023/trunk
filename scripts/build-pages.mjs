// 先方確認用の GitHub Pages を組み立てる（R5）。
//
//   node scripts/build-pages.mjs <R2のdist> <base> [out]
//     例: node scripts/build-pages.mjs ../r2/dist /trunk dist-pages
//
// 構成（base が /trunk のとき）:
//   /trunk/           R2（改修前に公開していた版。タグ r2-live-baseline＝99e37fa をそのままビルドしたもの）
//   /trunk/a/ 〜 /e/  R5 のデザイン案 A〜E（dist-designs/<id>。先に node scripts/designs.mjs build all）
//   /trunk/designs/   6案の入口ページ
// 公開するのは静的ファイルだけ。LINE の仕組み・.private・原本・鍵は含めない（含まれていたら止める）。
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [r2Arg, baseArg, outArg = 'dist-pages'] = process.argv.slice(2);
if (!r2Arg || !baseArg?.startsWith('/')) { console.error('usage: build-pages.mjs <R2のdist> </base> [out]'); process.exit(1); }
const base = baseArg.replace(/\/+$/, '');
const R2 = path.resolve(r2Arg);
const OUT = path.resolve(ROOT, outArg);
const IDS = ['a', 'b', 'c', 'd', 'e'];

// 先方に見せる説明（点数や内部の評価は載せない）
const INFO = {
  a: { name: 'LIQUID', tone: '黒・流れる写真', text: '写真の髪が風になびくように揺れ、触れると流れる。ドラッグで回すスタイル集から、写真がそのまま詳細へひらく。' },
  b: { name: 'LAYERS', tone: '白・重なる紙', text: 'スクロールで紙が重なり、額の写真が画面いっぱいにひらく。気になる写真を「相談の束」に集めて、そのまま予約の相談へ。' },
  c: { name: 'ATELIER', tone: '霧の空間を歩く', text: '霧の中に吊られた作品の間を、スクロールで歩いて進む。担当者ごとの部屋で、作品とその人に出会う。' },
  d: { name: 'QUIET LIGHT', tone: '白黒・映画のような静けさ', text: '巨大な TRUNK の文字の中に、手仕事の白黒映像。指やカーソルで髪に光が差し、選んだ写真だけが色を取り戻す。' },
  e: { name: 'HAND', tone: '手描きの線と小さな幹', text: '美容師の手描きの線が写真の上で動き出し、小さな木の子「幹」が各章に登場。指でなぞって毛先を切ってみることもできる。' },
};

const copyDir = (src, dst) => { // fs.cpSync は日本語パスで落ちるため自前
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(a, b); else if (e.isFile()) copyFileSync(a, b);
  }
};
const rebase = (dir, b) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/rebase-dist.mjs'), b, dir], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`rebase failed: ${dir}`);
};

if (!existsSync(path.join(R2, 'index.html'))) throw new Error(`R2 の dist がない: ${R2}`);
rmSync(OUT, { recursive: true, force: true });

// 1) ルート = R2（そのまま、base だけ付け替え）
copyDir(R2, OUT);
for (const id of [...IDS, 'designs']) if (existsSync(path.join(R2, id))) throw new Error(`R2 に /${id}/ がある（衝突）`);
rebase(OUT, base);

// 2) /a/ 〜 /e/
for (const id of IDS) {
  const src = path.join(ROOT, 'dist-designs', id);
  if (!existsSync(path.join(src, 'index.html'))) throw new Error(`未ビルド: dist-designs/${id}`);
  const dst = path.join(OUT, id);
  copyDir(src, dst);
  rmSync(path.join(dst, '404.html'), { force: true }); // Pages はルートの 404 だけを使う
  rebase(dst, `${base}/${id}`);
}

// 3) 入口ページ
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const card = (href, letter, name, tone, text) => `<li><a href="${href}"><span class="l">${letter}</span><span class="n">${esc(name)}<small>${esc(tone)}</small></span><span class="t">${esc(text)}</span><span class="go" aria-hidden="true">→</span></a></li>`;
mkdirSync(path.join(OUT, 'designs'), { recursive: true });
writeFileSync(path.join(OUT, 'designs', 'index.html'), `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>TRUNK ホームページ デザイン案</title>
<style>
:root{color-scheme:light;font-family:system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif;--ink:#1a1a1a;--mute:#6b6b66;--line:#dcdad3}
*{box-sizing:border-box}body{margin:0;background:#f4f3ef;color:var(--ink);-webkit-font-smoothing:antialiased}
main{max-width:760px;margin:0 auto;padding:48px 20px 72px}
.brand{font-size:13px;letter-spacing:.32em;font-weight:600;margin:0 0 28px}
h1{font-size:22px;font-weight:600;letter-spacing:.04em;margin:0 0 12px;line-height:1.5}
.lead{font-size:14px;line-height:1.9;color:var(--mute);margin:0 0 36px}
h2{font-size:11px;letter-spacing:.2em;color:var(--mute);font-weight:600;margin:0 0 12px}
ul{list-style:none;margin:0 0 40px;padding:0;border-top:1px solid var(--line)}
li a{display:grid;grid-template-columns:52px 1fr 20px;grid-template-areas:"l n go" "l t go";gap:4px 14px;align-items:center;padding:20px 4px;border-bottom:1px solid var(--line);color:inherit;text-decoration:none;transition:background .2s}
li a:hover,li a:focus-visible{background:#ebe9e2}
.l{grid-area:l;font-size:30px;font-weight:300;line-height:1}
.n{grid-area:n;font-size:15px;font-weight:600;letter-spacing:.08em}.n small{font-weight:400;letter-spacing:.02em;color:var(--mute);font-size:12px;margin-left:10px}
.t{grid-area:t;font-size:13px;line-height:1.8;color:#3d3d3a}
.go{grid-area:go;color:var(--mute)}
.note{font-size:12px;line-height:1.9;color:var(--mute);margin:0}
</style></head><body><main>
<p class="brand">TRUNK</p>
<h1>ホームページのデザイン案</h1>
<p class="lead">新しいデザインの案 A〜E と、現在の版をご覧いただけます。どの案も、スクロールや指の操作で動きます。スマートフォンでもパソコンでも、実際のホームページと同じように操作できます。お好みの案をお知らせください。組み合わせ（「Bの雰囲気で、Aの最初の画面」など）のご希望も承ります。</p>
<h2>新しいデザインの案</h2>
<ul>${IDS.map((id) => card(`${base}/${id}/`, id.toUpperCase(), INFO[id].name, INFO[id].tone, INFO[id].text)).join('')}</ul>
<h2>現在の版</h2>
<ul>${card(`${base}/`, '—', '現在のデザイン', '改修前', '比較のための、現在の版です。')}</ul>
<p class="note">写真・料金・文章はすべて確認用の仮のものです（写真は無料素材のイメージで、実際の施術例ではありません）。本番では店舗の写真と情報に差し替えます。予約やお問い合わせは送信されません。</p>
</main></body></html>`);

// 4) 安全確認：非公開のものが混ざっていたら止める
const bad = [];
(function walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.name.startsWith('.') || /^(line|node_modules)$/.test(e.name) || /\.(env|pem|key|db|sqlite)$/i.test(e.name)) bad.push(path.relative(OUT, p));
    else if (e.isDirectory()) walk(p);
  }
})(OUT);
if (bad.length) { console.error('公開してはいけないものが含まれている:', bad); process.exit(1); }
console.log(`build-pages: ${OUT}（ルート=R2、${IDS.join('/')}、designs/）`);
