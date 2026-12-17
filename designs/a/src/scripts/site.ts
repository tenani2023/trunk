// A 案の操作。すべて「無くても使える」上乗せ（JS なしでは :target のメニュー、横スクロール、通常のリンク）。
// 和文（Zen Kaku Gothic New）は描画を止めないよう後から読み込む（unicode-range で使う字の分だけ）。JS が無いときは端末のゴシック。
import('@fontsource/zen-kaku-gothic-new/400.css');
import('@fontsource/zen-kaku-gothic-new/700.css');
const doc = document.documentElement;
const mq = matchMedia('(prefers-reduced-motion: reduce)');
const reduced = () => mq.matches;
mq.addEventListener?.('change', () => doc.classList.toggle('rm', mq.matches));

/* ---------- menu (contents page) ---------- */
const menu = document.querySelector<HTMLElement>('[data-menu]');
const openers = document.querySelectorAll<HTMLAnchorElement>('[data-r5="menu-open"]');
let lastFocus: HTMLElement | null = null;
if (menu) { menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-modal', 'true'); }
function setMenu(open: boolean, restoreFocus = true) {
  if (!menu) return;
  menu.classList.toggle('is-open', open);
  document.body.style.overflow = open ? 'hidden' : '';
  openers.forEach((o) => o.setAttribute('aria-expanded', String(open)));
  const main = document.getElementById('main');
  if (main) main.inert = open;
  if (open) {
    lastFocus = document.activeElement as HTMLElement;
    setTimeout(() => menu.querySelector<HTMLElement>('[data-r5="menu-close"]')?.focus({ preventScroll: true }), 60);
  } else if (restoreFocus) {
    lastFocus?.focus({ preventScroll: true });
  }
}
openers.forEach((o) => o.addEventListener('click', (e) => { e.preventDefault(); setMenu(true); }));
menu?.querySelector('[data-r5="menu-close"]')?.addEventListener('click', (e) => { e.preventDefault(); setMenu(false); });
document.addEventListener('keydown', (e) => {
  if (!menu?.classList.contains('is-open')) return;
  if (e.key === 'Escape') setMenu(false);
  if (e.key === 'Tab') {
    const f = [...menu.querySelectorAll<HTMLElement>('a[href], button')];
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
});
// 同じページ内のリンクで閉じる（#… など）
menu?.querySelectorAll('a[href]').forEach((a) => a.addEventListener('click', () => { if (a.getAttribute('data-r5') !== 'menu-close') setMenu(false, false); }));
if (location.hash === '#menu') { history.replaceState(null, '', location.pathname); setMenu(true); }
// bfcache から戻ったときにメニューが開いたままにならないように
addEventListener('pageshow', () => { setMenu(false, false); });

/* ---------- header over the cover ---------- */
const bar = document.querySelector<HTMLElement>('[data-header]');
const sentinel = document.querySelector('[data-cover-end]');
if (bar && sentinel) {
  new IntersectionObserver(([e]) => bar.classList.toggle('is-solid', !e!.isIntersecting && e!.boundingClientRect.top < 0)).observe(sentinel);
}

/* ---------- reveal (clip wipe) ---------- */
const rvs = document.querySelectorAll('.rv');
if (reduced() || !('IntersectionObserver' in window)) rvs.forEach((r) => r.classList.add('in'));
else {
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  rvs.forEach((r) => io.observe(r));
}

/* ---------- LOOK strip: counter, ticks, prev/next ---------- */
document.querySelectorAll<HTMLElement>('[data-strip]').forEach((root) => {
  const track = root.querySelector<HTMLElement>('[data-track]')!;
  const items = [...track.querySelectorAll<HTMLElement>('[data-item]')];
  const counter = root.querySelector<HTMLElement>('[data-counter]');
  const ticks = [...root.querySelectorAll<HTMLElement>('[data-tick]')];
  const title = root.querySelector<HTMLElement>('[data-now-title]');
  const credit = root.querySelector<HTMLElement>('[data-now-credit]');
  let cur = -1;
  const set = (i: number) => {
    if (i === cur) return; cur = i;
    const it = items[i]!;
    if (counter) {
      counter.textContent = it.dataset.no!;
      if (!reduced()) { counter.classList.remove('cut'); void counter.offsetWidth; counter.classList.add('cut'); }
    }
    if (title) title.textContent = it.dataset.title ?? '';
    if (credit) credit.textContent = it.dataset.credit ?? '';
    ticks.forEach((t, k) => t.classList.toggle('on', k === i));
    items.forEach((t, k) => t.classList.toggle('is-now', k === i));
  };
  const nearest = () => {
    const x = track.scrollLeft + parseFloat(getComputedStyle(track).scrollPaddingLeft || '0');
    let best = 0, d = Infinity;
    items.forEach((it, k) => { const dd = Math.abs(it.offsetLeft - x); if (dd < d) { d = dd; best = k; } });
    return best;
  };
  let raf = 0;
  track.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => set(nearest())); }, { passive: true });
  const go = (i: number) => {
    const k = Math.max(0, Math.min(items.length - 1, i));
    const pad = parseFloat(getComputedStyle(track).scrollPaddingLeft || '0');
    track.scrollTo({ left: items[k]!.offsetLeft - pad, behavior: reduced() ? 'auto' : 'smooth' });
  };
  root.querySelector('[data-prev]')?.addEventListener('click', () => go(cur - 1));
  root.querySelector('[data-next]')?.addEventListener('click', () => go(cur + 1));
  ticks.forEach((t, k) => t.addEventListener('click', (e) => { e.preventDefault(); go(k); }));
  track.addEventListener('keydown', (e) => {
    if (e.target !== track) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
  });
  root.classList.add('is-live');
  set(0);
});

