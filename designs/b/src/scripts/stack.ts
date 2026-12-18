/**
 * 紙の積層：読み終えた面は止まり、次の面が上から重なる。重なられる面は奥へ沈む（わずかに縮み、暗くなる）。
 * すっかり隠れた面は描かない（visibility: hidden）。
 */
import { ScrollTrigger, sheetTops, easeInOut } from './core';

export function initStack() {
  const sheets = Array.from(document.querySelectorAll<HTMLElement>('#main > [data-sheet]'));
  sheets.forEach((s, i) => {
    const next = sheets[i + 1];
    if (!next || !s.hasAttribute('data-stack')) return;
    const shade = s.querySelector<HTMLElement>(':scope > .sheet__shade');
    const apply = (p: number) => {
      const e = easeInOut(p);
      if (p <= 0) { s.style.transform = ''; if (shade) shade.style.opacity = '0'; return; }
      s.style.transform = `translate3d(0, ${-e * 2}vh, 0) scale(${1 - 0.05 * e})`;
      if (shade) shade.style.opacity = String(0.34 * e);
    };
    ScrollTrigger.create({
      start: () => Math.max(0, (sheetTops.get(next) ?? 0) - innerHeight),
      end: () => sheetTops.get(next) ?? 0,
      onRefresh: (self) => {
        s.style.transformOrigin = `50% ${Math.max(innerHeight / 2, s.offsetHeight - innerHeight / 2)}px`;
        apply(self.progress);
      },
      onUpdate: (self) => apply(self.progress),
      onToggle: (self) => { s.style.willChange = self.isActive ? 'transform' : ''; },
      onLeave: () => s.classList.add('is-gone'),
      onEnterBack: () => s.classList.remove('is-gone'),
    });
  });
}
