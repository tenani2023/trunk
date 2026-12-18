/**
 * D — TITLE SEQUENCE の動き（全ページ共通）。
 *  - 慣性スクロール（Lenis）＋ ScrollTrigger。映写の層（gl.ts）を同じ時計（gsap.ticker）で回す。
 *  - シャッター: 初回のトップは「映写機の立ち上がり」（実際の読み込みと連動・タップで飛ばせる）、
 *    ページ間は黒い上下の板が閉じる「カット」。事例の写真は画面いっぱいへ寄る「プッシュ・イン」で次のページへ。
 *  - 文字: 字の分割（rise / type / stretch）、行のワイプ、数字の回転、写真のシャッター開き。
 *  - PC: ファインダーのカーソル（VIEW / DRAG / 予約、リンクには枠が合焦）、磁力のあるボタン。
 *  - 動き抑制: 何もしない（静的版）。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { startGL } from './gl';
import { tc } from '~/lib/film';
import { split, type Ctx } from './split';

gsap.registerPlugin(ScrollTrigger);
const root = document.documentElement;
const rm = root.classList.contains('rm');
const touch = matchMedia('(hover: none), (pointer: coarse)').matches;
const q = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T & Element>(s) as T | null;
const qa = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll(s)] as T[];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
try { sessionStorage.setItem('d-seen', '1'); } catch {}

const ctx: Ctx = { lenis: null, gl: null, rm, touch };

// ---------------------------------------------------------------- 出現の型
function fx(el: HTMLElement) {
  const kind = el.dataset.fx;
  const st = { trigger: el, start: el.dataset.fxStart ?? 'top 86%', once: true };
  const delay = parseFloat(el.dataset.fxDelay ?? '0');
  if (kind === 'rise') {
    const ch = split(el);
    gsap.from(ch, { yPercent: 115, rotate: 6, duration: 1.1, ease: 'expo.out', stagger: Math.min(0.035, 0.6 / ch.length), delay, scrollTrigger: st });
  } else if (kind === 'type') {
    const ch = split(el);
    gsap.from(ch, { opacity: 0, duration: 0.01, stagger: Math.min(0.03, 1.2 / ch.length), delay, ease: 'none', scrollTrigger: st });
  } else if (kind === 'stretch') {
    const ch = split(el);
    gsap.from(ch, { fontStretch: '62%', opacity: 0, xPercent: -30, duration: 1.3, ease: 'expo.out', stagger: 0.05, delay, scrollTrigger: st });
  } else if (kind === 'wipe') {
    gsap.fromTo(el, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 1.1, ease: 'expo.inOut', delay, scrollTrigger: st });
  } else if (kind === 'line') {
    gsap.fromTo(el, { scaleX: 0 }, { scaleX: 1, duration: 1.2, ease: 'expo.inOut', delay, scrollTrigger: st });
  } else if (kind === 'shutter') {
    // 写真が上下からスリット状に開く（GL では縁に光の線）
    gsap.fromTo(el, { '--rv': 0, '--z': 1.25 }, { '--rv': 1, '--z': 1, duration: 1.4, ease: 'expo.inOut', delay, scrollTrigger: { ...st, onEnter: () => ctx.gl?.flash(0.35) } });
  } else if (kind === 'count') {
    const to = parseFloat(el.dataset.count ?? el.textContent!.replace(/[^\d.]/g, ''));
    const fmt = (v: number) => (el.dataset.yen ? `¥${Math.round(v).toLocaleString('ja-JP')}${el.dataset.from ? '〜' : ''}` : String(Math.round(v)));
    const o = { v: 0 };
    // 画面に入るまでは最終の値のまま（読めない ¥0 を見せない）。入った瞬間に 0 から回る
    gsap.to(o, { v: to, duration: 1.6, ease: 'expo.out', delay, immediateRender: false, scrollTrigger: { ...st, onEnter: () => { o.v = 0; } }, onUpdate: () => { el.textContent = fmt(o.v); } });
  } else if (kind === 'up') {
    gsap.from(el, { y: 40, opacity: 0, duration: 1.2, ease: 'expo.out', delay, scrollTrigger: st });
  }
}

// ---------------------------------------------------------------- シャッター
const shutter = q('[data-shutter]')!;
const shT = q('.sh-t', shutter)!, shB = q('.sh-b', shutter)!, shHud = q('.sh-hud', shutter)!, slit = q('.sh-slit', shutter)!;
const shN = q('[data-sh-n]', shutter)!, shTc = q('[data-sh-tc]', shutter)!, shTo = q('[data-sh-to]', shutter)!;
root.classList.add('shutter-js');

const reelOf = (path: string) => {
  const list: [string, string, string][] = [['/works', '01', 'Scenes'], ['/staff', '02', 'Cast'], ['/menu', '03', 'Programme'], ['/journal', '04', 'Notes'], ['/salon', '05', 'Location'], ['/reserve', '06', 'Reserve']];
  return list.find(([p]) => path === p || path.startsWith(p + '/')) ?? ['/', '00', 'Opening'];
};

async function openShutter(boot: boolean) {
  if (!root.classList.contains('shut')) return;
  shutter.classList.add('busy');
  if (boot) {
    // 映写機の立ち上がり: 実際の読み込み（字・最初の写真）に合わせて数字が進む。タップで飛ばせる
    let skip = false;
    shutter.addEventListener('pointerdown', () => (skip = true), { once: true });
    gsap.to(shHud, { opacity: 1, duration: 0.4 });
    const first = q<HTMLImageElement>('[data-op] .plate img');
    const tasks = [document.fonts.ready, first ? (first.complete ? Promise.resolve() : new Promise((r) => { first.addEventListener('load', r, { once: true }); first.addEventListener('error', r, { once: true }); })) : Promise.resolve()];
    let done = 0; tasks.forEach((t) => t.then(() => done++));
    const t0 = performance.now();
    let shown = 0;
    await new Promise<void>((res) => {
      const tick = () => {
        const el = (performance.now() - t0) / 1000;
        const real = done / tasks.length;
        const target = Math.min(real * 0.7 + Math.min(el / 1.1, 1) * 0.3, real < 1 ? 0.9 : 1);
        shown += (target - shown) * 0.16;
        gsap.set(slit, { opacity: 1, scaleX: shown });
        shN.textContent = String(Math.min(100, Math.round(shown * 100))).padStart(2, '0');
        shTc.textContent = tc(el);
        if (skip || (shown > 0.97 && el > 0.6) || el > 2.0) return res();
        requestAnimationFrame(tick);
      };
      tick();
    });
    shN.textContent = '100';
    await gsap.timeline()
      .to(shHud, { opacity: 0, duration: skip ? 0.1 : 0.25 })
      .to(slit, { opacity: 1, scaleX: 1, duration: skip ? 0.1 : 0.25, ease: 'expo.out' }, '<')
      .add(() => ctx.gl?.flash(0.9))
      .to(shT, { yPercent: -101, duration: 1.1, ease: 'expo.inOut' }, '>-0.02')
      .to(shB, { yPercent: 101, duration: 1.1, ease: 'expo.inOut' }, '<')
      .to(slit, { opacity: 0, duration: 0.5 }, '<0.15');
  } else {
    const first = q<HTMLImageElement>('main .plate img');
    if (first && !first.complete) await Promise.race([new Promise((r) => first.addEventListener('load', r, { once: true })), sleep(450)]);
    await gsap.timeline().add(() => ctx.gl?.flash(0.5))
      .to(shT, { yPercent: -101, duration: 0.8, ease: 'expo.inOut' })
      .to(shB, { yPercent: 101, duration: 0.8, ease: 'expo.inOut' }, '<');
  }
  root.classList.remove('shut', 'boot');
  shutter.classList.remove('busy');
  gsap.set([shT, shB], { clearProps: 'transform' });
  gsap.set(slit, { clearProps: 'all' });
}

let leaving = false;
async function cutTo(url: string, label: [string, string, string]) {
  if (leaving) return; leaving = true;
  try { sessionStorage.setItem('d-cut', '1'); } catch {}
  ctx.lenis?.stop();
  shN.textContent = label[1]; shTo.textContent = `Cut to — ${label[2]}`; shTc.textContent = tc(scrollY / 200);
  gsap.set(shHud, { opacity: 0 });
  shutter.style.visibility = 'visible'; shutter.classList.add('busy');
  await gsap.timeline()
    .fromTo(shT, { yPercent: -101 }, { yPercent: 0, duration: 0.55, ease: 'expo.inOut' })
    .fromTo(shB, { yPercent: 101 }, { yPercent: 0, duration: 0.55, ease: 'expo.inOut' }, '<')
    .add(() => ctx.gl?.flash(0.6), '-=0.08')
    .to(shHud, { opacity: 1, duration: 0.2 }, '-=0.05');
  location.href = url;
}

/** 事例の写真が画面いっぱいまで寄ってから、次のページへ（次のページは同じ写真で始まる） */
async function pushIn(a: HTMLAnchorElement, plate: HTMLElement) {
  if (leaving) return; leaving = true;
  const img = plate.querySelector('img')!;
  const r = plate.getBoundingClientRect();
  try { sessionStorage.setItem('d-cut', 'push'); } catch {}
  ctx.lenis?.stop();
  const ov = document.createElement('div');
  ov.className = 'push';
  ov.style.cssText = `position:fixed;z-index:99;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;overflow:hidden;background:#000`;
  const im = new Image(); im.src = img.currentSrc || img.src; im.alt = '';
  im.style.cssText = `width:100%;height:100%;object-fit:cover;object-position:${plate.dataset.focus ?? '50% 40%'}`;
  ov.append(im); document.body.append(ov);
  ctx.gl?.flash(0.4);
  // 行き先の事例ページは PC で写真が左の 5/11 列にある。そこへ寄せて、つなぎ目を合わせる
  const w = innerWidth >= 1024 && a.pathname.startsWith('/works/') ? innerWidth * 5 / 11 : innerWidth;
  await gsap.to(ov, { left: 0, top: 0, width: w, height: innerHeight, duration: 0.75, ease: 'expo.inOut' });
  location.href = a.href;
}

