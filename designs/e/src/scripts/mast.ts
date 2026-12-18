/**
 * シグネチャー：可変フォントの大見出しが「伸びて、切られ、整う」。
 * - fit：一番広い形（wdth 125）で枠いっぱいになる文字サイズを決める（以後、幅と太さが変わってもはみ出さない）
 * - intro：毛先（.h）が読み込みに合わせて伸び → 朱の線（ハサミ）が横切り → 毛先が落ち（.f）、字が細く長い形から太く締まった形に整う
 * - pointer：カーソルに近い字ほど広く太く（PC）
 * - speed：速くスクロールすると字が傾き、毛先が流れる（SP も）
 * - grow：フッターでは、ページの終わりに近づくほど毛先がまた伸びる（「伸びたら、また。」）
 */
import { gsap, ScrollTrigger, motion, fine, speed, $$, clamp, lerp, whileVisible } from './core';

// SP は縦長の画面に合わせて、狭く太い形を基本に（同じ幅で字が大きくなる）
const SP = innerWidth < 768;
const REST = SP ? { wd: 72, wg: 860 } : { wd: 112, wg: 820 };
const MAXW = SP ? 80 : 125;
const THIN = { wd: 62, wg: 130 };
const HAIR = 0.045; // 毛先の帯の高さ（em）

interface M { el: HTMLElement; chars: HTMLElement[]; fs: number; state: { wd: number; wg: number }[]; live: boolean }
const all: M[] = [];

function measure(m: M) {
  const row = m.el.querySelector<HTMLElement>('.mast__row')!;
  const box = m.el.getBoundingClientRect().width;
  // 一番広い形で測る
  m.chars.forEach((c) => { c.style.setProperty('--wd', String(MAXW)); c.style.setProperty('--wg', '900'); });
  row.style.fontSize = '100px';
  let w = 0;
  for (const n of row.children) w += (n as HTMLElement).getBoundingClientRect().width;
  const fs = Math.max(20, (box / w) * 100 * 0.995);
  m.fs = fs;
  m.el.style.setProperty('--fs', `${fs}px`);
  row.style.fontSize = '';
  // ベースライン（em）：字の中に高さ 0 の印を置いて測る
  const g = m.chars[0]!.querySelector<HTMLElement>('.g')!;
  const mk = document.createElement('i');
  mk.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  g.appendChild(mk);
  const bl = (mk.getBoundingClientRect().top - g.getBoundingClientRect().top) / fs;
  mk.remove();
  if (bl > 0.3 && bl < 1.2) m.el.style.setProperty('--bl', bl.toFixed(4));
  m.chars.forEach((c, i) => { c.style.setProperty('--wd', String(m.state[i]!.wd)); c.style.setProperty('--wg', String(m.state[i]!.wg)); });
  if (m.el.classList.contains('cv__mast')) m.el.closest<HTMLElement>('.cv')?.style.setProperty('--mh', `${fs * 0.86}px`);
}

function setAxes(m: M, i: number, wd: number, wg: number) {
  const s = m.state[i]!;
  if (Math.abs(s.wd - wd) < 0.15 && Math.abs(s.wg - wg) < 0.6) return;
  s.wd = wd; s.wg = wg;
  const c = m.chars[i]!;
  c.style.setProperty('--wd', wd.toFixed(1));
  c.style.setProperty('--wg', wg.toFixed(0));
}

