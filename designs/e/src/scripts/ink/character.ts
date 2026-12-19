/**
 * 幹（みき）― TRUNK の小さな木。茂みはきれいに切りそろえたボブ、幹の顔、根っこの足。
 * 姿勢・持ち物・表情を組み合わせて、コマ送り（2〜3 コマ）で動かす。箱 220×240。
 */
import type { Drawing, Pt, StrokeDef } from './stroke';

export interface Pose {
  /** 腕の角度（度。0＝横、正＝下、負＝上） */
  la?: number;
  ra?: number;
  /** 足：0 立つ／1・2 歩く／3 すわる */
  legs?: 0 | 1 | 2 | 3;
  eyes?: 'open' | 'closed' | 'happy' | 'squint' | 'look' | 'wide';
  mouth?: 'smile' | 'o' | 'flat' | 'grin';
  crown?: 'bob' | 'messy' | 'wind';
  item?: 'scissors' | 'scissors-shut' | 'ruler' | 'card' | 'comb' | 'book' | null;
  /** 体の傾き（度） */
  tilt?: number;
  /** 汗・きらきら */
  fx?: 'sparkle' | 'sweat' | 'note' | null;
  /** ひとこと（手書き） */
  say?: string;
}

const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n = 14): Pt[] => {
  const o: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    o.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return o;
};

