/**
 * 映写の層（WebGL / ogl）。
 *  1. plates: [data-plate] の位置に「動く写真」を描く。DOM の <img> と同じ位置・大きさに 1 枚の板を合わせ、
 *     疑似の奥行きマップで 2.5D の視差（マウス・スクロール・ゆっくりした揺れ）、ケン・バーンズの寄り、
 *     スクロール速度での RGB のずれ、シャッターの開き（--rv）、映画のグレードをかける。
 *  2. projector: 画面全体の上に、24fps のフィルムグレインと光漏れ（速度・カットで強まる）を screen で重ねる。
 * 画面外の写真は描かない。DPR は 2 まで。失敗したら何もしない（<img> のまま）。
 */
import { Renderer, Camera, Transform, Program, Mesh, Plane, Texture, Triangle } from 'ogl';

const VERT = /* glsl */ `
attribute vec3 position; attribute vec2 uv;
uniform mat4 modelViewMatrix; uniform mat4 projectionMatrix;
uniform float uSkew; uniform vec2 uPlane;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.x += p.y * uSkew * (uPlane.y / uPlane.x);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const PLATE = /* glsl */ `
precision highp float;
uniform sampler2D tMap; uniform sampler2D tDepth;
uniform vec2 uPlane; uniform vec2 uImage; uniform vec2 uFocus; uniform vec2 uMouse;
uniform float uTime; uniform float uProg; uniform float uVel; uniform float uAlpha; uniform float uReveal;
uniform float uZoom; uniform float uDepth; uniform float uHover; uniform float uHasDepth; uniform float uSeed;
uniform float uFocusD; uniform float uDof;
varying vec2 vUv;

vec2 coverUv(vec2 uv, float zoom, vec2 pan) {
  float rp = uPlane.x / uPlane.y, ri = uImage.x / uImage.y;
  vec2 s = rp > ri ? vec2(1.0, ri / rp) : vec2(rp / ri, 1.0);
  s /= zoom;
  vec2 o = clamp(uFocus + pan - s * 0.5, vec2(0.0), vec2(1.0) - s);
  return o + uv * s;
}

