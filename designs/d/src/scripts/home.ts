/**
 * トップ: ①ロゴが窓になる立ち上がり → 文字の中へ入って全画面の映像へ（光は指・カーソルの位置）
 * ②光が文字の上を通る ③スクロールで映像が進む工程 ④髪型の索引（写真が指先に付いてくる）
 */
import { gsap, ScrollTrigger, RM, LITE, FINE, E, pointer, isPortrait, srcFor, lenis } from './main';
import { createLight } from './light';

const html = document.documentElement;

/* =============== ① ヒーロー =============== */
const stage = document.querySelector<HTMLElement>('[data-hero-stage]');
if (stage && !RM) hero(stage);

function hero(stage: HTMLElement) {
  const video = stage.querySelector<HTMLVideoElement>('[data-hero-v]')!;
  const maskC = stage.querySelector<HTMLCanvasElement>('[data-hero-mask]')!;
  const glC = stage.querySelector<HTMLCanvasElement>('[data-hero-gl]')!;
  const ui = stage.querySelectorAll<HTMLElement>('[data-hero-ui]');
  const after = stage.querySelectorAll<HTMLElement>('[data-hero-after]');
  const load = stage.querySelector<HTMLElement>('[data-hero-load]');
  const pct = stage.querySelector<HTMLElement>('[data-hero-pct]');
  const ctx = maskC.getContext('2d')!;
  const SLATE = '#1b1d22', PAPER = '241,240,237';
  const DPR = Math.min(devicePixelRatio || 1, 2);
  const boot = html.classList.contains('boot');

  // 状態（GSAP が動かす）
  const st = { intro: 0, fill: 1, zoom: 0, mask: 1, prog: 0, line: 0 };
  let W = 0, H = 0, portrait = false;
  let fs = 0, tw = 0, cap = 0, fx = 0; // 文字の大きさ・幅・字高・ズームの焦点（T の縦画の中心）

  function measure() {
    W = stage.clientWidth; H = stage.clientHeight; portrait = isPortrait();
    maskC.width = Math.round(W * DPR); maskC.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const avail = portrait ? H * 0.7 : W - 2 * pad();
    ctx.font = `400 100px "Caslon Display"`;
    const m = ctx.measureText('TRUNK');
    const capH = (m.actualBoundingBoxAscent || 70);
    fs = (avail / m.width) * 100;
    if (portrait) fs = Math.min(fs, ((W * 0.86) / capH) * 100);
    ctx.font = `400 ${fs}px "Caslon Display"`;
    tw = ctx.measureText('TRUNK').width; cap = ctx.measureText('TRUNK').actualBoundingBoxAscent || fs * 0.7;
    const tW = ctx.measureText('T').width;
    fx = tW * 0.5 - tw / 2; // 文字列の中心からの T の縦画の位置
  }
  const pad = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--pad')) || 22;

  function draw() {
    ctx.clearRect(0, 0, W, H);
    if (st.mask <= 0.001) return;
    ctx.globalAlpha = st.mask;
    ctx.fillStyle = SLATE; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    // 立ち上がり: 小さなロゴ → 大きな窓
    const small = Math.min(W, H) * (portrait ? 0.62 : 0.24); // 立ち上がりのロゴの幅
    const baseScale = gsap.utils.interpolate(small / tw, 1, st.intro);
    // ズーム: T の縦画へ入る（幾何級数で一定の速さに見える）
    const zEnd = (Math.max(W, H) * 1.6) / (fs * 0.075);
    const z = Math.pow(zEnd, st.zoom);
    const s = baseScale * z;
    const cx = W / 2, cy = portrait ? H * 0.53 : H * 0.6;
    const rot = portrait ? (-Math.PI / 2) * easeIO(Math.min(1, st.intro * 1.15)) : 0;
    const k = Math.min(1, st.zoom * 1.6); // 焦点を画面の中心へ寄せる
    ctx.save();
    ctx.translate(cx, cy);
    if (rot) ctx.rotate(rot);
    ctx.scale(s, s);
    ctx.translate(-fx * k, cap * 0.5);
    ctx.font = `400 ${fs}px "Caslon Display"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    // 窓（映像が見える）
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 1 - st.fill;
    ctx.fillText('TRUNK', 0, 0);
    // 紙の色の文字（立ち上がり中）
    ctx.globalCompositeOperation = 'source-over';
    // 窓の縁: 1px の細い線で字形を保つ（映像が暗い所でも TRUNK と読める）
    if (st.fill < 0.999) { ctx.globalAlpha = 0.3 * (1 - st.fill) * (1 - Math.min(1, st.zoom * 3)); ctx.strokeStyle = `rgb(${PAPER})`; ctx.lineWidth = 1 / s; ctx.strokeText('TRUNK', 0, 0); }
    if (st.fill > 0.001) { ctx.globalAlpha = st.fill; ctx.fillStyle = `rgb(${PAPER})`; ctx.fillText('TRUNK', 0, 0); }
    ctx.restore();
    // 読み込みの細い線（文字の下）
    if (st.line > 0.001 && st.intro < 1) {
      ctx.globalAlpha = st.line * (1 - st.intro);
      ctx.fillStyle = `rgba(${PAPER},0.85)`;
      const lw = small, ly = cy + (cap * small) / tw * 0.5 + 16;
      ctx.fillRect(cx - lw / 2, ly, lw * st.prog, 1);
      ctx.fillStyle = `rgba(${PAPER},0.18)`;
      ctx.fillRect(cx - lw / 2 + lw * st.prog, ly, lw * (1 - st.prog), 1);
    }
    ctx.globalAlpha = 1;
  }

  // ---- 映像と光（WebGL。使えなければ CSS の白黒動画）
  let light: ReturnType<typeof createLight> | null = null;
  const useVideo = !LITE;
  if (useVideo) {
    video.src = srcFor(video);
    if (isPortrait() && video.dataset.spposter) video.poster = video.dataset.spposter;
    video.preload = 'auto';
    video.load();
    light = createLight(glC, video);
    if (light) html.classList.add('gl-on'); else video.classList.add('fallback');
  }

  // ---- 読み込み（実際の進み具合: 書体・映像）。2.5 秒で必ず進む
  const ready = { font: false, video: !useVideo };
  const fontP = document.fonts ? document.fonts.load(`400 100px "Caslon Display"`).then(() => { ready.font = true; }) : Promise.resolve();
  const vidP = useVideo ? new Promise<void>((r) => { if (video.readyState >= 3) r(); video.addEventListener('canplay', () => r(), { once: true }); video.addEventListener('error', () => r(), { once: true }); }).then(() => { ready.video = true; }) : Promise.resolve();
  const maxWait = boot ? 1500 : 500;
  const t0 = performance.now();

  measure();
  gsap.set(st, { intro: 0, fill: 1, line: 0, prog: 0 });
  gsap.set([...ui], { opacity: 0 });
  html.classList.add('hero-run');
  lenis?.stop();

  // 書体が来る前に描くと形が変わるので、書体待ち（最大 0.6 秒）してから描き始める
  let skipped = false;
  const tickDraw = () => draw();
  Promise.race([fontP, new Promise((r) => setTimeout(r, 600))]).then(() => {
    measure();
    gsap.ticker.add(tickDraw);
    gsap.to(st, { line: 1, duration: 0.6, ease: E.soft });
    const prog = gsap.ticker.add(() => {
      const t = (performance.now() - t0) / maxWait;
      const real = ((ready.font ? 1 : 0) + (ready.video ? 1 : 0)) / 2;
      const target = real === 1 || t >= 1 ? 1 : Math.min(0.96, Math.max(real * 0.5, t * 0.96));
      st.prog += (target - st.prog) * 0.12;
      if (pct) pct.textContent = String(Math.round(st.prog * 100)).padStart(2, '0');
    });
    const go = () => {
      if (skipped) return; skipped = true;
      gsap.ticker.remove(prog);
      st.prog = 1;
      load?.classList.add('done');
      video.play().catch(() => {});
      const d = boot ? 1 : 0.6;
      const tl = gsap.timeline({ onComplete: () => { html.classList.remove('hero-run'); } });
      tl.to(st, { intro: 1, duration: 1.35 * d, ease: 'expo.inOut' }, 0)
        .to(st, { fill: 0, duration: 0.95 * d, ease: 'power2.inOut' }, 0.55 * d)
        .add(() => { lenis?.start(); setupScroll(); }, 0.9 * d)
        .to([...ui], { opacity: 1, duration: 1.2, ease: E.soft, stagger: 0.08 }, 0.9 * d);
      if (light) { tl.fromTo(light.state, { reveal: 0 }, { reveal: 1, duration: 1.6 * d, ease: 'power2.out' }, 0.7 * d); tl.add(() => light!.sweep(2600), 0.6 * d); }
    };
    Promise.all([fontP, vidP]).then(() => { const left = Math.max(0, (boot ? 650 : 150) - (performance.now() - t0)); setTimeout(go, left); });
    setTimeout(go, maxWait);
    stage.addEventListener('pointerdown', go, { once: true });
  });

  function setupScroll() {
    const tl = gsap.timeline({ scrollTrigger: { trigger: '[data-hero]', start: 'top top', end: 'bottom bottom', scrub: 1 } });
    tl.to([...ui], { opacity: 0, duration: 0.12, ease: 'none' }, 0)
      .to(st, { zoom: 1, duration: 0.55, ease: 'power2.in' }, 0)
      .to(st, { mask: 0, duration: 0.08, ease: 'none' }, 0.5)
      .fromTo([...after], { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.18, ease: 'power2.out', stagger: 0.04 }, 0.6)
      .to({}, { duration: 0.22 });
    if (light) tl.fromTo(light.state, { dim: 0 }, { dim: 0.35, duration: 0.3, ease: 'none' }, 0.6);
    // 画面外では描かない
    ScrollTrigger.create({ trigger: '[data-hero]', start: 'top bottom', end: 'bottom top', onToggle: (s) => { light?.setActive(s.isActive); if (s.isActive) video.play().catch(() => {}); else video.pause(); } });
  }

  addEventListener('resize', () => { measure(); light?.resize(); });
}

/* =============== ② ことば: 光が文字の上を通る =============== */
const stText = document.querySelector<HTMLElement>('[data-st-text]');
if (stText && !RM) {
  const chs = stText.querySelectorAll<HTMLElement>('.ch');
  gsap.to(chs, { opacity: 1, ease: 'none', stagger: { each: 0.04, from: 'start' }, scrollTrigger: { trigger: stText, start: 'top 80%', end: 'bottom 45%', scrub: 0.6 } });
}

/* =============== ③ 手の仕事: スクロール＝映像の時間 =============== */
const cr = document.querySelector<HTMLElement>('[data-cr]');
if (cr && !RM) craft(cr);

function craft(cr: HTMLElement) {
  if (innerWidth < 900) {
    // SP: 縦に並べ、見えている映像だけをゆっくり流す（スクロールを奪わない）
    if (LITE) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting) {
        if (!v.src) { v.src = srcFor(v); v.playbackRate = 0.8; v.addEventListener('playing', () => v.classList.add('ready'), { once: true }); }
        v.play().catch(() => {});
      } else if (v.src) v.pause();
    }), { rootMargin: '120px 0px' });
    cr.querySelectorAll<HTMLVideoElement>('[data-cr-v]').forEach((v) => io.observe(v));
    cr.querySelectorAll<HTMLElement>('[data-cr-item]').forEach((it) => {
      gsap.fromTo(it.querySelector('.cr-clip'), { clipPath: 'inset(0 0 0 100%)' }, { clipPath: 'inset(0 0 0 0%)', duration: 1.5, ease: 'expo.inOut', scrollTrigger: { trigger: it, start: 'top 82%', once: true } });
      gsap.fromTo(it.querySelectorAll('.cr-cap > *'), { opacity: 0, x: -14 }, { opacity: 1, x: 0, duration: 1.2, ease: E.out, stagger: 0.07, delay: 0.5, scrollTrigger: { trigger: it, start: 'top 82%', once: true } });
    });
    return;
  }
  const clips = [...cr.querySelectorAll<HTMLElement>('[data-cr-clip]')];
  const vids = clips.map((c) => c.querySelector<HTMLVideoElement>('video')!);
  const words = [...cr.querySelectorAll<HTMLElement>('[data-cr-word]')];
  const steps = [...cr.querySelectorAll<HTMLElement>('[data-cr-step]')];
  const bars = [...cr.querySelectorAll<HTMLElement>('[data-cr-bar]')];
  const N = clips.length;
  let loaded = false;
  const load = () => {
    if (loaded || LITE) return; loaded = true;
    vids.forEach((v) => { v.loop = true; v.src = srcFor(v); v.preload = 'auto'; v.load(); v.addEventListener('loadeddata', () => v.classList.add('ready'), { once: true }); });
  };
  ScrollTrigger.create({ trigger: cr, start: 'top 250%', onEnter: load });
  let active = -1;
  let onStep: ((i: number) => void) | null = null;
  const setActive = (i: number) => {
    if (i === active) return; active = i; onStep?.(i);
    steps.forEach((s, k) => s.classList.toggle('on', k === i));
    words.forEach((w, k) => gsap.to(w, { opacity: k === i ? 1 : 0, yPercent: k === i ? 0 : k < i ? -18 : 18, duration: 0.9, ease: E.out, overwrite: true }));
  };
  setActive(0);
  // 光は工程ごとに、見るべき所へ（櫛が読む毛束 → はさみの線 → 乾いて現れる面）。カーソルでも動かせる
  const lights = clips.map((c, k) => {
    const cv = c.querySelector<HTMLCanvasElement>('[data-cr-gl]');
    if (!cv || LITE) return null;
    const fp = (cv.dataset.focus || '50% 50%').split(' ').map((v) => parseFloat(v) / 100) as [number, number];
    const L = createLight(cv, vids[k]!, { focus: fp, wander: false, target: cr.querySelector<HTMLElement>('.cr-stage') ?? undefined });
    if (!L) return null;
    L.state.reveal = 1;
    L.setActive(false);
    L.onReady(() => cv.classList.add('on'));
    return L;
  });
  const aimAt = (k: number) => { const L = lights[k]; const cv = clips[k]?.querySelector<HTMLCanvasElement>('[data-cr-gl]'); if (!L || !cv) return; const [x, y] = (cv.dataset.aim || '0.5 0.5').split(' ').map(Number); L.aim(x!, y!, 5000); };
  onStep = (i) => aimAt(i);
  aimAt(Math.max(0, active));
  // 工程の映像は自然な速さでループし、スクロールの速さで手が少しだけ速まる（シークしないので手が跳ねない）
  let inView = false, vel = 0, rate = 1;
  ScrollTrigger.create({
    trigger: cr, start: 'top top', end: 'bottom bottom', scrub: true,
    onToggle: (s) => { inView = s.isActive; if (!s.isActive) vids.forEach((v) => v.pause()); },
    onUpdate: (s) => {
      vel = Math.abs(s.getVelocity());
      const p = s.progress * N;
      const i = Math.min(N - 1, Math.floor(p));
      setActive(i);
      for (let k = 0; k < N; k++) {
        const lp = localP(p, k);
        bars[k] && gsap.set(bars[k], { scaleX: lp });
        // 次の工程は、前の工程の最後の 18% で右から開く
        if (k > 0) {
          const o = Math.max(0, Math.min(1, (p - (k - 0.18)) / 0.18));
          clips[k]!.style.clipPath = `inset(0 0 0 ${(1 - easeIO(o)) * 100}%)`;
        }
      }
    },
  });
  gsap.ticker.add(() => {
    if (!loaded || !inView) return;
    vel *= 0.92;
    rate += (Math.min(2.2, 1 + vel / 1800) - rate) * 0.08;
    vids.forEach((v, k) => {
      const near = Math.abs(k - active) <= 1 && (k === active || clips[k]!.style.clipPath !== 'inset(0 0 0 100%)');
      if (k === active || near) { if (v.paused && v.readyState >= 2) v.play().catch(() => {}); v.playbackRate = rate; lights[k]?.setActive(true); }
      else { if (!v.paused) v.pause(); lights[k]?.setActive(false); }
    });
  });
}
const localP = (p: number, k: number) => Math.max(0, Math.min(1, p - k));
const easeIO = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* =============== ④ 髪型の索引 =============== */
const list = document.querySelector<HTMLElement>('[data-ix-list]');
const fig = document.querySelector<HTMLElement>('[data-ix-fig]');
if (list && fig && !RM) index(list, fig);

function index(list: HTMLElement, fig: HTMLElement) {
  const rows = [...list.querySelectorAll<HTMLElement>('[data-ix-row]')];
  const imgs = [...fig.querySelectorAll<HTMLElement>('[data-ix-img]')];
  const show = (i: number) => {
    rows.forEach((r, k) => r.classList.toggle('on', k === i));
    imgs.forEach((im) => im.classList.toggle('on', Number(im.dataset.ixImg) === i));
  };
  // 押したとき、見えている写真を一覧のカードへつなぐ
  rows.forEach((r, i) => r.querySelector('a')!.addEventListener('click', () => {
    const a = r.querySelector('a')!;
    a.dataset.vtEl = `[data-ix-img="${i}"] img`;
  }));
  if (FINE) {
    const sec = list.closest('section')!;
    let ty = 0, y = 0, vy = 0, on = false;
    list.addEventListener('pointerenter', () => { on = true; list.classList.add('hovering'); });
    list.addEventListener('pointerleave', () => { on = false; list.classList.remove('hovering'); show(-1); });
    rows.forEach((r, i) => r.addEventListener('pointerenter', () => show(i)));
    gsap.ticker.add(() => {
      const r = sec.getBoundingClientRect();
      // 写真は右の列に留まり、指す行の高さへ遅れて付いてくる（語を隠さない）
      const lr = list.getBoundingClientRect();
      const fh = fig.offsetHeight;
      ty = Math.max(lr.top - r.top - fh * 0.15, Math.min(lr.bottom - r.top - fh * 0.85, pointer.y - r.top - fh / 2));
      const ny = y + (ty - y) * 0.2;
      vy = vy * 0.82 + (ny - y) * 0.18;
      y = ny;
      if (on || imgs.some((im) => im.classList.contains('on'))) fig.style.transform = `translate3d(0, ${y}px, 0) rotate(${Math.max(-3, Math.min(3, vy * 0.12))}deg)`;
    });
  } else {
    // SP: 画面の中央の行が選ばれ、写真が右に留まる
    list.classList.add('touch');
    // 中央の帯（45〜55%）に入った行だけを、少し待ってから選ぶ（読んでいる途中で選択が揺れないように）
    let pend = 0, lockUntil = 0;
    rows.forEach((r, i) => ScrollTrigger.create({ trigger: r, start: 'top 56%', end: 'bottom 44%', onToggle: (s) => { clearTimeout(pend); if (s.isActive && performance.now() > lockUntil) pend = window.setTimeout(() => show(i), 160); } }));
    rows.forEach((r, i) => {
      r.addEventListener('touchstart', () => { clearTimeout(pend); lockUntil = Infinity; show(i); }, { passive: true });
      r.addEventListener('touchend', () => { lockUntil = performance.now() + 1200; }, { passive: true });
      r.addEventListener('touchcancel', () => { lockUntil = performance.now() + 1200; }, { passive: true });
    });
    ScrollTrigger.create({ trigger: list, start: 'top 60%', end: 'bottom 40%', onLeave: () => show(-1), onLeaveBack: () => show(-1) });
  }
  // 語が順に組まれる
  gsap.fromTo(rows.map((r) => r.querySelector('.ix-w')), { yPercent: 70, clipPath: 'inset(0 0 100% 0)' }, { yPercent: 0, clipPath: 'inset(0 0 -10% 0)', duration: 1.4, ease: E.out, stagger: 0.07, scrollTrigger: { trigger: list, start: 'top 80%', once: true } });
}

/* =============== ⑥ 人: PC は段違いで流れる =============== */
if (!RM && FINE) {
  document.querySelectorAll<HTMLElement>('[data-pp-item]').forEach((it, i) => {
    gsap.fromTo(it, { y: 80 + (i % 2) * 60 }, { y: 0, ease: 'none', scrollTrigger: { trigger: '[data-pp-list]', start: 'top bottom', end: 'bottom 40%', scrub: 1 } });
  });
}

/* =============== ⑦ 料金: 行が順に =============== */
if (!RM) {
  const rowsP = document.querySelectorAll<HTMLElement>('[data-pr-row]');
  rowsP.forEach((r) => {
    const parts = r.querySelectorAll('.pr-n, .pr-name, .pr-p');
    // 右へはみ出す初期位置（x:+）は横ブレの原因になるので使わない。下から上へだけ動かす
    gsap.fromTo(parts, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1.2, ease: E.out, stagger: 0.06, scrollTrigger: { trigger: r, start: 'top 90%', once: true } });
  });
}

/* =============== ⑨ 予約: 語が下から、映像は暗→明 =============== */
const rvw = document.querySelector<HTMLElement>('[data-rv-w]');
if (rvw && !RM) {
  gsap.fromTo(rvw.children, { yPercent: 100, clipPath: 'inset(0 0 100% 0)' }, { yPercent: 0, clipPath: 'inset(0 0 -20% 0)', duration: 1.6, ease: E.out, stagger: 0.1, scrollTrigger: { trigger: rvw, start: 'top 85%', once: true } });
}

/* =============== ⑥' 人（SP）: 名前で直接選ぶ。横送りの位置と名前の選択を同期 =============== */
const ppList = document.querySelector<HTMLElement>('[data-pp-list]');
const jumps = [...document.querySelectorAll<HTMLAnchorElement>('[data-pp-to]')];
if (ppList && jumps.length) {
  const mark = (id: string) => jumps.forEach((j) => j.classList.toggle('on', j.dataset.ppTo === id));
  jumps.forEach((j) => j.addEventListener('click', (e) => {
    e.preventDefault();
    const it = document.getElementById(`pp-${j.dataset.ppTo}`);
    if (it) ppList.scrollTo({ left: it.offsetLeft - ppList.offsetLeft - parseFloat(getComputedStyle(ppList).paddingLeft || '0'), behavior: RM ? 'auto' : 'smooth' });
    mark(j.dataset.ppTo!);
  }));
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) mark((e.target as HTMLElement).id.replace('pp-', '')); }), { root: ppList, threshold: 0.6 });
  ppList.querySelectorAll('[data-pp-item]').forEach((it) => io.observe(it));
}