export function miki2(p: Pose = {}): Drawing {
  const s: StrokeDef[] = [];
  const fill: Pt[][] = [];
  const crown = p.crown ?? 'bob';
  // ---- 髪（ボブ）：丸い頭頂、顔の横を落ちる髪、まっすぐ切りそろえた裾と前髪
  const w = crown === 'wind' ? 1 : 0;
  const outer: Pt[] = [[52, 140], [45, 104], [50, 62], [76, 34], [112, 24], [150, 34], [172 + 6 * w, 62], [178 + 12 * w, 100], [172 + 16 * w, 140 - 10 * w]];
  const hem: Pt[] = crown === 'messy'
    ? [[172, 140], [164, 148], [154, 138], [144, 150], [134, 140]]
    : [[172 + 16 * w, 140 - 10 * w], [152, 141], [134, 141]];
  const hemL: Pt[] = crown === 'messy' ? [[86, 140], [76, 150], [66, 138], [58, 148], [52, 140]] : [[86, 141], [68, 141], [52, 140]];
  fill.push([...outer, ...hem.slice(1), [134, 141], [86, 141], ...hemL.slice(1)]);
  s.push({ p: outer, w: 1.5 });
  s.push({ p: hem, w: 1.6 }, { p: hemL, w: 1.6 });
  // 前髪（ぱつん）と顔の横の線
  const bang: Pt[] = crown === 'messy' ? [[74, 80], [86, 88], [96, 78], [108, 90], [120, 78], [134, 88], [146, 80]] : [[74, 80], [110, 82], [146, 80]];
  s.push({ p: [[74, 80], [73, 112], [86, 141]], w: 0.9 }, { p: [[146, 80], [147, 112], [134, 141]], w: 0.9 }, { p: bang, w: 1.05 });
  // つやの輪（光る髪）と、横の毛流れ 1 本ずつ
  s.push({ p: [[70, 50], [88, 38], [108, 34]], w: 0.55 }, { p: [[60, 86], [59, 118]], w: 0.45 }, { p: [[163 + 6 * w, 86], [165 + 9 * w, 118]], w: 0.45 });
  if (crown === 'wind') s.push({ p: [[196, 70], [212, 64], [222, 70]], w: 0.6 }, { p: [[200, 100], [216, 98]], w: 0.6 }, { p: [[196, 126], [210, 130]], w: 0.55 });
  if (crown === 'messy') s.push({ p: [[150, 34], [166, 18], [172, 24]], w: 0.7 }, { p: [[64, 44], [50, 32]], w: 0.7 }, { p: [[176, 92], [192, 88]], w: 0.6 });
  // てっぺんの芽（木だとわかるしるし）
  s.push({ p: [[112, 24], [113, 14], [115, 6]], w: 0.8 });
  s.push({ p: [[114, 10], [104, 2], [96, 6], [104, 12], [114, 10]], w: 0.7 }, { p: [[115, 8], [124, -2], [133, 2], [125, 10], [115, 8]], w: 0.7 });
  fill.push([[114, 10], [104, 2], [96, 6], [104, 12]], [[115, 8], [124, -2], [133, 2], [125, 10]]);
  // ---- 幹（体）：短くて少しふくらむ
  const lg = p.legs ?? 0;
  const by = lg === 3 ? 178 : 184;
  const body: Pt[] = [[90, 141], [86, 160], [78, by - 8], [66, by + 2], [88, by - 2], [110, by + 3], [132, by - 2], [154, by + 2], [142, by - 8], [134, 160], [130, 141]];
  fill.push(body);
  s.push({ p: [[90, 142], [86, 160], [78, by - 8], [66, by + 2]], w: 1.35 }, { p: [[130, 142], [134, 160], [142, by - 8], [154, by + 2]], w: 1.35 });
  // 木の幹：樹皮の線と節
  s.push({ p: [[100, 152], [98, 166], [100, 176]], w: 0.45 }, { p: [[122, 150], [124, 162]], w: 0.45 }, { p: [[116, 170], [120, 168], [122, 172], [118, 175], [116, 170]], w: 0.45 });
  // 根っこ
  s.push({ p: [[66, by + 2], [56, by + 6]], w: 0.7, t: 5 }, { p: [[154, by + 2], [164, by + 6]], w: 0.7, t: 5 });
  // 顔
  const e = p.eyes ?? 'open';
  if (e === 'open' || e === 'look') {
    const dx = e === 'look' ? 4 : 0;
    const dy = e === 'look' ? -2 : 0;
    s.push({ p: [[97 + dx, 104 + dy]], dot: 4.8 }, { p: [[123 + dx, 104 + dy]], dot: 4.8 });
  } else if (e === 'wide') {
    s.push({ p: arc(97, 103, 6, 7, 0, Math.PI * 2, 10), w: 0.7, closed: true }, { p: arc(123, 103, 6, 7, 0, Math.PI * 2, 10), w: 0.7, closed: true }, { p: [[98, 104]], dot: 2.4 }, { p: [[124, 104]], dot: 2.4 });
  } else if (e === 'closed') {
    s.push({ p: [[93, 104], [98, 107], [103, 104]], w: 0.65 }, { p: [[117, 104], [122, 107], [127, 104]], w: 0.65 });
  } else if (e === 'happy') {
    s.push({ p: [[93, 106], [98, 100], [103, 106]], w: 0.7 }, { p: [[117, 106], [122, 100], [127, 106]], w: 0.7 });
  } else {
    s.push({ p: [[92, 100], [100, 104], [92, 108]], w: 0.65 }, { p: [[128, 100], [120, 104], [128, 108]], w: 0.65 });
  }
  // ほっぺ（赤ペンの斜線）
  s.push({ p: [[84, 118], [88, 114]], w: 0.5, c: 'red', t: 4 }, { p: [[88, 119], [92, 115]], w: 0.5, c: 'red', t: 4 }, { p: [[128, 118], [132, 114]], w: 0.5, c: 'red', t: 4 }, { p: [[132, 119], [136, 115]], w: 0.5, c: 'red', t: 4 });
  const m = p.mouth ?? 'smile';
  if (m === 'smile') s.push({ p: [[104, 117], [110, 122], [116, 117]], w: 0.75 });
  else if (m === 'grin') { const g: Pt[] = [[101, 114], [110, 126], [119, 114], [101, 114]]; fill.push(g); s.push({ p: g, w: 0.75 }); }
  else if (m === 'o') s.push({ p: arc(110, 120, 3.6, 4.6, 0, Math.PI * 2, 8), w: 0.75, closed: true });
  else s.push({ p: [[105, 119], [115, 119]], w: 0.55 });
  // ---- 足（根っこ）
  // 根っこの足：小さな丸。歩くときは片方が上がる
  const foot = (x: number, y: number) => { const f = arc(x, y, 10, 6, 0, Math.PI * 2, 10); fill.push(f); return f; };
  s.push({ p: [[64, by + 2], [88, by - 2], [110, by + 3], [132, by - 2], [156, by + 2]], w: 1 });
  const fy = by + 10;
  if (lg === 0) s.push({ p: foot(92, fy), w: 0.85, closed: true }, { p: foot(128, fy), w: 0.85, closed: true });
  if (lg === 1) s.push({ p: foot(86, fy - 5), w: 0.85, closed: true }, { p: foot(132, fy + 1), w: 0.85, closed: true });
  if (lg === 2) s.push({ p: foot(90, fy + 1), w: 0.85, closed: true }, { p: foot(136, fy - 5), w: 0.85, closed: true });
  if (lg === 3) s.push({ p: foot(64, fy - 4), w: 0.85, closed: true }, { p: foot(156, fy - 4), w: 0.85, closed: true });
  // ---- 腕（枝）：肩から角度で伸び、先に小さな手
  const arm = (sx: number, sy: number, deg: number, dir: 1 | -1): Pt => {
    const a = (deg * Math.PI) / 180;
    const len = deg < 0 ? 44 : 34;
    const ex = sx + Math.cos(a) * len * dir;
    const ey = sy + Math.sin(a) * len;
    const mx = (sx + ex) / 2 + (dir > 0 ? 2 : -2);
    const my = (sy + ey) / 2 + 3;
    s.push({ p: [[sx, sy], [mx, my], [ex, ey]], w: 1.2, halo: deg < 0 });
    // 小枝の指（2 本）
    const f1 = a - 0.6;
    const f2 = a + 0.5;
    s.push({ p: [[ex, ey], [ex + Math.cos(f1) * 7 * dir, ey + Math.sin(f1) * 7]], w: 0.7, t: 5 }, { p: [[ex, ey], [ex + Math.cos(f2) * 6 * dir, ey + Math.sin(f2) * 6]], w: 0.7, t: 5 });
    return [ex + Math.cos(a) * 4 * dir, ey + Math.sin(a) * 4];
  };
  arm(88, 152, p.la ?? 40, -1);
  const hand = arm(132, 152, p.ra ?? 40, 1);
  // ---- 持ち物（右手）
  const [hx, hy] = hand;
  const it = p.item ?? null;
  if (it === 'scissors' || it === 'scissors-shut') {
    const o = it === 'scissors' ? 1 : 0.15;
    // 指の輪 2 つ・ねじ・細い刃 2 枚（開く／閉じる）
    s.push(
      { p: arc(hx - 3, hy + 7, 6, 4.5, 0, Math.PI * 2, 9), w: 0.7, closed: true },
      { p: arc(hx + 8, hy + 6, 6, 4.5, 0, Math.PI * 2, 9), w: 0.7, closed: true },
      { p: [[hx + 3, hy + 2], [hx + 18, hy - 14 - 8 * o], [hx + 30, hy - 32 - 10 * o]], w: 0.85 },
      { p: [[hx + 3, hy + 2], [hx + 22, hy - 12 + 4 * o], [hx + 40, hy - 24 + 10 * o]], w: 0.85 },
      { p: [[hx + 8, hy - 3]], dot: 1.8 },
    );
  } else if (it === 'ruler') {
    s.push({ p: [[hx - 4, hy - 2], [hx + 60, hy - 30], [hx + 64, hy - 22], [hx, hy + 6], [hx - 4, hy - 2]], w: 0.75 });
    for (let k = 1; k < 6; k++) s.push({ p: [[hx + k * 11, hy - 4 - k * 4.7], [hx + k * 11 + 1.5, hy - k * 4.7 + (k % 2 ? 2 : 5)]], w: 0.4, t: 4 });
  } else if (it === 'card') {
    fill.push([[hx - 6, hy - 34], [hx + 40, hy - 40], [hx + 44, hy - 6], [hx - 2, hy]]);
    s.push({ p: [[hx - 6, hy - 34], [hx + 40, hy - 40], [hx + 44, hy - 6], [hx - 2, hy], [hx - 6, hy - 34]], w: 0.8 });
    s.push({ p: [[hx + 4, hy - 24], [hx + 32, hy - 28]], w: 0.45 }, { p: [[hx + 4, hy - 14], [hx + 26, hy - 17]], w: 0.45 });
  } else if (it === 'comb') {
    s.push({ p: [[hx, hy - 2], [hx + 40, hy - 16]], w: 0.8 });
    for (let k = 0; k < 6; k++) s.push({ p: [[hx + 4 + k * 6, hy - 3 - k * 2.1], [hx + 7 + k * 6, hy + 5 - k * 2.1]], w: 0.4, t: 3 });
  } else if (it === 'book') {
    fill.push([[hx - 30, hy - 6], [hx, hy - 14], [hx + 4, hy + 8], [hx - 26, hy + 16]]);
    s.push({ p: [[hx - 30, hy - 6], [hx, hy - 14], [hx + 4, hy + 8], [hx - 26, hy + 16], [hx - 30, hy - 6]], w: 0.75 }, { p: [[hx - 14, hy - 10], [hx - 11, hy + 12]], w: 0.5 });
  }
  // ---- しるし
  if (p.fx === 'sparkle') s.push({ p: [[196, 40], [196, 58]], w: 0.6, t: 5 }, { p: [[187, 49], [205, 49]], w: 0.6, t: 5 }, { p: [[24, 70], [24, 82]], w: 0.5, t: 4 }, { p: [[18, 76], [30, 76]], w: 0.5, t: 4 });
  if (p.fx === 'sweat') s.push({ p: [[186, 80], [182, 90], [186, 96], [190, 90], [186, 80]], w: 0.55 });
  if (p.fx === 'note') s.push({ p: [[188, 54], [188, 34], [198, 30]], w: 0.6 }, { p: [[188, 54]], dot: 3.5 });
  if (p.tilt) {
    const a = (p.tilt * Math.PI) / 180;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    const rot = ([x, y]: Pt): Pt => [110 + (x - 110) * c - (y - 205) * sn, 205 + (x - 110) * sn + (y - 205) * c];
    for (const st of s) st.p = st.p.map(rot);
    for (let i = 0; i < fill.length; i++) fill[i] = fill[i]!.map(rot);
  }
  return { w: 220, h: 240, s, fill, txt: p.say ? [{ x: 168, y: 44, s: p.say, size: 38, at: 0 }] : undefined };
}

