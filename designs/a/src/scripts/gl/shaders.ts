// A「LIQUID」: 写真の板のシェーダー。
// - 流れ: 低い周波数のノイズ場で UV をずらす（下ほど・明るい所ほど大きく＝毛先と艶が動く）。細い筋の揺れを足す
// - ポインタ: 画面全体のフローマップ（ogl Flowmap）で、なでた方向に髪が流れる
// - スクロール速度: 縦に引き伸ばす・RGB がずれる。カルーセルの速度: 板が湾曲する
// - 現れ方（uReveal）: ノイズのしきい値で墨から溶け出す。縁に光（一筋の光）。mode 1 は中央の水平線から上下へ
// - 切り替え（uMix）: 次の写真へ液体のように溶ける（途中で流れが強くなる）

export const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

export const VERT = /* glsl */ `
attribute vec3 position;
attribute vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec2 uView;
uniform float uBend;
uniform float uVel;
uniform float uVelAmt;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  float nx = clamp(w.x / (uView.x * 0.5), -1.6, 1.6);
  // カルーセル: 速度で弓なりに（中央が前、端が沈む）。向きで少し傾く
  w.y -= nx * nx * abs(uBend) * uView.y * 0.025;
  w.x += (uv.y - 0.5) * uBend * uView.x * 0.018;
  // 縦スクロール: 速度で板の中央がたわむ
  float small = clamp(uView.y * 0.5 / max(1.0, abs(modelMatrix[1][1])), 0.0, 1.0);
  w.y += sin(uv.x * 3.14159) * uVel * uVelAmt * 12.0 * (0.3 + 0.7 * small);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tMap;
uniform sampler2D tMap2;
uniform sampler2D tFlow;
uniform vec2 uImg;
uniform vec2 uImg2;
uniform vec2 uSize;
uniform vec2 uFocus;
uniform vec2 uRes;
uniform float uTime;
uniform float uMix;
uniform float uReveal;
uniform float uMode;
uniform float uVel;
uniform float uBend;
uniform float uFlowAmt;
uniform float uPointer;
uniform float uHover;
uniform float uAlpha;
uniform float uZoom;
uniform float uPar;
uniform float uSeed;
uniform float uGray;
uniform float uDim;
uniform float uLight;
uniform float uWind;
uniform vec2 uCenter;
varying vec2 vUv;
${NOISE}

vec2 cover(vec2 uv, vec2 img) {
  float rs = uSize.x / uSize.y;
  float ri = img.x / img.y;
  vec2 s = rs < ri ? vec2(rs / ri, 1.0) : vec2(1.0, ri / rs);
  float z = uZoom * (1.0 + uHover * 0.045);
  // 拡大の中心（写真の部分を読む板で使う。既定は中央）
  uv = (uv - 0.5) / z + vec2(uCenter.x, 1.0 - uCenter.y);
  uv.y += uPar;
  vec2 f = vec2(uFocus.x, 1.0 - uFocus.y);
  return clamp(uv, 0.002, 0.998) * s + (1.0 - s) * f;
}

vec3 rgbTex(sampler2D t, vec2 uv, float k) {
  if (k < 0.0004) return texture2D(t, uv).rgb;
  return vec3(texture2D(t, uv + vec2(k, k * 0.3)).r, texture2D(t, uv).g, texture2D(t, uv - vec2(k, k * 0.3)).b);
}

void main() {
  vec2 uv = vUv;
  float t = uTime;
  float asp = uSize.x / uSize.y;
  vec2 q = vec2(uv.x * asp, uv.y) * 1.7;

  // 流れの場（ゆっくり動く 2 つのノイズ）
  float n1 = snoise(vec3(q, t * 0.11 + uSeed));
  float n2 = snoise(vec3(q * 1.3 + vec2(4.1, 1.7), t * 0.09 + uSeed + 9.0));
  float melt = sin(3.14159 * clamp(uMix, 0.0, 1.0));
  // 下ほど大きく（毛先）。顔のあたり（焦点の楕円）は動かさない＝髪だけが流れる
  float hang = 0.45 + 0.75 * pow(1.0 - uv.y, 1.4);
  vec2 fp = vec2(uFocus.x, 1.0 - uFocus.y);
  vec2 fd = (uv - fp) * vec2(asp, 1.0) / vec2(0.22, 0.26);
  float face = 1.0 - smoothstep(0.55, 1.25, length(fd));
  hang *= mix(1.0, 0.12, face * (1.0 - melt));
  // 細かい質感（髪の束）がある所ほど動かす。肌・背景・壁のような平らな所は止める
  vec2 cuv = cover(uv, uImg);
  // 広めの範囲（約 18px）で測ってなめらかにする（重みが急に変わると、境目で写真が裂ける）
  vec2 px = 18.0 / uSize;
  vec3 W3 = vec3(0.333);
  float a0 = dot(texture2D(tMap, cuv + vec2(px.x, 0.0)).rgb, W3);
  float a1 = dot(texture2D(tMap, cuv - vec2(px.x, 0.0)).rgb, W3);
  float a2 = dot(texture2D(tMap, cuv + vec2(0.0, px.y)).rgb, W3);
  float a3 = dot(texture2D(tMap, cuv - vec2(0.0, px.y)).rgb, W3);
  float avg = (a0 + a1 + a2 + a3) * 0.25;
  float tex = smoothstep(0.015, 0.16, abs(a0 - avg) + abs(a1 - avg) + abs(a2 - avg) + abs(a3 - avg));
  hang *= mix(0.3, 1.0, tex);
  float amp = uFlowAmt * (1.0 + uHover * 0.6 + melt * 5.0 + uWind * 2.2);
  vec2 d = vec2(n1, n2 * 0.55) * 0.010 * amp * hang;
  // 細い筋のゆらぎ（髪の束）
  d.x += sin(uv.y * 34.0 + t * 1.4 + n1 * 4.0) * 0.0011 * amp * hang;
  // 風（長押し）: 毛先ほど横へ大きく流れ、突風のように揺らぐ
  float gust = 0.75 + 0.25 * sin(t * 3.1 + uv.y * 6.0 + n2 * 2.0);
  d.x += uWind * (0.006 + 0.03 * pow(1.0 - uv.y, 1.6)) * gust * mix(1.0, 0.2, face);
  d.y += uWind * 0.006 * n1;
  // スクロール速度: 縦に流れる（顔は控えめ）
  d.y += uVel * 0.03 * (0.6 + 0.4 * n2) * mix(1.0, 0.35, face);
  // ポインタのフローマップ
  vec3 fl = texture2D(tFlow, gl_FragCoord.xy / uRes).rgb;
  d -= fl.xy * fl.z * 0.045 * uPointer;

  // RGB のずれは「速く動いているとき」だけ（カルーセルの速度・切り替え）。普段のスクロールでは色を守る
  float rgb = abs(uBend) * 0.006 + melt * 0.004 + max(0.0, abs(uVel) - 0.5) * 0.006;
  vec3 c = rgbTex(tMap, cover(uv + d, uImg), rgb);

  // 艶の光: 明るい所（髪の艶）を、流れに沿ってゆっくり光が渡る
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float sheen = smoothstep(0.45, 0.95, lum) * (0.5 + 0.5 * sin(uv.y * 5.0 - t * 0.7 + n1 * 2.5)) * (1.0 - face);
  c += vec3(1.0, 0.94, 0.84) * sheen * (0.05 + uWind * 0.08) * uFlowAmt;

  // 次の写真へ溶ける
  float nm = snoise(vec3(uv * vec2(asp, 1.0) * 2.2, uSeed * 3.0 + t * 0.2)) * 0.5 + 0.5;
  if (uMix > 0.001) {
    vec3 c2 = rgbTex(tMap2, cover(uv - d * 1.4, uImg2), rgb);
    float m = (1.0 - uv.y) * 0.55 + nm * 0.45;
    float th = uMix * 1.3 - 0.15;
    float k = 1.0 - smoothstep(th - 0.12, th, m);
    float e = smoothstep(0.05, 0.0, abs(m - th + 0.06)) * melt;
    c = mix(c, c2, k) + vec3(1.0, 0.93, 0.84) * e * 0.18;
  }

  // モノクロ（ホバーで色が戻る）・暗くする
  float g = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, vec3(g) * vec3(1.02, 1.0, 0.97), uGray * (1.0 - uHover));
  c *= 1.0 - uDim;

  // 現れ方
  float a = 1.0;
  float edge = 0.0;
  if (uReveal < 0.999) {
    float m = uMode > 0.5
      ? abs(uv.y - 0.5) * 1.8 + nm * 0.1 + abs(uv.x - 0.5) * 0.08
      : (1.0 - uv.y) * 0.5 + nm * 0.5;
    float w = uMode > 0.5 ? 0.05 : 0.1;
    float th = uReveal * (1.0 + w * 2.0) - w;
    a = 1.0 - smoothstep(th - w, th, m);
    // 縁の光は細く（髪の艶の一筋のように）
    edge = smoothstep(w * 0.35, 0.0, abs(m - th + w * 0.5)) * (1.0 - uReveal);
  }
  vec3 light = vec3(1.0, 0.93, 0.84);
  c = c * a + light * edge * (uMode > 0.5 ? 0.85 : 0.3) * uLight;
  float alpha = clamp(a + edge * uLight, 0.0, 1.0) * uAlpha;
  gl_FragColor = vec4(c * uAlpha, alpha);
}`;

