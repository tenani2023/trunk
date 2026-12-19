/**
 * E案「HAND — 手の線」の動き。
 * 主役は線（scripts/ink）。ここでは、線をいつ描くか（オープニング・スクロール・ホバー・指）と、
 * 慣性スクロール・映像・メニュー・カーソルを受け持つ。
 */
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { ink, type Item } from './ink/layer';

gsap.registerPlugin(ScrollTrigger);
const d = document.documentElement;
const motion = d.classList.contains('motion');
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const isPC = () => innerWidth >= 900;
const page = d.dataset.page ?? '';
(window as unknown as { __HAND: boolean }).__HAND = true;
(window as unknown as { __ink: typeof ink }).__ink = ink;

ink.mount(motion);
ink.scan();
const dirty = () => (ink.dirty = true);

// ---------------------------------------------------------------- 慣性スクロール
let lenis: Lenis | null = null;
if (motion) {
  lenis = new Lenis({ lerp: 0.095, smoothWheel: true });
  lenis.on('scroll', () => {
    ScrollTrigger.update();
    dirty();
  });
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
addEventListener('scroll', dirty, { passive: true });
gsap.ticker.add(() => ink.tick(performance.now()));
document.fonts?.load('20px TrunkHand').then(dirty);

// ---------------------------------------------------------------- 線を描く
const durOf = (it: Item) => {
  const k = it.kind;
  if (k === 'underline') return 0.55;
  if (k === 'circle') return 0.75;
  if (k === 'arrow') return 0.6;
  if (k === 'frame') return 1.1;
  if (k.startsWith('miki')) return 1.6;
  if (k === 'route') return 1.8;
  if (k === 'flow') return 0.9;
  return 1.3;
};
export function draw(it: Item | undefined, to = 1, dur?: number, delay = 0) {
  if (!it) return;
  if (!motion) {
    it.prog = to;
    dirty();
    return;
  }
  gsap.to(it, { prog: to, duration: dur ?? (to === 0 ? 0.35 : durOf(it)), delay, ease: to === 0 ? 'power2.in' : 'power1.inOut', overwrite: true, onUpdate: dirty });
}
const byOn = (on: string) => ink.items.filter((i) => (i.el.dataset.inkOn ?? 'view') === on);

for (const it of byOn('view')) {
  if (!motion) continue;
  ScrollTrigger.create({ trigger: it.el, start: 'top 88%', once: true, onEnter: () => draw(it, 1, undefined, it.kind === 'flow' && it.el.closest('.pr__it') ? 0.08 * [...it.el.closest('ul')!.children].indexOf(it.el.closest('li')!) : 0) });
}
for (const it of byOn('hover')) {
  it.prog = 0;
  const host = it.el.closest<HTMLElement>('a, button, [data-ink-host]') ?? it.el.parentElement!;
  host.addEventListener('pointerenter', (e) => { if ((e as PointerEvent).pointerType === 'mouse') draw(it, 1); });
  host.addEventListener('pointerleave', (e) => { if ((e as PointerEvent).pointerType === 'mouse') draw(it, 0); });
  host.addEventListener('focus', () => draw(it, 1));
  host.addEventListener('blur', () => draw(it, 0));
}

// ---------------------------------------------------------------- 文字は「書かれる」（左から。縦組みは上から）
const writes = [...document.querySelectorAll<HTMLElement>('.sec-k, .sec-h h2, [data-write], .pg-h h1, .pg-k')];
writes.forEach((el) => el.classList.add('w'));
if (motion) {
  writes.forEach((el) => {
    if (el.closest('.hero')) return; // オープニングで書く
    ScrollTrigger.create({ trigger: el, start: 'top 90%', once: true, onEnter: () => el.classList.add('is-w') });
  });
} else writes.forEach((el) => el.classList.add('is-w'));

// ---------------------------------------------------------------- 映像（画面外では止める・省データ／動き抑制ではポスター）
const saveData = (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData;
document.querySelectorAll<HTMLVideoElement>('video[data-pc]').forEach((v) => {
  const pc = isPC();
  v.poster = (pc ? v.dataset.posterPc : v.dataset.posterSp) ?? v.poster;
  if (!motion || saveData) return;
  v.addEventListener('playing', () => v.closest('figure')?.classList.add('is-playing'), { once: true });
  // 近づいてから読み込む（最初の画面の転送量を増やさない）。画面外では止める
  new IntersectionObserver(([e]) => {
    if (e!.isIntersecting) {
      if (!v.src) { v.src = (pc ? v.dataset.pc : v.dataset.sp)!; v.preload = 'auto'; }
      v.play().catch(() => {});
    } else v.pause();
  }, { rootMargin: '300px' }).observe(v);
});

// ---------------------------------------------------------------- ロゴ
const logoIt = ink.items.find((i) => i.kind === 'logo');
if (logoIt) draw(logoIt, 1, 0.7, 0.05);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// ---------------------------------------------------------------- ヒーロー：映像の時間に合わせて、幹が風にあおられ → ぼさぼさ → 自分で切りそろえる
// 映像（10.6 秒の往復）：0〜2.6 静か／2.6〜6.8 髪が大きく舞う／6.8〜 落ち着く
const heroFilm = document.querySelector<HTMLElement>('[data-hero-film]');
const heroV = heroFilm?.querySelector('video');
const heroMiki = ink.items.find((i) => i.el.classList.contains('hero__miki'));
const wind = ink.items.find((i) => i.el.classList.contains('hero__wind'));
if (heroMiki) {
  if (!motion) ink.setPose(heroMiki, 'done');
  else {
    // 映像が無い・まだ読み込み中でも、同じ流れを時計で回す
    const t0 = performance.now();
    gsap.ticker.add(() => {
      const t = heroV && !heroV.paused && heroV.readyState >= 2 ? heroV.currentTime : ((performance.now() - t0) / 1000) % 10.64;
      const pose = t < 3.1 ? 'hero' : t < 6.8 ? 'wind' : t < 7.5 ? 'messy' : t < 8.7 ? 'snip' : 'done';
      ink.setPose(heroMiki, pose);
      // 風に押されて少しすべり、落ち着くと戻る
      const push = t < 3.1 ? 0 : t < 4.2 ? (t - 3.1) / 1.1 : t < 6.8 ? 1 : t < 7.6 ? 1 - (t - 6.8) / 0.8 : 0;
      heroMiki.dx = -push * 22;
      if (wind) {
        const w = t < 3.2 ? 0 : t < 4 ? (t - 3.2) / 0.8 : t < 6.2 ? 1 : t < 6.9 ? 1 - (t - 6.2) / 0.7 : 0;
        wind.prog = clamp01(w * 1.2);
        wind.alpha = clamp01(w * 1.5);
      }
    });
  }
}

// ---------------------------------------------------------------- 01 なぞって、切ってみる
const cutFig = document.querySelector<HTMLElement>('[data-cut]');
const strand = ink.items.find((i) => i.el.closest('[data-cut]') && i.kind === 'hair-quiet');
const tipIt = ink.items.find((i) => i.el.closest('[data-cut]') && i.kind === 'hair-tip');
const flipIt = ink.items.find((i) => i.el.closest('[data-cut]') && i.kind === 'hair-flip');
const cutMiki = ink.items.find((i) => i.el.classList.contains('cut__miki'));
const lockIt = ink.items.find((i) => i.kind === 'hair-lock');
const gapIt = ink.items.find((i) => i.kind === 'hair-gap');
const hintIt = ink.items.find((i) => i.kind === 'cut-hint');
let hintTl: gsap.core.Timeline | null = null;
[lockIt, gapIt, hintIt].forEach((i) => { if (i) { i.prog = 0; i.tone = i === gapIt ? 0 : 1; } });
if (lockIt) { lockIt.prog = 1; lockIt.alpha = 0; }
const cutMsg = document.querySelector<HTMLElement>('[data-cut-msg]');
const why = document.getElementById('why');
const groups = [1, 2, 3].map((k) => ink.items.find((i) => i.kind === `hair-${k}`));
groups.forEach((g) => { if (g) { g.prog = 0; g.tone = 1; } });
let cutDone = false;
function showWhy(k: number | null) {
  if (strand) gsap.to(strand, { alpha: k ? 0.25 : 1, duration: 0.35, onUpdate: dirty, overwrite: 'auto' });
  groups.forEach((g, i) => {
    if (!g) return;
    if (i + 1 === k) { g.prog = 0; g.alpha = 1; draw(g, 1, 0.55); } else draw(g, 0, 0.2);
  });
  why?.querySelectorAll<HTMLButtonElement>('[data-why]').forEach((b) => {
    const on = +b.dataset.why! === k;
    b.setAttribute('aria-selected', String(on));
    if (on) why.querySelector('.why__p')!.textContent = b.dataset.t ?? '';
  });
}
why?.querySelectorAll<HTMLButtonElement>('[data-why]').forEach((b) => b.addEventListener('click', () => showWhy(+b.dataset.why!)));
if (cutFig && strand && tipIt && flipIt) {
  [strand, tipIt, flipIt].forEach((i) => { i.tone = i === flipIt ? 0 : 1; i.prog = motion ? 0 : 1; });
  const strandEnd = strand.pd.span[0]![1];
  const say = (t: string) => { if (cutMsg) cutMsg.textContent = t; };
  // 見えてきたら：毛束が落ちて、肩で外へはねる（ここまでが「問題」）
  const showProblem = () => {
    if (!motion) { strand.prog = strandEnd; dirty(); return; }
    gsap.timeline({ onUpdate: dirty })
      .to(strand, { prog: strandEnd, duration: 0.9, ease: 'power1.in' })
      .to(tipIt, { prog: 1, duration: 0.2, ease: 'none' })
      .to(flipIt, { prog: 1, duration: 0.5, ease: 'power2.out' })
      .call(() => {
        cutFig.classList.add('is-ready');
        // 手本：毛先を横切る矢印が、切るまでくり返し描かれる
        if (hintIt && !cutDone) hintTl = gsap.timeline({ repeat: -1, repeatDelay: 0.6, onUpdate: dirty }).fromTo(hintIt, { prog: 0, alpha: 1 }, { prog: 1, duration: 0.9, ease: 'power1.inOut' }).to(hintIt, { alpha: 0, duration: 0.4 }, '+=0.4');
      });
  };
  if (motion) ScrollTrigger.create({ trigger: cutFig, start: 'top 70%', once: true, onEnter: showProblem });
  else { showProblem(); tipIt.prog = 1; flipIt.prog = 1; cutFig.classList.add('is-ready'); }
  const doCut = (good: boolean) => {
    if (cutDone) return;
    if (!good) {
      say('そこだと切りすぎ。もう少し下を。');
      ink.setPose(cutMiki, 'oops');
      setTimeout(() => !cutDone && ink.setPose(cutMiki, 'ruler'), 1400);
      return;
    }
    cutDone = true;
    cutFig.classList.add('is-cut');
    hintTl?.kill();
    if (hintIt) hintIt.alpha = 0;
    const tl = gsap.timeline({ onUpdate: dirty });
    // 切る印 → 毛先が毛束になって落ちる → はねが消える → 肩とのすき間
    tl.to(strand, { prog: strand.pd.span[1]![1], duration: 0.3 })
      .set([tipIt], { alpha: 0 })
      .set(lockIt ?? {}, { alpha: 1 })
      .to(lockIt ?? {}, { dy: 140, dx: -30, rot: 0.9, duration: 1.1, ease: 'power2.in' })
      .to(lockIt ?? {}, { alpha: 0, duration: 0.3 }, '-=0.3')
      .to(flipIt, { alpha: 0, duration: 0.5 }, '<-0.6')
      .to(gapIt ?? {}, { prog: 1, duration: 0.8 })
      .to(strand, { prog: 1, duration: 0.5 }, '<');
    if (!motion) { strand.prog = 1; tipIt.alpha = 0; flipIt.alpha = 0; if (gapIt) gapIt.prog = 1; }
    say('だから、少し手前で切る。');
    ink.setPose(cutMiki, 'cheerSay');
    setTimeout(() => ink.setPose(cutMiki, 'ruler'), 2600);
  };
  document.querySelector('[data-cut-btn]')?.addEventListener('click', () => doCut(true));
  // なぞる：指・マウスの線を描き、毛先（切る印の前後）を横切ったら切れる
  let path: { x: number; y: number }[] = [];
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }, c: [number, number], dd: [number, number]) => {
    const o = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    const C = { x: c[0], y: c[1] };
    const D = { x: dd[0], y: dd[1] };
    return o(a, b, C) !== o(a, b, D) && o(C, D, a) !== o(C, D, b);
  };
  const strandPts = (it: Item, k: number) => {
    const pl = ink.place(it);
    if (!pl) return [] as [number, number][];
    const s2 = pl.pd.s[k]!;
    const out: [number, number][] = [];
    for (let i = 0; i < s2.x.length; i += 2) out.push([pl.o.ox + s2.x[i]! * pl.o.sc, pl.o.oy + s2.y[i]! * pl.o.sc]);
    return out;
  };
  const test = () => {
    if (path.length < 2 || cutDone || !cutFig.classList.contains('is-ready')) return;
    const tip = [...strandPts(strand, 0).slice(-6), ...strandPts(tipIt, 0)];
    const upper = strandPts(strand, 0).slice(0, -6);
    for (let i = 1; i < path.length; i++) {
      for (let j = 1; j < tip.length; j++) if (seg(path[i - 1]!, path[i]!, tip[j - 1]!, tip[j]!)) return doCut(true);
      for (let j = 1; j < upper.length; j++) if (seg(path[i - 1]!, path[i]!, upper[j - 1]!, upper[j]!)) { path = []; return doCut(false); }
    }
  };
  cutFig.addEventListener('pointerdown', (e) => { path = [{ x: e.clientX, y: e.clientY }]; });
  cutFig.addEventListener('pointermove', (e) => {
    if (!path.length) return;
    path.push({ x: e.clientX, y: e.clientY });
    ink.pen(e.clientX, e.clientY);
    test();
  });
  addEventListener('pointerup', () => { path = []; });
  cutFig.addEventListener('pointercancel', () => { path = []; });
}

