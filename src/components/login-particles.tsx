"use client";

import { useEffect, useRef } from "react";

/**
 * 登录页 3D 粒子主视觉。
 *
 * - three.js 只在这里动态 import，单独成 chunk，不进任何页面的首屏 JS。
 * - 粒子在三种形态间循环变形：奔跑人形（逐帧骨骼动画）→ 立体跑道 → 「体测」字样。
 * - 鼠标靠近会被推开，点击空白处触发冲击波并切换到下一形态。
 * - 不支持 WebGL2 时退回静态体育场背景（data-particles="fallback"）；
 *   减少动态效果时只画一帧静态人形（data-particles="static"）。
 * - 每帧不触发 React 渲染；data-frame 约每 10 帧写一次，供回归脚本判断动画是否在跑。
 */
export function LoginParticles() {
  const sceneRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = sceneRef.current;
    if (!canvas || !wrap) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    const setState = (state: string) => {
      canvas.dataset.particles = state;
      wrap.dataset.particles = state;
    };

    // 先自己探测 WebGL2：three r163+ 只支持 WebGL2，失败时它会往控制台打 error
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    } catch {
      gl = null;
    }
    if (!gl) {
      setState("fallback");
      return;
    }

    Promise.all([import("three"), loadDisplayFont()])
      .then(([THREE]) => {
        if (disposed || !gl) return;
        try {
          stop = startEngine(THREE, canvas, gl, setState);
        } catch {
          setState("fallback");
        }
      })
      .catch(() => setState("fallback"));

    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  return (
    <div ref={sceneRef} className="login-scene" data-particles="init" aria-hidden="true">
      <div className="login-backdrop">
        <div className="login-track login-track-light" />
        <div className="login-track login-track-dark" />
      </div>
      <canvas ref={canvasRef} className="login-canvas" data-particles="init" data-frame="0" />
      <div className="login-vignette" />
    </div>
  );
}

/** 「体测」字样要用得意黑采样；最多等 1.5 秒，超时就用系统字体 */
function loadDisplayFont() {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return Promise.race([
    document.fonts.load('400 380px "Smiley Sans"').then(() => undefined, () => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, 1500)),
  ]);
}

/* ───────────────────────── 形态生成 ───────────────────────── */

// 关节下标
const HIP = 0, NECK = 1, HEAD = 2, SHOULDER = 3;
const ELBOW_L = 4, HAND_L = 5, ELBOW_R = 6, HAND_R = 7;
const KNEE_L = 8, ANKLE_L = 9, TOE_L = 10, KNEE_R = 11, ANKLE_R = 12, TOE_R = 13;
const JOINTS = 14;

/** [起点关节, 终点关节, 起点半径, 终点半径, z 偏移, 粒子占比] */
const BONES: Array<[number, number, number, number, number, number]> = [
  [HIP, NECK, 0.17, 0.21, 0, 0.24],
  [NECK, HEAD, 0.07, 0.07, 0, 0.02],
  [SHOULDER, ELBOW_L, 0.085, 0.07, 0.17, 0.035],
  [ELBOW_L, HAND_L, 0.065, 0.05, 0.17, 0.03],
  [SHOULDER, ELBOW_R, 0.085, 0.07, -0.17, 0.035],
  [ELBOW_R, HAND_R, 0.065, 0.05, -0.17, 0.03],
  [HIP, KNEE_L, 0.14, 0.1, 0.13, 0.075],
  [KNEE_L, ANKLE_L, 0.1, 0.065, 0.13, 0.055],
  [ANKLE_L, TOE_L, 0.055, 0.04, 0.13, 0.015],
  [HIP, KNEE_R, 0.14, 0.1, -0.13, 0.075],
  [KNEE_R, ANKLE_R, 0.1, 0.065, -0.13, 0.055],
  [ANKLE_R, TOE_R, 0.055, 0.04, -0.13, 0.015],
];
const HEAD_SHARE = 0.12;
const HEAD_RADIUS = 0.23;
const BONE_HEAD = 255;

