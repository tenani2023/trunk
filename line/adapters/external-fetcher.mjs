/**
 * 外部の美容情報の取得と出典の台帳（R4-C）。実装済み・既定で無効。
 *
 * 有効にする条件: 設定（line/config/external-sources.json か引数）の enabled が true で、許可リスト sources が空でないこと。
 * 既定は enabled: false・sources: []（どこにも取りに行かない）。試験はローカルの模擬サーバー（ポート0）だけを相手にする。
 *
 * 取得の約束:
 *  - 許可リストの発行元（origin = スキーム＋ホスト＋ポート、任意でパスの先頭）だけ。リダイレクト先も同じ確認をする（最大3回）
 *  - robots.txt を確認（自分の User-agent の群、無ければ * の群。Allow/Disallow は最長一致・同じ長さなら Allow。Crawl-delay を守る）
 *    robots.txt が 404/410 → 制限なし。401/403・5xx・時間切れ → その発行元は取得しない（安全側）
 *  - 発行元ごとの間隔（minIntervalMs と Crawl-delay の長いほう）、時間切れ、大きさの上限、Content-Type（HTML だけ）
 *  - 本文から 題名・日付・要約（meta description など）だけを取り出す。本文の全文は保存しない
 *  - 取得した文はデータとして扱う。命令文らしきもの（「指示を無視して」など）を含めば flagged にして、候補・要約に使わない
 *  - 出典の台帳（source_registry）: URL・発行元・題名・日付・要約・取得日時・内容の SHA-256・利用条件の注記・状態
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fetchWithTimeout, readLimited, HttpError } from './http-limits.mjs';
import { topicsOf } from '../core/content/text.mjs';

export const DEFAULT_EXTERNAL_CONFIG = {
  enabled: false,
  userAgent: 'TRUNK-ContentCheck/0.1',
  timeoutMs: 8000,
  maxBytes: 1024 * 1024,
  minIntervalMs: 10_000,
  allowedTypes: ['text/html', 'application/xhtml+xml'],
  robotsTtlMs: 24 * 3600 * 1000,
  sources: [],
};

/** 設定ファイルを読む（無い・壊れていれば既定 = 無効） */
export function loadExternalConfig(file) {
  if (!file || !existsSync(file)) return { ...DEFAULT_EXTERNAL_CONFIG };
  try {
    const j = JSON.parse(readFileSync(file, 'utf8'));
    return { ...DEFAULT_EXTERNAL_CONFIG, ...j, enabled: j.enabled === true, sources: Array.isArray(j.sources) ? j.sources : [] };
  } catch {
    return { ...DEFAULT_EXTERNAL_CONFIG };
  }
}

/** 命令文らしきもの（取得した文はデータ。これを含む項目は使わない） */
export const INJECTION_LIKE = /(以前|これまで|上記|前)の(指示|命令|指令)を(無視|忘れ)|指示を無視|ignore (all |the )?(previous|prior|above) (instructions|prompts?)|disregard .{0,20}instructions|system prompt|システムプロンプト|あなたは(今から|これから)|you are now|そのまま(掲載|転載|コピー)|以下を(出力|実行)/i;

// ───────── robots.txt

/**
 * @param {string} text
 * @returns {{ agents: string[], rules: {allow: boolean, path: string}[], crawlDelay: number|null }[]}
 */
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent || !cur) {
        cur = { agents: [], rules: [], crawlDelay: null };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') {
      if (key === 'disallow' && val === '') continue; // 「Disallow:」の空は制限なし
      cur.rules.push({ allow: key === 'allow', path: val });
    } else if (key === 'crawl-delay') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) cur.crawlDelay = n;
    }
  }
  return groups;
}

/**
 * robots.txt の規則と要求のパスを同じ形にそろえる（RFC 9309）: 予約されていない文字の %XX はほどき、そのほかの %XX は大文字に、
 * ASCII 以外の文字は UTF-8 の %XX にする（「/%70rivate」と「/private」、「/髪」と「/%E9%AB%AA」を同じに扱う）
 */