function wireLinks() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || a.target || a.hasAttribute('download') || a.hasAttribute('data-menu-open') || a.hasAttribute('data-menu-close')) return;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname && u.hash) {
      const t = u.hash.length > 1 ? document.getElementById(decodeURIComponent(u.hash.slice(1))) : null;
      if (t) { e.preventDefault(); closeIndex(); ctx.lenis ? ctx.lenis.scrollTo(t, { offset: -8, duration: 1.4 }) : t.scrollIntoView(); }
      return;
    }
    e.preventDefault();
    const plate = a.hasAttribute('data-push') ? a.querySelector<HTMLElement>('.plate') : null;
    if (plate && !touch) pushIn(a, plate);
    else if (plate && touch) pushIn(a, plate);
    else cutTo(u.href, reelOf(u.pathname) as [string, string, string]);
  });
  addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    leaving = false; document.querySelector('.push')?.remove();
    gsap.set([shT, shB], { clearProps: 'all' }); gsap.set(shHud, { opacity: 0 });
    shutter.style.visibility = ''; shutter.classList.remove('busy'); root.classList.remove('shut');
    ctx.lenis?.start();
  });
}

// ---------------------------------------------------------------- 目次
const idx = q('[data-index]')!;
let idxOpen = false;
function openIndex() {
  if (idxOpen) return; idxOpen = true;
  idx.classList.add('open'); ctx.lenis?.stop();
  q('[data-menu-open]')?.setAttribute('aria-expanded', 'true');
  const [t, b] = qa('.idx-shade i', idx);
  gsap.timeline()
    .fromTo(t!, { scaleY: 0, transformOrigin: 'top' }, { scaleY: 1, duration: 0.6, ease: 'expo.inOut' })
    .fromTo(b!, { scaleY: 0, transformOrigin: 'bottom' }, { scaleY: 1, duration: 0.6, ease: 'expo.inOut' }, '<')
    .fromTo(qa('.idx-list a', idx), { clipPath: 'inset(0 0 100% 0)', y: 30 }, { clipPath: 'inset(0 0 0% 0)', y: 0, duration: 0.9, ease: 'expo.out', stagger: 0.05 }, '-=0.25')
    .fromTo(qa('.idx-top, .idx-foot', idx), { opacity: 0 }, { opacity: 1, duration: 0.4 }, '<');
  ctx.gl?.flash(0.3);
  q<HTMLElement>('.idx-list a', idx)?.focus({ preventScroll: true });
}
function closeIndex() {
  if (!idxOpen) return; idxOpen = false;
  q('[data-menu-open]')?.setAttribute('aria-expanded', 'false');
  const [t, b] = qa('.idx-shade i', idx);
  gsap.timeline({ onComplete: () => { idx.classList.remove('open'); ctx.lenis?.start(); if (location.hash === '#index') history.replaceState(null, '', location.pathname); } })
    .to(qa('.idx-list a, .idx-top, .idx-foot', idx), { opacity: 0, duration: 0.25 })
    .to(t!, { scaleY: 0, transformOrigin: 'top', duration: 0.55, ease: 'expo.inOut' })
    .to(b!, { scaleY: 0, transformOrigin: 'bottom', duration: 0.55, ease: 'expo.inOut' }, '<')
    .set(qa('.idx-list a, .idx-top, .idx-foot', idx), { clearProps: 'opacity' });
}
function wireIndex() {
  q('[data-menu-open]')?.addEventListener('click', (e) => { e.preventDefault(); openIndex(); });
  q('[data-menu-close]')?.addEventListener('click', (e) => { e.preventDefault(); closeIndex(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') closeIndex(); });
  if (location.hash === '#index') openIndex();
  const pics = qa<HTMLImageElement>('.idx-pics img', idx);
  qa<HTMLElement>('.idx-list a', idx).forEach((a) => a.addEventListener('pointerenter', () => {
    pics.forEach((p) => p.classList.toggle('on', p.dataset.i === a.dataset.idx));
  }));
}

// ---------------------------------------------------------------- ファインダーのカーソル・磁力
function cursor() {
  const af = q('[data-af-cursor]')!, label = q('[data-af-l]')!;
  const [tl, tr, bl, br] = qa('.c', af), dot = q('.dot', af)!;
  root.classList.add('has-af');
  const m = { x: innerWidth / 2, y: innerHeight / 2 };
  const box = { x: m.x - 11, y: m.y - 11, w: 22, h: 22 };
  let target: { x: number; y: number; w: number; h: number } | null = null;
  let lockEl: HTMLElement | null = null, mode = '';
  addEventListener('pointermove', (e) => { m.x = e.clientX; m.y = e.clientY; }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    const el = (e.target as Element).closest?.('[data-cursor], [data-af], a, button') as HTMLElement | null;
    lockEl = null; mode = ''; label.textContent = '';
    if (!el) return;
    const c = el.dataset.cursor ?? el.closest<HTMLElement>('[data-cursor]')?.dataset.cursor;
    if (c === 'view') { mode = 'view'; label.textContent = 'View'; }
    else if (c === 'drag') { mode = 'drag'; label.textContent = 'Drag ←→'; }
    else if (c === 'book') { mode = 'book'; label.textContent = '予約について'; }
    else { lockEl = el; }
  });
  const size: Record<string, [number, number]> = { view: [96, 96], drag: [150, 64], book: [132, 132] };
  gsap.ticker.add(() => {
    if (lockEl && lockEl.isConnected) {
      const r = lockEl.getBoundingClientRect();
      target = { x: r.left - 6, y: r.top - 4, w: r.width + 12, h: r.height + 8 };
    } else {
      const [w, h] = size[mode] ?? [22, 22];
      target = { x: m.x - w / 2, y: m.y - h / 2, w, h };
    }
    const k = 0.22;
    box.x += (target.x - box.x) * k; box.y += (target.y - box.y) * k; box.w += (target.w - box.w) * k; box.h += (target.h - box.h) * k;
    gsap.set(tl!, { x: box.x, y: box.y }); gsap.set(tr!, { x: box.x + box.w - 9, y: box.y });
    gsap.set(bl!, { x: box.x, y: box.y + box.h - 9 }); gsap.set(br!, { x: box.x + box.w - 9, y: box.y + box.h - 9 });
    gsap.set(dot, { x: m.x, y: m.y }); gsap.set(label, { x: box.x + box.w / 2, y: box.y + box.h + 8 });
  });
  qa('[data-magnetic]').forEach((el) => {
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'expo.out' }), yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'expo.out' });
    el.addEventListener('pointermove', (e) => { const r = el.getBoundingClientRect(); xTo((e.clientX - r.left - r.width / 2) * 0.3); yTo((e.clientY - r.top - r.height / 2) * 0.4); });
    el.addEventListener('pointerleave', () => { xTo(0); yTo(0); });
  });
}