/** 奔跑一周期的关节位置（2D，髋部为原点，y 向上）。phi 为步态相位 */
function pose(phi: number, out: Float32Array) {
  const lean = 0.2;
  const bob = 0.06 * Math.cos(2 * phi);
  const ux = Math.sin(lean), uy = Math.cos(lean);
  const set = (j: number, x: number, y: number) => { out[j * 2] = x; out[j * 2 + 1] = y; };
  set(HIP, 0, bob);
  set(NECK, 1.2 * ux, bob + 1.2 * uy);
  set(SHOULDER, 1.05 * ux, bob + 1.05 * uy);
  set(HEAD, 1.2 * ux + 0.36 * Math.sin(lean + 0.1), bob + 1.2 * uy + 0.36 * Math.cos(lean + 0.1));

  const leg = (ph: number, knee: number, ankle: number, toe: number) => {
    const th = 0.62 * Math.sin(ph);
    const flex = 0.25 + 1.3 * Math.pow(Math.max(0, Math.cos(ph - 0.35)), 1.4);
    const kx = 0.92 * Math.sin(th), ky = bob - 0.92 * Math.cos(th);
    const sh = th - flex;
    const ax = kx + 0.9 * Math.sin(sh), ay = ky - 0.9 * Math.cos(sh);
    set(knee, kx, ky);
    set(ankle, ax, ay);
    set(toe, ax + 0.26 * Math.cos(sh), ay + 0.26 * Math.sin(sh));
  };
  leg(phi, KNEE_L, ANKLE_L, TOE_L);
  leg(phi + Math.PI, KNEE_R, ANKLE_R, TOE_R);

  const sx = out[SHOULDER * 2], sy = out[SHOULDER * 2 + 1];
  const arm = (ph: number, elbow: number, hand: number) => {
    const ua = 0.8 * Math.sin(ph);
    const ex = sx + 0.6 * Math.sin(ua), ey = sy - 0.6 * Math.cos(ua);
    const fa = ua + 1.45 + 0.25 * Math.sin(ph);
    set(elbow, ex, ey);
    set(hand, ex + 0.55 * Math.sin(fa), ey - 0.55 * Math.cos(fa));
  };
  // 摆臂与同侧腿反相
  arm(phi + Math.PI, ELBOW_L, HAND_L);
  arm(phi, ELBOW_R, HAND_R);
}

/** 给每颗粒子分配骨骼与骨上位置；约两成是包在身体外的「光晕」粒子 */
function buildRunnerRig(count: number) {
  const bone = new Uint8Array(count);
  const t = new Float32Array(count);
  const off = new Float32Array(count * 3);
  const shares = [...BONES.map((b) => b[5]), HEAD_SHARE];
  const total = shares.reduce((s, v) => s + v, 0);
  for (let i = 0; i < count; i++) {
    let r = Math.random() * total;
    let b = 0;
    while (b < shares.length - 1 && r > shares[b]) { r -= shares[b]; b++; }
    const aura = Math.random() < 0.2 ? 1.9 + Math.random() * 1.6 : 1;
    if (b === BONES.length) {
      bone[i] = BONE_HEAD;
      const v = randomInSphere(HEAD_RADIUS * (aura > 1 ? 1.5 : 1));
      off.set(v, i * 3);
    } else {
      bone[i] = b;
      t[i] = Math.random();
      const [, , r0, r1] = BONES[b];
      const rad = (r0 + (r1 - r0) * t[i]) * 1.25 * aura;
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * rad;
      off[i * 3] = Math.cos(a) * d;
      off[i * 3 + 2] = Math.sin(a) * d;
    }
  }
  return { bone, t, off };
}

function writeRunner(
  rig: ReturnType<typeof buildRunnerRig>,
  joints: Float32Array,
  out: Float32Array,
) {
  const { bone, t, off } = rig;
  // 每根骨骼的方向与法线只算一次
  const cache = new Float32Array(BONES.length * 6);
  for (let b = 0; b < BONES.length; b++) {
    const [ja, jb] = BONES[b];
    const ax = joints[ja * 2], ay = joints[ja * 2 + 1];
    const dx = joints[jb * 2] - ax, dy = joints[jb * 2 + 1] - ay;
    const len = Math.hypot(dx, dy) || 1;
    cache.set([ax, ay, dx, dy, -dy / len, dx / len], b * 6);
  }
  const hx = joints[HEAD * 2], hy = joints[HEAD * 2 + 1];
  for (let i = 0, n = bone.length; i < n; i++) {
    const o = i * 3;
    const b = bone[i];
    if (b === BONE_HEAD) {
      out[o] = hx + off[o];
      out[o + 1] = hy + off[o + 1];
      out[o + 2] = off[o + 2];
      continue;
    }
    const c = b * 6;
    const k = t[i];
    out[o] = cache[c] + cache[c + 2] * k + cache[c + 4] * off[o];
    out[o + 1] = cache[c + 1] + cache[c + 3] * k + cache[c + 5] * off[o];
    out[o + 2] = BONES[b][4] + off[o + 2];
  }
}

