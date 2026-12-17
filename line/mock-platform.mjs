/**
 * 模擬LINEプラットフォーム。模擬画面（とテスト）の操作を、実LINEと同じ形式の Webhook イベントにして
 * テスト用チャネルシークレットで署名し、HTTP で /webhook に送る。画像本体は content API の代わりに
 * mock-content に置く（Bot 側は LineClient.getContent で取りに来る）。
 * 実運用では存在しないコンポーネント。
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { sign } from './webhook.mjs';
import { now } from './db.mjs';
import { redactPersonal } from './core/content/memos.mjs';

const ulid = () => '01' + randomBytes(12).toString('hex').toUpperCase();
const messageId = () => String(BigInt('0x' + randomBytes(7).toString('hex')));

export class MockPlatform {
  /** @param {{ config: import('./config.mjs').LineConfig, db: import('node:sqlite').DatabaseSync, webhookUrl: () => string }} o */
  constructor({ config, db, webhookUrl }) {
    this.config = config;
    this.db = db;
    this.webhookUrl = webhookUrl;
    this.clock = 0;
  }

  /** 単調増加の timestamp（ms） */
  ts() {
    this.clock = Math.max(Date.now(), this.clock + 1);
    return this.clock;
  }

  base(userId, ts = this.ts()) {
    this.clock = Math.max(this.clock, ts); // 明示した時刻より後のイベントが、それより前の時刻にならないように
    return {
      webhookEventId: ulid(),
      deliveryContext: { isRedelivery: false },
      timestamp: ts,
      source: { type: 'user', userId },
      replyToken: randomUUID().replace(/-/g, ''),
      mode: 'active',
    };
  }

  textEvent(userId, text, ts) {
    return { ...this.base(userId, ts), type: 'message', message: { type: 'text', id: messageId(), quoteToken: randomUUID(), text } };
  }

  postbackEvent(userId, data, ts) {
    return { ...this.base(userId, ts), type: 'postback', postback: { data } };
  }

  /** 画像本体を content 置き場に保存してから image イベントを作る */
  async imageEvent(userId, buf, ts) {
    const id = messageId();
    await writeFile(path.join(this.config.mockContentDir, id), buf);
    return { ...this.base(userId, ts), type: 'message', message: { type: 'image', id, contentProvider: { type: 'line' } } };
  }

  /**
   * 模擬画面の会話記録（利用者側の発言）。実 LINE には無い、模擬画面のための記録なので、
   * 文は保存の前に個人情報らしき部分（名前・電話・メール・住所など）を伏せる（R4-C: 相談メモの元の文を残さない）
   */
  record(userId, kind, payload) {
    const p = kind === 'text' && typeof payload?.text === 'string' ? { ...payload, text: redactPersonal(payload.text).text } : payload;
    this.db.prepare('INSERT INTO mock_transcript (user_id, kind, payload, created_at) VALUES (?,?,?,?)').run(userId, kind, JSON.stringify(p), now());
  }

  /**
   * 署名して /webhook に送る。
   * @param {object[]} events
   * @param {{ secret?: string, signature?: string }} [opt]  テストで不正署名を試すときに差し替える
   */
  async deliver(events, opt = {}) {
    const raw = JSON.stringify({ destination: 'Utrunkstaffdemo', events });
    const signature = opt.signature ?? sign(raw, opt.secret ?? this.config.channelSecret);
    const res = await fetch(this.webhookUrl(), {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-line-signature': signature },
      body: raw,
    });
    return { status: res.status, raw };
  }
}
