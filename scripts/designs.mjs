// R5: デザイン案のビルド・一覧（各案は designs/<id>/ に独立）
//   node scripts/designs.mjs list
//   node scripts/designs.mjs build <id|all>      → dist-designs/<id>/（build-info.json つき）
//   node scripts/designs.mjs check <id|all>      → 型検査（各案の tsconfig で ~ を designs/<id>/src に解決）
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const designIds = () => readdirSync(path.join(ROOT, 'designs'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('_') && existsSync(path.join(ROOT, 'designs', d.name, 'astro.config.mjs')))
  .map((d) => d.name).sort();
const run = (args, env = {}) => { const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }); if (r.status !== 0) throw new Error(`failed: node ${args.join(' ')}`); };

export function build(id) {
  run(['scripts/build-fonts-css.mjs']);
  run([path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'build', '--config', `designs/${id}/astro.config.mjs`]);
  run(['scripts/build-info.mjs', `dist-designs/${id}`]);
}

export function check(id) {
  run([path.join(ROOT, 'node_modules/astro/bin/astro.mjs'), 'check', '--tsconfig', `designs/${id}/tsconfig.json`]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, id] = process.argv.slice(2);
  if (cmd === 'list') console.log(designIds().join('\n'));
  else if (cmd === 'build') for (const d of id === 'all' ? designIds() : [id]) build(d);
  else if (cmd === 'check') for (const d of id === 'all' ? designIds() : [id]) check(d);
  else { console.error('usage: designs.mjs list | build <id|all> | check <id|all>'); process.exit(1); }
}