/** 标准 400m 跑道的简化体育场形：两条直道 + 两个半圆，6 条分道线，铺在 XZ 平面 */
function buildTrack(count: number) {
  const out = new Float32Array(count * 3);
  const Ls = 0.8, R0 = 0.6, step = 0.14, lanes = 6;
  for (let i = 0; i < count; i++) {
    const roll = Math.random();
    let x: number, y: number, z: number;
    if (roll < 0.86) {
      const R = R0 + Math.floor(Math.random() * lanes) * step;
      const P = 4 * Ls + 2 * Math.PI * R;
      let s = Math.random() * P;
      if (s < 2 * Ls) { x = -Ls + s; z = R; }
      else if ((s -= 2 * Ls) < Math.PI * R) { const a = Math.PI / 2 - s / R; x = Ls + R * Math.cos(a); z = R * Math.sin(a); }
      else if ((s -= Math.PI * R) < 2 * Ls) { x = Ls - s; z = -R; }
      else { s -= 2 * Ls; const a = -Math.PI / 2 - s / R; x = -Ls + R * Math.cos(a); z = R * Math.sin(a); }
      x += (Math.random() - 0.5) * 0.02;
      z += (Math.random() - 0.5) * 0.02;
      y = (Math.random() - 0.5) * 0.03;
    } else if (roll < 0.9) {
      // 终点线：横跨所有分道
      x = Ls * 0.55 + (Math.random() - 0.5) * 0.03;
      z = R0 + Math.random() * (lanes - 1) * step;
      y = (Math.random() - 0.5) * 0.03;
    } else {
      // 内场：稀疏的草坪点
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * (R0 - 0.08);
      x = Math.max(-Ls - d, Math.min(Ls + d, (Math.random() * 2 - 1) * (Ls + 0.4)));
      z = Math.sin(a) * d;
      y = -0.02;
    }
    out.set([x, y, z], i * 3);
  }
  return out;
}

/** 用离屏 canvas 写出「体测」，按像素采样 */
function buildText(count: number) {
  const out = new Float32Array(count * 3);
  const W = 1024, H = 512;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return out;
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = '400 380px "Smiley Sans", "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText("体测", W / 2, H / 2 + 10);
  const data = ctx.getImageData(0, 0, W, H).data;
  const filled: number[] = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (data[(y * W + x) * 4 + 3] > 128) filled.push(x, y);
  const k = 3.5 / W;
  const n = filled.length / 2;
  for (let i = 0; i < count; i++) {
    const p = n ? Math.floor(Math.random() * n) * 2 : 0;
    const x = n ? filled[p] + Math.random() * 2 : W / 2;
    const y = n ? filled[p + 1] + Math.random() * 2 : H / 2;
    out.set([(x - W / 2) * k, (H / 2 - y) * k, (Math.random() - 0.5) * 0.28], i * 3);
  }
  return out;
}

function randomInSphere(r: number): [number, number, number] {
  const u = Math.random(), v = Math.random();
  const th = 2 * Math.PI * u, ph = Math.acos(2 * v - 1);
  const d = Math.cbrt(Math.random()) * r;
  return [d * Math.sin(ph) * Math.cos(th), d * Math.sin(ph) * Math.sin(th), d * Math.cos(ph)];
}

/* ───────────────────────── 着色器 ───────────────────────── */
const NOISE = /* glsl */ `
vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dot(hash3(i), f), dot(hash3(i + vec3(1,0,0)), f - vec3(1,0,0)), u.x),
                 mix(dot(hash3(i + vec3(0,1,0)), f - vec3(0,1,0)), dot(hash3(i + vec3(1,1,0)), f - vec3(1,1,0)), u.x), u.y),
             mix(mix(dot(hash3(i + vec3(0,0,1)), f - vec3(0,0,1)), dot(hash3(i + vec3(1,0,1)), f - vec3(1,0,1)), u.x),
                 mix(dot(hash3(i + vec3(0,1,1)), f - vec3(0,1,1)), dot(hash3(i + vec3(1,1,1)), f - vec3(1,1,1)), u.x), u.y), u.z);
}
vec3 flow(vec3 p) {
  return vec3(noise(p), noise(p + vec3(31.4, 7.1, 2.9)), noise(p + vec3(5.2, 19.7, 41.3)));
}
`;

