/**
 * 共通の土台：GSAP・ScrollTrigger・Lenis（慣性スクロール）と、スクロール速度。
 * 動き抑制・JS の失敗時は html.motion が付かない（このモジュールは何もしない）。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);

export { gsap, ScrollTrigger };
export const root = document.documentElement;
export const motion = root.classList.contains('motion');
export const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const wide = () => innerWidth >= 1024;
export const $ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s);
export const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll<T>(s)];
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export let lenis: Lenis | null = null;
/** スクロール速度（px/フレーム、なめらかにしたもの。下向きが正） */
export const speed = { v: 0, raw: 0, dir: 1 };

if (motion) {
  lenis = new Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.95, anchors: { offset: -64 } });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  let last = scrollY;
  gsap.ticker.add(() => {
    const y = scrollY;
    const d = y - last;
    last = y;
    speed.raw = d;
    speed.v = lerp(speed.v, clamp(d, -80, 80), 0.18);
    if (Math.abs(d) > 0.5) speed.dir = d > 0 ? 1 : -1;
  });
}

// ヘッダー：上端のデモ表示の行を過ぎたら、上に詰める
{
  let on = false;
  const f = () => { const v = scrollY > 24; if (v !== on) { on = v; root.classList.toggle('is-scrolled', v); } };
  addEventListener('scroll', f, { passive: true });
  f();
}

/** 画面に入っている間だけ動くループ */
export function whileVisible(el: Element, tick: (t: number) => void) {
  let on = false;
  const io = new IntersectionObserver(([e]) => {
    if (e!.isIntersecting && !on) { on = true; gsap.ticker.add(tick); }
    else if (!e!.isIntersecting && on) { on = false; gsap.ticker.remove(tick); }
  });
  io.observe(el);
  return () => { io.disconnect(); if (on) gsap.ticker.remove(tick); };
}
