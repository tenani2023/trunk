// LOOKBOOK の無限カルーセル。DOM のリンクを transform で並べ、WebGL の板がそれに付いて描かれる（速度で湾曲・RGB ずれ）。
// JS なし・動き抑制: 横スクロール（scroll-snap）の一覧のまま。
import type { Liquid } from './gl/liquid';

interface Opts {
  onActive?: (i: number) => void;
  onOpen?: (a: HTMLAnchorElement) => void;
  drift?: number;
}

export function carousel(host: HTMLElement, gl: Liquid | null, opts: Opts = {}) {
  const track = host.querySelector<HTMLElement>('[data-track]')!;
  const items = [...track.querySelectorAll<HTMLAnchorElement>('[data-item]')];
  const n = items.length;
  if (!n) return { tick() {}, go(_: number) {} };
  host.classList.add('is-js');
  let span = 0, total = 0, lead = 0;
  const measure = () => {
    const w = items[0]!.offsetWidth;
    const gap = parseFloat(getComputedStyle(host).getPropertyValue('--gap')) || 16;
    span = w + gap;
    total = span * n;
    const align = getComputedStyle(host).getPropertyValue('--align').trim();
    lead = align === 'center' ? (host.clientWidth - w) / 2 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--m')) || 20;
  };
  measure();
  addEventListener('resize', () => { const k = x / span; measure(); x = target = k * span; });

  let x = 0, target = 0, prev = 0, vel = 0;
  let down = false, sx = 0, sy = 0, base = 0, moved = 0, axis: 'x' | 'y' | null = null, lastX = 0, lastT = 0, flick = 0;
  let hover = false, active = -1, inView = true;
  const drift = opts.drift ?? 0.35;

  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    down = true; sx = lastX = e.clientX; sy = e.clientY; base = target; moved = 0; axis = null; lastT = performance.now(); flick = 0;
    host.classList.add('is-down');
  });
  addEventListener('pointermove', (e) => {
    if (!down) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!axis && Math.hypot(dx, dy) > 6) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (axis !== 'x') return;
    moved = Math.max(moved, Math.abs(dx));
    target = base + dx * (e.pointerType === 'touch' ? 1.25 : 1.1);
    const now = performance.now();
    flick = (e.clientX - lastX) / Math.max(8, now - lastT);
    lastX = e.clientX; lastT = now;
  }, { passive: true });
  const up = () => {
    if (!down) return;
    down = false;
    host.classList.remove('is-down');
    if (axis === 'x') {
      target += flick * 260;
      target = Math.round(target / span) * span;
    }
  };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  host.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('[data-item]');
    if (moved > 8) { e.preventDefault(); e.stopPropagation(); moved = 0; return; }
    if (a && opts.onOpen && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); opts.onOpen(a); }
  }, true);
  host.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) { e.preventDefault(); target -= e.deltaX * 1.2; clearTimeout(wt); wt = window.setTimeout(() => (target = Math.round(target / span) * span), 140); }
  }, { passive: false });
  let wt = 0;
  host.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hover = true; });
  host.addEventListener('pointerleave', () => (hover = false));
  new IntersectionObserver(([e]) => (inView = !!e?.isIntersecting)).observe(host);

  const go = (i: number) => {
    // いちばん近い回り方で i 番へ
    const cur = Math.round(-target / span);
    let d = (((i - cur) % n) + n) % n;
    if (d > n / 2) d -= n;
    target = -(cur + d) * span;
  };
  items.forEach((a, i) => a.addEventListener('focus', () => go(i)));
  host.querySelector('[data-prev]')?.addEventListener('click', () => { target = Math.round(target / span) * span + span; });
  host.querySelector('[data-next]')?.addEventListener('click', () => { target = Math.round(target / span) * span - span; });

  const tick = () => {
    if (!inView) return;
    if (!down && !hover && drift) target -= drift;
    x += (target - x) * 0.085;
    vel = x - prev;
    prev = x;
    if (gl) gl.setBend(host, Math.max(-1, Math.min(1, vel / 42)));
    for (let i = 0; i < n; i++) {
      let p = i * span + x;
      p = ((p % total) + total) % total;
      if (p > total - span * 1.5) p -= total;
      items[i]!.style.transform = `translate3d(${(p + lead).toFixed(2)}px,0,0)`;
    }
    const a = ((Math.round(-x / span) % n) + n) % n;
    if (a !== active) {
      active = a;
      items.forEach((it, k) => it.classList.toggle('is-active', k === a));
      opts.onActive?.(a);
    }
  };
  tick();
  return { tick, go };
}
