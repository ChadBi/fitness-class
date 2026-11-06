/**
 * 骨骼绘制。
 *
 * 坐标用的是**原始归一化坐标**（0–1），直接乘画布尺寸即可对齐视频。
 * 不要在这里做宽高比校正——那是角度计算的事，绘制时校正会让骨骼偏离人体。
 *
 * 关于镜像：自拍视角的水平翻转**只用 CSS**（容器 transform: scaleX(-1)）实现，
 * 绝不翻转这里传入的坐标。否则左右肢体的语义会反过来，
 * 「左臂抬起不足」会报成「右臂」，这是最隐蔽也最严重的错误。
 */

import { JOINT_DEFS } from "./angles";
import { FACE_CONNECTIONS, LANDMARK_COUNT, LM, POSE_CONNECTIONS } from "./landmarks";
import type { JointName, PoseLandmarks } from "./types";

/**
 * 骨架画法。
 *
 * - `stick`：霓虹线火柴人（深色底线 + 渐变主线 + 白芯，关节环）。信息最准。
 * - `skin`：运动剪影。四肢是两端不同半径的锥形胶囊，躯干是「肩—收腰—髋」贝塞尔轮廓，
 *   补手掌、脚楔形、锥形颈、按耳线旋转的椭圆头。角度信息来自同一批关键点。
 *
 * 两种画法都先不透明地画进离屏层（按目标画布设备像素复用），再整体 globalAlpha
 * 合成一次，外发光也只在合成时做一次——逐部件半透明叠加会在重叠处出深色接缝。
 */
export type SkeletonStyle = "stick" | "skin";

/** 关节高亮：该关节（JOINT_MAP 的顶点）上下两段肢体变色，并加脉冲环 */
export type JointHighlight = Partial<Record<JointName, "warn" | "bad">>;

export interface DrawOptions {
  /** 虚拟像素尺寸（调用方已 setTransform 缩放到画布） */
  width: number;
  height: number;
  /** 可见性阈值，默认 0.5；0.35~threshold 之间按比例渐隐，低于 0.35 不画 */
  threshold?: number;
  /** 线宽，默认按画布宽度自适应 */
  lineWidth?: number;
  /** 是否画面部连线（噪声较多，默认关） */
  showFace?: boolean;
  /** 是否画关节点，默认开 */
  showPoints?: boolean;
  /** 画法，默认 skin */
  style?: SkeletonStyle;
  /** 需要提示的关节：warn = 琥珀，bad = 红 */
  highlight?: JointHighlight;
  /** 毫秒，用于脉冲动画相位；不传则静态 */
  time?: number;
  /** 外发光，默认 true；耗时过高时内部也会自动关闭 */
  glow?: boolean;
}

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  lms: PoseLandmarks | null | undefined,
  opts: DrawOptions
): void {
  const { width, height } = opts;
  if (!(width > 0 && height > 0)) return;
  if (!lms || lms.length < LANDMARK_COUNT) return;
  const t0 = performance.now();
  render(ctx, lms, opts);
  recordCost(performance.now() - t0);
}

export function clearCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
}

function isFaceLandmark(i: number): boolean {
  return i <= 10;
}

function isFaceConnection(c: readonly [number, number]): boolean {
  return isFaceLandmark(c[0]) && isFaceLandmark(c[1]);
}

/* ─────────────────────── v2 渲染：常量与每帧暂存 ─────────────────────── */

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** 低于它完全不画；它到 threshold 之间线性渐隐 */
const MIN_VIS = 0.35;
/** 离屏层合成到主画布时的整体不透明度：skin 透出视频，stick 要清晰 */
const SKIN_ALPHA = 0.85;
const STICK_ALPHA = 0.95;
/** 脉冲环周期（毫秒） */
const PULSE_MS = 900;
const GLOW_SKIN = "rgba(56, 132, 255, 0.6)";
const GLOW_STICK = "rgba(64, 160, 255, 0.8)";

// 每帧暂存：33 点的虚拟像素坐标、渐隐系数（0 = 不画）、深度。复用，不每帧 new
const PX = new Float64Array(LANDMARK_COUNT);
const PY = new Float64Array(LANDMARK_COUNT);
const PF = new Float64Array(LANDMARK_COUNT);
const PZ = new Float64Array(LANDMARK_COUNT);

function loadPoints(lms: PoseLandmarks, w: number, h: number, threshold: number): void {
  const span = Math.max(1e-6, threshold - MIN_VIS);
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const p = lms[i];
    const ok = !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
    const v = ok && Number.isFinite(p.visibility) ? p.visibility : 0;
    PX[i] = ok ? p.x * w : 0;
    PY[i] = ok ? p.y * h : 0;
    PZ[i] = ok && Number.isFinite(p.z) ? p.z : 0;
    // threshold ≤ 0.35 时没有渐隐区间：达标即不透明
    PF[i] = v < MIN_VIS ? 0 : v >= threshold ? 1 : 0.25 + (0.75 * (v - MIN_VIS)) / span;
  }
}

/**
 * 配色（RGB 三元组，[头侧端, 脚侧端]）。蓝为主：每一档 B 通道都远高于 R，
 * verify-record-visual 的「B > R + 25」统计依然成立。左偏青、右偏蓝，差异细微。
 */
type RGB = readonly [number, number, number];
const PALETTES: readonly (readonly [RGB, RGB])[] = [
  [[78, 136, 255], [56, 200, 236]], // 0 躯干/中线
  [[70, 160, 255], [44, 214, 226]], // 1 左侧：偏青
  [[86, 120, 255], [64, 176, 248]], // 2 右侧：偏蓝
  [[255, 206, 102], [245, 165, 52]], // 3 warn 琥珀
  [[255, 128, 128], [240, 72, 82]], // 4 bad 红
];
const P_CENTER = 0;
const P_LEFT = 1;
const P_RIGHT = 2;
const P_WARN = 3;
const P_BAD = 4;
/**
 * 颜色字符串一次性预算好：index = ((pal*2 + shade)*2 + variant)*2 + end。
 * shade 1 = 远侧（压暗）；variant 0 = 外缘高光色（向白混合），1 = 主体填充色。
 */
const COLOR_STR: string[] = [];
for (let pal = 0; pal < PALETTES.length; pal += 1) {
  for (let shade = 0; shade < 2; shade += 1) {
    for (let variant = 0; variant < 2; variant += 1) {
      for (let end = 0; end < 2; end += 1) {
        const c = PALETTES[pal][end];
        const k = shade ? 0.76 : 1;
        const mixW = variant === 0 ? 0.5 : 0;
        const ch = (x: number) => Math.round((x + (255 - x) * mixW) * k);
        COLOR_STR.push(`rgb(${ch(c[0])},${ch(c[1])},${ch(c[2])})`);
      }
    }
  }
}
const colorAt = (pal: number, shade: number, variant: number, end: number): string =>
  COLOR_STR[((pal * 2 + shade) * 2 + variant) * 2 + end];

/** 关节环的主色（实心，不走渐变），按 palette 索引 */
const RING_COLOR = ["#5aa2ff", "#34d6e0", "#5b86ff", "#f5b740", "#ff5a5a"];
const UNDER_STROKE = "rgba(8, 16, 36, 0.9)";