// ---------------------------------------------------------------- 写真の陰から幹がのぞく
for (const it of ink.items.filter((i) => i.el.dataset.inkOn === 'peek')) {
  const h = () => it.el.getBoundingClientRect().height;
  it.prog = 1;
  it.dy = motion ? h() + 10 : h() * 0.3;
  if (!motion) continue;
  ScrollTrigger.create({
    trigger: it.el.parentElement!, start: 'top 75%', once: true,
    onEnter: () => {
      gsap.timeline({ onUpdate: dirty, repeat: -1, repeatDelay: 2.2 })
        .to(it, { dy: h() * 0.58, duration: 0.5, ease: 'power2.out', delay: 0.3 })
        .to(it, { dy: h() * 0.3, duration: 0.5, ease: 'back.out(2)', delay: 0.6 })
        .to(it, { dy: h() * 0.3, duration: 1.6 })
        .to(it, { dy: h() + 10, duration: 0.4, ease: 'power2.in' });
    },
  });
}

// ---------------------------------------------------------------- スタッフ：幹が写真の下を歩いていく（スクロールに合わせて）
const walker = ink.items.find((i) => i.el.dataset.inkOn === 'walk');
if (walker) {
  walker.prog = 1;
  const box = walker.el.parentElement!;
  if (motion) {
    gsap.fromTo(walker, { dx: 0 }, { dx: () => box.getBoundingClientRect().width - walker.el.getBoundingClientRect().width, ease: 'none', onUpdate: dirty, scrollTrigger: { trigger: box, start: 'top bottom', end: 'bottom top', scrub: 0.6, invalidateOnRefresh: true } });
  } else walker.dx = 40;
}