const PARTICLE_VERT = /* glsl */ `
uniform float uTime, uIntro, uMorph, uFrom, uTo, uSize, uPixel, uTrackSpin, uPointerAmt, uShockT, uLight;
uniform vec3 uPointer, uShockPos;
attribute vec3 aRunner, aTrack, aText;
attribute vec4 aRand;
varying float vAlpha, vHeat, vSeed, vDepth;
${NOISE}
vec3 trackPose(vec3 p) {
  float a = uTrackSpin;
  p = vec3(p.x * cos(a) - p.z * sin(a), p.y, p.x * sin(a) + p.z * cos(a));
  float t = 1.08;
  return vec3(p.x, p.y * cos(t) - p.z * sin(t), p.y * sin(t) + p.z * cos(t)) * 0.9 + vec3(0.0, -0.15, 0.0);
}
vec3 shapeAt(float s) {
  if (s < 0.5) return aRunner;
  if (s < 1.5) return trackPose(aTrack);
  return aText;
}
float easeIO(float x) { return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0; }
void main() {
  vSeed = aRand.x;
  // 每颗粒子错开一点开始时间，变形像一阵风刮过去，而不是整体平移
  float m = easeIO(clamp(uMorph * 1.35 - aRand.y * 0.35, 0.0, 1.0));
  vec3 target = mix(shapeAt(uFrom), shapeAt(uTo), m);
  // 变形途中向外鼓起，再收回
  float bulge = sin(m * 3.14159);
  target += normalize(aRand.xzw - 0.5 + 0.0001) * bulge * (0.35 + aRand.w * 0.6);

  float intro = easeIO(clamp(uIntro * 1.4 - aRand.z * 0.4, 0.0, 1.0));
  vec3 p = mix(position, target, intro);

  // 呼吸般的漂移
  p += flow(p * 0.9 + uTime * 0.12) * (0.035 + 0.05 * aRand.w);

  // 鼠标斥力
  vec2 d = p.xy - uPointer.xy;
  float dist = length(d);
  float push = uPointerAmt * smoothstep(0.85, 0.0, dist);
  p.xy += normalize(d + 0.0001) * push * 0.42;
  p.z += push * 0.5;

  // 冲击波：一圈向外扩散的球壳
  float ring = 0.0;
  if (uShockT >= 0.0) {
    vec3 sd = p - uShockPos;
    float sl = length(sd);
    float radius = uShockT * 4.2;
    ring = exp(-pow((sl - radius) * 3.2, 2.0)) * (1.0 - smoothstep(0.4, 1.3, uShockT));
    p += normalize(sd + 0.0001) * ring * 0.55;
  }

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = uSize * (0.55 + aRand.w * 0.9) * (1.0 + push * 0.8 + ring * 1.4);
  gl_PointSize = sz * uPixel / -mv.z;
  vHeat = clamp(push + ring + bulge * 0.6, 0.0, 1.0);
  vDepth = clamp((p.z + 1.0) * 0.5, 0.0, 1.0);
  vAlpha = intro * (0.5 + 0.5 * sin(uTime * (1.2 + aRand.x * 2.2) + aRand.y * 40.0) * 0.35 + 0.18);
}
`;

const PARTICLE_FRAG = /* glsl */ `
uniform float uLight;
varying float vAlpha, vHeat, vSeed, vDepth;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  if (r > 0.5) discard;
  float core = smoothstep(0.5, 0.0, r);
  core *= core;
  // 深色：电光蓝 → 青 → 白；浅色：深藏青 → 主色蓝
  vec3 darkA = vec3(0.24, 0.48, 1.0), darkB = vec3(0.27, 0.87, 0.95), hot = vec3(0.92, 0.97, 1.0);
  vec3 lightA = vec3(0.05, 0.16, 0.42), lightB = vec3(0.10, 0.40, 0.92), lightHot = vec3(0.02, 0.60, 0.78);
  vec3 dark = mix(mix(darkA, darkB, vSeed * vSeed), hot, max(vHeat, step(0.93, vSeed) * 0.8));
  vec3 light = mix(mix(lightA, lightB, vSeed), lightHot, vHeat * 0.8);
  vec3 col = mix(dark, light, uLight);
  float a = core * vAlpha * mix(0.9, 0.8, uLight) * (0.75 + vDepth * 0.5);
  gl_FragColor = vec4(col * a, a);
}
`;

