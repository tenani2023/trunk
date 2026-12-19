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
  eyes?: 'open' | 'closed' | 'happy' | 'squint' | 'look';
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
  s.push({ p: outer, w: 1.2 });
  s.push({ p: hem, w: 1.3 }, { p: hemL, w: 1.3 });
  // 前髪（ぱつん）と顔の横の線
  const bang: Pt[] = crown === 'messy' ? [[74, 80], [86, 88], [96, 78], [108, 90], [120, 78], [134, 88], [146, 80]] : [[74, 80], [110, 82], [146, 80]];
  s.push({ p: [[74, 80], [73, 112], [86, 141]], w: 0.9 }, { p: [[146, 80], [147, 112], [134, 141]], w: 0.9 }, { p: bang, w: 1.05 });
  // 毛流れ
  s.push({ p: [[90, 36], [84, 56], [84, 78]], w: 0.45 }, { p: [[118, 30], [118, 54], [116, 78]], w: 0.45 }, { p: [[60, 70], [58, 104], [62, 134]], w: 0.45 }, { p: [[162, 70], [166 + 6 * w, 104], [162 + 10 * w, 132]], w: 0.45 });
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
  s.push({ p: [[90, 142], [86, 160], [78, by - 8], [66, by + 2]], w: 1.1 }, { p: [[130, 142], [134, 160], [142, by - 8], [154, by + 2]], w: 1.1 });
  s.push({ p: [[118, 156], [121, 166], [119, 174]], w: 0.45 });
  // 顔
  const e = p.eyes ?? 'open';
  if (e === 'open' || e === 'look') {
    const dx = e === 'look' ? 4 : 0;
    s.push({ p: [[98 + dx, 104]], dot: 3.8 }, { p: [[122 + dx, 104]], dot: 3.8 });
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
  if (m === 'smile') s.push({ p: [[105, 117], [110, 121], [115, 117]], w: 0.65 });
  else if (m === 'grin') s.push({ p: [[103, 115], [110, 124], [117, 115], [103, 115]], w: 0.65 });
  else if (m === 'o') s.push({ p: [[110, 119]], dot: 2.8 });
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
    const ex = sx + Math.cos(a) * 34 * dir;
    const ey = sy + Math.sin(a) * 34;
    const mx = (sx + ex) / 2 + (dir > 0 ? 2 : -2);
    const my = (sy + ey) / 2 + 3;
    s.push({ p: [[sx, sy], [mx, my], [ex, ey]], w: 1.15 });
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
  return { w: 220, h: 240, s, fill, txt: p.say ? [{ x: 168, y: 44, s: p.say, size: 38, at: 0 }] : undefined };
}

/** よく使う動き（コマ送り）と速さ */
export const MIKI: Record<string, { f: Pose[]; fps: number }> = {
  idle: { f: [{}, {}, {}, {}, {}, { eyes: 'closed' }], fps: 3 },
  hero: { f: [{ eyes: 'look' }, { eyes: 'look' }, { eyes: 'look' }, { eyes: 'closed' }], fps: 3 },
  wave: { f: [{ ra: -25, eyes: 'happy', mouth: 'grin' }, { ra: -50, eyes: 'happy', mouth: 'grin' }], fps: 3 },
  walk: { f: [{ legs: 1, la: 62, ra: 22 }, { legs: 2, la: 22, ra: 62 }], fps: 5 },
  peek: { f: [{ eyes: 'look' }, { eyes: 'look' }, { eyes: 'look' }, { eyes: 'closed' }], fps: 3 },
  ruler: { f: [{ item: 'ruler', ra: -12, eyes: 'look', mouth: 'o' }, { item: 'ruler', ra: -8, eyes: 'look', mouth: 'o' }, { item: 'ruler', ra: -12, eyes: 'closed', mouth: 'o' }], fps: 2 },
  'sit-scissors': { f: [{ legs: 3, item: 'scissors', ra: -20 }, { legs: 3, item: 'scissors-shut', ra: -20 }], fps: 3 },
  read: { f: [{ legs: 3, item: 'book', ra: 10, la: 30, eyes: 'look', mouth: 'flat' }, { legs: 3, item: 'book', ra: 10, la: 30, eyes: 'look', mouth: 'flat' }, { legs: 3, item: 'book', ra: 10, la: 30, eyes: 'closed', mouth: 'flat' }], fps: 2 },
  'sit-swing': { f: [{ legs: 3, la: 55, ra: 55, eyes: 'happy' }, { legs: 0, la: 45, ra: 65, eyes: 'open' }], fps: 2 },
  card: { f: [{ item: 'card', ra: -28, mouth: 'grin', eyes: 'happy' }, { item: 'card', ra: -40, mouth: 'grin', eyes: 'open' }], fps: 2 },
  cheer: { f: [{ la: -40, ra: -40, eyes: 'happy', mouth: 'grin', fx: 'sparkle' }, { la: -60, ra: -60, eyes: 'happy', mouth: 'grin' }], fps: 4 },
  oops: { f: [{ eyes: 'squint', mouth: 'o', fx: 'sweat', la: 20, ra: 20 }, { eyes: 'squint', mouth: 'o', la: 30, ra: 30 }], fps: 4 },
  wind: { f: [{ crown: 'wind', eyes: 'squint', mouth: 'o', la: 10, ra: -15, say: 'わっ' }, { crown: 'wind', eyes: 'squint', mouth: 'o', la: 5, ra: -25, say: 'わっ' }], fps: 5 },
  messy: { f: [{ crown: 'messy', eyes: 'look', mouth: 'flat', item: 'scissors', ra: -30, fx: 'sweat' }, { crown: 'messy', eyes: 'open', mouth: 'flat', item: 'scissors', ra: -35 }], fps: 3 },
  snip: { f: [{ crown: 'messy', eyes: 'squint', mouth: 'grin', item: 'scissors', ra: -45 }, { crown: 'bob', eyes: 'squint', mouth: 'grin', item: 'scissors-shut', ra: -40 }], fps: 6 },
  done: { f: [{ eyes: 'happy', mouth: 'grin', item: 'scissors-shut', ra: -60, fx: 'sparkle', say: 'よし' }, { eyes: 'happy', mouth: 'grin', item: 'scissors-shut', ra: -50, say: 'よし' }], fps: 3 },
  cheerSay: { f: [{ la: -40, ra: -40, eyes: 'happy', mouth: 'grin', fx: 'sparkle', say: 'ナイス' }, { la: -60, ra: -60, eyes: 'happy', mouth: 'grin', say: 'ナイス' }], fps: 4 },
};
