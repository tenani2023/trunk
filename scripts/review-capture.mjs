// 提出用の画像・動画を「最終コミットと同一のビルド成果物」から撮る（R4-D）。
//
//   node scripts/review-capture.mjs <outDir> [--skip-line] [--skip-motion] [--skip-shots] [--motion-variants] [--allow-dirty]
//   --motion-variants: 不採用の動きの案（editorial・minimal）も同じコミットから PUBLIC_MOTION を変えてビルドし、比較用に撮る
//
// 1. 作業ツリーに未コミットの変更があれば止める（--allow-dirty は下見用。manifest に dirty と書く）
// 2. HEAD のコミットを控え、.private/review-build/<commit>/dist に astro build（dist/ には触れない）
// 3. dist の build-info.json の commit が HEAD と一致し、dirty でないことを確かめる
// 4. そのビルドを scripts/proc.mjs で空きポートに配信し（PID を記録・終了時に PID で止める）、静止画・操作動画を撮る
// 5. LINE の撮影（scripts/line-capture.mjs）も同じコミットのソースから行う（隔離ビルドは src/ を読む）
// 6. 撮影後にもう一度 HEAD と作業ツリーを確かめ、変わっていれば失敗にする
// 7. manifest.json に commit・distHash・各ファイルの SHA-256 を書く（ZIP の中身がどのコミットのものか確かめられる）
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { start, stop } from './proc.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [outArg, ...flags] = process.argv.slice(2);
if (!outArg) { console.error('usage: review-capture.mjs <outDir> [--skip-line] [--skip-motion] [--skip-shots] [--allow-dirty]'); process.exit(1); }
const OUT = path.resolve(outArg);
const has = (f) => flags.includes(f);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();
const node = (args, opts = {}) => { const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', ...opts }); if (r.status !== 0) throw new Error(`failed: node ${args.join(' ')}`); };

const dirtyNow = () => git('status', '--porcelain', '--untracked-files=no').length > 0;
const head = git('rev-parse', 'HEAD');
const dirty = dirtyNow();
if (dirty && !has('--allow-dirty')) { console.error('未コミットの変更があります。コミットしてから撮影してください（提出物と最終コードを一致させるため）。'); process.exit(1); }

// 2. build this commit into a private dir
const buildRoot = path.join(ROOT, '.private', 'review-build', head.slice(0, 12));
const dist = path.join(buildRoot, 'dist');
rmSync(buildRoot, { recursive: true, force: true });
mkdirSync(buildRoot, { recursive: true });
node(['scripts/build-fonts-css.mjs']);
node([path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', dist]);
node(['scripts/build-info.mjs', dist]);
const info = JSON.parse(readFileSync(path.join(dist, 'build-info.json'), 'utf8'));
if (info.commit !== head) throw new Error(`build-info の commit (${info.commit}) が HEAD (${head}) と違う`);
if (info.dirty && !has('--allow-dirty')) throw new Error('build-info が dirty');

mkdirSync(OUT, { recursive: true });
const name = `review-${head.slice(0, 7)}`;
const srv = await start(name, ['node', 'scripts/serve-static.mjs', dist, '{PORT}']);
const base = `http://127.0.0.1:${srv.port}`;
await new Promise((r) => setTimeout(r, 800));
try {
  const served = await (await fetch(`${base}/build-info.json`)).json();
  if (served.commit !== head || served.distHash !== info.distHash) throw new Error('配信中のビルドが HEAD のビルドではない');

  if (!has('--skip-shots')) {
    const shots = path.join(OUT, 'screens');
    const pages = '/,/works,/works/long-light,/works/medium-layer,/styles,/staff,/staff/kanata,/menu,/salon,/reserve,/journal,/journal/bob-how-short';
    node(['scripts/shoot.mjs', base, shots, '-', '/', '360x780,375x667,390x844,430x932,768x1024,1024x768,1440x900,1920x1080', '--reduce', '--wait=900']);
    node(['scripts/shoot.mjs', base, shots, '-', pages, '390x844,1440x900', '--full', '--reduce', '--wait=500']);
    node(['scripts/shoot.mjs', base, shots, 'webkit-', '/,/works,/works/long-light', '390x844', '--webkit', '--reduce', '--wait=900']);
  }
  if (!has('--skip-motion')) {
    const mo = path.join(OUT, 'motion');
    node(['scripts/motion-capture.mjs', base, mo, '--device', 'both', '--frames']);
    node(['scripts/motion-capture.mjs', base, mo, '--device', 'sp', '--reduce']);
  }
} finally {
  stop(name);
}
if (has('--motion-variants')) {
  for (const v of ['editorial', 'minimal']) {
    const vd = path.join(buildRoot, `dist-${v}`);
    node([path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build', '--outDir', vd], { env: { ...process.env, PUBLIC_MOTION: v } });
    node(['scripts/build-info.mjs', vd]);
    const vs = await start(`${name}-${v}`, ['node', 'scripts/serve-static.mjs', vd, '{PORT}']);
    await new Promise((r) => setTimeout(r, 800));
    try { node(['scripts/motion-capture.mjs', `http://127.0.0.1:${vs.port}`, path.join(OUT, 'motion', 'variants'), '--device', 'both', '--prefix', `${v}-`, '--frames']); }
    finally { stop(`${name}-${v}`); }
  }
}
if (!has('--skip-line')) node(['scripts/line-capture.mjs', path.join(OUT, 'line')], { env: { ...process.env, LINE_CAPTURE_OUT: path.join(OUT, 'line') } });

// 6. nothing changed while capturing
if (git('rev-parse', 'HEAD') !== head) throw new Error('撮影中に HEAD が変わった。撮り直してください');
if (!dirty && dirtyNow()) throw new Error('撮影中に作業ツリーが変わった。撮り直してください');

// 7. manifest
const files = [];
const walk = (d) => readdirSync(d).sort().flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk(OUT)) {
  if (path.basename(f) === 'manifest.json') continue;
  files.push({ path: path.relative(OUT, f).replace(/\\/g, '/'), sha256: createHash('sha256').update(readFileSync(f)).digest('hex'), bytes: statSync(f).size });
}
writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ commit: head, shortCommit: head.slice(0, 7), branch: info.branch, dirty, distHash: info.distHash, builtAt: info.builtAt, capturedAt: new Date().toISOString(), files }, null, 2));
console.log(`review-capture: ${files.length} files from ${head.slice(0, 7)}${dirty ? ' (DIRTY — 下見用)' : ''} → ${OUT}`);