// ---------------------------------------------------------------- HUD（章・タイムコード）
function hud() {
  const ch = q('[data-hud-ch]'), tcEl = q('[data-tc]');
  qa('[data-chapter]').forEach((s) => {
    if (!s.dataset.chapter || s.tagName === 'MAIN') return;
    ScrollTrigger.create({ trigger: s, start: 'top 50%', end: 'bottom 50%', onToggle: (self) => { if (self.isActive && ch) ch.textContent = s.dataset.chapter!; } });
  });
  let sc = false;
  gsap.ticker.add(() => {
    if (tcEl) tcEl.textContent = tc(scrollY / 160);
    const s = scrollY > 40 || root.dataset.page === 'paper'; if (s !== sc) { sc = s; root.classList.toggle('scrolled', s); }
  });
}

// ---------------------------------------------------------------- 横に流れるフィルム（ドラッグ型）
/** [data-reel] の横スクロール列: PC はドラッグ（慣性つき）、SP はそのままスワイプ。速度でコマが傾く */
function reels() {
  qa('[data-reel]').forEach((reel) => {
    const frames = qa('.plate', reel);
    const skTo = (v: number) => frames.forEach((f) => f.style.setProperty('--sk', String(v)));
    let last = reel.scrollLeft, sk = 0;
    reel.addEventListener('scroll', () => { const d = reel.scrollLeft - last; last = reel.scrollLeft; sk = Math.max(-7, Math.min(7, -d * 0.25)); ctx.gl?.setVelocity(d / 60); }, { passive: true });
    gsap.ticker.add(() => { if (Math.abs(sk) < 0.01) return; sk *= 0.88; skTo(sk); });
    if (touch) return;
    let down = false, x0 = 0, s0 = 0, v = 0, lx = 0, moved = 0;
    reel.addEventListener('pointerdown', (e) => { down = true; moved = 0; x0 = lx = e.clientX; s0 = reel.scrollLeft; v = 0; reel.classList.add('grab'); });
    addEventListener('pointermove', (e) => { if (!down) return; reel.scrollLeft = s0 - (e.clientX - x0); v = e.clientX - lx; lx = e.clientX; moved += Math.abs(v); });
    addEventListener('pointerup', () => {
      if (!down) return; down = false; reel.classList.remove('grab');
      const o = { v: -v * 1.6 };
      gsap.to(o, { v: 0, duration: 1.2, ease: 'power3.out', onUpdate: () => { reel.scrollLeft += o.v; } });
    });
    reel.addEventListener('click', (e) => { if (moved > 8) { e.preventDefault(); e.stopPropagation(); } }, true);
    reel.addEventListener('dragstart', (e) => e.preventDefault());
  });
}

