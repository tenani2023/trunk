// シェーダー。色はすべて画面の値のまま（ColorManagement を切っている）。
const NOISE = /* glsl */ `
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1., 0.)), f.x), mix(h21(i + vec2(0., 1.)), h21(i + 1.), f.x), f.y); }
`;

export const vBasic = /* glsl */ `
varying vec2 vUv; varying float vDepth; varying vec3 vW;
void main(){
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.);
  vW = w.xyz;
  vec4 mv = viewMatrix * w;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

/** 写真：紙から像が現れる（現像）。速さで髪のようにわずかに波打ち、色が割れる。窓の光が横切る */
export const fPhoto = /* glsl */ `
uniform sampler2D uTex; uniform float uLoaded, uReveal, uTime, uVel, uHover, uDim, uLensK, uAspect, uMode; uniform vec2 uTexel;
uniform vec3 uPaper, uFog, uLens; uniform float uNear, uFar; uniform vec2 uSeed;
varying vec2 vUv; varying float vDepth;
${NOISE}
void main(){
  vec2 uv = (vUv - .5) * (1. - .05 * uHover) + .5;
  // ルーペ：毛先や質感を、その場で2.4倍に
  vec2 dl = (vUv - uLens.xy) * vec2(uAspect, 1.);
  float ld = length(dl);
  float inL = (1. - smoothstep(uLens.z - .004, uLens.z, ld)) * uLensK;
  uv = mix(uv, uLens.xy + (uv - uLens.xy) / 2.4, inL);
  float w = clamp(uVel, -1., 1.);
  uv.x += sin(uv.y * 10. + uTime * 1.6) * .007 * w;
  float sh = .006 * abs(w);
  vec3 tex = vec3(texture2D(uTex, uv + vec2(sh, 0.)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(sh, 0.)).b);
  // 現像。部屋ごとに像の現れ方が違う
  //   0：紙に淡いセピアが浮かぶ  1（輪郭）：まず輪郭の線が引かれ、写真が満ちる
  //   2（光）：白く飛んだ光から、色が落ち着く  3（質感）：粗い粒から、細かな質感へ
  float n = n2(vUv * 3. + uSeed) * .7 + n2(vUv * 11. + uSeed) * .3;
  float r = uReveal * uLoaded;
  float a1 = smoothstep(0., .55, r * 1.25 - n * .25);
  float a2 = smoothstep(.35, 1., r * 1.15 - n * .12);
  float lum = dot(tex, vec3(.299, .587, .114));
  vec3 col;
  if (uMode > .5 && uMode < 1.5) {
    vec2 t = uTexel * 1.6;
    float l00 = dot(texture2D(uTex, uv - t).rgb, vec3(.333)), l20 = dot(texture2D(uTex, uv + vec2(t.x, -t.y)).rgb, vec3(.333));
    float l02 = dot(texture2D(uTex, uv + vec2(-t.x, t.y)).rgb, vec3(.333)), l22 = dot(texture2D(uTex, uv + t).rgb, vec3(.333));
    float l10 = dot(texture2D(uTex, uv - vec2(0., t.y)).rgb, vec3(.333)), l12 = dot(texture2D(uTex, uv + vec2(0., t.y)).rgb, vec3(.333));
    float l01 = dot(texture2D(uTex, uv - vec2(t.x, 0.)).rgb, vec3(.333)), l21 = dot(texture2D(uTex, uv + vec2(t.x, 0.)).rgb, vec3(.333));
    float gx = -l00 - 2. * l01 - l02 + l20 + 2. * l21 + l22, gy = -l00 - 2. * l10 - l20 + l02 + 2. * l12 + l22;
    float edge = smoothstep(.22, .55, length(vec2(gx, gy)));
    float draw = smoothstep(0., .5, r * 1.6 - (1. - vUv.y) * .6 - n * .2);
    col = mix(uPaper, vec3(.11, .1, .09), edge * draw * (1. - a2 * .85));
    col = mix(col, tex, smoothstep(.5, 1., r * 1.1 - n * .08));
  } else if (uMode > 1.5 && uMode < 2.5) {
    vec3 burnt = min(vec3(1.), tex * (1. + (1. - a2) * 2.4) + vec3(.16, .12, .06) * (1. - a2));
    col = mix(uPaper, burnt, a1);
    col = mix(col, tex, a2 * a2);
  } else if (uMode > 2.5) {
    vec2 cell = floor(vUv * vec2(uAspect, 1.) * 70.);
    vec2 g = fract(vUv * vec2(uAspect, 1.) * 70.) - .5;
    float dotR = sqrt(1. - lum) * .62;
    float halftone = 1. - smoothstep(dotR - .08, dotR, length(g));
    vec3 coarse = mix(uPaper, vec3(.13, .12, .11), halftone);
    col = mix(uPaper, coarse, a1);
    col = mix(col, tex, a2);
    col += (h21(cell + uSeed) - .5) * .0;
  } else if (uMode > 3.5) {
    // 手ざわり：霧が晴れるように、ぼけからピントが合う
    vec3 soft = texture2D(uTex, uv, 5. * (1. - a2)).rgb;
    col = mix(uPaper, mix(uPaper, soft, .55), a1);
    col = mix(col, soft, a2);
  } else {
    vec3 sepia = mix(uPaper, vec3(.36, .27, .2), (1. - lum) * .75);
    col = mix(uPaper, sepia, a1);
    col = mix(col, tex, a2);
  }
  float dev = a2;
  float band = vUv.x * .7 + vUv.y * .5 - (fract(uTime * .035 + uSeed.x) * 3.2 - 1.1);
  col += smoothstep(.32, 0., abs(band)) * .055 * dev;
  col = mix(col, uFog, uDim);
  col += (h21(vUv * vec2(731., 537.) + fract(uTime * 7.)) - .5) * .04 * (1. - inL);
  float ring = (smoothstep(uLens.z - .012, uLens.z - .004, ld) - smoothstep(uLens.z, uLens.z + .006, ld)) * uLensK;
  col = mix(col, uPaper, ring * .95);
  col *= 1. - (smoothstep(uLens.z, uLens.z + .05, ld) * (1. - smoothstep(uLens.z + .05, uLens.z + .12, ld))) * .18 * uLensK;
  float f = smoothstep(uNear, uFar, vDepth);
  gl_FragColor = vec4(mix(col, uFog, f), 1.);
}`;

/** 床に映る作品（紙の余白つき）。床に近いほど濃く、遠いほど霧へ */
export const fReflect = /* glsl */ `
uniform sampler2D uTex; uniform float uLoaded, uReveal; uniform vec2 uInset;
uniform vec3 uPaper, uFog, uFloor; uniform float uNear, uFar, uTime;
varying vec2 vUv; varying float vDepth;
${NOISE}
void main(){
  vec2 q = (vUv - uInset) / (1. - 2. * uInset);
  bool inPhoto = q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.;
  vec2 wob = vec2(sin(vUv.y * 40. + uTime) * .004, 0.);
  vec3 c = inPhoto ? mix(uPaper, texture2D(uTex, q + wob).rgb, uLoaded * clamp(uReveal, 0., 1.)) : uPaper;
  float a = pow(vUv.y, 2.6) * .3;
  float f = smoothstep(uNear, uFar, vDepth);
  vec3 col = mix(uFloor, c, a);
  gl_FragColor = vec4(mix(col, uFog, f), (1. - f) * a * 1.6);
}`;

/** 床：コンクリートの斑、障子越しの光、奥へ伸びる墨の線 */
export const fFloor = /* glsl */ `
uniform vec3 uFog, uBase, uInk, uShu; uniform float uNear, uFar, uTime, uDraw, uLight;
uniform vec4 uMarks[16];
varying vec2 vUv; varying float vDepth; varying vec3 vW;
${NOISE}
float shoji(vec2 p){
  vec2 q = p + vec2(uTime * .05, 0.);
  vec2 g = abs(fract(q * vec2(1.25, .9)) - .5);
  float pane = smoothstep(.5, .43, max(g.x, g.y));
  float lane = smoothstep(2.8, .5, abs(p.x + 1.4 + sin(p.y * .12) * 1.2));
  float pool = smoothstep(.35, .75, n2(p * vec2(.25, .08) + 3.));
  float leaves = n2(p * 1.6 + vec2(uTime * .12, uTime * .05)) * .55 + .45;
  return pane * lane * pool * leaves;
}
void main(){
  vec3 col = uBase;
  col *= .96 + n2(vW.xz * 2.2) * .05 + n2(vW.xz * 18.) * .03;
  col += shoji(vW.xz) * uLight * vec3(1., .97, .9);
  float aa = fwidth(vW.x) * 1.5 + .002;
  float line = 1. - smoothstep(.006, .006 + aa, abs(vW.x));
  float drawn = smoothstep(uDraw - .4, uDraw, vW.z);
  float tip = smoothstep(1.2, 0., abs(vW.z - uDraw));
  // 相談に合う作品のそばで、墨の線が朱に変わり、額の下へ枝が伸びる
  float shuAmt = 0.;
  for (int i = 0; i < 16; i++) {
    vec4 m = uMarks[i];
    if (m.z <= 0.001) continue;
    shuAmt = max(shuAmt, (1. - smoothstep(.5, 1.6, abs(vW.z - m.y))) * m.z);
    float t = vW.x / m.x;
    float onZ = 1. - smoothstep(.006, .006 + fwidth(vW.z) * 1.5 + .004, abs(vW.z - m.y));
    float span = step(0., t) * (1. - smoothstep(m.z - .02, m.z, t));
    col = mix(col, uShu, onZ * span * .95);
    float dot = 1. - smoothstep(.05, .075, length(vec2(vW.x - m.x * m.z, vW.z - m.y)));
    col = mix(col, uShu, dot * smoothstep(.9, 1., m.z) * .9);
  }
  col = mix(col, mix(uInk, uShu, shuAmt), line * drawn * .9);
  col += line * tip * .25;
  float f = smoothstep(uNear, uFar, vDepth);
  gl_FragColor = vec4(mix(col, uFog, f), 1.);
}`;

/** 影：作品の下の床にやわらかく落ちる */
export const fShadow = /* glsl */ `
uniform vec3 uInk; uniform float uNear, uFar, uOp;
varying vec2 vUv; varying float vDepth;
void main(){
  vec2 p = (vUv - .5) * 2.;
  float a = smoothstep(1., .0, length(p * vec2(1., 1.6))) * uOp;
  float f = smoothstep(uNear, uFar, vDepth);
  gl_FragColor = vec4(uInk, a * (1. - f));
}`;

/** 光の筋：高い窓から斜めに落ちる */
export const fShaft = /* glsl */ `
uniform float uTime, uOp, uSeed, uNear, uFar;
varying vec2 vUv; varying float vDepth;
${NOISE}
void main(){
  float edge = smoothstep(0., .35, vUv.x) * smoothstep(1., .65, vUv.x);
  float len = smoothstep(0., .25, vUv.y) * smoothstep(1., .5, vUv.y);
  float flick = .75 + .25 * n2(vec2(uTime * .25 + uSeed, vUv.x * 3.));
  float f = smoothstep(uNear * .4, uFar, vDepth);
  gl_FragColor = vec4(1., .985, .95, edge * len * flick * uOp * (1. - f * .7));
}`;

/** 出口の光 */
export const fDoor = /* glsl */ `
uniform float uTime, uOp;
varying vec2 vUv;
void main(){
  vec2 p = abs(vUv - .5) * 2.;
  float core = smoothstep(1., .55, max(p.x * 1.05, p.y));
  float glow = smoothstep(1.4, .2, length(p * vec2(1.2, .8)));
  gl_FragColor = vec4(vec3(1., .992, .97), clamp(core + glow * .5, 0., 1.) * uOp);
}`;

/** 塵：光の中をゆっくり漂う */
export const vDust = /* glsl */ `
attribute float aSeed; uniform float uTime, uSize, uPR; varying float vA;
void main(){
  vec3 p = position;
  p.y += sin(uTime * .18 + aSeed * 6.28) * .22 + uTime * .02 * (aSeed - .5);
  p.x += cos(uTime * .13 + aSeed * 9.) * .18;
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  float d = -mv.z;
  gl_PointSize = uSize * uPR * (.6 + aSeed) / max(d, .5);
  vA = smoothstep(16., 3., d) * smoothstep(.3, 1.4, d);
  gl_Position = projectionMatrix * mv;
}`;
export const fDust = /* glsl */ `
varying float vA;
void main(){
  float d = length(gl_PointCoord - .5);
  gl_FragColor = vec4(1., .99, .96, smoothstep(.5, .0, d) * vA * .75);
}`;
