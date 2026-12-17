// 提出用の画像・動画を「最終コミットと同一のビルド成果物」から撮る（R4-D）。
//
//   node scripts/review-capture.mjs <outDir> [--skip-line] [--skip-motion] [--skip-shots] [--motion-variants]
//
// 作業ツリーは一切読まない。HEAD のコミットを専用の作業ツリー（git worktree --detach）に取り出し、
// ビルド・配信・撮影スクリプト・LINE の撮影（隔離ビルドを含む）をすべてそのスナップショットから実行する。
// 1. 作業ツリーに未コミットの変更（未追跡を含む）があれば止める（何を提出したかを HEAD と一致させるため）
// 2. 出力先は空でなければ止める（古い画像・動画が新しい manifest に混ざらないように）
// 3. .private/review-build/<commit>/tree に HEAD を取り出し、node_modules はジャンクションで共有
// 4. そこで astro build → build-info.json（commit・distHash）を確かめる
// 5. scripts/proc.mjs で空きポートに配信（PID を記録し、終わったら PID で止める）→ 静止画・操作動画
// 6. LINE の撮影もスナップショットの scripts/line-capture.mjs で（PROJECT_ROOT＝スナップショット）
// 7. 撮影後、HEAD が変わっていないことを確かめ、manifest.json（commit・distHash・今回作った各ファイルの SHA-256）を書く
// 8. スナップショットの作業ツリーを片付ける
//   --motion-variants: 不採用の動きの案（editorial・minimal）も同じスナップショットから PUBLIC_MOTION を変えてビルドし、比較用に撮る
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, stop } from './proc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [outArg, ...flags] = process.argv.slice(2);
if (!outArg) { console.error('usage: review-capture.mjs <outDir> [--skip-line] [--skip-motion] [--skip-shots] [--motion-variants]'); process.exit(1); }
const OUT = path.resolve(outArg);
const has = (f) => flags.includes(f);
const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const run = (cwd, args, env = {}) => { const r = spawnSync(process.execPath, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } }); if (r.status !== 0) throw new Error(`failed: node ${args.join(' ')}`); };

// 1–2
if (git(['status', '--porcelain']).length) { console.error('未コミットの変更（未追跡を含む）があります。コミットしてから撮影してください。'); process.exit(1); }
if (existsSync(OUT) && readdirSync(OUT).length) { console.error(`出力先が空ではありません: ${OUT}（新しい空のディレクトリを指定してください）`); process.exit(1); }
const head = git(['rev-parse', 'HEAD']);