// ---------------------------------------------------------------- サロン：地図の道を幹が歩く（7 秒で一巡、着いたら跳ねる）
const routeW = ink.items.find((i) => i.el.dataset.inkOn === 'route-walk');
if (routeW) {
  routeW.prog = 1;
  const map = routeW.el.parentElement!;
  import('./ink/drawings').then((D) => {
    const red = D.route.s.find((x) => x.c === 'red' && x.dash)!;
    const pts = red.p;
    const pos = (t: number) => {
      const f = t * (pts.length - 1);
      const i = Math.min(pts.length - 2, Math.floor(f));
      const k = f - i;
      return [pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * k, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * k] as const;
    };
    const place = (t: number) => {
      const r = map.getBoundingClientRect();
      const e = routeW.el.getBoundingClientRect();
      const [x, y] = pos(t);
      const sx = r.width / 400;
      routeW.dx = x * sx - e.width / 2 - (e.left - r.left);
      routeW.dy = y * sx - e.height - (e.top - r.top) + 4;
    };
    if (!motion) { place(1); ink.setPose(routeW, 'cheer'); dirty(); return; }
    const st = { t: 0 };
    gsap.timeline({ repeat: -1, onUpdate: () => { place(st.t); dirty(); } })
      .call(() => ink.setPose(routeW, 'walk'))
      .to(st, { t: 1, duration: 7, ease: 'none' })
      .call(() => ink.setPose(routeW, 'cheer'))
      .to(st, { t: 1, duration: 2 });
  });
}

