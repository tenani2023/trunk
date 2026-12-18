// C — ATELIER の共通の動き（全ページ）。
// Lenis の慣性スクロール＋GSAP ScrollTrigger。各要素の動きは data 属性で宣言する：
//   data-split            見出しの字をマスクから出す（横組み＝下から、縦組み＝上から）
//   data-reveal="clip"    写真を切り抜きで開く（中の写真は縮みながら）
//   data-reveal="line"    罫を引く
//   data-reveal="blur"    ぼかしから焦点が合う
//   data-reveal="rows"    子の行を順に（罫→文字）
//   data-par="0.15"       視差（スクロールに対する遅れ）
//   data-velo             スクロールの速さで写真の列がしなる
//   data-cursor="view|drag"  PC のカーソルの表示
//   data-magnetic="0.3"   ボタンが指に寄る
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(pointer: fine)').matches;

declare global {
  interface Window { __lenis?: Lenis; __atelier?: { reduce: boolean; fine: boolean } }
}
window.__atelier = { reduce, fine };

// ---- 慣性スクロール
let lenis: Lenis | undefined;
if (!reduce) {
  lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, autoRaf: false, anchors: true });
  window.__lenis = lenis;
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}

// ---- 見出しの分割
const PUNCT = /[、。，．・：；！？」』）〕】]/;
export function split(el: HTMLElement) {
  if (el.dataset.splitDone) return el.querySelectorAll<HTMLElement>('.ci');
  el.dataset.splitDone = '1';
  const label = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const walk = (node: Node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const text = child.textContent ?? '';
        const frag = document.createDocumentFragment();
        const chars = Array.from(text);
        for (let i = 0; i < chars.length; i++) {
          let ch = chars[i]!;
          if (/\s/.test(ch)) { frag.append(document.createTextNode(ch)); continue; }
          while (i + 1 < chars.length && PUNCT.test(chars[i + 1]!)) ch += chars[++i];
          const c = document.createElement('span');
          c.className = 'c';
          c.setAttribute('aria-hidden', 'true');
          const ci = document.createElement('span');
          ci.className = 'ci';
          ci.textContent = ch;
          c.append(ci);
          frag.append(c);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === 1 && (child as Element).tagName !== 'BR') walk(child);
    }
  };
  walk(el);
  if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', label);
  return el.querySelectorAll<HTMLElement>('.ci');
}

function initReveals(scope: ParentNode = document) {
  if (reduce) return;
  scope.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    const chars = split(el);
    const vertical = getComputedStyle(el).writingMode.startsWith('vertical');
    gsap.fromTo(chars, vertical ? { yPercent: -105 } : { yPercent: 105, rotate: 4 }, {
      yPercent: 0, rotate: 0, duration: 1.1, ease: 'expo.out', stagger: { each: 0.028 },
      scrollTrigger: el.hasAttribute('data-now') ? undefined : { trigger: el, start: 'top 88%' },
      delay: el.hasAttribute('data-now') ? 0.15 : 0,
    });
  });
  scope.querySelectorAll<HTMLElement>('[data-reveal="clip"]').forEach((el) => {
    const img = el.querySelector('img, video');
    const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 90%' } });
    tl.fromTo(el, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut', clearProps: 'clipPath' });
    if (img) tl.fromTo(img, { scale: 1.32 }, { scale: 1, duration: 1.8, ease: 'expo.out' }, 0.1);
  });
  scope.querySelectorAll<HTMLElement>('[data-reveal="line"]').forEach((el) => {
    gsap.fromTo(el, { scaleX: 0 }, { scaleX: 1, transformOrigin: '0 50%', duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: el, start: 'top 92%' } });
  });
  scope.querySelectorAll<HTMLElement>('[data-reveal="blur"]').forEach((el) => {
    gsap.fromTo(el, { opacity: 0, filter: 'blur(10px)', letterSpacing: '0.12em' }, { opacity: 1, filter: 'blur(0px)', letterSpacing: '', duration: 1.4, ease: 'power2.out', scrollTrigger: { trigger: el, start: 'top 88%' }, clearProps: 'filter,letterSpacing' });
  });
  scope.querySelectorAll<HTMLElement>('[data-reveal="wipe"]').forEach((el) => {
    gsap.fromTo(el, { clipPath: 'inset(0% 100% 0% 0%)', x: -10 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 1.6, ease: 'expo.inOut', delay: 0.15, scrollTrigger: { trigger: el, start: 'top 88%' } });
  });
  scope.querySelectorAll<HTMLElement>('[data-reveal="rows"]').forEach((el) => {
    const rows = Array.from(el.children) as HTMLElement[];
    const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 85%' } });
    rows.forEach((r, i) => {
      tl.fromTo(r, { '--rule': 0, opacity: 0, x: -14 }, { '--rule': 1, opacity: 1, x: 0, duration: 0.9, ease: 'expo.out' }, i * 0.07);
    });
  });
  scope.querySelectorAll<HTMLElement>('[data-par]').forEach((el) => {
    const k = parseFloat(el.dataset.par || '0.15');
    gsap.fromTo(el, { yPercent: -k * 50 }, { yPercent: k * 50, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true } });
  });
  // 速さでしなる列
  const velo = Array.from(document.querySelectorAll<HTMLElement>('[data-velo]'));
  if (velo.length && lenis) {
    const setters = velo.map((v) => gsap.quickTo(v, 'skewY', { duration: 0.6, ease: 'power3.out' }));
    lenis.on('scroll', (l: Lenis) => { const s = gsap.utils.clamp(-4, 4, l.velocity * 0.12); setters.forEach((f) => f(s)); });
  }
}

