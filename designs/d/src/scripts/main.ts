/**
 * D — QUIET LIGHT: 全ページ共通の動き。
 * 慣性スクロール（Lenis）＋ScrollTrigger／目次／カーソル・磁力／写真の光（指・カーソルの位置）／映像の遅延再生／
 * 写真の開き（アパーチャ）／罫線が引かれる／ページ間で写真がつながる（文書間 View Transition）。
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

gsap.registerPlugin(ScrollTrigger);
const html = document.documentElement;
export const RM = html.classList.contains('rm');
export const LITE = html.classList.contains('lite');
export const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const isPortrait = () => innerWidth / innerHeight < 0.8 || innerWidth < 700;
export const E = { out: 'expo.out', io: 'power3.inOut', soft: 'power2.out' };
export { gsap, ScrollTrigger };

/* ---------------- Lenis ---------------- */
export let lenis: Lenis | null = null;
if (!RM) {
  lenis = new Lenis({ duration: 1.25, easing: (t) => 1 - Math.pow(1 - t, 4), orientation: 'vertical', gestureOrientation: 'vertical', smoothWheel: true, syncTouch: false });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
try { sessionStorage.setItem('d7-seen', '1'); } catch {}

/* ---------------- 目次 ---------------- */
const menu = document.querySelector<HTMLElement>('[data-menu]');
const openers = document.querySelectorAll<HTMLAnchorElement>('[data-menu-open]');
const closer = document.querySelector<HTMLAnchorElement>('[data-menu-close]');
let menuOpen = false;
function setMenu(open: boolean) {
  if (!menu || open === menuOpen) return;
  menuOpen = open;
  const rows = menu.querySelectorAll('.mn-list a');
  if (open) {
    menu.classList.add('open');
    lenis?.stop();
    if (RM) { gsap.set(menu, { clipPath: 'inset(0% 0% 0% 0%)' }); }
    else {
      gsap.fromTo(menu, { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1, ease: E.io });
      gsap.fromTo(rows, { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.1, ease: E.out, stagger: 0.05, delay: 0.35 });
    }
    setTimeout(() => closer?.focus({ preventScroll: true }), 50);
  } else {
    const done = () => { menu.classList.remove('open'); lenis?.start(); gsap.set(menu, { clearProps: 'clipPath' }); };
    if (RM) done();
    else gsap.to(menu, { clipPath: 'inset(0% 0% 0% 100%)', duration: 0.8, ease: E.io, onComplete: done });
    openers[0]?.focus({ preventScroll: true });
  }
}
openers.forEach((o) => o.addEventListener('click', (e) => { e.preventDefault(); setMenu(true); }));
closer?.addEventListener('click', (e) => { e.preventDefault(); setMenu(false); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
menu?.querySelectorAll<HTMLAnchorElement>('.mn-list a').forEach((a) => {
  a.addEventListener('pointerenter', () => {
    const k = a.dataset.mnPic;
    menu.querySelectorAll<HTMLElement>('[data-mn-img]').forEach((im) => im.classList.toggle('on', im.dataset.mnImg === k));
  });
  a.addEventListener('click', () => { if (a.getAttribute('href') === location.pathname) setMenu(false); });
});
if (location.hash === '#menu') { history.replaceState(null, '', location.pathname + location.search); }

/* ---------------- カーソル・磁力（PC） ---------------- */
const cur = document.querySelector<HTMLElement>('[data-cur]');
export const pointer = { x: innerWidth / 2, y: innerHeight / 2, active: false };
addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; }, { passive: true });
if (FINE && cur && !RM) {
  html.classList.add('has-cur');
  const label = cur.querySelector<HTMLElement>('[data-cur-l]')!;
  const xTo = gsap.quickTo(cur, 'x', { duration: 0.45, ease: 'power3' });
  const yTo = gsap.quickTo(cur, 'y', { duration: 0.45, ease: 'power3' });
  addEventListener('pointermove', (e) => { xTo(e.clientX); yTo(e.clientY); }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-cursor]');
    if (t) { label.textContent = t.dataset.cursor || ''; cur.classList.add('on'); } else cur.classList.remove('on');
  });
  addEventListener('pointerdown', () => cur.classList.add('down'));
  addEventListener('pointerup', () => cur.classList.remove('down'));
  document.addEventListener('pointerleave', () => gsap.to(cur, { opacity: 0, duration: 0.3 }));
  document.addEventListener('pointerenter', () => gsap.to(cur, { opacity: 1, duration: 0.3 }));

  document.querySelectorAll<HTMLElement>('[data-magnet]').forEach((el) => {
    const mx = gsap.quickTo(el, 'x', { duration: 0.8, ease: 'elastic.out(1, 0.5)' });
    const my = gsap.quickTo(el, 'y', { duration: 0.8, ease: 'elastic.out(1, 0.5)' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      mx((e.clientX - (r.left + r.width / 2)) * 0.14);
      my((e.clientY - (r.top + r.height / 2)) * 0.14);
    });
    el.addEventListener('pointerleave', () => { mx(0); my(0); });
  });
}

/* ---------------- 写真の光: PC はカーソル、SP は指とスクロール ---------------- */
const plates = [...document.querySelectorAll<HTMLElement>('.plate')].filter((p) => p.querySelector('.lit'));
if (!RM) {
  plates.forEach((p) => {
    p.addEventListener('pointermove', (e) => {
      const r = p.getBoundingClientRect();
      p.style.setProperty('--lx', `${((e.clientX - r.left) / r.width) * 100}%`);
      p.style.setProperty('--ly', `${((e.clientY - r.top) / r.height) * 100}%`);
    }, { passive: true });
  });
}