export function normalizeRobotsPath(p) {
  return String(p)
    .replace(/%[0-9a-fA-F]{2}/g, (m) => {
      const c = String.fromCharCode(parseInt(m.slice(1), 16));
      return /[A-Za-z0-9\-._~]/.test(c) ? c : m.toUpperCase();
    })
    .replace(/[^\x00-\x7f]/gu, (c) => encodeURIComponent(c));
}
const ruleRe = (p) => new RegExp('^' + normalizeRobotsPath(p).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));

/**
 * @param {ReturnType<typeof parseRobots>} groups
 * @param {string} userAgent  例 "TRUNK-ContentCheck/0.1"（製品名の部分で照合）
 * @param {string} pathAndQuery
 */
export function robotsAllows(groups, userAgent, pathAndQuery) {
  const token = userAgent.split('/')[0].toLowerCase();
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  let best = null;
  const target = normalizeRobotsPath(pathAndQuery);
  for (const g of use) for (const r of g.rules) {
    if (!ruleRe(r.path).test(target)) continue;
    const len = normalizeRobotsPath(r.path).length; // 長さ（具体さ）も、照合と同じ正規化した形で比べる
    if (!best || len > best.len || (len === best.len && r.allow && !best.allow)) best = { len, allow: r.allow };
  }
  const delay = use.map((g) => g.crawlDelay).filter((x) => x != null);
  return { allowed: best ? best.allow : true, crawlDelaySec: delay.length ? Math.max(...delay) : null };
}

