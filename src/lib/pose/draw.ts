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

import { FACE_CONNECTIONS, LANDMARK_COUNT, LM, POSE_CONNECTIONS } from "./landmarks";
import type { PoseLandmarks } from "./types";

/**
 * 骨架画法。
 *
 * - `stick`：传统火柴人（线 + 关节圆点）。信息最准，但观感偏「X 光片」，
 *   给学生看容易觉得吓人。
 * - `skin`：把四肢画成有粗细的胶囊、躯干画成实心块、头画成椭圆，
 *   整体像一个人形剪影。角度信息一样来自同一批关键点，只是画得柔和。
 */
export type SkeletonStyle = "stick" | "skin";

export interface DrawOptions {
  /** 画布 CSS 像素尺寸 */
  width: number;
  height: number;
  /** 可见性阈值，低于此值的点与连线不画 */
  threshold?: number;
  /** 线宽，默认按画布宽度自适应 */
  lineWidth?: number;
  /** 是否画面部连线（噪声较多，默认关） */
  showFace?: boolean;
  /** 是否画关节点，默认开 */
  showPoints?: boolean;
  /** 画法，默认 stick */
  style?: SkeletonStyle;
}

/** 与深色/浅色主题都能在视频画面上看清的配色 */
const COLOR_BONE = "#4C8DFF";
const COLOR_BONE_FACE = "rgba(148, 163, 184, 0.55)";
const COLOR_JOINT = "#3DD6C4";
const COLOR_SHADOW = "rgba(7, 11, 20, 0.85)";

/** 蒙皮配色：半透明蓝，能透出后面的画面，不至于糊住人 */
const SKIN_FILL = "rgba(91, 141, 239, 0.66)";
const SKIN_SHADOW = "rgba(6, 12, 24, 0.42)";

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  lms: PoseLandmarks | null | undefined,
  opts: DrawOptions
): void {
  const { width, height } = opts;
  if (width <= 0 || height <= 0) return;

  if (!lms || lms.length < LANDMARK_COUNT) return;

  if (opts.style === "skin") {
    drawBodySkin(ctx, lms, opts);
    return;
  }

  const threshold = opts.threshold ?? 0.5;
  const lineWidth = opts.lineWidth ?? Math.max(2, Math.round(width / 320));

  const visible = (i: number): boolean => {
    const p = lms[i];
    return !!p && p.visibility >= threshold;
  };
  const px = (i: number): number => lms[i].x * width;
  const py = (i: number): number => lms[i].y * height;

  // 深色描边垫底：视频背景可能是白墙也可能是深色地板
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawConnections = (
    connections: readonly (readonly [number, number])[],
    color: string,
    widthScale: number
  ) => {
    for (const [a, b] of connections) {
      if (!visible(a) || !visible(b)) continue;
      ctx.beginPath();
      ctx.moveTo(px(a), py(a));
      ctx.lineTo(px(b), py(b));
      // 先画暗色粗线，再画亮色细线，任何背景上都清晰
      ctx.strokeStyle = COLOR_SHADOW;
      ctx.lineWidth = lineWidth * widthScale + 2;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth * widthScale;
      ctx.stroke();
    }
  };

  if (opts.showFace) {
    drawConnections(FACE_CONNECTIONS, COLOR_BONE_FACE, 0.6);
  }

  const bodyConnections = opts.showFace
    ? POSE_CONNECTIONS
    : POSE_CONNECTIONS.filter((c) => !isFaceConnection(c));
  drawConnections(bodyConnections, COLOR_BONE, 1);

  if (opts.showPoints !== false) {
    const r = Math.max(2.5, lineWidth * 1.1);
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      if (!visible(i)) continue;
      // 面部点太密，画出来是一团，除非显式要求
      if (!opts.showFace && isFaceLandmark(i)) continue;

      ctx.beginPath();
      ctx.arc(px(i), py(i), r + 1, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_SHADOW;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px(i), py(i), r, 0, Math.PI * 2);
      ctx.fillStyle = COLOR_JOINT;
      ctx.fill();
    }
  }

  ctx.restore();
}

export function clearCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
}

/* ─────────────────────── 蒙皮人形 ─────────────────────── */

/**
 * 把 33 个关键点画成一个人形剪影。
 *
 * 做法很朴素，但足够像人：
 *  - 四肢用**带圆头的粗线**画，粗细按躯干长度等比缩放，看起来像有肉的胳膊腿；
 *  - 躯干是一个四边形，再用同色圆角描边加粗，角就不尖了；
 *  - 头用椭圆，半径取两耳距离（耳朵不可见时退回肩宽）。
 *
 * 先画一遍放大的深色做投影，再画正常尺寸的蓝色，任何背景上都不会糊成一团。
 * 躯干四点缺任何一个就直接不画——缺一半的躯干画出来是怪物，不如不画。
 */
