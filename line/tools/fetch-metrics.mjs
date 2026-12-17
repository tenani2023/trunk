/**
 * Search Console・GA4 の取得（R4-C）。認証情報が無ければ何もしない（ネットワークに出ない）。
 *   node line/tools/fetch-metrics.mjs [--out <dir>] [--days 28]
 * 有効にする環境変数: TRUNK_GSC_ENABLED=1・TRUNK_GSC_SITE_URL／TRUNK_GA4_ENABLED=1・TRUNK_GA4_PROPERTY_ID／
 *   認証 TRUNK_GOOGLE_CREDENTIALS（サービスアカウントの JSON キーのパス）か TRUNK_GOOGLE_ACCESS_TOKEN
 * 出力: <dir>/search-console/evidence.json・<dir>/ga4/evidence.json（既定 <repo>/.private/metrics。Git 管理外）。
 * コラムの候補（topics.mjs）は、これがあれば固定例より優先して使う。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ROOT } from '../config.mjs';
import { loadSearchConsole } from '../adapters/search-console.mjs';
import { loadGa4 } from '../adapters/ga4.mjs';

/** @param {{ out: string, env?: Record<string, string|undefined>, days?: number, end?: Date }} o */
export async function fetchMetrics({ out, env = process.env, days = 28, end }) {
  const results = {};
  for (const [name, load] of /** @type {const} */ ([['search-console', loadSearchConsole], ['ga4', loadGa4]])) {
    const ev = await load(env, { days, ...(end ? { end } : {}) });
    results[name] = ev.missing ? { written: false, reason: ev.reason } : { written: true, file: path.join(out, name, 'evidence.json') };
    if (!ev.missing) {
      mkdirSync(path.join(out, name), { recursive: true });
      writeFileSync(path.join(out, name, 'evidence.json'), JSON.stringify(ev, null, 2));
    }
  }
  return results;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const out = path.resolve(arg('--out') ?? path.join(PROJECT_ROOT, '.private/metrics'));
  const r = await fetchMetrics({ out, days: Number(arg('--days') ?? 28) });
  for (const [k, v] of Object.entries(r)) console.log(`${k}: ${v.written ? `書き出し ${v.file}` : `取得しない（${v.reason}）`}`);
}
