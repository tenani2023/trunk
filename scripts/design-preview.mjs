// R5: 同じ Wi-Fi のスマホから各デザイン案を切り替えて確認するローカルプレビュー。
//
//   node scripts/design-preview.mjs prepare        各案（dist-designs/<id>）と比較用の R4・R2 を dist-preview/<id>/ に写し、
//                                                  /<id>/ 配下で動くように URL を書き換え、入口ページ（dist-preview/index.html）を作る
//   node scripts/design-preview.mjs start          LAN に配信（空きポート。scripts/proc.mjs で PID を記録）。URL を表示
//   node scripts/design-preview.mjs stop           自分で起動した配信だけを PID で止める
//   node scripts/design-preview.mjs serve <port>   （内部用）配信本体
//
// 安全: 配信するのは dist-preview/ の静的ファイルだけ（GET/HEAD のみ・ドットファイルと上位ディレクトリへの移動は拒否・
// 一覧表示なし）。LINE の管理機能・.private/・原本・鍵は配信しない。外部トンネルは使わない。
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist-preview');

function prepare() {
  const { designIds } = awaitImport();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  const entries = [];
  const add = (id, src, meta) => {
    if (!existsSync(path.join(src, 'index.html'))) return;
    const dst = path.join(OUT, id);
    copyDir(src, dst);
    const r = spawnSync(process.execPath, ['scripts/rebase-dist.mjs', `/${id}`, dst], { cwd: ROOT, stdio: 'ignore' });
    if (r.status !== 0) throw new Error(`rebase failed for ${id}`);
    let build = null;
    try { build = JSON.parse(readFileSync(path.join(dst, 'build-info.json'), 'utf8')); } catch {}
    entries.push({ id, ...meta, build });
  };
  for (const id of designIds) {
    let meta = { name: id.toUpperCase(), concept: '' };
    try { meta = { ...meta, ...JSON.parse(readFileSync(path.join(ROOT, 'designs', id, 'design.json'), 'utf8')) }; } catch {}
    add(id, path.join(ROOT, 'dist-designs', id), meta);
  }
  add('r4', path.join(ROOT, 'dist'), { name: 'R4（公開中の版の系統）', concept: '比較用。現行のデザイン', reference: true });
  add('r2', path.join(ROOT, '..', 'kan_baseline', 'dist'), { name: 'R2（以前の版）', concept: '比較用。R3 より前のデザイン', reference: true });
  writeFileSync(path.join(OUT, 'index.html'), indexHtml(entries));
  console.log(`prepared ${entries.length}: ${entries.map((e) => e.id).join(', ')}`);
}

function awaitImport() {
  // designs.mjs exports designIds(); read the folder the same way without importing (keeps this script sync)
  const dir = path.join(ROOT, 'designs');
  const ids = require_readdir(dir).filter((n) => !n.startsWith('_') && existsSync(path.join(dir, n, 'astro.config.mjs')));
  return { designIds: ids.sort() };
}
function require_readdir(d) { return existsSync(d) ? (statSync(d).isDirectory() ? readdirSyncSafe(d) : []) : []; }
import { readdirSync } from 'node:fs';
function readdirSyncSafe(d) { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); }

// fs.cpSync はパスに日本語を含むと Windows で落ちる（Node の不具合）ため、自前で再帰コピーする
function copyDir(src, dst) {
  mkdirSync(dst, { recursive: true });
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(a, b); else if (e.isFile()) copyFileSync(a, b);
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function indexHtml(entries) {
  const designs = entries.filter((e) => !e.reference);
  const refs = entries.filter((e) => e.reference);
  const item = (e) => `<li><a href="/${e.id}/"><span class="id">${esc(e.id.toUpperCase())}</span><span class="name">${esc(e.name)}</span><span class="concept">${esc(e.concept)}</span><span class="build">${esc(e.build?.shortCommit ?? '')}${e.build?.dirty ? ' · 未コミット' : ''}</span></a></li>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>TRUNK R5 — デザイン案の比較（ローカル）</title>
<style>
  :root{color-scheme:light;font-family:system-ui,-apple-system,"Hiragino Sans","Yu Gothic UI",sans-serif}
  body{margin:0;padding:24px 18px 48px;background:#f2f2f0;color:#1b1b1b}
  h1{font-size:15px;font-weight:600;letter-spacing:.04em;margin:0 0 4px}
  p{font-size:12px;color:#666;margin:0 0 20px;line-height:1.7}
  ul{list-style:none;margin:0 0 28px;padding:0;display:grid;gap:10px}
  a{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;padding:14px 16px;background:#fff;border:1px solid #ddd;border-radius:6px;color:inherit;text-decoration:none}
  a:active{background:#eee}
  .id{grid-row:span 3;font-size:22px;font-weight:700;min-width:2.2em}
  .name{font-size:14px;font-weight:600}.concept{font-size:12px;color:#555;line-height:1.6}.build{font-size:11px;color:#999}
  h2{font-size:12px;font-weight:600;color:#888;margin:0 0 8px;letter-spacing:.08em}
</style></head><body>
<h1>TRUNK R5 — デザイン案の比較</h1>
<p>ローカル確認用（同じ Wi-Fi の端末だけ）。各案はタップで開きます。戻るときはブラウザの「戻る」か、このページ（/）を開いてください。<br>各サイトはデモです（写真・店舗情報・料金は仮。予約は送信されません）。</p>
<h2>デザイン案</h2><ul>${designs.map(item).join('')}</ul>
<h2>比較用</h2><ul>${refs.map(item).join('')}</ul>
</body></html>`;
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain', '.xml': 'application/xml', '.ico': 'image/x-icon' };
function serve(port) {
  const base = OUT;
  http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
    if (p.split('/').some((seg) => seg.startsWith('.'))) { res.writeHead(404); return res.end(); }
    let f = path.normalize(path.join(base, p));
    if (!f.startsWith(base)) { res.writeHead(404); return res.end(); }
    if (existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!existsSync(f) && existsSync(f + '.html')) f += '.html';
    if (!existsSync(f) || !statSync(f).isFile()) {
      const id = p.split('/')[1]; const nf = path.join(base, id ?? '', '404.html');
      res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(existsSync(nf) ? readFileSync(nf) : 'not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-robots-tag': 'noindex' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(f).pipe(res);
  }).listen(Number(port), '0.0.0.0', () => console.log(`design-preview serving ${base} on 0.0.0.0:${port}`));
}

const lanIps = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'prepare') prepare();
else if (cmd === 'serve') serve(arg);
else if (cmd === 'start') {
  const { start } = await import('./proc.mjs');
  const rec = await start('design-preview', ['node', 'scripts/design-preview.mjs', 'serve', '{PORT}'], { port: 4600 });
  console.log(`started (PID ${rec.pid}). スマホ（同じ Wi-Fi）で:`);
  for (const ip of lanIps()) console.log(`  http://${ip}:${rec.port}/`);
  console.log(`  このPC: http://127.0.0.1:${rec.port}/`);
} else if (cmd === 'stop') {
  const { stop } = await import('./proc.mjs');
  console.log(stop('design-preview'));
} else { console.error('usage: design-preview.mjs prepare | start | stop'); process.exit(1); }
