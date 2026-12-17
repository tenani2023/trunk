/**
 * 写真の「原本の識別子」（works の photos[].source）。
 *
 * サイトの関連事例は、同じ source を持つ事例どうしを並べない（同じ原本・その派生画像の重複を避ける）。
 * - 受け付けた写真が、リポジトリの素材写真（src/assets/works/<name>.jpg、または src/assets/photos/_raw/<id>.jpg）と
 *   バイト単位で同じなら、その素材の `raw:<Unsplash id>`（scripts/process-photos.mjs の対応表）を使う。
 *   模擬・撮影の検証でスタイルイメージを使い回したときに、同じ写真の見本と関連枠で並ばないように。
 * - それ以外は `sha256:<原本の SHA-256 の先頭16桁>`（原本そのものは公開しない）。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.mjs';

let table = null;

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

/** sha256 → raw:<id>（初回だけ素材を読む） */
function knownStock() {
  if (table) return table;
  table = new Map();
  const jobs = new Map();
  const pp = path.join(PROJECT_ROOT, 'scripts/process-photos.mjs');
  if (existsSync(pp)) {
    for (const m of readFileSync(pp, 'utf8').matchAll(/\{\s*id:\s*'([^']+)',\s*out:\s*'works\/([^']+)'/g)) jobs.set(m[2], m[1]);
  }
  const works = path.join(PROJECT_ROOT, 'src/assets/works');
  if (existsSync(works)) {
    for (const f of readdirSync(works).filter((x) => /\.jpe?g$/i.test(x))) {
      const name = f.replace(/\.jpe?g$/i, '');
      if (jobs.has(name)) table.set(sha(readFileSync(path.join(works, f))), `raw:${jobs.get(name)}`);
    }
  }
  const raw = path.join(PROJECT_ROOT, 'src/assets/photos/_raw');
  if (existsSync(raw)) {
    for (const f of readdirSync(raw).filter((x) => /\.jpe?g$/i.test(x))) table.set(sha(readFileSync(path.join(raw, f))), `raw:${f.replace(/\.jpe?g$/i, '')}`);
  }
  return table;
}

/** @param {Buffer} buf 受け付けた原本のバイト列 */
export function photoSource(buf) {
  const h = sha(buf);
  return knownStock().get(h) ?? `sha256:${h.slice(0, 16)}`;
}
