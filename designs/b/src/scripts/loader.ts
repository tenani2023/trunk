/**
 * 開幕。実際の読み込み（書体・最初の写真）の進みに合わせて数字と字幅が進む。
 * 最短 1.5 秒・最長 2.5 秒。クリックで飛ばせる。同じタブでの 2 回目以降は出さない。
 */
import { gsap, markEntered } from './core';

export function initLoader() {
  const root = document.documentElement;
  const el = document.querySelector<HTMLElement>('[data-loader]');
  if (!el || !root.classList.contains('is-loading')) { markEntered(); return; }
  try { sessionStorage.setItem('b-open', '1'); } catch {}

  const mark = el.querySelector<HTMLElement>('[data-ld-mark]')!;
  const bar = el.querySelector<HTMLElement>('[data-ld-bar]')!;
  const num = el.querySelector<HTMLElement>('[data-ld-n]')!;
  const a = el.querySelector<HTMLElement>('.ld__sheet--a')!;
  const b = el.querySelector<HTMLElement>('.ld__sheet--b')!;

  // 読み込みの対象：書体と、最初の画面にある写真
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('[data-first] img, img[fetchpriority="high"]')).slice(0, 4);
  const tasks: Promise<unknown>[] = [
    document.fonts.ready,
    ...imgs.map((im) => (im.complete ? Promise.resolve() : im.decode().catch(() => undefined))),
  ];
  let done = 0;
  const total = tasks.length;
  tasks.forEach((t) => t.finally(() => { done++; }));

  const t0 = performance.now();
  const MIN = 1500, MAX = 2500;
  let shown = 0;
  let finished = false;
  let skip = false;

  const tick = () => {
    if (finished) return;
    const el2 = performance.now() - t0;
    const real = done / total;
    // 見せる進み：実際の進みと時間の短い方へ寄せる（実際より先に 100 にはならない）
    let target = Math.min(real, el2 / MIN);
    if (el2 >= MAX || skip) target = 1;
    shown += (target - shown) * (skip ? 0.3 : 0.16);
    const p = Math.min(1, shown);
    num.textContent = String(Math.round(p * 100)).padStart(3, '0');
    bar.style.transform = `scaleX(${p})`;
    mark.style.setProperty('--wdth', String(62 + 63 * p));
    mark.style.fontWeight = String(Math.round(200 + 100 * p));
    if (p > 0.995) { finished = true; leave(); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  el.addEventListener('click', () => { skip = true; }, { once: true });

  function leave() {
    const tl = gsap.timeline({
      onComplete: () => { root.classList.remove('is-loading'); el!.remove(); },
    });
    // トップでは、開幕の TRUNK がそのまま表紙の TRUNK の位置・大きさへ移る（開幕と本編をひとつの出来事に）
    const target = document.querySelector<HTMLElement>('[data-fv-mark]');
    if (target) {
      root.dataset.handoff = '1';
      const r0 = mark.getBoundingClientRect();
      el!.appendChild(mark);
      gsap.set(mark, { position: 'fixed', left: r0.left, top: r0.top, margin: 0, zIndex: 3, transformOrigin: '0 0', width: r0.width });
      const r1 = target.getBoundingClientRect();
      const s = r1.width / r0.width;
      tl.to(mark, { x: r1.left - r0.left, y: r1.top - r0.top + (r1.height - r0.height * s) / 2, scale: s, duration: 1.15, ease: 'expo.inOut' }, 0.05)
        .to(a, { yPercent: -100, duration: 1.05, ease: 'expo.inOut' }, 0.1)
        .to(b, { yPercent: -100, duration: 1.05, ease: 'expo.inOut' }, 0.22)
        .add(() => markEntered(), 0.5)
        .add(() => target.dispatchEvent(new Event('b:handoff')), 1.15)
        .to(mark, { opacity: 0, duration: 0.25 }, 1.15);
      return;
    }
    tl.to(mark, { yPercent: -18, opacity: 0, duration: 0.6, ease: 'expo.in' }, 0)
      .to(a, { yPercent: -100, duration: 1.05, ease: 'expo.inOut' }, 0.15)
      .to(b, { yPercent: -100, duration: 1.05, ease: 'expo.inOut' }, 0.3)
      .add(() => markEntered(), 0.62);
  }
}
