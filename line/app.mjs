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
import { createReadStream, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { openDb, DEMO_USERS, demoUserId, UNKNOWN_DEMO_USER } from './db.mjs';
import { MockLineClient } from './line-client.mjs';
import { Outbox } from './outbox.mjs';
import { WebhookReceiver, verifySignature } from './webhook.mjs';
import { MockPlatform } from './mock-platform.mjs';
import { Posts } from './core/posts.mjs';
import { ImageStore } from './core/images.mjs';
import { MockAiWriter } from './core/ai.mjs';
import { Publisher } from './core/publish.mjs';
import { TopicPlanner } from './core/topics.mjs';
import { Engine } from './core/engine.mjs';
import { renderCasePreview, renderColumnPreview, token } from './core/preview.mjs';
import { revokedItems, findStructural, sanitizeHtml, sanitizeXml, scrubServed, currentEpoch, distEpoch } from './core/revocation.mjs';
import { FOCUS } from './core/case-images.mjs';
import { ContentServices } from './core/content/index.mjs';

const UI_FILE = fileURLToPath(new URL('./ui/index.html', import.meta.url));

/** @param {Partial<import('./config.mjs').LineConfig>} [over] */
export function createApp(over = {}) {
  const config = loadConfig(over);
  const db = openDb(config.dbPath);
  const client = new MockLineClient(db, config.mockContentDir);
  /** 故障注入で「落ちた」ことにした起動は、以後なにもしない（テスト用。通常は常に false） */
  const life = { dead: false };
  /** テスト用の故障注入点（beforeCommit / afterCommit / beforeSend / afterSend）。通常は空 */
  const hooks = {};
  const outbox = new Outbox({ db, client, life, hooks });
  const posts = new Posts(db);
  const images = new ImageStore(config);
  const ai = new MockAiWriter();
  const publisher = new Publisher({ db, posts, config, life });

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
        cases.push({ slug: p.slug, postId: p.id, staffId: s.data.staffId, date: p.created_at.slice(0, 10), title: s.draft.title, treatments: s.data.treatments, hairstyle: s.data.hairstyle, concerns: s.data.concerns ?? [], request: s.draft.request, judgment: s.draft.judgment, care: s.draft.care, menu: s.data.price?.decision === 'approved' ? s.data.price.menu : [] });
      } else {
        articles.push({ slug: p.slug, postId: p.id, title: s.draft.title, answer: s.draft.answer, topics: s.draft.topics, sections: s.draft.sections, relatedWorks: s.draft.relatedWorks, relatedMenu: s.draft.relatedMenu, authorId: s.draft.authorId, date: s.draft.originalDate ?? p.created_at });
      }
    }
    return { cases, articles };
  };
  // R4-C: 相談メモ・出典台帳・生成数の上限・知見・品質評価（topics より先に作り、互いに参照する）
  /** @type {TopicPlanner} */
  let topics;
  const content = new ContentServices({ db, root: config.root, livePosts, topics: () => topics, config });
  topics = new TopicPlanner({
    root: config.root, fixturesDir: over.fixturesDir ?? path.join(config.root, 'line/fixtures'), livePosts,
    memos: content.memos, registry: content.registry, metricsDir: config.metricsDir,
  });

  /** 確認用の画像URL。file を渡すと、その版に固定したファイル（pins）を指す */
  const mediaUrl = (id, variant = 'clean', file, o = {}) => {
    if (file) {
      const f = path.basename(file);
      return `${config.publicBase}/media/${id}?v=pin&f=${encodeURIComponent(f)}&t=${token(config.mediaSecret, 'media', id, 'pin', f)}`;
    }
    // fx = 切り取りの確認用（サイトの 4:5 の枠に、この位置で収めた見え方）
    const fx = o.focus && Object.values(FOCUS).includes(o.focus) ? o.focus : '';
    return `${config.publicBase}/media/${id}?v=${variant}${fx ? `&fx=${encodeURIComponent(fx)}` : ''}&t=${token(config.mediaSecret, 'media', id, variant, ...(fx ? [fx] : []))}`;
  };
  const previewUrl = (postId, rev) => `${config.publicBase}/preview/${postId}?r=${rev}&t=${token(config.mediaSecret, 'preview', postId, rev)}`;

  const staffFor = (userId) => receiver.staffFor(userId);
  const engine = new Engine({ db, client, outbox, posts, images, ai, publisher, topics, content, config, mediaUrl, previewUrl, staffFor });
  const receiver = new WebhookReceiver({ db, client, engine, config, outbox, life, hooks });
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
    const fx = url.searchParams.get('fx') ?? '';
    const expected = variant === 'pin' ? token(config.mediaSecret, 'media', id, 'pin', f) : token(config.mediaSecret, 'media', id, variant, ...(fx ? [fx] : []));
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
    if (fx && Object.values(FOCUS).includes(fx)) {
      return images.cropPreview(file, fx).then((buf) => {
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' });
        res.end(buf);
      }, () => send(res, 500, 'error', 'text/plain'));
    }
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
      html = renderCasePreview({ post, snap, images: posts.images(postId), isDemo: config.markDemo !== false, mediaUrl: (id) => mediaUrl(id, variant, snap.data.pins?.[id]?.path) });
    } else {
      const titles = livePosts().cases.filter((c) => snap.draft.relatedWorks?.includes(c.slug)).map((c) => c.title);
      html = renderColumnPreview({ snap, caseTitles: titles });
    }
    return send(res, 200, html.replace('<header class="hd">', `${latest}<header class="hd">`), 'text/html; charset=utf-8');
  }

  // ───────── HTTP: デモ反映の配信
  // 許可の撤回（core/revocation.mjs）:
  //  - 撤回した事例のページ（/works/<slug>）と画像（/_astro/<投稿ID>-…）は常に 410
  //  - 配信中の出力が撤回より古いあいだ（再ビルドの待ち・失敗）は、ほかのページも中身を検査して
  //    撤回した事例のリンク・画像・タイトルを除いた写しを配る。除けなければ 503（更新中）
  const STALE_BLOCK = '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><p style="font-family:sans-serif;padding:24px">このページは更新中です。しばらくしてからもう一度開いてください。</p>';
  const demoHandler = (req, res) => {
    const url = new URL(req.url, config.demoBase);
    let p;
    try {
      p = decodeURIComponent(url.pathname);
    } catch {
      return send(res, 400, 'bad path', 'text/plain');
    }
    if (p.includes('..')) return send(res, 400, 'bad path', 'text/plain');
    const root = config.distDir;
    if (!existsSync(root)) return send(res, 404, '<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:24px">まだデモ反映はありません。</p>', 'text/html; charset=utf-8');
    const items = revokedItems(db);
    // 許可が撤回された事例は、取り下げの反映を待たずにページと画像の配信を止める
    if (withdrawnPath(p, items)) return send(res, 410, '<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>掲載を取り下げました — TRUNK（デモ）</title><body style="margin:0;background:#f4f2ed;color:#20241d;font-family:sans-serif;line-height:1.9"><main style="max-width:32em;padding:72px 24px"><p style="font-size:.75rem;letter-spacing:.12em;color:#5d6157">410 — DEMO</p><h1 style="font-size:1.25rem;font-weight:500;margin:.4em 0 .8em">この事例は掲載を取り下げました。</h1><p style="font-size:.9375rem">お客様のご希望により、ページと写真の配信を止めています。</p><p style="margin-top:2em"><a href="/works" style="color:inherit">施術事例の一覧へ</a></p></main></body></html>', 'text/html; charset=utf-8', { 'cache-control': 'no-store' });
    let file = path.join(root, p);
    if (existsSync(file) && statSync(file).isDirectory()) file = path.join(file, 'index.html');
    else if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
    if (!file.startsWith(root) || !existsSync(file)) {
      const nf = path.join(root, '404.html');
      return send(res, 404, existsSync(nf) ? readFileSync(nf) : 'not found', 'text/html; charset=utf-8');
    }
    const type = MIME[path.extname(file)] ?? 'application/octet-stream';
    // 配信中の出力が撤回より古い: 文字のファイルは中身を検査して、撤回した事例を除いた写しを配る
    if (items.length && distEpoch(db) < currentEpoch(db) && /\.(html|xml|json|txt|js|css|webmanifest)$/i.test(file)) {
      const raw = readFileSync(file, 'utf8');
      const hasTitle = items.some((it) => it.titles.some((t) => raw.includes(t)));
      if (findStructural(raw, items) || hasTitle) {
        const r = file.endsWith('.html') ? sanitizeHtml(raw, items) : file.endsWith('.xml') ? sanitizeXml(raw, items) : { ok: false };
        const h = { 'cache-control': 'no-store', 'x-trunk-guard': r.ok ? 'sanitized' : 'blocked' };
        if (!r.ok) return send(res, 503, STALE_BLOCK, 'text/html; charset=utf-8', { ...h, 'retry-after': '60' });
        return send(res, 200, r.html, type, h);
      }
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
    createReadStream(file).pipe(res);
  };

  /** デモ配信: 撤回済みの事例のページ（/works/<slug>）と画像（/_astro/<投稿ID>-…）か */
  function withdrawnPath(p, items) {
    const lower = p.toLowerCase().replace(/\/+$/, '');
    return items.some((r) => lower === `/works/${r.slug}` || lower.startsWith(`/works/${r.slug}/`) || lower.startsWith(r.structural[1]));
  }

  // 起動時: 保存済みで未処理の Webhook イベントと、途中だった反映ジョブを再開
  // 撤回済みの事例: 配信中の出力・stage からページと画像を消し直す（前回の停止で途中だった場合に備える。何度やっても同じ）
  for (const it of revokedItems(db)) {
    try {
      scrubServed(config, { id: it.postId, slug: it.slug });
    } catch (e) {
      console.error('[revocation] scrub failed', e);
    }
    const p = posts.get(it.postId);
    if (p?.status === 'withdrawn') images.purge(p.id);
  }
  // 投稿が消えたのに残っている原本・派生画像（削除の直後に落ちた場合など）を消す
  for (const dir of [config.uploadsDir, config.derivedDir]) {
    for (const name of readdirSync(dir)) {
      if (!/^P[0-9a-f]{10}$/.test(name)) continue;
      if (!posts.get(name)) rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  }
  receiver.resume();
  publisher.recover();

  /**
   * 停止（R4 作業環境の安全）: 新しいビルドを始めず、このアプリが起動したビルドの子プロセスだけを PID で止め、
   * 処理中のイベントと反映の列が落ち着くのを待ってから DB を閉じる。待つ時間には上限がある（ハングさせない）。
   */
  async function close({ timeoutMs = 60_000 } = {}) {
    publisher.abort();
    let timer;
    const settled = Promise.all([receiver.idle(), publisher.idle()]);
    const timedOut = await Promise.race([settled.then(() => false), new Promise((r) => { timer = setTimeout(() => r(true), timeoutMs); })]);
    clearTimeout(timer);
    if (timedOut) console.warn(`[line] 停止の待ち時間（${timeoutMs}ms）を超えました。DB を閉じます`);
    db.close();
  }

  return { config, db, client, outbox, life, hooks, posts, images, ai, publisher, topics, content, engine, receiver, platform, handler, demoHandler, close, mediaUrl, previewUrl };
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml', '.ico': 'image/x-icon',
};

function send(res, status, body, type, headers = {}) {
  res.writeHead(status, { 'content-type': type, ...headers });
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
  // 使用中のポートは奪わない（他のプロジェクトのプロセスを止めない）。次の空きポートへ移る。
  const listen = (server, port, label) => new Promise((resolve, reject) => {
    let p = port;
    const tryListen = () => {
      server.once('error', (e) => {
        if (e.code === 'EADDRINUSE' && p !== 0 && p < port + 50) { console.warn(`[line] ${label} ポート ${p} は使用中のため ${p + 1} を試します`); p += 1; tryListen(); }
        else reject(e);
      });
      server.listen(p, '127.0.0.1', () => resolve());
    };
    tryListen();
  });
  await listen(srv, app.config.port, '投稿');
  await listen(demo, app.config.demoPort, 'デモ反映');
  // 空きポートを使った場合は URL を実際のポートに合わせる
  app.config.port = srv.address().port;
  app.config.demoPort = demo.address().port;
  app.config.publicBase = `http://127.0.0.1:${app.config.port}`;
  app.config.demoBase = `http://127.0.0.1:${app.config.demoPort}`;
  return {
    app,
    /** 停止: アプリ（ビルドの子プロセスを含む）を止め、待ち受けと残っている接続を閉じる */
    async stop() {
      await app.close();
      for (const server of [srv, demo]) {
        server.closeAllConnections?.();
        await new Promise((r) => server.close(() => r(undefined)));
      }
    },
  };
}
