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
// 時刻で色が移る表示は、このスクリプトが動いた時だけ（失敗したら場面ごとの色のまま）
root.classList.add('ambient');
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
  // 明暗が入れ替わる所はスクロール位置では混ぜない（途中の灰色で文字が読めなくなるため）。
  // 境目が中央を越えた瞬間に切り替え、CSS の 0.6 秒の溶暗で「カット」にする
  const flip = Math.abs(lum(a) - lum(b)) > 0.35;
  const zone = vh * 0.35;
  const d = r.bottom - c;
  // 3 周目: 場面の色は溶かさず「カット」で切り替える（境目が画面の中央を越えた瞬間）
  let t = 0;
  void flip; void zone; void d;
  t = t * t * (3 - 2 * t);
  if (reduce) t = 0;
  const key = `${a}${b}${t.toFixed(3)}`;
  if (key !== lastKey) {
    lastKey = key;
    vars.forEach((v, k) => root.style.setProperty(v, a === b || t === 0 ? mix(pal[a][k]!, pal[a][k]!, 0) : mix(pal[a][k]!, pal[b][k]!, t)));
  }
  // 時計: 場面の中の進み具合で、その場面の時刻から次の場面の時刻へ
  if (clock && cur.dataset.time) {
    // 時計は今いる場面の時刻（場面の札と同じ値）。場面が変わった時だけ書き換える
    const label = fmt(toMin(cur.dataset.time));
    const word = cur.dataset.word ?? toneWord[a] ?? '';
    if (clock.textContent !== label || (clockWord && clockWord.textContent !== word)) {
      clock.textContent = label;
      const first = !clock.dataset.ready; clock.dataset.ready = '1';
      if (clockWord) clockWord.textContent = word;
      if (!reduce && !first) clock.parentElement?.animate([{ opacity: 0.2 }, { opacity: 0.86 }], { duration: 500, easing: 'ease-out' });
    }
  }
  // ヘッダーが全面の写真・映像の上にある時は、明るい文字に
  if (hdr) {
    // ヘッダーの下（中央と左右）にあるのが全面の写真・映像のときだけ
    const y = hdr.offsetHeight + 4;
    const under = (x: number) => document.elementsFromPoint(x, y).find((el) => !hdr.contains(el));
    // 下が全面の写真・映像なら背景なしで明るい文字、映像の黒い舞台（帯）なら黒い背景、それ以外は場面の色
    const els = [innerWidth * 0.08, innerWidth * 0.5, innerWidth * 0.92].map(under);
    const stage = els.every((el) => !!el?.closest('[data-frame="full"]'));
    const media = stage && els.every((el) => !!el?.closest('.grade, .film-poster, video, [data-media]'));
    const light = stage && els.every((el) => !!el?.closest('[data-light]'));
    hdr.classList.toggle('on-media', stage && !light);
    hdr.classList.toggle('on-light', light);
    hdr.dataset.under = media || light ? 'media' : stage ? 'ink' : '';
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
const canPlay = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !saveData;
const load = (v: HTMLVideoElement) => { if (v.dataset.src && !v.getAttribute('src')) { v.src = v.dataset.src; v.load(); } };
function addToggle(v: HTMLVideoElement) {
  // 繰り返す映像には「止める／再生」を（字幕の帯の右下、小さな文字で）
  const fig = v.closest('figure');
  if (!fig || !v.loop || fig.querySelector('.film-toggle')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'film-toggle'; b.textContent = '映像を止める';
  b.addEventListener('click', () => {
    const paused = v.dataset.user === 'paused';
    v.dataset.user = paused ? '' : 'paused';
    if (paused) v.play().catch(() => {}); else v.pause();
    b.textContent = paused ? '映像を止める' : '映像を再生する';
  });
  fig.appendChild(b);
}
if (canPlay()) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting) {
        load(v);
        if (v.dataset.user === 'paused' || !canPlay()) continue;
        if (v.dataset.once && v.dataset.played === '1') continue;
        v.play().catch(() => {});
      } else if (!v.paused) v.pause();
    }
  }, { rootMargin: '240px 0px', threshold: 0.3 });
  for (const v of videos) {
    if (v.dataset.eager === 'load') {
      // 最初の画面の写真が出たあとで（window の load 後）だけ映像を取りに行く
      const go = () => setTimeout(() => { load(v); if (v.getBoundingClientRect().top < innerHeight && canPlay()) v.play().catch(() => {}); }, 300);
      if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
    } else if (v.dataset.eager) load(v);
    io.observe(v);
    const stop = v.dataset.stop ? Number(v.dataset.stop) : null;
    if (stop) {
      // 顔が映る前の、髪が最も広がった瞬間で止めて静止させる（ストップモーション）
      const check = () => { if (v.currentTime >= stop) { v.pause(); v.dataset.played = '1'; } else if (!v.paused) requestAnimationFrame(check); };
      v.addEventListener('play', () => requestAnimationFrame(check));
    }
    v.addEventListener('playing', () => { v.classList.add('is-playing'); addToggle(v); }, { once: true });
  }
  // 途中で「動きを減らす」に切り替えたら止める
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', (e) => { if (e.matches) videos.forEach((v) => v.pause()); });
}

// ---------- 2b. 絵コンテ（カットの切り替え） ----------
for (const board of document.querySelectorAll<HTMLElement>('[data-board]')) {
  const cuts = [...board.querySelectorAll<HTMLElement>('[data-cut]')];
  const btns = [...board.querySelectorAll<HTMLButtonElement>('[data-cut-btn]')];
  let timer = 0;
  const show = (i: number) => {
    cuts.forEach((c, k) => c.classList.toggle('is-on', k === i));
    btns.forEach((b, k) => { b.classList.toggle('is-on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
  };
  btns.forEach((b, i) => b.addEventListener('click', () => { clearTimeout(timer); show(i); }));
  // 自動: 01 → 02 → 03 → 01 で止まる（各 3.5 秒）。動きを減らす設定・データ節約では動かさない
  if (board.dataset.auto && canPlay()) {
    const seq = [1, 2, 0];
    let k = 0;
    const next = () => { show(seq[k]!); k += 1; if (k < seq.length) timer = window.setTimeout(next, 3500); };
    timer = window.setTimeout(next, 3500);
  }
}

// ---------- 3. 溶明 ----------
// 3 周目: 文字や写真を溶明させない（場面はカットでつなぐ）。[data-reveal] は最初から表示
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
  document.querySelectorAll<HTMLElement>('main, footer, [data-hdr]').forEach((el) => { el.inert = open; });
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
