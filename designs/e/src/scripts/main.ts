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
const writes = [...document.querySelectorAll<HTMLElement>('.sec-k, .sec-h h2, [data-write], .hero__h > span, .tl__h > span, .sk__h, .pg-h h1, .pg-k')];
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
  v.src = (pc ? v.dataset.pc : v.dataset.sp)!;
  v.preload = 'auto';
  v.addEventListener('playing', () => v.closest('figure')?.classList.add('is-playing'), { once: true });
  new IntersectionObserver(([e]) => {
    if (e!.isIntersecting) v.play().catch(() => {});
    else v.pause();
  }, { rootMargin: '80px' }).observe(v);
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
  seeBtn?.setAttribute('aria-pressed', String(open));
  if (seeBtn) seeBtn.textContent = open ? '見立てを閉じる' : 'この髪の見立てを見る';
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
  quiet.alpha = 0;
  quiet.prog = 1;
  quiet.tone = 1;
  if (!motion) {
    chart.prog = 1;
    chart.tone = 1;
    heroWrites.forEach((el) => el.classList.add('is-w'));
    setChart(false);
    return;
  }
  const seen = d.classList.contains('seen');
  try { sessionStorage.setItem('e7-seen', '1'); } catch {}
  gsap.set(chartImg, { opacity: 0, scale: 1.035 });
  heroWrites.forEach((el, i) => setTimeout(() => el.classList.add('is-w'), (seen ? 0 : 300) + i * 260));
  const ready = Promise.all([
    document.fonts?.ready,
    (chartImg as HTMLImageElement).complete ? null : new Promise((r) => { chartImg.addEventListener('load', r, { once: true }); chartImg.addEventListener('error', r, { once: true }); }),
  ]);
  let done = false;
  const reveal = (fast: boolean) => {
    if (done) return;
    done = true;
    gsap.killTweensOf(chart);
    const tl = gsap.timeline({ onUpdate: dirty });
    tl.to(chart, { prog: 1, duration: fast ? 0.25 : 0.4, ease: 'power1.out' })
      .to(chartImg, { opacity: 1, scale: 1, duration: fast ? 0.5 : 0.9, ease: 'power2.out' }, fast ? 0 : 0.15)
      .to(chart, { tone: 1, duration: 0.45, ease: 'none' }, fast ? 0.1 : 0.35)
      .call(() => { live.cut = performance.now(); }, [], fast ? 0.4 : 0.9);
  };
  const skip = () => reveal(true);
  addEventListener('pointerdown', skip, { once: true });
  // 読み込みに合わせて描く（初回 1.5 秒で 85%、準備ができたら残り。最長 2.2 秒）
  const first = gsap.to(chart, { prog: 0.85, duration: seen ? 0.5 : 1.5, ease: 'power1.inOut', onUpdate: dirty });
  await Promise.race([Promise.all([ready, first.then()]), new Promise((r) => setTimeout(r, seen ? 900 : 2200))]);
  removeEventListener('pointerdown', skip);
  reveal(seen);
}
opening();

// ハサミが一度だけ切るラインを進む → 説明の線が消える → 静かなカルテ（光がときどき毛流れをすべる）
if (chart && quiet && motion) {
  Promise.all([import('./ink/stroke'), import('./ink/drawings')]).then(([S, D]) => {
    const snips = [S.prepDrawing(D.snip(1)), S.prepDrawing(D.snip(0.15))];
    let cut: ReturnType<typeof S.prep> | null = null;
    let quieted = false;
    ink.overlays.push((ctx) => {
      if (live.cut < 0) return;
      const now = performance.now();
      const T = now - live.cut;
      // 1) 切る（2.2 秒）
      if (T < 2600 && live.open) {
        const pl = ink.place(chart);
        if (!pl) return;
        const { pd, o } = pl;
        const c = chart.clip!.getBoundingClientRect();
        ctx.save();
        ctx.beginPath();
        ctx.rect(c.left, c.top, c.width, c.height);
        ctx.clip();
        if (!cut) cut = { ...pd.s[D.HAIR_CUT]!, dash: 0 };
        const ct = Math.min(1, Math.max(0, T / 2200));
        const e = ct < 0.5 ? 2 * ct * ct : 1 - (-2 * ct + 2) ** 2 / 2;
        ctx.fillStyle = '#d9603f';
        S.drawStroke(ctx, cut, { ...o, lw: o.lw * 1.2, prog: e, boil: -1, amp: 0 });
        if (ct < 1) {
          const L = cut.len * e;
          let i = 1;
          while (i < cut.c.length - 1 && cut.c[i]! < L) i++;
          const x = o.ox + cut.x[i]! * o.sc;
          const y = o.oy + cut.y[i]! * o.sc;
          const ang = Math.atan2(cut.y[i]! - cut.y[i - 1]!, cut.x[i]! - cut.x[i - 1]!);
          const sp = snips[Math.floor(T / 130) % 2]!;
          const so = { ox: x, oy: y, sc: o.sc * 1.5, lw: o.lw * 0.9, prog: 1, boil: ink.boil % 3, amp: 0.5, rot: ang, cx: 0, cy: 0 };
          ctx.fillStyle = 'rgba(43,36,28,.38)';
          S.PEN.shadow = true;
          S.drawDrawing(ctx, sp, { ...so, lw: so.lw + 2 });
          S.PEN.shadow = false;
          ctx.fillStyle = '#fffaf1';
          S.drawDrawing(ctx, sp, so);
        }
        ctx.restore();
        ink.dirty = true;
        return;
      }
      if (!quieted) {
        quieted = true;
        setChart(false, 0.9);
        live.t0 = now;
      }
      // 2) 静かなカルテ：6 秒に一度、光が毛流れをすべる
      if (live.open) return;
      const pl = ink.place(quiet);
      if (!pl) return;
      const { pd, o } = pl;
      const t = ((now - live.t0) % 6000) / 6000;
      const c = quiet.clip!.getBoundingClientRect();
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.left, c.top, c.width, c.height);
      ctx.clip();
      ctx.globalAlpha = quiet.alpha;
      ctx.fillStyle = '#fffaf1';
      [0, 1].forEach((k) => {
        const p = t * 2.2 - 0.3 - k * 0.25;
        if (p <= 0.02 || p > 1.25) return;
        S.drawStroke(ctx, pd.s[k]!, { ...o, lw: o.lw * 2.2, from: Math.max(0.001, p - 0.28), prog: Math.min(1, p), boil: -1, amp: 0 });
      });
      ctx.restore();
      ink.dirty = true;
    });
  });
}
seeBtn?.addEventListener('click', () => setChart(!live.open));
const fig = document.querySelector<HTMLElement>('.hero__chart');
if (fig && fine && motion) {
  fig.addEventListener('pointerenter', () => { if (live.cut > 0 && performance.now() - live.cut > 2600 && !live.open) setChart(true); });
  fig.addEventListener('pointerleave', () => { if (live.cut > 0 && performance.now() - live.cut > 2600 && live.open) setChart(false); });
}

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
  chips.forEach((c) => c.addEventListener('click', () => pick(c.dataset.styleChip!)));
  pick('all', false);
  ScrollTrigger.create({ trigger: wk, start: 'top 80%', once: true, onEnter: () => pick('all', false) });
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