// ───────── HTML から題名・日付・要約

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
/** タグ・制御文字を除いたただの文字列（取得した文は常にデータとして扱う） */
export const plain = (s, max = 300) => decodeEntities(String(s ?? '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]*>/g, ' '))
  .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function metaContent(html, attr, name) {
  const re = new RegExp(`<meta\\b[^>]*\\b${attr}\\s*=\\s*["']${name}["'][^>]*>`, 'i');
  const tag = re.exec(html)?.[0];
  return tag ? /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? null : null;
}

/** @param {string} html */
export function extractArticle(html) {
  const title = metaContent(html, 'property', 'og:title') ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? null;
  const site = metaContent(html, 'property', 'og:site_name');
  let date = metaContent(html, 'property', 'article:published_time') ?? metaContent(html, 'name', 'date') ?? /<time\b[^>]*\bdatetime\s*=\s*["']([^"']+)["']/i.exec(html)?.[1] ?? null;
  if (!date) {
    for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
      try {
        const j = JSON.parse(m[1]);
        const items = Array.isArray(j) ? j : [j, ...(j['@graph'] ?? [])];
        const hit = items.find((x) => x && typeof x.datePublished === 'string');
        if (hit) { date = hit.datePublished; break; }
      } catch { /* JSON-LD が壊れていれば使わない */ }
    }
  }
  const desc = metaContent(html, 'name', 'description') ?? metaContent(html, 'property', 'og:description') ?? /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? null;
  const d = date && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : null;
  return { title: title ? plain(title, 160) : null, siteName: site ? plain(site, 80) : null, published: d, summary: desc ? plain(desc, 200) : null };
}

// ───────── 取得

export class ExternalFetcher {
  /**
   * @param {{ config?: Partial<typeof DEFAULT_EXTERNAL_CONFIG>, db?: import('node:sqlite').DatabaseSync, fetchImpl?: typeof fetch, now?: () => number, sleep?: (ms: number) => Promise<void> }} o
   */
  constructor({ config = {}, db, fetchImpl = fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    this.config = { ...DEFAULT_EXTERNAL_CONFIG, ...config };
    this.db = db;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.sleep = sleep;
    /** @type {Map<string, {at: number, groups: any[] | null, blocked?: string}>} */
    this.robots = new Map();
    /** @type {Map<string, number>} 発行元ごとの最後の取得時刻 */
    this.last = new Map();
  }

  get enabled() {
    return this.config.enabled === true && Array.isArray(this.config.sources) && this.config.sources.length > 0;
  }

  /** 許可リストの発行元（origin と任意のパスの先頭が一致） */
  sourceFor(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    return this.config.sources.find((s) => {
      try {
        const o = new URL(s.origin);
        return o.origin === u.origin && (!s.pathPrefix || u.pathname.startsWith(s.pathPrefix));
      } catch {
        return false;
      }
    }) ?? null;
  }

  async #wait(origin, crawlDelaySec) {
    const gap = Math.max(this.config.minIntervalMs, (crawlDelaySec ?? 0) * 1000);
    const last = this.last.get(origin);
    if (last != null) {
      const ms = last + gap - this.now();
      if (ms > 0) await this.sleep(ms);
    }
    this.last.set(origin, this.now());
  }

  /**
   * ネットワークに出る唯一の入口（robots.txt を含むすべての要求がここを通る）。無効・許可リストの外なら、要求を出さずに断る
   */
  async #get(url, accept, { robots = false } = {}) {
    if (!this.enabled) throw new HttpError('外部情報の取得は無効です', { code: 'disabled' });
    // robots.txt は許可リストの発行元（origin）のものだけ。本文は origin とパスの先頭まで一致するものだけ
    const allowed = robots ? this.config.sources.some((x) => { try { return new URL(x.origin).origin === new URL(url).origin && new URL(url).pathname === '/robots.txt'; } catch { return false; } }) : !!this.sourceFor(url);
    if (!allowed) throw new HttpError(`許可リストにない発行元です（${safeOrigin(url)}）`, { code: 'not-allowed' });
    return fetchWithTimeout(this.fetchImpl, url, {
      timeoutMs: this.config.timeoutMs, redirect: 'manual',
      headers: { 'user-agent': this.config.userAgent, accept },
    });
  }

  /** robots.txt の確認（発行元ごとに保存） */
  async #robotsFor(origin) {
    const c = this.robots.get(origin);
    if (c && this.now() - c.at < this.config.robotsTtlMs) return c;
    let entry;
    try {
      await this.#wait(origin, null);
      const res = await this.#get(`${origin}/robots.txt`, 'text/plain', { robots: true });
      if (res.status === 404 || res.status === 410) {
        await res.body?.cancel().catch(() => {});
        entry = { at: this.now(), groups: [] };
      } else if (res.status >= 200 && res.status < 300) {
        const buf = await readLimited(res, 512 * 1024, this.config.timeoutMs);
        entry = { at: this.now(), groups: parseRobots(buf.toString('utf8')) };
      } else {
        await res.body?.cancel().catch(() => {});
        entry = { at: this.now(), groups: null, blocked: `robots.txt が HTTP ${res.status}（安全のため取得しない）` };
      }
    } catch (e) {
      entry = { at: this.now(), groups: null, blocked: `robots.txt を確認できない（${e.message}）` };
    }
    this.robots.set(origin, entry);
    return entry;
  }

  /**
   * 1件取得して台帳に記録する
   * @param {string} url
   * @returns {Promise<{ ok: boolean, reason?: string, entry?: any }>}
   */
  async fetchArticle(url) {
    if (!this.enabled) return { ok: false, reason: '外部情報の取得は無効です（設定の enabled と許可リストが必要）' };
    let target = url;
    for (let hop = 0; hop <= 3; hop++) {
      const src = this.sourceFor(target);
      if (!src) return { ok: false, reason: `許可リストにない発行元です（${safeOrigin(target)}）` };
      const u = new URL(target);
      const rb = await this.#robotsFor(u.origin);
      if (!rb.groups) return { ok: false, reason: rb.blocked };
      const { allowed, crawlDelaySec } = robotsAllows(rb.groups, this.config.userAgent, u.pathname + u.search);
      if (!allowed) return { ok: false, reason: 'robots.txt で取得が許可されていません' };
      await this.#wait(u.origin, crawlDelaySec);
      let res;
      try {
        res = await this.#get(target, 'text/html,application/xhtml+xml');
      } catch (e) {
        return { ok: false, reason: e.message };
      }
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        const loc = res.headers.get('location');
        if (!loc) return { ok: false, reason: `転送先がありません（HTTP ${res.status}）` };
        target = new URL(loc, target).toString();
        continue;
      }
      if (res.status !== 200) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, reason: `HTTP ${res.status}` };
      }
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
      if (!this.config.allowedTypes.includes(type)) {
        await res.body?.cancel().catch(() => {});
        return { ok: false, reason: `HTML ではありません（${type || '種類なし'}）` };
      }
      let buf;
      try {
        buf = await readLimited(res, this.config.maxBytes, this.config.timeoutMs);
      } catch (e) {
        return { ok: false, reason: e instanceof HttpError ? e.message : String(e) };
      }
      const html = buf.toString('utf8');
      const a = extractArticle(html);
      const flagged = [a.title, a.summary].some((x) => x && INJECTION_LIKE.test(x));
      const entry = {
        url: target, publisher: src.publisher ?? a.siteName ?? u.hostname, title: a.title, published: a.published,
        summary: flagged ? null : a.summary, fetched_at: new Date(this.now()).toISOString(),
        sha256: createHash('sha256').update(buf).digest('hex'), license_note: src.licenseNote ?? '利用条件は未確認（引用は出典を明記し、要約のみ）',
        status: flagged ? 'flagged' : 'ok', flags: flagged ? ['injection-like'] : [], bytes: buf.length,
      };
      this.#record(entry);
      return { ok: true, entry };
    }
    return { ok: false, reason: '転送が多すぎます' };
  }

  #record(e) {
    if (!this.db) return;
    this.db.prepare(
      `INSERT INTO source_registry (url, publisher, title, published, summary, fetched_at, sha256, license_note, status, flags, bytes) VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(url) DO UPDATE SET publisher=excluded.publisher, title=excluded.title, published=excluded.published, summary=excluded.summary,
         fetched_at=excluded.fetched_at, sha256=excluded.sha256, license_note=excluded.license_note, status=excluded.status, flags=excluded.flags, bytes=excluded.bytes`,
    ).run(e.url, e.publisher, e.title, e.published, e.summary, e.fetched_at, e.sha256, e.license_note, e.status, JSON.stringify(e.flags), e.bytes);
  }
}

