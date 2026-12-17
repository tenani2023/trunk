/**
 * Webhook の受け口（実LINE と模擬画面で共通）。
 *
 * 1. 生本文の HMAC-SHA256（チャネルシークレット）を x-line-signature と定数時間で比較。不一致は拒否。
 * 2. webhookEventId で重複排除（再送 isRedelivery も同じIDで来る）。
 * 3. 利用者を認可。認可済みのイベントは 200 を返す前に非公開DBへ保存（persist）。再起動しても失わず、
 *    起動時に未処理分から再開（resume）。未登録・失効は丁寧に断り、記録はハッシュのみ。内容は保存しない。
 * 4. 処理は非同期。ユーザーごとのキューで timestamp 順に並べ替えてから1件ずつ（順不同対策）。
 *    処理する直前に登録・権限を確認し直す（キューにある間に失効した人は断る）。
 * 5. 画像の本体は、写真を受け付ける段階（許可の記録あり）のときだけ取得する。受け付けた時点で
 *    条件を満たせば早めに取得し、満たさなければ処理の時点で改めて判断する。一時ファイルは必ず消す。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { audit, hashUser, now } from './db.mjs';

/**
 * @param {Buffer|string} rawBody
 * @param {string|undefined} signature  x-line-signature（base64）
 * @param {string} secret
 */
export function verifySignature(rawBody, signature, secret) {
  if (!signature || typeof signature !== 'string') return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  let given;
  try {
    given = Buffer.from(signature, 'base64');
  } catch {
    return false;
  }
  if (given.length !== expected.length) return false;
  return timingSafeEqual(given, expected);
}

/** @param {Buffer|string} rawBody @param {string} secret */
export const sign = (rawBody, secret) => createHmac('sha256', secret).update(rawBody).digest('base64');

export class WebhookReceiver {
  /**
   * @param {object} o
   * @param {import('node:sqlite').DatabaseSync} o.db
   * @param {import('./line-client.mjs').LineClient} o.client
   * @param {{ handle: (ev: object, meta: object) => Promise<void>, acceptsImage: (userId: string) => boolean }} o.engine
   * @param {import('./config.mjs').LineConfig} o.config
   */
  constructor({ db, client, engine, config }) {
    this.db = db;
    this.client = client;
    this.engine = engine;
    this.config = config;
    /** @type {Map<string, {pending: object[], running: boolean, timer: any}>} */
    this.queues = new Map();
    this.inflight = new Set();
  }

  /** いまの登録状態（失効・未登録は ok: false） */
  staffFor(userId) {
    const row = this.db.prepare('SELECT * FROM staff_users WHERE line_user_id = ?').get(userId);
    if (!row) return { ok: false, reason: 'unknown' };
    if (row.status !== 'active') return { ok: false, reason: 'revoked' };
    return { ok: true, staff: { userId, staffId: row.staff_id, label: row.label, canPublish: !!row.can_publish } };
  }

  /**
   * 署名検証のあと、200 を返す前に同期で呼ぶ。重複を除き、認可済みのイベントは本文ごと保存する。
   * @param {{events?: object[]}} body
   * @returns {{ accepted: object[], refused: {ev: object, reason: string}[] }}
   */
  persist(body) {
    const accepted = [];
    const refused = [];
    const ins = this.db.prepare(
      'INSERT OR IGNORE INTO webhook_events (event_id, user_hash, user_id, type, ts, redelivery, status, payload, received_at) VALUES (?,?,?,?,?,?,?,?,?)',
    );
    for (const ev of body.events ?? []) {
      const id = ev.webhookEventId;
      const userId = ev.source?.userId;
      if (!id) continue;
      const oneToOne = ev.source?.type === 'user' && !!userId;
      const auth = oneToOne ? this.staffFor(userId) : { ok: false, reason: 'ignored' };
      const status = auth.ok ? 'pending' : auth.reason === 'ignored' ? 'ignored' : `refused:${auth.reason}`;
      const r = ins.run(id, hashUser(userId), auth.ok ? userId : null, ev.type, ev.timestamp ?? 0, ev.deliveryContext?.isRedelivery ? 1 : 0, status, auth.ok ? JSON.stringify(ev) : null, now());
      if (r.changes === 0) {
        audit(this.db, { actor: userId, action: 'webhook.duplicate', detail: { id } });
        continue; // 重複（再送を含む）。未処理なら保存済みの本文から処理される
      }
      if (auth.ok) accepted.push(ev);
      else if (oneToOne) refused.push({ ev, reason: auth.reason });
    }
    return { accepted, refused };
  }

  /** persist の結果を非同期で処理（200 を返した後） */
  process({ accepted, refused }) {
    const p = (async () => {
      for (const { ev, reason } of refused) await this.#refuse(ev, reason);
      for (const ev of accepted) this.#enqueue(ev);
    })().catch((e) => console.error('[webhook] process failed', e));
    this.#track(p);
    return p;
  }

