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
const writes = [...document.querySelectorAll<HTMLElement>('.sec-k, .sec-h h2, [data-write], .tl__h > span, .pg-h h1, .pg-k')];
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

// ---------------------------------------------------------------- オープニング＝カルテ（トップ）
// 読み込みに合わせて、紙の上にカルテを墨で描く → 写真が下から現れ、線が白くなる → ハサミが一度だけ切るラインを進む
// → 説明の線は消え、毛流れ 2 本と赤い線だけが残る（静かに、ときどき光がすべる）。2 回目は短縮、クリックで飛ばせる。
const logoIt = ink.items.find((i) => i.kind === 'logo');
const heroWrites = [...document.querySelectorAll<HTMLElement>('.hero .w')];
const chart = ink.items.find((i) => i.el.dataset.inkOn === 'chart');
const quiet = ink.items.find((i) => i.el.dataset.inkOn === 'quiet');
const chartImg = document.querySelector<HTMLElement>('.hero__img');
const seeBtn = document.querySelector<HTMLButtonElement>('.hero__see');
const live = { cut: -1, glide: false, t0: 0, open: true };
if (logoIt) draw(logoIt, 1, page === 'top' && motion ? 0.7 : 0.6, 0.05);

function setChart(open: boolean, dur = 0.6) {
  if (!chart || !quiet) return;
  live.open = open;
  if (!motion) {
    chart.alpha = open ? 1 : 0;
    quiet.alpha = open ? 0 : 1;
    dirty();
    return;
  }
  if (open) {
    chart.prog = 0;
    chart.alpha = 1;
    gsap.to(chart, { prog: 1, duration: 1.1, ease: 'power1.inOut', onUpdate: dirty, overwrite: true });
    gsap.to(quiet, { alpha: 0, duration: 0.4, onUpdate: dirty });
  } else {
    gsap.to(chart, { alpha: 0, duration: dur, ease: 'power1.in', onUpdate: dirty, overwrite: true });
    gsap.to(quiet, { alpha: 1, duration: dur, onUpdate: dirty });
  }
}

async function opening() {
  if (page !== 'top' || !chart || !quiet || !chartImg) return;
  chart.alpha = 0;
  chart.prog = 1;
  chart.tone = 1;
  quiet.tone = 1;
  quiet.alpha = 1;
  if (!motion) { quiet.prog = 1; ink.items.filter((i) => i.kind === 'hair-flip' || i.kind === 'hair-tip').forEach((i) => (i.alpha = 0)); d.classList.add('say-1', 'say-2'); dirty(); return; }
  quiet.prog = 0;
  const seen = d.classList.contains('seen');
  try { sessionStorage.setItem('e7-seen', '1'); } catch {}
  const img = chartImg as HTMLImageElement;
  const loaded = img.complete && img.naturalWidth > 0;
  gsap.set(chartImg, { opacity: loaded ? 1 : 0 });
  const ready = loaded ? Promise.resolve() : new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); setTimeout(r, 1500); });
  // 読み込みのあいだ：暗い板の上に一本目の毛束を描きはじめる → 写真が出たら、肩で外へはねる → 切る印 → はねが消える
  const flip = ink.items.find((i) => i.kind === 'hair-flip');
  const tip = ink.items.find((i) => i.kind === 'hair-tip');
  const strandEnd = quiet.pd.span[0]![1];
  gsap.to(quiet, { prog: strandEnd * 0.5, duration: seen ? 0.3 : 0.6, ease: 'power1.inOut', onUpdate: dirty });
  await ready;
  gsap.to(chartImg, { opacity: 1, duration: 0.25, ease: 'none' });
  const tl = gsap.timeline({ onUpdate: dirty, delay: seen ? 0 : 0.15 });
  // 1) 毛束が肩まで落ちる  2) 肩に当たって外へはねる（止まる）  3) 手前に切る印  4) 印より先が消える
  tl.to(quiet, { prog: strandEnd, duration: seen ? 0.3 : 0.6, ease: 'power1.in', overwrite: true });
  if (tip) { tip.tone = 1; tl.to(tip, { prog: 1, duration: seen ? 0.1 : 0.18, ease: 'none' }); tl.to({}, { duration: seen ? 0 : 0.25 }); }
  if (flip) { flip.tone = 0; tl.to(flip, { prog: 1, duration: seen ? 0.2 : 0.5, ease: 'power2.out' }); }
  tl.call(() => d.classList.add('say-1'));
  tl.to(quiet, { prog: quiet.pd.span[1]![1], duration: seen ? 0.2 : 0.35, ease: 'power1.inOut' }, seen ? '+=0.1' : '+=0.75');
  tl.to([tip, flip].filter(Boolean), { alpha: 0, duration: 0.6, ease: 'power1.in' }, '+=0.35');
  tl.call(() => d.classList.add('say-2'));
  tl.to(quiet, { prog: 1, duration: 0.5, ease: 'power1.inOut' });
  live.cut = performance.now();
}
opening();

