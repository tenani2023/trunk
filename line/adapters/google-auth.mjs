/**
 * Google API の認証（R4-C）。Search Console・GA4 のクライアントに「アクセストークンを返す関数」を渡す。
 *
 * 認証情報は環境変数でだけ受け取る（リポジトリ・.private/secrets.json には書かない）:
 *   TRUNK_GOOGLE_ACCESS_TOKEN        … 取得済みのアクセストークン（OAuth の結果など。短期間だけ使う場合）
 *   TRUNK_GOOGLE_CREDENTIALS         … サービスアカウントの JSON キーのファイルパス
 *   TRUNK_GOOGLE_CREDENTIALS_JSON    … 同じ内容を直接（CI などファイルを置けないとき）
 *   TRUNK_GOOGLE_TOKEN_URL           … 試験用（模擬のトークン発行先）。通常は使わない
 * どれも無ければ null（= 未接続。呼び出し側は「欠測」にする）。
 *
 * サービスアカウントは JWT（RS256）を署名して https://oauth2.googleapis.com/token と交換する（google-auth-library と同じ手順）。
 */
import { createSign } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fetchWithTimeout, readJson, HttpError } from './http-limits.mjs';

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** 取得済みトークンをそのまま返す */
export class StaticTokenProvider {
  constructor(token) {
    this.kind = 'static-token';
    this._t = token;
  }
  async token() {
    return this._t;
  }
}

export class ServiceAccountTokenProvider {
  /**
   * @param {{ clientEmail: string, privateKey: string, scope: string, tokenUrl?: string, fetchImpl?: typeof fetch, now?: () => number, timeoutMs?: number }} o
   */
  constructor({ clientEmail, privateKey, scope, tokenUrl = GOOGLE_TOKEN_URL, fetchImpl = fetch, now = Date.now, timeoutMs = 10_000 }) {
    if (!clientEmail || !privateKey) throw new Error('サービスアカウントの client_email / private_key がありません');
    Object.assign(this, { clientEmail, privateKey, scope, tokenUrl, fetchImpl, now, timeoutMs });
    this.kind = 'service-account';
    this.cached = null;
  }
  /** 署名した JWT（交換の要求に使う） */
  assertion() {
    const iat = Math.floor(this.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(JSON.stringify({ iss: this.clientEmail, scope: this.scope, aud: this.tokenUrl, iat, exp: iat + 3600 }));
    const sig = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(this.privateKey);
    return `${header}.${claims}.${b64url(sig)}`;
  }
  async token() {
    if (this.cached && this.cached.exp - 60_000 > this.now()) return this.cached.token;
    const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: this.assertion() });
    const res = await fetchWithTimeout(this.fetchImpl, this.tokenUrl, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString(), timeoutMs: this.timeoutMs,
    });
    const j = await readJson(res, 64 * 1024, this.timeoutMs);
    if (!j.access_token) throw new HttpError('トークンの応答に access_token がありません', { code: 'auth' });
    this.cached = { token: j.access_token, exp: this.now() + Number(j.expires_in ?? 3600) * 1000 };
    return j.access_token;
  }
}

/**
 * 環境変数からトークンの入手方法を決める。無ければ null と理由。
 * @param {Record<string, string|undefined>} env
 * @param {{ scope: string, fetchImpl?: typeof fetch, now?: () => number }} o
 * @returns {{ provider: StaticTokenProvider | ServiceAccountTokenProvider | null, reason: string }}
 */
export function tokenProviderFromEnv(env, { scope, fetchImpl, now }) {
  if (env.TRUNK_GOOGLE_ACCESS_TOKEN) return { provider: new StaticTokenProvider(env.TRUNK_GOOGLE_ACCESS_TOKEN), reason: 'アクセストークン（環境変数）' };
  let json = env.TRUNK_GOOGLE_CREDENTIALS_JSON;
  if (!json && env.TRUNK_GOOGLE_CREDENTIALS) {
    if (!existsSync(env.TRUNK_GOOGLE_CREDENTIALS)) return { provider: null, reason: 'TRUNK_GOOGLE_CREDENTIALS のファイルがありません' };
    json = readFileSync(env.TRUNK_GOOGLE_CREDENTIALS, 'utf8');
  }
  if (!json) return { provider: null, reason: '認証情報なし（TRUNK_GOOGLE_CREDENTIALS 等が未設定）' };
  let key;
  try {
    key = JSON.parse(json);
  } catch {
    return { provider: null, reason: 'サービスアカウントの JSON を読めません' };
  }
  return {
    provider: new ServiceAccountTokenProvider({ clientEmail: key.client_email, privateKey: key.private_key, scope, tokenUrl: env.TRUNK_GOOGLE_TOKEN_URL || key.token_uri || GOOGLE_TOKEN_URL, fetchImpl, now }),
    reason: 'サービスアカウント',
  };
}

/** 日付の範囲（YYYY-MM-DD）。end を含む days 日間と、その直前の同じ長さの期間 */
export function periodsFor(end, days = 28) {
  const d = (x) => new Date(x).toISOString().slice(0, 10);
  const e = new Date(`${d(end)}T00:00:00Z`).getTime();
  const DAY = 86_400_000;
  return {
    current: { start: d(e - (days - 1) * DAY), end: d(e) },
    previous: { start: d(e - (2 * days - 1) * DAY), end: d(e - days * DAY) },
  };
}
