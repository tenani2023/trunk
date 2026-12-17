/**
 * D案の動き（すべて物語のため）:
 *  1. 時刻の色: 場面（[data-tone]）の境目で、背景・文字・写真のグレードを朝→夕→夜へ連続して移す。時計も進む。
 *  2. 映像: 画面に入った時だけ再生（data-src は入る直前に読み込む）。動き抑制・データ節約では再生しない。
 *  3. 溶明: [data-reveal] を画面に入った時に一度だけ出す。
 *  4. 目次: #menu を開閉（JS なしでも :target で開く）。
 *  5. 字幕: [data-subs] の場面で、進み具合に応じて字幕の行を切り替える。
 */
import { palette, toneWord, type Tone } from '~/lib/film';

const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

// ---------- 1. 時刻の色 ----------
type RGBA = [number, number, number, number];
const parse = (c: string): RGBA => {
  if (c.startsWith('#')) return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16), 1];
  const m = c.match(/[\d.]+/g)!.map(Number);
  return [m[0]!, m[1]!, m[2]!, m[3] ?? 1];
};
const pal = Object.fromEntries(Object.entries(palette).map(([k, v]) => [k, v.map(parse)])) as Record<Tone, RGBA[]>;
const mix = (a: RGBA, b: RGBA, t: number) => `rgba(${a.map((x, i) => (i < 3 ? Math.round(x + (b[i]! - x) * t) : +(x + (b[i]! - x) * t).toFixed(3))).join(',')})`;
const toMin = (s: string) => { const [h, m] = s.split(':').map(Number); return h! * 60 + m!; };
const fmt = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

const scenes = [...document.querySelectorAll<HTMLElement>('[data-tone]')].filter((el) => !el.closest('#menu'));
const clock = document.querySelector<HTMLElement>('[data-clock]');
const clockWord = document.querySelector<HTMLElement>('[data-clock-word]');
const hdr = document.querySelector<HTMLElement>('[data-hdr]');
const subs = [...document.querySelectorAll<HTMLElement>('[data-subs]')];
const vars = ['--bg', '--fg', '--g-mute', '--g-line', '--g-tint'];
let lastKey = '';

function frame() {
  const vh = innerHeight;
  const c = vh * 0.5;
  let i = scenes.findIndex((s) => { const r = s.getBoundingClientRect(); return r.top <= c && r.bottom > c; });
  if (i < 0) i = scenes[0] && scenes[0].getBoundingClientRect().top > c ? 0 : scenes.length - 1;
  const cur = scenes[i];
  if (!cur) return;
  const next = scenes[i + 1];
  const r = cur.getBoundingClientRect();
  const a = cur.dataset.tone as Tone;
  const b = (next?.dataset.tone ?? a) as Tone;
  // 境目が画面の中央から 35% 以内に来たら、次の時刻へ溶かす
  // 明暗が入れ替わる境目（朝⇔夜明け、午後⇔夕方）は短い「カット」、近い色どうしは長い「ディゾルブ」
  const lum = (t: Tone) => { const [r, g, bb] = pal[t][0]!; return (0.2126 * r + 0.7152 * g + 0.0722 * bb) / 255; };
  const flip = Math.abs(lum(a) - lum(b)) > 0.35;
  const zone = vh * (flip ? 0.08 : 0.35);
  const d = r.bottom - c;
  let t = next && d < zone ? 1 - d / zone : 0;
  t = t * t * (3 - 2 * t);
  if (reduce) t = 0;
  const key = `${a}${b}${t.toFixed(3)}`;
  if (key !== lastKey) {
    lastKey = key;
    vars.forEach((v, k) => root.style.setProperty(v, a === b || t === 0 ? mix(pal[a][k]!, pal[a][k]!, 0) : mix(pal[a][k]!, pal[b][k]!, t)));
  }
  // 時計: 場面の中の進み具合で、その場面の時刻から次の場面の時刻へ
  if (clock && cur.dataset.time) {
    const m0 = toMin(cur.dataset.time);
    const m1 = next?.dataset.time ? toMin(next.dataset.time) : m0;
    // 場面の上端が画面の上端にある時 0、場面の下端が画面の中央に来た時 1
    const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - c)));
    clock.textContent = fmt(reduce ? m0 : m0 + (m1 - m0) * p);
    if (clockWord) clockWord.textContent = cur.dataset.word ?? toneWord[a] ?? '';
  }
  // ヘッダーが全面の写真・映像の上にある時は、明るい文字に
  if (hdr) {
    // ヘッダーの下（中央と左右）にあるのが全面の写真・映像のときだけ
    const y = hdr.offsetHeight + 4;
    const under = (x: number) => document.elementsFromPoint(x, y).find((el) => !hdr.contains(el));
    const onMedia = [innerWidth * 0.08, innerWidth * 0.5, innerWidth * 0.92].every((x) => !!under(x)?.closest('[data-frame="full"]'));
    hdr.classList.toggle('on-media', onMedia);
  }
  // 字幕
  for (const s of subs) {
    const sr = s.getBoundingClientRect();
    const p = (vh - sr.top) / (sr.height + vh);
    const lines = s.querySelectorAll<HTMLElement>('[data-sub]');
    const n = Math.min(lines.length - 1, Math.max(0, Math.floor((p - 0.3) / (0.42 / lines.length))));
    lines.forEach((l, k) => l.classList.toggle('is-on', k === n));
  }
}
let ticking = false;
const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; frame(); }); } };
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);
frame();

