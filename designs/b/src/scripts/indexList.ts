/**
 * 大きな文字の目録。
 * PC：行に触れると、写真がカーソルについてくる（WebGL が使えれば、速さで紙がたわみ、色がずれ、写真の切り替えはノイズで溶ける）。
 * SP：止まった舞台の額に、読み線（画面の 62%）を通る行の写真が、下から差し込まれる。
 */
import { fine, isSP, lerp, clamp, motion } from './core';

type Follower = { show(on: boolean): void; set(url: string): void; move(x: number, y: number, vx: number, vy: number): void; destroy?(): void };

export function initIndexLists() {
  document.querySelectorAll<HTMLElement>('[data-index-list]').forEach((list) => {
    const rows = Array.from(list.querySelectorAll<HTMLAnchorElement>('.il__row'));
    if (fine && !isSP() && motion) initFollow(list, rows);
    const stage = list.querySelector<HTMLElement>('[data-il-stage]');
    if (stage) initStage(list, stage, rows);
  });
}

function initFollow(list: HTMLElement, rows: HTMLAnchorElement[]) {
  const fl = list.querySelector<HTMLElement>('[data-il-follow]')!;
  const fw = Math.round(Math.min(340, Math.max(220, innerWidth * 0.2)));
  fl.style.setProperty('--fw', `${fw}px`);
  const fh = fw * 1.25;
  let follower: Follower = domFollower(fl);
  // WebGL は必要になってから読み込む（SP・動きを抑える設定では読まない）
  import('./glFollow').then(({ createGLFollower }) => {
    const gl = createGLFollower(fl, fw, fh);
    if (gl) follower = gl;
  }).catch(() => {});

  let tx = 0, ty = 0, x = 0, y = 0, px = 0, py = 0, on = false, raf = 0, lastCX = 0, lastCY = 0;
  const loop = () => {
    x = lerp(x, tx, 0.14); y = lerp(y, ty, 0.14);
    const vx = x - px, vy = y - py; px = x; py = y;
    follower.move(x, y, vx, vy);
    if (on || Math.abs(vx) + Math.abs(vy) > 0.05) raf = requestAnimationFrame(loop); else raf = 0;
  };
  const target = (cx: number, cy: number) => {
    const r = list.getBoundingClientRect();
    tx = cx - r.left + 28; ty = cy - r.top - fh * 0.5;
  };
  list.addEventListener('pointermove', (e) => {
    lastCX = e.clientX; lastCY = e.clientY;
    target(e.clientX, e.clientY);
    if (!raf) raf = requestAnimationFrame(loop);
  });
  // スクロールで行が動いても、写真はカーソルの位置に
  addEventListener('scroll', () => { if (on) target(lastCX, lastCY); }, { passive: true });
  rows.forEach((row) => {
    row.addEventListener('pointerenter', (e) => {
      if (!on) { target(e.clientX, e.clientY); x = px = tx; y = py = ty; }
      on = true;
      follower.set(row.dataset.tex!);
      follower.show(true);
      list.classList.add('is-hover');
      if (!raf) raf = requestAnimationFrame(loop);
    });
  });
  list.querySelector('.il__list')!.addEventListener('pointerleave', () => { on = false; follower.show(false); list.classList.remove('is-hover'); });
  // 遷移の瞬間に浮かんでいる写真を「共有要素」にするための目印
  list.addEventListener('click', (e) => {
    const row = (e.target as Element).closest<HTMLAnchorElement>('.il__row');
    if (row && on) {
      fl.querySelector('img')!.src = row.dataset.tex!;
      fl.dataset.vtFor = row.getAttribute('href') || '';
      fl.classList.add('is-freeze');
    }
  });
  addEventListener('pageshow', () => { fl.classList.remove('is-freeze'); delete fl.dataset.vtFor; follower.show(false); on = false; });
}