// 「この髪の、切り方の理由」：番号の理由を選ぶと、その理由の線だけが写真の上に描かれる
const why = document.getElementById('why');
const groups = [1, 2, 3].map((k) => ink.items.find((i) => i.kind === `hair-${k}`));
groups.forEach((g) => { if (g) { g.prog = 0; g.tone = 1; } });
function showWhy(k: number | null) {
  if (!chart || !quiet) return;
  if (chart.alpha > 0) gsap.to(chart, { alpha: 0, duration: 0.3, onUpdate: dirty, overwrite: true });
  gsap.to(quiet, { alpha: k ? 0.2 : 1, duration: 0.35, onUpdate: dirty, overwrite: true });
  groups.forEach((g, i) => {
    if (!g) return;
    if (i + 1 === k) { g.prog = 0; g.alpha = 1; draw(g, 1, 0.55); }
    else draw(g, 0, 0.2);
  });
  why?.querySelectorAll<HTMLButtonElement>('[data-why]').forEach((b) => {
    const on = +b.dataset.why! === k;
    b.setAttribute('aria-selected', String(on));
    if (on) why.querySelector('.why__p')!.textContent = b.dataset.t ?? '';
  });
}
function openWhy(open: boolean) {
  if (!why) return;
  why.hidden = !open;
  seeBtn?.setAttribute('aria-expanded', String(open));
  d.classList.toggle('why-open', open);
  showWhy(open ? 1 : null);
  ScrollTrigger.refresh();
  dirty();
}
seeBtn?.addEventListener('click', () => openWhy(!!why?.hidden));
why?.querySelectorAll<HTMLButtonElement>('[data-why]').forEach((b) => b.addEventListener('click', () => showWhy(+b.dataset.why!)));
why?.querySelector('[data-why-close]')?.addEventListener('click', () => { openWhy(false); seeBtn?.focus(); });

