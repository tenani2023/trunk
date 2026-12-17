/**
 * sitemap.xml。公開対象のページだけを載せる。
 *  - デモ中・site 未設定のときは空の urlset（検索エンジン向けの URL を出さない）
 *  - デモ事例（isDemo）・下書き・旧URLの転送ページは載せない
 *  - 施術カテゴリは掲載がある施術だけ（薄いページを載せない）
 */
import type { APIRoute } from 'astro';
import { isDemo } from '@/data/site';
import { staff } from '@/data/staff';
import { treatments, treatmentPath, workPath, journalPath } from '@/data/works';
import { getWorks, getJournal, isoDate } from '@/lib/works';

export const GET: APIRoute = async ({ site }) => {
  const urls: { loc: string; lastmod?: string }[] = [];
  if (!isDemo && site) {
    const works = (await getWorks()).filter((w) => !w.data.isDemo);
    const articles = (await getJournal()).filter((a) => !a.data.isDemo);
    const add = (p: string, d?: Date) => urls.push({ loc: new URL(p, site).href, lastmod: d ? isoDate(d) : undefined });
    ['/', '/works', '/styles', '/staff', '/menu', '/salon', '/reserve', '/journal'].forEach((p) => add(p));
    staff.filter((s) => !s.isDemo).forEach((s) => add(`/staff/${s.id}`));
    treatments.filter((t) => works.some((w) => w.data.treatments.includes(t.id))).forEach((t) => add(treatmentPath(t.id)));
    works.forEach((w) => add(workPath(w.id), w.data.updated ?? w.data.date));
    articles.forEach((a) => add(journalPath(a.id), a.data.updated ?? a.data.date));
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