function drawBodySkin(
  ctx: CanvasRenderingContext2D,
  lms: PoseLandmarks,
  opts: DrawOptions
): void {
  const { width, height } = opts;
  const threshold = opts.threshold ?? 0.5;

  const visible = (i: number): boolean => {
    const p = lms[i];
    return !!p && p.visibility >= threshold;
  };
  const pt = (i: number) => ({ x: lms[i].x * width, y: lms[i].y * height });

  const CORE = [LM.LEFT_SHOULDER, LM.RIGHT_SHOULDER, LM.LEFT_HIP, LM.RIGHT_HIP];
  if (!CORE.every(visible)) return;

  const ls = pt(LM.LEFT_SHOULDER);
  const rs = pt(LM.RIGHT_SHOULDER);
  const lh = pt(LM.LEFT_HIP);
  const rh = pt(LM.RIGHT_HIP);
  const sMid = { x: (ls.x + rs.x) / 2, y: (ls.y + rs.y) / 2 };
  const hMid = { x: (lh.x + rh.x) / 2, y: (lh.y + rh.y) / 2 };

  // 尺度阈值必须跟画布大小挂钩，不能写死像素值：
  // 画在 1280×720 视频上是 200 多像素，画在 1 单位坐标系里只有 0.2，
  // 写死 `> 4` 会让小尺寸画布直接画不出东西。
  const unit = Math.max(width, height);
  const torso = Math.hypot(sMid.x - hMid.x, sMid.y - hMid.y);
  if (!(torso > unit * 0.01)) return;

  const shoulderW = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  // 粗细比例参照真人：小腿围约是大腿的 0.8 倍、前臂约是上臂的 0.8 倍。
  // 之前用 0.72 / 0.76，画出来小腿像根棍子，远看不像人
  const W = {
    neck: torso * 0.18,
    upperArm: torso * 0.17,
    foreArm: torso * 0.142,
    thigh: torso * 0.23,
    shin: torso * 0.19,
  };

  // 头：优先用两耳，耳朵常被头发挡，退回鼻子 + 肩宽推算
  let headC: { x: number; y: number } | null = null;
  let headR = 0;
  let headAngle = 0;
  if (visible(LM.LEFT_EAR) && visible(LM.RIGHT_EAR)) {
    const le = pt(LM.LEFT_EAR);
    const re = pt(LM.RIGHT_EAR);
    headC = { x: (le.x + re.x) / 2, y: (le.y + re.y) / 2 };
    headR = Math.max(unit * 0.012, Math.hypot(le.x - re.x, le.y - re.y) * 0.75);
    headAngle = Math.atan2(re.y - le.y, re.x - le.x);
  } else if (visible(LM.NOSE)) {
    headR = Math.max(unit * 0.012, shoulderW * 0.3);
    const n = pt(LM.NOSE);
    headC = { x: n.x, y: n.y - headR * 0.5 };
  }

  /** 一遍完整的绘制；scale > 1 时画的是深色投影 */
  const paint = (scale: number, color: string) => {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    // 一条肢体链：遇到不可见的点就停，绝不连到错误位置
    const chain = (idxs: number[], widths: number[]) => {
      const ps: { x: number; y: number }[] = [];
      for (const i of idxs) {
        if (!visible(i)) break;
        ps.push(pt(i));
      }
      for (let k = 0; k < ps.length - 1; k += 1) {
        ctx.beginPath();
        ctx.moveTo(ps[k].x, ps[k].y);
        ctx.lineTo(ps[k + 1].x, ps[k + 1].y);
        ctx.lineWidth = widths[Math.min(k, widths.length - 1)] * scale;
        ctx.stroke();
      }
    };

    chain([LM.LEFT_HIP, LM.LEFT_KNEE, LM.LEFT_ANKLE], [W.thigh, W.shin]);
    chain([LM.RIGHT_HIP, LM.RIGHT_KNEE, LM.RIGHT_ANKLE], [W.thigh, W.shin]);

    // 躯干：四边形填充 + 同色粗描边把尖角磨圆
    ctx.beginPath();
    ctx.moveTo(ls.x, ls.y);
    ctx.lineTo(rs.x, rs.y);
    ctx.lineTo(rh.x, rh.y);
    ctx.lineTo(lh.x, lh.y);
    ctx.closePath();
    ctx.lineWidth = torso * 0.13 * scale;
    ctx.stroke();
    ctx.fill();

    chain([LM.LEFT_SHOULDER, LM.LEFT_ELBOW, LM.LEFT_WRIST], [W.upperArm, W.foreArm]);
    chain([LM.RIGHT_SHOULDER, LM.RIGHT_ELBOW, LM.RIGHT_WRIST], [W.upperArm, W.foreArm]);

    // 肩、髋各补一个圆帽，否则四肢和躯干的交界处会露出缺口，
    // 抬手时尤其明显，看着像胳膊掉下来了
    const cap = (p: { x: number; y: number }, r: number) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * scale, 0, Math.PI * 2);
      ctx.fill();
    };
    cap(ls, W.upperArm * 0.5);
    cap(rs, W.upperArm * 0.5);
    cap(lh, W.thigh * 0.5);
    cap(rh, W.thigh * 0.5);

    if (headC) {
      ctx.beginPath();
      ctx.moveTo(sMid.x, sMid.y);
      ctx.lineTo(headC.x, headC.y);
      ctx.lineWidth = W.neck * scale;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(
        headC.x,
        headC.y,
        headR * 0.88 * (0.9 + scale * 0.1),
        headR * (0.9 + scale * 0.1),
        headAngle,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  };

  ctx.save();
  paint(1.22, SKIN_SHADOW);
  paint(1, SKIN_FILL);
  ctx.restore();
}

function isFaceLandmark(i: number): boolean {
  return i <= 10;
}

function isFaceConnection(c: readonly [number, number]): boolean {
  return isFaceLandmark(c[0]) && isFaceLandmark(c[1]);
}
