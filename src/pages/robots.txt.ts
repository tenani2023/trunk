/**
 * robots.txt
 *
 * R3-F1: 「閲覧の制限」と「検索に出さない」を分けて扱う。
 * - 検索に出さない … 全ページの <meta name="robots" content="noindex">。検索エンジンは、ページを取得できた
 *   ときにだけ noindex を読める。robots.txt でクロールを拒否すると noindex が読まれず、外部リンクがあれば
 *   URL だけが検索結果に出ることがある（Google 検索セントラル「noindex を使用してインデックス登録をブロックする」）。
 *   そのためデモ中も Disallow はしない。sitemap は示さない（デモ中は 0 件）。
 * - 閲覧の制限 … robots.txt や noindex では閲覧を止められない。GitHub Pages には認証が無いので、
 *   公開デモが必要になったら、別途「認証つきの配信先」か「公開しない」を判断する（docs/SEARCH_AND_ACCESS.md）。
 * - 画像・PDF など HTML 以外は meta で noindex にできない（X-Robots-Tag ヘッダーが必要。GitHub Pages では設定不可）。
 */
import type { APIRoute } from 'astro';
import { isDemo } from '@/data/site';

export const GET: APIRoute = ({ site }) => {
  const body = isDemo || !site
    ? '# DEMO: all pages carry <meta name="robots" content="noindex">. Crawling is allowed so that the noindex can be read.\nUser-agent: *\nAllow: /\n'
    : `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