// ---- カーソル（PC）
function initCursor() {
  const el = document.querySelector<HTMLElement>('[data-cursor-el]');
  if (!el || !fine) return;
  root.classList.add('has-cursor');
  const lbl = el.querySelector<HTMLElement>('.cursor__lbl')!;
  const xTo = gsap.quickTo(el, 'x', { duration: 0.35, ease: 'power3' });
  const yTo = gsap.quickTo(el, 'y', { duration: 0.35, ease: 'power3' });
  let state = '';
  addEventListener('pointermove', (e) => {
    xTo(e.clientX); yTo(e.clientY);
    el.classList.add('is-on');
    const t = (e.target as Element | null)?.closest?.('[data-cursor], a, button, summary, label, [role="button"]') as HTMLElement | null;
    const s = t ? t.dataset.cursor || 'link' : '';
    if (s !== state) {
      state = s;
      el.dataset.state = s;
      lbl.textContent = s === 'view' || s === 'loupe' ? 'VIEW' : s === 'drag' ? 'DRAG' : s === 'walk' ? 'SCROLL' : '';
    }
  }, { passive: true });
  document.addEventListener('pointerleave', () => el.classList.remove('is-on'));
  addEventListener('pointerdown', () => el.classList.add('is-down'));
  addEventListener('pointerup', () => el.classList.remove('is-down'));
}

// ---- 磁力のあるボタン
function initMagnetic() {
  if (!fine || reduce) return;
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((el) => {
    const k = parseFloat(el.dataset.magnetic || '0.3');
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'elastic.out(1, 0.45)' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'elastic.out(1, 0.45)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - (r.left + r.width / 2)) * k);
      yTo((e.clientY - (r.top + r.height / 2)) * k);
    });
    el.addEventListener('pointerleave', () => { xTo(0); yTo(0); });
  });
}

