/**
 * テスト用のハーネス。一時ディレクトリに非公開領域を作り、サーバーを空きポートで起動する。
 * 操作はすべて模擬LINEプラットフォーム経由（署名つきの実形式イベントを HTTP で /webhook へ）。
 * 画像は sharp で生成した小さなテスト画像だけを使う（実在の人物・お客様の写真は使わない）。
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { startServers } from '../app.mjs';
import { PROJECT_ROOT } from '../config.mjs';
import { demoUserId, UNKNOWN_DEMO_USER } from '../db.mjs';
import { sharp } from '../core/images.mjs';

export const USERS = {
  aoi: demoUserId('aoi'),
  rin: demoUserId('rin'),
  yuto: demoUserId('yuto'),
  kanata: demoUserId('kanata'),
  revoked: demoUserId('revoked'),
  unknown: UNKNOWN_DEMO_USER,
};

let n = 0;
/** @param {{ fixturesDir?: string, keep?: boolean, config?: object }} [o] */
export async function harness(o = {}) {
  const dataDir = path.join(PROJECT_ROOT, '.private', 'test', `${process.pid}-${Date.now()}-${n++}`);
  mkdirSync(dataDir, { recursive: true });
  const { app, stop } = await startServers({
    dataDir, port: 0, demoPort: 0, settleMs: 40,
    // 試験は1つの環境で何本もコラムを作るので、生成数の上限は大きくする（上限そのものは content.test.mjs で確かめる）
    maxDraftsPerWeek: 1000,
    astroCacheDir: path.join(PROJECT_ROOT, '.private', 'astro-cache-test'),
    ...(o.fixturesDir ? { fixturesDir: o.fixturesDir } : {}),
    ...(o.config ?? {}),
  });
  const seen = new Map();
  const h = {
    app,
    dataDir,
    async idle() {
      await app.receiver.idle();
    },
    async text(u, s) {
      app.platform.record(USERS[u] ?? u, 'text', { text: s });
      const r = await app.platform.deliver([app.platform.textEvent(USERS[u] ?? u, s)]);
      await h.idle();
      return r;
    },
    async postback(u, data) {
      const r = await app.platform.deliver([app.platform.postbackEvent(USERS[u] ?? u, data)]);
      await h.idle();
      return r;
    },
    async image(u, buf) {
      const ev = await app.platform.imageEvent(USERS[u] ?? u, buf);
      const r = await app.platform.deliver([ev]);
      await h.idle();
      return r;
    },
    /** 送信箱のすべて */
    all(u) {
      return app.db.prepare('SELECT * FROM outbox WHERE user_id = ? ORDER BY id').all(USERS[u] ?? u).map((r) => ({ id: r.id, ...JSON.parse(r.message) }));
    },
    /** 前回の呼び出し以降の返信 */
    fresh(u) {
      const all = h.all(u);
      const from = seen.get(u) ?? 0;
      seen.set(u, all.at(-1)?.id ?? from);
      return all.filter((m) => m.id > from);
    },
    lastText(u) {
      return h.all(u).filter((m) => m.type === 'text').at(-1)?.text ?? '';
    },
    texts(u) {
      return h.all(u).filter((m) => m.type === 'text').map((m) => m.text);
    },
    /** 最新のメッセージ群から、ラベルが一致するボタン（クイックリプライ・カードのボタン）を探して押す */
    findButton(u, label) {
      const msgs = h.all(u).reverse();
      for (const m of msgs.slice(0, 6)) {
        const items = [...(m.quickReply?.items ?? []).map((i) => i.action), ...flexActions(m.contents)];
        const hit = items.find((a) => a?.type === 'postback' && (label instanceof RegExp ? label.test(a.label) : a.label === label));
        if (hit) return hit;
      }
      return null;
    },
    async tap(u, label) {
      const a = h.findButton(u, label);
      if (!a) throw new Error(`button not found: ${label}\nlast: ${JSON.stringify(h.all(u).slice(-2), null, 1).slice(0, 1500)}`);
      return h.postback(u, a.data);
    },
    async stop() {
      await stop();
      if (!o.keep) rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
  return h;
}

function flexActions(c) {
  if (!c || typeof c !== 'object') return [];
  const out = [];
  if (c.action) out.push(c.action);
  for (const v of Object.values(c)) if (v && typeof v === 'object') out.push(...flexActions(v));
  return out;
}

/**
 * テスト画像（位置情報つきの EXIF を入れて、除去されることを確かめる）
 * @param {{ w?: number, h?: number, hue?: number, format?: 'jpeg'|'png'|'webp', gps?: boolean }} [o]
 */
export async function testImage({ w = 640, h = 800, hue = 30, format = 'jpeg', gps = true } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${hue},35%,78%)"/><stop offset="1" stop-color="hsl(${hue + 20},30%,38%)"/></linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <ellipse cx="${w / 2}" cy="${h * 0.32}" rx="${w * 0.2}" ry="${h * 0.16}" fill="hsl(${hue},25%,55%)"/>
    <rect x="${w * 0.2}" y="${h * 0.5}" width="${w * 0.6}" height="${h * 0.5}" rx="40" fill="hsl(${hue + 40},20%,30%)"/>
    <text x="20" y="40" font-size="28" fill="#fff" font-family="sans-serif">TEST IMAGE</text>
    <rect x="${Math.floor(Math.random() * (w - 40))}" y="${h - 30}" width="24" height="12" fill="hsl(${Math.floor(Math.random() * 360)},40%,60%)"/></svg>`;
  let img = sharp(Buffer.from(svg));
  if (format === 'jpeg') {
    if (gps) img = img.withExif({ IFD0: { Copyright: 'trunk-test', Artist: 'test' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '35/1 1/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '135/1 57/1 0/1' } });
    return img.jpeg({ quality: 80 }).toBuffer();
  }
  return format === 'png' ? img.png().toBuffer() : img.webp().toBuffer();
}