/* ---------- works filter (length) ---------- */
const filter = document.querySelector<HTMLElement>('[data-filter]');
if (filter) {
  filter.hidden = false;
  const cards = [...document.querySelectorAll<HTMLElement>('[data-len]')];
  const count = document.querySelector<HTMLElement>('[data-filter-count]');
  const btns = [...filter.querySelectorAll<HTMLButtonElement>('button[data-v]')];
  const apply = (v: string) => {
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    let n = 0;
    cards.forEach((c) => { const on = v === 'all' || c.dataset.len === v; c.hidden = !on; if (on) { n++; c.querySelectorAll('.rv').forEach((r) => r.classList.add('in')); } });
    document.querySelector('[data-grid]')?.setAttribute('data-filtered', v === 'all' ? '' : 'on');
    if (count) count.textContent = String(n).padStart(2, '0');
  };
  btns.forEach((b) => b.addEventListener('click', () => {
    const go = () => apply(b.dataset.v!);
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (d.startViewTransition && !reduced()) d.startViewTransition(go); else go();
  }));
}

/* ---------- intro (first visit of the session, top page only) ---------- */
const intro = document.querySelector<HTMLElement>('[data-intro]');
if (intro && doc.classList.contains('intro-on')) {
  try { sessionStorage.setItem('a-intro', '1'); } catch {}
  const frames = [...intro.querySelectorAll<HTMLElement>('[data-frame]')];
  const no = intro.querySelector<HTMLElement>('[data-intro-no]');
  const imgs = frames.map((f) => f.querySelector('img')).filter(Boolean) as HTMLImageElement[];
  imgs.forEach((i) => { if (i.dataset.srcset) i.srcset = i.dataset.srcset; if (i.dataset.src) i.src = i.dataset.src; });
  const ready = Promise.race([
    Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : i.decode().catch(() => {})))),
    new Promise((r) => setTimeout(r, 900)),
  ]);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  ready.then(async () => {
    for (const f of frames) {
      frames.forEach((x) => x.classList.remove('on'));
      f.classList.add('on');
      if (no) no.textContent = f.dataset.no ?? '';
      await wait(200);
    }
    intro.classList.add('out');
    doc.classList.add('intro-go');
    await wait(900);
    doc.classList.remove('intro-on');
    intro.remove();
  });
}


doc.classList.add('ready');
