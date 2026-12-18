/**
 * 目次：紙が下からせり上がって画面を覆う。開いている間は背景を操作できない（inert）、Esc・閉じるで戻る。
 * PC は項目に触れると、右の額の写真が下から差し替わる。JS が無いときは #menu の :target で開く。
 */
import { lenis } from './core';

export function initMenu() {
  const mn = document.querySelector<HTMLElement>('[data-menu]');
  const openers = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-menu-open]'));
  if (!mn) return;
  mn.classList.add('is-js');
  const others = () => Array.from(document.body.children).filter((c) => c !== mn && c.tagName !== 'SCRIPT') as HTMLElement[];
  let last: HTMLElement | null = null;
  const open = () => {
    last = document.activeElement as HTMLElement;
    mn.classList.add('is-open');
    others().forEach((o) => (o.inert = true));
    openers.forEach((o) => o.setAttribute('aria-expanded', 'true'));
    lenis?.stop();
    setTimeout(() => mn.querySelector<HTMLElement>('[data-menu-close]')?.focus(), 60);
    show(Number(mn.querySelector<HTMLElement>('[aria-current="page"]')?.dataset.menuItem ?? 0));
  };
  const close = () => {
    mn.classList.remove('is-open');
    others().forEach((o) => (o.inert = false));
    openers.forEach((o) => o.setAttribute('aria-expanded', 'false'));
    lenis?.start();
    last?.focus?.();
  };
  openers.forEach((o) => o.addEventListener('click', (e) => { e.preventDefault(); open(); }));
  mn.querySelector('[data-menu-close]')?.addEventListener('click', (e) => { e.preventDefault(); close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && mn.classList.contains('is-open')) close(); });
  if (location.hash === '#menu') { history.replaceState(null, '', location.pathname + location.search); }

  const pics = Array.from(mn.querySelectorAll<HTMLElement>('[data-menu-pic]'));
  let cur = -1;
  const show = (i: number) => {
    if (i === cur) return;
    pics.forEach((p, k) => { p.classList.toggle('was-on', k === cur); p.classList.toggle('is-on', k === i); });
    const img = pics[i]?.querySelector('img');
    if (img) img.loading = 'eager';
    cur = i;
  };
  mn.querySelectorAll<HTMLElement>('[data-menu-item]').forEach((a) => {
    a.addEventListener('pointerenter', () => show(Number(a.dataset.menuItem)));
    a.addEventListener('focus', () => show(Number(a.dataset.menuItem)));
  });
  // 遷移の前に、目次を閉じた状態に（戻ったときに開いたままにならない）
  addEventListener('pageshow', () => { if (mn.classList.contains('is-open')) close(); });
}
