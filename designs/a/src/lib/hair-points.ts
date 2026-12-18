/**
 * 「髪を読む」の拡大位置を、写真そのものから決める（ビルド時）。
 * 髪の束は細かい明暗の変化（質感）が多く、肌・壁・服の面は少ない。縮小した写真の勾配の強さを地図にして、
 * 顔のあたり（焦点の楕円）を除いた上で、①全体の流れ（上半分）②毛先（下半分）③顔まわり（顔の輪のすぐ外側）を選ぶ。
 * 元の写真ファイルは src/assets の同名ファイル（ビルドの出力名から引く）。見つからなければ焦点からの既定値。
 */
import type { ImageMetadata } from 'astro';
import sharp from 'sharp';

export interface HairPoint { x: number; y: number }
const DIRS = ['src/assets/photos/r5', 'src/assets/works', 'src/assets/photos'];
const cache = new Map<string, HairPoint[]>();

const CWD: string = (globalThis as { process?: { cwd?: () => string } }).process?.cwd?.() ?? '.';
async function fileOf(src: ImageMetadata): Promise<string | null> {
  const base = decodeURIComponent(src.src.split('?')[0]!.split('/').pop() ?? '');
  const name = base.split('.')[0];
  if (!name) return null;
  for (const d of DIRS) for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const p = `${CWD}/${d}/${name}${ext}`;
    try { await sharp(p).metadata(); return p; } catch { /* 次の候補 */ }
  }
  return null;
}

export async function hairPoints(src: ImageMetadata, focus = '50% 30%'): Promise<HairPoint[]> {
  const key = src.src + focus;
  const hit = cache.get(key);
  if (hit) return hit;
  const [fx, fy] = focus.split(' ').map((v) => parseFloat(v) / 100) as [number, number];
  const fallback = [{ x: fx, y: Math.min(0.85, fy + 0.18) }, { x: Math.min(0.85, fx + 0.22), y: Math.min(0.85, fy + 0.42) }, { x: Math.max(0.15, fx - 0.2), y: fy }];
  const file = await fileOf(src);
  if (!file) { cache.set(key, fallback); return fallback; }
  const W = 40, H = 50;
  const { data } = await sharp(file).resize(W, H, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const g = (x: number, y: number) => data[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))]! / 255;
  // 勾配の強さ（3×3 でならす）
  const e = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += Math.abs(g(x + i + 1, y + j) - g(x + i - 1, y + j)) + Math.abs(g(x + i, y + j + 1) - g(x + i, y + j - 1));
    // 髪は肌・白い壁より暗く、艶の線がある。明るすぎる所（肌・白い背景）は弱める
    e[y * W + x] = (s / 9) * (1.25 - g(x, y));
  }
  const best = (ok: (u: number, v: number, d: number) => boolean): HairPoint | null => {
    let m = -1, p: HairPoint | null = null;
    for (let y = 6; y < H - 5; y++) for (let x = 5; x < W - 5; x++) {
      const u = x / W, v = y / H;
      const d = Math.hypot((u - fx) / 0.2, (v - fy) / 0.16); // 顔の楕円で 1
      if (d < 1.05 || !ok(u, v, d)) continue;
      const s = e[y * W + x]!;
      if (s > m) { m = s; p = { x: u, y: v }; }
    }
    return p;
  };
  const far = (a: HairPoint, u: number, v: number) => Math.hypot(a.x - u, a.y - v) > 0.2;
  const flow = best((_u, v) => v > 0.14 && v < 0.55) ?? fallback[0]!;
  const ends = best((u, v) => v > 0.55 && v < 0.9 && far(flow, u, v)) ?? fallback[1]!;
  const face = best((u, v, d) => d < 1.9 && Math.abs(v - fy) < 0.22 && far(flow, u, v) && far(ends, u, v)) ?? fallback[2]!;
  const out = [flow, ends, face].map((p) => ({ x: Math.min(0.88, Math.max(0.12, p.x)), y: Math.min(0.88, Math.max(0.12, p.y)) }));
  cache.set(key, out);
  return out;
}
