/**
 * 手描きの線の芯。
 * - 少ない制御点を Catmull-Rom で細かい点列にし、ゆるいノイズで「手の揺れ」を一度だけ焼き込む。
 * - 描くたびに、なめらかなノイズで線全体をわずかにずらす（ボイル：コマごとの線の震え）。
 * - 線は塗りの多角形として描く。入りと抜きは細く、途中は筆圧のように太さが揺れる。
 * - progress（0〜1）までを描く。描いている最中の先端も細くする（ペン先）。
 */
export type Pt = [number, number];

export interface StrokeDef {
  /** 制御点（図の座標） */
  p: Pt[];
  /** 線の太さの倍率（既定 1） */
  w?: number;
  closed?: boolean;
  /** 破線（区画線） */
  dash?: number;
  /** 描く時間の重み（既定は長さに比例） */
  t?: number;
  /** 点（目など）：小さな塗りの円として描く */
  dot?: number;
  /** 揺れの強さ（既定 1） */
  wob?: number;
  /** 赤ペン（切るライン・数字） */
  c?: 'red';
  /** 紙色のふち（髪の上に重なる腕など） */
  halo?: boolean;
}
export interface Drawing {
  w: number;
  h: number;
  s: StrokeDef[];
  /** 図の中の手書き文字 */
  txt?: { x: number; y: number; s: string; size?: number; rot?: number; at?: number; c?: 'red' }[];
  /** 紙の色で塗る面（キャラクターを映像の上で読ませる） */
  fill?: Pt[][];
}

// --- noise
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const noise = (x: number) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
};

export interface Prep {
  x: Float32Array;
  y: Float32Array;
  /** 累積の長さ */
  c: Float32Array;
  len: number;
  w: number;
  dash: number;
  dot: number;
  wob: number;
  closed: boolean;
  k: number;
}

function catmull(p: Pt[], closed: boolean, step: number): Pt[] {
  const pts = closed ? [p[p.length - 1]!, ...p, p[0]!, p[1]!] : [p[0]!, ...p, p[p.length - 1]!];
  const out: Pt[] = [];
  for (let i = 1; i < pts.length - 2; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const [x2, y2] = pts[i + 1]!;
    const [x3, y3] = pts[i + 2]!;
    const d = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.max(2, Math.ceil(d / step));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * x1 + (-x0 + x2) * t + (2 * x0 - 5 * x1 + 4 * x2 - x3) * t2 + (-x0 + 3 * x1 - 3 * x2 + x3) * t3),
        0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3),
      ]);
    }
  }
  out.push(closed ? [...pts[pts.length - 2]!] as Pt : [...p[p.length - 1]!] as Pt);
  return out;
}

let seedK = 1;
/** 図の座標で点列を作る。hand は手の揺れの大きさ（図の単位） */
export function prep(def: StrokeDef, hand = 2.2, step = 3): Prep {
  const k = seedK++ * 1.37;
  const raw = def.dot ? [def.p[0]!, def.p[0]!] : def.p.length === 1 ? [def.p[0]!, def.p[0]!] : catmull(def.p, !!def.closed, step);
  const n = raw.length;
  const x = new Float32Array(n);
  const y = new Float32Array(n);
  const c = new Float32Array(n);
  let len = 0;
  const wob = def.wob ?? 1;
  for (let i = 0; i < n; i++) {
    const [px, py] = raw[i]!;
    // 手の揺れ：点の位置（長さ）に沿ったゆるいノイズ
    const s = i * step;
    x[i] = px + noise(s * 0.012 + k) * hand * wob;
    y[i] = py + noise(s * 0.012 + k + 40) * hand * wob;
    if (i > 0) len += Math.hypot(x[i]! - x[i - 1]!, y[i]! - y[i - 1]!);
    c[i] = len;
  }
  return { x, y, c, len: Math.max(len, 0.001), w: def.w ?? 1, dash: def.dash ?? 0, dot: def.dot ?? 0, wob, closed: !!def.closed, k };
}

