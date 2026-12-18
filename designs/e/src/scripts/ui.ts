/**
 * カーソル（PC：文脈で VIEW / DRAG / READ）・磁力のあるボタン・メニュー・ドラッグの帯・ページ遷移の幕（View Transitions が無いブラウザ用）。
 */
import { gsap, motion, fine, lenis, $, $$, lerp, root } from './core';

export function cursor() {
  if (!fine || !motion) return;
  const cur = $('.cur')!;
  const lbl = cur.querySelector<HTMLElement>('.cur__lbl')!;
  root.classList.add('has-cursor');
  const p = { x: -100, y: -100, tx: -100, ty: -100 };
  addEventListener('pointermove', (e) => { p.tx = e.clientX; p.ty = e.clientY; }, { passive: true });
  gsap.ticker.add(() => { p.x = lerp(p.x, p.tx, 0.22); p.y = lerp(p.y, p.ty, 0.22); cur.style.transform = `translate3d(${p.x}px,${p.y}px,0)`; });
  const words: Record<string, string> = { view: 'VIEW', drag: 'DRAG', read: 'READ' };
  document.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-cursor], a, button');
    const k = t?.dataset.cursor ?? (t ? 'go' : '');
    const w = words[k];
    cur.classList.toggle('is-lbl', !!w);
    cur.classList.toggle('is-go', k === 'go');
    if (w) lbl.textContent = w;
  });
  addEventListener('pointerdown', () => cur.classList.add('is-down'));
  addEventListener('pointerup', () => cur.classList.remove('is-down'));
  document.addEventListener('pointerleave', () => { p.tx = -100; p.ty = -100; });
}

export function magnetic() {
  if (!fine || !motion) return;
  for (const el of $$('[data-magnetic]')) {
    const inner = el.firstElementChild as HTMLElement | null;
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3.out' }), yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3.out' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      xTo(dx * 0.35); yTo(dy * 0.45);
      if (inner) gsap.to(inner, { x: dx * 0.15, y: dy * 0.15, duration: 0.6, ease: 'power3.out' });
    });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, { x: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.35)' });
      if (inner) gsap.to(inner, { x: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.35)' });
    });
  }
}

