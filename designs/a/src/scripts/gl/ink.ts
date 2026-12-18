// ページ遷移の墨（最前面の canvas#ink）。満ちる → 移動 → 新しいページで引く。
// WebGL が無いときは CSS の幕（html.ink-in body::before）が同じ役をする。
import { Renderer, Program, Mesh, Triangle } from 'ogl';
import { gsap } from 'gsap';
import { INK_VERT, INK_FRAG } from './shaders';

export class Ink {
  r: Renderer;
  mesh: Mesh;
  u: Record<string, { value: any }>;
  canvas: HTMLCanvasElement;
  raf = 0;
  t0 = performance.now();

  static create(canvas: HTMLCanvasElement): Ink | null {
    try { return new Ink(canvas); } catch { return null; }
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.r = new Renderer({ canvas, alpha: true, premultipliedAlpha: false, dpr: 1, antialias: false });
    const gl = this.r.gl;
    if (!gl) throw new Error('no gl');
    gl.clearColor(0, 0, 0, 0);
    this.u = { uP: { value: 0 }, uDir: { value: 1 }, uTime: { value: 0 }, uAsp: { value: [1, 1] } };
    this.mesh = new Mesh(gl, { geometry: new Triangle(gl), program: new Program(gl, { vertex: INK_VERT, fragment: INK_FRAG, uniforms: this.u, transparent: true, depthTest: false }) });
    this.size();
    addEventListener('resize', () => this.size());
  }

  size() {
    this.r.setSize(Math.ceil(innerWidth / 2), Math.ceil(innerHeight / 2));
    this.canvas.style.width = '100%';
    this.canvas.style.height = '100%';
    this.u.uAsp!.value = [innerWidth / innerHeight, 1];
  }

  private loop = () => {
    this.u.uTime!.value = (performance.now() - this.t0) / 1000;
    this.r.render({ scene: this.mesh });
    this.raf = requestAnimationFrame(this.loop);
  };

  private run(from: number, to: number, dir: number, duration: number, ease: string): Promise<void> {
    cancelAnimationFrame(this.raf);
    this.u.uDir!.value = dir;
    this.u.uP!.value = from;
    this.canvas.style.visibility = 'visible';
    this.loop();
    return new Promise((res) => {
      gsap.to(this.u.uP!, { value: to, duration, ease, onComplete: () => {
        if (to === 0) { cancelAnimationFrame(this.raf); this.r.render({ scene: this.mesh }); this.canvas.style.visibility = 'hidden'; }
        res();
      } });
    });
  }

  /** 墨が満ちる（下から） */
  cover(duration = 0.75) { return this.run(0, 1, 1, duration, 'power2.in'); }
  /** 墨が引く（上へ抜ける） */
  reveal(duration = 1.1) { return this.run(1, 0, 0, duration, 'power2.out'); }
  /** 即座に消す（bfcache から戻ったとき） */
  clear() { cancelAnimationFrame(this.raf); this.u.uP!.value = 0; this.r.render({ scene: this.mesh }); this.canvas.style.visibility = 'hidden'; }
}