// 3. snapshot of HEAD
const buildRoot = path.join(ROOT, '.private', 'review-build', head.slice(0, 12));
const tree = path.join(buildRoot, 'tree');
if (existsSync(tree)) { try { git(['worktree', 'remove', '--force', tree]); } catch {} rmSync(tree, { recursive: true, force: true }); }
git(['worktree', 'prune']);
mkdirSync(buildRoot, { recursive: true });
git(['worktree', 'add', '--detach', tree, head]);
// node_modules はジャンクション（共有）。作業ツリーを消す前にリンクだけを外す（リンク先＝本体の node_modules を消さない）
const unlinkModules = () => {
  const nm = path.join(tree, 'node_modules');
  if (!existsSync(nm)) return;
  if (process.platform === 'win32') execFileSync('cmd', ['/c', 'rmdir', nm], { stdio: 'ignore' }); // rmdir on a junction removes only the link
  else rmSync(nm, { force: true });
  if (existsSync(nm)) throw new Error(`node_modules のリンクを外せない: ${nm}（作業ツリーを消さずに止めます）`);
};
const cleanup = () => {
  try { unlinkModules(); } catch (e) { console.error(String(e)); return; }
  try { git(['worktree', 'remove', '--force', tree]); } catch {}
  rmSync(tree, { recursive: true, force: true });
  git(['worktree', 'prune']);
};
try {
  if (process.platform === 'win32') execFileSync('cmd', ['/c', 'mklink', '/J', path.join(tree, 'node_modules'), path.join(ROOT, 'node_modules')], { stdio: 'ignore' });
  else execFileSync('ln', ['-s', path.join(ROOT, 'node_modules'), path.join(tree, 'node_modules')]);
  if (git(['rev-parse', 'HEAD'], tree) !== head) throw new Error('スナップショットが HEAD と一致しない');

  // 4. build inside the snapshot
  const dist = path.join(tree, 'dist');
  const astro = path.join(tree, 'node_modules/astro/bin/astro.mjs');
  run(tree, ['scripts/build-fonts-css.mjs']);
  run(tree, [astro, 'build']);
  run(tree, ['scripts/build-info.mjs', dist]);
  const info = JSON.parse(readFileSync(path.join(dist, 'build-info.json'), 'utf8'));
  if (info.commit !== head || info.dirty) throw new Error(`build-info が HEAD の未変更ビルドではない: ${JSON.stringify(info)}`);

  mkdirSync(OUT, { recursive: true });
  const name = `review-${head.slice(0, 7)}`;
  // 5. serve that build (PID-tracked) and capture with the snapshot's own scripts
  const srv = await start(name, ['node', path.join(tree, 'scripts/serve-static.mjs'), dist, '{PORT}']);
  const base = `http://127.0.0.1:${srv.port}`;
  await new Promise((r) => setTimeout(r, 800));
  try {
    const served = await (await fetch(`${base}/build-info.json`)).json();
    if (served.commit !== head || served.distHash !== info.distHash) throw new Error('配信中のビルドが HEAD のビルドではない');
    if (!has('--skip-shots')) {
      const shots = path.join(OUT, 'screens');
      const pages = '/,/works,/works/long-light,/works/medium-layer,/styles,/staff,/staff/kanata,/menu,/salon,/reserve,/journal,/journal/bob-how-short';
      run(tree, ['scripts/shoot.mjs', base, shots, '-', '/', '360x780,375x667,390x844,430x932,768x1024,1024x768,1440x900,1920x1080', '--reduce', '--wait=900']);
      run(tree, ['scripts/shoot.mjs', base, shots, '-', pages, '390x844,1440x900', '--full', '--reduce', '--wait=500']);
      run(tree, ['scripts/shoot.mjs', base, shots, 'webkit-', '/,/works,/works/long-light', '390x844', '--webkit', '--reduce', '--wait=900']);
    }
    if (!has('--skip-motion')) {
      const mo = path.join(OUT, 'motion');
      run(tree, ['scripts/motion-capture.mjs', base, mo, '--device', 'both', '--frames']);
      run(tree, ['scripts/motion-capture.mjs', base, mo, '--device', 'sp', '--reduce']);
    }
  } finally { stop(name); }

  if (has('--motion-variants')) {
    for (const v of ['editorial', 'minimal']) {
      const vd = path.join(buildRoot, `dist-${v}`);
      run(tree, [astro, 'build', '--outDir', vd], { PUBLIC_MOTION: v });
      run(tree, ['scripts/build-info.mjs', vd]);
      const vs = await start(`${name}-${v}`, ['node', path.join(tree, 'scripts/serve-static.mjs'), vd, '{PORT}']);
      await new Promise((r) => setTimeout(r, 800));
      try { run(tree, ['scripts/motion-capture.mjs', `http://127.0.0.1:${vs.port}`, path.join(OUT, 'motion', 'variants'), '--device', 'both', '--prefix', `${v}-`, '--frames']); }
      finally { stop(`${name}-${v}`); }
    }
  }
  // 6. LINE from the snapshot (its stage build reads the snapshot's src/)
  if (!has('--skip-line')) run(tree, ['--disable-warning=ExperimentalWarning', 'scripts/line-capture.mjs', path.join(OUT, 'line')], { LINE_CAPTURE_OUT: path.join(OUT, 'line') });

  // 7. manifest of the files produced by this run
  if (git(['rev-parse', 'HEAD']) !== head) throw new Error('撮影中に HEAD が変わった。撮り直してください');
  const walk = (d) => readdirSync(d).sort().flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = walk(OUT).filter((f) => path.basename(f) !== 'manifest.json').map((f) => ({ path: path.relative(OUT, f).replace(/\\/g, '/'), sha256: createHash('sha256').update(readFileSync(f)).digest('hex'), bytes: statSync(f).size }));
  writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ commit: head, shortCommit: head.slice(0, 7), branch: git(['rev-parse', '--abbrev-ref', 'HEAD']), distHash: info.distHash, builtAt: info.builtAt, capturedAt: new Date().toISOString(), source: 'git worktree snapshot of the commit (working tree not read)', files }, null, 2));
  console.log(`review-capture: ${files.length} files from ${head.slice(0, 7)} → ${OUT}`);
} finally {
  cleanup();
}