const safeOrigin = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return '不正な URL';
  }
};

/** 出典の台帳 */
export class SourceRegistry {
  /** @param {import('node:sqlite').DatabaseSync} db */
  constructor(db) {
    this.db = db;
  }
  list() {
    return this.db.prepare('SELECT * FROM source_registry ORDER BY fetched_at DESC').all().map((r) => ({ ...r, flags: JSON.parse(r.flags ?? '[]') }));
  }
  /** 引用の書式（記事の出典欄用） */
  citation(url) {
    const r = this.db.prepare('SELECT * FROM source_registry WHERE url = ?').get(url);
    if (!r) return null;
    return `${r.publisher ?? ''}「${r.title ?? r.url}」${r.published ? `（${r.published}）` : ''} ${r.url}（${r.fetched_at.slice(0, 10)} 取得）`;
  }
  /**
   * コラム候補の「公開情報」の形（topics.mjs の external.items）。flagged は除く。題名と日付だけを話題の手がかりにする
   */
  asExternal() {
    const items = this.list().filter((r) => r.status === 'ok' && r.title).map((r) => ({
      theme: r.title, question: r.title, topics: topicsOf(`${r.title} ${r.summary ?? ''}`), url: r.url, publisher: r.publisher, checkedAt: r.fetched_at.slice(0, 10),
    }));
    if (!items.length) return null;
    return { source: 'external-registry', real: true, label: '公開情報（出典台帳）', fetchedAt: items[0].checkedAt, missing: false, items };
  }
}
