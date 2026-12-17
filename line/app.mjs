/**
 * 組み立て（DB・送信口・画像・AI・反映・候補づくり・会話エンジン・Webhook）と HTTP の入口。
 * server.mjs（pnpm line:dev）とテストの両方がこれを使う。
 *
 * LINE サーバー（127.0.0.1:8787）
 *   POST /webhook          実LINE形式の Webhook（署名検証つき）
 *   GET  /                 模擬LINE画面（ローカル専用）
 *   /mock/*                模擬LINEプラットフォームの操作口（ローカル専用・実運用では使わない）
 *   GET  /media/:id        確認用の画像（署名つきURL。原本は配信しない）
 *   GET  /preview/:postId  スマホ用プレビュー（署名つきURL）
 * デモ反映の配信（127.0.0.1:8788）: .private/demo-dist をそのまま配信
 */
import http from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { openDb, DEMO_USERS, demoUserId, UNKNOWN_DEMO_USER } from './db.mjs';
import { MockLineClient } from './line-client.mjs';
import { WebhookReceiver, verifySignature } from './webhook.mjs';
import { MockPlatform } from './mock-platform.mjs';
import { Posts } from './core/posts.mjs';
import { ImageStore } from './core/images.mjs';
import { MockAiWriter } from './core/ai.mjs';
import { Publisher } from './core/publish.mjs';
import { TopicPlanner } from './core/topics.mjs';
import { Engine } from './core/engine.mjs';
import { renderCasePreview, renderColumnPreview, token } from './core/preview.mjs';

const UI_FILE = fileURLToPath(new URL('./ui/index.html', import.meta.url));

