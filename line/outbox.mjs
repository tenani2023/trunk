/**
 * 送信予定（outbound）と後続処理（tasks）— outbox パターン。
 *
 * 会話の1手（Webhook イベント1件）は、1つの DB トランザクションで
 *   イベントの処理済み記録 + 入力の反映 + 会話の状態 + 送信予定（この表）+ 後続処理（tasks）
 * をまとめて確定する（webhook.mjs）。コミット前に落ちれば何も残らず、同じイベントを最初からやり直す。
 * コミット後に落ちれば、イベントは「処理済み」なので二度と適用されず、残った送信予定と後続処理だけを再開する。
 *
 * ここはコミット後の部分:
 *  1. tasks（AI の下書きなど外部の処理）を実行し、結果を別のトランザクションで反映して held の送信に足す
 *  2. pending の送信を順に送る。送る直前に sending にし、送れたら sent
 *
 * 送信の保証: at-least-once + 重複排除キー（send_key）。
 *  - 模擬（MockLineClient）は send_key で重複を捨てるので、利用者に届くのはちょうど1回。
 *  - 実LINE: 状態が sending のまま止まった行（送れたか不明）は、返信トークンを使わず push に
 *    X-Line-Retry-Key = send_key を付けて送り直す。LINE 側が同じキーの再送を捨てるので重複しない。
 *    ただし初回が reply（Retry-Key を付けられない API）で、LINE が受け取った直後・sent を記録する前に
 *    落ちた場合だけは、同じ内容が push でもう一度届きうる（README「送信の保証」）。
 */
import { randomUUID } from 'node:crypto';
import { now, tx, SimulatedCrash } from './db.mjs';

export class Outbox {
  /**
   * @param {object} o
   * @param {import('node:sqlite').DatabaseSync} o.db
   * @param {import('./line-client.mjs').LineClient} o.client
   * @param {{ dead: boolean }} o.life    故障注入で「落ちた」あとは何もしない
   * @param {Record<string, Function>} o.hooks  テスト用（beforeSend / afterSend）
   */
  constructor({ db, client, life, hooks }) {
    this.db = db;
    this.client = client;
    this.life = life;
    this.hooks = hooks;
    /** @type {(task: any) => Promise<void>} 後続処理の実行（Engine が設定） */
    this.runTask = async () => {};
    /** @type {Map<string, Promise<void>>} ユーザーごとの直列化 */
    this.locks = new Map();
    this.inflight = new Set();
  }

  /** トランザクションの中で呼ぶ: 送信予定を記録 */
  schedule({ eventId = null, userId, replyToken = null, messages, held = false }) {
    const r = this.db.prepare(
      'INSERT INTO outbound (event_id, user_id, reply_token, messages, status, send_key, created_at) VALUES (?,?,?,?,?,?,?)',
    ).run(eventId, userId, replyToken, JSON.stringify(messages), held ? 'held' : 'pending', randomUUID(), now());
    return Number(r.lastInsertRowid);
  }

  /** トランザクションの中で呼ぶ: 通知（push）を記録 */
  schedulePush(userId, messages) {
    return messages.length ? this.schedule({ userId, messages }) : null;
  }

  /** トランザクションの中で呼ぶ: 後続処理を記録（結果は outboundId の送信に足す） */
  addTask(userId, outboundId, task) {
    this.db.prepare('INSERT INTO tasks (user_id, outbound_id, type, payload, status, created_at) VALUES (?,?,?,?,?,?)')
      .run(userId, outboundId, task.type, JSON.stringify(task), 'pending', now());
  }

  /** トランザクションの中で呼ぶ: held の送信にメッセージを足して送れる状態にする */
  release(outboundId, extra = []) {
    if (outboundId == null) return;
    const row = this.db.prepare('SELECT * FROM outbound WHERE id = ?').get(outboundId);
    if (!row || row.status !== 'held') return;
    const still = this.db.prepare(`SELECT COUNT(*) n FROM tasks WHERE outbound_id = ? AND status = 'pending'`).get(outboundId).n;
    const msgs = [...JSON.parse(row.messages), ...extra];
    this.db.prepare('UPDATE outbound SET messages = ?, status = ? WHERE id = ?').run(JSON.stringify(msgs), still ? 'held' : 'pending', outboundId);
  }