  /** 互換: 保存と処理をまとめて */
  accept(body) {
    return this.process(this.persist(body));
  }

  /** 起動時: 保存済みで未処理のイベントを再開 */
  resume() {
    const rows = this.db.prepare(`SELECT payload FROM webhook_events WHERE status = 'pending' AND payload IS NOT NULL ORDER BY ts`).all();
    for (const r of rows) this.#enqueue(JSON.parse(r.payload));
    return rows.length;
  }

  async #refuse(ev, reason) {
    const userId = ev.source.userId;
    audit(this.db, { actor: userId, action: `refused.${reason}`, detail: { type: ev.type } });
    if (ev.type === 'message' || ev.type === 'postback' || ev.type === 'follow') {
      const text = reason === 'revoked'
        ? 'この端末の投稿権限は終了しています。必要な場合は店長に再登録を依頼してください。'
        : 'このアカウントはスタッフ専用です。投稿にはスタッフ登録が必要です。ご予約やご相談は、お客様用のLINEからお願いします。';
      await this.client.reply(ev.replyToken, userId, [{ type: 'text', text }]);
    }
  }

  /** 画像の本体を取得して一時ファイルに置く（失敗したら書きかけも消す） */
  async #fetch(ev) {
    const file = path.join(this.config.incomingDir, `${String(ev.message.id).replace(/[^A-Za-z0-9_-]/g, '')}.bin`);
    (ev._files ??= []).push(file);
    try {
      const buf = await this.client.getContent(ev.message.id);
      await writeFile(file, buf, { mode: 0o600 });
      return { file, buf };
    } catch (e) {
      await unlink(file).catch(() => {});
      throw e;
    }
  }

  #mark(id, status) {
    // 処理が終わったら本文と userId は消す（重複排除のための ID とハッシュだけ残す）
    this.db.prepare('UPDATE webhook_events SET status = ?, payload = NULL, user_id = NULL WHERE event_id = ?').run(status, id);
  }

  #enqueue(ev) {
    const userId = ev.source.userId;
    // 写真を受け付ける段階なら早めに本体を取得（LINE 側の保持期限があるため）。それ以外は取得しない
    if (ev.type === 'message' && ev.message?.type === 'image' && !ev._content && this.engine.acceptsImage(userId)) {
      ev._content = this.#fetch(ev);
      ev._content.catch(() => {});
    }
    let q = this.queues.get(userId);
    if (!q) {
      q = { pending: [], running: false, timer: null };
      this.queues.set(userId, q);
    }
    q.pending.push(ev);
    // 少し待ってから timestamp 順に処理（ほぼ同時に届いた順不同のイベントを並べ直す）
    if (!q.running) {
      clearTimeout(q.timer);
      q.timer = setTimeout(() => this.#track(this.#drain(userId)), this.config.settleMs);
    }
  }

  async #drain(userId) {
    const q = this.queues.get(userId);
    if (!q || q.running) return;
    q.running = true;
    try {
      while (q.pending.length) {
        q.pending.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
        const ev = q.pending.shift();
        try {
          // 処理の直前に登録・権限を確認し直す
          const auth = this.staffFor(userId);
          if (!auth.ok) {
            this.#mark(ev.webhookEventId, `refused:${auth.reason}`);
            await this.#refuse(ev, auth.reason);
            continue;
          }
          await this.engine.handle(ev, { staff: auth.staff, fetch: () => this.#fetch(ev) });
          this.#mark(ev.webhookEventId, ev._late ? 'done:late' : 'done');
        } catch (e) {
          console.error('[webhook] handle failed', e);
          this.#mark(ev.webhookEventId, 'error');
          audit(this.db, { actor: userId, action: 'engine.error', detail: { message: String(e?.message ?? e) } });
          await this.client.push(userId, [{ type: 'text', text: 'うまく処理できませんでした。入力は保存されています。もう一度お試しください。' }]);
        } finally {
          if (ev._content) await ev._content.catch(() => {});
          for (const f of ev._files ?? []) await unlink(f).catch(() => {});
        }
      }
    } finally {
      q.running = false;
    }
  }

  #track(p) {
    this.inflight.add(p);
    p.finally(() => this.inflight.delete(p));
  }

  /** テスト用: 受け付けた処理がすべて終わるまで待つ */
  async idle() {
    for (let i = 0; i < 200; i++) {
      const busy = [...this.queues.values()].some((q) => q.pending.length || q.running);
      if (!this.inflight.size && !busy) return;
      await Promise.allSettled([...this.inflight]);
      await new Promise((r) => setTimeout(r, this.config.settleMs + 10));
    }
  }
}
