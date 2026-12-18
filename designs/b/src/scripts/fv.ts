/**
 * トップの最初の面：三枚の紙焼きが机に重なり、数秒ごとにいちばん上の一枚がめくれて束の下へ回る。
 * 開幕のあと、紙焼きは下から一枚ずつ置かれ、TRUNK の字は字幅を広げながらマスクから立ち上がる。
 * PC はカーソルで紙焼きが奥行きごとにずれる。次の面が重なってくると、TRUNK の字幅が細り、束は奥へ退く。
 */
import { gsap, ScrollTrigger, entered, fine, clamp } from './core';

const SLOT = [
  { xPercent: 0, yPercent: 0, rotation: -2, scale: 1 },
  { xPercent: -9, yPercent: 4, rotation: -8, scale: 0.97 },
  { xPercent: 10, yPercent: -3, rotation: 6, scale: 0.95 },
];

export function initFV() {
  const fv = document.querySelector<HTMLElement>('[data-fv]');
  if (!fv) return;
  const prints = Array.from(fv.querySelectorAll<HTMLElement>('[data-fv-print]'));
  const inners = prints.map((p) => p.querySelector<HTMLElement>('.fv__pi')!);
  const stack = fv.querySelector<HTMLElement>('[data-fv-stack]')!;
  const mark = fv.querySelector<HTMLElement>('[data-fv-mark]')!;
  const letters = Array.from(fv.querySelectorAll<HTMLElement>('.fv__l'));
  const vtxt = fv.querySelector<HTMLElement>('[data-fv-v]')!;
  const ins = Array.from(fv.querySelectorAll<HTMLElement>('[data-fv-in]'));
  const capNo = fv.querySelector<HTMLElement>('[data-fv-no]')!;
  const capT = fv.querySelector<HTMLElement>('[data-fv-title]')!;
  const capM = fv.querySelector<HTMLElement>('[data-fv-meta]')!;
  const capW = fv.querySelector<HTMLElement>('[data-fv-why]');
  const nextBtn = fv.querySelector<HTMLButtonElement>('[data-fv-next]');
  const keepBtn = fv.querySelector<HTMLButtonElement>('[data-fv-keep]');
  let order = prints.map((_, i) => i);

  const setSlots = (animate: boolean) => order.forEach((pi, depth) => {
    const s = SLOT[depth]!;
    prints[pi]!.style.zIndex = String(10 - depth);
    prints[pi]!.classList.toggle('is-top', depth === 0);
    if (animate) gsap.to(prints[pi]!, { ...s, duration: 1.1, ease: 'expo.out', delay: depth * 0.05 });
    else gsap.set(prints[pi]!, s);
  });

  // 開幕前の位置
  setSlots(false);
  gsap.set(prints, { y: () => innerHeight * 0.9, rotation: (i) => (i % 2 ? 14 : -12), opacity: 1 });
  gsap.set(letters, { yPercent: 105 });
  // 開幕から TRUNK を受け取るときは、字幅を広いまま待つ（受け取る位置と大きさを正しく測るため）
  if (!document.documentElement.classList.contains('is-loading')) gsap.set(mark, { '--wdth': 62 });
  gsap.set(vtxt, { clipPath: 'inset(0 0 100% 0)' });
  gsap.set(ins, { opacity: 0, y: 18 });
  if (nextBtn) gsap.set(nextBtn, { opacity: 0 });
  if (keepBtn) gsap.set(keepBtn, { opacity: 0 });

  entered.then(() => {
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    // 奥の紙から順に置く
    [...order].reverse().forEach((pi, k) => {
      const depth = order.length - 1 - k;
      tl.to(prints[pi]!, { ...SLOT[depth]!, y: 0, duration: 1.5 }, k * 0.14);
    });
    const handoff = document.documentElement.dataset.handoff === '1';
    if (handoff) {
      // 開幕の TRUNK がここへ移ってくる：着いたら差し替える
      mark.addEventListener('b:handoff', () => { gsap.set(letters, { yPercent: 0 }); gsap.set(mark, { '--wdth': 125 }); }, { once: true });
    } else {
      tl.to(letters, { yPercent: 0, duration: 1.4, stagger: 0.06 }, 0.15)
        .to(mark, { '--wdth': 125, duration: 1.9, ease: 'expo.inOut' }, 0.05);
    }
    tl
      .to(vtxt, { clipPath: 'inset(0 0 0% 0)', duration: 1.4, ease: 'expo.inOut' }, 0.45)
      .to(ins, { opacity: 1, y: 0, duration: 1.1, stagger: 0.08 }, 0.7)
      .to([nextBtn, keepBtn].filter(Boolean), { opacity: 1, duration: 0.8 }, 1.4)
      .add(() => fv.classList.add('is-in'), 0.6)
      .add(startShuffle, 1.8);
  });

  // めくる
  let busy = false, timer = 0, hovering = false, inView = true;
  const swapCap = () => {
    const top = prints[order[0]!]!;
    const parts: [HTMLElement, string][] = [[capNo, top.dataset.no!], [capT, top.dataset.title!], [capM, top.dataset.meta!]];
    if (capW) parts.push([capW, top.dataset.why ?? '']);
    // 「この写真を相談の束へ」はいつもいちばん上の一枚を指す
    if (keepBtn && top.dataset.slug) { keepBtn.dataset.keep = top.dataset.slug; document.dispatchEvent(new Event('b:keep-refresh')); }
    parts.forEach(([el, txt], k) => {
      gsap.timeline({ delay: k * 0.05 })
        .to(el, { yPercent: -110, duration: 0.45, ease: 'power3.in' })
        .add(() => { el.textContent = txt; })
        .fromTo(el, { yPercent: 110 }, { yPercent: 0, duration: 0.8, ease: 'expo.out' });
    });
  };
  const flip = () => {
    if (busy) return;
    busy = true;
    const topI = order[0]!;
    const top = prints[topI]!;
    gsap.timeline({ onComplete: () => { busy = false; } })
      .to(top, { yPercent: -22, xPercent: -14, rotation: -14, duration: 0.6, ease: 'power3.in' })
      .add(() => {
        order = [...order.slice(1), topI];
        setSlots(true);
        swapCap();
      });
  };
  function startShuffle() {
    const loop = () => { if (!hovering && inView && !document.hidden) flip(); timer = window.setTimeout(loop, 4200); };
    timer = window.setTimeout(loop, 2600);
  }
  stack.addEventListener('pointerenter', () => (hovering = true));
  stack.addEventListener('focusin', () => (hovering = true));
  stack.addEventListener('focusout', () => (hovering = false));
  stack.addEventListener('touchstart', () => { hovering = true; setTimeout(() => (hovering = false), 6000); }, { passive: true });
  if (nextBtn) {
    nextBtn.hidden = false;
    nextBtn.addEventListener('click', () => { clearTimeout(timer); flip(); timer = window.setTimeout(function again() { if (!hovering && inView && !document.hidden) flip(); timer = window.setTimeout(again, 4200); }, 6000); });
  }
  stack.addEventListener('pointerleave', () => (hovering = false));
  new IntersectionObserver(([e]) => { inView = !!e?.isIntersecting && (e?.intersectionRatio ?? 0) > 0.4; }, { threshold: [0, 0.4, 1] }).observe(stack);
  addEventListener('pagehide', () => clearTimeout(timer));

  // カーソルの奥行き
  if (fine) {
    const depthAmt = [22, 12, 6];
    const tos = inners.map((el) => ({ x: gsap.quickTo(el, 'x', { duration: 1.2, ease: 'power3' }), y: gsap.quickTo(el, 'y', { duration: 1.2, ease: 'power3' }) }));
    const mx = gsap.quickTo(mark, 'x', { duration: 1.6, ease: 'power3' });
    fv.addEventListener('pointermove', (e) => {
      const nx = e.clientX / innerWidth - 0.5, ny = e.clientY / innerHeight - 0.5;
      order.forEach((pi, depth) => { tos[pi]!.x(nx * depthAmt[depth]! * 2); tos[pi]!.y(ny * depthAmt[depth]! * 2); });
      mx(nx * -14);
    });
  }

  // 次の面が重なってくる間
  const vInner = fv.querySelector<HTMLElement>('.fv__vin') ?? vtxt;
  ScrollTrigger.create({
    start: 0,
    end: () => innerHeight,
    onUpdate: (self) => {
      const p = self.progress;
      if (fv.classList.contains('is-in')) mark.style.setProperty('--wdth', String(125 - 55 * p));
      stack.style.transform = `translate3d(0, ${(-p * 9).toFixed(2)}vh, 0) rotate(${(p * -3).toFixed(2)}deg)`;
      vInner.style.transform = `translate3d(0, ${(-p * 16).toFixed(2)}vh, 0)`;
      ins.forEach((el) => (el.style.opacity = String(clamp(1 - p * 1.8))));
    },
  });
}
