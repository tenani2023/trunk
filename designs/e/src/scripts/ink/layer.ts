/**
 * インクの層：画面に固定した 1 枚の canvas に、ページ中の線画をすべて描く。
 * - 線画はマークアップで置く：<div data-ink="miki" data-ink-tone="chalk" data-ink-on="view">（下の attrs を参照）
 * - 位置は毎コマ要素の矩形から求める（スクロール・慣性スクロールと完全に同期）
 * - 8fps のボイル（線の震え）、描き進み（progress）、コマ送り（frames）
 * - 一本の線（thread）：ページを縦に通る手描きの線。スクロールに合わせて描き進み、最後は予約ボタンを囲む
 * - ペン先の軌跡（PC はカーソル、SP は指でなぞった跡）
 */
import { prepDrawing, drawDrawing, prep, drawStroke, writeText, PEN, type PrepDrawing, type Drawing, type Prep, type Pt, type DrawOpts } from './stroke';

/** 揺らさない線（枠・下線・囲み）：UI は静かに */
const STILL = new Set(['logo']);
const PAPER = '#fbf8f2';
const poseCache = new Map<string, PrepDrawing[]>();
export const posePD = (name: string) => {
  if (!poseCache.has(name)) poseCache.set(name, (MIKI[name] ?? MIKI.idle!).f.map((p) => prepDrawing(miki2(p))));
  return poseCache.get(name)!;
};
import * as D from './drawings';
import { miki2, MIKI } from './character';

export const INK = '#2b2722';
export const CHALK = '#fffaf1';
export const RED = '#bf4f37';
export const HAND = '"TrunkHand", "Klee One", "Zen Kaku Gothic New", sans-serif';

const rgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a: string, b: string, t: number) => {
  const A = rgb(a);
  const B = rgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i]! - v) * t)).join(',')})`;
};

export interface Item {
  el: HTMLElement;
  kind: string;
  pd: PrepDrawing;
  frames?: PrepDrawing[];
  fps: number;
  prog: number;
  /** 0 = 墨、1 = チョーク（白） */
  tone: number;
  red: boolean;
  box: [number, number, number, number];
  align: 'center' | 'bottom' | 'top' | 'left';
  clip: HTMLElement | null;
  lw: number;
  alpha: number;
  /** 画面上の追加の移動（px） */
  dx: number;
  dy: number;
  rot: number;
  scale: number;
  /** 要素の大きさで作り直す図（丸・下線） */
  dyn: ((w: number, h: number) => Drawing) | null;
  dynKey: string;
  hidden: boolean;
  /** object-fit: cover の写真に合わせる（画像の縦横比 w/h と、object-position の割合） */
  cover: number;
  pos: [number, number];
  inHd: boolean;
  /** 紙の色で塗る（キャラクター） */
  fill: string | null;
  pose: string;
  /** その線画だけの canvas（写真・映像と同じ箱の中に置く＝スクロールでずれない） */
  cv: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  /** canvas の左上（要素の左上からの位置）と大きさ */
  x0: number;
  y0: number;
  cw: number;
  ch: number;
  vis: boolean;
  sizeKey: string;
  tx: string;
}

const named: Record<string, () => Drawing> = {
  logo: () => D.logo,
  miki: () => D.miki('idle'),
  head: () => D.headBack,
  hair: () => D.hairBack,
  'hair-quiet': () => D.hairQuiet,
  'hair-flip': () => D.hairFlip,
  'hair-tip': () => D.hairTip,
  'hair-lock': () => D.hairLock,
  'hair-gap': () => D.hairGap,
  'cut-hint': () => D.cutHint,
  'hair-1': () => D.hairGroup(1),
  'hair-2': () => D.hairGroup(2),
  'hair-3': () => D.hairGroup(3),
  scissors: () => D.scissors,
  comb: () => D.comb,
  chair: () => D.chair,
  leaf: () => D.leaf,
  route: () => D.route,
  'm-flow': () => D.mFlow,
  'front-bangs': () => D.frontBangs,
  'tone-swatch': () => D.toneSwatch,
  'm-sect': () => D.mSect,
  'm-cut': () => D.mCut,
};
const frameSets: Record<string, () => Drawing[]> = {
  'miki-snip': () => [D.miki('snip1'), D.miki('snip2')],
  'miki-wave': () => [D.miki('wave1'), D.miki('wave2')],
  'miki-peek': () => [D.miki('peek')],
};

class Layer {
  cv!: HTMLCanvasElement;
  ctx!: CanvasRenderingContext2D;
  items: Item[] = [];
  dpr = 1;
  w = 0;
  h = 0;
  boil = 0;
  motion = true;
  dirty = true;
  grain: CanvasPattern | null = null;
  /** 一本の線 */
  thread: { p: Prep; y: Float32Array; prog: number; on: boolean } | null = null;
  trail: { x: number; y: number; t: number }[] = [];
  label: { s: string; x: number; y: number; a: number } = { s: '', x: 0, y: 0, a: 0 };
  scrollY = 0;
  /** オープニング中は全面の上に出す */
  top = false;
  overlays: ((ctx: CanvasRenderingContext2D, boil: number) => void)[] = [];
  /** ヘッダーの上に重ねる小さな canvas（ロゴ・予約の丸・下線はヘッダーの背景より上に描く） */
  hd: { el: HTMLElement; cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null = null;
  io!: IntersectionObserver;
  ro!: ResizeObserver;

  mount(motion: boolean) {
    this.motion = motion;
    this.cv = document.createElement('canvas');
    this.cv.className = 'ink-layer';
    this.cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(this.cv);
    this.ctx = this.cv.getContext('2d')!;
    this.resize();
    addEventListener('resize', () => this.resize());
    this.makeGrain();
    this.io = new IntersectionObserver((es) => {
      for (const e of es) {
        const it = this.items.find((i) => i.el === e.target);
        if (it) it.vis = e.isIntersecting;
      }
      this.dirty = true;
    }, { rootMargin: '240px 0px' });
    this.ro = new ResizeObserver(() => { for (const it of this.items) it.sizeKey = ''; this.dirty = true; });
    document.documentElement.classList.add('ink-on');
  }

  sizeHd() {
    if (!this.hd) return;
    const r = this.hd.el.getBoundingClientRect();
    this.hd.cv.width = Math.round(r.width * this.dpr);
    this.hd.cv.height = Math.round(r.height * this.dpr);
  }

  resize() {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = innerWidth;
    this.h = innerHeight;
    this.cv.width = Math.round(this.w * this.dpr);
    this.cv.height = Math.round(this.h * this.dpr);
    this.dirty = true;
    for (const it of this.items) { it.dynKey = ''; it.sizeKey = ''; }
  }

  makeGrain() {
    const g = document.createElement('canvas');
    g.width = g.height = 96;
    const c = g.getContext('2d')!;
    const im = c.createImageData(96, 96);
    for (let i = 0; i < im.data.length; i += 4) {
      const v = Math.random();
      im.data[i + 3] = v > 0.9 ? 120 : v > 0.75 ? 40 : 0;
    }
    c.putImageData(im, 0, 0);
    this.grain = this.ctx.createPattern(g, 'repeat');
  }

  /** マークアップから線画を集める */
  scan(root: ParentNode = document) {
    root.querySelectorAll<HTMLElement>('[data-ink]').forEach((el) => {
      if (this.items.some((i) => i.el === el)) return;
      const it = this.make(el);
      this.items.push(it);
      this.io?.observe(el);
      this.ro?.observe(el);
    });
    this.dirty = true;
  }

  make(el: HTMLElement): Item {
    const kind = el.dataset.ink!;
    const tone = el.dataset.inkTone ?? 'ink';
    const box = (el.dataset.inkBox ?? '0 0 1 1').split(/\s+/).map(Number) as [number, number, number, number];
    let pd: PrepDrawing;
    let frames: PrepDrawing[] | undefined;
    let dyn: Item['dyn'] = null;
    if (kind === 'circle') dyn = (w, h) => D.encircle(w, h, +(el.dataset.inkSeed ?? 0));
    else if (kind === 'underline') dyn = (w) => D.underline(w, +(el.dataset.inkSeed ?? 0));
    else if (kind === 'frame') dyn = (w, h) => D.frame(w, h, +(el.dataset.inkSeed ?? 0));
    else if (kind === 'flow') {
      const lines = D.parseLines(el.dataset.inkLines ?? '');
      dyn = (w, h) => D.flow(lines, w, h);
    } else if (kind === 'arrow') {
      const [ax, ay, bx, by] = (el.dataset.inkArrow ?? '0 0 1 1').split(/\s+/).map(Number) as [number, number, number, number];
      dyn = (w, h) => ({ w, h, s: D.arrow(ax * w, ay * h, bx * w, by * h, +(el.dataset.inkBend ?? 0.18)) });
    }
    if (kind === 'miki') {
      const pose = el.dataset.inkPose ?? 'idle';
      frames = posePD(pose);
      pd = frames[0]!;
    } else if (frameSets[kind]) {
      frames = frameSets[kind]!().map((d) => prepDrawing(d));
      pd = frames[0]!;
    } else if (dyn) {
      pd = prepDrawing({ w: 10, h: 10, s: [] });
    } else if (kind === 'style-chart') {
      pd = prepDrawing(D.styleChart(el.dataset.inkStyle ?? 'bob', (el.dataset.inkNotes ?? '').split('|').filter(Boolean)));
    } else {
      pd = prepDrawing((named[kind] ?? named.leaf!)());
    }
    if (el.dataset.inkText) {
      // 図に添える手書きの文字（"x y size|文字"）
      const t = el.dataset.inkText.split('|');
      const [x, y, size] = t[0]!.split(/\s+/).map(Number);
      pd.d = { ...pd.d, txt: [...(pd.d.txt ?? []), { x: x!, y: y!, size, s: t[1]!, at: 0.5 }] };
    }
    const clipSel = el.dataset.inkClip;
    return {
      el,
      kind,
      pd,
      frames,
      fps: +(el.dataset.inkFps ?? (kind === 'miki' ? (MIKI[el.dataset.inkPose ?? 'idle'] ?? MIKI.idle!).fps : 3)),
      prog: this.motion ? 0 : 1,
      tone: tone === 'chalk' ? 1 : 0,
      red: tone === 'red',
      box,
      align: (el.dataset.inkAlign as Item['align']) ?? 'center',
      clip: clipSel === '' ? el : clipSel ? (el.closest(clipSel) as HTMLElement) : null,
      lw: +(el.dataset.inkLw ?? 1),
      alpha: 1,
      dx: 0,
      dy: 0,
      rot: 0,
      scale: 1,
      dyn,
      dynKey: '',
      hidden: false,
      inHd: !!el.closest('.hd'),
      fill: kind === 'miki' ? PAPER : null,
      pose: el.dataset.inkPose ?? 'idle',
      cv: null,
      ctx: null,
      x0: 0,
      y0: 0,
      cw: 0,
      ch: 0,
      vis: false,
      sizeKey: '',
      tx: '',
      cover: +(el.dataset.inkCover ?? 0),
      pos: (el.dataset.inkPos ?? '50 50').split(/\s+/).map((v) => +v / 100) as [number, number],
    };
  }

  /** キャラクターの動きを差しかえる */
  setPose(it: Item | undefined, name: string) {
    if (!it || it.pose === name) return;
    it.pose = name;
    it.frames = posePD(name);
    it.pd = it.frames[0]!;
    it.fps = (MIKI[name] ?? MIKI.idle!).fps;
    this.dirty = true;
  }

  get(el: Element | null) {
    return this.items.find((i) => i.el === el);
  }

  drop(root: Element) {
    this.items = this.items.filter((i) => {
      if (!root.contains(i.el)) return true;
      i.cv?.remove();
      this.io?.unobserve(i.el);
      this.ro?.unobserve(i.el);
      return false;
    });
  }

  /** 一本の線：[data-thread] の点（"x y" は要素の矩形の割合）を順につなぐ */
  buildThread() {
    const pts = [...document.querySelectorAll<HTMLElement>('[data-thread]')];
    if (pts.length < 2) {
      this.thread = null;
      return;
    }
    const sy = scrollY;
    const way: Pt[] = [];
    for (const el of pts) {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [fx, fy] = (el.dataset.thread || '0.5 0.5').split(/\s+/).map(Number) as [number, number];
      const x = r.left + r.width * fx;
      const y = r.top + sy + r.height * fy;
      const loop = el.dataset.threadLoop;
      if (loop === 'ring') {
        // 要素を囲む輪（最後の予約ボタン）
        const rx = r.width / 2 + 16;
        const ry = r.height / 2 + 14;
        const cx = r.left + r.width / 2;
        const cy = r.top + sy + r.height / 2;
        for (let i = 0; i <= 14; i++) {
          const a = Math.PI + (i / 14) * Math.PI * 2.15;
          way.push([cx + Math.cos(a) * rx * (1 + i * 0.004), cy + Math.sin(a) * ry]);
        }
      } else if (loop === 'curl') {
        // 小さな輪（手の癖）
        way.push([x, y - 26]);
        way.push([x + 22, y - 6]);
        way.push([x + 4, y + 14]);
        way.push([x - 14, y - 4]);
        way.push([x + 6, y + 30]);
      } else way.push([x, y]);
    }
    const p = prep({ p: way, w: 1 }, 2.4, 5);
    this.thread = { p, y: p.y, prog: this.thread?.prog ?? 0, on: true };
    this.dirty = true;
  }

  /** ボイルの拍 */
  tick(now: number) {
    if (this.motion) {
      const b = Math.floor(now / 125);
      if (b !== this.boil) {
        this.boil = b;
        this.dirty = true;
      }
    }
    if (this.trail.length) this.dirty = true;
    if (!this.dirty) return;
    this.dirty = false;
    this.render(now);
  }

  render(now: number) {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const boil = this.motion ? this.boil % 3 : -1;
    for (const it of this.items) this.renderItem(it, now);
    for (const f of this.overlays) f(ctx, boil);
    // ペン先の軌跡
    this.drawTrail(now);
    // 手書きのラベル（カーソル）
    if (this.label.a > 0.01 && this.label.s) {
      ctx.globalAlpha = this.label.a;
      ctx.fillStyle = INK;
      writeText(ctx, this.label.s, this.label.x + 16, this.label.y + 30, 15, 1, boil, -0.05, HAND);
      ctx.globalAlpha = 1;
    }
  }

  /** 線画の位置：要素の左上を原点にした座標（レイアウトの大きさだけを使う。スクロール位置は使わない） */
  placeLocal(it: Item, now = performance.now()) {
    const W = it.el.offsetWidth;
    const H = it.el.offsetHeight;
    if (!W && !H) return null;
    let bx = it.box[0] * W;
    let by = it.box[1] * H;
    let bw = it.box[2] * W;
    let bh = it.box[3] * H;
    if (it.cover) {
      const a = it.cover;
      const dw = bw / bh > a ? bw : bh * a;
      const dh = bw / bh > a ? bw / a : bh;
      bx += (bw - dw) * it.pos[0];
      by += (bh - dh) * it.pos[1];
      bw = dw;
      bh = dh;
    }
    if (it.dyn) {
      const key = `${Math.round(bw)}x${Math.round(bh)}`;
      if (key !== it.dynKey) {
        it.dynKey = key;
        it.pd = prepDrawing(it.dyn(bw, bh), 1.6);
      }
    }
    let pd = it.pd;
    if (it.frames && it.frames.length > 1 && it.prog >= 1 && this.motion) pd = it.frames[Math.floor(now / (1000 / it.fps)) % it.frames.length]!;
    const d = pd.d;
    const sc = (it.dyn ? 1 : Math.min(bw / d.w, bh / d.h)) * it.scale;
    // 自分の箱で切り抜く線画（のぞく幹）だけは、箱の中で動かす。ほかは要素ごと動かす（transform）
    const inner = it.clip === it.el;
    const mx = inner ? it.dx : 0;
    const my = inner ? it.dy : 0;
    let ox = bx + (bw - d.w * sc) / 2 + mx;
    let oy = by + (bh - d.h * sc) / 2 + my;
    if (it.align === 'bottom') oy = by + bh - d.h * sc + my;
    if (it.align === 'top') oy = by + my;
    if (it.align === 'left') ox = bx + mx;
    const lw = 2.15 * it.lw * Math.max(0.85, Math.min(2.1, Math.sqrt(sc))) * (it.tone > 0.5 ? 1.12 : 1) * Math.pow(it.scale, 0.32);
    const o: DrawOpts = { ox, oy, sc, lw, prog: it.prog, boil: this.motion ? this.boil % 3 : -1, amp: 0.75, rot: it.rot, cx: d.w / 2, cy: d.h / 2 };
    return { pd, o, lw, bx, by, bw, bh, W, H };
  }

  /** 画面の座標（なぞって切る判定に使う） */
  place(it: Item, now = performance.now()) {
    const l = this.placeLocal(it, now);
    if (!l) return null;
    const r = it.el.getBoundingClientRect();
    l.o.ox += r.left;
    l.o.oy += r.top;
    return l;
  }

  /** 要素の中の canvas を、線画がはみ出す分も含めた大きさにする */
  size(it: Item, l: NonNullable<ReturnType<Layer['placeLocal']>>) {
    const key = `${l.W}x${l.H}`;
    if (it.sizeKey === key && it.cv) return;
    it.sizeKey = key;
    if (!it.cv) {
      it.cv = document.createElement('canvas');
      it.cv.className = 'ink-c';
      it.cv.setAttribute('aria-hidden', 'true');
      it.el.appendChild(it.cv);
      it.ctx = it.cv.getContext('2d');
    }
    const M = 16;
    const extraX = it.kind === 'miki' ? l.bw * 0.45 : 0;
    const extraY = it.kind === 'miki' ? l.bh * 0.2 : 0;
    const x0 = Math.min(0, l.bx) - M - (it.kind === 'miki' ? l.bw * 0.3 : 0);
    const y0 = Math.min(0, l.by) - M - extraY;
    const x1 = Math.max(l.W, l.bx + l.bw) + M + extraX;
    const y1 = Math.max(l.H, l.by + l.bh) + M;
    it.x0 = Math.floor(x0);
    it.y0 = Math.floor(y0);
    it.cw = Math.ceil(x1 - x0);
    it.ch = Math.ceil(y1 - y0);
    const dpr = this.dpr;
    it.cv.width = Math.max(1, Math.round(it.cw * dpr));
    it.cv.height = Math.max(1, Math.round(it.ch * dpr));
    it.cv.style.cssText = `left:${it.x0}px;top:${it.y0}px;width:${it.cw}px;height:${it.ch}px`;
  }

  renderItem(it: Item, now: number) {
    // 要素ごと動かすもの（歩く幹・落ちる毛束・風ですべる幹）
    if (it.clip !== it.el) {
      const tx = it.dx || it.dy ? `translate(${it.dx.toFixed(1)}px, ${it.dy.toFixed(1)}px)` : '';
      if (tx !== it.tx) { it.tx = tx; it.el.style.transform = tx; }
    }
    if (!it.vis && it.cv) return;
    const l = this.placeLocal(it, now);
    if (!l) return;
    this.size(it, l);
    const ctx = it.ctx!;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, it.cw, it.ch);
    if (it.hidden || it.prog <= 0 || it.alpha <= 0 || !it.vis) return;
    ctx.translate(-it.x0, -it.y0);
    const { pd, o, lw } = l;
    ctx.save();
    if (it.clip) {
      // 切り抜き：写真の箱と線画の要素の差（どちらも同じ時点の値なので、スクロールしても変わらない）
      const c = it.clip.getBoundingClientRect();
      const e = it.el.getBoundingClientRect();
      const tdx = it.clip === it.el ? 0 : it.dx;
      const tdy = it.clip === it.el ? 0 : it.dy;
      ctx.beginPath();
      ctx.rect(c.left - e.left + tdx, c.top - e.top + tdy, c.width, c.height);
      ctx.clip();
    }
    ctx.globalAlpha = it.alpha;
    if (STILL.has(it.kind)) o.boil = -1;
    PEN.fill = it.fill;
    if (it.tone > 0.5) {
      ctx.fillStyle = `rgba(43,36,28,${0.34 * it.tone})`;
      PEN.shadow = true;
      drawDrawing(ctx, pd, { ...o, lw: lw + 2 }, HAND);
      PEN.shadow = false;
    }
    ctx.fillStyle = it.red ? RED : it.tone <= 0 ? INK : it.tone >= 1 ? CHALK : mix(INK, CHALK, it.tone);
    drawDrawing(ctx, pd, o, HAND);
    PEN.fill = null;
    ctx.restore();
    if (this.grain && !it.fill) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = this.grain;
      ctx.fillRect(it.x0, it.y0, it.cw, it.ch);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  drawTrail(now: number) {
    const life = 520;
    this.trail = this.trail.filter((p) => now - p.t < life);
    if (this.trail.length < 3) return;
    const pts = this.trail.map((p) => [p.x, p.y] as Pt);
    const s = prep({ p: pts, w: 1, wob: 0 }, 0, 4);
    const age = (now - this.trail[this.trail.length - 1]!.t) / life;
    this.ctx.globalAlpha = Math.max(0, 0.85 - age);
    this.ctx.fillStyle = INK;
    drawStroke(this.ctx, s, { ox: 0, oy: 0, sc: 1, lw: 1.8, prog: 1, boil: -1, amp: 0 });
    this.ctx.globalAlpha = 1;
  }

  pen(x: number, y: number) {
    this.trail.push({ x, y, t: performance.now() });
    if (this.trail.length > 40) this.trail.shift();
    this.dirty = true;
  }
}

export const ink = new Layer();