/** 伸びる → 切る → 整う。progress() は実際の読み込みの進み（0–1）を返す関数 */
export function cutIntro(m: M, opts: { fast?: boolean; progress?: () => number; onCount?: (n: number) => void } = {}) {
  const { fast = false } = opts;
  const len = (m.el.classList.contains('mast--cover') ? 1.35 : 0.9) / HAIR;
  const cut = m.el.querySelector<HTMLElement>('.mast__cut');
  const sc = m.el.querySelector<HTMLElement>('.mast__sc');
  m.live = false;
  m.chars.forEach((c, i) => { m.state[i] = { ...THIN }; c.style.setProperty('--wd', String(THIN.wd)); c.style.setProperty('--wg', String(THIN.wg)); c.style.setProperty('--grow', '1'); });
  const grow = { p: 0 };
  const tl = gsap.timeline({ paused: true });
  // 1) 伸びる：実際の読み込みに追いつくように（最短 fast ? 0.45 : 1.5 秒）
  const growDur = fast ? 0.35 : 0.95;
  tl.to(grow, {
    p: 1, duration: growDur, ease: 'none',
    onUpdate: () => {
      const real = opts.progress ? opts.progress() : 1;
      const p = Math.min(grow.p, real);
      opts.onCount?.(Math.round(p * 100));
      m.chars.forEach((c, i) => {
        const k = clamp(p * 1.25 - i * 0.05, 0, 1);
        c.style.setProperty('--grow', (1 + gsap.parseEase('power2.out')(k) * len).toFixed(2));
        c.style.setProperty('--sway', `${Math.sin(p * 6 + i) * 3 * k}deg`);
      });
    },
  });
  // 読み込みが遅いときは、ここで待つ
  tl.add(() => {
    if (opts.progress && opts.progress() < 1) {
      tl.pause();
      const wait = () => { const p = opts.progress!(); opts.onCount?.(Math.round(p * 100)); m.chars.forEach((c) => c.style.setProperty('--grow', (1 + p * len).toFixed(2))); if (p >= 1) { gsap.ticker.remove(wait); tl.play(); } };
      gsap.ticker.add(wait);
    }
    opts.onCount?.(100);
  });
  // 2) 切る：朱の線が左から横切る
  const at = tl.duration();
  const cd = fast ? 0.32 : 0.55;
  if (cut) tl.fromTo(cut, { clipPath: 'inset(0% 100% 0% 0%)', opacity: 1 }, { clipPath: 'inset(0% 0% 0% 0%)', duration: cd, ease: 'power2.inOut' }, at);
  if (sc) {
    tl.fromTo(sc, { x: 0, opacity: 1, rotation: 0 }, { x: () => m.el.getBoundingClientRect().width + innerWidth * 0.08 - 26, duration: cd, ease: 'power2.inOut' }, at);
    // 刃が開いて閉じる（小刻みに）
    tl.fromTo(sc, { scaleY: 1 }, { scaleY: 0.45, duration: cd / 6, ease: 'sine.inOut', yoyo: true, repeat: 5 }, at);
    tl.to(sc, { opacity: 0, duration: 0.3 }, at + cd);
  }
  m.chars.forEach((c, i) => {
    const t = at + cd * ((i + 0.5) / m.chars.length);
    const f = c.querySelector<HTMLElement>('.f')!;
    const h = c.querySelector<HTMLElement>('.h')!;
    // 切れるのは線より下だけ：根元（線より上）は残り、落ちる束は線から下
    const CUT = 0.105; // 毛先の帯の上端から切断線まで（em）
    tl.set(f, { opacity: 1, scaleY: len, y: 0, rotation: 0, '--cutk': `${(CUT / len).toFixed(5)}em`, transformOrigin: `50% ${parseFloat(getComputedStyle(m.el).getPropertyValue('--bl')) - HAIR}em` }, t);
    tl.set(c, { '--grow': (CUT / HAIR).toFixed(2), '--sway': '0deg' }, t);
    tl.to(c, { '--grow': 1, duration: 0.9, ease: 'power2.inOut' }, t + 0.35);
    tl.fromTo(h, { opacity: 1 }, { opacity: 1, duration: 0.01 }, t);
    // 落ち方は束ごとに少しずつ違う（遅れ・回転・横へのずれ）
    tl.to(f, { y: innerHeight * (0.5 + Math.random() * 0.3), x: (Math.random() - 0.5) * innerWidth * 0.06, rotation: (Math.random() - 0.5) * 22, opacity: 0, duration: 1.1 + Math.random() * 0.45, ease: 'power2.in' }, t + Math.random() * 0.14);
    // 3) 整う：細く長い形から、太く締まった形へ
    tl.to(m.state[i]!, {
      wd: REST.wd, wg: REST.wg, duration: 1.05, ease: 'expo.out',
      onUpdate: () => { c.style.setProperty('--wd', m.state[i]!.wd.toFixed(1)); c.style.setProperty('--wg', m.state[i]!.wg.toFixed(0)); },
    }, t + 0.02);
  });
  if (cut) tl.to(cut, { opacity: 0, duration: 0.5 }, at + 0.9);
  tl.add(() => { m.live = true; });
  return tl;
}