// ---------------------------------------------------------------- ピン留めの横スクロール（トップの事例・スタッフの事例）
function pinStrip(sec: HTMLElement) {
  const track = q('[data-strip-track]', sec)!;
  const frames = qa('.plate', track), caps = qa('[data-skew]', track);
  const nEl = q('[data-strip-n]', sec), nFr = qa('.fr', track).length, nextEl = q('[data-strip-next]', sec);
  const titles = qa('.fr .fr-t', track).map((t) => t.textContent ?? '');
  const dist = () => Math.max(0, track.scrollWidth - innerWidth);
  const tw = gsap.to(track, {
    x: () => -dist(), ease: 'none',
    scrollTrigger: {
      trigger: sec, start: 'top top', end: () => '+=' + dist(), pin: true, scrub: 0.6, invalidateOnRefresh: true, anticipatePin: 1,
      onUpdate: (self) => {
        if (nEl && nFr) {
          const k = Math.min(nFr, Math.round(self.progress * (nFr - 1)) + 1);
          nEl.textContent = String(k).padStart(2, '0');
          if (nextEl) nextEl.textContent = k < nFr ? `次 — ${titles[k]}` : 'すべての事例へ →';
        }
        const v = self.getVelocity();
        const sk = Math.max(-9, Math.min(9, v / -220));
        frames.forEach((f) => gsap.to(f, { '--sk': sk, duration: 0.5, ease: 'power3.out', overwrite: true }));
        caps.forEach((c) => gsap.to(c, { skewX: sk * 0.6, duration: 0.5, ease: 'power3.out', overwrite: true }));
        ctx.gl?.setVelocity(v / 2500);
      },
    },
  });
  // PC: 列をつかんで引くと、ページのスクロールとして進む
  if (!touch) {
    let down = false, x0 = 0, y0 = 0, moved = 0;
    track.addEventListener('pointerdown', (e) => { down = true; x0 = e.clientX; y0 = scrollY; moved = 0; track.classList.add('grab'); });
    addEventListener('pointermove', (e) => { if (!down) return; const dx = e.clientX - x0; moved = Math.abs(dx); ctx.lenis?.scrollTo(y0 - dx * 1.4, { immediate: false, lerp: 0.2 }); });
    addEventListener('pointerup', () => { down = false; track.classList.remove('grab'); });
    track.addEventListener('click', (e) => { if (moved > 8) { e.preventDefault(); e.stopPropagation(); } }, true);
    track.addEventListener('dragstart', (e) => e.preventDefault());
  }
  return tw;
}

