/**
 * 标准动作的**显示用**回放：平滑 + 插值，让 10–30Hz 的模板在屏幕上以刷新率连续运动。
 *
 * 只服务于画面，绝不进入评分链路：评分仍然用 decodeTemplate 的原始帧
 * （templateToNormFrames → resample 6Hz）。这里改什么都不影响分数口径。
 *
 * 两步：
 *  1. prepareDisplayTrack：解码后跑一次。每个关键点的 x/y 沿时间做**中心对称**高斯平滑
 *     （σ≈40ms）。中心对称 = 零相位，不会让骨架比示范视频慢半拍。
 *     只在连续的有效帧内平滑，不跨越「没检出人」的空帧。
 *  2. sampleTrack：任意时刻取一帧。相邻四帧做 Catmull-Rom 样条，比线性插值少「折线感」；
 *     缺邻帧退回线性；两侧有效帧相距超过 MAX_GAP_MS 就保持最近帧，不凭空造动作。
 */

import { LANDMARK_COUNT } from "./landmarks";
import type { PoseLandmarks, RoutineTemplate } from "./types";

/** 超过这个间隔不插值（与评分重采样的口径一致） */
export const MAX_GAP_MS = 600;
/** 显示平滑的时间尺度 */
const SMOOTH_SIGMA_MS = 40;

export interface DisplayTrack {
  /** 帧间隔（毫秒） */
  step: number;
  count: number;
  durationMs: number;
  /** 该帧是否有人 */
  valid: Uint8Array;
  /** 每帧 33 点 × (x, y, vis) */
  data: Float32Array;
  /** 每帧向前/向后最近的有效帧下标，-1 = 没有 */
  prevValid: Int32Array;
  nextValid: Int32Array;
}

const STRIDE = LANDMARK_COUNT * 3;

export function prepareDisplayTrack(tpl: RoutineTemplate): DisplayTrack {
  const count = tpl.frames.length;
  const fps = tpl.sampleFps > 0 ? tpl.sampleFps : 10;
  const step = 1000 / fps;
  const valid = new Uint8Array(count);
  const raw = new Float32Array(count * STRIDE);

  for (let f = 0; f < count; f += 1) {
    const lms = tpl.frames[f];
    if (!lms) continue;
    valid[f] = 1;
    const base = f * STRIDE;
    for (let i = 0; i < LANDMARK_COUNT; i += 1) {
      const p = lms[i];
      raw[base + i * 3] = p?.x ?? 0;
      raw[base + i * 3 + 1] = p?.y ?? 0;
      raw[base + i * 3 + 2] = p?.visibility ?? 0;
    }
  }

  // 高斯核：σ 换算成帧数；10Hz 时 σ=0.4 帧，30Hz 时 1.2 帧
  const sigma = SMOOTH_SIGMA_MS / step;
  const radius = Math.max(0, Math.min(6, Math.ceil(sigma * 2.5)));
  const kernel = new Float32Array(radius * 2 + 1);
  for (let k = -radius; k <= radius; k += 1) {
    kernel[k + radius] = sigma > 0.05 ? Math.exp(-(k * k) / (2 * sigma * sigma)) : k === 0 ? 1 : 0;
  }

  // 每帧所在连续有效段的首尾，平滑只在段内进行
  const runStart = new Int32Array(count);
  const runEnd = new Int32Array(count);
  for (let f = 0; f < count; f += 1) runStart[f] = valid[f] ? (f > 0 && valid[f - 1] ? runStart[f - 1] : f) : -1;
  for (let f = count - 1; f >= 0; f -= 1) runEnd[f] = valid[f] ? (f < count - 1 && valid[f + 1] ? runEnd[f + 1] : f) : -1;

  const data = new Float32Array(count * STRIDE);
  for (let f = 0; f < count; f += 1) {
    if (!valid[f]) continue;
    const base = f * STRIDE;
    // 窗口两侧对称收缩：靠近段首段尾时只用两边都够得着的半径，保证零相位、端点不被拉偏
    const r = Math.min(radius, f - runStart[f], runEnd[f] - f);
    const lo = f - r;
    const hi = f + r;
    for (let c = 0; c < STRIDE; c += 1) {
      // 可见性不平滑：它是模型对单帧的判断
      if (c % 3 === 2) {
        data[base + c] = raw[base + c];
        continue;
      }
      let sum = 0;
      let wsum = 0;
      for (let g = lo; g <= hi; g += 1) {
        const w = kernel[g - f + radius];
        sum += raw[g * STRIDE + c] * w;
        wsum += w;
      }
      data[base + c] = wsum > 0 ? sum / wsum : raw[base + c];
    }
  }

  const prevValid = new Int32Array(count);
  const nextValid = new Int32Array(count);
  let last = -1;
  for (let f = 0; f < count; f += 1) {
    if (valid[f]) last = f;
    prevValid[f] = last;
  }
  last = -1;
  for (let f = count - 1; f >= 0; f -= 1) {
    if (valid[f]) last = f;
    nextValid[f] = last;
  }

  return {
    step,
    count,
    durationMs: Math.max(0, (count - 1) * step),
    valid,
    data,
    prevValid,
    nextValid,
  };
}

