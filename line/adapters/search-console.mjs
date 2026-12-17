/**
 * Search Console API（searchanalytics.query）のクライアント（R4-C）。実装済み・未接続。
 *
 * 有効にする条件（すべて必要）: TRUNK_GSC_ENABLED=1、TRUNK_GSC_SITE_URL（例 "sc-domain:example.jp" か "https://example.jp/"）、
 * 認証情報（google-auth.mjs）。どれかが無ければクライアントを作らず「欠測（未接続）」を返す。ネットワークには出ない。
 *
 * 要求の形（公式の REST: POST https://searchconsole.googleapis.com/webmasters/v3/sites/{siteUrl}/searchAnalytics/query）:
 *   { startDate, endDate, dimensions: ["query"] | ["page"], type: "web", rowLimit: 25000, startRow, dataState: "final" }
 * 応答: { rows: [{ keys: [...], clicks, impressions, ctr, position }] }。行が rowLimit と同じ数なら startRow を進めて続きを取る。
 * 結果は sources.mjs の importSearchConsoleExport と同じ形（今期・前期の表示回数とクリックを分けて持つ）にする。
 */
import { fetchWithTimeout, readJson, HttpError, metricNum, prevValue } from './http-limits.mjs';
import { tokenProviderFromEnv, periodsFor } from './google-auth.mjs';
import { mergePeriods } from '../core/sources.mjs';

export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GSC_ENDPOINT = 'https://searchconsole.googleapis.com';

export class SearchConsoleClient {
  /**
   * @param {{ siteUrl: string, tokenProvider: {token: () => Promise<string>}, endpoint?: string, fetchImpl?: typeof fetch, timeoutMs?: number, pageSize?: number, maxPages?: number }} o
   */
  constructor({ siteUrl, tokenProvider, endpoint = GSC_ENDPOINT, fetchImpl = fetch, timeoutMs = 20_000, pageSize = 25_000, maxPages = 20 }) {
    if (!siteUrl) throw new Error('siteUrl がありません');
    Object.assign(this, { siteUrl, tokenProvider, endpoint: endpoint.replace(/\/$/, ''), fetchImpl, timeoutMs, pageSize, maxPages });
  }

  /**
   * 環境変数から作る。無効・未設定なら client: null と理由
   * @param {Record<string, string|undefined>} env
   */
  static fromEnv(env = process.env, o = {}) {
    if (env.TRUNK_GSC_ENABLED !== '1') return { client: null, reason: 'Search Console は未接続（TRUNK_GSC_ENABLED が無効）' };
    if (!env.TRUNK_GSC_SITE_URL) return { client: null, reason: 'Search Console のプロパティ（TRUNK_GSC_SITE_URL）が未設定' };
    const { provider, reason } = tokenProviderFromEnv(env, { scope: GSC_SCOPE, fetchImpl: o.fetchImpl });
    if (!provider) return { client: null, reason: `Search Console は未接続（${reason}）` };
    return { client: new SearchConsoleClient({ siteUrl: env.TRUNK_GSC_SITE_URL, tokenProvider: provider, endpoint: env.TRUNK_GSC_ENDPOINT || GSC_ENDPOINT, ...o }), reason: `接続（${reason}）` };
  }

  /** 要求の URL と本文（試験で形を確かめる） */
  buildRequest({ startDate, endDate, dimensions = ['query'], startRow = 0, rowLimit = this.pageSize, type = 'web', dataState = 'final' }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('日付は YYYY-MM-DD');
    const allowed = ['query', 'page', 'country', 'device', 'date', 'searchAppearance'];
    if (!dimensions.every((d) => allowed.includes(d))) throw new Error(`使えない dimension: ${dimensions.join(',')}`);
    return {
      url: `${this.endpoint}/webmasters/v3/sites/${encodeURIComponent(this.siteUrl)}/searchAnalytics/query`,
      body: { startDate, endDate, dimensions, type, rowLimit, startRow, dataState },
    };
  }

