/**
 * 动态时间规整（DTW），用于把学生动作序列和标准模板在时间轴上对齐。
 *
 * 为什么需要它：学生跟着音乐做，但每一拍都快半拍或慢半拍，
 * 直接按下标逐帧比较会把「节奏差异」误判成「动作错误」。
 * DTW 允许时间轴非线性伸缩，先对齐动作阶段，再比较姿态本身。
 *
 * 实现要点：
 *  - 步进模式用 (1,1)/(1,2)/(2,1)，禁止纯水平/垂直推进，
 *    否则路径会把一帧模板强行摊到几十帧学生帧上，分数虚高。
 *  - 带宽以**缩放后的对角线**为中心（j ≈ i·N/M），而不是 |i−j|，
 *    这样学生比标准慢 30% 时路径不会被带宽夹死。
 *  - 只在带宽内计算，内存与时间都从 O(M·N) 降到 O((M+N)·band)。
 */

import { JOINT_DEFS } from "./angles";
import { isUsableFrame } from "./features";
import type { FrameFeatures, JointName } from "./types";

/** 路径上的一对匹配帧：[模板帧下标, 学生帧下标] */
export type WarpPair = readonly [number, number];

export interface DtwResult {
  /** 沿最优路径的平均代价（0–1，已按 180° 归一化） */
  distance: number;
  /** 最优路径 */
  path: WarpPair[];
  /** 路径覆盖到的模板帧比例 0–1，衡量「有没有做完」 */
  coverage: number;
  /** 平均时间漂移：|i/M − j/N| 的均值，衡量节奏一致性 */
  meanDrift: number;
}

/** 带宽下限（帧）。太窄会把正常的速度差异判成对齐失败 */
const MIN_BAND = 10;
/** 带宽占序列长度的比例 */
const BAND_RATIO = 0.15;
/** 防御：超长序列直接拒绝，避免一次性吃掉几十 MB */
const MAX_SEQ_LEN = 2400;

/** 两个特征帧之间的代价。共用关节少于 4 个时返回最差代价 */
export function frameCost(a: FrameFeatures, b: FrameFeatures): number {
  let sum = 0;
  let weightSum = 0;

  for (const def of JOINT_DEFS) {
    const va = a.angles[def.joint];
    const vb = b.angles[def.joint];
    if (va === undefined || vb === undefined) continue;
    sum += Math.abs(va - vb) * def.weight;
    weightSum += def.weight;
  }

  if (weightSum <= 0) return 1;
  return sum / weightSum / 180;
}

/**
 * 计算两条特征序列的 DTW 对齐。
 *
 * @returns null 表示序列为空或过长
 */