/** 预分配的输出帧，避免每帧 new 33 个对象 */
export function createLandmarkBuffer(): PoseLandmarks {
  return Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
}

/**
 * 取 t 时刻的显示帧，写入 out。返回 false = 这一时刻没有可显示的人。
 */
export function sampleTrack(track: DisplayTrack, tMs: number, out: PoseLandmarks): boolean {
  const { count, step, data, valid, prevValid, nextValid } = track;
  if (count === 0) return false;

  const pos = Math.min(Math.max(tMs / step, 0), count - 1);
  const i0 = Math.floor(pos);
  const frac = pos - i0;

  // 恰好落在一个有效帧上：直接用它
  if (frac <= 1e-6 && valid[i0]) {
    copyFrame(data, i0, out);
    return true;
  }
  const a = prevValid[i0];
  const b = nextValid[Math.min(count - 1, frac > 1e-6 ? i0 + 1 : i0)];

  // 两侧都没有有效帧
  if (a < 0 && b < 0) return false;
  // 只有一侧：在 MAX_GAP 内保持，否则空
  if (a < 0 || b < 0) {
    const only = a >= 0 ? a : b;
    if (Math.abs(pos - only) * step > MAX_GAP_MS) return false;
    copyFrame(data, only, out);
    return true;
  }
  if (a === b) {
    copyFrame(data, a, out);
    return true;
  }
  if ((b - a) * step > MAX_GAP_MS) {
    // 中间是真实丢失：保持更近的一侧，但离得太远就不画
    const near = pos - a <= b - pos ? a : b;
    if (Math.abs(pos - near) * step > MAX_GAP_MS / 2) return false;
    copyFrame(data, near, out);
    return true;
  }

  // a、b 之间可能隔着空帧（gap ≤ MAX_GAP）：按真实时间算插值比例
  const r = (pos - a) / (b - a);
  // Catmull-Rom 外侧控制点：必须与 a、b 连续有效，否则用端点自身（退化为线性端）
  const p0 = a - 1 >= 0 && valid[a - 1] && b - a === 1 ? a - 1 : a;
  const p3 = b + 1 < count && valid[b + 1] && b - a === 1 ? b + 1 : b;
  const r2 = r * r;
  const r3 = r2 * r;
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const o = out[i];
    const c = i * 3;
    o.x = catmull(data[p0 * STRIDE + c], data[a * STRIDE + c], data[b * STRIDE + c], data[p3 * STRIDE + c], r, r2, r3);
    o.y = catmull(data[p0 * STRIDE + c + 1], data[a * STRIDE + c + 1], data[b * STRIDE + c + 1], data[p3 * STRIDE + c + 1], r, r2, r3);
    o.z = 0;
    o.visibility = Math.min(data[a * STRIDE + c + 2], data[b * STRIDE + c + 2]);
  }
  return true;
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number, t2: number, t3: number): number {
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function copyFrame(data: Float32Array, f: number, out: PoseLandmarks): void {
  const base = f * STRIDE;
  for (let i = 0; i < LANDMARK_COUNT; i += 1) {
    const o = out[i];
    o.x = data[base + i * 3];
    o.y = data[base + i * 3 + 1];
    o.z = 0;
    o.visibility = data[base + i * 3 + 2];
  }
}