export interface DrawOpts {
  /** 図 → 画面の変換 */
  ox: number;
  oy: number;
  sc: number;
  /** 画面上の基本の線幅（px） */
  lw: number;
  /** 0〜1 */
  prog: number;
  /** ボイルのコマ番号（整数）。-1 で揺らさない */
  boil: number;
  /** ボイルの振れ幅（画面 px） */
  amp: number;
  /** 回転（rad）：図の中心まわり */
  rot?: number;
  cx?: number;
  cy?: number;
  /** 0〜1：ここから先だけを描く（髪をすべる光・櫛の通り） */
  from?: number;
}

const LX: number[] = [];
const LY: number[] = [];
const RX: number[] = [];
const RY: number[] = [];

/** ctx の fillStyle で 1 本の線を描く */
export function drawStroke(ctx: CanvasRenderingContext2D, s: Prep, o: DrawOpts) {
  if (o.prog <= 0) return;
  const n = s.x.length;
  const target = s.len * Math.min(1, o.prog);
  const live = o.prog < 1;
  const b = o.boil;
  const bk = b < 0 ? 0 : b * 17.3 + s.k;
  const amp = b < 0 ? 0 : o.amp * s.wob;
  const cos = o.rot ? Math.cos(o.rot) : 1;
  const sin = o.rot ? Math.sin(o.rot) : 0;
  const cx = o.cx ?? 0;
  const cy = o.cy ?? 0;
  const tx = (i: number) => {
    let x = s.x[i]!;
    let y = s.y[i]!;
    if (o.rot) {
      const dx = x - cx;
      const dy = y - cy;
      x = cx + dx * cos - dy * sin;
      y = cy + dx * sin + dy * cos;
    }
    const sc = s.c[i]! * o.sc;
    return [o.ox + x * o.sc + noise(sc * 0.02 + bk) * amp, o.oy + y * o.sc + noise(sc * 0.02 + bk + 90) * amp] as const;
  };
  if (s.dot) {
    const [x, y] = tx(0);
    const r = s.dot * o.sc * Math.min(1, o.prog * 1.5);
    ctx.beginPath();
    ctx.ellipse(x, y, r * (1 + 0.12 * noise(bk)), r * (1 + 0.12 * noise(bk + 3)), 0.4, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // 点列を作る
  let m = 0;
  const W = o.lw * s.w;
  const scLen = s.len * o.sc;
  const tipLen = Math.min(18, scLen * 0.25);
  const fromLen = (o.from ?? 0) * s.len;
  for (let i = 0; i < n; i++) {
    const ci = s.c[i]!;
    let last = false;
    let px: number, py: number;
    if (fromLen > 0 && ci < fromLen) continue;
    if (fromLen > 0 && m === 0 && i > 0) {
      const c0 = s.c[i - 1]!;
      const f = (fromLen - c0) / Math.max(0.0001, ci - c0);
      const [ax, ay] = tx(i - 1);
      const [bx, by] = tx(i);
      LX[0] = ax + (bx - ax) * f;
      LY[0] = ay + (by - ay) * f;
      m = 1;
    }
    if (ci > target) {
      // 途中までの補間点
      if (i === 0) break;
      const c0 = s.c[i - 1]!;
      const f = (target - c0) / Math.max(0.0001, ci - c0);
      const [ax, ay] = tx(i - 1);
      const [bx, by] = tx(i);
      px = ax + (bx - ax) * f;
      py = ay + (by - ay) * f;
      last = true;
    } else {
      [px, py] = tx(i);
    }
    LX[m] = px;
    LY[m] = py;
    m++;
    if (last) break;
  }
  if (m < 2) return;
  // 太さ：入り・抜き・筆圧の揺れ
  const drawnLen = target * o.sc;
  const segL = drawnLen - fromLen * o.sc;
  const half = (j: number, cj: number) => {
    const t = cj / scLen;
    let w = 1;
    const inn = Math.min(1, cj / Math.max(1, Math.min(26, (fromLen > 0 ? segL : scLen) * 0.12)));
    w *= 0.22 + 0.78 * Math.sin((inn * Math.PI) / 2);
    if (fromLen > 0) {
      const out = Math.min(1, (segL - cj) / Math.max(1, segL * 0.4));
      w *= 0.1 + 0.9 * Math.sin((out * Math.PI) / 2);
    } else if (!live || drawnLen >= scLen - 0.5) {
      const out = Math.min(1, (scLen - cj) / Math.max(1, Math.min(40, scLen * 0.22)));
      w *= 0.18 + 0.82 * Math.sin((out * Math.PI) / 2);
    } else {
      const out = Math.min(1, (drawnLen - cj) / tipLen);
      w *= 0.35 + 0.65 * out;
    }
    w *= 0.86 + 0.24 * noise(t * 6 + s.k * 3) + 0.06 * noise(j * 0.5 + s.k);
    return (W * w) / 2;
  };
  const dashOn = (cj: number) => !s.dash || Math.floor(cj / (s.dash * o.sc)) % 2 === 0;
  // 法線で左右に広げる（破線は区間ごとに切る）
  let seg = 0;
  const flush = (a: number, z: number) => {
    if (z - a < 1) return;
    ctx.beginPath();
    ctx.moveTo(LX[a]! + RX[a]!, LY[a]! + RY[a]!);
    for (let j = a + 1; j <= z; j++) ctx.lineTo(LX[j]! + RX[j]!, LY[j]! + RY[j]!);
    for (let j = z; j >= a; j--) ctx.lineTo(LX[j]! - RX[j]!, LY[j]! - RY[j]!);
    ctx.closePath();
    ctx.fill();
    seg++;
  };
  let cum = 0;
  let start = -1;
  for (let j = 0; j < m; j++) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(m - 1, j + 1);
    let dx = LX[j1]! - LX[j0]!;
    let dy = LY[j1]! - LY[j0]!;
    const dl = Math.hypot(dx, dy) || 1;
    dx /= dl;
    dy /= dl;
    if (j > 0) cum += Math.hypot(LX[j]! - LX[j - 1]!, LY[j]! - LY[j - 1]!);
    const h = half(j, cum);
    RX[j] = -dy * h;
    RY[j] = dx * h;
    const on = dashOn(cum);
    if (on && start < 0) start = j;
    if (!on && start >= 0) {
      flush(start, j);
      start = -1;
    }
  }
  if (start >= 0) flush(start, m - 1);
  // 端の丸み（太い所だけ）
  if (W > 2.4 && !s.dash) {
    const r0 = Math.hypot(RX[0]!, RY[0]!);
    const r1 = Math.hypot(RX[m - 1]!, RY[m - 1]!);
    ctx.beginPath();
    ctx.arc(LX[0]!, LY[0]!, r0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(LX[m - 1]!, LY[m - 1]!, r1, 0, Math.PI * 2);
    ctx.fill();
  }
  return seg;
}

/** 図全体を準備（線ごとの描く順番の割り当てつき） */
export interface PrepDrawing {
  d: Drawing;
  s: Prep[];
  /** 各線の開始・終了（0〜1） */
  span: [number, number][];
}
export function prepDrawing(d: Drawing, hand?: number): PrepDrawing {
  const s = d.s.map((def) => prep(def, hand ?? Math.max(d.w, d.h) * 0.0045));
  const weights = s.map((p, i) => d.s[i]!.t ?? (p.dot ? 18 : Math.max(30, p.len)));
  const gap = 14;
  const total = weights.reduce((a, b) => a + b + gap, 0);
  let acc = 0;
  const span = weights.map((w) => {
    const a = acc / total;
    acc += w + gap;
    return [a, (acc - gap) / total] as [number, number];
  });
  return { d, s, span };
}

export const PEN: { red: string; shadow: boolean; fill: string | null } = { red: '#bf4f37', shadow: false, fill: null };
export function drawDrawing(ctx: CanvasRenderingContext2D, pd: PrepDrawing, o: DrawOpts, font?: string) {
  const base = ctx.fillStyle;
  if (pd.d.fill && PEN.fill && !PEN.shadow && o.prog > 0) {
    const cos = o.rot ? Math.cos(o.rot) : 1;
    const sin = o.rot ? Math.sin(o.rot) : 0;
    const cx = o.cx ?? 0;
    const cy = o.cy ?? 0;
    const bk = o.boil < 0 ? 0 : o.boil * 17.3;
    ctx.save();
    ctx.globalAlpha *= Math.min(1, o.prog * 2.5);
    ctx.fillStyle = PEN.fill;
    for (const poly of pd.d.fill) {
      ctx.beginPath();
      poly.forEach(([x0, y0], i) => {
        let x = x0;
        let y = y0;
        if (o.rot) { const dx = x - cx; const dy = y - cy; x = cx + dx * cos - dy * sin; y = cy + dx * sin + dy * cos; }
        const X = o.ox + x * o.sc + (o.boil < 0 ? 0 : noise(i * 0.7 + bk) * o.amp);
        const Y = o.oy + y * o.sc + (o.boil < 0 ? 0 : noise(i * 0.7 + bk + 50) * o.amp);
        if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y);
      });
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
  for (let i = 0; i < pd.s.length; i++) {
    const [a, b] = pd.span[i]!;
    const p = o.prog >= 1 ? 1 : (o.prog - a) / (b - a);
    if (p <= 0) continue;
    const red = pd.d.s[i]?.c === 'red' && !PEN.shadow;
    if (pd.d.s[i]?.halo && PEN.fill && !PEN.shadow) {
      ctx.fillStyle = PEN.fill;
      drawStroke(ctx, pd.s[i]!, { ...o, lw: o.lw * 3.6, prog: Math.min(1, p) });
      ctx.fillStyle = base;
    }
    if (red) ctx.fillStyle = PEN.red;
    drawStroke(ctx, pd.s[i]!, { ...o, prog: Math.min(1, p) });
    if (red) ctx.fillStyle = base;
  }
  if (pd.d.txt && font) {
    for (let i = 0; i < pd.d.txt.length; i++) {
      const t = pd.d.txt[i]!;
      const at = t.at ?? 0.7;
      const p = Math.min(1, Math.max(0, (o.prog - at) / Math.max(0.05, 1 - at)));
      if (p <= 0) continue;
      const red = t.c === 'red' && !PEN.shadow;
      if (red) ctx.fillStyle = PEN.red;
      writeText(ctx, t.s, o.ox + t.x * o.sc, o.oy + t.y * o.sc, (t.size ?? 20) * o.sc, p, o.boil, t.rot ?? 0, font);
      if (red) ctx.fillStyle = base;
    }
  }
}

/** 手書きの文字：左から書かれていき、コマごとにわずかに震える */
export function writeText(ctx: CanvasRenderingContext2D, str: string, x: number, y: number, size: number, prog: number, boil: number, rot: number, font: string) {
  ctx.save();
  ctx.font = `${Math.max(9, size)}px ${font}`;
  ctx.textBaseline = 'alphabetic';
  const chars = [...str];
  const shown = Math.ceil(chars.length * prog);
  let cx = 0;
  ctx.translate(x, y);
  ctx.rotate(rot);
  for (let i = 0; i < shown; i++) {
    const ch = chars[i]!;
    const jw = boil < 0 ? 0 : 1;
    ctx.save();
    ctx.translate(cx + noise(i * 3.1 + boil * 7.7) * 0.6 * jw, noise(i * 2.3 + boil * 5.1 + 9) * 0.7 * jw);
    ctx.rotate(noise(i * 1.7 + boil * 3.3) * 0.035 * jw);
    if (PEN.fill && !PEN.shadow) {
      const fs = ctx.fillStyle;
      ctx.lineWidth = Math.max(4, size * 0.28);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = PEN.fill;
      ctx.strokeText(ch, 0, 0);
      ctx.fillStyle = fs;
    }
    if (PEN.shadow) {
      ctx.lineWidth = Math.max(2.4, size * 0.13);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ctx.fillStyle;
      ctx.strokeText(ch, 0, 0);
    } else ctx.fillText(ch, 0, 0);
    ctx.restore();
    cx += ctx.measureText(ch).width * 1.02;
  }
  ctx.restore();
}
