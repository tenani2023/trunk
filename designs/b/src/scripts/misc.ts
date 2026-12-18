/**
 * 速さに反応する帯（マーキー）と、フッターの TRUNK（紙がめくれるにつれて字幅が広がる）。
 */
import { gsap, ScrollTrigger, lenis, clamp } from './core';

export function initMarquees() {
  document.querySelectorAll<HTMLElement>('[data-marquee]').forEach((mq) => {
    const track = mq.querySelector<HTMLElement>('.mq__track')!;
    let x = 0, on = false, skew = 0;
    const base = Number(mq.dataset.marquee || 60); // px/s
    new IntersectionObserver(([e]) => { on = !!e?.isIntersecting; }).observe(mq);
    gsap.ticker.add((_, dt) => {
      if (!on) return;
      const v = lenis?.velocity ?? 0;
      const w = track.scrollWidth / 2;
      x -= (base + Math.abs(v) * 28) * (dt / 1000) * (v < -0.5 ? -1 : 1);
      if (x < -w) x += w;
      if (x > 0) x -= w;
      skew += (clamp(v * -0.6, -10, 10) - skew) * 0.12;
      track.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0) skewX(${skew.toFixed(2)}deg)`;
    });
  });
}

export function initFooterMark() {
  const mark = document.querySelector<HTMLElement>('[data-ft-mark]');
  const ft = document.getElementById('footer');
  if (!mark || !ft) return;
  // 字幅が広がり、字間が締まる（読める形のまま）
  const set = (p: number) => {
    mark.style.setProperty('--wdth', String(78 + 47 * p));
    mark.style.letterSpacing = `${((1 - p) * 0.12).toFixed(3)}em`;
  };
  ScrollTrigger.create({
    start: () => ScrollTrigger.maxScroll(window) - Math.min(ft.offsetHeight, innerHeight),
    end: () => ScrollTrigger.maxScroll(window),
    onUpdate: (self) => set(self.progress),
    onRefresh: (self) => set(self.progress),
  });
}
