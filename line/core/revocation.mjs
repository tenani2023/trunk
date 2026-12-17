/**
 * 許可の撤回（R3-F1 §3）。
 *
 * 世代（epoch）: 撤回のたびに kv.revocation_epoch を1つ進める（撤回の記録と同じトランザクション）。
 *   反映ジョブはビルドを始める前の世代を覚えておき、入れ替えの直前に世代が変わっていたら入れ替えずに
 *   作り直す（撤回前に始まった古いビルドが、撤回済みの事例を復活させない）。入れ替えたら kv.dist_epoch に
 *   「この出力はどの世代まで反映しているか」を記録する。
 *
 * ローカルのデモ配信（demo-dist）は即時に止められる:
 *   - 撤回した事例のページ（/works/<slug>）と画像（/_astro/<投稿ID>-…）は常に 410
 *   - 配信中の出力が撤回より古い（dist_epoch < revocation_epoch）あいだは、ほかのページ（一覧・関連枠・
 *     スタッフ・カテゴリ・sitemap など）も中身を検査し、撤回した事例へのリンク・画像・タイトルを取り除いた
 *     写しを配る。取り除けなかったら、そのページごと 503（更新中）にする。
 *     再ビルドが失敗しても、この状態が続く（古い出力をそのまま配らない）。
 *   - 撤回の直後に、配信中の出力と stage から、その事例のページ・画像ファイルを削除する（scrubServed）。
 * GitHub Pages など静的配信ではこの即時遮断はできない（README「撤回の範囲」）。
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { kvGet, kvSet } from '../db.mjs';

export const EPOCH = 'revocation_epoch';
export const DIST_EPOCH = 'dist_epoch';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 撤回を記録して世代を進める（呼び出し側のトランザクションの中で） */
export function recordWithdrawal(db, postId, at) {
  const r = db.prepare('UPDATE consents SET withdrawn_at = ? WHERE post_id = ? AND withdrawn_at IS NULL').run(at, postId);
  kvSet(db, EPOCH, kvGet(db, EPOCH) + 1);
  return r.changes;
}

export const currentEpoch = (db) => kvGet(db, EPOCH);
export const distEpoch = (db) => kvGet(db, DIST_EPOCH);

/**
 * 撤回済みの事例ごとの「探す文字列」。
 * structural = 投稿に固有の文字列（URL と画像名）。出力の検証・遮断の判定に使う
 * titles = これまでの版のタイトル（HTML エスケープ済み）。古い出力の写しから取り除くのに使う
 */
export function revokedItems(db) {
  const rows = db.prepare(
    `SELECT p.id, p.slug FROM posts p WHERE p.kind = 'case' AND EXISTS (SELECT 1 FROM consents c WHERE c.post_id = p.id AND c.withdrawn_at IS NOT NULL)`,
  ).all();
  return rows.map((r) => {
    const titles = db.prepare('SELECT draft FROM post_revisions WHERE post_id = ?').all(r.id)
      .map((x) => JSON.parse(x.draft)?.title).filter((t) => t && t.length >= 6);
    return {
      postId: r.id,
      slug: r.slug,
      structural: [`/works/${r.slug}`, `/_astro/${r.id.toLowerCase()}-`],
      titles: [...new Set(titles.map(esc))],
    };
  });
}

/** 文字列に撤回した事例の固有の文字列が含まれるか（`/works/<slug>` は後ろが区切り文字のときだけ） */
export function findStructural(text, items) {
  for (const it of items) {
    if (text.includes(it.structural[1])) return it.structural[1];
    const re = new RegExp(`${reEsc(it.structural[0])}(?=["'/?#\\s<]|$)`);
    if (re.test(text)) return it.structural[0];
  }
  return null;
}

/**
 * 古い出力の HTML から、撤回した事例を取り除いた写しを作る。
 * テンプレートの構造に依らない方法だけを使う: 事例へのリンク（<a>…</a> 全体）、画像名を含むタグ
 * （img / source / link / meta）、タイトルの文字列。取り除いたあとに固有の文字列が残っていたら ok: false。
 */
export function sanitizeHtml(html, items) {
  let out = html;
  for (const it of items) {
    const href = reEsc(it.structural[0]);
    out = out.replace(new RegExp(`<a\\b[^>]*href=["'][^"']*${href}(?:/)?(?:[?#][^"']*)?["'][^>]*>[\\s\\S]*?</a>`, 'gi'), '');
    out = out.replace(new RegExp(`<(?:img|source|link|meta)\\b[^>]*${reEsc(it.structural[1])}[^>]*>`, 'gi'), '');
    for (const t of it.titles) out = out.split(t).join('');
  }
  // 中身が空になったカードの入れ物（li / article）を片付ける
  out = out.replace(/<(li|article)\b[^>]*>\s*<\/\1>/gi, '');
  return { html: out, ok: !findStructural(out, items) };
}

/** sitemap.xml などの XML: 該当する <url>…</url> を除く */
export function sanitizeXml(xml, items) {
  const out = xml.replace(/<url>[\s\S]*?<\/url>/g, (u) => (findStructural(u, items) ? '' : u));
  return { html: out, ok: !findStructural(out, items) };
}

/** 撤回の直後: 配信中の出力と stage から、その事例のページと画像ファイルを消す（何度やっても同じ） */
export function scrubServed(config, post) {
  const rm = (p) => rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  const prefix = `${post.id.toLowerCase()}-`;
  for (const dist of [config.distDir]) {
    if (!existsSync(dist)) continue;
    rm(path.join(dist, 'works', post.slug));
    const astro = path.join(dist, '_astro');
    if (existsSync(astro)) for (const f of readdirSync(astro)) if (f.toLowerCase().startsWith(prefix)) rm(path.join(astro, f));
  }
  rm(path.join(config.stageDir, 'content/works', `${post.slug}.md`));
  rm(path.join(config.stageDir, 'assets/works/line', post.slug));
}

/** 出力のテキストファイル（html / xml / json / txt / js / css / webmanifest）をすべて歩く */
export function* walkText(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name);
    if (name.isDirectory()) yield* walkText(p);
    else if (/\.(html|xml|json|txt|js|mjs|css|webmanifest)$/i.test(name.name)) yield p;
  }
}
