/**
 * 外部への HTTP 要求の共通部分（R4-C）: 時間切れ・大きさの上限・応答本文の読み取り。
 * どのアダプターもここを通す（無制限に待たない・無制限に読まない）。
 */

export class HttpError extends Error {
  /** @param {string} message @param {{status?: number, code?: string}} [o] */
  constructor(message, o = {}) {
    super(message);
    this.status = o.status;
    this.code = o.code;
  }
}

/**
 * 時間切れつきの fetch
 * @param {typeof fetch} fetchImpl
 * @param {string} url
 * @param {RequestInit & { timeoutMs?: number }} init
 */
export async function fetchWithTimeout(fetchImpl, url, { timeoutMs = 10_000, ...init } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new HttpError(`時間切れ（${timeoutMs}ms）`, { code: 'timeout' })), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: ac.signal });
  } catch (e) {
    if (ac.signal.aborted) throw new HttpError(`時間切れ（${timeoutMs}ms）`, { code: 'timeout' });
    throw new HttpError(`接続できません（${String(e?.message ?? e).slice(0, 80)}）`, { code: 'network' });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 応答本文を上限つきで読む（Content-Length が上限を超えれば読まずに断る。無い・偽りでも読みながら止める）。
 * 見出しだけ返して本文を送らない相手で止まらないよう、本文の読み取り全体にも時間の上限をかける。
 * @param {Response} res
 * @param {number} maxBytes
 * @param {number} [timeoutMs]  本文を読み終えるまでの上限
 * @returns {Promise<Buffer>}
 */
export async function readLimited(res, maxBytes, timeoutMs = 30_000) {
  const len = Number(res.headers.get('content-length') ?? NaN);
  if (Number.isFinite(len) && len > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new HttpError(`大きすぎます（${len} バイト > 上限 ${maxBytes}）`, { code: 'too-large' });
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new HttpError(`時間切れ（本文 ${timeoutMs}ms）`, { code: 'timeout' })), timeoutMs);
  });
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), deadline]);
      if (done) break;
      n += value.byteLength;
      if (n > maxBytes) throw new HttpError(`大きすぎます（上限 ${maxBytes} バイトを超えました）`, { code: 'too-large' });
      chunks.push(Buffer.from(value));
    }
  } catch (e) {
    await reader.cancel().catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer);
  }
  return Buffer.concat(chunks);
}

/** JSON の応答（上限つき）。2xx 以外は HttpError */
export async function readJson(res, maxBytes = 20 * 1024 * 1024, timeoutMs = 30_000) {
  const buf = await readLimited(res, maxBytes, timeoutMs);
  if (!res.ok) throw new HttpError(`HTTP ${res.status}: ${buf.toString('utf8').slice(0, 200)}`, { status: res.status, code: 'http' });
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError('JSON として読めません', { code: 'parse' });
  }
}

/**
 * API の数値（文字列のこともある）。無い・空・数でないものは null（欠測。0 にしない）
 * @param {unknown} v
 * @returns {number|null}
 */
export function metricNum(v) {
  if (v == null || (typeof v === 'string' && v.trim() === '')) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 前期の値: 行があればその値（null のこともある）、行が無ければ 期間が完全に取れていれば 0（API は0の行を返さない）・途中までなら null */
export const prevValue = (row, key, truncated) => (row ? row[key] : truncated ? null : 0);
