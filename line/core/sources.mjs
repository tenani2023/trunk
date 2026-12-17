/**
 * コラム候補の根拠データの入口（アダプター）。
 *
 * どの入口も同じ形の「根拠」を返す: { source, label, real, fetchedAt, missing, reason?, ... }
 *   real = false のものはテストデータ（候補の根拠には「テストデータ」と書く。実績として扱わない）
 *
 * | 入口 | いま |
 * |---|---|
 * | 過去記事 | 実取得（src/content/journal を読む。topics.mjs） |
 * | 検索クエリ | Search Console のエクスポートの取り込み（下の importSearchConsole*）は実装済み・未接続。既定はテストデータ |
 * | アクセス数 | GA4 のエクスポートの取り込み（importGa4*）は実装済み・未接続。既定は「欠測」 |
 * | 外部情報 | 固定例（テストデータの JSON）のみ。取得処理は未実装 |
 * | 相談メモ | 固定例のみ。LINE から記録する入口は未実装 |
 *
 * API への接続は line/adapters/search-console.mjs・ga4.mjs（R4-C。実装済み・認証情報が無ければ無効）。
 * 取得結果は line/tools/fetch-metrics.mjs が .private/metrics/<種類>/evidence.json に書き、ここで読む。
 * 下の SearchConsoleApiSource・Ga4DataApiSource は R3 の雛形（同期・常に欠測）で、互換のために残している。
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** CSV（引用符・カンマ・改行を含む値に対応する最小限の解析）。# で始まる行は注釈として捨てる（GA4 のエクスポート） */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()) && !String(r[0]).startsWith('#'));
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(/[,%\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Search Console の UI エクスポート（「エクスポート → CSV」の zip にある Queries.csv）。
 * 1行目: Top queries,Clicks,Impressions,CTR,Position（日本語 UI では 上位のクエリ,クリック数,表示回数,CTR,掲載順位）
 * @returns {{query: string, clicks: number, impressions: number}[]}
 */
export function parseSearchConsoleQueriesCsv(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const h = head.map((x) => x.trim().toLowerCase());
  const qi = h.findIndex((x) => /query|queries|クエリ/.test(x));
  const ci = h.findIndex((x) => /^clicks$|クリック/.test(x));
  const ii = h.findIndex((x) => /impressions|表示回数/.test(x));
  if (qi < 0 || ci < 0 || ii < 0) throw new Error('Search Console の Queries.csv の形式ではありません');
  return rows.map((r) => ({ query: r[qi].trim(), clicks: num(r[ci]), impressions: num(r[ii]) })).filter((r) => r.query);
}

/**
 * Search Console API（searchanalytics.query, dimensions: ["query"]）の応答 JSON。
 * { rows: [{ keys: ["クエリ"], clicks, impressions, ctr, position }] }
 */
export function parseSearchConsoleApiJson(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  return (o.rows ?? []).map((r) => ({ query: String(r.keys?.[0] ?? ''), clicks: num(r.clicks), impressions: num(r.impressions) })).filter((r) => r.query);
}

/** 今期と前期を1つの形に（検索語ごとに 表示回数・クリック を分けて持つ。混ぜない） */
export function mergePeriods(current, previous) {
  const map = new Map();
  for (const r of current) map.set(r.query, { query: r.query, impressions: { current: r.impressions, previous: 0 }, clicks: { current: r.clicks, previous: 0 } });
  for (const r of previous) {
    const x = map.get(r.query) ?? { query: r.query, impressions: { current: 0, previous: 0 }, clicks: { current: 0, previous: 0 } };
    x.impressions.previous = r.impressions;
    x.clicks.previous = r.clicks;
    map.set(r.query, x);
  }
  return [...map.values()];
}

/**
 * GA4 の「ページとスクリーン」レポートの CSV エクスポート（# の注釈行のあとに見出し行）。
 * 見出しの例: Page path and screen class,Views,Users,...（日本語 UI では ページパスとスクリーン クラス,表示回数,...）
 * ※ 実際のエクスポートの見出しは、接続時に実ファイルで確認すること（ここでは想定の形式）
 */
export function parseGa4PagesCsv(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) return [];
  const h = head.map((x) => x.trim().toLowerCase());
  const pi = h.findIndex((x) => /page path|ページパス/.test(x));
  const vi = h.findIndex((x) => /^views$|表示回数/.test(x));
  if (pi < 0 || vi < 0) throw new Error('GA4 のページのレポートの形式ではありません');
  return rows.map((r) => ({ page: r[pi].trim(), views: num(r[vi]) })).filter((r) => r.page.startsWith('/'));
}

/** GA4 Data API（runReport, dimensions: pagePath, metrics: screenPageViews）の応答 JSON */
export function parseGa4ApiJson(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  return (o.rows ?? []).map((r) => ({ page: String(r.dimensionValues?.[0]?.value ?? ''), views: num(r.metricValues?.[0]?.value) })).filter((r) => r.page);
}

/**
 * API で取得した結果（line/tools/fetch-metrics.mjs が書く dir/evidence.json）。形は adapters の loadEvidence と同じ。
 * real は書いた側の値をそのまま使う（API の実取得なら true）
 */
function readEvidence(dir, source) {
  const f = path.join(dir, 'evidence.json');
  if (!existsSync(f)) return null;
  try {
    const o = JSON.parse(readFileSync(f, 'utf8'));
    if (o.source !== source) return { source, missing: true, reason: 'evidence.json の種類が違います' };
    return { ...o, missing: false, real: o.real === true, label: o.real === true ? (o.label ?? '実データ（API）') : 'テストデータ' };
  } catch {
    return { source, missing: true, reason: 'evidence.json を読めません' };
  }
}

const readMeta = (dir) => {
  const f = path.join(dir, 'export.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
};

/**
 * エクスポートを置いたフォルダから、検索の根拠を作る。
 * dir/export.json: { "real": false, "label": "テストデータ", "exportedAt": "...", "periods": { current: {start,end}, previous: {start,end} } }
 * dir/current/Queries.csv・dir/previous/Queries.csv（UI のエクスポート）または dir/current.json・dir/previous.json（API の応答）
 */
export function importSearchConsoleExport(dir) {
  if (!existsSync(dir)) return { source: 'search-console', missing: true, reason: 'エクスポートなし' };
  const ev = readEvidence(dir, 'search-console');
  if (ev) return ev;
  try {
    const meta = readMeta(dir);
    const read = (p) => {
      if (existsSync(path.join(dir, p, 'Queries.csv'))) return parseSearchConsoleQueriesCsv(readFileSync(path.join(dir, p, 'Queries.csv'), 'utf8'));
      if (existsSync(path.join(dir, `${p}.json`))) return parseSearchConsoleApiJson(readFileSync(path.join(dir, `${p}.json`), 'utf8'));
      return null;
    };
    const cur = read('current');
    if (!cur) return { source: 'search-console', missing: true, reason: '今期のエクスポートなし' };
    return {
      source: 'search-console', real: meta.real === true, label: meta.real === true ? '実データ（エクスポート）' : 'テストデータ',
      fetchedAt: meta.exportedAt ?? null, missing: false, periods: meta.periods, queries: mergePeriods(cur, read('previous') ?? []),
    };
  } catch (e) {
    return { source: 'search-console', missing: true, reason: `読み込めません（${String(e.message).slice(0, 60)}）` };
  }
}

/** dir/export.json + dir/current/pages.csv（または current.json）・previous も同様 */
export function importGa4Export(dir) {
  if (!existsSync(dir)) return { source: 'analytics', missing: true, reason: 'エクスポートなし' };
  const ev = readEvidence(dir, 'analytics');
  if (ev) return ev;
  try {
    const meta = readMeta(dir);
    const read = (p) => {
      if (existsSync(path.join(dir, p, 'pages.csv'))) return parseGa4PagesCsv(readFileSync(path.join(dir, p, 'pages.csv'), 'utf8'));
      if (existsSync(path.join(dir, `${p}.json`))) return parseGa4ApiJson(readFileSync(path.join(dir, `${p}.json`), 'utf8'));
      return null;
    };
    const cur = read('current');
    if (!cur) return { source: 'analytics', missing: true, reason: '今期のエクスポートなし' };
    const prev = new Map((read('previous') ?? []).map((r) => [r.page, r.views]));
    return {
      source: 'analytics', real: meta.real === true, label: meta.real === true ? '実データ（エクスポート）' : 'テストデータ',
      fetchedAt: meta.exportedAt ?? null, missing: false, periods: meta.periods,
      pages: cur.map((r) => ({ page: r.page, views: { current: r.views, previous: prev.get(r.page) ?? 0 } })),
    };
  } catch (e) {
    return { source: 'analytics', missing: true, reason: `読み込めません（${String(e.message).slice(0, 60)}）` };
  }
}

/** API 接続の雛形（無効）。承認・認証情報の設定まで呼ばない。ネットワークには出ない */
export class SearchConsoleApiSource {
  load() {
    return { source: 'search-console', missing: true, reason: 'API は未接続（承認後に有効化）' };
  }
}
export class Ga4DataApiSource {
  load() {
    return { source: 'analytics', missing: true, reason: 'API は未接続（承認後に有効化）' };
  }
}
