// A「LIQUID」の WebGL エンジン（ogl）。
// DOM の [data-gl] の箱を毎フレーム測り、同じ位置・大きさの板を背面の canvas に描く。
// - 板が画面外なら描かない（IntersectionObserver）。何も見えていないフレームは描画しない
// - DPR は 2 まで（SP は 1.75 まで）。WebGL の作成に失敗したら null（DOM の画像のまま）
import { Renderer, Camera, Transform, Plane, Program, Mesh, Texture, Flowmap, Vec2 } from 'ogl';
import { gsap } from 'gsap';
import { VERT, FRAG } from './shaders';

type U = { value: any };
export interface Item {
  el: HTMLElement;
  media: HTMLImageElement | HTMLVideoElement | null;
  mesh: Mesh;
  u: Record<string, U>;
  tex: Texture;
  tex2: Texture;
  visible: boolean;
  ready: boolean;
  revealed: boolean;
  wait: boolean;
  hover: number;
  hoverTarget: number;
  host: HTMLElement | null;
  par: number;
  override: { x: number; y: number; w: number; h: number; k: number } | null;
  pending: string | null;
  swapping: boolean;
}

const focusOf = (s: string | undefined): [number, number] => {
  const m = (s ?? '50% 35%').match(/(\d+(?:\.\d+)?)%\s+(\d+(?:\.\d+)?)%/);
  return m ? [parseFloat(m[1]!) / 100, parseFloat(m[2]!) / 100] : [0.5, 0.35];
};

export class Liquid {
  canvas: HTMLCanvasElement;
  renderer: Renderer;
  gl: Renderer['gl'];
  camera: Camera;
  scene = new Transform();
  geo: Plane;
  flow: Flowmap;
  items: Item[] = [];
  W = 0;
  H = 0;
  vel = 0;
  bends = new WeakMap<HTMLElement, number>();
  io: IntersectionObserver;
  mouse = new Vec2(-1, -1);
  mVel = new Vec2();
  mLast = { x: 0, y: 0, t: 0 };
  mMoved = false;
  flowLife = 0;
  idle = 0;
  cache = new Map<string, Promise<HTMLImageElement>>();
  target = { x: 0, y: 0, w: 1, h: 1 };