  /** すべての行（ページ送りつき） */
  async query(q) {
    const rows = [];
    for (let page = 0, startRow = 0; page < this.maxPages; page++) {
      const { url, body } = this.buildRequest({ ...q, startRow });
      const token = await this.tokenProvider.token();
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST', timeoutMs: this.timeoutMs,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await readJson(res, 20 * 1024 * 1024, this.timeoutMs);
      const got = Array.isArray(j.rows) ? j.rows : [];
      rows.push(...got);
      if (got.length < body.rowLimit) return { rows, truncated: false };
      startRow += got.length;
    }
    return { rows, truncated: true };
  }

  /**
   * コラム候補の根拠（今期と前期。検索語とページ）
   * @param {{ end: string|Date, days?: number }} o  end は Search Console の反映の遅れ（2〜3日）を見込んで渡す
   */
  async loadEvidence({ end, days = 28 }) {
    const periods = periodsFor(end, days);
    // 指標が無い・数でない → null（欠測）。0 にしない
    const toQ = (r) => ({ query: String(r.keys?.[0] ?? ''), clicks: metricNum(r.clicks), impressions: metricNum(r.impressions) });
    const toP = (r) => ({ page: String(r.keys?.[0] ?? ''), clicks: metricNum(r.clicks), impressions: metricNum(r.impressions), ctr: metricNum(r.ctr), position: metricNum(r.position) });
    const [qc, qp, pc, pp] = [
      await this.query({ startDate: periods.current.start, endDate: periods.current.end, dimensions: ['query'] }),
      await this.query({ startDate: periods.previous.start, endDate: periods.previous.end, dimensions: ['query'] }),
      await this.query({ startDate: periods.current.start, endDate: periods.current.end, dimensions: ['page'] }),
      await this.query({ startDate: periods.previous.start, endDate: periods.previous.end, dimensions: ['page'] }),
    ];
    const prevPages = new Map(pp.rows.map(toP).map((r) => [r.page, r]));
    return {
      source: 'search-console', real: true, label: '実データ（Search Console API）', fetchedAt: new Date().toISOString(), missing: false, periods,
      truncated: qc.truncated || qp.truncated || pc.truncated || pp.truncated,
      incompleteRows: [qc, qp, pc, pp].flatMap((x) => x.rows).filter((r) => metricNum(r.clicks) == null || metricNum(r.impressions) == null).length,
      queries: mergeKnown(qc, qp, toQ),
      pages: pc.rows.map(toP).filter((r) => r.page).map((r) => ({
        page: r.page,
        // 前期の行が無い = その期間の表示なし（API は表示0の行を返さない）。ただし前期が途中までしか取れていなければ不明（null）
        impressions: { current: r.impressions, previous: prevValue(prevPages.get(r.page), 'impressions', pp.truncated) },
        clicks: { current: r.clicks, previous: prevValue(prevPages.get(r.page), 'clicks', pp.truncated) },
        ctr: r.ctr, position: r.position,
      })),
    };
  }
}

/** 環境変数で有効なら取得、無効なら「欠測」を返す（ここで例外は投げない） */
export async function loadSearchConsole(env = process.env, o = {}) {
  const { client, reason } = SearchConsoleClient.fromEnv(env, o);
  if (!client) return { source: 'search-console', missing: true, reason };
  try {
    return await client.loadEvidence({ end: o.end ?? new Date(Date.now() - 3 * 86_400_000), days: o.days ?? 28 });
  } catch (e) {
    return { source: 'search-console', missing: true, reason: `取得に失敗（${e instanceof HttpError ? e.message : String(e).slice(0, 80)}）` };
  }
}

/**
 * 今期と前期の検索語を合わせる。片方の期間に行が無いとき、その期間の取得が完全なら 0（API は表示0の行を返さない）、
 * 途中まで（truncated）なら不明（null）にする。欠測を 0 にしない。
 */
function mergeKnown(cur, prev, toQ) {
  const c = cur.rows.map(toQ).filter((r) => r.query);
  const p = prev.rows.map(toQ).filter((r) => r.query);
  const inC = new Set(c.map((r) => r.query));
  const inP = new Set(p.map((r) => r.query));
  return mergePeriods(c, p).map((r) => {
    const x = structuredClone(r);
    if (!inC.has(r.query) && cur.truncated) { x.impressions.current = null; x.clicks.current = null; }
    if (!inP.has(r.query) && prev.truncated) { x.impressions.previous = null; x.clicks.previous = null; }
    return x;
  });
}