// 遷移の墨（最前面の全画面）。uP 0→1 で墨が満ち、1→0 で引く。縁に細い光
export const INK_VERT = /* glsl */ `
attribute vec2 position;
attribute vec2 uv;
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position, 0.0, 1.0); }`;

export const INK_FRAG = /* glsl */ `
precision highp float;
uniform float uP;
uniform float uDir;
uniform float uTime;
uniform vec2 uAsp;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 uv = vUv;
  float n = snoise(vec3(uv * uAsp * 2.0, uTime * 0.25)) * 0.5 + 0.5;
  float n2 = snoise(vec3(uv * uAsp * 6.0, uTime * 0.4 + 3.0)) * 0.5 + 0.5;
  // 満ちるときは下から、引くときは上へ抜ける
  float base = uDir > 0.5 ? (1.0 - uv.y) : uv.y;
  float m = base * 0.6 + n * 0.3 + n2 * 0.1;
  float w = 0.09;
  float th = uP * (1.0 + w * 2.0) - w;
  float a = 1.0 - smoothstep(th - w, th, m);
  float e = smoothstep(w * 0.25, 0.0, abs(m - th + w * 0.5)) * (1.0 - abs(uP - 0.5) * 1.4);
  vec3 ink = vec3(0.039, 0.035, 0.031);
  vec3 col = ink + vec3(1.0, 0.93, 0.84) * e * 0.35;
  gl_FragColor = vec4(col, clamp(a + e * 0.4, 0.0, 1.0));
}`;