/** よく使う動き（コマ送り）と速さ */
export const MIKI: Record<string, { f: Pose[]; fps: number }> = {
  idle: { f: [{}, {}, {}, {}, {}, { eyes: 'closed' }], fps: 3 },
  hero: { f: [{ eyes: 'look', la: 50, ra: 30 }, { eyes: 'look', la: 50, ra: 30 }, { eyes: 'look', la: 50, ra: 30 }, { eyes: 'closed', la: 50, ra: 30 }], fps: 3 },
  wave: { f: [{ ra: -25, eyes: 'happy', mouth: 'grin' }, { ra: -50, eyes: 'happy', mouth: 'grin' }], fps: 3 },
  walk: { f: [{ legs: 1, la: 62, ra: 22 }, { legs: 2, la: 22, ra: 62 }], fps: 5 },
  peek: { f: [{ eyes: 'look', la: -80, ra: -80 }, { eyes: 'look', la: -80, ra: -80 }, { eyes: 'look', la: -80, ra: -80 }, { eyes: 'closed', la: -80, ra: -80 }], fps: 3 },
  ruler: { f: [{ item: 'ruler', ra: -12, eyes: 'look', mouth: 'o' }, { item: 'ruler', ra: -8, eyes: 'look', mouth: 'o' }, { item: 'ruler', ra: -12, eyes: 'closed', mouth: 'o' }], fps: 2 },
  'sit-scissors': { f: [{ legs: 3, item: 'scissors', ra: -20 }, { legs: 3, item: 'scissors-shut', ra: -20 }], fps: 3 },
  read: { f: [{ legs: 3, item: 'book', ra: 10, la: 30, eyes: 'look', mouth: 'flat' }, { legs: 3, item: 'book', ra: 10, la: 30, eyes: 'look', mouth: 'flat' }, { legs: 3, item: 'book', ra: 10, la: 30, eyes: 'closed', mouth: 'flat' }], fps: 2 },
  'sit-swing': { f: [{ legs: 3, la: 55, ra: 55, eyes: 'happy' }, { legs: 0, la: 45, ra: 65, eyes: 'open' }], fps: 2 },
  card: { f: [{ item: 'card', ra: -28, mouth: 'grin', eyes: 'happy' }, { item: 'card', ra: -40, mouth: 'grin', eyes: 'open' }], fps: 2 },
  cheer: { f: [{ la: -40, ra: -40, eyes: 'happy', mouth: 'grin', fx: 'sparkle' }, { la: -60, ra: -60, eyes: 'happy', mouth: 'grin' }], fps: 4 },
  oops: { f: [{ eyes: 'wide', mouth: 'o', fx: 'sweat', la: -60, ra: -60, tilt: -5 }, { eyes: 'wide', mouth: 'o', la: -50, ra: -70, tilt: -3 }], fps: 4 },
  wind: { f: [{ crown: 'wind', eyes: 'squint', mouth: 'o', la: -55, ra: -10, tilt: 10, legs: 1, say: 'わっ' }, { crown: 'wind', eyes: 'squint', mouth: 'o', la: -35, ra: -25, tilt: 13, legs: 2, say: 'わっ' }], fps: 5 },
  messy: { f: [{ crown: 'messy', eyes: 'wide', mouth: 'flat', item: 'scissors', ra: -30, fx: 'sweat' }, { crown: 'messy', eyes: 'wide', mouth: 'flat', item: 'scissors', ra: -36, fx: 'sweat' }], fps: 3 },
  snip: { f: [{ crown: 'messy', eyes: 'squint', mouth: 'flat', item: 'scissors', ra: -95, tilt: -6 }, { crown: 'messy', eyes: 'squint', mouth: 'flat', item: 'scissors-shut', ra: -88, tilt: -6 }, { crown: 'bob', eyes: 'squint', mouth: 'flat', item: 'scissors', ra: -95, tilt: -6 }, { crown: 'bob', eyes: 'squint', mouth: 'flat', item: 'scissors-shut', ra: -88, tilt: -6 }], fps: 6 },
  done: { f: [{ eyes: 'happy', mouth: 'grin', item: 'scissors-shut', ra: -70, la: -60, legs: 1, fx: 'sparkle', say: 'よし' }, { eyes: 'happy', mouth: 'grin', item: 'scissors-shut', ra: -60, la: -50, legs: 0, say: 'よし' }], fps: 3 },
  cheerSay: { f: [{ la: -60, ra: -60, eyes: 'happy', mouth: 'grin', fx: 'sparkle', legs: 1, say: 'ナイス' }, { la: -75, ra: -75, eyes: 'happy', mouth: 'grin', legs: 2, say: 'ナイス' }], fps: 4 },
};