  static create(canvas: HTMLCanvasElement): Liquid | null {
    try {
      const l = new Liquid(canvas);
      return l;
    } catch (e) {
      console.warn('[liquid] WebGL unavailable', e);
      return null;
    }
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const mobile = matchMedia('(max-width: 767px)').matches;
    this.renderer = new Renderer({ canvas, alpha: true, premultipliedAlpha: true, antialias: false, dpr: Math.min(devicePixelRatio || 1, mobile ? 1.75 : 2), powerPreference: 'high-performance' });
    this.gl = this.renderer.gl;
    if (!this.gl) throw new Error('no gl');
    this.gl.clearColor(0, 0, 0, 0);
    this.camera = new Camera(this.gl, { left: -1, right: 1, top: 1, bottom: -1, near: 0.1, far: 100 });
    this.camera.position.z = 10;
    this.geo = new Plane(this.gl, { width: 1, height: 1, widthSegments: 24, heightSegments: 24 });
    this.flow = new Flowmap(this.gl, { size: 128, falloff: 0.22, dissipation: 0.955, alpha: 0.9 });
    this.io = new IntersectionObserver((es) => {
      for (const e of es) {
        const it = this.items.find((i) => i.el === e.target);
        if (it) it.visible = e.isIntersecting;
        if (it && e.isIntersecting) this.maybeReveal(it);
      }
    }, { rootMargin: '25% 25% 25% 25%' });
    this.resize();
    addEventListener('resize', () => this.resize());
    const onMove = (x: number, y: number) => {
      const now = performance.now();
      if (!this.mLast.t) { this.mLast = { x, y, t: now }; return; }
      const dt = Math.max(14, now - this.mLast.t);
      this.mouse.set(x / this.W, 1 - y / this.H);
      this.mVel.set((x - this.mLast.x) / dt, (y - this.mLast.y) / dt);
      this.mLast = { x, y, t: now };
      this.mMoved = true;
      this.flowLife = 90;
    };
    addEventListener('pointermove', (e) => onMove(e.clientX, e.clientY), { passive: true });
    addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) onMove(t.clientX, t.clientY); }, { passive: true });
    canvas.addEventListener('webglcontextlost', () => document.documentElement.classList.remove('gl-on'));
    document.documentElement.classList.add('gl-on');
  }

  resize() {
    this.W = innerWidth;
    this.H = innerHeight;
    this.renderer.setSize(this.W, this.H);
    Object.assign(this.camera, { left: -this.W / 2, right: this.W / 2, top: this.H / 2, bottom: -this.H / 2 });
    this.camera.orthographic({ left: -this.W / 2, right: this.W / 2, top: this.H / 2, bottom: -this.H / 2, near: 0.1, far: 100 });
    for (const it of this.items) { it.u.uView!.value = [this.W, this.H]; it.u.uRes!.value = [this.gl.canvas.width, this.gl.canvas.height]; }
  }

  scan(root: ParentNode = document) {
    root.querySelectorAll<HTMLElement>('[data-gl]').forEach((el) => this.add(el));
  }

  get(el: Element | null): Item | undefined {
    return this.items.find((i) => i.el === el);
  }

  add(el: HTMLElement): Item {
    const ex = this.get(el);
    if (ex) return ex;
    const gl = this.gl;
    const mk = () => new Texture(gl, { generateMipmaps: false, minFilter: gl.LINEAR, magFilter: gl.LINEAR, wrapS: gl.CLAMP_TO_EDGE, wrapT: gl.CLAMP_TO_EDGE });
    const tex = mk();
    const tex2 = mk();
    const ds = el.dataset;
    const u: Record<string, U> = {
      tMap: { value: tex }, tMap2: { value: tex2 }, tFlow: this.flow.uniform,
      uImg: { value: [1, 1] }, uImg2: { value: [1, 1] }, uSize: { value: [1, 1] },
      uFocus: { value: focusOf(ds.focus) }, uRes: { value: [gl.canvas.width, gl.canvas.height] }, uView: { value: [this.W, this.H] },
      uTime: { value: 0 }, uMix: { value: 0 }, uReveal: { value: ds.reveal === 'none' ? 1 : 0 }, uMode: { value: ds.reveal === 'line' ? 1 : 0 },
      uVel: { value: 0 }, uVelAmt: { value: ds.velAmt ? +ds.velAmt : 0 }, uBend: { value: 0 },
      uFlowAmt: { value: ds.flow ? +ds.flow : 0.6 }, uPointer: { value: ds.pointer ? +ds.pointer : 0.6 },
      uHover: { value: 0 }, uAlpha: { value: 1 }, uZoom: { value: 1 + (ds.par ? +ds.par * 0.12 : 0) + (ds.zoom ? +ds.zoom : 0) }, uPar: { value: 0 },
      uSeed: { value: Math.random() * 10 }, uGray: { value: ds.gray ? 1 : 0 }, uDim: { value: ds.dim ? +ds.dim : 0 }, uLight: { value: 1 }, uWind: { value: 0 }, uCenter: { value: ds.center ? focusOf(ds.center) : [0.5, 0.5] },
    };
    const program = new Program(gl, { vertex: VERT, fragment: FRAG, uniforms: u, transparent: true, depthTest: false, depthWrite: false });
    program.setBlendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const mesh = new Mesh(gl, { geometry: this.geo, program });
    mesh.visible = false;
    mesh.setParent(this.scene);
    // 板の写真は箱の直下の <img>／<video> だけ（中に別の写真を含む箱＝紙の場面などは拾わない）
    const media = ds.color ? null : el.querySelector<HTMLImageElement | HTMLVideoElement>(':scope > img, :scope > video');
    const it: Item = {
      el, media, mesh, u, tex, tex2, visible: false, ready: false, revealed: false, wait: ds.wait === '1',
      hover: 0, hoverTarget: 0, host: el.closest<HTMLElement>('[data-carousel]'), par: ds.par ? +ds.par : 0, override: null, pending: null, swapping: false,
    };
    if (ds.z) mesh.renderOrder = +ds.z;
    if (ds.color) mesh.renderOrder = -10;
    this.items.push(it);
    this.io.observe(el);
    const hov = el.closest<HTMLElement>('a, [data-hover]') ?? el;
    if (matchMedia('(hover: hover)').matches) {
      hov.addEventListener('pointerenter', () => (it.hoverTarget = 1));
      hov.addEventListener('pointerleave', () => (it.hoverTarget = 0));
    }
    if (media instanceof HTMLVideoElement) {
      const v = media;
      const go = () => { if (v.readyState >= 2 && v.videoWidth) { this.setMedia(it, v, v.videoWidth, v.videoHeight); } };
      v.addEventListener('loadeddata', go);
      // 映像が読めるまで（または再生できない環境では）静止画（poster）を板に貼る
      if (v.poster) this.load(v.poster).then((im) => { if (!(it.tex.image instanceof HTMLVideoElement)) this.setMedia(it, im, im.naturalWidth, im.naturalHeight); }).catch(() => {});
      go();
    } else if (media) {
      const img = media;
      const go = () => { if (img.naturalWidth) this.setMedia(it, img, img.naturalWidth, img.naturalHeight); };
      if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
    } else if (ds.color) {
      // 単色の板（紙の場面）。墨から液体の縁で紙色へ
      const cv = document.createElement('canvas');
      cv.width = cv.height = 4;
      const g = cv.getContext('2d')!;
      g.fillStyle = ds.color; g.fillRect(0, 0, 4, 4);
      this.setMedia(it, cv as unknown as HTMLImageElement, 4, 4);
    } else if (ds.src) {
      this.load(ds.src).then((im) => this.setMedia(it, im, im.naturalWidth, im.naturalHeight)).catch(() => {});
    }
    return it;
  }

  private setMedia(it: Item, m: HTMLImageElement | HTMLVideoElement, w: number, h: number) {
    it.tex.image = m;
    it.tex.needsUpdate = true;
    it.u.uImg!.value = [w, h];
    it.ready = true;
    it.el.classList.add('is-gl');
    this.maybeReveal(it);
  }

  maybeReveal(it: Item) {
    if (it.revealed || !it.ready || !it.visible || it.wait) return;
    it.revealed = true;
    if (it.u.uReveal!.value >= 1) return;
    const line = it.u.uMode!.value > 0.5;
    gsap.to(it.u.uReveal!, { value: 1, duration: line ? 2.2 : 1.7, ease: line ? 'power2.inOut' : 'power2.out', delay: 0.05 });
  }

  /** 待たせていた板（ヒーロー）を現す */
  release(el: Element, opts: { instant?: boolean; duration?: number } = {}) {
    const it = this.get(el);
    if (!it) return;
    it.wait = false;
    if (opts.instant) { it.u.uReveal!.value = 1; it.revealed = true; return; }
    if (opts.duration) {
      it.revealed = true;
      gsap.to(it.u.uReveal!, { value: 1, duration: opts.duration, ease: 'power3.out' });
      return;
    }
    this.maybeReveal(it);
  }

  load(src: string): Promise<HTMLImageElement> {
    let p = this.cache.get(src);
    if (!p) {
      p = new Promise((res, rej) => {
        const im = new Image();
        im.decoding = 'async';
        im.onload = () => (im.decode ? im.decode().catch(() => {}).then(() => res(im)) : res(im));
        im.onerror = rej;
        im.src = src;
      });
      this.cache.set(src, p);
    }
    return p;
  }

  /** 板の写真を、液体のように溶かして差し替える */
  async swap(el: Element, src: string, duration = 1.25) {
    const it = this.get(el);
    if (!it) return;
    it.pending = src;
    if (it.swapping) return;
    it.swapping = true;
    while (it.pending) {
      const s = it.pending;
      it.pending = null;
      let im: HTMLImageElement;
      try { im = await this.load(s); } catch { continue; }
      if (!it.ready) { this.setMedia(it, im, im.naturalWidth, im.naturalHeight); continue; }
      it.tex2.image = im;
      it.tex2.needsUpdate = true;
      it.u.uImg2!.value = [im.naturalWidth, im.naturalHeight];
      await new Promise<void>((r) => gsap.fromTo(it.u.uMix!, { value: 0 }, { value: 1, duration, ease: 'power1.inOut', onComplete: () => r() }));
      const t = it.tex; it.tex = it.tex2; it.tex2 = t;
      it.u.tMap!.value = it.tex; it.u.tMap2!.value = it.tex2;
      it.u.uImg!.value = it.u.uImg2!.value;
      it.u.uMix!.value = 0;
    }
    it.swapping = false;
  }

  /** 板を全画面へ広げる（一覧 → 詳細の共有要素） */
  expand(el: Element, duration = 0.95, to?: { x: number; y: number; w: number; h: number }): Promise<void> {
    const it = this.get(el);
    if (!it) return Promise.resolve();
    const r = el.getBoundingClientRect();
    it.override = { x: r.left, y: r.top, w: r.width, h: r.height, k: 0 };
    this.target = to ?? { x: 0, y: 0, w: this.W, h: this.H };
    it.mesh.renderOrder = 50;
    it.hoverTarget = 0;
    for (const o of this.items) if (o !== it) gsap.to(o.u.uAlpha!, { value: 0, duration: 0.45, ease: 'power1.out' });
    return new Promise((res) => {
      gsap.to(it.u.uFlowAmt!, { value: 1.2, duration });
      gsap.to(it.u.uGray!, { value: 0, duration: duration * 0.6 });
      gsap.to(it.override!, { k: 1, duration, ease: 'expo.inOut', onComplete: () => res() });
    });
  }

  setBend(host: HTMLElement, v: number) {
    this.bends.set(host, v);
  }

  tick(time: number, scrollVel: number) {
    const W = this.W, H = this.H;
    this.vel += (Math.max(-1, Math.min(1, scrollVel / 45)) - this.vel) * 0.12;
    // フローマップ（ポインタの流れ）
    if (this.flowLife > 0) {
      if (!this.mMoved) { this.mouse.set(-1, -1); this.mVel.set(0, 0); }
      this.mMoved = false;
      this.flow.aspect = W / H;
      this.flow.mouse.copy(this.mouse);
      this.flow.velocity.lerp(this.mVel, this.mVel.len() ? 0.5 : 0.1);
      this.flow.update();
      this.flowLife--;
    }
    let any = false;
    for (const it of this.items) {
      const show = (it.visible || it.override) && it.ready && it.u.uAlpha!.value > 0.001;
      it.mesh.visible = !!show;
      if (!show) continue;
      if (!it.el.isConnected) { it.mesh.visible = false; continue; }
      any = true;
      const r = it.el.getBoundingClientRect();
      let x = r.left, y = r.top, w = r.width, h = r.height;
      if (it.override) {
        const o = it.override, k = o.k;
        const T = this.target;
        x = o.x + (T.x - o.x) * k; y = o.y + (T.y - o.y) * k; w = o.w + (T.w - o.w) * k; h = o.h + (T.h - o.h) * k;
      }
      if (w < 1 || h < 1) { it.mesh.visible = false; continue; }
      it.mesh.scale.set(w, h, 1);
      it.mesh.position.set(x + w / 2 - W / 2, H / 2 - (y + h / 2), 0);
      it.hover += (it.hoverTarget - it.hover) * 0.08;
      const u = it.u;
      u.uSize!.value = [w, h];
      u.uTime!.value = time;
      u.uVel!.value = this.vel;
      u.uHover!.value = it.hover;
      u.uBend!.value = it.host ? this.bends.get(it.host) ?? 0 : 0;
      if (it.par) u.uPar!.value = ((y + h / 2 - H / 2) / H) * it.par * 0.1;
      if (it.media instanceof HTMLVideoElement && it.media.readyState >= 2 && !it.media.paused) it.tex.needsUpdate = true;
    }
    if (any || this.idle < 2) {
      this.renderer.render({ scene: this.scene, camera: this.camera, sort: true });
      this.idle = any ? 0 : this.idle + 1;
    }
  }
}
