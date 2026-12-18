/**
 * WebGL（ogl）。失敗したら何もしない（下の <img> がそのまま見える）。DPR は 2 まで、画面外では描かない。
 * - Plate：表紙・記事の大きな写真。髪が風に揺れるような細い縦の揺らぎ、触れた所の波紋、スクロール速度で RGB がずれる。
 *          出現は「毛束」のような縦の筋で上から下へ（切り揃えた線から写真が伸びる）。
 * - Follow：PC の目次。行にホバーすると、カーソルに付いて写真が現れる。動いた速さで曲がり、RGB がずれる。写真の切り替えはノイズで溶ける。
 */
import { Renderer, Program, Mesh, Triangle, Texture } from 'ogl';
import { gsap, speed, clamp, lerp } from './core';

const NOISE = /* glsl */ `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y); }
vec2 cover(vec2 uv, vec2 res, vec2 img, vec2 focus){
  float rs = res.x/res.y, ri = img.x/img.y;
  vec2 s = rs < ri ? vec2(rs/ri, 1.) : vec2(1., ri/rs);
  return (uv - .5) * s + .5 + (focus - .5) * (1. - s);
}`;

const VERT = /* glsl */ `
attribute vec2 uv; attribute vec2 position; varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position, 0., 1.); }`;

const PLATE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tMap; uniform vec2 uRes; uniform vec2 uImg; uniform vec2 uFocus;
uniform float uTime; uniform float uVel; uniform vec2 uMouse; uniform float uHover; uniform float uReveal;
varying vec2 vUv;
${NOISE}
void main(){
  vec2 uv = vUv;
  float down = 1. - uv.y;
  // 髪の揺れ：下へ行くほど大きい、細い縦の流れ
  float sway = (noise(vec2(uv.y * 2.4, uTime * .22)) - .5) * .018 * smoothstep(.15, 1., down);
  sway += (noise(vec2(uv.x * 90., uTime * .15)) - .5) * .0016 * down;
  // 触れた所の波紋
  vec2 d = uv - uMouse; d.x *= uRes.x / uRes.y; float dist = length(d);
  float rip = sin(dist * 46. - uTime * 3.2) * .0075 * exp(-dist * 7.) * uHover;
  uv += vec2(sway + rip, rip * .6);
  // 速度：縦に引かれ、RGB がずれる
  float sh = clamp(uVel, -1., 1.) * .008;
  uv.y += sh * .4 * down;
  vec2 c = cover(uv, uRes, uImg, uFocus);
  vec3 col = vec3(texture2D(tMap, c + vec2(0., sh)).r, texture2D(tMap, c).g, texture2D(tMap, c - vec2(0., sh)).b);
  // 出現：毛束の筋が上から伸びる
  float strand = noise(vec2(uv.x * 140., 1.3)) * .55 + noise(vec2(uv.x * 24., 7.)) * .45;
  float edge = uReveal * 1.45 - .2 - strand * .25;
  float a = smoothstep(edge, edge - .015, down);
  // 光：上からうっすら
  col *= .94 + .1 * smoothstep(.0, .9, uv.y);
  gl_FragColor = vec4(col * a, a);
}`;

function supported() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}
const DPR = () => Math.min(devicePixelRatio || 1, 2);

function loadTexture(gl: Renderer['gl'], src: string) {
  return new Promise<{ tex: Texture; w: number; h: number }>((res, rej) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { const tex = new Texture(gl, { image: img, generateMipmaps: false, minFilter: gl.LINEAR }); res({ tex, w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = rej;
    img.src = src;
  });
}

/** 表紙・記事の写真。fig の中の <img> を、同じ画像の WebGL に置き換える */
export async function plate(fig: HTMLElement, opts: { reveal?: boolean; auto?: boolean; delay?: number } = {}) {
  if (!supported()) return null;
  const img = fig.querySelector('img');
  if (!img) return null;
  if (!img.complete) await new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); });
  const src = img.currentSrc || img.src;
  let renderer: Renderer;
  try { renderer = new Renderer({ dpr: DPR(), alpha: true, premultipliedAlpha: true, antialias: false }); } catch { return null; }
  const gl = renderer.gl;
  const canvas = gl.canvas as HTMLCanvasElement;
  canvas.setAttribute('aria-hidden', 'true');
  let t: { tex: Texture; w: number; h: number };
  try { t = await loadTexture(gl, src); } catch { return null; }
  const [fx, fy] = (getComputedStyle(img).objectPosition || '50% 50%').split(' ').map((v) => parseFloat(v) / 100);
  const u = {
    tMap: { value: t.tex }, uRes: { value: [1, 1] }, uImg: { value: [t.w, t.h] }, uFocus: { value: [fx ?? 0.5, 1 - (fy ?? 0.5)] },
    uTime: { value: 0 }, uVel: { value: 0 }, uMouse: { value: [0.5, 0.5] }, uHover: { value: 0 }, uReveal: { value: opts.reveal ? 0 : 1 },
  };
  const program = new Program(gl, { vertex: VERT, fragment: PLATE_FRAG, uniforms: u, transparent: true });
  if (!(program as unknown as { uniformLocations?: unknown }).uniformLocations) return null;
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
  fig.appendChild(canvas);
  const size = () => { const r = fig.getBoundingClientRect(); renderer.setSize(r.width, r.height); u.uRes.value = [r.width, r.height]; };
  size();
  new ResizeObserver(size).observe(fig);
  const m = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, h: 0 };
  fig.addEventListener('pointermove', (e) => { const r = fig.getBoundingClientRect(); m.tx = (e.clientX - r.left) / r.width; m.ty = 1 - (e.clientY - r.top) / r.height; m.h = 1; });
  fig.addEventListener('pointerleave', () => { m.h = 0; });
  let on = false;
  const tick = (time: number) => {
    m.x = lerp(m.x, m.tx, 0.08); m.y = lerp(m.y, m.ty, 0.08);
    u.uMouse.value = [m.x, m.y];
    u.uHover.value = lerp(u.uHover.value, m.h, 0.05);
    u.uVel.value = lerp(u.uVel.value, clamp(speed.v / 30, -1, 1), 0.12);
    u.uTime.value = time;
    renderer.render({ scene: mesh });
  };
  new IntersectionObserver(([e]) => {
    if (e!.isIntersecting && !on) { on = true; gsap.ticker.add(tick); }
    else if (!e!.isIntersecting && on) { on = false; gsap.ticker.remove(tick); }
  }).observe(fig);
  // 最初の一枚を描いてから <img> と入れ替える（白い瞬きを出さない）
  tick(0);
  img.style.opacity = '0';
  if (opts.reveal && opts.auto !== false) gsap.to(u.uReveal, { value: 1, duration: 1.6, ease: 'power2.inOut', delay: opts.delay ?? 0 });
  return { reveal: (d = 1.6) => gsap.to(u.uReveal, { value: 1, duration: d, ease: 'power2.inOut' }), u };
}

const FOLLOW_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tA; uniform sampler2D tB; uniform vec2 uImgA; uniform vec2 uImgB; uniform vec2 uFocA; uniform vec2 uFocB;
uniform vec2 uRes; uniform vec4 uRect; uniform vec2 uVel; uniform float uMix; uniform float uShow; uniform float uTime;
varying vec2 vUv;
${NOISE}
void main(){
  vec2 px = vec2(vUv.x, 1. - vUv.y) * uRes;           // 画面の座標（左上が原点）
  vec2 p = (px - uRect.xy) / uRect.zw + .5;            // 写真の中の座標（0–1）
  // 速さで曲がる：中央ほど遅れる
  float bend = (1. - pow(abs(p.y - .5) * 2., 2.));
  p.x += uVel.x * .0016 * bend;
  p.y += uVel.y * .0016 * (1. - pow(abs(p.x - .5) * 2., 2.));
  if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) discard;
  // 出現：縦の筋で上から
  float strand = noise(vec2(p.x * 70., 3.)) * .6 + noise(vec2(p.x * 12., 9.)) * .4;
  float edge = uShow * 1.4 - .2 - strand * .2;
  if (p.y > edge) discard;
  vec2 uv = vec2(p.x, 1. - p.y);
  float sh = clamp(length(uVel) * .0004, 0., .012);
  vec2 dir = length(uVel) > .01 ? normalize(uVel) * vec2(1., -1.) : vec2(0.);
  vec2 ca = cover(uv, uRect.zw, uImgA, uFocA), cb = cover(uv, uRect.zw, uImgB, uFocB);
  vec3 a = vec3(texture2D(tA, ca + dir * sh).r, texture2D(tA, ca).g, texture2D(tA, ca - dir * sh).b);
  vec3 b = vec3(texture2D(tB, cb + dir * sh).r, texture2D(tB, cb).g, texture2D(tB, cb - dir * sh).b);
  // 切り替え：朱の切断線が斜めに上から下へ通り、線の上が新しい写真になる
  float d = (1. - uv.y) * .86 + uv.x * .14;
  float m = smoothstep(uMix + .003, uMix - .003, d);
  vec3 col = mix(b, a, m);
  float line = smoothstep(.007, .0, abs(d - uMix)) * step(0., uMix) * step(uMix, 1.);
  col = mix(col, vec3(.886, .224, .122), line);
  gl_FragColor = vec4(col, 1.);
}`;