function domFollower(fl: HTMLElement): Follower {
  const img = fl.querySelector('img')!;
  return {
    show: (v) => { fl.style.transition = 'opacity .45s cubic-bezier(.19,1,.22,1)'; fl.style.opacity = v ? '1' : '0'; },
    set: (u) => { if (img.getAttribute('src') !== u) img.src = u; },
    move: (x, y, vx) => { fl.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${clamp(vx * 0.25, -8, 8)}deg)`; },
  };
}

function initStage(list: HTMLElement, stage: HTMLElement, rows: HTMLAnchorElement[]) {
  const a = stage.querySelector<HTMLImageElement>('[data-il-a]')!;
  const b = stage.querySelector<HTMLImageElement>('[data-il-b]')!;
  const no = stage.querySelector<HTMLElement>('[data-il-no]')!;
  const cap = stage.querySelector<HTMLElement>('[data-il-cap]')!;
  const ttl = stage.querySelector<HTMLElement>('[data-il-title]');
  let active: HTMLAnchorElement | null = null;
  let busy: Animation | null = null;
  const reduce = !document.documentElement.classList.contains('motion');

  const frame = stage.querySelector<HTMLElement>('.il__frame')!;
  // 写真・番号・分類はいつも同じ一枚を指す：新しい写真が読めてから、三つを一緒に差し替える
  let token = 0;
  const setActive = (row: HTMLAnchorElement, instant = false) => {
    if (row === active) return;
    active = row;
    frame.dataset.vtFor = row.getAttribute('href') || '';
    const url = row.dataset.tex!;
    const my = ++token;
    // 行の強調も、写真・番号・分類と同じ瞬間に（ひとつの状態として切り替える）
    const text = () => {
      rows.forEach((r) => r.classList.toggle('is-active', r === row));
      no.textContent = row.dataset.no || '';
      cap.textContent = (row.dataset.cap || '').split(' / ')[0] ?? '';
      if (ttl) ttl.textContent = row.dataset.title || '';
    };
    if (reduce || instant) { busy?.cancel(); busy = null; a.src = url; text(); return; }
    const pre = new Image();
    pre.src = url;
    pre.decode().catch(() => undefined).then(() => {
      if (my !== token) return;
      busy?.cancel();
      b.src = url;
      // 文字と行の強調は、新しい写真が半分ほど見えた瞬間に一緒に切り替える
      window.setTimeout(() => { if (my === token) text(); }, 230);
      busy = b.animate([{ clipPath: 'inset(100% 0 0 0)', transform: 'scale(1.18)' }, { clipPath: 'inset(0 0 0 0)', transform: 'scale(1)' }], { duration: 560, easing: 'cubic-bezier(0.83,0,0.17,1)', fill: 'forwards' });
      busy.finished.then(() => { if (my !== token) return; a.src = url; requestAnimationFrame(() => { if (my === token) { b.getAnimations().forEach((x) => x.cancel()); busy = null; } }); }).catch(() => {});
    });
  };

  let ticking = false;
  let settle = 0;
  const check = () => {
    ticking = false;
    if (!stage.offsetParent || getComputedStyle(stage).display === 'none') return;
    const line = innerHeight * 0.62;
    let best: HTMLAnchorElement | null = null, bd = Infinity, ad = Infinity;
    for (const r of rows) {
      if (r.closest('[hidden]')) continue;
      const bb = r.getBoundingClientRect();
      const d = Math.abs(bb.top + bb.height / 2 - line);
      if (r === active) ad = d;
      if (d < bd) { bd = d; best = r; }
    }
    // 境目で行き来しないよう、いまの行を少しだけ優先する。速く流している間の途中の行は飛ばす（止まりかけで決める）
    if (!best || best === active || (active && ad - bd <= 22)) return;
    clearTimeout(settle);
    const cand = best;
    settle = window.setTimeout(() => setActive(cand), active ? 90 : 0);
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } }, { passive: true });
  addEventListener('resize', check);
  check();
  // 一覧を読み始めたら、札を一段小さくする（最初の理解と、読み進めやすさの両方）
  const first = rows[0];
  if (first) addEventListener('scroll', () => { stage.classList.toggle('is-compact', first.getBoundingClientRect().top < innerHeight * 0.5); }, { passive: true });
  list.addEventListener('b:filter', check);
  // タップした行の写真を、遷移の前に舞台へ（共有要素として詳細へつながる）
  list.addEventListener('click', (e) => {
    const row = (e.target as Element).closest<HTMLAnchorElement>('.il__row');
    if (row && getComputedStyle(stage).display !== 'none') setActive(row, true);
  });
}