// ---------------------------------------------------------------- 下層のタイトルカード
/** 黒帯がスクロールで開いて全画面へ。写真は寄り、文字は少し遅れて上へ */
function slates() {
  qa('[data-slate]').forEach((sl) => {
    const lbs = qa('[data-slate-lb]', sl), ph = q('.plate', sl), tx = q('.sl-tx', sl);
    const st = { trigger: sl, start: 'top top', end: 'bottom 20%', scrub: 0.5 };
    if (lbs.length) gsap.to(lbs, { scaleY: 0, ease: 'power1.inOut', scrollTrigger: st });
    if (ph) gsap.fromTo(ph, { '--z': 1 }, { '--z': 1.18, ease: 'none', scrollTrigger: st });
    if (tx) gsap.to(tx, { yPercent: -18, ease: 'none', scrollTrigger: st });
  });
}

// ---------------------------------------------------------------- 写真が追従するリスト（PC）
function hoverImages() {
  if (touch) {
    qa('[data-notes] li a').forEach((a) => gsap.fromTo(a, { opacity: 0.35 }, { opacity: 1, ease: 'none', scrollTrigger: { trigger: a, start: 'top 88%', end: 'top 58%', scrub: true } }));
    return;
  }
  qa('[data-notes] li').forEach((li) => {
    const img = q<HTMLImageElement>('.nt-img', li);
    if (!img) return;
    const xTo = gsap.quickTo(img, 'x', { duration: 0.7, ease: 'expo.out' }), yTo = gsap.quickTo(img, 'y', { duration: 0.7, ease: 'expo.out' });
    const rTo = gsap.quickTo(img, 'rotate', { duration: 0.8, ease: 'expo.out' });
    let lx = 0;
    li.addEventListener('pointerenter', (e) => {
      gsap.set(img, { x: e.clientX + 40, y: e.clientY - img.offsetHeight / 2 });
      gsap.to(img, { opacity: 1, clipPath: 'inset(0% 0 0% 0)', duration: 0.7, ease: 'expo.out' });
      ctx.gl?.flash(0.15);
    });
    li.addEventListener('pointermove', (e) => { xTo(e.clientX + 40); yTo(e.clientY - img.offsetHeight / 2); rTo(Math.max(-10, Math.min(10, (e.clientX - lx) * 0.6))); lx = e.clientX; });
    li.addEventListener('pointerleave', () => gsap.to(img, { opacity: 0, clipPath: 'inset(50% 0 50% 0)', duration: 0.5, ease: 'expo.in' }));
  });
}

