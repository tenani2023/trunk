/**
 * 肖像の束。いちばん上の一枚をドラッグ（SP はスワイプ）で払うと、慣性で飛び、束の下へ回る。
 * 少しだけ動かして離すと、ばねで戻る。動かさずに離せば（タップ）その人のページへ。
 * ←→ キー・ボタンでも送れる。
 */
import { gsap } from './core';

const SLOT = [
  { x: 0, y: 0, r: -1.5, s: 1 },
  { x: 16, y: -12, r: 3.5, s: 0.965 },
  { x: -14, y: -22, r: -5, s: 0.93 },
  { x: 8, y: -32, r: 6, s: 0.9 },
];

export function initDecks() {
  document.querySelectorAll<HTMLElement>('[data-deck]').forEach((deck) => {
    const cards = Array.from(deck.querySelectorAll<HTMLElement>('[data-deck-card]'));
    const box = deck.querySelector<HTMLElement>('.dk__cards')!;
    const ctl = deck.querySelector<HTMLElement>('[data-deck-ctl]')!;
    const idx = deck.querySelector<HTMLElement>('[data-deck-i]')!;
    ctl.hidden = false;
    let order = cards.map((_, i) => i);
    const place = (animate = true) => {
      order.forEach((ci, depth) => {
        const c = cards[ci]!;
        const s = SLOT[Math.min(depth, SLOT.length - 1)]!;
        c.style.zIndex = String(10 - depth);
        c.querySelector('a')!.tabIndex = depth === 0 ? 0 : -1;
        c.setAttribute('aria-hidden', depth === 0 ? 'false' : 'true');
        gsap.to(c, { x: s.x, y: s.y, rotation: s.r, scale: s.s, duration: animate ? 0.9 : 0, ease: 'expo.out', overwrite: true });
      });
      idx.textContent = String(order[0]! + 1).padStart(2, '0');
    };
    place(false);

    const send = (dir: 1 | -1, vx = 0) => {
      if (dir === 1) {
        const top = cards[order[0]!]!;
        const w = box.offsetWidth;
        gsap.to(top, {
          x: (vx >= 0 ? 1 : -1) * w * 1.25, y: -20, rotation: (vx >= 0 ? 1 : -1) * 18, duration: 0.45, ease: 'power2.out', overwrite: true,
          onComplete: () => { order = [...order.slice(1), order[0]!]; place(); },
        });
        // 下の束が一段ずつ上がる
        order.slice(1).forEach((ci, k) => { const s = SLOT[k]!; gsap.to(cards[ci]!, { x: s.x, y: s.y, rotation: s.r, scale: s.s, duration: 0.8, ease: 'expo.out', delay: 0.05 * k }); });
      } else {
        order = [order[order.length - 1]!, ...order.slice(0, -1)];
        const top = cards[order[0]!]!;
        gsap.set(top, { x: -box.offsetWidth * 1.2, rotation: -16, zIndex: 11 });
        place();
      }
    };

    // ドラッグ
    let sx = 0, sy = 0, dx = 0, dragging = false, moved = false, lastX = 0, lastT = 0, v = 0, axis: 'x' | 'y' | null = null;
    box.addEventListener('pointerdown', (e) => {
      const top = cards[order[0]!]!;
      if (!top.contains(e.target as Node)) return;
      dragging = true; moved = false; axis = null; sx = lastX = e.clientX; sy = e.clientY; lastT = performance.now(); dx = 0; v = 0;
      top.setPointerCapture?.(e.pointerId);
      deck.classList.add('is-drag');
    });
    box.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const mx = e.clientX - sx, my = e.clientY - sy;
      if (!axis && Math.abs(mx) + Math.abs(my) > 6) axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (axis !== 'x') return;
      e.preventDefault();
      moved = true; dx = mx;
      const now = performance.now();
      v = (e.clientX - lastX) / Math.max(1, now - lastT); lastX = e.clientX; lastT = now;
      gsap.set(cards[order[0]!]!, { x: SLOT[0]!.x + dx, y: SLOT[0]!.y + Math.abs(dx) * -0.05, rotation: SLOT[0]!.r + dx * 0.06 });
    });
    const end = () => {
      if (!dragging) return;
      dragging = false; deck.classList.remove('is-drag');
      if (!moved) return;
      if (Math.abs(dx) > box.offsetWidth * 0.22 || Math.abs(v) > 0.55) send(1, dx);
      else gsap.to(cards[order[0]!]!, { x: SLOT[0]!.x, y: SLOT[0]!.y, rotation: SLOT[0]!.r, duration: 0.9, ease: 'elastic.out(1, 0.6)' });
    };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
    // ドラッグのあとのクリック（リンク）を止める
    box.addEventListener('click', (e) => { if (moved) { e.preventDefault(); moved = false; } }, true);

    deck.querySelector('[data-deck-next]')!.addEventListener('click', () => send(1, 1));
    deck.querySelector('[data-deck-prev]')!.addEventListener('click', () => send(-1));
    deck.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { send(1, 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { send(-1); e.preventDefault(); }
    });
  });
}