const DUST_VERT = /* glsl */ `
uniform float uTime, uPixel, uSpeed;
attribute vec4 aRand;
varying float vAlpha;
void main() {
  vec3 p = position;
  // 星尘向后流动，跑步时更快，形成速度感
  p.x = mod(p.x - uTime * uSpeed * (0.3 + aRand.x) + 9.0, 18.0) - 9.0;
  p.y += sin(uTime * 0.3 + aRand.y * 6.28) * 0.08;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (0.6 + aRand.z * 1.4) * 0.022 * uPixel / -mv.z;
  float edge = 1.0 - smoothstep(6.5, 9.0, abs(p.x));
  vAlpha = edge * (0.25 + 0.55 * aRand.w) * (0.6 + 0.4 * sin(uTime * (0.8 + aRand.x * 2.0) + aRand.y * 30.0));
}
`;

const DUST_FRAG = /* glsl */ `
uniform float uLight;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5);
  if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.0, r) * vAlpha * mix(1.0, 0.55, uLight);
  vec3 col = mix(vec3(0.62, 0.78, 1.0), vec3(0.18, 0.32, 0.62), uLight);
  gl_FragColor = vec4(col * a, a);
}
`;

const STREAK_VERT = /* glsl */ `
uniform float uTime, uSpeed;
attribute vec4 aStreak; // x: 是否尾端, y: 相位, z: 速度, w: 长度
varying float vAlpha;
void main() {
  vec3 p = position;
  float head = mod(aStreak.y * 18.0 - uTime * uSpeed * aStreak.z * 3.0 + 9.0, 18.0) - 9.0;
  p.x = head + aStreak.x * aStreak.w;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float edge = 1.0 - smoothstep(5.0, 8.5, abs(head));
  vAlpha = (1.0 - aStreak.x) * edge;
}
`;

const STREAK_FRAG = /* glsl */ `
uniform float uLight, uOpacity;
varying float vAlpha;
void main() {
  vec3 col = mix(vec3(0.45, 0.85, 1.0), vec3(0.15, 0.38, 0.85), uLight);
  float a = vAlpha * uOpacity * mix(0.55, 0.35, uLight);
  gl_FragColor = vec4(col * a, a);
}
`;

const GLOW_FRAG = /* glsl */ `
uniform float uLight, uTime, uOpacity;
varying vec2 vUv;
void main() {
  float r = length(vUv - 0.5) * 2.0;
  float g = pow(max(0.0, 1.0 - r), 2.2);
  vec3 col = mix(vec3(0.16, 0.38, 1.0), vec3(0.35, 0.55, 1.0), uLight);
  float a = g * uOpacity * (0.85 + 0.15 * sin(uTime * 0.9)) * mix(0.42, 0.18, uLight);
  gl_FragColor = vec4(col * a, a);
}
`;

const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

/* ───────────────────────── 引擎 ───────────────────────── */
type Three = typeof import("three");

const HOLD = [6.5, 4.5, 4.2]; // 人形 / 跑道 / 字样 各停留秒数
const MORPH_SECONDS = 2.3;
const INTRO_SECONDS = 2.6;
const FOV = 40;
const CAMERA_Z = 9;

