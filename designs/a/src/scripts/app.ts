// A「LIQUID」: サイト全体の動き。
//   慣性スクロール（Lenis）＋ ScrollTrigger、背面の WebGL（写真の板）、遷移の墨、カーソル、磁力、字の分割。
//   動き抑制（html.rm）では、目次とヘッダーだけを動かし、他は静的な版のまま。
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { Liquid } from './gl/liquid';
import { Ink } from './gl/ink';
import { carousel } from './carousel';
import { initHome } from './home';

const root = document.documentElement;
const RM = root.classList.contains('rm');
const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
const SP = matchMedia('(max-width: 767px)').matches;

export interface Ctx {
  gl: Liquid | null;
  lenis: Lenis | null;
  ticks: ((t: number) => void)[];
  vel: () => number;
  go: (href: string) => void;
  open: (a: HTMLAnchorElement) => void;
  RM: boolean;
  SP: boolean;
  FINE: boolean;
}

/* ---------- 目次（動き抑制でも動く） ---------- */
function initMenu(ctx: Partial<Ctx>) {
  const ov = document.querySelector<HTMLElement>('[data-menu]');
  const btn = document.querySelector<HTMLAnchorElement>('[data-menu-open]');
  if (!ov || !btn) return;
  const items = [...ov.querySelectorAll<HTMLElement>('[data-mi]')];
  const main = document.querySelector('main');
  let open = false;
  const show = () => {
    if (open) return;
    open = true;
    ov.classList.add('is-open');
    ov.setAttribute('aria-hidden', 'false');
    btn.setAttribute('aria-expanded', 'true');
    main?.setAttribute('inert', '');
    ctx.lenis?.stop();
    if (!RM) {
      const r = btn.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      gsap.fromTo(ov, { clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${Math.hypot(innerWidth, innerHeight) * 1.05}px at ${cx}px ${cy}px)`, duration: 0.95, ease: 'expo.inOut' });
      gsap.fromTo(items, { clipPath: 'inset(0 0 100% 0)', y: 26, x: -10 }, { clipPath: 'inset(0 0 0% 0)', y: 0, x: 0, duration: 0.9, ease: 'expo.out', stagger: 0.045, delay: 0.32 });
    }
    ov.querySelector<HTMLElement>('[data-mi]')?.focus({ preventScroll: true });
  };
  const hide = (instant = false) => {
    if (!open) return;
    open = false;
    btn.setAttribute('aria-expanded', 'false');
    ov.setAttribute('aria-hidden', 'true');
    main?.removeAttribute('inert');
    ctx.lenis?.start();
    const end = () => { ov.classList.remove('is-open'); gsap.set(ov, { clearProps: 'clipPath' }); };
    if (RM || instant) end();
    else {
      const r = btn.getBoundingClientRect();
      gsap.to(ov, { clipPath: `circle(0px at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)`, duration: 0.75, ease: 'expo.inOut', onComplete: end });
    }
    if (location.hash === '#menu') history.replaceState(null, '', location.pathname + location.search);
    btn.focus({ preventScroll: true });
  };
  btn.addEventListener('click', (e) => { e.preventDefault(); show(); });
  ov.querySelector('[data-menu-close]')?.addEventListener('click', (e) => { e.preventDefault(); hide(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  ov.addEventListener('click', (e) => { if ((e.target as Element).closest('a[href^="/"]')) hide(true); });
  if (location.hash === '#menu') { history.replaceState(null, '', location.pathname + location.search); }
}

/* ---------- ヘッダー: 下へは隠れ、上へは戻る ---------- */
function initHeader(ctx: Partial<Ctx>) {
  const h = document.querySelector<HTMLElement>('[data-header]');
  if (!h) return;
  let last = 0;
  const on = (y: number) => {
    h.classList.toggle('is-scrolled', y > 20);
    if (!RM) h.classList.toggle('is-hidden', y > 240 && y > last + 2);
    if (y < last - 2 || y < 240) h.classList.remove('is-hidden');
    last = y;
  };
  if (ctx.lenis) ctx.lenis.on('scroll', (l: Lenis) => on(l.scroll));
  else addEventListener('scroll', () => on(scrollY), { passive: true });
  on(scrollY);
}

/* ---------- カーソル（PC） ---------- */
function initCursor(ctx: Ctx) {
  if (!FINE) return;
  const c = document.querySelector<HTMLElement>('.cur');
  const label = c?.querySelector<HTMLElement>('[data-cur-label]');
  if (!c || !label) return;
  root.classList.add('has-cursor');
  let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y, seen = false;
  const evalAt = (t: Element | null) => {
    if (!t) return;
    const lab = t.closest<HTMLElement>('[data-cursor]');
    const isDown = (t.closest('[data-carousel]') as HTMLElement | null)?.classList.contains('is-down');
    if (lab) { label.textContent = isDown ? 'DRAG' : lab.dataset.cursor!; c.classList.add('is-label'); }
    else c.classList.remove('is-label');
    c.classList.toggle('is-link', !lab && !!t.closest('a, button'));
  };
  addEventListener('pointermove', (e) => {
    x = e.clientX; y = e.clientY;
    if (!seen) { seen = true; cx = x; cy = y; }
    evalAt(e.target as Element);
  }, { passive: true });
  let sc = 0;
  ctx.lenis?.on('scroll', () => { if (++sc % 4 === 0 && seen) evalAt(document.elementFromPoint(x, y)); });
  document.addEventListener('pointerleave', () => gsap.to(c, { opacity: 0, duration: 0.3 }));
  document.addEventListener('pointerenter', () => gsap.to(c, { opacity: 1, duration: 0.3 }));
  ctx.ticks.push(() => {
    cx += (x - cx) * 0.2; cy += (y - cy) * 0.2;
    c.style.transform = `translate3d(${cx}px,${cy}px,0)`;
  });
}

/* ---------- 磁力のあるボタン ---------- */
function initMagnet() {
  if (!FINE) return;
  document.querySelectorAll<HTMLElement>('[data-magnet]').forEach((el) => {
    const k = parseFloat(el.dataset.magnet || '0.3');
    const xTo = gsap.quickTo(el, 'x', { duration: 0.6, ease: 'power3.out' });
    const yTo = gsap.quickTo(el, 'y', { duration: 0.6, ease: 'power3.out' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - r.left - r.width / 2) * k);
      yTo((e.clientY - r.top - r.height / 2) * k);
    });
    el.addEventListener('pointerleave', () => { gsap.to(el, { x: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.35)' }); });
  });
}

/* ---------- 字の分割（見出しごとに違う出方） ---------- */
function initSplit() {
  // rise: 字が水面の下から浮かぶ（行マスク）。light: スクロールで字に光が灯る
  document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
    const kind = el.dataset.split || 'rise';
    if (kind === 'light') {
      // 透明度だけを動かすので、字は inline のまま（行頭の読点など和文の禁則が保たれる）
      const s = SplitText.create(el, { type: 'chars', charsClass: 'sl-c', tag: 'span' });
      gsap.set(s.chars, { display: 'inline' });
      gsap.fromTo(s.chars, { opacity: 0.14 }, { opacity: 1, ease: 'none', stagger: 0.08, scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 45%', scrub: true } });
      return;
    }
    const s = SplitText.create(el, { type: 'chars,lines', mask: 'lines', charsClass: 'sr-c' });
    gsap.from(s.chars, { yPercent: 110, duration: 1.1, ease: 'expo.out', stagger: 0.028, scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
  });
  // 罫線: 左から引かれる（液体が伸びる速度で）
  document.querySelectorAll<HTMLElement>('[data-rule]').forEach((el) => {
    gsap.fromTo(el, { scaleX: 0, transformOrigin: '0 50%' }, { scaleX: 1, duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: el, start: 'top 92%', once: true } });
  });
  // 行: 左から右へ拭うように現れる（料金・一覧）
  document.querySelectorAll<HTMLElement>('[data-wipe]').forEach((list) => {
    const rows = [...list.children] as HTMLElement[];
    gsap.fromTo(rows, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.75, ease: 'expo.out', stagger: 0.04, scrollTrigger: { trigger: list, start: 'top 96%', once: true } });
  });
}

/* ---------- 巨大な TRUNK（フッター）: 一字ずつ立ち上がる。動くのは入場の一回だけ ---------- */
function initMarks() {
  document.querySelectorAll<HTMLElement>('[data-mark-wave]').forEach((m) => {
    const cs = [...m.querySelectorAll<SVGGElement>('.tm-c')];
    gsap.from(cs, { yPercent: 100, scaleY: 0.2, duration: 1.4, ease: 'expo.out', stagger: 0.07, scrollTrigger: { trigger: m, start: 'top 95%', once: true } });
  });
}

/* ---------- ホバーで追従する写真（PC）／スクロールで切り替わる写真（SP） ---------- */
function initFollow(ctx: Ctx) {
  document.querySelectorAll<HTMLElement>('[data-follow]').forEach((list) => {
    const rows = [...list.querySelectorAll<HTMLElement>('[data-img]')];
    if (!rows.length) return;
    const stick = list.querySelector<HTMLElement>('[data-follow-stick]');
    if (FINE && ctx.gl && !stick) {
      const f = document.createElement('div');
      f.className = 'follow';
      f.dataset.gl = '';
      f.dataset.src = rows[0]!.dataset.img!;
      f.dataset.flow = '1.1';
      f.dataset.pointer = '1.4';
      f.dataset.reveal = 'none';
      f.dataset.z = '20';
      document.body.appendChild(f);
      const it = ctx.gl.add(f);
      it.visible = true;
      let x = 0, y = 0, cx = 0, cy = 0, on = false, cur = rows[0]!.dataset.img!;
      gsap.set(f, { scale: 0, xPercent: -50, yPercent: -50 });
      rows.forEach((r) => {
        r.addEventListener('pointerenter', () => {
          on = true;
          gsap.to(f, { scale: 1, duration: 0.7, ease: 'expo.out' });
          const s = r.dataset.img!;
          if (s !== cur) { cur = s; ctx.gl!.swap(f, s, 0.9); }
        });
      });
      list.addEventListener('pointerleave', () => { on = false; gsap.to(f, { scale: 0, duration: 0.6, ease: 'expo.inOut' }); });
      addEventListener('pointermove', (e) => { x = e.clientX; y = e.clientY; if (!on) { cx = x; cy = y; } }, { passive: true });
      ctx.ticks.push(() => {
        const dx = x - cx;
        cx += dx * 0.12; cy += (y - cy) * 0.12;
        f.style.left = `${cx}px`; f.style.top = `${cy}px`;
        gsap.set(f, { rotate: Math.max(-12, Math.min(12, dx * 0.06)) });
      });
    }
    // 固定した写真の版: 中央に来た行（PC はホバーした行）の写真へ溶かす
    if (stick && ctx.gl) {
      let cur = '';
      const pick = (r: HTMLElement) => {
        rows.forEach((o) => o.classList.toggle('is-on', o === r));
        const src = r.dataset.img!;
        if (src !== cur) { cur = src; ctx.gl!.swap(stick, src, 1.0); }
      };
      rows.forEach((r) => {
        ScrollTrigger.create({ trigger: r, start: 'top 60%', end: 'bottom 60%', onToggle: (st) => { if (st.isActive) pick(r); } });
        if (FINE) r.addEventListener('pointerenter', () => pick(r));
      });
    }
  });
}

/* ---------- ページ遷移: 墨が満ちて移る／写真が広がって移る ---------- */
function initTransitions(ctx: Ctx, ink: Ink | null) {
  const internal = (a: HTMLAnchorElement) => {
    if (a.target && a.target !== '_self') return false;
    if (a.hasAttribute('download') || a.dataset.noInk !== undefined) return false;
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin) return false;
    if (u.pathname === location.pathname && u.search === location.search) return false; // 同じページ内（#）
    return true;
  };
  let leaving = false;
  ctx.go = (href: string) => {
    if (leaving) return;
    leaving = true;
    try { sessionStorage.setItem('trunk:nav', 'ink'); } catch {}
    if (!ink) { location.href = href; return; }
    ink.cover(0.7).then(() => { location.href = href; });
  };
  ctx.open = (a: HTMLAnchorElement) => {
    if (leaving) return;
    const ph = a.querySelector<HTMLElement>('[data-gl]');
    const it = ph && ctx.gl?.get(ph);
    if (!ctx.gl || !it || !it.ready) { ctx.go(a.href); return; }
    leaving = true;
    // 詳細ページの全画面写真を先に取りに行く（広がる 1 秒のあいだに）
    const want = innerWidth * Math.min(devicePixelRatio || 1, 2);
    const pre = want > 1250 ? a.dataset.hero1600 : want > 950 ? a.dataset.hero1200 : a.dataset.hero900;
    if (pre) { const l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = pre; document.head.appendChild(l); }
    try { sessionStorage.setItem('trunk:nav', 'expand'); } catch {}
    root.classList.add('is-leaving');
    ctx.lenis?.stop();
    // 詳細ページの写真の枠へ広がる（SP は 4:5 で写真全体、PC は全画面）
    const W = innerWidth, H = innerHeight;
    const to = W < 768 ? { x: 0, y: 0, w: W, h: Math.min(H, W * 1.25) } : { x: 0, y: 0, w: W, h: H };
    ctx.gl.expand(ph!, 1.0, to).then(() => { location.href = a.href; });
  };
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (!a || !internal(a)) return;
    e.preventDefault();
    if (a.dataset.expand !== undefined) ctx.open(a);
    else ctx.go(a.href);
  });
  addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted) {
      leaving = false;
      ink?.clear();
      root.classList.remove('is-leaving');
      ctx.lenis?.start();
      ctx.gl?.items.forEach((i) => { i.override = null; i.u.uAlpha!.value = 1; i.mesh.renderOrder = 0; });
    }
  });
  // 入場: 墨が引く
  if (root.classList.contains('ink-in')) {
    if (ink) { ink.u.uP!.value = 1; ink.reveal(1.15); }
    root.classList.add('ink-ready');
  }
}

/* ---------- 各ページの部品 ---------- */
function initParts(ctx: Ctx) {
  // LOOKBOOK のカルーセル（トップと一覧）
  document.querySelectorAll<HTMLElement>('[data-carousel]').forEach((host) => {
    const cap = document.querySelector<HTMLElement>(`[data-cap="${host.id}"]`);
    const items = [...host.querySelectorAll<HTMLAnchorElement>('[data-item]')];
    const c = carousel(host, ctx.gl, {
      drift: 0, // 読んでいる間は止まっている（自動では流れない）
      onOpen: (a) => ctx.open(a),
      onActive: (i) => {
        if (!cap) return;
        const d = items[i]!.dataset;
        const set = (k: string, v: string | undefined) => { const el = cap.querySelector<HTMLElement>(`[data-k="${k}"]`); if (el && v !== undefined) el.textContent = v; };
        const link = cap.querySelector<HTMLAnchorElement>('[data-k="link"]');
        if (link) link.href = items[i]!.href;
        const swap = cap.querySelector<HTMLElement>('[data-k-wrap]');
        const doSet = () => { set('nn', d.nn); set('title', d.title); set('who', d.who); set('price', d.price); set('len', d.len); };
        const bar = cap.querySelector<HTMLElement>('[data-k="bar"]');
        if (bar) gsap.to(bar, { scaleX: (i + 1) / items.length, duration: 0.8, ease: 'expo.out' });
        if (!swap) { doSet(); return; }
        // 文字は切り抜かず、薄く消して入れ替える（途中のコマでも字形が崩れない）
        gsap.to(swap, { opacity: 0, y: -6, duration: 0.2, ease: 'power1.in', overwrite: true, onComplete: () => {
          doSet();
          gsap.fromTo(swap, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' });
        } });
      },
    });
    ctx.ticks.push(() => c.tick());
    // キャプションの「この LOOK を見る」も、写真が広がる同じ遷移で
    cap?.querySelector<HTMLAnchorElement>('[data-k="link"]')?.addEventListener('click', (e) => {
      const act = host.querySelector<HTMLAnchorElement>('[data-item].is-active');
      if (!act || e.metaKey || e.ctrlKey) return;
      e.preventDefault(); e.stopPropagation();
      ctx.open(act);
    });
  });

  // 風を当てる（長押し）: 毛先がどう動くかを見る
  document.querySelectorAll<HTMLElement>('[data-wind]').forEach((btn) => {
    const it = ctx.gl?.get(document.querySelector(btn.dataset.wind!));
    if (!it) return;
    btn.hidden = false;
    const ring = btn.querySelector<SVGCircleElement>('[data-wind-ring]');
    const on = (e?: Event) => {
      e?.preventDefault();
      btn.classList.add('is-on');
      btn.setAttribute('aria-pressed', 'true');
      gsap.to(it.u.uWind!, { value: 1, duration: 1.3, ease: 'power2.out', overwrite: true });
      if (ring) gsap.to(ring, { strokeDashoffset: 0, duration: 1.3, ease: 'power2.out', overwrite: true });
    };
    const off = () => {
      if (!btn.classList.contains('is-on')) return;
      btn.classList.remove('is-on');
      btn.setAttribute('aria-pressed', 'false');
      gsap.to(it.u.uWind!, { value: 0, duration: 2.4, ease: 'power3.out', overwrite: true });
      if (ring) gsap.to(ring, { strokeDashoffset: 1, duration: 1.2, ease: 'power2.out', overwrite: true });
    };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('pointercancel', off);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) on(e); });
    btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') off(); });
  });

  // 髪を読む: 写真の上の印（01〜03）を、写真の表示（cover）に合わせて置き、読んでいる項目の印を灯す
  document.querySelectorAll<HTMLElement>('[data-marks]').forEach((box) => {
    const host = box.parentElement!;
    const asp = parseFloat(box.dataset.aspect || '0.8');
    const [fx, fy] = (box.dataset.focus || '50% 30%').split(' ').map((v) => parseFloat(v) / 100) as [number, number];
    const marks = [...box.querySelectorAll<HTMLElement>('[data-mk]')];
    const place = () => {
      const W = host.clientWidth, H = host.clientHeight;
      const dw = Math.max(W, H * asp), dh = dw / asp;
      const ox = (W - dw) * fx, oy = (H - dh) * fy;
      marks.forEach((m) => {
        const [cx, cy] = m.dataset.at!.split(' ').map((v) => parseFloat(v) / 100) as [number, number];
        m.style.transform = `translate3d(${(ox + cx * dw).toFixed(1)}px, ${(oy + cy * dh).toFixed(1)}px, 0)`;
      });
    };
    box.hidden = false;
    place();
    addEventListener('resize', place);
    setTimeout(() => box.classList.add('is-in'), 1300);
    const light = (i: number | null) => marks.forEach((m, k) => m.classList.toggle('is-on', k === i));
    document.querySelectorAll<HTMLElement>('[data-note]').forEach((n) => {
      const i = +n.dataset.note!;
      ScrollTrigger.create({ trigger: n, start: 'top 70%', end: 'bottom 40%', onToggle: (st) => { if (st.isActive) light(i); } });
      n.addEventListener('pointerenter', () => light(i));
    });
  });

  // 横へ流れる節（ピン留めして横に送る）
  document.querySelectorAll<HTMLElement>('[data-hscroll]').forEach((sec) => {
    if (SP) return; // SP は縦に読んで比べる
    const track = sec.querySelector<HTMLElement>('[data-htrack]');
    if (!track) return;
    const dist = () => Math.max(0, track.scrollWidth - innerWidth);
    const tw = gsap.to(track, { x: () => -dist(), ease: 'none', scrollTrigger: { trigger: sec, start: 'top top', end: () => `+=${dist()}`, pin: true, scrub: 0.6, invalidateOnRefresh: true } });
    // 板ごとの小さな視差（名前が写真より少し遅れる）
    sec.querySelectorAll<HTMLElement>('[data-hlag]').forEach((el) => {
      gsap.fromTo(el, { xPercent: 18 }, { xPercent: -18, ease: 'none', scrollTrigger: { trigger: el.parentElement!, containerAnimation: tw, start: 'left right', end: 'right left', scrub: true } });
    });
  });

  // 光の筋から開く写真（スクロールに合わせて上下へ開く）
  document.querySelectorAll<HTMLElement>('[data-slit]').forEach((el) => {
    const v = el.querySelector('video');
    const it = ctx.gl?.get(el);
    if (it) {
      it.wait = true;
      it.revealed = true;
      ScrollTrigger.create({ trigger: el, start: 'top 85%', end: 'center 55%', scrub: 0.8, onUpdate: (st) => { it.u.uReveal!.value = st.progress; } });
    }
    if (v) {
      ScrollTrigger.create({ trigger: el, start: 'top bottom', end: 'bottom top', onToggle: (st) => { if (st.isActive) v.play().catch(() => {}); else v.pause(); } });
    }
  });

  // DOM の視差（文字・小さな要素）
  document.querySelectorAll<HTMLElement>('[data-drift]').forEach((el) => {
    const k = parseFloat(el.dataset.drift || '10');
    gsap.fromTo(el, { yPercent: k }, { yPercent: -k, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true } });
  });

  // 詳細ページのヒーロー（広がって来たときは即座に。墨から来たときは光の筋で）
  const hero = document.querySelector<HTMLElement>('[data-page-hero]');
  if (hero && ctx.gl) {
    const fromExpand = root.classList.contains('from-expand');
    ctx.gl.release(hero, fromExpand ? { instant: true } : { duration: 1.9 });
    gsap.to(ctx.gl.get(hero)?.u.uZoom ?? {}, { value: 1.12, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to(ctx.gl.get(hero)?.u.uDim ?? {}, { value: 0.5, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
  }
  const heroText = document.querySelectorAll<HTMLElement>('[data-hero-in]');
  if (heroText.length) {
    gsap.from(heroText, { clipPath: 'inset(0 0 100% 0)', yPercent: 30, duration: 1.3, ease: 'expo.out', stagger: 0.09, delay: root.classList.contains('from-expand') ? 0.1 : 0.45 });
  }

  // 一覧の絞り込み（長さ）
  const filter = document.querySelector<HTMLElement>('[data-filter]');
  if (filter) {
    const rows = [...document.querySelectorAll<HTMLElement>('[data-len]')];
    const apply = (v: string) => {
      filter.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
      const show = rows.filter((r) => v === 'all' || r.dataset.len === v);
      rows.forEach((r) => (r.hidden = !show.includes(r)));
      gsap.fromTo(show, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.9, ease: 'expo.inOut', stagger: 0.04 });
      const c = document.querySelector('[data-filter-count]');
      if (c) c.textContent = String(show.length).padStart(2, '0');
      ScrollTrigger.refresh();
    };
    filter.hidden = false;
    filter.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (b) apply(b.dataset.v!); });
    const q = new URLSearchParams(location.search).get('len');
    if (q && filter.querySelector(`[data-v="${CSS.escape(q)}"]`)) apply(q);
  }
}

/* ---------- 起動 ---------- */
function boot() {
  const ctx: Ctx = { gl: null, lenis: null, ticks: [], vel: () => 0, go: (h) => (location.href = h), open: (a) => (location.href = a.href), RM, SP, FINE };
  if (RM) {
    initMenu(ctx);
    initHeader(ctx);
    root.classList.add('ink-ready', 'intro-done');
    // 動き抑制でもフィルタは使える
    const filter = document.querySelector<HTMLElement>('[data-filter]');
    if (filter) {
      const rows = [...document.querySelectorAll<HTMLElement>('[data-len]')];
      const apply = (v: string) => {
        filter.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
        rows.forEach((r) => (r.hidden = !(v === 'all' || r.dataset.len === v)));
      };
      filter.hidden = false;
      filter.addEventListener('click', (e) => { const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (b) apply(b.dataset.v!); });
      const q = new URLSearchParams(location.search).get('len');
      if (q) apply(q);
    }
    return;
  }
  gsap.registerPlugin(ScrollTrigger, SplitText);
  const lenis = new Lenis({ lerp: 0.095, smoothWheel: true, wheelMultiplier: 0.95, autoRaf: false });
  ctx.lenis = lenis;
  ctx.vel = () => lenis.velocity;
  lenis.on('scroll', ScrollTrigger.update);
  initMenu(ctx);
  initHeader(ctx);

  const glCanvas = document.getElementById('gl') as HTMLCanvasElement | null;
  ctx.gl = glCanvas ? Liquid.create(glCanvas) : null;
  ctx.gl?.scan();
  const inkCanvas = document.getElementById('ink') as HTMLCanvasElement | null;
  const ink = inkCanvas && ctx.gl ? Ink.create(inkCanvas) : null;
  if (inkCanvas && !ink) inkCanvas.style.display = 'none';

  initTransitions(ctx, ink);
  initCursor(ctx);
  initMagnet();
  initHome(ctx);
  initParts(ctx);
  initFollow(ctx);
  initMarks();
  // 字の分割は書体の読み込み後（字幅が変わるため）
  document.fonts.ready.then(() => { initSplit(); ScrollTrigger.refresh(); });

  let hidden = false;
  document.addEventListener('visibilitychange', () => (hidden = document.hidden));
  gsap.ticker.lagSmoothing(0);
  gsap.ticker.add((time) => {
    lenis.raf(time * 1000);
    if (hidden) return;
    for (const f of ctx.ticks) f(time);
    ctx.gl?.tick(time, lenis.velocity);
  });
  // アンカー（#…）も慣性で
  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a || a.dataset.menuClose !== undefined || a.dataset.menuOpen !== undefined) return;
    const id = a.getAttribute('href')!.slice(1);
    const t = id && document.getElementById(id);
    if (t) { e.preventDefault(); lenis.scrollTo(t, { offset: -10, duration: 1.6 }); }
  });
}

boot();