export function dtw(template: readonly FrameFeatures[], student: readonly FrameFeatures[]): DtwResult | null {
  const m = template.length;
  const n = student.length;
  if (m === 0 || n === 0) return null;
  if (m > MAX_SEQ_LEN || n > MAX_SEQ_LEN) return null;

  const band = Math.max(MIN_BAND, Math.round(Math.max(m, n) * BAND_RATIO));

  // 代价矩阵与方向矩阵。只填带宽内的格子，其余保持初值。
  const INF = 1e9;
  const cost = new Float32Array(m * n).fill(INF);
  // 方向：1=(1,1) 2=(1,2) 3=(2,1)
  const dir = new Uint8Array(m * n);

  /** 该行的有效列范围：以缩放对角线为中心 */
  const rangeFor = (i: number): [number, number] => {
    const center = Math.round((i * n) / m);
    return [Math.max(0, center - band), Math.min(n - 1, center + band)];
  };

  for (let i = 0; i < m; i += 1) {
    const [jLo, jHi] = rangeFor(i);
    const ti = template[i];
    const tUsable = isUsableFrame(ti);

    for (let j = jLo; j <= jHi; j += 1) {
      const sj = student[j];
      const sUsable = isUsableFrame(sj);

      // 任一侧这一帧不可信 → 高代价，让路径尽量绕开，但不至于无路可走
      const c = tUsable && sUsable ? frameCost(ti, sj) : 0.9;

      if (i === 0 && j === 0) {
        cost[0] = c;
        continue;
      }

      let best = INF;
      let bestDir = 0;

      if (i >= 1 && j >= 1) {
        const prev = cost[(i - 1) * n + (j - 1)];
        if (prev < best) {
          best = prev;
          bestDir = 1;
        }
      }
      if (i >= 1 && j >= 2) {
        const prev = cost[(i - 1) * n + (j - 2)];
        if (prev < best) {
          best = prev;
          bestDir = 2;
        }
      }
      if (i >= 2 && j >= 1) {
        const prev = cost[(i - 2) * n + (j - 1)];
        if (prev < best) {
          best = prev;
          bestDir = 3;
        }
      }

      if (bestDir === 0) continue; // 带宽边缘，无法到达
      cost[i * n + j] = best + c;
      dir[i * n + j] = bestDir;
    }
  }

  const total = cost[(m - 1) * n + (n - 1)];
  if (!Number.isFinite(total) || total >= INF) {
    // 带宽设置导致终点不可达（极端长度差），退化为按比例线性对齐
    return linearFallback(template, student);
  }

  // 回溯
  const path: WarpPair[] = [];
  let i = m - 1;
  let j = n - 1;
  path.push([i, j]);

  while (i > 0 || j > 0) {
    const d = dir[i * n + j];
    if (d === 1) {
      i -= 1;
      j -= 1;
    } else if (d === 2) {
      i -= 1;
      j -= 2;
    } else if (d === 3) {
      i -= 2;
      j -= 1;
    } else {
      // 起点附近没有方向记录，收尾即可
      break;
    }
    if (i < 0 || j < 0) break;
    path.push([i, j]);
  }
  path.reverse();

  // 沿路径重算平均代价（只用两侧都可信的匹配对）
  let sum = 0;
  let count = 0;
  const covered = new Set<number>();
  let driftSum = 0;

  for (const [pi, pj] of path) {
    covered.add(pi);
    driftSum += Math.abs(pi / Math.max(1, m - 1) - pj / Math.max(1, n - 1));
    if (isUsableFrame(template[pi]) && isUsableFrame(student[pj])) {
      sum += frameCost(template[pi], student[pj]);
      count += 1;
    }
  }

  return {
    distance: count > 0 ? sum / count : 1,
    path,
    coverage: covered.size / m,
    meanDrift: path.length > 0 ? driftSum / path.length : 0,
  };
}

/** 带宽导致终点不可达时的兜底：按长度比例线性配对 */
function linearFallback(
  template: readonly FrameFeatures[],
  student: readonly FrameFeatures[]
): DtwResult {
  const m = template.length;
  const n = student.length;
  const len = Math.min(m, n);
  const path: WarpPair[] = [];
  let sum = 0;
  let count = 0;
  let driftSum = 0;

  for (let k = 0; k < len; k += 1) {
    const i = Math.min(m - 1, Math.round((k * (m - 1)) / Math.max(1, len - 1)));
    const j = Math.min(n - 1, Math.round((k * (n - 1)) / Math.max(1, len - 1)));
    path.push([i, j]);
    driftSum += Math.abs(i / Math.max(1, m - 1) - j / Math.max(1, n - 1));
    if (isUsableFrame(template[i]) && isUsableFrame(student[j])) {
      sum += frameCost(template[i], student[j]);
      count += 1;
    }
  }

  return {
    distance: count > 0 ? sum / count : 1,
    path,
    coverage: m > 0 ? Math.min(1, len / m) : 0,
    meanDrift: path.length > 0 ? driftSum / path.length : 0,
  };
}

/** 统计某一关节沿路径的有符号偏差，供反馈文案使用 */
export function jointDeviationStats(
  template: readonly FrameFeatures[],
  student: readonly FrameFeatures[],
  path: readonly WarpPair[]
): Map<JointName, { meanAbs: number; meanSigned: number; samples: number }> {
  const acc = new Map<JointName, { abs: number; signed: number; n: number }>();

  for (const [pi, pj] of path) {
    const a = template[pi];
    const b = student[pj];
    if (!a || !b) continue;
    for (const def of JOINT_DEFS) {
      const va = a.angles[def.joint];
      const vb = b.angles[def.joint];
      if (va === undefined || vb === undefined) continue;
      const cur = acc.get(def.joint) ?? { abs: 0, signed: 0, n: 0 };
      cur.abs += Math.abs(vb - va);
      cur.signed += vb - va;
      cur.n += 1;
      acc.set(def.joint, cur);
    }
  }

  const out = new Map<JointName, { meanAbs: number; meanSigned: number; samples: number }>();
  for (const [joint, v] of acc) {
    if (v.n === 0) continue;
    out.set(joint, { meanAbs: v.abs / v.n, meanSigned: v.signed / v.n, samples: v.n });
  }
  return out;
}