function startEngine(THREE: Three, canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, setState: (s: string) => void) {
  const page = canvas.closest<HTMLElement>(".login-page");
  const small = window.matchMedia("(max-width: 767px)").matches;
  const COUNT = small ? 8000 : 20000;
  const DUST = small ? 500 : 1400;
  const STREAKS = small ? 14 : 34;

  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 60);
  camera.position.set(0, 0, CAMERA_Z);
  const group = new THREE.Group();
  scene.add(group);

  /* ── 主粒子 ── */
  const scatter = new Float32Array(COUNT * 3);
  const rand = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const [x, y, z] = randomInSphere(1);
    const k = 3.5 + Math.random() * 4.5;
    scatter.set([x * k * 1.6, y * k, z * k * 0.6], i * 3);
    rand.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  const rig = buildRunnerRig(COUNT);
  const joints = new Float32Array(JOINTS * 2);
  const runner = new Float32Array(COUNT * 3);
  // 人形以髋上方 0.15 为中心、略向后移，让前倾的身体落在舞台中间
  const writeRunnerCentered = (phi: number) => {
    pose(phi, joints);
    for (let j = 0; j < JOINTS; j++) { joints[j * 2] -= 0.12; joints[j * 2 + 1] -= 0.18; }
    writeRunner(rig, joints, runner);
  };
  writeRunnerCentered(0.6);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(scatter, 3));
  const runnerAttr = new THREE.BufferAttribute(runner, 3);
  runnerAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aRunner", runnerAttr);
  geo.setAttribute("aTrack", new THREE.BufferAttribute(buildTrack(COUNT), 3));
  geo.setAttribute("aText", new THREE.BufferAttribute(buildText(COUNT), 3));
  geo.setAttribute("aRand", new THREE.BufferAttribute(rand, 4));

  const shared = {
    uTime: { value: 0 },
    uPixel: { value: 1000 },
    uLight: { value: 0 },
  };
  const uniforms = {
    ...shared,
    uIntro: { value: 0 },
    uMorph: { value: 0 },
    uFrom: { value: 0 },
    uTo: { value: 0 },
    uSize: { value: 0.025 },
    uTrackSpin: { value: 0 },
    uPointer: { value: new THREE.Vector3(99, 99, 0) },
    uPointerAmt: { value: 0 },
    uShockPos: { value: new THREE.Vector3() },
    uShockT: { value: -1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: PARTICLE_VERT, fragmentShader: PARTICLE_FRAG,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  group.add(points);

  /* ── 星尘 ── */
  const dustPos = new Float32Array(DUST * 3);
  const dustRand = new Float32Array(DUST * 4);
  for (let i = 0; i < DUST; i++) {
    dustPos.set([(Math.random() * 2 - 1) * 9, (Math.random() * 2 - 1) * 5, -6 + Math.random() * 9], i * 3);
    dustRand.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute("aRand", new THREE.BufferAttribute(dustRand, 4));
  const dustUniforms = { ...shared, uSpeed: { value: 0.25 } };
  const dustMat = new THREE.ShaderMaterial({
    uniforms: dustUniforms, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  /* ── 速度流光 ── */
  const streakPos = new Float32Array(STREAKS * 6);
  const streakData = new Float32Array(STREAKS * 8);
  for (let i = 0; i < STREAKS; i++) {
    const y = (Math.random() * 2 - 1) * 2.6, z = -3 + Math.random() * 4;
    const phase = Math.random(), speed = 0.6 + Math.random() * 0.9, len = 0.6 + Math.random() * 1.6;
    streakPos.set([0, y, z, 0, y, z], i * 6);
    streakData.set([0, phase, speed, len, 1, phase, speed, len], i * 8);
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute("position", new THREE.BufferAttribute(streakPos, 3));
  streakGeo.setAttribute("aStreak", new THREE.BufferAttribute(streakData, 4));
  const streakUniforms = { uTime: shared.uTime, uLight: shared.uLight, uSpeed: { value: 0.25 }, uOpacity: { value: 0 } };
  const streakMat = new THREE.ShaderMaterial({
    uniforms: streakUniforms, vertexShader: STREAK_VERT, fragmentShader: STREAK_FRAG,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const streaks = new THREE.LineSegments(streakGeo, streakMat);
  streaks.frustumCulled = false;
  scene.add(streaks);

  /* ── 背光与地面光 ── */
  const glowUniforms = { uTime: shared.uTime, uLight: shared.uLight, uOpacity: { value: 0 } };
  const glowMat = new THREE.ShaderMaterial({
    uniforms: glowUniforms, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, depthTest: false,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), glowMat);
  glow.position.z = -1.5;
  glow.renderOrder = -2;
  group.add(glow);
  const floorUniforms = { uTime: shared.uTime, uLight: shared.uLight, uOpacity: { value: 0 } };
  const floorMat = glowMat.clone();
  floorMat.uniforms = floorUniforms;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.7), floorMat);
  floor.position.set(0.1, -2.0, -0.2);
  floor.renderOrder = -1;
  group.add(floor);
  points.renderOrder = 1;
  dust.renderOrder = -3;
  streaks.renderOrder = -3;

  const additive = [mat, dustMat, streakMat, glowMat, floorMat];
  const applyTheme = () => {
    const light = document.documentElement.classList.contains("light");
    shared.uLight.value = light ? 1 : 0;
    for (const m of additive) {
      m.blending = THREE.CustomBlending;
      m.blendEquation = THREE.AddEquation;
      // 着色器输出预乘颜色：深色下叠加发光，浅色下正常覆盖
      m.blendSrc = THREE.OneFactor;
      m.blendDst = light ? THREE.OneMinusSrcAlphaFactor : THREE.OneFactor;
      m.needsUpdate = true;
    }
    const bg = getComputedStyle(page ?? document.body).getPropertyValue("--login-bg").trim() || (light ? "#f5f8fd" : "#050811");
    renderer.setClearColor(new THREE.Color(bg), 1);
  };
  applyTheme();

  /* ── 布局：人形对齐到页面里的 .login-stage 占位元素 ── */
  const stage = page?.querySelector<HTMLElement>(".login-stage") ?? null;
  let placeDirty = true;
  let halfH = Math.tan((FOV * Math.PI) / 360) * CAMERA_Z;
  let viewW = 1, viewH = 1;
  const place = () => {
    placeDirty = false;
    const rect = stage?.getBoundingClientRect();
    const halfW = halfH * camera.aspect;
    if (!rect || rect.width < 10) { group.position.set(0, 0, 0); group.scale.setScalar(0.8); return; }
    const cx = (rect.left + rect.width / 2) / viewW;
    const cy = (rect.top + rect.height / 2) / viewH;
    const s = Math.min((rect.height / viewH) * (2 * halfH) / 4.0, (rect.width / viewW) * (2 * halfW) / 3.7);
    group.scale.setScalar(s);
    group.position.set((cx * 2 - 1) * halfW, (1 - cy * 2) * halfH, 0);
    uniforms.uSize.value = 0.034 * s;
  };
  const resize = () => {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    renderer.setSize(viewW, viewH, false);
    camera.aspect = viewW / viewH;
    camera.updateProjectionMatrix();
    halfH = Math.tan((FOV * Math.PI) / 360) * CAMERA_Z;
    const dpr = renderer.getPixelRatio();
    shared.uPixel.value = (viewH * dpr) / (2 * Math.tan((FOV * Math.PI) / 360));
    placeDirty = true;
    if (!running) renderOnce();
  };
  const markPlace = () => { placeDirty = true; if (!running) renderOnce(); };
  const ro = new ResizeObserver(resize);
  ro.observe(document.documentElement);
  window.addEventListener("scroll", markPlace, { passive: true });

  /* ── 指针交互 ── */
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const ndc = new THREE.Vector2();
  const hit = new THREE.Vector3();
  let pointerSeen = -10;
  let tiltX = 0, tiltY = 0;
  const toLocal = (clientX: number, clientY: number) => {
    ndc.set((clientX / viewW) * 2 - 1, -(clientY / viewH) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    if (!raycaster.ray.intersectPlane(plane, hit)) return null;
    return group.worldToLocal(hit.clone());
  };
  const onMove = (e: PointerEvent) => {
    const local = toLocal(e.clientX, e.clientY);
    if (!local) return;
    uniforms.uPointer.value.copy(local);
    pointerSeen = clock;
    tiltX = (e.clientX / viewW - 0.5) * 2;
    tiltY = (e.clientY / viewH - 0.5) * 2;
  };
  const onDown = (e: PointerEvent) => {
    const el = e.target as Element | null;
    if (el?.closest("input, button, a, label, .login-panel, .login-header")) return;
    const local = toLocal(e.clientX, e.clientY);
    if (!local) return;
    uniforms.uShockPos.value.copy(local);
    uniforms.uShockT.value = 0;
    if (!morphing && clock > INTRO_SECONDS) beginMorph();
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });

  /* ── 形态状态机 ── */
  let clock = 0;
  let shape = 0;
  let morphing = false;
  let phaseStart = INTRO_SECONDS;
  let morphStart = 0;
  let next = 1;
  let phi = 0.6;
  function beginMorph() {
    morphing = true;
    morphStart = clock;
    next = (shape + 1) % 3;
    uniforms.uFrom.value = shape;
    uniforms.uTo.value = next;
  }

  const step = (dt: number) => {
    clock += dt;
    shared.uTime.value = clock;
    uniforms.uIntro.value = Math.min(1, clock / INTRO_SECONDS);

    if (!morphing && clock - phaseStart > HOLD[shape]) beginMorph();
    if (morphing) {
      const m = (clock - morphStart) / MORPH_SECONDS;
      if (m >= 1) {
        morphing = false;
        shape = next;
        phaseStart = clock;
        uniforms.uFrom.value = shape;
        uniforms.uTo.value = shape;
        uniforms.uMorph.value = 0;
      } else uniforms.uMorph.value = m;
    }
    const runnerVisible = shape === 0 || (morphing && next === 0);
    if (runnerVisible) {
      phi += dt * ((Math.PI * 2) / 0.95);
      writeRunnerCentered(phi);
      runnerAttr.needsUpdate = true;
    }
    const sprint = shape === 0 && !morphing;
    const ease = 1 - Math.exp(-dt * 2.2);
    dustUniforms.uSpeed.value += ((sprint ? 1.1 : 0.22) - dustUniforms.uSpeed.value) * ease;
    streakUniforms.uSpeed.value = dustUniforms.uSpeed.value;
    streakUniforms.uOpacity.value += ((sprint ? 1 : 0.15) * uniforms.uIntro.value - streakUniforms.uOpacity.value) * ease;
    glowUniforms.uOpacity.value += (uniforms.uIntro.value - glowUniforms.uOpacity.value) * ease;
    floorUniforms.uOpacity.value += ((sprint ? 0.9 : 0) * uniforms.uIntro.value - floorUniforms.uOpacity.value) * ease;
    uniforms.uTrackSpin.value = Math.sin(clock * 0.25) * 0.5;

    if (uniforms.uShockT.value >= 0) {
      uniforms.uShockT.value += dt * 0.9;
      if (uniforms.uShockT.value > 1.4) uniforms.uShockT.value = -1;
    }
    const target = clock - pointerSeen < 2.5 ? 1 : 0;
    uniforms.uPointerAmt.value += (target - uniforms.uPointerAmt.value) * (1 - Math.exp(-dt * 4));
    group.rotation.y += (tiltX * 0.12 - group.rotation.y) * ease;
    group.rotation.x += (tiltY * 0.06 - group.rotation.x) * ease;
  };

  function renderOnce() {
    if (placeDirty) place();
    renderer.render(scene, camera);
  }

  /* ── 循环、暂停、减少动态效果 ── */
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let raf = 0;
  let running = false;
  let last = 0;
  let frames = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    step(dt);
    renderOnce();
    if (++frames % 4 === 0) {
      canvas.dataset.frame = String(frames);
      canvas.dataset.clock = clock.toFixed(1);
      canvas.dataset.shape = morphing ? `${shape}>${next}` : String(shape);
    }
  };
  const showStatic = () => {
    // 一帧完整成形的静态人形
    clock = INTRO_SECONDS + 0.5;
    shared.uTime.value = clock;
    uniforms.uIntro.value = 1;
    uniforms.uMorph.value = 0;
    uniforms.uFrom.value = 0;
    uniforms.uTo.value = 0;
    uniforms.uPointerAmt.value = 0;
    uniforms.uShockT.value = -1;
    glowUniforms.uOpacity.value = 1;
    floorUniforms.uOpacity.value = 0.9;
    streakUniforms.uOpacity.value = 0;
    writeRunnerCentered(0.6);
    runnerAttr.needsUpdate = true;
    renderOnce();
  };
  const sync = () => {
    const halt = document.hidden || reduce.matches;
    if (page) page.dataset.ambientPaused = String(halt);
    if (halt && running) { cancelAnimationFrame(raf); running = false; }
    if (reduce.matches) { showStatic(); setState("static"); return; }
    setState("running");
    if (!halt && !running) { running = true; last = 0; raf = requestAnimationFrame(loop); }
  };
  const observer = new MutationObserver(() => { applyTheme(); if (!running) renderOnce(); });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", sync);
  reduce.addEventListener("change", sync);

  resize();
  sync();

  return () => {
    cancelAnimationFrame(raf);
    running = false;
    ro.disconnect();
    observer.disconnect();
    window.removeEventListener("scroll", markPlace);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onDown);
    document.removeEventListener("visibilitychange", sync);
    reduce.removeEventListener("change", sync);
    if (page) delete page.dataset.ambientPaused;
    for (const g of [geo, dustGeo, streakGeo, glow.geometry, floor.geometry]) g.dispose();
    for (const m of additive) m.dispose();
    renderer.dispose();
  };
}
