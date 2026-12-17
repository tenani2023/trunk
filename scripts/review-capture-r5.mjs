// R5: 全デザイン案の提出用キャプチャを「最終コミットのスナップショット」から撮る（R4-D の仕組みを全案に拡張）。
//
//   node scripts/review-capture-r5.mjs <空の出力先> [--ids a,b,c] [--skip-motion] [--skip-conditions]
//
// 1. 未コミットの変更（未追跡を含む）があれば止める／出力先が空でなければ止める
// 2. HEAD を .private/review-build/<commit>/tree に取り出す（node_modules はジャンクション。片付けでリンクだけ外す）
// 3. スナップショットで各案（designs/<id>）と比較用の R4（本体）をビルドし、build-info の commit を照合
// 4. 案ごとに PID 管理のサーバーで配信し、撮る:
//    screens/  トップ 8 サイズ（360・375×667・390×844・430×932・768・1024・1440×900・1920×1080）＋ 代表ページの全体（390・1440）
//    motion/   操作動画（SP・PC、コマ送り）
//    conditions/ 低速回線・フォントなし・JS なし・動き抑制・メニュー・再訪・WebKit
// 5. 撮影中に HEAD が変わったら失敗。manifest.json（commit・各案の distHash・全ファイルの SHA-256）
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, stop } from './proc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [outArg, ...flags] = process.argv.slice(2);
if (!outArg) { console.error('usage: review-capture-r5.mjs <outDir> [--ids a,b] [--skip-motion] [--skip-conditions]'); process.exit(1); }
const OUT = path.resolve(outArg);
const has = (f) => flags.includes(f);
const val = (k) => { const i = flags.indexOf(k); return i >= 0 ? flags[i + 1] : null; };
const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const run = (cwd, args, env = {}) => { const r = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } }); if (r.status !== 0) throw new Error(`failed: node ${args.join(' ')}`); };
const PAGES = '/,/works,/works/long-light,/staff,/staff/aoi,/journal/bob-how-short,/menu';
const TOP_SIZES = '360x780,375x667,390x844,430x932,768x1024,1024x768,1440x900,1920x1080';

if (git(['status', '--porcelain']).length) { console.error('未コミットの変更（未追跡を含む）があります。コミットしてから撮影してください。'); process.exit(1); }
if (existsSync(OUT) && readdirSync(OUT).length) { console.error(`出力先が空ではありません: ${OUT}`); process.exit(1); }
const head = git(['rev-parse', 'HEAD']);

const buildRoot = path.join(ROOT, '.private', 'review-build', `r5-${head.slice(0, 12)}`);
const tree = path.join(buildRoot, 'tree');
const unlinkModules = () => {
  const nm = path.join(tree, 'node_modules');
  if (!existsSync(nm)) return;
  if (process.platform === 'win32') execFileSync('cmd', ['/c', 'rmdir', nm], { stdio: 'ignore' }); else rmSync(nm, { force: true });
  if (existsSync(nm)) throw new Error(`node_modules のリンクを外せない: ${nm}`);
};
const cleanup = () => {
  try { unlinkModules(); } catch (e) { console.error(String(e)); return; }
  try { git(['worktree', 'remove', '--force', tree]); } catch {}
  rmSync(tree, { recursive: true, force: true });
  git(['worktree', 'prune']);
};
if (existsSync(tree)) cleanup();
mkdirSync(buildRoot, { recursive: true });
git(['worktree', 'add', '--detach', tree, head]);
try {
  if (process.platform === 'win32') execFileSync('cmd', ['/c', 'mklink', '/J', path.join(tree, 'node_modules'), path.join(ROOT, 'node_modules')], { stdio: 'ignore' });
  else execFileSync('ln', ['-s', path.join(ROOT, 'node_modules'), path.join(tree, 'node_modules')]);
  const astro = path.join(tree, 'node_modules/astro/bin/astro.mjs');
  run(tree, ['scripts/build-fonts-css.mjs']);
  const all = readdirSync(path.join(tree, 'designs'), { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(path.join(tree, 'designs', d.name, 'astro.config.mjs'))).map((d) => d.name).sort();
  const ids = val('--ids') ? val('--ids').split(',') : all;
  const builds = {};
  for (const id of ids) {
    run(tree, [astro, 'build', '--config', `designs/${id}/astro.config.mjs`]);
    run(tree, ['scripts/build-info.mjs', `dist-designs/${id}`]);
    builds[id] = JSON.parse(readFileSync(path.join(tree, 'dist-designs', id, 'build-info.json'), 'utf8'));
    if (builds[id].commit !== head || builds[id].dirty) throw new Error(`build-info mismatch for ${id}`);
  }
  // R4 (comparison)
  run(tree, [astro, 'build']); run(tree, ['scripts/build-info.mjs', 'dist']);
  builds.r4 = JSON.parse(readFileSync(path.join(tree, 'dist', 'build-info.json'), 'utf8'));
  mkdirSync(OUT, { recursive: true });
  for (const id of [...ids, 'r4']) {
    const dist = id === 'r4' ? path.join(tree, 'dist') : path.join(tree, 'dist-designs', id);
    const name = `r5cap-${id}`;
    const srv = await start(name, ['node', path.join(tree, 'scripts/serve-static.mjs'), dist, '{PORT}']);
    const base = `http://127.0.0.1:${srv.port}`;
    await new Promise((r) => setTimeout(r, 800));
    try {
      const served = await (await fetch(`${base}/build-info.json`)).json();
      if (served.distHash !== builds[id].distHash) throw new Error(`served build mismatch for ${id}`);
      const o = path.join(OUT, id);
      run(tree, ['scripts/shoot.mjs', base, path.join(o, 'screens'), '-', '/', TOP_SIZES, '--reduce', '--wait=1200']);
      run(tree, ['scripts/shoot.mjs', base, path.join(o, 'screens'), '-', PAGES, '390x844,1440x900', '--full', '--reduce', '--wait=700']);
      if (!has('--skip-motion')) run(tree, ['scripts/motion-capture.mjs', base, path.join(o, 'motion'), '--device', 'both', '--frames']);
      if (!has('--skip-conditions')) run(tree, ['scripts/shoot-conditions.mjs', base, path.join(o, 'conditions'), '/,/works/long-light']);
    } finally { stop(name); }
  }
  if (git(['rev-parse', 'HEAD']) !== head) throw new Error('撮影中に HEAD が変わった。撮り直してください');
  const walk = (d) => readdirSync(d).sort().flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(OUT).filter((f) => path.basename(f) !== 'manifest.json').map((f) => ({ path: path.relative(OUT, f).replace(/\\/g, '/'), sha256: createHash('sha256').update(readFileSync(f)).digest('hex'), bytes: statSync(f).size }));
  writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ commit: head, shortCommit: head.slice(0, 7), branch: git(['rev-parse', '--abbrev-ref', 'HEAD']), builds, capturedAt: new Date().toISOString(), source: 'git worktree snapshot of the commit (working tree not read)', files }, null, 2));
  console.log(`review-capture-r5: ${files.length} files from ${head.slice(0, 7)} → ${OUT}`);
} finally { cleanup(); }
