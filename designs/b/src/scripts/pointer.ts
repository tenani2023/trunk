/**
 * PC のカーソルと、磁力のあるボタン。
 * カーソルは文脈で変わる：写真・目録の行で「VIEW」、束で「DRAG」、リンクで小さな丸、本文では点。
 */
import { gsap, fine } from './core';

export function initCursor() {
  if (!fine) return;
  const cur = document.querySelector<HTMLElement>('.cur');
  if (!cur) return;
  document.documentElement.classList.add('has-cursor');
  const label = cur.querySelector<HTMLElement>('[data-cur-label]')!;
  const xTo = gsap.quickTo(cur, 'x', { duration: 0.35, ease: 'power3' });
  const yTo = gsap.quickTo(cur, 'y', { duration: 0.35, ease: 'power3' });
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { xTo(e.clientX); yTo(e.clientY); } }, { passive: true });
  const words: Record<string, string> = { view: 'VIEW', drag: 'DRAG', open: 'OPEN', read: 'READ' };
  document.addEventListener('pointerover', (e) => {
    const t = (e.target as Element).closest<HTMLElement>('[data-cursor], a, button');
    if (!t) { delete cur.dataset.state; return; }
    let st = t.dataset.cursor || 'link';
    const custom = t.closest<HTMLElement>('[data-cursor-label]')?.dataset.cursorLabel;
    if (st === 'view' && custom) { label.textContent = custom; } else label.textContent = words[st] ?? '';
    cur.dataset.state = st;
  });
  document.addEventListener('pointerleave', () => { delete cur.dataset.state; });
  addEventListener('pagehide', () => { delete cur.dataset.state; });
}

export function initMagnetic() {
  if (!fine) return;
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const inner = el.querySelector<HTMLElement>('.btn__t') ?? null;
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3' });
    const ixTo = inner ? gsap.quickTo(inner, 'x', { duration: 0.6, ease: 'power3' }) : null;
    const iyTo = inner ? gsap.quickTo(inner, 'y', { duration: 0.6, ease: 'power3' }) : null;
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const mx = e.clientX - (r.left + r.width / 2), my = e.clientY - (r.top + r.height / 2);
      xTo(mx * 0.3); yTo(my * 0.4); ixTo?.(mx * 0.12); iyTo?.(my * 0.14);
    });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, { x: 0, y: 0, duration: 1, ease: 'elastic.out(1, 0.4)', overwrite: true });
      if (inner) gsap.to(inner, { x: 0, y: 0, duration: 1, ease: 'elastic.out(1, 0.4)', overwrite: true });
    });
  });
}
