/**
 * robots.txt。デモ中（isDemo）は全ページのクロールを拒否する（noindex とあわせて二重に守る）。
 * 公開時（productionBlockers が空 かつ astro.config の site 設定済み）だけ許可し、sitemap を示す。
 */
import type { APIRoute } from 'astro';
import { isDemo } from '@/data/site';

export const GET: APIRoute = ({ site }) => {
  const body = isDemo || !site
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\n\nSitemap: ${new URL('/sitemap.xml', site).href}\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