// ---------------------------------------------------------------- 起動
async function boot() {
  wireIndex();
  if (rm) return;
  wireLinks();
  const lenis = new Lenis({ lerp: 0.09, smoothWheel: true, wheelMultiplier: 0.95 });
  ctx.lenis = lenis;
  lenis.on('scroll', (l: Lenis) => { ScrollTrigger.update(); ctx.gl?.setVelocity(l.velocity / 40); });
  gsap.ticker.add((t) => { lenis.raf(t * 1000); ctx.gl?.render(t); });
  gsap.ticker.lagSmoothing(0);
  ctx.gl = startGL({ touch });
  if (!touch) cursor();
  // ページ固有
  const page = root.dataset.page;
  slates();
  hoverImages();
  // ピン留めは上から順に作る（後から作ったピンの余白が、先に作ったトリガーの位置を狂わせないように）
  if (page === 'home') { const h = await import('./home'); h.opening(ctx); h.prologue(ctx); }
  qa('[data-strip]').forEach((s) => pinStrip(s));
  if (page === 'home') { const h = await import('./home'); h.rest(ctx); }
  reels();
  qa('[data-fx]').forEach(fx);
  hud();
  qa('[data-par]').forEach((el) => gsap.fromTo(el, { yPercent: -parseFloat(el.dataset.par!) }, { yPercent: parseFloat(el.dataset.par!), ease: 'none', scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } }));
  qa<HTMLElement>('[data-wdth]').forEach((el) => gsap.fromTo(el, { fontStretch: '62%' }, { fontStretch: '125%', ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom 40%', scrub: true } }));
  document.fonts.ready.then(() => ScrollTrigger.refresh());
  addEventListener('load', () => { ctx.gl?.refresh(); ScrollTrigger.refresh(); });
  await openShutter(root.classList.contains('boot'));
  document.dispatchEvent(new CustomEvent('d:open'));
}
boot();