// ---- 目次
function initMenu() {
  const menu = document.querySelector<HTMLElement>('[data-menu]');
  const openers = document.querySelectorAll<HTMLAnchorElement>('[data-menu-open]');
  const closer = document.querySelector<HTMLAnchorElement>('[data-menu-close]');
  if (!menu) return;
  let last: HTMLElement | null = null;
  const items = menu.querySelectorAll<HTMLElement>('.idx__list li');
  const bg = () => Array.from(document.body.children).filter((el) => el !== menu && el.tagName !== 'SCRIPT' && !el.classList.contains('cursor')) as HTMLElement[];
  const setOpen = (open: boolean) => {
    bg().forEach((el) => { el.inert = open; });
    menu.classList.toggle('is-open', open);
    root.classList.toggle('menu-open', open);
    openers.forEach((o) => o.setAttribute('aria-expanded', String(open)));
    if (open) {
      lenis?.stop();
      last = document.activeElement as HTMLElement;
      if (!reduce) {
        gsap.fromTo(menu.querySelector('.idx__bg'), { clipPath: 'circle(0% at calc(100% - 40px) 34px)' }, { clipPath: 'circle(150% at calc(100% - 40px) 34px)', duration: 0.9, ease: 'expo.inOut' });
        gsap.fromTo(items, { yPercent: 120, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1, ease: 'expo.out', stagger: 0.05, delay: 0.25 });
        gsap.fromTo(menu.querySelectorAll('.idx__top, .idx__foot'), { opacity: 0 }, { opacity: 1, duration: 0.6, delay: 0.4 });
      }
      closer?.focus({ preventScroll: true });
    } else {
      lenis?.start();
      last?.focus({ preventScroll: true });
    }
  };
  openers.forEach((o) => o.addEventListener('click', (e) => { e.preventDefault(); setOpen(true); }));
  closer?.addEventListener('click', (e) => { e.preventDefault(); setOpen(false); });
  addEventListener('keydown', (e) => {
    if (!menu.classList.contains('is-open')) return;
    if (e.key === 'Escape') setOpen(false);
    if (e.key === 'Tab') {
      const f = Array.from(menu.querySelectorAll<HTMLElement>('a, button')).filter((x) => x.offsetParent !== null);
      const first = f[0], lastEl = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl?.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first?.focus(); }
    }
  });
  if (location.hash === '#index') history.replaceState(null, '', location.pathname);
}

// ---- ヘッダー：下へ進むと退き、戻ると出る
function initHeader() {
  const hd = document.querySelector<HTMLElement>('[data-hd]');
  if (!hd) return;
  let lastY = scrollY;
  const on = () => {
    const y = scrollY;
    hd.classList.toggle('is-stuck', y > 40);
    if (!root.classList.contains('menu-open')) hd.classList.toggle('is-away', y > lastY + 4 && y > 400 && !root.classList.contains('is-walking'));
    if (y < lastY - 4) hd.classList.remove('is-away');
    lastY = y;
  };
  addEventListener('scroll', on, { passive: true });
  on();
}

// ---- フッター：大きな店名が下から満ちる
function initFooter() {
  const mark = document.querySelector<HTMLElement>('[data-ft-mark]');
  if (!mark || reduce) return;
  gsap.fromTo(mark, { yPercent: 60, '--w': 200 }, { yPercent: 0, '--w': 560, ease: 'none', scrollTrigger: { trigger: '[data-ft]', start: 'top bottom', end: 'bottom bottom', scrub: true } });
}

// ---- ページ遷移：View Transitions が無いブラウザは霧の幕
export function go(href: string) {
  if (root.classList.contains('no-vt') && !reduce) {
    root.classList.add('leaving');
    try { sessionStorage.setItem('c-fade', '1'); } catch {}
    setTimeout(() => { location.href = href; }, 380);
  } else location.href = href;
}
function initTransitions() {
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a') as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
    if (a.hash && a.pathname === location.pathname) return;
    // 一覧の写真 → 詳細の写真（共有要素）
    const img = a.querySelector<HTMLElement>('[data-vt-img]');
    if (img && !root.classList.contains('no-vt') && !a.dataset.vtDone) img.style.viewTransitionName = 'work-hero';
    if (root.classList.contains('no-vt') && !reduce) { e.preventDefault(); go(a.href); }
  });
  addEventListener('pageshow', () => {
    root.classList.remove('leaving');
    document.querySelectorAll<HTMLElement>('[data-vt-img]').forEach((x) => { x.style.viewTransitionName = ''; });
  });
  if (root.classList.contains('arriving')) requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('arriving')));
}

initMenu();
initHeader();
initCursor();
initMagnetic();
initTransitions();
initReveals();
initFooter();
root.classList.add('is-ready');
// 書体と写真の読み込みで高さが変わったら測り直す
document.fonts?.ready.then(() => ScrollTrigger.refresh());
addEventListener('load', () => ScrollTrigger.refresh());

export { gsap, ScrollTrigger, lenis, reduce, fine };
