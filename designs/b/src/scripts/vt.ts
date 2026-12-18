/**
 * ページ遷移（View Transitions・ページをまたぐ）。
 * 全体：次のページが紙のように下から重なり、前のページは奥へ沈む（戻るときは逆に、上の紙が下りて奥の紙が上がる）。
 * 共有要素：遷移の瞬間に見えている「その写真」（浮かんでいた写真・舞台の額・表紙の紙焼き・束の肖像・次の髪型の額）に
 * だけ名前（photo）を付け、行き先の主写真へ変形させる。両側に名前がそろうときだけ付ける。
 */
import { isSP } from './core';

const KEY = 'b-vt';
const norm = (p: string) => p.replace(/\/index\.html$/, '').replace(/\/$/, '') || '/';
const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden';
};
const isDetail = (p: string) => /^\/(works|staff)\/[^/]+$/.test(p);

function sourceFor(path: string): HTMLElement | null {
  const cands = Array.from(document.querySelectorAll<HTMLElement>('[data-vt-for], [data-vt-href]'));
  for (const el of cands) {
    const v = norm(el.dataset.vtFor ?? el.dataset.vtHref ?? '');
    if (v === path && visible(el)) return el;
  }
  return null;
}

export function initVT() {
  addEventListener('pageswap', (e: Event) => {
    const ev = e as Event & { viewTransition?: ViewTransition; activation?: { entry?: { url: string } } };
    if (!ev.viewTransition || !ev.activation?.entry) return;
    const to = norm(new URL(ev.activation.entry.url).pathname);
    const here = norm(location.pathname);
    let el: HTMLElement | null = null;
    if (isDetail(to)) el = sourceFor(to);
    else if (isDetail(here)) {
      // 詳細→一覧：一覧の側に受け手があるときだけ（SP の舞台、束・肖像）
      const hero = document.querySelector<HTMLElement>('[data-vt-hero]');
      const staffBack = here.startsWith('/staff/') && (to === '/staff' || to === '/');
      const workBack = here.startsWith('/works/') && isSP() && (to === '/works' || to === '/');
      if (hero && visible(hero) && (staffBack || workBack)) el = hero;
    }
    try {
      if (el) { el.style.viewTransitionName = 'photo'; sessionStorage.setItem(KEY, JSON.stringify({ to, from: here })); }
      else sessionStorage.removeItem(KEY);
    } catch {}
  });

  addEventListener('pagereveal', (e: Event) => {
    const ev = e as Event & { viewTransition?: ViewTransition };
    if (!ev.viewTransition) return;
    const nav = (window as unknown as { navigation?: { activation?: { navigationType?: string } } }).navigation;
    if (nav?.activation?.navigationType === 'traverse') ev.viewTransition.types?.add('back');
    // 調べものの場所（料金・予約）へは、紙を短く速く重ねる（見せ場との強弱）
    if (/^\/(menu|reserve)/.test(location.pathname)) ev.viewTransition.types?.add('quick');
    let info: { to: string; from: string } | null = null;
    try { info = JSON.parse(sessionStorage.getItem(KEY) || 'null'); sessionStorage.removeItem(KEY); } catch {}
    const here = norm(location.pathname);
    if (!info || info.to !== here) return;
    let el: HTMLElement | null = document.querySelector<HTMLElement>('[data-vt-hero]');
    if (!el) {
      // 一覧へ戻った：その写真の受け手を用意する
      const stage = document.querySelector<HTMLElement>('[data-il-stage]');
      const row = document.querySelector<HTMLAnchorElement>(`.il__row[href="${info.from}"], .il__row[href="${info.from}/"]`);
      if (stage && row && isSP()) {
        stage.querySelector<HTMLImageElement>('[data-il-a]')!.src = row.dataset.tex!;
        el = stage.querySelector<HTMLElement>('.il__frame');
      } else el = sourceFor(info.from);
    }
    if (!el) return;
    el.style.viewTransitionName = 'photo';
    ev.viewTransition.finished.finally(() => { el!.style.viewTransitionName = ''; });
  });

  // bfcache から戻ったとき、残った名前を消す
  addEventListener('pageshow', () => {
    document.querySelectorAll<HTMLElement>('[style*="view-transition-name: photo"]').forEach((el) => (el.style.viewTransitionName = ''));
  });
}
