// C — ATELIER の 3D 空間。
// - 作品（事例写真）を、霧と柔らかな光のある空間に吊る。スクロールでカメラが奥へ進む（各作品の前で少し留まる）。
// - 文字はすべて DOM。CSS 3D 変換で WebGL と同じカメラに載せる（読める・選べる・リンクのまま）。
// - 作品を押すと、カメラがその一枚へ飛び込み、写真が画面を満たしたまま詳細ページへ遷移する。
// three は必要なものだけ import する。
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Group, Mesh, PlaneGeometry, BoxGeometry, MeshBasicMaterial,
  ShaderMaterial, LineSegments, BufferGeometry, Float32BufferAttribute, LineBasicMaterial, Points, Vector3, Vector2,
  CatmullRomCurve3, TextureLoader, Texture, ColorManagement, LinearSRGBColorSpace, NoColorSpace, Matrix4, Object3D,
  DoubleSide, MathUtils, Vector4,
} from 'three';
import { vBasic, fPhoto, fReflect, fFloor, fShadow, fShaft, fDoor, vDust, fDust } from './shaders';

ColorManagement.enabled = false;

type Kind = 'entry' | 'person' | 'work' | 'exit';
type PlatePos = 'word' | 'lead' | 'below' | 'side' | 'center';

interface Plate { el: HTMLElement; pos: PlatePos; obj: Object3D; scale: number; op: number; w: number; h: number; baseY: number; top: boolean }
interface Frame {
  group: Group; pivot: Group; photo: Mesh<PlaneGeometry, ShaderMaterial>; reflect: Mesh<PlaneGeometry, ShaderMaterial>;
  shadow: Mesh; w: number; h: number; outerW: number; outerH: number; angle: number; omega: number;
  reveal: number; loaded: boolean; loading: boolean; hover: number; hoverT: number; dim: number;
  src: string; seed: Vector2; rotY: number; center: Vector3; baseY: number; lift: number; lens: number; lensT: number;
}
interface Stop { el: HTMLElement; kind: Kind; label: string; concerns: string[]; mood: number; match: boolean; hit?: HTMLAnchorElement; hitObj?: Object3D; plates: Plate[]; frame?: Frame; pos: Vector3; tgt: Vector3; z: number }

export interface SpaceOptions {
  walk: HTMLElement;
  onProgress?: (p: number) => void;
  onStop?: (i: number, n: number, label: string) => void;
  lenis?: { scrollTo: (y: number, o?: object) => void; stop: () => void; start: () => void; velocity: number } | undefined;
  go: (href: string) => void;
}

const FOG = new Color('#d9d4ca');
const PAPER = new Color('#efebe4');
const FLOOR = new Color('#cdc7bc');
const INK = new Color('#1b1916');
const FRAME_INK = new Color('#25211d');
const COLUMN = new Color('#c8c2b6');

const clamp = MathUtils.clamp;
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const eps = (v: number) => (Math.abs(v) < 1e-10 ? 0 : v);