/** @param {Partial<import('./config.mjs').LineConfig>} [over] */
export function createApp(over = {}) {
  const config = loadConfig(over);
  const db = openDb(config.dbPath);
  const client = new MockLineClient(db, config.mockContentDir);
  const posts = new Posts(db);
  const images = new ImageStore(config);
  const ai = new MockAiWriter();
  const publisher = new Publisher({ db, posts, config });

  /** 公開中の LINE 投稿（候補づくり用。公開した版の控えから読む） */
  const livePosts = () => {
    const cases = [];
    const articles = [];
    for (const p of posts.live()) {
      const s = posts.snapshot(p.id, p.live_revision);
      if (!s) continue;
      if (p.kind === 'case') {
        const c = posts.consent(p.id);
        if (!c || c.withdrawn_at) continue;
        cases.push({ slug: p.slug, postId: p.id, title: s.draft.title, treatments: s.data.treatments, hairstyle: s.data.hairstyle, concerns: s.data.concerns ?? [], request: s.draft.request, judgment: s.draft.judgment, care: s.draft.care, menu: s.data.price?.decision === 'approved' ? s.data.price.menu : [] });
      } else {
        articles.push({ slug: p.slug, postId: p.id, title: s.draft.title, answer: s.draft.answer, topics: s.draft.topics, sections: s.draft.sections, relatedWorks: s.draft.relatedWorks, relatedMenu: s.draft.relatedMenu, authorId: s.draft.authorId, date: s.draft.originalDate ?? p.created_at });
      }
    }
    return { cases, articles };
  };
  const topics = new TopicPlanner({ root: config.root, fixturesDir: over.fixturesDir ?? path.join(config.root, 'line/fixtures'), livePosts });

  /** 確認用の画像URL。file を渡すと、その版に固定したファイル（pins）を指す */
  const mediaUrl = (id, variant = 'clean', file) => {
    if (file) {
      const f = path.basename(file);
      return `${config.publicBase}/media/${id}?v=pin&f=${encodeURIComponent(f)}&t=${token(config.mediaSecret, 'media', id, 'pin', f)}`;
    }
    return `${config.publicBase}/media/${id}?v=${variant}&t=${token(config.mediaSecret, 'media', id, variant)}`;
  };
  const previewUrl = (postId, rev) => `${config.publicBase}/preview/${postId}?r=${rev}&t=${token(config.mediaSecret, 'preview', postId, rev)}`;

  const engine = new Engine({ db, client, posts, images, ai, publisher, topics, config, mediaUrl, previewUrl });
  const receiver = new WebhookReceiver({ db, client, engine, config });
  const platform = new MockPlatform({ config, db, webhookUrl: () => `${config.publicBase}/webhook` });

  // ───────── HTTP: LINE サーバー
  const handler = async (req, res) => {
    const url = new URL(req.url, config.publicBase);
    try {
      if (req.method === 'POST' && url.pathname === '/webhook') return await webhook(req, res);
      // 模擬画面と模擬プラットフォームはローカル専用（LINE_MOCK=0 で閉じる）
      if (!config.mockEnabled && (url.pathname === '/' || url.pathname.startsWith('/mock/'))) return send(res, 404, 'not found', 'text/plain');
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, readFileSync(UI_FILE), 'text/html; charset=utf-8');
      if (url.pathname.startsWith('/mock/')) return await mock(req, res, url);
      if (req.method === 'GET' && url.pathname.startsWith('/media/')) return media(res, url);
      if (req.method === 'GET' && url.pathname.startsWith('/preview/')) return preview(res, url);
      if (req.method === 'GET' && url.pathname.startsWith('/vendor/')) return vendor(res, url);
      if (url.pathname === '/health') return json(res, 200, { ok: true });
      return send(res, 404, 'not found', 'text/plain; charset=utf-8');
    } catch (e) {
      console.error('[http]', e);
      return send(res, 500, 'error', 'text/plain; charset=utf-8');
    }
  };

  async function webhook(req, res) {
    const raw = await readBody(req, 1024 * 1024);
    if (raw == null) return send(res, 413, 'too large', 'text/plain');
    if (!verifySignature(raw, req.headers['x-line-signature'], config.channelSecret)) {
      // 署名が合わない要求は中身を見ずに拒否（記録は件数のみ）
      db.prepare(`INSERT INTO audit (ts, action) VALUES (?, 'webhook.bad_signature')`).run(new Date().toISOString());
      return send(res, 401, 'invalid signature', 'text/plain');
    }
    let body;
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      return send(res, 400, 'bad json', 'text/plain');
    }
    // 認可済みのイベントを非公開DBに保存してから 200 を返し、処理は非同期で
    let saved;
    try {
      saved = receiver.persist(body);
    } catch (e) {
      console.error('[webhook] persist failed', e);
      return send(res, 500, 'retry', 'text/plain'); // 保存できなければ LINE に再送してもらう
    }
    send(res, 200, 'ok', 'text/plain');
    receiver.process(saved);
  }

  async function mock(req, res, url) {
    if (req.method === 'GET' && url.pathname === '/mock/users') {
      return json(res, 200, {
        users: [
          ...DEMO_USERS.map((u) => ({ userId: demoUserId(u.key), label: u.label, staffId: u.staffId, status: u.status, canPublish: !!u.canPublish })),
          { userId: UNKNOWN_DEMO_USER, label: '未登録のユーザー', staffId: null, status: 'unknown', canPublish: false },
        ],
      });
    }
    if (req.method === 'GET' && url.pathname === '/mock/log') {
      const userId = url.searchParams.get('userId') ?? '';
      const after = Number(url.searchParams.get('after') ?? 0);
      const ins = db.prepare('SELECT id, kind, payload, created_at FROM mock_transcript WHERE user_id = ? ORDER BY id').all(userId);
      const outs = db.prepare('SELECT id, message, created_at FROM outbox WHERE user_id = ? AND id > ? ORDER BY id').all(userId, after);
      return json(res, 200, {
        in: ins.map((r) => ({ id: r.id, kind: r.kind, payload: JSON.parse(r.payload), at: r.created_at })),
        out: outs.map((r) => ({ id: r.id, message: JSON.parse(r.message), at: r.created_at })),
        busy: !!publisher.running,
      });
    }
    if (req.method === 'GET' && url.pathname === '/mock/dev') return json(res, 200, { aiFail: ai.forceFail, buildFail: publisher.forceBuildFailure, demoBase: config.demoBase });
    if (req.method === 'POST' && url.pathname === '/mock/dev') {
      const b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}');
      if (typeof b.aiFail === 'boolean') ai.forceFail = b.aiFail;
      if (typeof b.buildFail === 'boolean') publisher.forceBuildFailure = b.buildFail;
      return json(res, 200, { aiFail: ai.forceFail, buildFail: publisher.forceBuildFailure });
    }
    if (req.method === 'POST' && url.pathname === '/mock/clear') {
      const b = JSON.parse((await readBody(req, 4096)).toString('utf8') || '{}');
      db.prepare('DELETE FROM mock_transcript WHERE user_id = ?').run(b.userId);
      db.prepare('DELETE FROM outbox WHERE user_id = ?').run(b.userId);
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/mock/send') {
      const raw = await readBody(req, 16 * 1024 * 1024);
      if (raw == null) return json(res, 413, { error: 'too large' });
      const b = JSON.parse(raw.toString('utf8'));
      const userId = String(b.userId ?? '');
      if (!/^U[0-9a-f]{32}$/.test(userId)) return json(res, 400, { error: 'bad user' });
      let ev;
      if (b.kind === 'text') {
        ev = platform.textEvent(userId, String(b.text ?? '').slice(0, 5000));
        platform.record(userId, 'text', { text: ev.message.text });
      } else if (b.kind === 'postback') {
        ev = platform.postbackEvent(userId, String(b.data ?? ''));
        platform.record(userId, 'postback', { text: String(b.display ?? '') });
      } else if (b.kind === 'image') {
        const buf = Buffer.from(String(b.imageBase64 ?? ''), 'base64');
        ev = await platform.imageEvent(userId, buf);
        platform.record(userId, 'image', { dataUrl: b.thumb ?? null });
      } else return json(res, 400, { error: 'bad kind' });
      const r = await platform.deliver([ev]);
      return json(res, 200, { status: r.status });
    }
    return json(res, 404, { error: 'not found' });
  }

  /** 模擬画面・プレビュー用のフォント（公開サイトと同じ書体。リポジトリ内のパッケージから配信） */
  function vendor(res, url) {
    const [, , pkg, ...rest] = url.pathname.split('/');
    const base = { noto: '@fontsource-variable/noto-sans-jp', serif: '@fontsource/instrument-serif' }[pkg];
    const sub = rest.join('/');
    if (!base || !/^[\w./-]+$/.test(sub) || sub.includes('..') || !/\.(css|woff2)$/.test(sub)) return send(res, 404, 'not found', 'text/plain');
    const file = path.join(config.root, 'node_modules', base, sub);
    if (!existsSync(file)) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'content-type': sub.endsWith('.css') ? 'text/css' : 'font/woff2', 'cache-control': 'public, max-age=86400' });
    createReadStream(file).pipe(res);
  }

  function media(res, url) {
    const id = url.pathname.split('/')[2] ?? '';
    const v = url.searchParams.get('v');
    const variant = v === 'hidden' ? 'hidden' : v === 'pin' ? 'pin' : 'clean';
    const f = url.searchParams.get('f') ?? '';
    const expected = variant === 'pin' ? token(config.mediaSecret, 'media', id, 'pin', f) : token(config.mediaSecret, 'media', id, variant);
    if (url.searchParams.get('t') !== expected) return send(res, 403, 'forbidden', 'text/plain');
    const img = db.prepare(`SELECT * FROM images WHERE id = ? AND status != 'purged'`).get(id);
    if (!img) return send(res, 404, 'not found', 'text/plain');
    const consent = posts.consent(img.post_id);
    if (!consent || consent.withdrawn_at) return send(res, 410, 'withdrawn', 'text/plain');
    // pin: 版に固定した派生画像（この画像のファイルだけ。原本は配信しない）
    const file = variant === 'pin'
      ? (/^[\w.-]+$/.test(f) && f.startsWith(`${id}.`) ? path.join(config.derivedDir, img.post_id, f) : null)
      : variant === 'hidden' ? img.hidden_path : img.clean_path;
    if (!file || !existsSync(file)) return send(res, 404, 'not found', 'text/plain');
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
    createReadStream(file).pipe(res);
  }

  function preview(res, url) {
    const postId = url.pathname.split('/')[2] ?? '';
    const rev = Number(url.searchParams.get('r'));
    if (url.searchParams.get('t') !== token(config.mediaSecret, 'preview', postId, rev)) return send(res, 403, 'forbidden', 'text/plain');
    const post = posts.get(postId);
    const snap = post && posts.snapshot(postId, rev);
    if (!snap) return send(res, 404, 'not found', 'text/plain');
    const latest = rev === post.revision ? '' : `<p style="background:#9a5b2e;color:#fff;padding:8px 16px;font-size:13px">これは古い版（版${rev}）です。最新は版${post.revision}です。</p>`;
    let html;
    if (post.kind === 'case') {
      const variant = snap.data.consent?.scope === 'face-hidden' ? 'hidden' : 'clean';
      html = renderCasePreview({ post, snap, images: posts.images(postId), mediaUrl: (id) => mediaUrl(id, variant, snap.data.pins?.[id]?.path) });
    } else {
      const titles = livePosts().cases.filter((c) => snap.draft.relatedWorks?.includes(c.slug)).map((c) => c.title);
      html = renderColumnPreview({ snap, caseTitles: titles });
    }
    return send(res, 200, html.replace('<header class="hd">', `${latest}<header class="hd">`), 'text/html; charset=utf-8');
  }

  // ───────── HTTP: デモ反映の配信
  const demoHandler = (req, res) => {
    const url = new URL(req.url, config.demoBase);
    let p = decodeURIComponent(url.pathname);
    if (p.includes('..')) return send(res, 400, 'bad path', 'text/plain');
    const root = config.distDir;
    if (!existsSync(root)) return send(res, 404, '<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">まだデモ反映はありません。</p>', 'text/html; charset=utf-8');
    // 許可が撤回された事例は、取り下げの反映を待たずにページと画像の配信を止める
    if (withdrawnPath(p)) return send(res, 410, '<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">この事例は掲載を取り下げました。</p>', 'text/html; charset=utf-8');
    let file = path.join(root, p);
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    else if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
    if (!file.startsWith(root) || !existsSync(file)) {
      const nf = path.join(root, '404.html');
      return send(res, 404, existsSync(nf) ? readFileSync(nf) : 'not found', 'text/html; charset=utf-8');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  };

  /** デモ配信: 撤回済みの事例のページ（/works/<slug>）と画像（/_astro/<投稿ID>-r…）か */
  function withdrawnPath(p) {
    const rows = db.prepare(`SELECT p.id, p.slug FROM posts p JOIN consents c ON c.post_id = p.id WHERE p.kind = 'case' AND c.withdrawn_at IS NOT NULL`).all();
    const lower = p.toLowerCase().replace(/\/+$/, '');
    return rows.some((r) => lower === `/works/${r.slug}` || lower.startsWith(`/works/${r.slug}/`) || lower.startsWith(`/_astro/${r.id.toLowerCase()}-`));
  }

  // 起動時: 保存済みで未処理の Webhook イベントと、途中だった反映ジョブを再開
  receiver.resume();
  publisher.recover();

  async function close() {
    await receiver.idle();
    await publisher.idle();
    db.close();
  }

  return { config, db, client, posts, images, ai, publisher, topics, engine, receiver, platform, handler, demoHandler, close, mediaUrl, previewUrl };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml', '.ico': 'image/x-icon',
};

function send(res, status, body, type) {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');

/** 生本文（Buffer）。上限超過は null */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) {
        resolve(null);
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** 2つのサーバーを起動（port 0 ならテスト用に空きポート） */
export async function startServers(over = {}) {
  const app = createApp(over);
  const srv = http.createServer(app.handler);
  const demo = http.createServer(app.demoHandler);
  await new Promise((r) => srv.listen(app.config.port, '127.0.0.1', r));
  await new Promise((r) => demo.listen(app.config.demoPort, '127.0.0.1', r));
  // 空きポートを使った場合は URL を実際のポートに合わせる
  app.config.port = srv.address().port;
  app.config.demoPort = demo.address().port;
  app.config.publicBase = `http://127.0.0.1:${app.config.port}`;
  app.config.demoBase = `http://127.0.0.1:${app.config.demoPort}`;
  return {
    app,
    async stop() {
      await app.close();
      await new Promise((r) => srv.close(r));
      await new Promise((r) => demo.close(r));
    },
  };
}