/** PC の目次：ホバーで付いてくる写真 */
export function follow(links: HTMLElement[]) {
  if (!supported() || !links.length) return;
  let renderer: Renderer;
  try { renderer = new Renderer({ dpr: Math.min(devicePixelRatio || 1, 1.5), alpha: true, antialias: false }); } catch { return; }
  const gl = renderer.gl;
  const canvas = gl.canvas as HTMLCanvasElement;
  canvas.className = 'glh';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);
  const empty = new Texture(gl);
  const u = {
    tA: { value: empty }, tB: { value: empty }, uImgA: { value: [4, 5] }, uImgB: { value: [4, 5] }, uFocA: { value: [0.5, 0.5] }, uFocB: { value: [0.5, 0.5] },
    uRes: { value: [innerWidth, innerHeight] }, uRect: { value: [0, 0, 300, 375] }, uVel: { value: [0, 0] }, uMix: { value: 1.04 }, uShow: { value: 0 }, uTime: { value: 0 },
  };
  const program = new Program(gl, { vertex: VERT, fragment: FOLLOW_FRAG, uniforms: u, transparent: true });
  if (!(program as unknown as { uniformLocations?: unknown }).uniformLocations) { canvas.remove(); return; }
  const mesh = new Mesh(gl, { geometry: new Triangle(gl), program });
  const size = () => { renderer.setSize(innerWidth, innerHeight); u.uRes.value = [innerWidth, innerHeight]; const w = clamp(innerWidth * 0.2, 220, 340); u.uRect.value[2] = w; u.uRect.value[3] = w * 1.25; };
  size();
  addEventListener('resize', size);
  const cache = new Map<string, Promise<{ tex: Texture; w: number; h: number }>>();
  const tex = (src: string) => { if (!cache.has(src)) cache.set(src, loadTexture(gl, src)); return cache.get(src)!; };
  const pos = { x: innerWidth / 2, y: innerHeight / 2, tx: innerWidth / 2, ty: innerHeight / 2 };
  addEventListener('pointermove', (e) => { pos.tx = e.clientX; pos.ty = e.clientY; }, { passive: true });
  let current = '';
  let running = false;
  const show = { v: 0 };
  const tick = (time: number) => {
    const px = pos.x, py = pos.y;
    pos.x = lerp(pos.x, pos.tx, 0.12); pos.y = lerp(pos.y, pos.ty, 0.12);
    const vx = lerp(u.uVel.value[0]!, pos.x - px, 0.2), vy = lerp(u.uVel.value[1]!, pos.y - py + speed.v * 0.4, 0.2);
    u.uVel.value = [vx, vy];
    // 写真は行の右寄りに。カーソルから少しずらす
    u.uRect.value[0] = pos.x + u.uRect.value[2]! * 0.35;
    u.uRect.value[1] = pos.y;
    u.uShow.value = show.v;
    u.uTime.value = time;
    renderer.render({ scene: mesh });
    if (show.v <= 0.001 && Math.abs(vx) < 0.05 && Math.abs(vy) < 0.05) { gsap.ticker.remove(tick); running = false; gl.clear(gl.COLOR_BUFFER_BIT); }
  };
  const run = () => { if (!running) { running = true; gsap.ticker.add(tick); } };
  const enter = async (a: HTMLElement) => {
    const src = a.dataset.gl!;
    if (!src || a.closest('.wi--plates')) return;
    run();
    gsap.to(show, { v: 1, duration: 0.9, ease: 'expo.out', overwrite: true });
    if (src === current) return;
    current = src;
    const t = await tex(src);
    if (current !== src) return;
    const [fx, fy] = (a.dataset.glFocus || '50% 50%').split(' ').map((v) => parseFloat(v) / 100);
    // B（前の写真）← A、A ← 新しい写真。uMix を 1→0 で溶かす
    u.tB.value = u.tA.value; u.uImgB.value = u.uImgA.value; u.uFocB.value = u.uFocA.value;
    u.tA.value = t.tex; u.uImgA.value = [t.w, t.h]; u.uFocA.value = [fx ?? 0.5, 1 - (fy ?? 0.5)];
    if (u.tB.value === empty) u.uMix.value = 1.04;
    else gsap.fromTo(u.uMix, { value: -0.02 }, { value: 1.04, duration: 0.7, ease: 'power3.inOut', overwrite: true });
  };
  const leave = () => { gsap.to(show, { v: 0, duration: 0.6, ease: 'power2.in', overwrite: true }); };
  for (const a of links) {
    a.addEventListener('pointerenter', () => enter(a));
    a.addEventListener('pointerleave', leave);
    a.addEventListener('focus', () => { const r = a.getBoundingClientRect(); pos.tx = r.left + r.width * 0.55; pos.ty = r.top + r.height / 2; enter(a); });
    a.addEventListener('blur', leave);
    // 先読み（ホバーの直前）
    a.addEventListener('pointerover', () => { tex(a.dataset.gl!); }, { once: true });
  }
  addEventListener('scroll', () => { if (show.v > 0) run(); }, { passive: true });
}
