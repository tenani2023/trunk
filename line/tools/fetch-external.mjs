/**
 * 外部の美容情報を1件取得して出典の台帳に記録する（R4-C）。既定は無効（line/config/external-sources.json の enabled と許可リスト）。
 *   node line/tools/fetch-external.mjs <URL> [--config <file>]
 * 無効・許可リストにない・robots.txt で不可・大きすぎる・HTML でない などは取得せず理由を出す。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROJECT_ROOT, loadConfig } from '../config.mjs';
import { openDb } from '../db.mjs';
import { ExternalFetcher, loadExternalConfig } from '../adapters/external-fetcher.mjs';

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const url = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const i = process.argv.indexOf('--config');
  const config = loadExternalConfig(i > 0 ? process.argv[i + 1] : path.join(PROJECT_ROOT, 'line/config/external-sources.json'));
  const fetcher = new ExternalFetcher({ config, db: openDb(loadConfig().dbPath) });
  if (!url || !fetcher.enabled) {
    console.log(fetcher.enabled ? '使い方: node line/tools/fetch-external.mjs <URL>' : '外部情報の取得は無効です（設定の enabled: true と許可リストが必要）。何も取得していません。');
    process.exit(0);
  }
  const r = await fetcher.fetchArticle(url);
  console.log(r.ok ? JSON.stringify(r.entry, null, 2) : `取得しませんでした: ${r.reason}`);
}