export function menu() {
  const open = $<HTMLAnchorElement>('[data-r5="menu-open"]');
  const dlg = $('#menu');
  if (!open || !dlg) return;
  const close = dlg.querySelector<HTMLButtonElement>('[data-r5="menu-close"]')!;
  const strips = $$('.menu__strips i', dlg);
  const words = $$('.menu__en, .menu__n, .menu__ja', dlg);
  let tl: gsap.core.Timeline | null = null;
  const show = () => {
    dlg.hidden = false;
    open.setAttribute('aria-expanded', 'true');
    lenis?.stop();
    document.body.style.overflow = 'hidden';
    tl?.kill();
    if (motion) {
      tl = gsap.timeline();
      tl.fromTo(strips, { scaleY: 0, transformOrigin: '50% 0%' }, { scaleY: 1, duration: 0.6, ease: 'expo.inOut', stagger: 0.035 })
        .fromTo(words, { yPercent: 150 }, { yPercent: 0, duration: 0.9, ease: 'expo.out', stagger: 0.03 }, 0.3)
        .fromTo($$('.menu__bar, .menu__foot', dlg), { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0.5);
    }
    close.focus();
  };
  const hide = (then?: () => void) => {
    open.setAttribute('aria-expanded', 'false');
    const done = () => { dlg.hidden = true; lenis?.start(); document.body.style.overflow = ''; then?.(); };
    tl?.kill();
    if (!motion) { done(); open.focus(); return; }
    tl = gsap.timeline({ onComplete: done });
    tl.to(words, { yPercent: -150, duration: 0.45, ease: 'power3.in', stagger: 0.015 })
      .to($$('.menu__bar, .menu__foot', dlg), { opacity: 0, duration: 0.3 }, 0)
      .to(strips, { scaleY: 0, transformOrigin: '50% 100%', duration: 0.55, ease: 'expo.inOut', stagger: 0.03 }, 0.2);
  };
  open.addEventListener('click', (e) => { e.preventDefault(); show(); });
  close.addEventListener('click', () => hide(() => open.focus()));
  addEventListener('keydown', (e) => {
    if (dlg.hidden) return;
    if (e.key === 'Escape') hide(() => open.focus());
    // フォーカスをメニューの中に留める
    if (e.key === 'Tab') {
      const f = $$<HTMLElement>('a, button', dlg);
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  // ページ内リンク（目次から同じページの節へ）は閉じてから移動
  for (const a of $$<HTMLAnchorElement>('a', dlg)) a.addEventListener('click', () => { if (a.hash && a.pathname === location.pathname) hide(); });
}

/** 横の帯：PC はドラッグ（慣性つき）、SP はそのままの横スクロール */
export function dragStrips() {
  for (const vp of $$('.drag__vp')) {
    if (!fine) continue;
    let down = false, sx = 0, sl = 0, v = 0, last = 0, moved = false;
    vp.addEventListener('pointerdown', (e) => { down = true; moved = false; sx = e.clientX; sl = vp.scrollLeft; last = e.clientX; v = 0; gsap.killTweensOf(vp); });
    addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - sx;
      if (Math.abs(dx) > 4) moved = true;
      vp.scrollLeft = sl - dx; v = e.clientX - last; last = e.clientX;
      $$('img', vp).forEach((i) => (i.style.transform = `scale(1.06) skewX(${Math.max(-6, Math.min(6, -v * 0.3))}deg)`));
    });
    addEventListener('pointerup', () => {
      if (!down) return;
      down = false;
      gsap.to(vp, { scrollLeft: vp.scrollLeft - v * 18, duration: 1.2, ease: 'expo.out' });
      $$('img', vp).forEach((i) => (i.style.transform = ''));
    });
    vp.addEventListener('click', (e) => { if (moved) { e.preventDefault(); e.stopPropagation(); } }, true);
    vp.addEventListener('dragstart', (e) => e.preventDefault());
  }
}

/** View Transitions が無いブラウザ：細い帯の幕で、同じ「めくる」動き */
export function curtain() {
  const pt = $('.pt');
  if (!pt || !motion) return;
  const strips = $$('i', pt);
  // 入ってきたとき（前のページで幕を下ろした）
  if (root.classList.contains('pt-in')) {
    try { sessionStorage.removeItem('e-pt'); } catch {}
    gsap.fromTo(strips, { scaleY: 1 }, { scaleY: 0, transformOrigin: '50% 0%', duration: 0.8, ease: 'expo.inOut', stagger: 0.05, delay: 0.05, onComplete: () => root.classList.remove('pt-in') });
  }
  if ('onpagereveal' in window) return; // View Transitions で動く
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
    if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
    if (a.pathname === location.pathname && a.hash) return;
    e.preventDefault();
    pt.style.visibility = 'visible';
    gsap.fromTo(strips, { scaleY: 0 }, { scaleY: 1, transformOrigin: '50% 100%', duration: 0.6, ease: 'expo.inOut', stagger: 0.04, onComplete: () => { try { sessionStorage.setItem('e-pt', '1'); } catch {} location.href = a.href; } });
  });
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) { gsap.set(strips, { scaleY: 0 }); pt.style.visibility = ''; } });
}

/** ヘッダーの色：黒い章（data-dark）の上では、黒地に生成りの文字に */
export function headerTone() {
  const hd = $('.hd');
  const darks = $$('[data-dark]');
  if (!hd || !darks.length) return;
  const on = new Set<Element>();
  const mk = () => {
    const h = hd.getBoundingClientRect().height || 56;
    return new IntersectionObserver((es) => {
      es.forEach((e) => (e.isIntersecting ? on.add(e.target) : on.delete(e.target)));
      hd.classList.toggle('is-dark', on.size > 0);
    }, { rootMargin: `-${Math.round(h / 2)}px 0px -${Math.max(0, innerHeight - Math.round(h / 2) - 1)}px 0px` });
  };
  let io = mk();
  darks.forEach((d) => io.observe(d));
  let w = innerWidth, hgt = innerHeight;
  addEventListener('resize', () => { if (innerWidth === w && Math.abs(innerHeight - hgt) < 120) return; w = innerWidth; hgt = innerHeight; io.disconnect(); on.clear(); io = mk(); darks.forEach((d) => io.observe(d)); });
}

/** 事例のページ：この髪型を相談メモ（予約ページ）に入れる。端末の中だけ */
export function noteAdd() {
  const b = $<HTMLButtonElement>('[data-note-add]');
  if (!b) return;
  const id = b.dataset.noteAdd!;
  const read = () => { try { return JSON.parse(localStorage.getItem('e-note') || '{}'); } catch { return {}; } };
  const sync = () => { const on = (read().works ?? []).includes(id); b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '✓ 相談メモに入っています（予約ページで確認）' : '＋ この髪型を相談メモに入れる'; };
  b.hidden = false;
  sync();
  b.addEventListener('click', () => {
    const n = read();
    const w: string[] = n.works ?? [];
    n.works = w.includes(id) ? w.filter((x) => x !== id) : [...w, id].slice(-3);
    try { localStorage.setItem('e-note', JSON.stringify(n)); } catch {}
    sync();
  });
}
