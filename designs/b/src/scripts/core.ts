/**
 * 共通の土台：GSAP（ScrollTrigger）と Lenis（慣性スクロール）、紙の面の「本来の位置」の測り方。
 * 面は position: sticky で止まるため、画面上の位置ではなく、面の高さの積み上げから本来の位置を求める。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);
export { gsap, ScrollTrigger };

const root = document.documentElement;
export const motion = root.classList.contains('motion');
export const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const isSP = () => innerWidth < 900;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

export let lenis: Lenis | null = null;

export function initScroll() {
  if (!motion) return;
  lenis = new Lenis({ lerp: 0.105, wheelMultiplier: 0.95, touchMultiplier: 1.4 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  // ページ内リンクは慣性スクロールで
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a || a.hasAttribute('data-menu-open') || a.hasAttribute('data-menu-close')) return;
    const id = a.getAttribute('href')!.slice(1);
    const el = id && document.getElementById(id);
    if (!el) return;
    e.preventDefault();
    lenis!.scrollTo(id === 'footer' ? document.documentElement.scrollHeight : naturalTop(el) - 20, { duration: 1.6 });
  });
}

/** 面（#main 直下の [data-sheet]）の本来の上端 */
export const sheetTops = new Map<Element, number>();

export function measureSheets() {
  const main = document.getElementById('main');
  if (!main) return;
  let y = main.getBoundingClientRect().top + scrollY;
  for (const el of Array.from(main.children) as HTMLElement[]) {
    if (el.tagName === 'SCRIPT') continue;
    const pos = getComputedStyle(el).position;
    if (pos === 'fixed' || pos === 'absolute') continue;
    const h = el.offsetHeight;
    if (el.hasAttribute('data-sheet')) {
      sheetTops.set(el, y);
      el.style.setProperty('--stick', `${Math.min(0, innerHeight - h)}px`);
    }
    y += h;
  }
  // フッターは、本文の紙がめくれた下から現れる（画面より高いときは、ふつうに流す）
  const ft = document.getElementById('footer');
  if (ft) ft.style.position = ft.offsetHeight > innerHeight + 2 ? 'relative' : '';
}

/** 要素の「止まっていないときの」ページ上の位置 */
export function naturalTop(el: HTMLElement): number {
  let y = 0;
  let n: HTMLElement | null = el;
  while (n && !n.hasAttribute('data-sheet')) {
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  if (n) return y + (sheetTops.get(n) ?? n.getBoundingClientRect().top + scrollY);
  return y;
}

/** 見えたら一度 .is-in を付ける */
export function onceVisible(els: Iterable<Element>, cb: (el: Element) => void, margin = '0px 0px -12% 0px') {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { cb(e.target); io.unobserve(e.target); }
  }, { rootMargin: margin, threshold: 0.01 });
  for (const el of els) io.observe(el);
  return io;
}

/** 開幕（初回）が終わった・または無かったときに解決する */
let readyResolve!: () => void;
export const entered = new Promise<void>((r) => (readyResolve = r));
export const markEntered = () => readyResolve();
