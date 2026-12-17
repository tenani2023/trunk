// postbuild: dist/build-info.json に、このビルドの元になったコミットと作業ツリーの状態を書く（R4-D）。
// 提出用の画像・動画はこの情報と一緒に記録し、最終コミットと同じビルドから撮ったことを確かめる。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const dist = process.argv[2] ?? 'dist';
const git = (...a) => { try { return execFileSync('git', a, { encoding: 'utf8' }).trim(); } catch { return null; } };
const commit = git('rev-parse', 'HEAD');
// ビルドの入力（未追跡を含む）に未コミットの変更があれば dirty
const dirty = (git('status', '--porcelain', '--', 'src', 'public', 'scripts', 'astro.config.mjs', 'package.json', 'pnpm-lock.yaml', 'tsconfig.json') ?? '').length > 0;
// content hash of the built files (excluding this file) — identifies the exact build output
const h = createHash('sha256');
const walk = (d) => readdirSync(d).sort().flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
if (existsSync(dist)) for (const f of walk(dist)) { if (path.basename(f) === 'build-info.json') continue; h.update(path.relative(dist, f).replace(/\\/g, '/')); h.update(readFileSync(f)); }
const info = { commit, shortCommit: commit?.slice(0, 7) ?? null, branch: git('rev-parse', '--abbrev-ref', 'HEAD'), dirty, distHash: h.digest('hex'), builtAt: new Date().toISOString() };
writeFileSync(path.join(dist, 'build-info.json'), JSON.stringify(info, null, 2));
console.log(`build-info: ${info.shortCommit}${dirty ? ' (DIRTY: uncommitted changes in src/public/config)' : ''} dist=${info.distHash.slice(0, 12)}`);
