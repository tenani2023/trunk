/**
 * 白黒の映像に「光を当てる」層（WebGL1）。
 * 映像の明るさの勾配から面の向きを推定し、カーソル／指の位置にある柔らかなキーライトで照らす。
 * 髪の束・櫛の歯・指の節が、光の当たる側だけ浮かぶ。触れていないときは、光がゆっくり巡る。
 * 画面外・タブが裏では描かない。DPR は 2 まで（SP は 1.5）。
 */
import { gsap } from 'gsap';

const VS = `attribute vec2 p; varying vec2 v; void main(){ v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `precision mediump float;
varying vec2 v;
uniform sampler2D t;
uniform vec2 res, tres, lp, focus;
uniform float colour;
uniform float reveal, dim, amt, time;
float lum(vec2 u){ return dot(texture2D(t, u).rgb, vec3(0.299, 0.587, 0.114)); }
float hash(vec2 q){ return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  // cover
  float ra = res.x / res.y, ta = tres.x / tres.y;
  vec2 uv = v;
  if (ra > ta) { float k = ta / ra; uv.y = uv.y * k + (1.0 - k) * (1.0 - focus.y); } else { float k = ra / ta; uv.x = uv.x * k + (1.0 - k) * focus.x; }
  vec2 px = 1.6 / tres;
  float L = lum(uv);
  float gx = lum(uv + vec2(px.x, 0.0)) - lum(uv - vec2(px.x, 0.0));
  float gy = lum(uv + vec2(0.0, px.y)) - lum(uv - vec2(0.0, px.y));
  vec3 n = normalize(vec3(-gx * 2.2, -gy * 2.2, 1.0));
  vec2 fp = v * res;
  vec2 lpx = lp * res;
  float m = max(res.x, res.y);
  vec2 d = (lpx - fp) / m;
  vec3 ld = normalize(vec3(d, 0.32));
  float fall = exp(-dot(d, d) * 7.0); // トップと詳細で同じ光（幅・減衰）
  float diff = max(dot(n, ld), 0.0);
  // 髪の艶（異方性）: 明るさの勾配から毛の流れ（接線）を推定し、光の向きと直交する毛束の稜線だけを光らせる
  vec2 q = px * 6.0;
  float avgL = 0.25 * (lum(uv + vec2(q.x, 0.0)) + lum(uv - vec2(q.x, 0.0)) + lum(uv + vec2(0.0, q.y)) + lum(uv - vec2(0.0, q.y)));
  vec2 gr = vec2(lum(uv + vec2(q.x, 0.0)) - lum(uv - vec2(q.x, 0.0)), lum(uv + vec2(0.0, q.y)) - lum(uv - vec2(0.0, q.y)));
  float gm = length(gr);
  vec2 T = gm > 0.0005 ? normalize(vec2(-gr.y, gr.x)) : vec2(0.0, 1.0);
  vec2 l2 = normalize(lpx - fp + vec2(0.0001));
  float tl = dot(T, l2);
  float kk = sqrt(max(0.0, 1.0 - tl * tl));
  float ridge = smoothstep(-0.05, 0.07, L - avgL);
  float spec = pow(kk, 5.0) * ridge * smoothstep(0.004, 0.03, gm);
  float g = smoothstep(0.03, 0.97, L);
  float base = g * (0.74 + 0.05 * sin(time * 0.3));
  float lit = base + amt * fall * (g * 0.42 * diff + spec * 0.22) - amt * (1.0 - fall) * g * 0.1;
  // 周辺減光
  vec2 c = v - 0.5;
  lit *= mix(0.62, 1.0, smoothstep(0.85, 0.2, length(c * vec2(ra > 1.0 ? 1.0 : 1.4, 1.0))));
  lit *= reveal * (1.0 - dim);
  lit += (hash(gl_FragCoord.xy + time) - 0.5) / 255.0;
  // わずかに青みのあるスレートへ寄せる（無彩色の範囲で）
  vec3 col = vec3(lit) * vec3(0.985, 0.99, 1.0) + vec3(0.106, 0.114, 0.133) * (1.0 - reveal);
  if (colour > 0.5) {
    // 色の写真: 元の色に、指した所だけ柔らかな光と艶
    // 髪の領域（暗めで、細かな筋がある所）だけに光を当てる。肌・背景（なめらかな面）は照らさない。露出に上限
    vec3 src = texture2D(t, uv).rgb;
    float hair = smoothstep(0.62, 0.18, L) * smoothstep(0.008, 0.045, gm);
    float f2 = fall;
    vec3 sheen = vec3(1.0, 0.985, 0.96) * spec * hair * f2 * amt * 0.42;
    float lift = hair * f2 * amt * diff * 0.16;
    // キーライト: 光から離れた所はわずかに沈み、光の側に寄った所だけが起きる
    col = src * (1.0 - amt * 0.2 * (1.0 - f2)) + sheen + src * lift;
    col = min(col, src + 0.3);
  }
  gl_FragColor = vec4(col, 1.0);
}`;

type Src = HTMLVideoElement | HTMLImageElement;
export interface LightOpts { colour?: boolean; focus?: [number, number]; wander?: boolean; target?: HTMLElement }
export function createLight(canvas: HTMLCanvasElement, video: Src, opts: LightOpts = {}) {
  let source: Src = video;
  let isVideo = video instanceof HTMLVideoElement;
  const wander = opts.wander ?? true;
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; } return s; };
  const vs = sh(gl.VERTEX_SHADER, VS), fs = sh(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;
  const pr = gl.createProgram()!; gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([28, 29, 34]));
  const U = (n: string) => gl.getUniformLocation(pr, n);
  const u = { res: U('res'), tres: U('tres'), lp: U('lp'), reveal: U('reveal'), dim: U('dim'), amt: U('amt'), time: U('time'), focus: U('focus'), colour: U('colour') };
  gl.uniform2f(u.focus, opts.focus?.[0] ?? 0.5, opts.focus?.[1] ?? 0.5);
  gl.uniform1f(u.colour, opts.colour ? 1 : 0);

  const state = { reveal: opts.colour ? 1 : 0, dim: 0 };
  let onFirst: (() => void) | null = null;
  const lightPos = { x: 0.62, y: 0.58 }, target = { x: 0.62, y: 0.58 };
  let amt = 0.0, amtT = 1.0;
  let lastInput = -1e9, active = true, hasFrame = false;
  const touch = !matchMedia('(hover: hover)').matches;
  const dprMax = touch ? 1.5 : 2;

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, dprMax);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr));
    gl!.viewport(0, 0, canvas.width, canvas.height);
  }
  resize();

  const setFrom = (cx: number, cy: number) => {
    const r = canvas.getBoundingClientRect();
    target.x = (cx - r.left) / r.width; target.y = 1 - (cy - r.top) / r.height;
    lastInput = performance.now();
  };
  const host = opts.target ?? canvas.parentElement!;
  (opts.target ? host : window).addEventListener('pointermove', (e) => { const pe = e as PointerEvent; if (pe.pointerType === 'mouse') setFrom(pe.clientX, pe.clientY); }, { passive: true });
  // SP: 縦のスワイプは常にスクロール。軽く触れた（タップした）位置へ、光がゆっくり移る
  let ts = { x: 0, y: 0, t: 0 };
  host.addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t) ts = { x: t.clientX, y: t.clientY, t: performance.now() }; }, { passive: true });
  host.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0];
    if (t && Math.hypot(t.clientX - ts.x, t.clientY - ts.y) < 12 && performance.now() - ts.t < 450) setFrom(t.clientX, t.clientY);
  }, { passive: true });
  let sweepUntil = 0, sweepFrom = 0, sweepDur = 1;

  const t0 = performance.now();
  function frame() {
    if (!active || document.hidden) return;
    const now = performance.now();
    const time = (now - t0) / 1000;
    // 触れていない間は、光がゆっくり巡る
    if (now < sweepUntil) {
      // 最初の一度だけ、光が毛流れの上を斜めに通る（操作の案内なしで効果が分かるように）
      const k = 1 - Math.pow(1 - Math.min(1, (now - sweepFrom) / sweepDur), 3);
      target.x = 0.12 + 0.76 * k; target.y = 0.86 - 0.66 * k;
      lastInput = now;
    } else if (now - lastInput > 2600 && wander) {
      target.x = 0.55 + Math.sin(time * 0.23) * 0.28;
      target.y = 0.55 + Math.sin(time * 0.17 + 1.2) * 0.22;
    }
    lightPos.x += (target.x - lightPos.x) * 0.06;
    lightPos.y += (target.y - lightPos.y) * 0.06;
    amtT = now - lastInput > 2600 ? (wander ? 0.55 : 0.4) : 1.0;
    amt += (amtT - amt) * 0.04;
    const ready = isVideo ? (source as HTMLVideoElement).readyState >= 2 : (source as HTMLImageElement).complete && (source as HTMLImageElement).naturalWidth > 0;
    if (ready && (isVideo || !hasFrame)) {
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGB, gl!.RGB, gl!.UNSIGNED_BYTE, source);
      if (!hasFrame) {
        hasFrame = true;
        const w = isVideo ? (source as HTMLVideoElement).videoWidth : (source as HTMLImageElement).naturalWidth;
        const h = isVideo ? (source as HTMLVideoElement).videoHeight : (source as HTMLImageElement).naturalHeight;
        gl!.uniform2f(u.tres, w, h);
        onFirst?.();
      }
    } else if (!hasFrame) { gl!.uniform2f(u.tres, 16, 9); return; }
    gl!.uniform2f(u.res, canvas.width, canvas.height);
    gl!.uniform2f(u.lp, lightPos.x, lightPos.y);
    gl!.uniform1f(u.reveal, state.reveal);
    gl!.uniform1f(u.dim, state.dim);
    gl!.uniform1f(u.amt, amt);
    gl!.uniform1f(u.time, time);
    gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
  }
  gsap.ticker.add(frame);

  return {
    state,
    resize,
    setActive(v: boolean) { active = v; },
    onReady(fn: () => void) { if (hasFrame) fn(); else onFirst = fn; },
    /** 映像を差し替える（工程の切り替え） */
    setSource(v: Src) { if (v === source) return; source = v; isVideo = v instanceof HTMLVideoElement; hasFrame = false; },
    /** 光を決まった位置へ（0..1、上が 0） */
    aim(x: number, y: number, hold = 4000) { target.x = x; target.y = 1 - y; lastInput = performance.now() + hold - 2600; },
    sweep(ms = 2400) { sweepFrom = performance.now(); sweepUntil = sweepFrom + ms; sweepDur = ms; lightPos.x = 0.12; lightPos.y = 0.86; },
  };
}