  /** あるユーザーの後続処理と送信を進める（同じユーザーは直列） */
  run(userId) {
    const prev = this.locks.get(userId) ?? Promise.resolve();
    const p = prev.then(() => this.#drain(userId)).catch((e) => {
      if (!(e instanceof SimulatedCrash)) console.error('[outbox]', e);
    });
    this.locks.set(userId, p);
    this.inflight.add(p);
    p.finally(() => {
      this.inflight.delete(p);
      if (this.locks.get(userId) === p) this.locks.delete(userId);
    });
    return p;
  }

  /** 起動時: 残っている後続処理と送信をすべて再開 */
  runAll() {
    // 保持されたまま後続処理が無くなった送信（処理を捨てる途中で落ちた等）を送れる状態に戻す
    this.db.prepare(`UPDATE outbound SET status = 'pending' WHERE status = 'held' AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.outbound_id = outbound.id AND t.status = 'pending')`).run();
    // 再試行を使い切った送信も、起動のたびに送り直す（同じ重複排除キーなので、届いていれば LINE 側で捨てられる）
    this.db.prepare(`UPDATE outbound SET status = 'sending', attempts = 1 WHERE status = 'failed'`).run();
    const users = this.db.prepare(
      `SELECT user_id FROM tasks WHERE status = 'pending' UNION SELECT user_id FROM outbound WHERE status IN ('pending','sending','held')`,
    ).all().map((r) => r.user_id);
    return Promise.all(users.map((u) => this.run(u)));
  }

  async idle() {
    while (this.inflight.size) await Promise.allSettled([...this.inflight]);
  }

  async #drain(userId) {
    for (;;) {
      if (this.life.dead) return;
      const task = this.db.prepare(`SELECT * FROM tasks WHERE user_id = ? AND status = 'pending' ORDER BY id LIMIT 1`).get(userId);
      if (!task) break;
      try {
        await this.runTask(task);
      } catch (e) {
        if (e instanceof SimulatedCrash) throw this.#die(e);
        console.error('[outbox] task failed', e);
        // 不具合で処理できなかった後続処理は捨て、待たせていた送信を出す（無限に再試行しない）。2つの更新は1つのトランザクションで
        tx(this.db, () => {
          this.db.prepare(`UPDATE tasks SET status = 'dropped', finished_at = ? WHERE id = ?`).run(now(), task.id);
          this.release(task.outbound_id, [{ type: 'text', text: 'うまく処理できませんでした。入力は保存されています。もう一度お試しください。' }]);
        });
      }
    }
    for (;;) {
      if (this.life.dead) return;
      const row = this.db.prepare(`SELECT * FROM outbound WHERE user_id = ? AND status IN ('pending','sending') ORDER BY id LIMIT 1`).get(userId);
      if (!row) break;
      // held（前の手の下書きを作っている途中）より後の送信は追い越さない
      const heldBefore = this.db.prepare(`SELECT COUNT(*) n FROM outbound WHERE user_id = ? AND status = 'held' AND id < ?`).get(userId, row.id).n;
      if (heldBefore) break;
      try {
        await this.#send(row);
      } catch (e) {
        if (e instanceof SimulatedCrash) throw e;
        // 一時的な失敗: 少し待って、このユーザーの送信をもう一度試す（回数に応じて間隔を延ばす）
        const wait = Math.min(60_000, 1000 * 2 ** Math.min(row.attempts, 6));
        const timer = setTimeout(() => this.run(userId), wait);
        timer.unref?.();
        break;
      }
    }
  }

  async #send(row) {
    try {
      this.hooks.beforeSend?.(row);
    } catch (e) {
      if (e instanceof SimulatedCrash) throw this.#die(e);
      throw e;
    }
    const msgs = JSON.parse(row.messages);
    // 送れたか分からない状態（sending のまま止まった）なら、返信トークンは使わない（実LINEでは使用済みになっている）
    const retry = row.status === 'sending' || row.attempts > 0;
    this.db.prepare(`UPDATE outbound SET status = 'sending', attempts = attempts + 1 WHERE id = ?`).run(row.id);
    try {
      if (msgs.length) {
        if (row.reply_token && !retry) await this.client.reply(row.reply_token, row.user_id, msgs, { key: row.send_key });
        else await this.client.push(row.user_id, msgs, { key: row.send_key });
      }
      this.hooks.afterSend?.(row);
      this.db.prepare(`UPDATE outbound SET status = 'sent', sent_at = ?, last_error = NULL WHERE id = ?`).run(now(), row.id);
    } catch (e) {
      if (e instanceof SimulatedCrash) throw this.#die(e);
      const failed = row.attempts + 1 >= 5;
      this.db.prepare('UPDATE outbound SET status = ?, last_error = ? WHERE id = ?').run(failed ? 'failed' : 'sending', String(e?.message ?? e).slice(0, 300), row.id);
      if (!failed) throw e;
    }
  }

  #die(e) {
    this.life.dead = true;
    return e;
  }
}
