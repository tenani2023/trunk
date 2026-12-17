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
 * 6. 1件の処理は「準備（外部の処理・DB は読むだけ）→ 1つのトランザクション → コミット後の送信」。
 *    トランザクションには、イベントが未処理であることの確認（claim）・入力の反映・会話の状態・
 *    処理済みの記録（どの下書きのどの質問に当たったか）・送信予定・後続処理の予約がすべて入る。
 *    途中で落ちたら全部が無かったことになり、同じイベントを最初からやり直す。コミットのあとに落ちたら、
 *    イベントは処理済みなので再適用されず、送信予定だけが再開される（outbox.mjs）。
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { audit, hashUser, now, tx, SimulatedCrash } from './db.mjs';
import { redactPersonal } from './core/content/memos.mjs';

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
   * @param {import('./outbox.mjs').Outbox} o.outbox
   * @param {{ dead: boolean }} o.life
   * @param {Record<string, Function>} o.hooks  テスト用の故障注入（beforeCommit / afterCommit）
   */
  constructor({ db, client, engine, config, outbox, life, hooks }) {
    this.db = db;
    this.client = client;
    this.engine = engine;
    this.config = config;
    this.outbox = outbox;
    this.life = life;
    this.hooks = hooks;
    /** @type {Map<string, {pending: object[], running: boolean, timer: any}>} */
    this.queues = new Map();
    this.inflight = new Set();
    /** 起動時の再開が終わったら解決する */
    this.ready = Promise.resolve();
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
    // 1つのトランザクションで保存（途中で失敗したら 500 を返し、LINE に丸ごと再送してもらう）
    tx(this.db, () => {
      for (const ev of body.events ?? []) {
        const id = ev.webhookEventId;
        const userId = ev.source?.userId;
        if (!id) continue;
        const oneToOne = ev.source?.type === 'user' && !!userId;
        const auth = oneToOne ? this.staffFor(userId) : { ok: false, reason: 'ignored' };
        const status = auth.ok ? 'pending' : auth.reason === 'ignored' ? 'ignored' : `refused:${auth.reason}`;
        // 相談メモの入力中（memo の流れ）の文は、保存の前に個人情報を伏せる（処理の前に落ちても、元の文が DB に残らない）。
        // 処理も伏せた文で行う（同じ ev を使う）
        if (auth.ok && ev.type === 'message' && ev.message?.type === 'text' && this.engine.getSession(userId).flow === 'memo') {
          ev.message = { ...ev.message, text: redactPersonal(String(ev.message.text ?? '')).text };
        }
        const r = ins.run(id, hashUser(userId), auth.ok ? userId : null, ev.type, ev.timestamp ?? 0, ev.deliveryContext?.isRedelivery ? 1 : 0, status, auth.ok ? JSON.stringify(ev) : null, now());
        if (r.changes === 0) {
          audit(this.db, { actor: userId, action: 'webhook.duplicate', detail: { id } });
          continue; // 重複（再送を含む）。未処理なら保存済みの本文から処理される
        }
        if (auth.ok) accepted.push(ev);
        else if (oneToOne) {
          this.#refuse(ev, auth.reason);
          refused.push(userId);
        }
      }
    });
    return { accepted, refused };
  }

  /** persist の結果を非同期で処理（200 を返した後） */
  process({ accepted, refused }) {
    for (const u of new Set(refused)) this.#track(this.outbox.run(u));
    for (const ev of accepted) this.#enqueue(ev);
    return Promise.resolve();
  }

  /** 互換: 保存と処理をまとめて */
  accept(body) {
    return this.process(this.persist(body));
  }

  /**
   * 起動時: コミット済みで送れていない返信・後続処理を先に片付けてから、保存済みで未処理のイベントを再開する。
   * （未処理のイベントは、前回コミットされていない = 何も反映されていないので、最初からやり直してよい）
   */
  resume() {
    const rows = this.db.prepare(`SELECT payload FROM webhook_events WHERE status = 'pending' AND payload IS NOT NULL ORDER BY ts`).all();
    // 保存済みのイベントはすぐ列に入れる（あとから届いた新しいイベントより先に timestamp 順で並ぶ）。
    // 列の処理は、残っていた送信予定・後続処理が片付くまで待つ（ready）
    this.ready = this.outbox.runAll().catch(() => {});
    this.#track(this.ready);
    for (const r of rows) this.#enqueue(JSON.parse(r.payload));
    return rows.length;
  }

  /** 断りの返信を送信予定に記録（呼び出し側のトランザクションの中） */
  #refuse(ev, reason) {
    const userId = ev.source.userId;
    audit(this.db, { actor: userId, action: `refused.${reason}`, detail: { type: ev.type } });
    if (ev.type === 'message' || ev.type === 'postback' || ev.type === 'follow') {
      const text = reason === 'revoked'
        ? 'この端末の投稿権限は終了しています。必要な場合は店長に再登録を依頼してください。'
        : 'このアカウントはスタッフ専用です。投稿にはスタッフ登録が必要です。ご予約やご相談は、お客様用のLINEからお願いします。';
      this.outbox.schedule({ eventId: ev.webhookEventId, userId, replyToken: ev.replyToken, messages: [{ type: 'text', text }] });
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

  #mark(id, status, appliedTo = null) {
    // 処理が終わったら本文と userId は消す（重複排除のための ID とハッシュ、当たった質問の版だけ残す）
    this.db.prepare('UPDATE webhook_events SET status = ?, payload = NULL, user_id = NULL, applied_to = ? WHERE event_id = ?')
      .run(status, appliedTo ? JSON.stringify(appliedTo) : null, id);
  }

  /** まだ誰も処理していないか（同じイベントが二重に列に入っても、反映は1回だけ） */
  #claimable(id) {
    return this.db.prepare('SELECT status FROM webhook_events WHERE event_id = ?').get(id)?.status === 'pending';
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
    if (q.pending.some((x) => x.webhookEventId === ev.webhookEventId)) return;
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
      await this.ready; // 起動時の再開（送信予定・後続処理）が終わるまで、新しい入力を処理しない
      while (q.pending.length) {
        if (this.life.dead) return;
        q.pending.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0));
        const ev = q.pending.shift();
        try {
          await this.#handle(ev, userId);
        } catch (e) {
          if (e instanceof SimulatedCrash) {
            // プロセスが落ちたのと同じ扱い: 以後この起動では何もしない（再起動で再開する）
            this.life.dead = true;
            return;
          }
          console.error('[webhook] handle failed', e);
          // 不具合: この手の書き込みはすべて取り消されている。記録と知らせだけを1つのトランザクションで
          tx(this.db, () => {
            if (!this.#claimable(ev.webhookEventId)) return;
            this.#mark(ev.webhookEventId, 'error');
            audit(this.db, { actor: userId, action: 'engine.error', detail: { message: String(e?.message ?? e).slice(0, 300) } });
            this.outbox.schedule({ eventId: ev.webhookEventId, userId, replyToken: ev.replyToken, messages: [{ type: 'text', text: 'うまく処理できませんでした。この操作は反映していません。もう一度お試しください。' }] });
          });
          await this.outbox.run(userId);
        } finally {
          if (ev._content) await ev._content.catch(() => {});
          for (const f of ev._files ?? []) await unlink(f).catch(() => {});
        }
      }
    } finally {
      q.running = false;
    }
  }

  /** 1件: 準備 → 1つのトランザクション → コミット後の処理と送信 */
  async #handle(ev, userId) {
    if (!this.#claimable(ev.webhookEventId)) return; // 処理済み（同時の二重投入・再起動前に完了）
    // 処理の直前に登録・権限を確認し直す
    const auth = this.staffFor(userId);
    if (!auth.ok) {
      tx(this.db, () => {
        if (!this.#claimable(ev.webhookEventId)) return;
        this.#mark(ev.webhookEventId, `refused:${auth.reason}`);
        this.#refuse(ev, auth.reason);
      });
      return this.outbox.run(userId);
    }
    const prepared = await this.engine.prepare(ev, auth.staff, () => this.#fetch(ev));
    if (this.life.dead) return;
    const t = tx(this.db, () => {
      if (!this.#claimable(ev.webhookEventId)) return null;
      // 準備（画像の取得など）を待つ間に失効していないか、トランザクションの中で確かめ直す
      const now2 = this.staffFor(userId);
      if (!now2.ok) {
        this.#mark(ev.webhookEventId, `refused:${now2.reason}`);
        this.#refuse(ev, now2.reason);
        return { refused: true, after: [] };
      }
      const turn = this.engine.apply(ev, now2.staff, prepared);
      const outId = this.outbox.schedule({ eventId: ev.webhookEventId, userId, replyToken: ev.replyToken, messages: turn.out, held: turn.tasks.length > 0 });
      for (const task of turn.tasks) this.outbox.addTask(userId, outId, task);
      this.#mark(ev.webhookEventId, ev._late ? 'done:late' : 'done', turn.appliedTo);
      this.hooks.beforeCommit?.(ev); // 故障注入: ここで落ちると、上の書き込みはすべて取り消される
      return turn;
    });
    if (!t) return;
    if (t.refused) return this.outbox.run(userId);
    this.hooks.afterCommit?.(ev); // 故障注入: コミット済み・送信前
    // コミット後のローカル処理（反映ジョブの開始など）。何度やっても同じ結果になるものだけ
    for (const fn of t.after) {
      try {
        fn();
      } catch (e) {
        console.error('[webhook] after-commit failed', e);
      }
    }
    this.engine.publisher.kick();
    await this.outbox.run(userId);
    // ほかの人への通知（確認待ちの知らせなど）も送る
    const others = this.db.prepare(`SELECT DISTINCT user_id FROM outbound WHERE status IN ('pending','sending') AND user_id != ?`).all(userId);
    for (const r of others) this.#track(this.outbox.run(r.user_id));
  }

  #track(p) {
    this.inflight.add(p);
    p.finally(() => this.inflight.delete(p));
  }

  /** テスト用: 受け付けた処理がすべて終わるまで待つ */
  async idle() {
    for (let i = 0; i < 200; i++) {
      const busy = !this.life.dead && [...this.queues.values()].some((q) => q.pending.length || q.running);
      if (!this.inflight.size && !busy && !this.outbox.inflight.size) return;
      await Promise.allSettled([...this.inflight, ...this.outbox.inflight]);
      if (this.life.dead) return;
      await new Promise((r) => setTimeout(r, this.config.settleMs + 10));
    }
  }
}
