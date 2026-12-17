/**
 * GA4 Data API（properties.runReport）のクライアント（R4-C）。実装済み・未接続。
 *
 * 有効にする条件（すべて必要）: TRUNK_GA4_ENABLED=1、TRUNK_GA4_PROPERTY_ID（数字）、認証情報（google-auth.mjs）。
 * 無ければクライアントを作らず「欠測（未接続）」。ネットワークには出ない。
 *
 * 要求（POST https://analyticsdata.googleapis.com/v1beta/properties/{id}:runReport）:
 *   { dateRanges: [{startDate, endDate}], dimensions: [{name: "pagePath"}], metrics: [{name: "screenPageViews"}, {name: "sessions"}],
 *     limit, offset, keepEmptyRows: false }
 * 応答: { rows: [{ dimensionValues: [{value}], metricValues: [{value}, {value}] }], rowCount }。offset を進めて rowCount まで取る。
 * 閲覧（screenPageViews）とセッションは検索のクリックとは別の数として持つ（混ぜない）。
 */
import { fetchWithTimeout, readJson, HttpError, metricNum, prevValue } from './http-limits.mjs';
import { tokenProviderFromEnv, periodsFor } from './google-auth.mjs';

export const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
export const GA4_ENDPOINT = 'https://analyticsdata.googleapis.com';

export class Ga4DataClient {
  /**
   * @param {{ propertyId: string, tokenProvider: {token: () => Promise<string>}, endpoint?: string, fetchImpl?: typeof fetch, timeoutMs?: number, pageSize?: number, maxPages?: number }} o
   */
  constructor({ propertyId, tokenProvider, endpoint = GA4_ENDPOINT, fetchImpl = fetch, timeoutMs = 20_000, pageSize = 10_000, maxPages = 20 }) {
    if (!/^\d+$/.test(String(propertyId ?? ''))) throw new Error('propertyId は数字');
    Object.assign(this, { propertyId: String(propertyId), tokenProvider, endpoint: endpoint.replace(/\/$/, ''), fetchImpl, timeoutMs, pageSize, maxPages });
  }

  static fromEnv(env = process.env, o = {}) {
    if (env.TRUNK_GA4_ENABLED !== '1') return { client: null, reason: 'GA4 は未接続（TRUNK_GA4_ENABLED が無効）' };
    if (!/^\d+$/.test(env.TRUNK_GA4_PROPERTY_ID ?? '')) return { client: null, reason: 'GA4 のプロパティID（TRUNK_GA4_PROPERTY_ID）が未設定' };
    const { provider, reason } = tokenProviderFromEnv(env, { scope: GA4_SCOPE, fetchImpl: o.fetchImpl });
    if (!provider) return { client: null, reason: `GA4 は未接続（${reason}）` };
    return { client: new Ga4DataClient({ propertyId: env.TRUNK_GA4_PROPERTY_ID, tokenProvider: provider, endpoint: env.TRUNK_GA4_ENDPOINT || GA4_ENDPOINT, ...o }), reason: `接続（${reason}）` };
  }

  buildRequest({ startDate, endDate, offset = 0, limit = this.pageSize }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('日付は YYYY-MM-DD');
    return {
      url: `${this.endpoint}/v1beta/properties/${this.propertyId}:runReport`,
      body: {
        dateRanges: [{ startDate, endDate }],
        dimensions: [{ name: 'pagePath' }],
        metrics: [{ name: 'screenPageViews' }, { name: 'sessions' }],
        limit, offset, keepEmptyRows: false,
      },
    };
  }

  /** ページごとの閲覧数・セッション（ページ送りつき） */
  async pages({ startDate, endDate }) {
    const rows = [];
    let total = null;
    for (let page = 0, offset = 0; page < this.maxPages; page++) {
      const { url, body } = this.buildRequest({ startDate, endDate, offset });
      const token = await this.tokenProvider.token();
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST', timeoutMs: this.timeoutMs,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const j = await readJson(res, 20 * 1024 * 1024, this.timeoutMs);
      total = Number(j.rowCount ?? 0);
      const got = (j.rows ?? []).map((r) => ({
        page: String(r.dimensionValues?.[0]?.value ?? ''),
        // 指標が無い・数でない → null（欠測）。0 にしない
        views: metricNum(r.metricValues?.[0]?.value),
        sessions: metricNum(r.metricValues?.[1]?.value),
      })).filter((r) => r.page);
      rows.push(...got);
      offset += (j.rows ?? []).length;
      if (!(j.rows ?? []).length || offset >= total) return { rows, truncated: false };
    }
    return { rows, truncated: true };
  }

  async loadEvidence({ end, days = 28 }) {
    const periods = periodsFor(end, days);
    const cur = await this.pages({ startDate: periods.current.start, endDate: periods.current.end });
    const prev = await this.pages({ startDate: periods.previous.start, endDate: periods.previous.end });
    const pm = new Map(prev.rows.map((r) => [r.page, r]));
    return {
      source: 'analytics', real: true, label: '実データ（GA4 Data API）', fetchedAt: new Date().toISOString(), missing: false, periods,
      truncated: cur.truncated || prev.truncated,
      // 指標の欠けた行の数（その値は null）
      incompleteRows: [...cur.rows, ...prev.rows].filter((r) => r.views == null || r.sessions == null).length,
      pages: cur.rows.map((r) => {
        const views = { current: r.views, previous: prevValue(pm.get(r.page), 'views', prev.truncated) };
        const sessions = { current: r.sessions, previous: prevValue(pm.get(r.page), 'sessions', prev.truncated) };
        return { page: r.page, views, sessions, ...([views.current, views.previous, sessions.current, sessions.previous].includes(null) ? { incomplete: true } : {}) };
      }),
    };
  }
}

export async function loadGa4(env = process.env, o = {}) {
  const { client, reason } = Ga4DataClient.fromEnv(env, o);
  if (!client) return { source: 'analytics', missing: true, reason };
  try {
    return await client.loadEvidence({ end: o.end ?? new Date(Date.now() - 86_400_000), days: o.days ?? 28 });
  } catch (e) {
    return { source: 'analytics', missing: true, reason: `取得に失敗（${e instanceof HttpError ? e.message : String(e).slice(0, 80)}）` };
  }
}