// 每帧渐变缓存：渐变依赖当帧身体轴，只能每帧建，但同一帧同色只建一次
const GRAD: (CanvasGradient | null)[] = new Array(PALETTES.length * 4).fill(null);
let gx0 = 0;
let gy0 = 0;
let gx1 = 0;
let gy1 = 1;

function setGradientAxis(x0: number, y0: number, x1: number, y1: number): void {
  gx0 = x0;
  gy0 = y0;
  gx1 = x1;
  gy1 = y1;
  GRAD.fill(null);
}

function gradient(ctx: Ctx2D, pal: number, shade: number, variant: number): CanvasGradient {
  const key = (pal * 2 + shade) * 2 + variant;
  let g = GRAD[key];
  if (!g) {
    g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, colorAt(pal, shade, variant, 0));
    g.addColorStop(1, colorAt(pal, shade, variant, 1));
    GRAD[key] = g;
  }
  return g;
}
/**
 * 锥形胶囊：两圆 + 外公切线围成的闭合子路径（只 moveTo/arc/lineTo，不 beginPath）。
 * 两段 arc 都按角度递增方向画，多个胶囊放进同一条路径时绕向一致，
 * nonzero 规则下自然取并集，重叠处不会挖洞。
 */
function capsulePath(
  ctx: Ctx2D,
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6 || d <= Math.abs(r1 - r2)) {
    // 一圆包住另一圆：退化成大圆
    const big = r1 >= r2;
    const cx = big ? x1 : x2;
    const cy = big ? y1 : y2;
    const r = big ? r1 : r2;
    ctx.moveTo(cx + r, cy);
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    return;
  }
  const theta = Math.atan2(dy, dx);
  const alpha = Math.acos((r1 - r2) / d);
  ctx.moveTo(x1 + r1 * Math.cos(theta + alpha), y1 + r1 * Math.sin(theta + alpha));
  ctx.arc(x1, y1, r1, theta + alpha, theta + Math.PI * 2 - alpha);
  ctx.arc(x2, y2, r2, theta - alpha, theta + alpha);
  ctx.closePath();
}