/* ---------------- 映像: 近づいたら読み込み、画面外では止める ---------------- */
export function srcFor(v: HTMLVideoElement) { return isPortrait() || innerWidth < 900 ? v.dataset.spsrc! : v.dataset.pcsrc!; }
const loops = document.querySelectorAll<HTMLVideoElement>('video[data-loop]');
if (!RM && !LITE) {
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target as HTMLVideoElement;
    if (e.isIntersecting) {
      if (!v.src) { v.src = srcFor(v); v.addEventListener('playing', () => v.classList.add('ready'), { once: true }); }
      v.play().catch(() => {});
    } else if (v.src) v.pause();
  }), { rootMargin: '200px 0px' });
  loops.forEach((v) => io.observe(v));
}

/* ---------------- 写真が開く（アパーチャ）・視差 ---------------- */
if (!RM) {
  document.querySelectorAll<HTMLElement>('[data-aperture]').forEach((el) => {
    const img = el.querySelector('img');
    gsap.fromTo(el, { clipPath: 'inset(14% 10% 14% 10%)' }, { clipPath: 'inset(0% 0% 0% 0%)', ease: 'none', scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 30%', scrub: 0.8 } });
    if (img) gsap.fromTo(img, { scale: 1.22 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: 0.8 } });
  });
  // 罫線は左から引かれる
  document.querySelectorAll<HTMLElement>('.rule, [data-rule]').forEach((r) => {
    gsap.fromTo(r, { scaleX: 0 }, { scaleX: 1, duration: 1.6, ease: E.out, scrollTrigger: { trigger: r, start: 'top 92%', once: true } });
  });
  // 見出しの番号・和文: 線が伸びてから文字が現れる（マスク）
  document.querySelectorAll<HTMLElement>('.sec-h').forEach((h) => {
    const kids = h.children;
    gsap.fromTo(kids, { clipPath: 'inset(0 0 100% 0)', y: 18 }, { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 1.3, ease: E.out, stagger: 0.09, scrollTrigger: { trigger: h, start: 'top 88%', once: true } });
  });
  document.querySelectorAll<HTMLElement>('[data-rise]').forEach((el) => {
    gsap.fromTo(el, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 1.3, ease: E.out, scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
  });
  // フッターの TRUNK: 一文字ずつ下から
  const fw = document.querySelectorAll<HTMLElement>('[data-ft-word] span');
  if (fw.length) gsap.fromTo(fw, { yPercent: 105 }, { yPercent: 0, duration: 1.6, ease: E.out, stagger: 0.07, scrollTrigger: { trigger: '[data-ft-word]', start: 'top 92%', once: true } });
}

/* ---------------- ページ間で写真がつながる（文書間 View Transition） ---------------- */
// 遷移元: 押した写真に名前を付ける
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-vt]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const target = (a.dataset.vtEl ? document.querySelector<HTMLElement>(a.dataset.vtEl) : a.querySelector<HTMLElement>('img')) ?? null;
  document.querySelectorAll<HTMLElement>('[data-vt-on]').forEach((x) => { x.style.viewTransitionName = ''; delete x.dataset.vtOn; });
  if (target && a.dataset.vt) { target.style.viewTransitionName = 'photo'; target.dataset.vtOn = '1'; }
});
// 戻ったとき（bfcache）に名前を外す
addEventListener('pageshow', () => document.querySelectorAll<HTMLElement>('[data-vt-on]').forEach((x) => { x.style.viewTransitionName = ''; delete x.dataset.vtOn; }));
/* ヘッダー: 読み進める（下へ）ときは隠れ、戻る（上へ）と現れる。本文と重ならない */
{
  const hd = document.querySelector<HTMLElement>('[data-hd]');
  let lastY = scrollY, hidden = false;
  const onScroll = () => {
    const y = scrollY, dy = y - lastY;
    if (Math.abs(dy) < 4) return;
    const hide = dy > 0 && y > innerHeight * 0.5 && !menuOpen;
    if (hide !== hidden && hd) { hidden = hide; hd.classList.toggle('hd-hide', hide); }
    lastY = y;
  };
  if (lenis) lenis.on('scroll', onScroll); else addEventListener('scroll', onScroll, { passive: true });
}

/* 画面の大きさが変わったら測り直す */
let rz = 0;
addEventListener('resize', () => { clearTimeout(rz); rz = window.setTimeout(() => ScrollTrigger.refresh(), 200); });
document.fonts?.ready.then(() => ScrollTrigger.refresh());

/* ---------------- 下層の見出し: 一文字ずつ、下から光が当たるように ---------------- */
if (!RM) {
  document.querySelectorAll<HTMLElement>('[data-ph]').forEach((ph) => {
    const cs = ph.querySelectorAll('.ph-c');
    gsap.fromTo(cs, { yPercent: 110, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 1.5, ease: E.out, stagger: 0.045, delay: 0.15 });
    gsap.fromTo(ph.querySelectorAll('.ph-l, .ph-row > *'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1.2, ease: E.out, stagger: 0.08, delay: 0.45 });
    // スクロールで大きな語がゆっくり流れる
    const en = ph.querySelector('.ph-en');
    if (en) gsap.to(en, { xPercent: -6, ease: 'none', scrollTrigger: { trigger: ph, start: 'top top', end: 'bottom top', scrub: 1 } });
  });
}
