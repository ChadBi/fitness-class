/**
 * 关键点归一化与平滑。
 *
 * 解决两个实际问题：
 *  1. **宽高比畸变**：MediaPipe 的 x 除以画面宽、y 除以画面高，两个轴的单位不同。
 *     直接拿归一化坐标算角度，在 4:3 画面下误差可达 10–30°。
 *     把 x 乘上 (W/H) 后，两个轴都以画面高度为单位，角度才是真实几何角。
 *  2. **尺度与位置差异**：以髋中点为原点、躯干长度为 1 做归一化，
 *     这样近站、远站、站左、站右算出来的角度一致，评分不会因站位偏移而变。
 */

import { LM, LANDMARK_COUNT } from "./landmarks";
import type { Landmark } from "./types";

/** 归一化后的点：x/y 以「躯干长度」为单位，原点在髋中点 */
export interface Point2 {
  x: number;
  y: number;
  /** 可见性 0–1 */
  v: number;
}

export type NormLandmarks = Point2[];

/** 平滑时间常数（毫秒）。越大越平滑、越滞后 */
const SMOOTH_TAU_MS = 60;

/**
 * 把 MediaPipe 原始归一化坐标转成「各向同性 + 尺度无关」的坐标。
 *
 * @param lms 33 个原始关键点
 * @param aspect 画面宽高比 = videoWidth / videoHeight
 * @returns 归一化结果；关键点缺失或躯干退化时返回 null
 */
export function normalizeLandmarks(
  lms: readonly Landmark[] | null | undefined,
  aspect: number
): NormLandmarks | null {
  if (!lms || lms.length < LANDMARK_COUNT) return null;

  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;

  const ls = lms[LM.LEFT_SHOULDER];
  const rs = lms[LM.RIGHT_SHOULDER];
  const lh = lms[LM.LEFT_HIP];
  const rh = lms[LM.RIGHT_HIP];
  if (!ls || !rs || !lh || !rh) return null;

  // 髋中点作为原点，肩中点用于量躯干长度
  const hipX = ((lh.x + rh.x) / 2) * safeAspect;
  const hipY = (lh.y + rh.y) / 2;
  const shX = ((ls.x + rs.x) / 2) * safeAspect;
  const shY = (ls.y + rs.y) / 2;

  const torso = Math.hypot(shX - hipX, shY - hipY);
  // 躯干长度过小说明检测退化（只拍到脸、或者误检），这一帧不可用
  if (!(torso > 1e-3)) return null;

  const out: NormLandmarks = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const p = lms[i];
    if (!p) {
      out[i] = { x: 0, y: 0, v: 0 };
      continue;
    }
    out[i] = {
      x: (p.x * safeAspect - hipX) / torso,
      y: (p.y - hipY) / torso,
      v: Number.isFinite(p.visibility) ? p.visibility : 0,
    };
  }
  return out;
}

/**
 * 时间感知的指数平滑。
 *
 * alpha 随帧间隔自适应：设备 8fps 和 25fps 下平滑强度一致，
 * 不会出现「高帧率设备反而更抖」的怪现象。
 */
export class LandmarkSmoother {
  private prev: NormLandmarks | null = null;
  private prevT = 0;

  constructor(private readonly tauMs: number = SMOOTH_TAU_MS) {}

  /** @param t 该帧时间戳（毫秒），必须递增 */
  push(cur: NormLandmarks | null, t: number): NormLandmarks | null {
    if (!cur) {
      // 丢帧后重新起平滑，避免用很久以前的位置拖拽当前帧
      this.prev = null;
      return null;
    }
    if (!this.prev) {
      this.prev = cur.map((p) => ({ ...p }));
      this.prevT = t;
      return this.prev;
    }

    const dt = Math.max(0, t - this.prevT);
    // 1 - e^(-dt/tau)：dt 越大越信任新值
    const alpha = this.tauMs <= 0 ? 1 : 1 - Math.exp(-dt / this.tauMs);
    const a = Math.min(1, Math.max(0.05, alpha));

    const out: NormLandmarks = new Array(cur.length);
    for (let i = 0; i < cur.length; i += 1) {
      const p = this.prev[i];
      const c = cur[i];
      // 可见性不参与平滑：它是模型对当前帧的判断，历史值没有意义
      out[i] = {
        x: p.x + (c.x - p.x) * a,
        y: p.y + (c.y - p.y) * a,
        v: c.v,
      };
    }
    this.prev = out;
    this.prevT = t;
    return out;
  }

  reset(): void {
    this.prev = null;
    this.prevT = 0;
  }
}

/** 取两个关键点的中点 */
export function midpoint(a: Point2, b: Point2): Point2 {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) };
}