void main() {
  // シャッター（上下から開く細いスリット）
  float hf = uReveal * 0.5;
  float dy = abs(vUv.y - 0.5);
  if (dy > hf + 0.001) discard;

  float t = uTime * 0.18 + uSeed;
  vec2 drift = vec2(sin(t) * 0.5, cos(t * 0.8) * 0.35);
  float zoom = uZoom * (1.03 + uProg * 0.045 + uHover * 0.035);
  vec2 pan = vec2(0.0, (uProg - 0.5) * 0.035);
  vec2 uv = coverUv(vUv, zoom, pan);
  // 2.5D: 奥行き（白 = 手前）に応じて見る位置をずらす
  float d = uHasDepth > 0.5 ? texture2D(tDepth, uv).r : 0.5;
  vec2 look = vec2(uMouse.x * 0.9 + drift.x, uMouse.y * 0.6 + drift.y + (uProg - 0.5) * 1.4);
  vec2 s = vec2(1.0) / zoom;
  uv -= (d - 0.45) * look * uDepth * 0.028 * s;
  uv = clamp(uv, 0.001, 0.999);
  // 速度で RGB がずれる（縦方向）
  vec2 off = vec2(0.0, clamp(uVel, -1.0, 1.0) * 0.005);
  vec3 col;
  col.r = texture2D(tMap, uv + off).r;
  col.g = texture2D(tMap, uv).g;
  col.b = texture2D(tMap, uv - off).b;
  // ピント送り: 奥行きマップの値とピントの面（uFocusD）の差だけぼかす（被写界深度）
  float coc = uDof * smoothstep(0.14, 0.55, abs(d - uFocusD)) * uHasDepth;
  if (coc > 0.01) {
    float rp = uPlane.x / uPlane.y, ri = uImage.x / uImage.y;
    vec2 sv = (rp > ri ? vec2(1.0, ri / rp) : vec2(rp / ri, 1.0)) / zoom;
    vec2 k = coc * 9.0 / uPlane * sv;
    vec3 acc = col;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.785398 + uSeed;
      vec2 o = vec2(cos(a), sin(a)) * k;
      acc += texture2D(tMap, clamp(uv + o, 0.001, 0.999)).rgb;
      acc += texture2D(tMap, clamp(uv + o * 0.45, 0.001, 0.999)).rgb;
    }
    col = acc / 17.0;
  }
  // グレード: 黒を少し浮かせ、影は冷たく、光は温かく
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col * vec3(1.06, 1.0, 0.9), smoothstep(0.45, 1.0, l) * 0.6);
  col += vec3(-0.004, 0.006, 0.014) * (1.0 - l);
  col = col * 0.96 + 0.022;
  // 周辺減光
  float v = smoothstep(1.05, 0.25, length((vUv - 0.5) * vec2(1.0, 1.15)));
  col *= mix(0.72, 1.0, v);
  // シャッターの縁に光の線
  float edge = 1.0 - smoothstep(0.0, 0.012, hf - dy);
  col += edge * (1.0 - uReveal) * 0.9 * vec3(1.0, 0.86, 0.66);
  col += uHover * 0.03;
  gl_FragColor = vec4(col * uAlpha, uAlpha);
}`;

const PROJ_V = /* glsl */ `
attribute vec2 position; attribute vec2 uv; varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position, 0.0, 1.0); }`;

const PROJ = /* glsl */ `
precision highp float;
uniform float uTime; uniform float uFrame; uniform vec2 uRes; uniform float uVel; uniform float uFlash; uniform float uLeak; uniform float uScroll;
varying vec2 vUv;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 px = gl_FragCoord.xy;
  float g = hash(px * 0.731 + vec2(uFrame * 13.17, uFrame * 7.31));
  float g2 = hash(px.yx * 1.137 + vec2(uFrame * 3.7, uFrame * 11.9));
  float grain = max(0.0, (g + g2 - 1.0)) * 0.065;
  // 光漏れ: 画面の端から入る琥珀と赤の柔らかい光。速度とカットで強まる
  float a = uScroll * 0.0009 + uTime * 0.05;
  vec2 p1 = vec2(-0.12 + 0.08 * sin(a * 1.7), 0.25 + 0.35 * sin(a));
  vec2 p2 = vec2(1.1 + 0.06 * cos(a * 1.3), 0.75 + 0.3 * cos(a * 0.7));
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  float l1 = exp(-pow(length((vUv - p1) * asp) / 0.55, 2.0));
  float l2 = exp(-pow(length((vUv - p2) * asp) / 0.45, 2.0));
  float k = uLeak * (0.3 + min(abs(uVel), 1.0) * 0.45) + uFlash * 0.7;
  vec3 leak = (vec3(1.0, 0.45, 0.12) * l1 + vec3(0.95, 0.2, 0.12) * l2) * k * 0.32;
  // カットの瞬間の白い一瞬（フラッシュ）
  vec3 flash = vec3(1.0, 0.93, 0.82) * uFlash * 0.22;
  // まれなほこり
  float dust = step(0.99993, hash(floor(gl_FragCoord.xy / 2.0) + vec2(uFrame * 1.3, uFrame * 0.7))) * 0.3;
  vec3 col = max(vec3(grain), 0.0) + leak + flash + dust;
  gl_FragColor = vec4(col, 1.0);
}`;

type PlateRec = {
  el: HTMLElement; img: HTMLImageElement; mesh?: Mesh; program?: Program; visible: boolean;
  hover: number; hoverT: number; focus: [number, number]; seed: number; ready: boolean;
  fd: number; fdHover: number | null; lastA: number; rackAt: number; depthData: ImageData | null; dof: number;
};

export type GL = {
  flash: (k?: number) => void;
  setVelocity: (v: number) => void;
  refresh: () => void;
  render: (time: number) => void;
  leak: (k: number) => void;
};

export function startGL(opts: { touch: boolean }): GL | null {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-gl-plates]');
  const pcanvas = document.querySelector<HTMLCanvasElement>('[data-gl-proj]');
  if (!canvas || !pcanvas) return null;
  let renderer: Renderer, prenderer: Renderer;
  try {
    const dpr = Math.min(devicePixelRatio || 1, opts.touch ? 1.75 : 2);
    renderer = new Renderer({ canvas, dpr, alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
    prenderer = new Renderer({ canvas: pcanvas, dpr: 1, alpha: false, antialias: false });
  } catch {
    return null;
  }
  const gl = renderer.gl;
  gl.clearColor(0, 0, 0, 0);
  const camera = new Camera(gl, { left: -1, right: 1, top: 1, bottom: -1, near: 0.1, far: 10 });
  camera.position.z = 5;
  const scene = new Transform();
  const geometry = new Plane(gl, { widthSegments: 1, heightSegments: 1 });
  const blank = new Texture(gl, { image: new Uint8Array([128, 128, 128, 255]), width: 1, height: 1 });

  const pgl = prenderer.gl;
  const proj = new Program(pgl, {
    vertex: PROJ_V, fragment: PROJ,
    uniforms: { uTime: { value: 0 }, uFrame: { value: 0 }, uRes: { value: [1, 1] }, uVel: { value: 0 }, uFlash: { value: 0 }, uLeak: { value: 0.22 }, uScroll: { value: 0 } },
  });
  const pmesh = new Mesh(pgl, { geometry: new Triangle(pgl), program: proj });

  let W = innerWidth, H = innerHeight;
  const resize = () => {
    W = innerWidth; H = innerHeight;
    renderer.setSize(W, H); prenderer.setSize(W, H);
    camera.orthographic({ left: -W / 2, right: W / 2, top: H / 2, bottom: -H / 2, near: 0.1, far: 10 });
    proj.uniforms.uRes.value = [W, H];
  };
  resize();
  addEventListener('resize', resize);

  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  if (!opts.touch) addEventListener('pointermove', (e) => { mouse.tx = (e.clientX / W) * 2 - 1; mouse.ty = -((e.clientY / H) * 2 - 1); }, { passive: true });

  const plates: PlateRec[] = [];
  const io = new IntersectionObserver((ents) => {
    for (const e of ents) {
      const p = plates.find((x) => x.el === e.target);
      if (!p) continue;
      p.visible = e.isIntersecting;
      // 透明・スリット状に切られた <img> はブラウザの遅延読み込みが始まらないことがあるので、近づいたら読み込む
      if (e.isIntersecting && !p.img.complete) p.img.loading = 'eager';
    }
  }, { rootMargin: '25% 0px 25% 0px' });

  const texLoader = (url: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = rej; i.src = url; });

  const add = (el: HTMLElement) => {
    if (plates.some((p) => p.el === el)) return;
    const img = el.querySelector('img');
    if (!img) return;
    // CSS で決めた初期値（--a など）を、毎フレーム読める inline に写す
    const cs = getComputedStyle(el);
    for (const k of ['--a', '--rv', '--z', '--sk']) if (!el.style.getPropertyValue(k)) { const v = cs.getPropertyValue(k).trim(); if (v) el.style.setProperty(k, v); }
    const isWide = !!el.dataset.focusWide && matchMedia('(min-width: 1024px)').matches;
    const depthUrl = isWide ? el.dataset.depthWide : el.dataset.depth;
    const [fx, fy] = ((isWide ? el.dataset.focusWide : el.dataset.focus) ?? '50% 40%').split(' ').map((s) => parseFloat(s) / 100);
    const rec: PlateRec = { el, img, visible: false, hover: 0, hoverT: 0, focus: [fx ?? 0.5, fy ?? 0.4], seed: Math.random() * 10, ready: false, fd: 0.2, fdHover: null, lastA: 0, rackAt: -10, depthData: null, dof: parseFloat(el.dataset.dof ?? '1') };
    plates.push(rec);
    io.observe(el);
    if (!opts.touch) {
      const link = el.closest('a') ?? el;
      link.addEventListener('pointerenter', () => (rec.hoverT = 1));
      link.addEventListener('pointerleave', () => { rec.hoverT = 0; rec.fdHover = null; });
      // ファインダーで合焦: カーソルの下の奥行きにピントを合わせる
      el.addEventListener('pointermove', (e) => {
        if (!rec.depthData) return;
        const r = el.getBoundingClientRect();
        const rp = r.width / r.height, ri = (img.naturalWidth || 1) / (img.naturalHeight || 1);
        const sv = rp > ri ? [1, ri / rp] : [rp / ri, 1];
        const ox = Math.min(Math.max(rec.focus[0] - sv[0]! / 2, 0), 1 - sv[0]!), oy = Math.min(Math.max(rec.focus[1] - sv[1]! / 2, 0), 1 - sv[1]!);
        const u = ox + ((e.clientX - r.left) / r.width) * sv[0]!, v = oy + ((e.clientY - r.top) / r.height) * sv[1]!;
        const D = rec.depthData, x = Math.min(D.width - 1, Math.max(0, Math.round(u * D.width))), y = Math.min(D.height - 1, Math.max(0, Math.round(v * D.height)));
        rec.fdHover = D.data[(y * D.width + x) * 4]! / 255;
      });
    }
    const build = async () => {
      try {
        await img.decode().catch(() => {});
        const tex = new Texture(gl, { image: img, generateMipmaps: false, minFilter: gl.LINEAR });
        let depthTex = blank, hasDepth = 0;
        if (depthUrl) {
          try {
            const di = await texLoader(depthUrl); depthTex = new Texture(gl, { image: di, generateMipmaps: false }); hasDepth = 1;
            const cv = document.createElement('canvas'); cv.width = di.naturalWidth; cv.height = di.naturalHeight;
            const c2 = cv.getContext('2d', { willReadFrequently: true }); if (c2) { c2.drawImage(di, 0, 0); rec.depthData = c2.getImageData(0, 0, cv.width, cv.height); }
          } catch {}
        }
        const program = new Program(gl, {
          vertex: VERT, fragment: PLATE, transparent: true, depthTest: false, depthWrite: false,
          uniforms: {
            tMap: { value: tex }, tDepth: { value: depthTex }, uHasDepth: { value: hasDepth },
            uPlane: { value: [1, 1] }, uImage: { value: [img.naturalWidth || 1, img.naturalHeight || 1] },
            uFocus: { value: [rec.focus[0], 1 - rec.focus[1]] }, uMouse: { value: [0, 0] },
            uTime: { value: 0 }, uProg: { value: 0.5 }, uVel: { value: 0 }, uAlpha: { value: 1 }, uReveal: { value: 1 },
            uZoom: { value: 1 }, uDepth: { value: parseFloat(el.dataset.depthAmt ?? '1') }, uHover: { value: 0 }, uSkew: { value: 0 }, uSeed: { value: rec.seed }, uFocusD: { value: 0.2 }, uDof: { value: rec.dof },
          },
        });
        program.setBlendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        const mesh = new Mesh(gl, { geometry, program });
        mesh.setParent(scene);
        rec.mesh = mesh; rec.program = program; rec.ready = true;
        el.classList.add('is-gl');
      } catch { /* そのまま <img> */ }
    };
    if (img.complete && img.naturalWidth) build();
    else img.addEventListener('load', build, { once: true });
  };

  const scan = () => document.querySelectorAll<HTMLElement>('[data-plate]').forEach(add);
  scan();

  let vel = 0, velT = 0, flashV = 0, leakBase = 0.22, frame = 0, lastFrameT = 0;
  const num = (el: HTMLElement, k: string, d: number) => { const v = el.style.getPropertyValue(k); return v === '' ? d : parseFloat(v); };

  const render = (time: number) => {
    mouse.x += (mouse.tx - mouse.x) * 0.06; mouse.y += (mouse.ty - mouse.y) * 0.06;
    vel += (velT - vel) * 0.12; velT *= 0.9;
    flashV *= 0.9;
    let any = false;
    for (const p of plates) {
      if (!p.mesh || !p.program) continue;
      if (!p.visible) { p.mesh.visible = false; continue; }
      const r = p.el.getBoundingClientRect();
      const a = num(p.el, '--a', 1);
      if (r.width < 2 || r.height < 2 || a <= 0.001 || r.bottom < -40 || r.top > H + 40) { p.mesh.visible = false; continue; }
      any = true;
      p.mesh.visible = true;
      p.mesh.scale.set(r.width, r.height, 1);
      p.mesh.position.set(r.left + r.width / 2 - W / 2, H / 2 - r.top - r.height / 2, 0);
      p.hover += (p.hoverT - p.hover) * 0.08;
      const u = p.program.uniforms;
      u.uPlane.value = [r.width, r.height];
      u.uTime.value = time;
      u.uProg.value = Math.min(1, Math.max(0, (H - r.top) / (H + r.height)));
      u.uVel.value = vel;
      u.uAlpha.value = a;
      u.uReveal.value = num(p.el, '--rv', 1);
      u.uZoom.value = num(p.el, '--z', 1);
      u.uSkew.value = Math.tan((num(p.el, '--sk', 0) * Math.PI) / 180);
      u.uHover.value = p.hover;
      u.uMouse.value = [mouse.x, mouse.y];
      // ピント送り: 画面に入る時は奥（背景）に合い、中央に来るまでに手前（人物）へ送る。カットで現れた時も同じ。
      if (p.lastA <= 0.02 && a > 0.02) p.rackAt = time;
      p.lastA = a;
      const prog = u.uProg.value as number;
      const sm = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
      const byScroll = sm(0.06, 0.3, prog), byTime = sm(0, 0.7, time - p.rackAt);
      const target = p.fdHover ?? 0.12 + 0.66 * Math.min(byScroll, byTime);
      p.fd += (target - p.fd) * (p.fdHover !== null ? 0.12 : 0.2);
      u.uFocusD.value = p.fd;
      // ぼけは「送っている間」だけ。送り終えたら全面にピントが合う（髪をぼかしたままにしない）。PC は合焦の操作中だけ
      const racking = 1 - Math.min(byScroll, byTime);
      u.uDof.value = p.dof * (p.fdHover !== null ? 0.45 : racking);
    }
    if (any) renderer.render({ scene, camera });
    else gl.clear(gl.COLOR_BUFFER_BIT);
    // 映写機は 24fps
    if (time - lastFrameT >= 1 / 24) {
      lastFrameT = time; frame++;
      proj.uniforms.uTime.value = time; proj.uniforms.uFrame.value = frame % 997;
      proj.uniforms.uVel.value = vel; proj.uniforms.uFlash.value = flashV; proj.uniforms.uLeak.value = leakBase;
      proj.uniforms.uScroll.value = scrollY;
      prenderer.render({ scene: pmesh });
    }
  };
  pcanvas.classList.add('on');

  return {
    flash: (k = 1) => { flashV = Math.max(flashV, k); },
    setVelocity: (v: number) => { velT = Math.max(-1.5, Math.min(1.5, v)); },
    refresh: scan,
    render,
    leak: (k: number) => { leakBase = k; },
  };
}