export async function startSpace(opt: SpaceOptions) {
  const { walk } = opt;
  const view = walk.querySelector<HTMLElement>('[data-view]')!;
  const camEl = walk.querySelector<HTMLElement>('[data-cam]')!;
  const canvas = walk.querySelector<HTMLCanvasElement>('canvas[data-canvas]')!;

  // ---- renderer
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
  if (!renderer.capabilities.isWebGL2) throw new Error('webgl2');
  renderer.outputColorSpace = LinearSRGBColorSpace;
  renderer.setClearColor(FOG, 1);
  let dprCap = Math.min(devicePixelRatio || 1, innerWidth < 768 ? 1.75 : 2);
  renderer.setPixelRatio(dprCap);

  const scene = new Scene();
  scene.background = FOG.clone();
  scene.fog = new Fog(FOG.clone(), 6, 18);
  const camera = new PerspectiveCamera(36, 1, 0.05, 80);

  // ---- 共通の uniform（霧の範囲）
  const U = { uNear: { value: 6 }, uFar: { value: 18 }, uTime: { value: 0 }, uFog: { value: FOG.clone() } };

  // ---- 停留点（DOM の順）
  const stopEls = Array.from(walk.querySelectorAll<HTMLElement>('[data-stop]'));
  const stops: Stop[] = stopEls.map((el) => ({
    el, kind: el.dataset.stop as Kind, label: el.dataset.label ?? '', concerns: (el.dataset.concerns ?? '').split(' ').filter(Boolean), mood: 0, match: false,
    hit: el.querySelector<HTMLAnchorElement>('[data-hit]') ?? undefined,
    plates: Array.from(el.querySelectorAll<HTMLElement>('[data-plate]')).map((p) => ({ el: p, pos: p.dataset.plate as PlatePos, obj: new Object3D(), scale: 1, op: -1, w: 0, h: 0, baseY: 0, top: p.dataset.plate === 'below' })),
    pos: new Vector3(), tgt: new Vector3(), z: 0,
  }));
  const N = stops.length;

  // ---- 作品の額
  const geoPlane = new PlaneGeometry(1, 1);
  const loader = new TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const blank = new Texture();
  let anyHD = innerWidth >= 768;

  const makeFrame = (st: Stop, i: number): Frame | undefined => {
    const el = st.el;
    const src = anyHD ? el.dataset.texPc : el.dataset.texSp;
    if (!src) return undefined;
    const ratio = parseFloat(el.dataset.ratio || '0.8');
    const group = new Group();
    const pivot = new Group();
    group.add(pivot);
    const photoMat = new ShaderMaterial({
      vertexShader: vBasic, fragmentShader: fPhoto,
      uniforms: { uTex: { value: blank }, uLoaded: { value: 0 }, uReveal: { value: 0 }, uVel: { value: 0 }, uHover: { value: 0 }, uDim: { value: 0 }, uLens: { value: new Vector3(0.5, 0.5, 0.17) }, uLensK: { value: 0 }, uAspect: { value: ratio }, uMode: { value: 0 }, uTexel: { value: new Vector2(1 / 640, 1 / 800) }, uPaper: { value: PAPER }, uSeed: { value: new Vector2(Math.random() * 10, Math.random() * 10) }, uTime: U.uTime, uFog: U.uFog, uNear: U.uNear, uFar: U.uFar },
    });
    const photo = new Mesh(geoPlane, photoMat);
    const mat = new Mesh(geoPlane, new MeshBasicMaterial({ color: PAPER, fog: true }));
    const back = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ color: FRAME_INK, fog: true }));
    pivot.add(back, mat, photo);
    // 吊り線
    const wires = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.45, fog: true }));
    group.add(wires);
    // 寸法線（輪郭を見る部屋）：額の外側に、製図の線のように高さを示す
    const dims = new LineSegments(new BufferGeometry(), new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55, fog: true }));
    dims.visible = false;
    pivot.add(dims);
    (pivot.userData as { dims?: LineSegments }).dims = dims;
    const reflectMat = new ShaderMaterial({
      vertexShader: vBasic, fragmentShader: fReflect, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uTex: photoMat.uniforms.uTex, uLoaded: photoMat.uniforms.uLoaded, uReveal: photoMat.uniforms.uReveal, uInset: { value: new Vector2() }, uPaper: { value: PAPER }, uFloor: { value: FLOOR }, uTime: U.uTime, uFog: U.uFog, uNear: U.uNear, uFar: U.uFar },
    });
    const reflect = new Mesh(geoPlane, reflectMat);
    reflect.renderOrder = 1;
    const shadow = new Mesh(geoPlane, new ShaderMaterial({ vertexShader: vBasic, fragmentShader: fShadow, transparent: true, depthWrite: false, uniforms: { uInk: { value: INK }, uOp: { value: 0.28 }, uNear: U.uNear, uFar: U.uFar } }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    scene.add(group, reflect, shadow);
    const f: Frame = {
      group, pivot, photo, reflect, shadow, w: ratio, h: 1, outerW: 0, outerH: 0, angle: 0, omega: 0, reveal: 0, loaded: false, loading: false,
      hover: 0, hoverT: 0, dim: 0, src, seed: photoMat.uniforms.uSeed!.value as Vector2, rotY: 0, center: new Vector3(), baseY: 0, lift: 0, lens: 0, lensT: 0,
    };
    (f as Frame & { wires: LineSegments; back: Mesh; mat: Mesh }).wires = wires;
    (f as Frame & { back: Mesh }).back = back;
    (f as Frame & { mat: Mesh }).mat = mat;
    void i;
    return f;
  };
  stops.forEach((st, i) => { if (st.kind === 'work' || st.kind === 'person') st.frame = makeFrame(st, i); });

  const sizeFrame = (f: Frame, H: number) => {
    const ratio = f.w / f.h;
    const h = H, w = Math.min(H * ratio, H * 1.25);
    const m = h * 0.085, b = 0.022;
    f.w = ratio; f.h = 1; // 比率を保持
    const ow = w + m * 2, oh = h + m * 2;
    const x = f as Frame & { back: Mesh; mat: Mesh; wires: LineSegments };
    f.photo.scale.set(w, h, 1); f.photo.position.set(0, -oh / 2 - b, 0.026);
    x.mat.scale.set(ow, oh, 1); x.mat.position.set(0, -oh / 2 - b, 0.024);
    x.back.scale.set(ow + b * 2, oh + b * 2, 0.045); x.back.position.set(0, -oh / 2 - b, 0);
    f.outerW = ow + b * 2; f.outerH = oh + b * 2;
    const dx = -(ow / 2 + b + 0.16), t = 0.07, yb = -(oh + 2 * b);
    const dl = (f.pivot.userData as { dims?: LineSegments }).dims;
    dl?.geometry.setAttribute('position', new Float32BufferAttribute([dx, 0, 0.02, dx, yb, 0.02, dx - t, 0, 0.02, dx + t, 0, 0.02, dx - t, yb, 0.02, dx + t, yb, 0.02, dx - t * 0.6, -t * 0.6, 0.02, dx + t * 0.6, t * 0.6, 0.02, dx - t * 0.6, yb - t * 0.6, 0.02, dx + t * 0.6, yb + t * 0.6, 0.02], 3));
    const wx = ow * 0.36;
    x.wires.geometry.setAttribute('position', new Float32BufferAttribute([-wx, 0, 0, -wx * 0.6, 9, 0, wx, 0, 0, wx * 0.6, 9, 0], 3));
    (f.reflect.material.uniforms.uInset!.value as Vector2).set(m / ow, m / oh);
    f.reflect.scale.set(ow, -oh, 1);
    f.shadow.scale.set(ow * 1.5, 1.1, 1);
    // 保存（ワールドの寸法）
    (f as Frame & { pw: number; ph: number }).pw = w; (f as Frame & { ph: number }).ph = h;
  };

  // ---- 床・柱・光・塵・出口
  const floorMat = new ShaderMaterial({ vertexShader: vBasic, fragmentShader: fFloor, depthWrite: false, uniforms: { uBase: { value: FLOOR }, uInk: { value: INK }, uShu: { value: new Color('#9a3a20') }, uMarks: { value: Array.from({ length: 16 }, () => new Vector4()) }, uDraw: { value: 0 }, uLight: { value: 0.085 }, uTime: U.uTime, uFog: U.uFog, uNear: U.uNear, uFar: U.uFar } });
  const floor = new Mesh(new PlaneGeometry(60, 1, 1, 1), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.renderOrder = -1;
  scene.add(floor);
  const columns = new Group();
  scene.add(columns);
  const shafts = new Group();
  scene.add(shafts);
  const shaftOp = { value: 0.22 };
  const shaftMat = (seed: number) => new ShaderMaterial({ vertexShader: vBasic, fragmentShader: fShaft, transparent: true, depthWrite: false, uniforms: { uOp: shaftOp, uSeed: { value: seed }, uTime: U.uTime, uNear: U.uNear, uFar: U.uFar } });
  const door = new Mesh(geoPlane, new ShaderMaterial({ vertexShader: vBasic, fragmentShader: fDoor, transparent: true, depthWrite: false, uniforms: { uOp: { value: 1 }, uTime: U.uTime } }));
  scene.add(door);
  const dustGeo = new BufferGeometry();
  const dust = new Points(dustGeo, new ShaderMaterial({ vertexShader: vDust, fragmentShader: fDust, transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, uSize: { value: 60 }, uPR: { value: renderer.getPixelRatio() } } }));
  scene.add(dust);

  // ---- 配置（画面の向きで組み替える）
  let W = 0, H = 0, sp = false, step = 0, walkTop = 0, dBase = 6, S = 0.004, tanH = 0;
  let floorY = -1.85;

  const layout = () => {
    W = view.clientWidth || innerWidth; H = view.clientHeight || innerHeight;
    sp = W < 768 || W / H < 0.85;
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = sp ? 46 : 34;
    camera.updateProjectionMatrix();
    tanH = Math.tan(MathUtils.degToRad(camera.fov / 2));
    camEl.style.width = W + 'px'; camEl.style.height = H + 'px';

    const frameH = sp ? 1.9 : 2.15;
    const dz = sp ? 6.2 : 7.2;
    // 基準の距離：額の高さが画面の高さの 6 割（SP は幅の 8 割以内）
    dBase = sp ? Math.max(frameH / (0.4 * 2 * tanH), (frameH * 0.8) / (0.78 * 2 * tanH * camera.aspect)) : frameH / (0.6 * 2 * tanH);
    S = (2 * dBase * tanH) / H; // 1px あたりのワールド寸法（停留点で等倍）
    floorY = sp ? -2.2 : -1.85;

    let personSide = -1, workInRoom = 0, room = 0, roomLayout = ''; // 最初の肖像は入口の言葉（右）と反対側へ
    let z = 0;
    stops.forEach((st, i) => {
      st.z = z;
      const f = st.frame;
      // プレートの寸法（px）。相談の理由が出たときの高さも含めて測る
      root.classList.add('measuring');
      st.plates.forEach((p) => { p.w = p.el.offsetWidth; p.h = p.el.offsetHeight; });
      root.classList.remove('measuring');
      const visH = 2 * dBase * tanH, visW = visH * camera.aspect;
      const atScreen = (p: Plate, nx: number, ny: number, depth: number) => {
        // 画面上の位置（-1..1）を、カメラから depth の距離のワールド座標へ
        const k = (dBase - depth) / dBase;
        p.scale = S * k;
        p.obj.position.set((nx * visW) / 2 * k, (ny * visH) / 2 * k, z + depth);
        p.obj.rotation.set(0, 0, 0);
      };
      let cx = 0, cy = 0, bw = 0, bh = 0;
      if (st.kind === 'entry') {
        for (const p of st.plates) {
          // 言葉は上（ヘッダーの下）から、説明は下端から（どちらも画面の比率で置く）
          const hN = (p.h * S) / (visH / 2), wN = (p.w * S) / (visW / 2);
          if (p.pos === 'word') atScreen(p, sp ? 0.36 : 0.3, (sp ? 0.8 : 0.7) - hN / 2, 0);
          else if (p.pos === 'lead') atScreen(p, sp ? -0.9 + wN / 2 : -0.86 + wN / 2, sp ? -0.96 + hN / 2 : -0.9 + hN / 2, 1.4);
          else atScreen(p, 0, 0, 0);
        }
        bw = visW * 0.9; bh = visH * 0.9;
      } else if (st.kind === 'exit') {
        for (const p of st.plates) atScreen(p, 0, sp ? -0.05 : -0.04, 0);
        bw = visW * 0.9; bh = visH * 0.9;
        door.position.set(0, sp ? 0.2 : 0.3, z - 7);
        door.scale.set(sp ? 3.2 : 4.2, sp ? 6.4 : 5.4, 1);
      } else if (f) {
        const isP = st.kind === 'person';
        // 部屋ごと：肖像の側に最初の作品を置き（言葉の後ろに額が重ならない）、以後は左右に振る
        if (isP) { if (room > 0) personSide = -personSide; room++; workInRoom = 0; roomLayout = st.el.dataset.layout ?? ''; }
        const side = isP ? personSide : personSide * (workInRoom % 2 === 0 ? 1 : -1);
        if (!isP) workInRoom++;
        const fh = isP ? frameH * (sp ? 0.74 : 0.84) : frameH * (roomLayout === 'texture' ? 0.9 : 1);
        sizeFrame(f, fh);
        const fw = f.outerW, fho = f.outerH;
        let fx: number, fy: number;
        // 部屋の構図：輪郭＝正面・一直線（寸法線）、光＝斜めに振って光を受ける、質感＝低く寄せる
        const L = isP ? '' : roomLayout;
        const Lmode = roomLayout;
        if (sp) {
          fx = isP ? 0 : L === 'axis' ? 0 : side * 0.14;
          fy = isP ? 1.0 : 0.86;
          f.rotY = isP ? 0 : L === 'axis' ? 0 : -side * (L === 'light' ? 0.14 : 0.06);
        } else {
          fx = isP ? side * 1.45 : side * (L === 'axis' ? 1.0 : L === 'light' ? 1.32 : L === 'texture' ? 1.05 : 1.18);
          fy = isP ? 0.08 : L === 'axis' ? 0.1 : L === 'light' ? [0.3, -0.1, 0.24][workInRoom % 3]! : L === 'texture' ? [-0.06, 0.04, -0.1][workInRoom % 3]! : [0.14, -0.02, 0.2][workInRoom % 3]!;
          f.rotY = -side * (isP ? 0.08 : L === 'axis' ? 0 : L === 'light' ? 0.24 : 0.07);
        }
        const dl = (f.pivot.userData as { dims?: LineSegments }).dims;
        if (dl) dl.visible = L === 'axis';
        f.photo.material.uniforms.uMode!.value = Lmode === 'axis' ? 1 : Lmode === 'light' ? 2 : Lmode === 'texture' ? 3 : Lmode === 'soft' ? 4 : 0;
        // 現像の強さ：部屋の最初の一枚はゆっくり見せ、続く作品は短く
        (f as Frame & { devSpeed: number }).devSpeed = isP || workInRoom === 1 ? 0.55 : 1.25;
        // 額の上端を吊り位置に
        f.group.position.set(fx, fy + fho / 2, z);
        f.baseY = fy;
        f.group.rotation.set(0, f.rotY, 0);
        f.center.set(fx, fy, z);
        f.reflect.position.set(fx, 2 * floorY - fy, z);
        f.reflect.rotation.set(0, f.rotY, 0);
        f.shadow.position.set(fx, floorY + 0.004, z + 0.1);
        cx = fx; cy = fy; bw = fw; bh = fho;
        // プレート
        for (const p of st.plates) {
          const pw = p.w * S, ph = p.h * S;
          p.scale = S;
          p.obj.rotation.set(0, f.rotY, 0);
          p.top = !(p.pos === 'side' && !sp);
          p.el.style.transformOrigin = p.top ? '50% 0' : '50% 50%';
          if (p.pos === 'side' && !sp) {
            const px = fx - side * (fw / 2 + 0.42 + pw / 2);
            p.obj.position.set(px, fy + (fho / 2 - ph / 2) * 0.35, z + 0.15);
            cx = (fx + px) / 2; bw = fw + 0.42 + pw;
            p.obj.rotation.set(0, -f.rotY * 0.6, 0);
          } else {
            // 額の下、左端をそろえる（SP は中央の額の下）
            const left = fx - fw / 2;
            const px = sp ? fx - fw / 2 + pw / 2 : left + pw / 2;
            const py = fy - fho / 2 - 0.16; // 札の上端（下へ伸びる）
            p.obj.position.set(px, py, z + 0.02 - Math.sin(f.rotY) * (px - fx));
            cy = (fy + fho / 2 + py - ph) / 2; bh = fho + 0.16 + ph;
          }
        }
        st.plates.forEach((p) => { p.baseY = p.obj.position.y; });
        // 押せる面（額の外形）
        if (st.hit) {
          st.hit.style.width = (fw / S).toFixed(1) + 'px';
          st.hit.style.height = (fho / S).toFixed(1) + 'px';
          st.hitObj = st.hitObj ?? new Object3D();
          st.hitObj.position.set(fx, fy, z + 0.06);
          st.hitObj.userData.baseY = fy;
          st.hitObj.rotation.set(0, f.rotY, 0);
        }
      }
      // この停留点のカメラ
      const d = Math.max(dBase, bh / ((sp ? 0.78 : 0.86) * 2 * tanH), bw / ((sp ? 0.9 : 0.84) * 2 * tanH * camera.aspect));
      st.tgt.set(cx * (sp ? 0.85 : 0.82), cy - (sp ? 0.25 : 0.06), z);
      st.pos.set(cx * (sp ? 0.5 : 0.48), cy + (sp ? 0.05 : 0.02), z + d);
      if (st.kind === 'entry' || st.kind === 'exit') { st.tgt.set(0, 0, z); st.pos.set(0, 0, z + dBase); }
      z -= dz * (st.kind === 'entry' ? 1.0 : st.kind === 'person' ? 1.1 : roomLayout === 'texture' ? 0.86 : 1);
      void i;
    });
    pathPos = new CatmullRomCurve3(stops.map((s) => s.pos), false, 'centripetal', 0.5);
    pathTgt = new CatmullRomCurve3(stops.map((s) => s.tgt), false, 'centripetal', 0.5);

    // 床・柱・光・塵
    const zEnd = stops[N - 1]!.z - 12;
    floor.scale.set(1, -zEnd + 30, 1);
    floor.position.set(0, floorY, (zEnd + 20) / 2);
    columns.clear();
    const colX = sp ? 2.7 : 4.4;
    for (let cz = 2; cz > zEnd; cz -= dz * 1.4) {
      for (const sx of [-1, 1]) {
        const c = new Mesh(new BoxGeometry(0.55, 14, 0.55), new MeshBasicMaterial({ color: COLUMN, fog: true }));
        c.position.set(sx * colX, floorY + 7, cz + (sx > 0 ? dz * 0.7 : 0));
        columns.add(c);
      }
    }
    shafts.clear();
    let k = 0;
    for (let sz = 1; sz > zEnd; sz -= dz * 1.15) {
      const m = new Mesh(geoPlane, shaftMat(k * 1.7));
      const left = k % 2 === 0;
      m.scale.set(sp ? 1.1 : 1.6, 11, 1);
      m.position.set((left ? -1 : 1) * (sp ? 1.0 : 2.2), 1.6, sz - dz * 0.4);
      m.rotation.set(0, left ? 0.5 : -0.5, left ? 0.42 : -0.42);
      shafts.add(m);
      k++;
    }
    const n = sp ? 160 : 280;
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      pos[j * 3] = (Math.random() - 0.5) * (sp ? 4.5 : 8);
      pos[j * 3 + 1] = floorY + Math.random() * 4.6;
      pos[j * 3 + 2] = 3 + Math.random() * (zEnd - 3);
      seed[j] = Math.random();
    }
    dustGeo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    dustGeo.setAttribute('aSeed', new Float32BufferAttribute(seed, 1));
    (dust.material as ShaderMaterial).uniforms.uPR!.value = renderer.getPixelRatio();

    // 霧：次の作品がうっすら見える距離
    U.uNear.value = dBase * 1.08; U.uFar.value = dBase + dz * 1.45;
    (scene.fog as Fog).near = U.uNear.value; (scene.fog as Fog).far = U.uFar.value;

    // スクロールの長さ
    step = Math.round(H * (sp ? 0.78 : 0.92));
    // 歩く間合い：部屋の境目は長く、同じ部屋の作品の間は短く
    offsets = [0];
    for (let i = 1; i < N; i++) {
      const k = stops[i]!.kind, pk = stops[i - 1]!.kind;
      const w = k === 'person' ? 1.35 : k === 'exit' ? 1.3 : pk === 'person' ? 1.0 : 0.82;
      offsets.push(offsets[i - 1]! + Math.round(step * w));
    }
    walk.style.height = offsets[N - 1]! + H + 'px';
    walkTop = walk.getBoundingClientRect().top + scrollY;
    lastS = -1;
  };

  let pathPos: CatmullRomCurve3, pathTgt: CatmullRomCurve3;
  let offsets: number[] = [0];
  const sOf = (y: number) => {
    const d = clamp(y - walkTop, 0, offsets[N - 1]!);
    let i = 0; while (i < N - 2 && d >= offsets[i + 1]!) i++;
    return clamp(i + (d - offsets[i]!) / Math.max(1, offsets[i + 1]! - offsets[i]!), 0, N - 1);
  };

  // ---- テクスチャ（近い順に読み込む）
  let loadedCount = 0;
  const frames = stops.filter((s) => s.frame).map((s) => s.frame!);
  const total = frames.length;
  const loadFrame = (f: Frame) => {
    if (f.loading) return Promise.resolve();
    f.loading = true;
    return loader.loadAsync(f.src).then((t) => {
      t.colorSpace = NoColorSpace;
      t.anisotropy = Math.min(4, maxAniso);
      const im = t.image as { width?: number; height?: number } | undefined;
      if (im?.width && im.height) (f.photo.material.uniforms.uTexel!.value as Vector2).set(1 / im.width, 1 / im.height);
      renderer.initTexture(t);
      f.photo.material.uniforms.uTex!.value = t;
      f.photo.material.uniforms.uLoaded!.value = 1;
      f.loaded = true;
    }).catch(() => { f.loading = false; }).finally(() => { loadedCount++; opt.onProgress?.(loadedCount / total); });
  };
  let queueBusy = 0;
  const pump = (s: number) => {
    if (queueBusy >= 3) return;
    const order = stops.map((st, i) => ({ st, d: Math.abs(i - s) })).filter((x) => x.st.frame && !x.st.frame.loading).sort((a, b) => a.d - b.d);
    for (const o of order) {
      if (queueBusy >= 3) break;
      if (o.d > 4 && loadedCount < 3) break;
      queueBusy++;
      loadFrame(o.st.frame!).finally(() => { queueBusy--; pump(curS); });
    }
  };

  // ---- 入力
  const pointer = new Vector2(), look = new Vector2();
  let yaw = 0, yawV = 0, dragging = false, dragX = 0, dragMoved = 0, lastDrag = 0;
  const fine = matchMedia('(pointer: fine)').matches;
  if (fine) addEventListener('pointermove', (e) => { pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); }, { passive: true });
  let dragX0 = 0, dragT0 = 0;
  view.addEventListener('pointerdown', (e) => { dragging = true; dragX = dragX0 = e.clientX; dragT0 = performance.now(); dragMoved = 0; lastDrag = performance.now(); });
  addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragX; dragX = e.clientX; dragMoved += Math.abs(dx);
    yawV = dx * (sp ? 0.0032 : 0.0018);
    yaw = clamp(yaw + yawV, sp ? -0.3 : -0.62, sp ? 0.3 : 0.62);
    lastDrag = performance.now();
    if (dragMoved > 8) root.classList.add('is-dragging');
  }, { passive: true });
  const endDrag = (e: PointerEvent) => {
    if (!dragging) return; dragging = false;
    setTimeout(() => root.classList.remove('is-dragging'), 0);
    // 素早く横に払うと、次（前）の作品まで歩く
    const dx = e.clientX - dragX0;
    if (Math.abs(dx) > 60 && performance.now() - dragT0 < 450 && !fly) { gotoStop(Math.round(curS) + (dx < 0 ? 1 : -1)); yawV *= 0.3; }
  };
  addEventListener('pointerup', endDrag); addEventListener('pointercancel', endDrag);
  view.addEventListener('click', (e) => { if (dragMoved > 10) { e.preventDefault(); e.stopPropagation(); } }, true);

  // ホバー（DOM の押せる面）
  stops.forEach((st) => {
    if (!st.hit || !st.frame) return;
    st.hit.addEventListener('pointerenter', () => { st.frame!.hoverT = 1; });
    st.hit.addEventListener('pointerleave', () => { st.frame!.hoverT = 0; st.frame!.lensT = 0; });
    // PC：写真の上ではルーペ（額の外形から写真の範囲へ換算）
    if (fine) st.hit.addEventListener('pointermove', (e) => {
      const f = st.frame!;
      const r = st.hit!.getBoundingClientRect();
      const pw = (f as Frame & { pw: number }).pw, ph = (f as Frame & { ph: number }).ph;
      const u = ((e.clientX - r.left) / r.width * f.outerW - (f.outerW - pw) / 2) / pw;
      const v = 1 - ((e.clientY - r.top) / r.height * f.outerH - (f.outerH - ph) / 2) / ph;
      const inside = u > 0.04 && u < 0.96 && v > 0.04 && v < 0.96;
      f.lensT = inside ? 1 : 0;
      if (inside) (f.photo.material.uniforms.uLens!.value as Vector3).set(u, v, 0.17);
    });
    st.hit.addEventListener('focus', () => { st.frame!.hoverT = 1; });
    st.hit.addEventListener('blur', () => { st.frame!.hoverT = 0; });
  });

  // キーボード：停留点にフォーカスが入ったら、そこまで歩く
  const gotoStop = (i: number, immediate = false) => {
    const y = walkTop + offsets[clamp(i, 0, N - 1)]!;
    if (opt.lenis && !immediate) opt.lenis.scrollTo(y, { duration: 1.4 }); else scrollTo(0, y);
  };
  walk.addEventListener('focusin', (e) => {
    const i = stopEls.findIndex((el) => el.contains(e.target as Node));
    if (i >= 0 && Math.abs(i - curS) > 0.3) gotoStop(i);
  });

  // ---- 作品へ飛び込む
  const root = document.documentElement;
  let fly: { from: [Vector3, Vector3]; to: [Vector3, Vector3]; t: number; f: Frame } | null = null;
  const tmpA = new Vector3(), tmpB = new Vector3();
  stops.forEach((st) => {
    if (!st.hit || !st.frame) return;
    const triggers = [st.hit, ...Array.from(st.el.querySelectorAll<HTMLAnchorElement>('a[data-fly]'))];
    triggers.forEach((tg) => tg.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (fly) return;
      const f = st.frame!;
      const href = st.hit!.href;
      // 画面を写真で満たす距離
      const pw = (f as Frame & { pw: number }).pw, ph = (f as Frame & { ph: number }).ph;
      const dCover = Math.min(ph / (2 * tanH), pw / (2 * tanH * camera.aspect)) * 0.995;
      const c = tmpA.set(0, -f.outerH / 2, 0.026).applyMatrix4(f.pivot.matrixWorld).clone();
      const nrm = tmpB.set(0, 0, 1).applyQuaternion(f.group.quaternion).clone();
      fly = { from: [camera.position.clone(), curTgt.clone()], to: [c.clone().addScaledVector(nrm, dCover), c], t: 0, f };
      opt.lenis?.stop();
      root.classList.add('is-flying');
      f.angle = 0; f.omega = 0;
      flyStart = performance.now();
      flyDone = () => {
        const img = new Image();
        img.className = 'fly-cover';
        img.alt = '';
        img.src = f.src;
        img.style.viewTransitionName = st.hit!.dataset.vt ?? 'none';
        document.body.append(img);
        const goNow = () => requestAnimationFrame(() => requestAnimationFrame(() => opt.go(href)));
        if (img.complete) goNow(); else { img.onload = goNow; img.onerror = goNow; }
      };
    }));
  });
  let flyStart = 0, flyDone: (() => void) | null = null;
  addEventListener('pageshow', (e) => {
    if (!(e as PageTransitionEvent).persisted) return;
    document.querySelectorAll('.fly-cover').forEach((x) => x.remove());
    fly = null; root.classList.remove('is-flying'); opt.lenis?.start();
    frames.forEach((f) => { f.dim = 0; });
    lastS = -1;
  });

  // ---- 入場（ローダーのあと）
  const intro = { k: 1 };
  const startIntro = (dur = 2.4) => new Promise<void>((res) => {
    const t0 = performance.now();
    const tick = () => {
      const t = clamp((performance.now() - t0) / (dur * 1000), 0, 1);
      intro.k = Math.pow(1 - t, 4);
      if (t < 1) requestAnimationFrame(tick); else res();
    };
    tick();
  });

  // ---- 部屋ごとの空気（担当者の得意に合わせた光と霧の色）
  interface Mood { c: Color; l: number; sh: number }
  const moods: Mood[] = [{ c: FOG.clone(), l: 0.085, sh: 0.22 }];
  let mIdx = 0;
  stops.forEach((st) => {
    if (st.kind === 'person' && st.el.dataset.mood) {
      const [c, l, sh] = st.el.dataset.mood.split(' ');
      moods.push({ c: new Color(c), l: parseFloat(l ?? '0.085'), sh: parseFloat(sh ?? '0.22') });
      mIdx = moods.length - 1;
    }
    st.mood = st.kind === 'entry' || st.kind === 'exit' ? 0 : mIdx;
  });
  const moodC = new Color();
  const applyMood = (s: number) => {
    const i = Math.floor(s), j = Math.min(N - 1, i + 1);
    const a = moods[stops[i]!.mood]!, b = moods[stops[j]!.mood]!;
    const t = smooth(0.2, 0.85, s - i);
    moodC.lerpColors(a.c, b.c, t);
    U.uFog.value.copy(moodC); (scene.background as Color).copy(moodC); (scene.fog as Fog).color.copy(moodC);
    floorMat.uniforms.uLight!.value = a.l + (b.l - a.l) * t;
    shaftOp.value = a.sh + (b.sh - a.sh) * t;
  };

  // ---- 相談から歩く：合う作品へ朱の枝を伸ばし、ほかは霧へ下げる
  let concern: string | null = null;
  const grows = new Float32Array(N);
  const setConcern = (id: string | null) => {
    concern = id;
    const hits: number[] = [];
    stops.forEach((st, i) => {
      st.match = !!id && st.kind === 'work' && st.concerns.includes(id);
      st.el.classList.toggle('is-match', st.match);
      st.el.classList.toggle('is-unmatch', !!id && st.kind === 'work' && !st.match);
      if (st.match) hits.push(i);
    });
    return hits;
  };

  // ---- 毎フレーム
  let curS = 0, lastS = -1, vel = 0, running = true, visible = true;
  const curPos = new Vector3(), curTgt = new Vector3(), v3 = new Vector3(), up = new Vector3(0, 1, 0);
  const camM = new Matrix4();
  let lastLabel = -1;
  let tPrev = performance.now(), frameCount = 0, slowFrames = 0;

  const dwell = (s: number) => {
    const i = Math.floor(s), f = s - i;
    const fe = f - (0.62 * Math.sin(2 * Math.PI * f)) / (2 * Math.PI);
    return clamp((i + fe) / Math.max(1, N - 1), 0, 1);
  };

  const objCSS = (m: Matrix4, top = false) => {
    const e = m.elements;
    return `${top ? 'translate(-50%,0)' : 'translate(-50%,-50%)'}matrix3d(${eps(e[0]!)},${eps(e[1]!)},${eps(e[2]!)},${eps(e[3]!)},${eps(-e[4]!)},${eps(-e[5]!)},${eps(-e[6]!)},${eps(-e[7]!)},${eps(e[8]!)},${eps(e[9]!)},${eps(e[10]!)},${eps(e[11]!)},${eps(e[12]!)},${eps(e[13]!)},${eps(e[14]!)},${eps(e[15]!)})`;
  };
  const camCSS = (m: Matrix4) => {
    const e = m.elements;
    return `matrix3d(${eps(e[0]!)},${eps(-e[1]!)},${eps(e[2]!)},${eps(e[3]!)},${eps(e[4]!)},${eps(-e[5]!)},${eps(e[6]!)},${eps(e[7]!)},${eps(e[8]!)},${eps(-e[9]!)},${eps(e[10]!)},${eps(e[11]!)},${eps(e[12]!)},${eps(-e[13]!)},${eps(e[14]!)},${eps(e[15]!)})`;
  };
  const objM = new Matrix4(), sc = new Vector3();

  const placeDOM = () => {
    const fovPx = camera.projectionMatrix.elements[5]! * (H / 2);
    camEl.style.transform = `perspective(${fovPx}px) translateZ(${fovPx}px)${camCSS(camera.matrixWorldInverse)}translate(${W / 2}px,${H / 2}px)`;
    const near = U.uNear.value, far = U.uFar.value;
    for (let i = 0; i < N; i++) {
      const st = stops[i]!;
      const near2 = Math.abs(i - curS) < 2.6;
      for (const p of st.plates) {
        let op = 0;
        if (near2) {
          v3.copy(p.obj.position).applyMatrix4(camera.matrixWorldInverse);
          const dv = -v3.z;
          const ad = i - curS;
          const win = st.kind === 'person' && ad > 0 ? (1 - smooth(0.55, 1.05, ad)) * (ad > 0.3 ? 0.75 : 1) : 1 - smooth(0.28, 0.62, Math.abs(ad));
          op = (1 - smooth(near, far, dv)) * smooth(0.9, 2.4, dv) * win;
          if (fly) op *= 1 - clamp(fly.t * 3, 0, 1);
          if (concern && st.frame && !st.match) op *= 0.5;
        }
        op = Math.round(op * 100) / 100;
        if (op > 0.003 || p.op !== 0) {
          p.obj.updateMatrix();
          objM.copy(p.obj.matrix).scale(sc.set(p.scale, p.scale, p.scale));
          p.el.style.transform = objCSS(objM, p.top);
        }
        if (op !== p.op) { p.el.style.opacity = String(op); p.el.style.pointerEvents = op > 0.25 ? '' : 'none'; p.op = op; }
      }
      if (st.hit && st.hitObj) {
        const f = st.frame!;
        if (near2) {
          st.hitObj.updateMatrix();
          objM.copy(st.hitObj.matrix).scale(sc.set(S, S, S));
          st.hit.style.transform = objCSS(objM);
        }
        const on = near2 && Math.abs(i - curS) < 0.6 && !fly;
        st.hit.style.pointerEvents = on ? '' : 'none';
        void f;
      }
    }
  };

  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - tPrev) / 1000); tPrev = now;
    U.uTime.value += dt;
    // スクロール位置 → 停留点
    const raw = sOf(scrollY);
    curS = raw;
    const lv = opt.lenis?.velocity ?? 0;
    vel += (clamp(lv / 45, -1, 1) - vel) * 0.08;
    pump(curS);

    const u = dwell(curS);
    pathPos.getPoint(u, curPos);
    pathTgt.getPoint(u, curTgt);
    // 入場：上の奥から降りてくる
    if (intro.k > 0.0001) { curPos.y += intro.k * 0.9; curPos.z += intro.k * 7; curTgt.y += intro.k * 0.4; }
    // 視線：ポインタ（PC）、ドラッグ（SP）
    look.x += (pointer.x * 0.38 - look.x) * 0.05; look.y += (pointer.y * 0.22 - look.y) * 0.05;
    if (!dragging) { yawV *= 0.92; yaw += yawV; if (now - lastDrag > 1600) yaw *= 0.97; }
    yaw = clamp(yaw, sp ? -0.3 : -0.62, sp ? 0.3 : 0.62);
    v3.copy(curTgt).sub(curPos).applyAxisAngle(up, -yaw);
    curTgt.copy(curPos).add(v3);
    curTgt.x += look.x; curTgt.y -= look.y;
    curPos.y += Math.sin(U.uTime.value * 0.6) * 0.015;

    if (fly) {
      fly.t = clamp((now - flyStart) / 1150, 0, 1);
      const e = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - Math.pow(-2 * fly.t + 2, 3) / 2;
      camera.position.lerpVectors(fly.from[0], fly.to[0], e);
      v3.lerpVectors(fly.from[1], fly.to[1], Math.min(1, e * 1.15));
      camera.up.set(0, 1, 0);
      camera.lookAt(v3);
      frames.forEach((f) => { f.dim += ((f === fly!.f ? 0 : 1) - f.dim) * 0.08; });
      if (fly.t >= 1 && flyDone) { const d = flyDone; flyDone = null; d(); }
    } else {
      camera.position.copy(curPos);
      camera.lookAt(curTgt);
      camera.rotateZ(-look.x * 0.035);
    }
    camera.updateMatrixWorld();

    // 作品：揺れ（吊られた額が、通り過ぎる風でわずかに揺れる）・現像・ホバー
    for (let i = 0; i < N; i++) {
      const f = stops[i]!.frame;
      if (!f) continue;
      const dist = Math.abs(i - curS);
      const prox = Math.exp(-dist * 1.1);
      const force = -vel * prox * (1 - prox * 0.7) * 0.0034 * (i % 2 ? 1 : -1);
      f.omega += -f.angle * 0.018 - f.omega * 0.06 + force;
      f.angle += f.omega;
      f.pivot.rotation.z = f.angle * 0.6;
      f.pivot.rotation.x = f.angle * 1.4;
      if (f.loaded && dist < 1.45) f.reveal = Math.min(1, f.reveal + dt * ((f as Frame & { devSpeed?: number }).devSpeed ?? 0.62) * (concern ? 2.2 : 1));
      // 通り過ぎた作品は、吊り線ごと上へ引き上げられて道をあける
      const pass = smooth(0.02, 0.55, curS - i);
      const ly = Math.pow(pass, 1.5) * (sp ? 5.4 : 3.6);
      f.group.position.y = f.baseY + f.outerH / 2 + ly;
      f.reflect.position.y = 2 * floorY - f.baseY - ly;
      (f.shadow.material as ShaderMaterial).uniforms.uOp!.value = 0.28 * (1 - pass);
      for (const p of stops[i]!.plates) p.obj.position.y = p.baseY + ly;
      if (stops[i]!.hitObj) stops[i]!.hitObj!.position.y = (stops[i]!.hitObj!.userData.baseY as number) + ly;
      if (!fly) f.dim += ((concern && !stops[i]!.match ? 0.62 : 0) - f.dim) * 0.06;
      f.hover += (f.hoverT - f.hover) * 0.1;
      f.pivot.position.z = f.hover * 0.12;
      f.lens += (f.lensT * (fly ? 0 : 1) - f.lens) * 0.14;
      const u2 = f.photo.material.uniforms;
      u2.uLensK!.value = f.lens;
      u2.uReveal!.value = f.reveal; u2.uVel!.value = vel * (1 - prox * 0.85) * 1.8; u2.uHover!.value = f.hover; u2.uDim!.value = f.dim;
      f.group.visible = f.reflect.visible = f.shadow.visible = dist < 3.2;
    }
    floorMat.uniforms.uDraw!.value = camera.position.z - (sp ? 7 : 9);
    applyMood(curS);
    const marks = floorMat.uniforms.uMarks!.value as Vector4[];
    let mk = 0;
    for (let i = 0; i < N && mk < 16; i++) {
      const st = stops[i]!;
      if (st.kind !== 'work' || !st.frame) continue;
      grows[i] = clamp(grows[i]! + ((st.match ? 1 : 0) - grows[i]!) * dt * 2.2, 0, 1);
      const g = grows[i]! < 0.002 ? 0 : grows[i]!;
      marks[mk++]!.set(st.frame.center.x || 0.001, st.z, g, 0);
    }
    for (; mk < 16; mk++) marks[mk]!.set(1, 0, 0, 0);
    door.material.uniforms.uOp!.value = smooth(N - 3.5, N - 1, curS);

    renderer.render(scene, camera);
    placeDOM();

    // 現在地
    const idx = Math.round(curS);
    if (idx !== lastLabel) { lastLabel = idx; opt.onStop?.(idx, N, stops[idx]!.label); }
    root.classList.toggle('is-walking', curS > 0.05 && curS < N - 1.05);
    root.classList.toggle('at-start', curS < 0.08);

    // 重い端末では画質を下げる
    if (frameCount < 150) {
      frameCount++;
      if (dt > 0.026) slowFrames++;
      if (frameCount === 150 && slowFrames > 60 && dprCap > 1) {
        dprCap = 1; renderer.setPixelRatio(1); layout();
        dust.visible = false;
      }
    }
  };

  // 画面外・タブ非表示では止める
  const io = new IntersectionObserver(([en]) => { visible = !!en?.isIntersecting; }, { rootMargin: '0px' });
  io.observe(walk);
  document.addEventListener('visibilitychange', () => { running = !document.hidden; });
  let raf = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (!running || !visible) { tPrev = now; return; }
    frame(now);
  };

  // リサイズ（SP のアドレスバーの伸縮では組み替えない）
  let lastW = innerWidth, lastH = innerHeight;
  addEventListener('resize', () => {
    if (innerWidth === lastW && Math.abs(innerHeight - lastH) < 140) return;
    lastW = innerWidth; lastH = innerHeight;
    layout();
  });

  layout();
  // 最初の 3 点を先に
  await Promise.all(stops.slice(0, 5).filter((s) => s.frame).slice(0, 3).map((s) => { queueBusy++; return loadFrame(s.frame!).finally(() => { queueBusy--; }); }));
  frame(performance.now());
  raf = requestAnimationFrame(loop);

  const api = {
    startIntro,
    gotoStop,
    setConcern,
    get s() { return curS; },
    offsets: () => offsets.map((o) => o + walkTop),
    relayout: layout,
    get count() { return N; },
    labels: stops.map((s) => s.label),
    destroy() { cancelAnimationFrame(raf); io.disconnect(); renderer.dispose(); },
  };
  (window as unknown as { __walk?: typeof api }).__walk = api;
  return api;
}
