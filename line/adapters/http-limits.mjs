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
 * 応答本文を上限つきで読む（Content-Length が上限を超えれば読まずに断る。無い・偽りでも読みながら止める）
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<Buffer>}
 */
export async function readLimited(res, maxBytes) {
  const len = Number(res.headers.get('content-length') ?? NaN);
  if (Number.isFinite(len) && len > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new HttpError(`大きすぎます（${len} バイト > 上限 ${maxBytes}）`, { code: 'too-large' });
  }
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new HttpError(`大きすぎます（上限 ${maxBytes} バイトを超えました）`, { code: 'too-large' });
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

/** JSON の応答（上限つき）。2xx 以外は HttpError */
export async function readJson(res, maxBytes = 20 * 1024 * 1024) {
  const buf = await readLimited(res, maxBytes);
  if (!res.ok) throw new HttpError(`HTTP ${res.status}: ${buf.toString('utf8').slice(0, 200)}`, { status: res.status, code: 'http' });
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError('JSON として読めません', { code: 'parse' });
  }
}