// ---------- 2. 映像 ----------
const videos = [...document.querySelectorAll<HTMLVideoElement>('video[data-film]')];
if (!reduce && !saveData) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting) {
        if (v.dataset.src && !v.src) { v.src = v.dataset.src; v.load(); }
        if (v.dataset.once && v.dataset.played === '1') continue;
        if (v.dataset.once) v.currentTime = 0;
        v.play().catch(() => {});
      } else {
        v.pause();
        if (v.dataset.once && e.boundingClientRect.top > 0) v.dataset.played = '0'; // 上へ戻って見直したら、もう一度
      }
    }
  }, { rootMargin: '200px 0px', threshold: 0.35 });
  for (const v of videos) {
    io.observe(v);
    const stop = v.dataset.stop ? Number(v.dataset.stop) : null;
    if (stop) {
      // 顔が映る直前で止め、髪が最も広がった瞬間で静止させる
      const check = () => { if (v.currentTime >= stop) { v.pause(); v.dataset.played = '1'; v.closest('figure')?.classList.add('is-held'); } else if (!v.paused) requestAnimationFrame(check); };
      v.addEventListener('play', () => { v.closest('figure')?.classList.remove('is-held'); requestAnimationFrame(check); });
    }
    v.addEventListener('playing', () => v.classList.add('is-playing'));
  }
} else {
  for (const v of videos) { v.removeAttribute('autoplay'); v.pause(); }
}

// ---------- 3. 溶明 ----------
const reveals = document.querySelectorAll<HTMLElement>('[data-reveal]');
if (reduce || !('IntersectionObserver' in window)) reveals.forEach((el) => el.classList.add('is-in'));
else {
  const ro = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); ro.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  reveals.forEach((el) => ro.observe(el));
}

// ---------- 4. 目次 ----------
const menu = document.getElementById('menu');
const openers = document.querySelectorAll<HTMLAnchorElement>('[data-r5="menu-open"]');
const closer = document.querySelector<HTMLAnchorElement>('[data-r5="menu-close"]');
let lastFocus: HTMLElement | null = null;
function setMenu(open: boolean) {
  if (!menu) return;
  menu.classList.toggle('is-open', open);
  openers.forEach((o) => o.setAttribute('aria-expanded', String(open)));
  root.style.overflow = open ? 'hidden' : '';
  if (open) { lastFocus = document.activeElement as HTMLElement; menu.querySelector<HTMLElement>('.m-list a')?.focus({ preventScroll: true }); }
  else lastFocus?.focus({ preventScroll: true });
}
openers.forEach((o) => o.addEventListener('click', (e) => { e.preventDefault(); setMenu(true); }));
closer?.addEventListener('click', (e) => { e.preventDefault(); setMenu(false); });
addEventListener('keydown', (e) => {
  if (!menu?.classList.contains('is-open')) return;
  if (e.key === 'Escape') setMenu(false);
  if (e.key === 'Tab') {
    const f = [...menu.querySelectorAll<HTMLElement>('a[href]')];
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
  }
});
if (location.hash === '#menu') { history.replaceState(null, '', location.pathname); setMenu(true); }
// 戻る操作（bfcache）で目次が開いたまま戻らないように
addEventListener('pageshow', () => { if (menu?.classList.contains('is-open')) setMenu(false); frame(); });