// ---------------------------------------------------------------- 映像の帯：スクロールで映像がわずかに寄る
if (motion) {
  document.querySelectorAll<HTMLElement>('.tl__film video, .sl__ph video').forEach((v) => {
    gsap.fromTo(v, { scale: 1.1 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: v.closest('figure'), start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}

// ---------------------------------------------------------------- 髪型：髪型で選ぶ（赤ペンの丸＝いま選んでいる髪型）
const wk = document.querySelector<HTMLElement>('[data-wk]');
if (wk) {
  const chips = [...wk.querySelectorAll<HTMLButtonElement>('[data-style-chip]')];
  const items = [...wk.querySelectorAll<HTMLElement>('[data-style]')];
  const max = () => (isPC() ? 6 : 4);
  const more = wk.querySelector<HTMLAnchorElement>('[data-wk-more]');
  const pick = (id: string, anim = true) => {
    chips.forEach((c) => {
      const on = c.dataset.styleChip === id;
      c.setAttribute('aria-pressed', String(on));
      const ring = ink.get(c.querySelector('[data-ink]'));
      if (ring) draw(ring, on ? 1 : 0, on ? 0.6 : 0.2);
    });
    let n = 0;
    items.forEach((li) => {
      const show = (id === 'all' || li.dataset.style === id) && n < max();
      if (show) n++;
      li.hidden = !show;
      if (show && anim && motion) gsap.fromTo(li, { opacity: 0, x: 18 }, { opacity: 1, x: 0, duration: 0.5, delay: n * 0.05, ease: 'power2.out' });
    });
    const chip = chips.find((c) => c.dataset.styleChip === id);
    if (more && chip) {
      more.href = id === 'all' ? '/works' : `/works#s-${id}`;
      more.querySelector('span')!.textContent = id === 'all' ? `すべての髪型（${chip.dataset.n}件）` : `${chip.dataset.ja}をすべて見る（${chip.dataset.n}件）`;
    }
    ScrollTrigger.refresh();
    dirty();
  };
  chips.forEach((c) => c.addEventListener('click', () => { pick(c.dataset.styleChip!); try { sessionStorage.setItem('e7-style', c.dataset.styleChip!); } catch {} }));
  let st = 'all';
  try { st = sessionStorage.getItem('e7-style') || 'all'; } catch {}
  pick(chips.some((c) => c.dataset.styleChip === st) ? st : 'all', false);
  ScrollTrigger.create({ trigger: wk, start: 'top 80%', once: true, onEnter: () => pick(chips.find((c) => c.getAttribute('aria-pressed') === 'true')?.dataset.styleChip ?? 'all', false) });
}

// ---------------------------------------------------------------- スタッフ：写真は少し遅れてついてくる（PC）
if (motion && isPC()) {
  document.querySelectorAll<HTMLElement>('.pp__it').forEach((li, i) => {
    gsap.fromTo(li, { y: i % 2 ? 90 : 20 }, { y: i % 2 ? -20 : -40, ease: 'none', scrollTrigger: { trigger: li.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  });
}

// ---------------------------------------------------------------- このページの目次（PC・左端）：手描きの線がいまの位置まで伸び、いまの章を赤ペンで囲む
const idx = document.querySelector<HTMLElement>('[data-idx]');
if (idx) {
  const line = ink.get(idx.querySelector('.idx__line'));
  const links = [...idx.querySelectorAll<HTMLAnchorElement>('a')];
  const rings = links.map((a) => ink.get(a.querySelector('[data-ink]')));
  const secs = links.map((a) => document.querySelector<HTMLElement>(a.hash));
  let cur = -2;
  const upd = () => {
    const y = scrollY + innerHeight * 0.45;
    let k = -1;
    secs.forEach((s, i) => { if (s && s.offsetTop <= y) k = i; });
    const on = scrollY > innerHeight * 0.6;
    idx.classList.toggle('is-on', on);
    const al = on ? 1 : 0;
    if (line) line.alpha += (al - line.alpha) * 0.15;
    rings.forEach((r) => r && (r.alpha = line?.alpha ?? al));
    if (line) {
      const first = secs[0]?.offsetTop ?? 0;
      const last = secs[secs.length - 1]?.offsetTop ?? 1;
      const p = Math.max(0.02, Math.min(1, (y - first) / Math.max(1, last - first)));
      line.prog = motion ? line.prog + (p - line.prog) * 0.2 : p;
    }
    if (k !== cur) {
      if (rings[cur]) draw(rings[cur], 0, 0.2);
      cur = k;
      if (rings[cur]) draw(rings[cur], 1, 0.5);
      links.forEach((a, i) => a.toggleAttribute('aria-current', i === k));
    }
    dirty();
  };
  gsap.ticker.add(upd);
  links.forEach((a) => a.addEventListener('click', (e) => { const t = document.querySelector<HTMLElement>(a.hash); if (t && lenis) { e.preventDefault(); lenis.scrollTo(t, { offset: -80 }); } }));
}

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