const word = (el: HTMLElement) => [...(el.textContent ?? '')].reduce((a, ch) => a + ch.charCodeAt(0), 0);

export function initMasts() {
  for (const el of $$('[data-mast]')) {
    const chars = $$('.mast__c', el);
    const m: M = { el, chars, fs: 0, state: chars.map(() => ({ ...REST })), live: true };
    // 字ごとに束の並びをずらす（同じ模様の繰り返しに見せない）
    chars.forEach((c, i) => c.style.setProperty('--hx', ((Math.sin(i * 91.7 + word(el)) + 1) / 2).toFixed(3)));
    all.push(m);
  }
  const fitAll = () => all.forEach(measure);
  fitAll();
  let rw = innerWidth;
  addEventListener('resize', () => { if (Math.abs(innerWidth - rw) < 2) return; rw = innerWidth; fitAll(); ScrollTrigger.refresh(); });
  if (!motion) return all;

  // ポインタ：近い字ほど広く太く
  const ptr = { x: -9999, y: -9999, on: false };
  if (fine) {
    addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; }, { passive: true });
    document.addEventListener('pointerleave', () => { ptr.on = false; });
  }
  for (const m of all) {
    if (m.el.hasAttribute('data-mast-grow')) continue;
    const centers: number[] = [];
    let cTop = 0, cH = 1, cY = 0;
    const cache = () => { const r = m.el.getBoundingClientRect(); cTop = r.top; cH = r.height; cY = scrollY; m.chars.forEach((c, i) => { const b = c.getBoundingClientRect(); centers[i] = b.left + b.width / 2; }); };
    let frame = 0;
    whileVisible(m.el, () => {
      if (!m.live) return;
      if (frame++ % 20 === 0) cache();
      const v = speed.v;
      const top = cTop - (scrollY - cY);
      const near = ptr.on ? clamp(1 - Math.abs(ptr.y - (top + cH / 2)) / (innerHeight * 0.7), 0, 1) : 0;
      m.chars.forEach((c, i) => {
        const dx = Math.abs(ptr.x - centers[i]!) / (innerWidth * 0.22);
        const k = near * Math.exp(-dx * dx);
        const vel = clamp(Math.abs(v) / 40, 0, 1);
        const wd = lerp(REST.wd, MAXW, k) - vel * (SP ? 10 : 38) + (near ? -10 * near * (1 - k) : 0);
        const wg = lerp(REST.wg, 900, k) - vel * 260;
        const s = m.state[i]!;
        setAxes(m, i, lerp(s.wd, wd, 0.14), lerp(s.wg, wg, 0.14));
        // 速度で毛先が流れる
        const g = 1 + clamp(Math.abs(v) * 0.4, 0, 11) * (0.6 + 0.4 * Math.sin(i * 1.7));
        c.style.setProperty('--grow', g.toFixed(2));
        c.style.setProperty('--sway', `${clamp(-v * 0.35, -14, 14).toFixed(2)}deg`);
      });
    });
  }
  // フッター：終わりに近づくほど、また伸びる
  for (const m of all.filter((x) => x.el.hasAttribute('data-mast-grow'))) {
    const st = { p: 0 };
    ScrollTrigger.create({ trigger: m.el, start: 'top bottom', end: 'bottom bottom', scrub: true, onUpdate: (s) => { st.p = s.progress; } });
    let t = 0;
    whileVisible(m.el, () => {
      t += 0.016;
      m.chars.forEach((c, i) => {
        c.style.setProperty('--grow', (1 + st.p * (1.5 / HAIR) * (0.75 + 0.25 * Math.sin(i * 2.3))).toFixed(2));
        c.style.setProperty('--sway', `${(Math.sin(t * 1.3 + i * 0.8) * 4 * st.p - speed.v * 0.3).toFixed(2)}deg`);
        setAxes(m, i, lerp(125, 70, st.p), lerp(900, 380, st.p));
      });
    });
  }
  return all;
}

export const masts = () => all;
