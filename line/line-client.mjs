/**
 * 返信の送り口（LineClient）。会話エンジンはこのインターフェースだけを使う。
 *
 * @typedef {object} LineClient
 * @property {(replyToken: string, userId: string, messages: object[], o?: {key?: string}) => Promise<void>} reply
 * @property {(userId: string, messages: object[], o?: {key?: string}) => Promise<void>} push  key = 重複排除キー（UUID）
 * @property {(messageId: string) => Promise<Buffer>} getContent   画像本体の取得（受信直後に呼ぶ）
 *
 * ローカルでは MockLineClient（送信箱 = SQLite の outbox。模擬画面が読む）。
 * RealLineClient は無効化した雛形。明示の環境変数とトークンが無い限り例外を投げる（このデモでは使わない）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { now } from './db.mjs';

/** LINE の上限（1回の返信は5件まで） */
const MAX_MESSAGES = 5;

export class MockLineClient {
  /** @param {import('node:sqlite').DatabaseSync} db @param {string} contentDir */
  constructor(db, contentDir) {
    this.db = db;
    this.contentDir = contentDir;
  }
  /**
   * @param {{ key?: string }} [o]  key = 重複排除キー（outbound.send_key）。同じキーの再送は捨てる（実LINE の X-Line-Retry-Key と同じ扱い）
   */
  async reply(replyToken, userId, messages, o = {}) {
    // 返信トークンは1回限り。使用済み・期限切れなら push に切り替える（実運用と同じ扱い）。使用済みかは DB で覚える（再起動しても）
    const used = replyToken && this.db.prepare('SELECT 1 FROM outbox WHERE reply_token = ? LIMIT 1').get(replyToken);
    if (!replyToken || used) return this.push(userId, messages, o);
    this.#store(userId, 'reply', messages, o.key, replyToken);
  }
  async push(userId, messages, o = {}) {
    this.#store(userId, 'push', messages, o.key, null);
  }
  /** 実LINEは1回5件までなので、超える分は続けて送った扱い（記録上は同じ順に並ぶ） */
  #store(userId, via, messages, key, replyToken) {
    const ins = this.db.prepare('INSERT OR IGNORE INTO outbox (user_id, via, message, created_at, send_key, reply_token) VALUES (?,?,?,?,?,?)');
    messages.forEach((m, i) => ins.run(userId, i < MAX_MESSAGES ? via : 'push', JSON.stringify(m), now(), key ? `${key}:${i}` : null, i === 0 ? replyToken : null));
  }
  async getContent(messageId) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) throw new Error('bad message id');
    return readFile(path.join(this.contentDir, messageId));
  }
}

/**
 * 実LINE（Messaging API）への送信の雛形。使用しない。
 * 有効化には LINE_REAL_ENABLED=1 と LINE_CHANNEL_ACCESS_TOKEN が必要（承認後に別途）。
 */
export class RealLineClient {
  constructor({ token = process.env.LINE_CHANNEL_ACCESS_TOKEN, enabled = process.env.LINE_REAL_ENABLED === '1' } = {}) {
    this.token = token;
    this.enabled = enabled;
  }
  #guard() {
    if (!this.enabled || !this.token) {
      throw new Error('RealLineClient は無効です（LINE_REAL_ENABLED=1 と LINE_CHANNEL_ACCESS_TOKEN が必要。承認前は使わない）');
    }
  }
  async #post(url, body, key) {
    this.#guard();
    const res = await fetch(url, {
      method: 'POST',
      // push の再送は X-Line-Retry-Key（UUID）で LINE 側が重複を捨てる。reply には付けられない
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.token}`, ...(key ? { 'X-Line-Retry-Key': key } : {}) },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`LINE API ${res.status}`);
  }
  async reply(replyToken, _userId, messages) {
    await this.#post('https://api.line.me/v2/bot/message/reply', { replyToken, messages: messages.slice(0, MAX_MESSAGES) });
  }
  async push(userId, messages, o = {}) {
    // 409（同じ Retry-Key で受付済み）は送信済みとして扱う
    try {
      await this.#post('https://api.line.me/v2/bot/message/push', { to: userId, messages: messages.slice(0, MAX_MESSAGES) }, o.key);
    } catch (e) {
      if (!/LINE API 409/.test(String(e?.message))) throw e;
    }
  }
  async getContent(messageId) {
    this.#guard();
    const res = await fetch(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, {
      headers: { authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) throw new Error(`LINE content ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }
}
