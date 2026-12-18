/**
 * 事例の目次：髪型の絞り込みと、INDEX（文字）⇄ PLATES（写真）の切り替え。GSAP Flip で組み替わる。
 * URL の ?style=bob で絞り込んだ状態から始まる（トップの STYLE INDEX から来たとき）。
 */
import { Flip } from 'gsap/Flip';
import { gsap, ScrollTrigger, motion, $$ } from './core';

gsap.registerPlugin(Flip);

export function worksIndex() {
  const wi = document.querySelector<HTMLElement>('[data-wi]');
  if (!wi) return;
  const bar = wi.querySelector<HTMLElement>('[data-wi-bar]');
  if (!bar) return;
  bar.hidden = false;
  const items = $$<HTMLElement>('.wi__i', wi);
  const fBtns = $$<HTMLButtonElement>('[data-f]', bar);
  const cBtns = $$<HTMLButtonElement>('[data-c]', bar);
  const state = { f: 'all', c: '' };
  const empty = wi.querySelector<HTMLElement>('[data-wi-empty]');
  const apply = () => {
    fBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === state.f)));
    cBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.c === state.c)));
    items.forEach((it) => it.classList.toggle('is-out', (state.f !== 'all' && it.dataset.style !== state.f) || (!!state.c && !(it.dataset.concerns ?? '').split(' ').includes(state.c))));
    const u = new URL(location.href);
    if (state.f === 'all') u.searchParams.delete('style'); else u.searchParams.set('style', state.f);
    if (!state.c) u.searchParams.delete('concern'); else u.searchParams.set('concern', state.c);
    history.replaceState(history.state, '', u);
    // 相談メモ（端末の中だけ）にも条件を残す
    try { const n = JSON.parse(localStorage.getItem('e-note') || '{}'); n.style = state.f === 'all' ? n.style === 'undecided' ? 'undecided' : undefined : state.f; n.concern = state.c || undefined; localStorage.setItem('e-note', JSON.stringify(n)); } catch {}
    wi.classList.toggle('has-concern', !!state.c);
    wi.classList.toggle('is-filtered', state.f !== 'all' || !!state.c);
    const go = wi.querySelector<HTMLAnchorElement>('[data-wi-go]');
    if (go) { const g = new URL('/reserve', location.href); if (state.f !== 'all') g.searchParams.set('style', state.f); if (state.c) g.searchParams.set('concern', state.c); go.href = g.pathname + g.search; }
    const sum = wi.querySelector<HTMLElement>('[data-wi-sum]');
    if (sum) {
      const n = items.filter((it) => !it.classList.contains('is-out')).length;
      const lab = [fBtns.find((b) => b.dataset.f === state.f && state.f !== 'all')?.querySelector('.ja')?.textContent, cBtns.find((b) => b.dataset.c === state.c)?.childNodes[0]?.textContent].filter(Boolean).join(' × ');
      sum.textContent = `${lab} — ${n}件`;
    }
    const none = items.every((it) => it.classList.contains('is-out'));
    if (empty) empty.hidden = !none;
  };
  const vBtns = $$<HTMLButtonElement>('[data-v]', bar);
  const targets = () => $$('.wi__i, .wi__en, .wi__ph, .wi__t, .wi__no, .wi__m', wi);

  const setFilter = (f: string) => { state.f = f; apply(); };
  const setConcern = (c: string) => { state.c = state.c === c ? '' : c; apply(); };
  const setView = (v: string) => {
    vBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    wi.classList.toggle('wi--plates', v === 'plates');
    try { sessionStorage.setItem('e-view', v); } catch {}
  };

  // 初期状態（動かさない）
  const q = new URL(location.href).searchParams;
  const start = q.get('style'), sc = q.get('concern');
  if (start && fBtns.some((b) => b.dataset.f === start)) state.f = start;
  if (sc && cBtns.some((b) => b.dataset.c === sc)) state.c = sc;
  if (start || sc) apply();
  try { const v = sessionStorage.getItem('e-view'); if (v) setView(v); } catch {}

  const flip = (fn: () => void, opts: Flip.FromToVars = {}) => {
    if (!motion) { fn(); return; }
    const fs = Flip.getState(targets(), { props: 'opacity' });
    fn();
    Flip.from(fs, {
      duration: 1, ease: 'expo.inOut', nested: true, absolute: true, stagger: 0.012, prune: true,
      onEnter: (els) => gsap.fromTo(els, { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.7, delay: 0.3, ease: 'expo.out' }),
      onLeave: (els) => gsap.to(els, { opacity: 0, scale: 0.9, duration: 0.4, ease: 'power2.in' }),
      onComplete: () => ScrollTrigger.refresh(),
      ...opts,
    });
  };
  fBtns.forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-pressed') === 'true') return;
    flip(() => setFilter(b.dataset.f!));
  }));
  cBtns.forEach((b) => b.addEventListener('click', () => flip(() => setConcern(b.dataset.c!))));
  wi.querySelector('[data-wi-clear]')?.addEventListener('click', () => flip(() => { state.f = 'all'; state.c = ''; apply(); }));
  vBtns.forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-pressed') === 'true') return;
    flip(() => setView(b.dataset.v!));
  }));
}