/** 圆形子路径（同样按递增角度，可与胶囊并进一条路径） */
function circlePath(ctx: Ctx2D, x: number, y: number, r: number): void {
  ctx.moveTo(x + r, y);
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

/**
 * 某段骨（a—b）受 highlight 影响的等级：0 无、1 warn、2 bad。
 * 规则：关节顶点（JOINT_DEFS.points[1]）与它相邻的两个点构成的两段都算。
 */
function segmentSeverity(hl: JointHighlight | undefined, a: number, b: number): number {
  if (!hl) return 0;
  let sev = 0;
  for (const def of JOINT_DEFS) {
    const level = hl[def.joint];
    if (!level) continue;
    const [p0, v, p2] = def.points;
    const hit = (a === v && (b === p0 || b === p2)) || (b === v && (a === p0 || a === p2));
    if (hit) sev = Math.max(sev, level === "bad" ? 2 : 1);
  }
  return sev;
}

/** 普通配色按侧别，有 highlight 就换琥珀/红 */
function segmentPalette(base: number, sev: number): number {
  return sev === 2 ? P_BAD : sev === 1 ? P_WARN : base;
}
/* ─────────────────────── v2 渲染：部件与分组 ─────────────────────── */

const K_CAPS = 0;
const K_TORSO = 1;
const K_HEAD = 2;

/** 一个部件：1–3 个锥形胶囊（或躯干/头），一种配色，一个透明度 */
interface Part {
  used: boolean;
  kind: number;
  n: number;
  /** 每个胶囊 6 个数：x1 y1 r1 x2 y2 r2 */
  cap: Float64Array;
  /** 根部（第一个胶囊的起点）在外缘这一遍也内缩，让肢体根部融进躯干，不留一圈线 */
  soft: boolean;
  /** 额外填胶囊圆心三角形（脚的楔形中间会有空洞） */
  tri: boolean;
  pal: number;
  shade: number;
  alpha: number;
}

const newPart = (): Part => ({
  used: false,
  kind: K_CAPS,
  n: 0,
  cap: new Float64Array(18),
  soft: false,
  tri: false,
  pal: P_CENTER,
  shade: 0,
  alpha: 1,
});

/** 四肢每组 3 个部件（大臂/前臂/手、大腿/小腿/脚），核心组 = 颈/躯干/头 */
const G_LEG_L = [newPart(), newPart(), newPart()];
const G_LEG_R = [newPart(), newPart(), newPart()];
const G_ARM_L = [newPart(), newPart(), newPart()];
const G_ARM_R = [newPart(), newPart(), newPart()];
const G_CORE = [newPart(), newPart(), newPart()];
const ORDER: Part[][] = [G_LEG_L, G_LEG_L, G_LEG_L, G_LEG_L, G_LEG_L];

function setCap(p: Part, k: number, a: number, ra: number, b: number, rb: number): void {
  setCapXY(p, k, PX[a], PY[a], ra, PX[b], PY[b], rb);
}

function setCapXY(
  p: Part,
  k: number,
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number
): void {
  const c = p.cap;
  const o = k * 6;
  c[o] = x1;
  c[o + 1] = y1;
  c[o + 2] = r1;
  c[o + 3] = x2;
  c[o + 4] = y2;
  c[o + 5] = r2;
  if (p.n < k + 1) p.n = k + 1;
}
/* ─────────────────────── v2 渲染：躯干轮廓 ─────────────────────── */

/** 当帧躯干几何：肩中点、身体纵轴单位向量 u（肩→髋）、长度、左右侧向量、半宽 */
const TG = {
  smx: 0, smy: 0, ux: 0, uy: 1, len: 0,
  ssx: 1, ssy: 0, hsx: 1, hsy: 0, wsx: 1, wsy: 0,
  halfS: 0, halfH: 0, halfW: 0, alpha: 1,
};

/**
 * 侧向量：两点连线方向；侧身时两点重叠，平滑过渡到纵轴法线，
 * 不用硬阈值切换（会在转身瞬间跳一下）。
 */
function sideVec(a: number, b: number, nx: number, ny: number, len: number, out: 0 | 1): number {
  const dx = PX[a] - PX[b];
  const dy = PY[a] - PY[b];
  const w = Math.hypot(dx, dy);
  const sign = dx * nx + dy * ny >= 0 ? 1 : -1;
  const pad = Math.max(0, len * 0.3 - w);
  let vx = dx + sign * nx * pad;
  let vy = dy + sign * ny * pad;
  const m = Math.hypot(vx, vy) || 1;
  vx /= m;
  vy /= m;
  if (out === 0) {
    TG.ssx = vx;
    TG.ssy = vy;
  } else {
    TG.hsx = vx;
    TG.hsy = vy;
  }
  return w;
}

function computeTorso(unit: number): boolean {
  const ls = LM.LEFT_SHOULDER, rs = LM.RIGHT_SHOULDER, lh = LM.LEFT_HIP, rh = LM.RIGHT_HIP;
  // 躯干四点任一低于 0.35 整体不画：缺一半的躯干画出来是怪物
  if (!(PF[ls] > 0 && PF[rs] > 0 && PF[lh] > 0 && PF[rh] > 0)) return false;
  const smx = (PX[ls] + PX[rs]) / 2, smy = (PY[ls] + PY[rs]) / 2;
  const hmx = (PX[lh] + PX[rh]) / 2, hmy = (PY[lh] + PY[rh]) / 2;
  const len = Math.hypot(hmx - smx, hmy - smy);
  // 尺度阈值必须跟画布挂钩，写死像素值会让小尺寸画布画不出东西
  if (!(len > unit * 0.01)) return false;
  const ux = (hmx - smx) / len, uy = (hmy - smy) / len;
  const nx = -uy, ny = ux;
  const sw = sideVec(ls, rs, nx, ny, len, 0);
  const hw = sideVec(lh, rh, nx, ny, len, 1);
  let wx = TG.ssx + TG.hsx, wy = TG.ssy + TG.hsy;
  const wm = Math.hypot(wx, wy);
  if (wm < 0.3) { wx = TG.ssx; wy = TG.ssy; } else { wx /= wm; wy /= wm; }
  TG.smx = smx; TG.smy = smy; TG.ux = ux; TG.uy = uy; TG.len = len;
  TG.wsx = wx; TG.wsy = wy;
  TG.halfS = Math.max(sw / 2, len * 0.1);
  TG.halfH = Math.max(hw / 2, len * 0.1);
  // 腰宽取肩、髋外缘的加权，只轻微收腰；收太狠会显得肚子鼓
  TG.halfW = Math.max(len * 0.12, 0.88 * (0.4 * (TG.halfS + len * 0.07) + 0.6 * (TG.halfH + len * 0.155)));
  TG.alpha = Math.min(PF[ls], PF[rs], PF[lh], PF[rh]);
  return true;
}
/** 躯干轮廓控制点暂存：左 11 个 + 右 11 个 + 底中点 + 领口控制点 */
const TP = new Float64Array(48);

function putTP(i: number, along: number, sx: number, sy: number, off: number): void {
  TP[i * 2] = TG.smx + TG.ux * along + sx * off;
  TP[i * 2 + 1] = TG.smy + TG.uy * along + sy * off;
}

/**
 * 躯干：「肩—收腰—髋」的贝塞尔轮廓。g = 向内收缩量（画内层填充时用）。
 * 所有偏移都沿身体纵轴/侧向量计算，躺下、侧身、倾斜都跟着转。
 */
function torsoPath(ctx: Ctx2D, g: number): void {
  const L = TG.len;
  const S = Math.max(L * 0.05, TG.halfS + L * 0.07 - g);
  const W = Math.max(L * 0.05, TG.halfW - g);
  // 髋外缘与大腿根（髋点 + 0.155L）对齐，否则大腿会在躯干侧边鼓出一个台阶
  const H = Math.max(L * 0.05, TG.halfH + L * 0.155 - g);
  const N = Math.max(L * 0.04, Math.max(L * 0.09, TG.halfS * 0.3) - g);
  for (let side = 0; side < 2; side += 1) {
    const s = side === 0 ? 1 : -1;
    const b = side * 11;
    // 领口点 → 斜方肌 → 肩峰 → 背阔 → 腰 → 髋 → 裆
    putTP(b + 0, -0.09 * L + g, TG.ssx, TG.ssy, s * N);
    putTP(b + 1, -0.1 * L + g, TG.ssx, TG.ssy, s * S * 0.6);
    putTP(b + 2, -0.06 * L + g, TG.ssx, TG.ssy, s * S);
    putTP(b + 3, 0.07 * L, TG.ssx, TG.ssy, s * S);
    putTP(b + 4, 0.25 * L, TG.ssx, TG.ssy, s * S * 0.98);
    putTP(b + 5, 0.45 * L, TG.wsx, TG.wsy, s * W);
    putTP(b + 6, 0.62 * L, TG.wsx, TG.wsy, s * W);
    putTP(b + 7, 0.72 * L, TG.wsx, TG.wsy, s * W);
    putTP(b + 8, 0.8 * L, TG.hsx, TG.hsy, s * H);
    putTP(b + 9, 0.92 * L, TG.hsx, TG.hsy, s * H);
    putTP(b + 10, 1.06 * L - g, TG.hsx, TG.hsy, s * H * 0.62);
  }
  putTP(22, 1.08 * L - g, TG.hsx, TG.hsy, 0);
  putTP(23, -0.06 * L + g, TG.ssx, TG.ssy, 0);
  const T = TP;
  const x = (i: number) => T[i * 2];
  const y = (i: number) => T[i * 2 + 1];
  ctx.moveTo(x(0), y(0));
  ctx.bezierCurveTo(x(1), y(1), x(2), y(2), x(3), y(3));
  ctx.bezierCurveTo(x(4), y(4), x(5), y(5), x(6), y(6));
  ctx.bezierCurveTo(x(7), y(7), x(8), y(8), x(9), y(9));
  ctx.quadraticCurveTo(x(10), y(10), x(22), y(22));
  ctx.quadraticCurveTo(x(21), y(21), x(20), y(20));
  ctx.bezierCurveTo(x(19), y(19), x(18), y(18), x(17), y(17));
  ctx.bezierCurveTo(x(16), y(16), x(15), y(15), x(14), y(14));
  ctx.bezierCurveTo(x(13), y(13), x(12), y(12), x(11), y(11));
  ctx.quadraticCurveTo(x(23), y(23), x(0), y(0));
  ctx.closePath();
}
/* ─────────────────────── v2 渲染：头与颈 ─────────────────────── */

const HG = { ok: false, cx: 0, cy: 0, rx: 0, ry: 0, rot: 0, alpha: 1 };

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** 头：优先两耳连线定方向和大小；耳朵常被头发挡，退回鼻子 + 肩宽推算 */
function computeHead(): void {
  const L = TG.len;
  const le = LM.LEFT_EAR, re = LM.RIGHT_EAR, no = LM.NOSE;
  const upx = -TG.ux, upy = -TG.uy;
  HG.ok = true;
  if (PF[le] > 0 && PF[re] > 0) {
    const dx = PX[re] - PX[le], dy = PY[re] - PY[le];
    const d = Math.hypot(dx, dy);
    HG.rx = clamp(d * 0.62, L * 0.15, L * 0.24);
    HG.ry = clamp(HG.rx * 1.2, L * 0.18, L * 0.29);
    // 侧脸时两耳重叠，连线方向是噪声，改用身体纵轴的法线
    HG.rot = d > HG.rx * 0.6 ? Math.atan2(dy, dx) : Math.atan2(TG.uy, TG.ux) - Math.PI / 2;
    let cx = (PX[le] + PX[re]) / 2, cy = (PY[le] + PY[re]) / 2;
    if (PF[no] > 0) {
      cx = cx * 0.75 + PX[no] * 0.25;
      cy = cy * 0.75 + PY[no] * 0.25;
    }
    HG.cx = cx + upx * HG.ry * 0.12;
    HG.cy = cy + upy * HG.ry * 0.12;
    HG.alpha = Math.min(PF[le], PF[re]);
  } else if (PF[no] > 0) {
    HG.rx = clamp(TG.halfS * 0.42, L * 0.15, L * 0.22);
    HG.ry = HG.rx * 1.2;
    HG.rot = Math.atan2(TG.uy, TG.ux) - Math.PI / 2;
    const ear = PF[le] > 0 ? le : PF[re] > 0 ? re : -1;
    if (ear >= 0) {
      HG.cx = (PX[ear] + PX[no]) / 2 + upx * HG.ry * 0.15;
      HG.cy = (PY[ear] + PY[no]) / 2 + upy * HG.ry * 0.15;
    } else {
      HG.cx = PX[no] + upx * HG.ry * 0.35;
      HG.cy = PY[no] + upy * HG.ry * 0.35;
    }
    HG.alpha = PF[no];
  } else {
    HG.ok = false;
  }
}

function headPath(ctx: Ctx2D, g: number): void {
  const rx = Math.max(HG.rx * 0.5, HG.rx - g);
  const ry = Math.max(HG.ry * 0.5, HG.ry - g);
  ctx.moveTo(HG.cx + rx * Math.cos(HG.rot), HG.cy + rx * Math.sin(HG.rot));
  ctx.ellipse(HG.cx, HG.cy, rx, ry, HG.rot, 0, Math.PI * 2);
}
/* ─────────────────────── v2 渲染：四肢、手、脚 ─────────────────────── */

function resetGroup(g: Part[]): void {
  for (const p of g) {
    p.used = false;
    p.kind = K_CAPS;
    p.n = 0;
    p.soft = false;
    p.tri = false;
    p.alpha = 1;
    p.shade = 0;
  }
}

/**
 * 一条肢体链 a→b→c：遇到不可见点就停，绝不连到错误位置。
 * 返回末端 c 是否画到（决定要不要接手/脚）。
 */
function buildChain(
  g: Part[], hl: JointHighlight | undefined, base: number, shade: number,
  a: number, b: number, c: number, ra: number, rb: number, rc: number
): boolean {
  if (!(PF[a] > 0 && PF[b] > 0)) return false;
  const p0 = g[0];
  setCap(p0, 0, a, ra, b, rb);
  p0.used = true;
  p0.soft = true;
  p0.pal = segmentPalette(base, segmentSeverity(hl, a, b));
  p0.shade = shade;
  p0.alpha = Math.min(PF[a], PF[b]);
  if (!(PF[c] > 0)) return false;
  const p1 = g[1];
  setCap(p1, 0, b, rb, c, rc);
  p1.used = true;
  p1.pal = segmentPalette(base, segmentSeverity(hl, b, c));
  p1.shade = shade;
  p1.alpha = Math.min(PF[b], PF[c]);
  return true;
}

/**
 * 手：「连指手套」。腕 → index/pinky 中点方向一个短而宽的圆角掌
 * （长约前臂 0.35，宽约腕粗 1.5 倍，末端圆头），拇指只在掌根侧边鼓一个小包，
 * 不单独伸出去——细长掌 + 横出的拇指远看像一把小叉子。
 */
function buildHand(
  p: Part, base: number, shade: number,
  el: number, w: number, pk: number, ix: number, th: number, rw: number
): void {
  const L = TG.len;
  const hasP = PF[pk] > 0, hasI = PF[ix] > 0;
  if (!hasP && !hasI) return;
  let kx = 0, ky = 0, n = 0;
  if (hasP) { kx += PX[pk]; ky += PY[pk]; n += 1; }
  if (hasI) { kx += PX[ix]; ky += PY[ix]; n += 1; }
  kx /= n; ky /= n;
  // 前臂方向做稳定器：手指点抖动或缩成一团时，掌不会乱甩
  let fx = PX[w] - PX[el], fy = PY[w] - PY[el];
  const fl = Math.hypot(fx, fy);
  if (fl > 1e-6) { fx /= fl; fy /= fl; }
  let dx = kx - PX[w], dy = ky - PY[w];
  const d = Math.hypot(dx, dy);
  if (d > L * 0.02) { dx /= d; dy /= d; } else if (fl > 1e-6) { dx = fx; dy = fy; } else return;
  if (fl > 1e-6) {
    dx = dx * 0.75 + fx * 0.25;
    dy = dy * 0.75 + fy * 0.25;
    const m = Math.hypot(dx, dy) || 1;
    dx /= m; dy /= m;
  }
  const len = clamp(fl, L * 0.35, L * 0.9) * 0.35;
  // 掌宽 ≈ 腕粗（直径 2rw）的 1.5 倍 → 半宽 1.5rw；末端圆头略收
  const rPalm = rw * 1.5;
  const rTip = rPalm * 0.9;
  const cx = PX[w] + dx * Math.max(len - rTip, len * 0.35);
  const cy = PY[w] + dy * Math.max(len - rTip, len * 0.35);
  setCapXY(p, 0, PX[w], PY[w], rw * 1.02, cx, cy, rTip);
  const alpha = Math.min(PF[w], hasP && hasI ? Math.max(PF[pk], PF[ix]) : hasP ? PF[pk] : PF[ix]);
  if (PF[th] > 0) {
    // 拇指鼓包：掌根靠拇指一侧的小圆，只微微凸出掌边
    const side = (PX[th] - PX[w]) * -dy + (PY[th] - PY[w]) * dx >= 0 ? 1 : -1;
    // 鼓包外缘只比掌边多出约 0.25 倍腕半径，读作「掌的一部分」而不是单独一个圆
    const bx = PX[w] + dx * len * 0.45 - dy * side * rPalm * 0.42;
    const by = PY[w] + dy * len * 0.45 + dx * side * rPalm * 0.42;
    const rb = rPalm * 0.55;
    setCapXY(p, 1, bx, by, rb, bx, by, rb);
  }
  p.used = true;
  p.pal = base;
  p.shade = shade;
  p.alpha = alpha;
}
/** 脚：踝—脚跟—脚尖楔形（三段胶囊 + 圆心三角形填满中间） */
function buildFoot(p: Part, base: number, shade: number, an: number, he: number, to: number, ra: number): void {
  const L = TG.len;
  const hasH = PF[he] > 0, hasT = PF[to] > 0;
  if (!hasT && !hasH) return;
  const rh = L * 0.06, rt = L * 0.042;
  if (hasH) setCap(p, 0, an, ra * 0.92, he, rh);
  if (hasT) setCap(p, hasH ? 1 : 0, an, ra * 0.92, to, rt);
  if (hasH && hasT) {
    setCap(p, 2, he, rh, to, rt);
    p.tri = true;
  }
  p.used = true;
  p.pal = base;
  p.shade = shade;
  p.alpha = Math.min(PF[an], hasH && hasT ? Math.max(PF[he], PF[to]) : hasH ? PF[he] : PF[to]);
}

/** 当帧所有部件（调用前 computeTorso 必须已成功） */
function buildBody(hl: JointHighlight | undefined, farLeft: number, farRight: number): void {
  const L = TG.len;
  // 粗细参照真人：大腿根 > 膝 > 踝，大臂 > 肘 > 腕，都按躯干长度等比
  const rHip = L * 0.155, rKnee = L * 0.1, rAnk = L * 0.066;
  const rSh = L * 0.105, rElb = L * 0.078, rWr = L * 0.056;
  resetGroup(G_LEG_L); resetGroup(G_LEG_R); resetGroup(G_ARM_L); resetGroup(G_ARM_R); resetGroup(G_CORE);

  if (buildChain(G_LEG_L, hl, P_LEFT, farLeft, LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE, rHip, rKnee, rAnk))
    buildFoot(G_LEG_L[2], P_LEFT, farLeft, LM.LEFT_ANKLE, LM.LEFT_HEEL, LM.LEFT_FOOT_INDEX, rAnk);
  if (buildChain(G_LEG_R, hl, P_RIGHT, farRight, LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE, rHip, rKnee, rAnk))
    buildFoot(G_LEG_R[2], P_RIGHT, farRight, LM.RIGHT_ANKLE, LM.RIGHT_HEEL, LM.RIGHT_FOOT_INDEX, rAnk);
  if (buildChain(G_ARM_L, hl, P_LEFT, farLeft, LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST, rSh, rElb, rWr))
    buildHand(G_ARM_L[2], P_LEFT, farLeft, LM.LEFT_ELBOW, LM.LEFT_WRIST, LM.LEFT_PINKY, LM.LEFT_INDEX, LM.LEFT_THUMB, rWr);
  if (buildChain(G_ARM_R, hl, P_RIGHT, farRight, LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST, rSh, rElb, rWr))
    buildHand(G_ARM_R[2], P_RIGHT, farRight, LM.RIGHT_ELBOW, LM.RIGHT_WRIST, LM.RIGHT_PINKY, LM.RIGHT_INDEX, LM.RIGHT_THUMB, rWr);

  // 核心组：颈（锥形）→ 躯干 → 头
  const neck = G_CORE[0], torso = G_CORE[1], head = G_CORE[2];
  torso.used = true;
  torso.kind = K_TORSO;
  torso.pal = P_CENTER;
  torso.shade = 0;
  torso.alpha = TG.alpha;
  computeHead();
  if (HG.ok) {
    const rN = clamp(TG.halfS * 0.3, L * 0.085, L * 0.13);
    setCapXY(neck, 0, TG.smx + TG.ux * L * 0.05, TG.smy + TG.uy * L * 0.05, rN * 1.15, HG.cx, HG.cy, rN * 0.85);
    neck.used = true;
    neck.pal = P_CENTER;
    neck.alpha = Math.min(TG.alpha, HG.alpha);
    head.used = true;
    head.kind = K_HEAD;
    head.pal = P_CENTER;
    head.alpha = HG.alpha;
  }
}

/** 部件路径；g = 内缩量（外缘这一遍 g=0，内层填充 g=rim） */
function partPath(ctx: Ctx2D, p: Part, g: number, rimPass: boolean): void {
  if (p.kind === K_TORSO) return torsoPath(ctx, g);
  if (p.kind === K_HEAD) return headPath(ctx, g);
  const c = p.cap;
  for (let k = 0; k < p.n; k += 1) {
    const o = k * 6;
    // soft 根部：外缘这一遍也按内层半径画，根部就不会在躯干上留一道亮边
    const g1 = rimPass && p.soft && k === 0 ? g + RIM.w : g;
    const r1 = Math.max(c[o + 2] * 0.4, c[o + 2] - g1);
    const r2 = Math.max(c[o + 5] * 0.4, c[o + 5] - g);
    capsulePath(ctx, c[o], c[o + 1], r1, c[o + 3], c[o + 4], r2);
  }
  if (p.tri && p.n === 3) {
    // 三角形必须与胶囊同绕向（屏幕坐标下顺时针），否则 nonzero 会挖洞
    const ax = c[0], ay = c[1], bx = c[3], by = c[4], tx = c[9], ty = c[10];
    const cross = (bx - ax) * (ty - ay) - (by - ay) * (tx - ax);
    ctx.moveTo(ax, ay);
    if (cross >= 0) { ctx.lineTo(bx, by); ctx.lineTo(tx, ty); }
    else { ctx.lineTo(tx, ty); ctx.lineTo(bx, by); }
    ctx.closePath();
  }
}
/* ─────────────────────── v2 渲染：分组绘制、关节点、脉冲环 ─────────────────────── */

/** 外缘高光宽度（虚拟像素，按设备像素换算后约 1.4px） */
const RIM = { w: 1 };
/** 躯干左右侧（肩—髋）高亮等级：髋/肩关节出问题时躯干侧边也要变色 */
let flankL = 0;
let flankR = 0;
const TAU = Math.PI * 2;
const DOT_HALO = "rgba(10, 22, 52, 0.7)";

function drawFlanks(ctx: Ctx2D): void {
  if (!flankL && !flankR) return;
  ctx.save();
  ctx.beginPath();
  torsoPath(ctx, RIM.w);
  ctx.clip();
  const r = TG.len * 0.085;
  for (let s = 0; s < 2; s += 1) {
    const sev = s === 0 ? flankL : flankR;
    if (!sev) continue;
    const a = s === 0 ? LM.LEFT_SHOULDER : LM.RIGHT_SHOULDER;
    const b = s === 0 ? LM.LEFT_HIP : LM.RIGHT_HIP;
    ctx.beginPath();
    capsulePath(ctx, PX[a], PY[a], r, PX[b], PY[b], r);
    ctx.fillStyle = gradient(ctx, sev === 2 ? P_BAD : P_WARN, 0, 1);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 一组部件：不透明部件先整组画外缘（浅色），再整组画内缩的主色，
 * 组内重叠处（膝、肘、颈）只剩真正的外轮廓高光，没有接缝；
 * 后画的组压在先画的组上时会留一道轮廓，这正是前后遮挡的层次感。
 */
function drawGroup(ctx: Ctx2D, g: Part[]): void {
  for (let pass = 0; pass < 2; pass += 1) {
    for (const p of g) {
      if (!p.used || p.alpha < 0.999) continue;
      ctx.beginPath();
      partPath(ctx, p, pass === 0 ? 0 : RIM.w, pass === 0);
      ctx.fillStyle = gradient(ctx, p.pal, p.shade, pass === 0 ? 0 : 1);
      ctx.fill();
      if (pass === 1 && p.kind === K_TORSO) drawFlanks(ctx);
    }
  }
  // 渐隐部件：单遍半透明主色
  for (const p of g) {
    if (!p.used || p.alpha >= 0.999) continue;
    ctx.globalAlpha = p.alpha;
    ctx.beginPath();
    partPath(ctx, p, 0, false);
    ctx.fillStyle = gradient(ctx, p.pal, p.shade, 1);
    ctx.fill();
    if (p.kind === K_TORSO) drawFlanks(ctx);
    ctx.globalAlpha = 1;
  }
}
/** 画关节点的 12 个主关节：肩肘腕髋膝踝 */
const DOT_IDX = [
  LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_ELBOW, LM.RIGHT_ELBOW, LM.LEFT_WRIST, LM.RIGHT_WRIST,
  LM.LEFT_HIP, LM.RIGHT_HIP, LM.LEFT_KNEE, LM.RIGHT_KNEE, LM.LEFT_ANKLE, LM.RIGHT_ANKLE,
] as const;

/** 关节顶点本身的高亮等级（只看 JOINT_DEFS 的中间点） */
function vertexSeverity(hl: JointHighlight | undefined, idx: number): number {
  if (!hl) return 0;
  for (const def of JOINT_DEFS) {
    if (def.points[1] !== idx) continue;
    const level = hl[def.joint];
    if (level) return level === "bad" ? 2 : 1;
  }
  return 0;
}

/** 「白芯 + 主色环」关节点；外圈一道深色细环，任何背景/肢体颜色上都分得开 */
function drawDots(ctx: Ctx2D, hl: JointHighlight | undefined, r: number, farLeft: number, farRight: number): void {
  for (const i of DOT_IDX) {
    const f = PF[i];
    if (!(f > 0)) continue;
    const left = i % 2 === 1;
    const sev = vertexSeverity(hl, i);
    const pal = sev ? (sev === 2 ? P_BAD : P_WARN) : left ? P_LEFT : P_RIGHT;
    const far = left ? farLeft : farRight;
    const rr = sev ? r * 1.25 : r;
    ctx.globalAlpha = f * (far && !sev ? 0.8 : 1);
    ctx.beginPath();
    circlePath(ctx, PX[i], PY[i], rr * 1.45);
    ctx.fillStyle = DOT_HALO;
    ctx.fill();
    ctx.beginPath();
    circlePath(ctx, PX[i], PY[i], rr * 1.15);
    ctx.fillStyle = RING_COLOR[pal];
    ctx.fill();
    ctx.beginPath();
    circlePath(ctx, PX[i], PY[i], rr * 0.62);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/**
 * 高亮关节的脉冲环：直接画在主画布上（不进离屏层），保持最高对比度。
 * time 有值时半径与透明度按 900ms 周期正弦变化；没有 time 是静态环。
 */
function drawPulses(ctx: CanvasRenderingContext2D, hl: JointHighlight | undefined, base: number, time: number | undefined): void {
  if (!hl) return;
  const s = time === undefined || !Number.isFinite(time) ? 0.5 : 0.5 + 0.5 * Math.sin((time / PULSE_MS) * TAU);
  for (const def of JOINT_DEFS) {
    const level = hl[def.joint];
    if (!level) continue;
    const v = def.points[1];
    const f = PF[v];
    if (!(f > 0)) continue;
    const color = RING_COLOR[level === "bad" ? P_BAD : P_WARN];
    const r = base * (2.4 + 1.4 * s);
    const a = f * (0.95 - 0.5 * s);
    // 深色垫底环：肢体本身也是琥珀/红，没有垫底环就看不出脉冲
    ctx.globalAlpha = a * 0.7;
    ctx.beginPath();
    ctx.arc(PX[v], PY[v], r, 0, TAU);
    ctx.lineWidth = base * 1.1;
    ctx.strokeStyle = DOT_HALO;
    ctx.stroke();
    ctx.globalAlpha = a;
    ctx.lineWidth = base * 0.55;
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.globalAlpha = f * (0.25 - 0.15 * s);
    ctx.beginPath();
    ctx.arc(PX[v], PY[v], r + base * 0.6, 0, TAU);
    ctx.lineWidth = base * 0.9;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
/* ─────────────────────── v2 渲染：skin 画法 ─────────────────────── */

/** 远侧判定：MediaPipe 的 z 越小越靠近镜头；模板解码后 z 全为 0，两侧都不算远 */
const DEPTH = { farL: 0, farR: 0, strong: false };

function computeDepth(): void {
  const dz =
    (PZ[LM.LEFT_SHOULDER] - PZ[LM.RIGHT_SHOULDER]) * 0.7 + (PZ[LM.LEFT_HIP] - PZ[LM.RIGHT_HIP]) * 0.3;
  DEPTH.farL = dz > 0.08 ? 1 : 0;
  DEPTH.farR = dz < -0.08 ? 1 : 0;
  // 侧身很明显时远侧手臂藏到躯干后面
  DEPTH.strong = Math.abs(dz) > 0.16;
}

function paintSkin(ctx: Ctx2D, opts: DrawOptions, devScale: number): void {
  const L = TG.len;
  const hl = opts.highlight;
  computeDepth();
  // 外缘高光约 1.4 设备像素：按设备像素换算，缩放到多大都是一条细亮边
  RIM.w = Math.min(L * 0.04, 1.4 / devScale);
  // 渐变沿身体纵轴：头顶（蓝）→ 脚（青）
  setGradientAxis(
    TG.smx - TG.ux * L * 0.7, TG.smy - TG.uy * L * 0.7,
    TG.smx + TG.ux * L * 2.9, TG.smy + TG.uy * L * 2.9
  );
  flankL = segmentSeverity(hl, LM.LEFT_SHOULDER, LM.LEFT_HIP);
  flankR = segmentSeverity(hl, LM.RIGHT_SHOULDER, LM.RIGHT_HIP);
  buildBody(hl, DEPTH.farL, DEPTH.farR);

  // 绘制顺序：远腿 → 近腿 → （远臂）→ 躯干颈头 → 近臂；没有 z 时按左→右
  const leftFirst = DEPTH.farR === 0;
  ORDER[0] = leftFirst ? G_LEG_L : G_LEG_R;
  ORDER[1] = leftFirst ? G_LEG_R : G_LEG_L;
  if (DEPTH.strong) {
    ORDER[2] = leftFirst ? G_ARM_L : G_ARM_R;
    ORDER[3] = G_CORE;
  } else {
    ORDER[2] = G_CORE;
    ORDER[3] = leftFirst ? G_ARM_L : G_ARM_R;
  }
  ORDER[4] = leftFirst ? G_ARM_R : G_ARM_L;
  for (const g of ORDER) drawGroup(ctx, g);

  if (opts.showPoints !== false) {
    drawDots(ctx, hl, Math.max(L * 0.028, 1.8 / devScale), DEPTH.farL, DEPTH.farR);
  }
}
/* ─────────────────────── v2 渲染：stick 霓虹线 ─────────────────────── */

const BODY_CONNECTIONS = POSE_CONNECTIONS.filter((c) => !isFaceConnection(c));

/** 手指（17–22）与脚跟/脚尖（29–32） */
function isExtremity(i: number): boolean {
  return (i >= 17 && i <= 22) || i >= 29;
}

/** 连线所属侧：两端同为奇数 = 左，同为偶数 = 右，跨中线（肩线、髋线）= 中 */
function connPalette(a: number, b: number): number {
  const la = a % 2 === 1, lb = b % 2 === 1;
  return la && lb ? P_LEFT : !la && !lb ? P_RIGHT : P_CENTER;
}

/**
 * 三遍描边，每遍都画完所有连线再进入下一遍，关节处不会出现一深一浅的缺口：
 * 深色底线（浅色背景上也清楚）→ 沿身体纵轴的渐变主线 → 细白芯（霓虹灯管感）。
 * 高亮段最后画，压在普通段上。
 */
function paintStick(ctx: Ctx2D, opts: DrawOptions, devScale: number, hasTorso: boolean, lw: number): void {
  const hl = opts.highlight;
  computeDepth();
  if (hasTorso) {
    const L = TG.len;
    setGradientAxis(TG.smx - TG.ux * L * 0.7, TG.smy - TG.uy * L * 0.7, TG.smx + TG.ux * L * 2.9, TG.smy + TG.uy * L * 2.9);
  } else {
    setGradientAxis(0, 0, 0, opts.height);
  }
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (opts.showFace) {
    ctx.strokeStyle = "rgba(160, 190, 235, 0.7)";
    ctx.lineWidth = lw * 0.55;
    for (const [a, b] of FACE_CONNECTIONS) {
      if (!(PF[a] > 0 && PF[b] > 0)) continue;
      ctx.globalAlpha = Math.min(PF[a], PF[b]);
      ctx.beginPath();
      ctx.moveTo(PX[a], PY[a]);
      ctx.lineTo(PX[b], PY[b]);
      ctx.stroke();
    }
  }

  // 头：不画面部连线时补一个颈线 + 椭圆头轮廓，否则火柴人没有头，不像人
  const head = hasTorso && !opts.showFace;
  if (head) computeHead();
  const drawHead = head && HG.ok;

  for (let hlPass = 0; hlPass < 2; hlPass += 1) {
    for (let pass = 0; pass < 3; pass += 1) {
      if (drawHead && hlPass === 0) {
        ctx.globalAlpha = HG.alpha;
        ctx.strokeStyle = pass === 0 ? UNDER_STROKE : pass === 1 ? gradient(ctx, P_CENTER, 0, 1) : "rgba(255, 255, 255, 0.55)";
        ctx.lineWidth = pass === 0 ? lw + 2.4 / devScale : pass === 1 ? lw : Math.max(lw * 0.28, 0.8 / devScale);
        // 颈线接到头椭圆短轴（ry 方向）靠肩一侧的端点
        let ex = -Math.sin(HG.rot), ey = Math.cos(HG.rot);
        if (ex * (TG.smx - HG.cx) + ey * (TG.smy - HG.cy) < 0) { ex = -ex; ey = -ey; }
        ctx.beginPath();
        ctx.moveTo(TG.smx, TG.smy);
        ctx.lineTo(HG.cx + ex * HG.ry * 0.85, HG.cy + ey * HG.ry * 0.85);
        ctx.moveTo(HG.cx + HG.rx * 0.8 * Math.cos(HG.rot), HG.cy + HG.rx * 0.8 * Math.sin(HG.rot));
        ctx.ellipse(HG.cx, HG.cy, HG.rx * 0.8, HG.ry * 0.85, HG.rot, 0, TAU);
        ctx.stroke();
      }
      for (const [a, b] of BODY_CONNECTIONS) {
        if (!(PF[a] > 0 && PF[b] > 0)) continue;
        const sev = segmentSeverity(hl, a, b);
        if ((sev > 0 ? 1 : 0) !== hlPass) continue;
        const base = connPalette(a, b);
        const shade = base === P_LEFT ? DEPTH.farL : base === P_RIGHT ? DEPTH.farR : 0;
        // 手指、脚掌的小连线细一点：信息次要，太粗会糊成一团
        const w = isExtremity(a) || isExtremity(b) ? lw * 0.65 : lw;
        ctx.globalAlpha = Math.min(PF[a], PF[b]);
        if (pass === 0) {
          ctx.strokeStyle = UNDER_STROKE;
          ctx.lineWidth = w + 2.4 / devScale;
        } else if (pass === 1) {
          ctx.strokeStyle = gradient(ctx, segmentPalette(base, sev), shade, 1);
          ctx.lineWidth = sev ? w * 1.2 : w;
        } else {
          ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
          ctx.lineWidth = Math.max(w * 0.28, 0.8 / devScale);
        }
        ctx.beginPath();
        ctx.moveTo(PX[a], PY[a]);
        ctx.lineTo(PX[b], PY[b]);
        ctx.stroke();
      }
    }
  }
  ctx.globalAlpha = 1;
  if (opts.showPoints !== false) drawDots(ctx, hl, Math.max(2, lw * 0.95), DEPTH.farL, DEPTH.farR);
}
/* ─────────────────────── v2 渲染：离屏层与合成 ─────────────────────── */

interface Layer {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: Ctx2D;
  /** 上次画过的设备像素区域，下次只清这一块 */
  dirty: boolean;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** 1/4 尺寸泛光画布，首次开柔光时才建 */
  glow: { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D } | null;
}

/** 每块主画布一个离屏层，按设备像素尺寸复用，尺寸变化才重建 backing store */
const LAYERS = new WeakMap<object, Layer>();

function getLayer(main: CanvasRenderingContext2D): Layer | null {
  const host = main.canvas as HTMLCanvasElement | undefined;
  if (!host || !(host.width > 0 && host.height > 0)) return null;
  const w = host.width, h = host.height;
  let layer = LAYERS.get(host);
  if (layer) {
    if (layer.canvas.width !== w || layer.canvas.height !== h) {
      layer.canvas.width = w; // 改尺寸会顺带清空
      layer.canvas.height = h;
      layer.dirty = false;
    }
    return layer;
  }
  let canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  let lctx: Ctx2D | null = null;
  if (typeof OffscreenCanvas !== "undefined") {
    const oc = new OffscreenCanvas(w, h);
    lctx = oc.getContext("2d");
    canvas = oc;
  }
  if (!lctx && typeof document !== "undefined") {
    const dc = document.createElement("canvas");
    dc.width = w;
    dc.height = h;
    lctx = dc.getContext("2d");
    canvas = dc;
  }
  if (!canvas || !lctx) return null;
  layer = { canvas, ctx: lctx, dirty: false, dx: 0, dy: 0, dw: 0, dh: 0, glow: null };
  LAYERS.set(host, layer);
  return layer;
}

const BOX = { x: 0, y: 0, w: 0, h: 0 };

/** 可见点外包框（虚拟像素）→ 经调用方 transform 换算成设备像素整数框 */
function deviceBox(m: DOMMatrix, pad: number, margin: number, cw: number, ch: number): boolean {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    if (!(PF[i] > 0)) continue;
    if (PX[i] < x0) x0 = PX[i];
    if (PX[i] > x1) x1 = PX[i];
    if (PY[i] < y0) y0 = PY[i];
    if (PY[i] > y1) y1 = PY[i];
  }
  if (!(x1 >= x0 && y1 >= y0)) return false;
  x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
  let dx0 = Infinity, dy0 = Infinity, dx1 = -Infinity, dy1 = -Infinity;
  for (let k = 0; k < 4; k += 1) {
    const x = k & 1 ? x1 : x0, y = k & 2 ? y1 : y0;
    const X = m.a * x + m.c * y + m.e, Y = m.b * x + m.d * y + m.f;
    if (X < dx0) dx0 = X;
    if (X > dx1) dx1 = X;
    if (Y < dy0) dy0 = Y;
    if (Y > dy1) dy1 = Y;
  }
  const bx0 = clamp(Math.floor(dx0 - margin), 0, cw), by0 = clamp(Math.floor(dy0 - margin), 0, ch);
  const bx1 = clamp(Math.ceil(dx1 + margin), 0, cw), by1 = clamp(Math.ceil(dy1 + margin), 0, ch);
  BOX.x = bx0; BOX.y = by0; BOX.w = bx1 - bx0; BOX.h = by1 - by0;
  return BOX.w > 0 && BOX.h > 0;
}
/**
 * 离屏层一次合成到主画布：整体 globalAlpha，重叠处没有深色接缝；
 * 外发光只在这里做一次（shadowBlur 按设备像素计，不受 transform 影响）。
 */
function composite(main: CanvasRenderingContext2D, layer: Layer, alpha: number, blur: number): void {
  const glowColor = alpha === STICK_ALPHA ? GLOW_STICK : GLOW_SKIN;
  main.save();
  main.setTransform(1, 0, 0, 1, 0, 0);
  main.globalCompositeOperation = "source-over";
  let shadowDone = false;
  if (blur > 0) {
    const g = glowLayer(layer);
    if (g) {
      // 1/4 分辨率泛光：缩小 + 模糊 + 染成发光色，再放大垫在底下。
      // 模糊像素量只有全分辨率 shadowBlur 的 1/16，软件光栅化下也便宜
      const sx = Math.floor(BOX.x / GLOW_DS), sy = Math.floor(BOX.y / GLOW_DS);
      const sw = Math.min(g.canvas.width - sx, Math.ceil(BOX.w / GLOW_DS) + 1);
      const sh = Math.min(g.canvas.height - sy, Math.ceil(BOX.h / GLOW_DS) + 1);
      const gc = g.ctx;
      gc.setTransform(1, 0, 0, 1, 0, 0);
      gc.globalCompositeOperation = "source-over";
      gc.clearRect(sx, sy, sw, sh);
      gc.filter = `blur(${(blur / GLOW_DS).toFixed(2)}px)`;
      gc.drawImage(layer.canvas, BOX.x, BOX.y, BOX.w, BOX.h, BOX.x / GLOW_DS, BOX.y / GLOW_DS, BOX.w / GLOW_DS, BOX.h / GLOW_DS);
      gc.filter = "none";
      gc.globalCompositeOperation = "source-in";
      gc.fillStyle = glowColor;
      gc.fillRect(sx, sy, sw, sh);
      gc.globalCompositeOperation = "source-over";
      main.globalAlpha = 1;
      main.drawImage(g.canvas, sx, sy, sw, sh, sx * GLOW_DS, sy * GLOW_DS, sw * GLOW_DS, sh * GLOW_DS);
    } else {
      // 不支持 ctx.filter（老 Safari）：退回合成时的一次 shadowBlur
      main.shadowColor = glowColor;
      main.shadowBlur = blur;
      main.shadowOffsetX = 0;
      main.shadowOffsetY = 0;
      shadowDone = true;
    }
  }
  main.globalAlpha = alpha;
  main.drawImage(layer.canvas, BOX.x, BOX.y, BOX.w, BOX.h, BOX.x, BOX.y, BOX.w, BOX.h);
  if (shadowDone) main.shadowColor = "transparent";
  main.restore();
}

/** 泛光层下采样倍数 */
const GLOW_DS = 4;
let filterSupported: boolean | null = null;

/** 每个离屏层配一块 1/4 尺寸的泛光画布；浏览器不支持 ctx.filter 时返回 null */
function glowLayer(layer: Layer): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx2D } | null {
  const w = Math.max(1, Math.ceil(layer.canvas.width / GLOW_DS));
  const h = Math.max(1, Math.ceil(layer.canvas.height / GLOW_DS));
  if (!layer.glow) {
    const c = layer.canvas instanceof HTMLCanvasElement ? document.createElement("canvas") : new OffscreenCanvas(w, h);
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d") as Ctx2D | null;
    if (!ctx) return null;
    layer.glow = { canvas: c, ctx };
  }
  if (filterSupported === null) {
    const ctx = layer.glow.ctx;
    ctx.filter = "blur(1px)";
    filterSupported = typeof ctx.filter === "string" && ctx.filter === "blur(1px)";
    ctx.filter = "none";
  }
  if (!filterSupported) return null;
  if (layer.glow.canvas.width !== w || layer.glow.canvas.height !== h) {
    layer.glow.canvas.width = w;
    layer.glow.canvas.height = h;
  }
  return layer.glow;
}

/* ─────────────────────── v2 渲染：耗时自适应 ─────────────────────── */

const COSTS = new Float64Array(30);
let costN = 0;
let costI = 0;
/** > 0 表示外发光被自适应关掉，还剩多少次绘制后重新尝试 */
let glowCooldown = 0;

function recordCost(ms: number): void {
  COSTS[costI] = ms;
  costI = (costI + 1) % COSTS.length;
  if (costN < COSTS.length) costN += 1;
  if (glowCooldown > 0) {
    glowCooldown -= 1;
    if (glowCooldown === 0) costN = 0; // 重新开柔光后从零统计，避免拿关柔光期间的数据判断
    return;
  }
  if (costN < COSTS.length) return;
  let sum = 0;
  for (let i = 0; i < costN; i += 1) sum += COSTS[i];
  // 最近 30 次平均 > 10ms：关外发光 300 次再试；不用滞回阈值，避免开关来回闪
  if (sum / costN > 10) {
    glowCooldown = 300;
    costN = 0;
  }
}

/** 调试用：最近一轮耗时统计（截图脚本打印） */
export function skeletonDrawStats(): { avgMs: number; samples: number; glowSuspended: boolean } {
  let sum = 0;
  for (let i = 0; i < costN; i += 1) sum += COSTS[i];
  return { avgMs: costN ? sum / costN : 0, samples: costN, glowSuspended: glowCooldown > 0 };
}
/* ─────────────────────── v2 渲染：总入口 ─────────────────────── */

function render(ctx: CanvasRenderingContext2D, lms: PoseLandmarks, opts: DrawOptions): void {
  const { width, height } = opts;
  const unit = Math.max(width, height);
  loadPoints(lms, width, height, opts.threshold ?? 0.5);
  const skin = opts.style !== "stick";
  const m = ctx.getTransform();
  // 虚拟像素 → 设备像素的线性缩放（调用方只做等比缩放 + 平移）
  const devScale = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1;
  const hasTorso = computeTorso(unit);
  const lw = opts.lineWidth ?? Math.max(2, Math.round(width / 320));
  const glowOn = opts.glow !== false && glowCooldown === 0;
  const blur = !glowOn
    ? 0
    : skin
      ? clamp(TG.len * devScale * 0.07, 6, 22)
      : clamp(lw * devScale * 2.2, 4, 14);

  const layer = getLayer(ctx);
  if (layer && layer.dirty) {
    layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
    layer.ctx.clearRect(layer.dx, layer.dy, layer.dw, layer.dh);
    layer.dirty = false;
  }
  // 躯干缺失：skin 整体不画（保持原原则）；stick 照常画能看到的连线
  if (skin && !hasTorso) return;

  if (!layer) {
    // 拿不到离屏层（极老环境）：直接画，没有整体透明合成
    ctx.save();
    if (skin) paintSkin(ctx, opts, devScale);
    else paintStick(ctx, opts, devScale, hasTorso, lw);
    ctx.restore();
    ctx.save();
    drawPulses(ctx, opts.highlight, skin ? Math.max(TG.len * 0.028, 1.8 / devScale) : Math.max(2, lw * 0.95), opts.time);
    ctx.restore();
    return;
  }

  // 外包框留量：skin 的肢体半径和头部椭圆都伸出关键点之外；stick 的头轮廓也会
  const pad = hasTorso ? (skin ? TG.len * 0.5 : Math.max(lw * 3, TG.len * 0.35)) : lw * 3;
  const cw = layer.canvas.width, ch = layer.canvas.height;
  if (!deviceBox(m, pad, blur * 1.5 + 2, cw, ch)) return;
  const lc = layer.ctx;
  lc.save();
  lc.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
  if (skin) paintSkin(lc, opts, devScale);
  else paintStick(lc, opts, devScale, hasTorso, lw);
  lc.restore();
  layer.dirty = true;
  layer.dx = BOX.x;
  layer.dy = BOX.y;
  layer.dw = BOX.w;
  layer.dh = BOX.h;

  composite(ctx, layer, skin ? SKIN_ALPHA : STICK_ALPHA, blur);
  ctx.save();
  const base = skin ? Math.max(TG.len * 0.028, 1.8 / devScale) : Math.max(2, lw * 0.95);
  drawPulses(ctx, opts.highlight, base, opts.time);
  ctx.restore();
}