// ---------------------------------------------------------------- 映像の帯：スクロールで映像がわずかに寄る
if (motion) {
  document.querySelectorAll<HTMLElement>('.sl__ph video').forEach((v) => {
    gsap.fromTo(v, { scale: 1.1 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: v.closest('figure'), start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}

// ---------------------------------------------------------------- 髪型のコラージュ・スタッフ：列ごとに違う速さ（PC）
if (motion && isPC()) {
  document.querySelectorAll<HTMLElement>('.col__it, .pp__it').forEach((li, i) => {
    gsap.fromTo(li, { y: (i % 3) * 40 + 20 }, { y: (i % 3) * -30, ease: 'none', scrollTrigger: { trigger: li.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}

// ---------------------------------------------------------------- 縦の目次（PC）：いまのページを赤ペンで囲む
// ---------------------------------------------------------------- カーソル（PC）：ペン先と手書きのラベル、通った跡
if (fine) {
  d.classList.add('fine');
  const dot = document.createElement('i');
  dot.className = 'cur';
  document.body.appendChild(dot);
  const qx = gsap.quickTo(dot, 'x', { duration: 0.18, ease: 'power3' });
  const qy = gsap.quickTo(dot, 'y', { duration: 0.18, ease: 'power3' });
  let lbl = '';
  addEventListener('pointermove', (e) => {
    qx(e.clientX);
    qy(e.clientY);
    if (motion) ink.pen(e.clientX, e.clientY);
    const t = (e.target as Element).closest?.<HTMLElement>('[data-cursor]');
    const s = t?.dataset.cursor ?? '';
    if (s !== lbl) {
      lbl = s;
      dot.classList.toggle('is-on', !!s);
      if (s) ink.label.s = s;
      gsap.to(ink.label, { a: s ? 1 : 0, duration: 0.25, onUpdate: dirty });
    }
    ink.label.x = e.clientX;
    ink.label.y = e.clientY;
  }, { passive: true });
  // 磁力のあるボタン
  document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach((b) => {
    const mx = gsap.quickTo(b, 'x', { duration: 0.5, ease: 'elastic.out(1, 0.5)' });
    const my = gsap.quickTo(b, 'y', { duration: 0.5, ease: 'elastic.out(1, 0.5)' });
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      mx((e.clientX - r.left - r.width / 2) * 0.3);
      my((e.clientY - r.top - r.height / 2) * 0.35);
      dirty();
    });
    b.addEventListener('pointerleave', () => { mx(0); my(0); });
  });
}

// ---------------------------------------------------------------- メニュー
const menu = document.getElementById('menu')!;
const openBtn = document.querySelector<HTMLElement>('[data-r5="menu-open"]')!;
const closeBtn = menu.querySelector<HTMLElement>('[data-r5="menu-close"]')!;
const menuMiki = ink.items.find((i) => i.el.dataset.inkOn === 'menu');
function openMenu(e?: Event) {
  e?.preventDefault();
  menu.hidden = false;
  requestAnimationFrame(() => menu.classList.add('is-open'));
  openBtn.setAttribute('aria-expanded', 'true');
  lenis?.stop();
  ink.cv.classList.add('is-top');
  if (menuMiki) { menuMiki.prog = 0; draw(menuMiki, 1, 1.1, 0.25); }
  closeBtn.focus();
}
function closeMenu() {
  menu.classList.remove('is-open');
  openBtn.setAttribute('aria-expanded', 'false');
  lenis?.start();
  if (menuMiki) draw(menuMiki, 0, 0.2);
  setTimeout(() => { menu.hidden = true; ink.cv.classList.remove('is-top'); dirty(); }, motion ? 420 : 0);
  openBtn.focus();
}
openBtn.addEventListener('click', openMenu);
closeBtn.addEventListener('click', closeMenu);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) closeMenu(); });

// ---------------------------------------------------------------- 予約の丸ボタン（SP）：ヒーローを過ぎたら出る、フッターでは隠れる
const fab = document.querySelector<HTMLElement>('.fab');
if (fab) {
  const foot = document.getElementById('footer')!;
  const upd = () => {
    const past = scrollY > innerHeight * 0.8;
    const atFoot = foot.getBoundingClientRect().top < innerHeight * 0.9;
    fab.classList.toggle('is-on', past && !atFoot);
  };
  addEventListener('scroll', upd, { passive: true });
  upd();
}

// ---------------------------------------------------------------- 下層：最初に描くもの
if (page !== 'top') {
  const firsts = ink.items.filter((i) => i.el.dataset.inkOn === 'first');
  firsts.forEach((it, i) => draw(it, 1, undefined, 0.25 + i * 0.25));
  document.querySelectorAll<HTMLElement>('.pg-h .w').forEach((el, i) => setTimeout(() => el.classList.add('is-w'), 120 + i * 220));
}

// 一覧：PC は行に触れると写真がペン先についてくる
const follow = document.querySelector<HTMLElement>('[data-follow]');
if (follow && fine && motion) {
  const pic = document.createElement('div');
  pic.className = 'follow';
  document.body.appendChild(pic);
  const fx = gsap.quickTo(pic, 'x', { duration: 0.6, ease: 'power3' });
  const fy = gsap.quickTo(pic, 'y', { duration: 0.6, ease: 'power3' });
  follow.querySelectorAll<HTMLElement>('[data-follow-img]').forEach((a) => {
    a.addEventListener('pointerenter', () => {
      const img = a.querySelector('img');
      pic.innerHTML = '';
      if (img) pic.appendChild(img.cloneNode(true));
      pic.classList.add('is-on');
    });
    a.addEventListener('pointerleave', () => pic.classList.remove('is-on'));
  });
  addEventListener('pointermove', (e) => { fx(e.clientX + 24); fy(e.clientY - 120); }, { passive: true });
}

addEventListener('load', () => { ScrollTrigger.refresh(); dirty(); });
