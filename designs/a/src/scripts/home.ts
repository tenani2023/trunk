// トップ: オープニング（黒 → 一筋の光 → 写真）、LOOK が液体のように溶けて替わるヒーロー、TRUNK の一字ずつの動き。
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { Ctx } from './app';

interface Look { src: string; nn: string; title: string; who: string; href: string }

export function initHome(ctx: Ctx) {
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero) return;
  const root = document.documentElement;
  const ph = hero.querySelector<HTMLElement>('[data-hero-ph]')!;
  const mark = hero.querySelector<HTMLElement>('[data-hero-mark]');
  const letters = mark ? [...mark.querySelectorAll<SVGGElement>('.tm-c')] : [];
  const texts = [...hero.querySelectorAll<HTMLElement>('[data-hero-txt]')];
  const intro = document.querySelector<HTMLElement>('[data-intro]');
  const looks: Look[] = JSON.parse(hero.dataset.looks || '[]');
  const gl = ctx.gl;
  const first = !root.classList.contains('intro-short') && root.classList.contains('intro');
  const t00 = performance.now();

  gsap.set(letters, { transformOrigin: '50% 100%' });
  gsap.set(letters, { yPercent: 105, scaleY: 1.6 });
  gsap.set(texts, { clipPath: 'inset(0 0 100% 0)', y: 14 });

  // ---- オープニング: 実際の読み込み（ヒーローの写真・書体）と連動。初回 1.5〜2.5 秒、2 回目以降は短く。クリックで飛ばせる
  const img = ph.querySelector('img');
  const loaded = Promise.all([
    img && !img.complete ? new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }) : Promise.resolve(),
    document.fonts?.ready ?? Promise.resolve(),
  ]);
  const line = intro?.querySelector<HTMLElement>('[data-intro-line]');
  const count = intro?.querySelector<HTMLElement>('[data-intro-count]');
  const prog = { p: 0 };
  let done = false;
  const tl = gsap.timeline({ paused: true });
  const play = () => {
    if (done) return;
    // 写真の板（テクスチャ）が用意できてから、光の線を裂け目に変える（黒の待ち時間を作らない）
    const it0 = gl?.get(ph);
    if (it0 && !it0.ready && (performance.now() - t00) < 2600) { setTimeout(play, 40); return; }
    done = true;
    try { sessionStorage.setItem('trunk:seen', '1'); } catch {}
    if (intro) tl.to(intro.querySelector('[data-intro-meta]'), { opacity: 0, duration: 0.3 }, 0);
    // 一筋の光が、そのまま写真の裂け目になる（線は写真が開き始めてから消える）
    tl.add(() => { if (gl) gl.release(ph, { duration: first ? 1.9 : 1.3 }); else gsap.from(ph, { opacity: 0, duration: 1.2 }); }, 0);
    if (intro) tl.to(intro, { backgroundColor: 'rgba(10,9,8,0)', duration: 0.35, ease: 'none' }, 0.05);
    if (line) tl.to(line, { opacity: 0, duration: 0.6, ease: 'power1.in' }, 0.55);
    if (intro) tl.set(intro, { display: 'none' }, 1.2);
    tl.to(letters, { yPercent: 0, scaleY: 1, duration: 1.6, ease: 'expo.out', stagger: 0.075 }, first ? 1.0 : 0.35);
    tl.to(texts, { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 1.2, ease: 'expo.out', stagger: 0.08 }, first ? 1.4 : 0.7);
    tl.add(() => { root.classList.add('intro-done'); startCycle(); }, first ? 1.7 : 0.9);
    tl.play();
  };
  if (first && intro) {
    root.classList.add('intro-on');
    const t0 = performance.now();
    gsap.to(prog, { p: 0.7, duration: 1.1, ease: 'power1.out', onUpdate: () => upd() });
    const upd = () => {
      if (line) line.style.transform = `scaleX(${prog.p})`;
      if (count) count.textContent = String(Math.round(prog.p * 100)).padStart(3, '0');
    };
    loaded.then(() => {
      const wait = Math.max(0, 1500 - (performance.now() - t0));
      gsap.to(prog, { p: 1, duration: 0.45 + wait / 1000, ease: 'power2.inOut', onUpdate: upd, onComplete: play });
    });
    setTimeout(play, 2500);
    intro.addEventListener('click', () => { gsap.killTweensOf(prog); prog.p = 1; upd(); play(); tl.progress(1); });
  } else {
    if (intro) intro.style.display = 'none';
    loaded.then(play);
    setTimeout(play, 1200);
  }

  // ---- LOOK の切り替え（液体のディゾルブ）
  const cap = hero.querySelector<HTMLElement>('[data-hero-cap]');
  const bar = hero.querySelector<HTMLElement>('[data-hero-bar]');
  let idx = 0, timer: gsap.core.Tween | null = null, inView = true;
  const show = (i: number) => {
    idx = (i + looks.length) % looks.length;
    const l = looks[idx]!;
    if (gl) gl.swap(ph, l.src, 1.6);
    if (cap) {
      const a = cap.querySelector<HTMLAnchorElement>('a');
      gsap.to(cap, { opacity: 0, y: -8, duration: 0.3, ease: 'power1.in', onComplete: () => {
        cap.querySelector('[data-c="nn"]')!.textContent = l.nn;
        cap.querySelector('[data-c="title"]')!.textContent = l.title;
        cap.querySelector('[data-c="who"]')!.textContent = l.who;
        if (a) a.href = l.href;
        gsap.fromTo(cap, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.8, ease: 'power2.out', delay: 0.5 });
      } });
    }
    hero.querySelectorAll<HTMLElement>('[data-hero-dot]').forEach((d, k) => d.classList.toggle('is-on', k === idx));
  };
  const startCycle = () => {
    if (!gl || looks.length < 2) return;
    const run = () => {
      timer = gsap.fromTo(bar ?? {}, { scaleX: 0 }, { scaleX: 1, duration: 6, ease: 'none', onComplete: () => { if (inView) show(idx + 1); run(); } });
    };
    run();
  };
  hero.querySelectorAll<HTMLButtonElement>('[data-hero-dot]').forEach((d, k) => d.addEventListener('click', () => { show(k); timer?.restart(); }));
  ScrollTrigger.create({ trigger: hero, start: 'top top', end: 'bottom top', onToggle: (st) => { inView = st.isActive; if (inView) timer?.resume(); else timer?.pause(); } });
  ScrollTrigger.create({ trigger: hero.parentElement!, start: 'top top', end: '22% top', toggleClass: { targets: root, className: 'on-hero' } });

  // ---- スクロール: 写真は沈み、流れが強くなる。TRUNK は字ごとに違う速さで溶けるように上へ
  const it = gl?.get(ph);
  const st = { trigger: hero, start: 'top top', end: 'bottom top', scrub: true };
  // 次の節がかぶさる後半で、ヒーローの写真と文字は沈んで消える（黒い幕で覆わない）
  const st2 = { trigger: hero.parentElement!, start: '25% top', end: '62% top', scrub: true };
  gsap.to(texts, { opacity: 0, ease: 'none', immediateRender: false, scrollTrigger: { trigger: hero.parentElement!, start: '5% top', end: '30% top', scrub: true } });
  if (it) {
    gsap.to(it.u.uAlpha!, { value: 0, ease: 'none', scrollTrigger: st2 });
    gsap.to(it.u.uZoom!, { value: 1.16, ease: 'none', scrollTrigger: st });
    gsap.to(it.u.uDim!, { value: 0.62, ease: 'none', scrollTrigger: st });
    gsap.to(it.u.uFlowAmt!, { value: 2.6, ease: 'none', scrollTrigger: st });
  }
  if (mark) {
    letters.forEach((l, i) => {
      gsap.to(l, { yPercent: -(70 + ((i * 37) % 5) * 34), scaleY: 1.5 + ((i * 3) % 4) * 0.3, opacity: 0, ease: 'none', immediateRender: false, scrollTrigger: { trigger: hero, start: 'top top', end: '70% top', scrub: 0.4 } });
    });
  }
}
