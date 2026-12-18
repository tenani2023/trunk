/**
 * カーソルについてくる写真（WebGL / ogl）。
 *  - 動きの速さで、紙のように中ほどが遅れてたわむ（頂点）
 *  - 速さに応じて RGB がわずかにずれる（色）
 *  - 写真の切り替えは、紙の繊維のようなノイズで溶ける（縁に紙の白い線）
 * 見えていないときは描かない。DPR は 2 まで。作れなければ null（DOM の写真で代わる）。
 */
import { Renderer, Program, Mesh, Plane, Texture } from 'ogl';

const vert = /* glsl */ `
attribute vec3 position;
attribute vec2 uv;
uniform vec2 uVel;
uniform float uShow;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  float bx = sin(uv.y * 3.14159);
  float by = sin(uv.x * 3.14159);
  p.x -= uVel.x * 0.16 * bx;
  p.y += uVel.y * 0.16 * by;
  p.xy *= mix(0.82, 1.0, uShow);
  gl_Position = vec4(p, 1.0);
}`;

const frag = /* glsl */ `
precision highp float;
uniform sampler2D uT0;
uniform sampler2D uT1;
uniform float uMix;
uniform float uShow;
uniform float uTime;
uniform vec2 uVel;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 tex(sampler2D t, vec2 uv, vec2 off) {
  return vec3(texture2D(t, uv + off).r, texture2D(t, uv).g, texture2D(t, uv - off).b);
}
void main() {
  vec2 off = vec2(0.0);
  float n = noise(vUv * vec2(5.0, 6.0) + uTime * 0.05) * 0.62 + noise(vUv * vec2(26.0, 40.0)) * 0.38;
  // 下から次の紙焼きが差し込まれる（縁はわずかに繊維で揺れる）
  float d = uMix * 1.12 - vUv.y - (n - 0.5) * 0.05;
  float k = smoothstep(0.0, 0.07, d);
  vec3 c = mix(tex(uT0, vUv, off), tex(uT1, vUv, off), k);
  float edge = (smoothstep(-0.03, 0.0, d) - smoothstep(0.0, 0.05, d)) * step(0.001, uMix) * step(uMix, 0.999);
  c = mix(c, vec3(0.973, 0.965, 0.945), edge * 0.9);
  // 紙焼きの白い縁（たわんでも縁ごと動く）と、縁の内側のわずかな影
  vec2 bd = min(vUv, 1.0 - vUv);
  float rim = step(min(bd.x, bd.y * 0.8), 0.028);
  float inner = smoothstep(0.028, 0.06, min(bd.x, bd.y * 0.8));
  c = mix(c * mix(0.86, 1.0, inner), vec3(0.985, 0.98, 0.965), rim);
  // 出現：下から紙が差し込まれる
  float a = uShow * smoothstep(1.0 - uShow * 1.08, 1.0 - uShow * 1.08 + 0.06, 1.0 - vUv.y);
  gl_FragColor = vec4(c * a, a);
}`;

export function createGLFollower(fl: HTMLElement, fw: number, fh: number) {
  try {
    const pad = 0.3;
    const cw = Math.round(fw * (1 + pad * 2)), ch = Math.round(fh * (1 + pad * 2));
    const renderer = new Renderer({ dpr: Math.min(2, devicePixelRatio || 1), alpha: true, premultipliedAlpha: true, antialias: true, width: cw, height: ch });
    const gl = renderer.gl;
    if (!gl) return null;
    gl.clearColor(0, 0, 0, 0);
    const canvas = gl.canvas as HTMLCanvasElement;
    Object.assign(canvas.style, { position: 'absolute', left: `${-fw * pad}px`, top: `${-fh * pad}px`, width: `${cw}px`, height: `${ch}px` });
    const blank = new Texture(gl, { generateMipmaps: false });
    const program = new Program(gl, {
      vertex: vert, fragment: frag, transparent: true,
      uniforms: { uT0: { value: blank }, uT1: { value: blank }, uMix: { value: 0 }, uShow: { value: 0 }, uTime: { value: 0 }, uVel: { value: [0, 0] } },
    });
    const s = 1 / (1 + pad * 2);
    const mesh = new Mesh(gl, { geometry: new Plane(gl, { width: 2 * s, height: 2 * s, widthSegments: 20, heightSegments: 26 }), program });
    // ここまで来たら DOM の写真を隠し、canvas を使う
    fl.querySelector('img')!.style.visibility = 'hidden';
    fl.appendChild(canvas);
    fl.style.opacity = '1';

    const cache = new Map<string, { tex: Texture; ready: Promise<void> }>();
    const load = (url: string) => {
      let hit = cache.get(url);
      if (hit) return hit;
      const tex = new Texture(gl, { generateMipmaps: false, minFilter: gl.LINEAR, magFilter: gl.LINEAR, wrapS: gl.CLAMP_TO_EDGE, wrapT: gl.CLAMP_TO_EDGE });
      const img = new Image();
      img.decoding = 'async';
      const ready = new Promise<void>((res) => { img.onload = () => { tex.image = img; res(); }; img.onerror = () => res(); });
      img.src = url;
      hit = { tex, ready };
      cache.set(url, hit);
      return hit;
    };

    let showT = 0, show = 0, mix = 0, mixing = false, want = '', cur = '', raf = 0, vx = 0, vy = 0, tvx = 0, tvy = 0, t0 = performance.now();
    const u = program.uniforms;
    const frame = () => {
      show += (showT - show) * 0.12;
      vx += (tvx - vx) * 0.2; vy += (tvy - vy) * 0.2;
      tvx *= 0.9; tvy *= 0.9;
      if (mixing) { mix = Math.min(1, mix + 1 / 40); if (mix >= 1) { u.uT0.value = u.uT1.value; mix = 0; mixing = false; } }
      u.uShow.value = show; u.uMix.value = mix; u.uVel.value = [vx, vy]; u.uTime.value = (performance.now() - t0) / 1000;
      renderer.render({ scene: mesh });
      const busy = mixing || Math.abs(showT - show) > 0.002 || Math.abs(vx) + Math.abs(vy) > 0.002 || showT > 0;
      raf = busy ? requestAnimationFrame(frame) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

    return {
      show(on: boolean) { showT = on ? 1 : 0; kick(); },
      set(url: string) {
        want = url;
        const { tex, ready } = load(url);
        ready.then(() => {
          if (want !== url || cur === url) return;
          if (!cur) { u.uT0.value = tex; cur = url; kick(); return; }
          if (mixing) { if (mix > 0.5) u.uT0.value = u.uT1.value; mix = 0; }
          u.uT1.value = tex; mixing = true; cur = url; kick();
        });
      },
      move(x: number, y: number, dx: number, dy: number) {
        fl.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        tvx = Math.max(-1, Math.min(1, dx / 26)); tvy = Math.max(-1, Math.min(1, dy / 26));
        kick();
      },
    };
  } catch {
    return null;
  }
}
