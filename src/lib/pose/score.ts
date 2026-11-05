/**
 * 健美操评分引擎。
 *
 * 五个维度，全部由实测数值算出，没有任何随机数或兜底美化：
 *   姿态准确度  ← DTW 对齐后的平均关节角偏差
 *   动作幅度    ← 学生各关节活动范围与模板的比值
 *   左右协调性  ← 比模板**额外多出**的左右不对称
 *   动作完整度  ← DTW 路径覆盖到的模板帧比例 × 有效帧比例
 *   节奏一致性  ← DTW 路径偏离时间对角线的程度
 *
 * 明确不做：把分数夹到某个好看区间（原 AIPE 系统夹到 70–85，那是伪造）。
 * 有效帧不足时直接返回 scored:false，而不是硬给一个数字。
 */

import { JOINT_DEFS, JOINT_WEIGHT_SUM } from "./angles";
import { dtw, jointDeviationStats, type WarpPair } from "./dtw";
import { isUsableFrame } from "./features";
import { SCORING_CONFIG, DIMENSION_KEYS } from "./scoring-config";
import type {
  DimensionScores,
  FeedbackItem,
  FrameFeatures,
  JointDeviation,
  JointName,
  RoutineSegment,
  ScoreResult,
  SegmentScore,
} from "./types";
import { buildFeedback } from "./feedback";

export interface ScoreInput {
  /** 模板特征序列（已重采样到评分频率） */
  template: readonly FrameFeatures[];
  /** 学生特征序列（同一频率） */
  student: readonly FrameFeatures[];
  templateDurationMs: number;
  studentDurationMs: number;
  segments: readonly RoutineSegment[];
}

/**
 * 主入口。
 *
 * 计算量：3 分钟套路在 6Hz 下约 1080 帧，带宽内约 30 万格，几十毫秒。
 * 调用方应在「评分中」状态渲染之后再调用，避免主线程白屏。
 */
export function scoreSession(input: ScoreInput): ScoreResult {
  const { template, student, templateDurationMs, studentDurationMs, segments } = input;

  if (template.length === 0 || student.length === 0) {
    return {
      scored: false,
      reason: "没有采集到可用的动作数据",
      validFrameRatio: 0,
      jointDeviations: [],
    };
  }

  const usableCount = student.reduce((n, f) => n + (isUsableFrame(f) ? 1 : 0), 0);
  const validFrameRatio = usableCount / student.length;

  const aligned = dtw(template, student);
  if (!aligned) {
    return {
      scored: false,
      reason: "动作序列无法对齐（长度超出可处理范围）",
      validFrameRatio,
      jointDeviations: [],
    };
  }

  const jointStats = jointDeviationStats(template, student, aligned.path);
  const jointDeviations: JointDeviation[] = [...jointStats.entries()].map(([joint, v]) => ({
    joint,
    meanAbs: round(v.meanAbs, 2),
    meanSigned: round(v.meanSigned, 2),
    samples: v.samples,
  }));

  if (validFrameRatio < SCORING_CONFIG.minValidFrameRatio) {
    return {
      scored: false,
      reason: `有效识别帧仅 ${Math.round(validFrameRatio * 100)}%，低于 ${Math.round(
        SCORING_CONFIG.minValidFrameRatio * 100
      )}% 的最低要求，本次不评分。请确保全身入镜、光线充足后重试。`,
      validFrameRatio,
      jointDeviations,
    };
  }

  const posture = scorePosture(jointStats);
  const amplitude = scoreAmplitude(template, student);
  const symmetry = scoreSymmetry(template, student, aligned.path);
  const completeness = scoreCompleteness(aligned.coverage, validFrameRatio);
  const rhythm = scoreRhythm(aligned.meanDrift);

  const dimensions: DimensionScores = {
    posture,
    amplitude,
    symmetry,
    completeness,
    rhythm,
  };

  let total = 0;
  for (const key of DIMENSION_KEYS) {
    total += dimensions[key] * SCORING_CONFIG.weights[key];
  }
  const totalScore = round(clamp(total, 0, 100), 1);

  const durationRatio =
    templateDurationMs > 0 ? studentDurationMs / templateDurationMs : 1;

  const segmentScores = scoreSegments(template, student, aligned.path, segments);

  const feedback: FeedbackItem[] = buildFeedback({
    dimensions,
    totalScore,
    jointDeviations,
    durationRatio,
    coverage: aligned.coverage,
    validFrameRatio,
    segmentScores,
  });

  return {
    scored: true,
    totalScore,
    dimensions,
    segments: segmentScores,
    feedback,
    jointDeviations,
    validFrameRatio,
    coverage: aligned.coverage,
    durationRatio,
    confidence: validFrameRatio < 0.6 ? "low" : "normal",
  };
}

/* ─────────────────────────── 各维度 ─────────────────────────── */

function scorePosture(
  stats: Map<JointName, { meanAbs: number; meanSigned: number; samples: number }>
): number {
  let weighted = 0;
  let weightSum = 0;
  for (const def of JOINT_DEFS) {
    const s = stats.get(def.joint);
    if (!s) continue;
    weighted += s.meanAbs * def.weight;
    weightSum += def.weight;
  }
  // 一个关节都没测到：这一维没有信息，给 0 而不是给中间分
  if (weightSum <= 0) return 0;
  const meanAbs = weighted / weightSum;
  return round(clamp(100 - meanAbs * SCORING_CONFIG.anglePenalty, 0, 100), 2);
}

function scoreAmplitude(
  template: readonly FrameFeatures[],
  student: readonly FrameFeatures[]
): number {
  let sum = 0;
  let n = 0;

  for (const def of JOINT_DEFS) {
    const tRom = rangeOfMotion(template, def.joint);
    if (tRom === null || tRom < SCORING_CONFIG.minTemplateRomDeg) continue;
    const sRom = rangeOfMotion(student, def.joint);
    if (sRom === null) continue;
    // 超过标准不额外加分：动作幅度大不等于做得好
    sum += Math.min(1, sRom / tRom);
    n += 1;
  }

  if (n === 0) {
    // 模板本身几乎没有关节活动（录制失败），这一维无从判断
    return 0;
  }
  return round(clamp((sum / n) * 100, 0, 100), 2);
}

function scoreSymmetry(
  template: readonly FrameFeatures[],
  student: readonly FrameFeatures[],
  path: readonly WarpPair[]
): number {
  const parts = ["elbow", "shoulder", "hip", "knee"] as const;
  const excess: number[] = [];

  for (const part of parts) {
    let sum = 0;
    let n = 0;
    for (const [pi, pj] of path) {
      const ts = template[pi]?.asym[part];
      const ss = student[pj]?.asym[part];
      if (ts === undefined || ss === undefined) continue;
      // 只惩罚「比标准更不对称」的部分：
      // 模板本身就不对称的动作（比如单臂动作）不该扣学生的分
      sum += Math.max(0, ss - ts);
      n += 1;
    }
    if (n > 0) excess.push(sum / n);
  }

  if (excess.length === 0) return 0;
  const mean = excess.reduce((a, b) => a + b, 0) / excess.length;
  return round(clamp(100 - mean * SCORING_CONFIG.symmetryPenalty, 0, 100), 2);
}

function scoreCompleteness(coverage: number, validFrameRatio: number): number {
  // 有效帧太少时，即使路径覆盖高也不可信，按比例打折
  const quality = Math.min(1, validFrameRatio / 0.8);
  return round(clamp(coverage * quality * 100, 0, 100), 2);
}

function scoreRhythm(meanDrift: number): number {
  return round(clamp(100 - meanDrift * SCORING_CONFIG.rhythmPenalty, 0, 100), 2);
}

function scoreSegments(
  template: readonly FrameFeatures[],
  student: readonly FrameFeatures[],
  path: readonly WarpPair[],
  segments: readonly RoutineSegment[]
): SegmentScore[] {
  if (segments.length === 0) return [];

  // 先按模板帧时间把路径分桶，再逐段算平均偏差
  const buckets = segments.map(() => [] as WarpPair[]);
  for (const pair of path) {
    const t = template[pair[0]]?.t ?? 0;
    for (let i = 0; i < segments.length; i += 1) {
      if (t >= segments[i].startMs && t < segments[i].endMs) {
        buckets[i].push(pair);
        break;
      }
    }
  }

  return segments.map((seg, i) => {
    const pairs = buckets[i];
    let distSum = 0;
    let distN = 0;
    const jointAcc = new Map<JointName, { abs: number; n: number }>();

    for (const [pi, pj] of pairs) {
      const a = template[pi];
      const b = student[pj];
      if (!a || !b) continue;

      let sum = 0;
      let wSum = 0;
      for (const def of JOINT_DEFS) {
        const va = a.angles[def.joint];
        const vb = b.angles[def.joint];
        if (va === undefined || vb === undefined) continue;
        const d = Math.abs(vb - va);
        sum += d * def.weight;
        wSum += def.weight;
        const cur = jointAcc.get(def.joint) ?? { abs: 0, n: 0 };
        cur.abs += d;
        cur.n += 1;
        jointAcc.set(def.joint, cur);
      }
      if (wSum <= 0) continue;
      distSum += sum / wSum / 180;
      distN += 1;
    }

    if (distN === 0) {
      return {
        name: seg.name,
        startMs: seg.startMs,
        endMs: seg.endMs,
        score: 0,
        worstJoint: null,
        worstJointDeviation: 0,
      };
    }

    const meanDeg = (distSum / distN) * 180;
    let worstJoint: JointName | null = null;
    let worst = -1;
    for (const [joint, v] of jointAcc) {
      if (v.n === 0) continue;
      const m = v.abs / v.n;
      if (m > worst) {
        worst = m;
        worstJoint = joint;
      }
    }

    return {
      name: seg.name,
      startMs: seg.startMs,
      endMs: seg.endMs,
      score: round(clamp(100 - meanDeg * SCORING_CONFIG.anglePenalty, 0, 100), 2),
      worstJoint,
      worstJointDeviation: worst > 0 ? round(worst, 1) : 0,
    };
  });
}

/* ─────────────────────────── 工具 ─────────────────────────── */

/** 某关节的活动范围：p90 − p10，抗单帧抖动 */
function rangeOfMotion(frames: readonly FrameFeatures[], joint: JointName): number | null {
  const vals: number[] = [];
  for (const f of frames) {
    if (!isUsableFrame(f)) continue;
    const v = f.angles[joint];
    if (v !== undefined) vals.push(v);
  }
  if (vals.length < 5) return null;
  vals.sort((a, b) => a - b);
  return percentileSorted(vals, 0.9) - percentileSorted(vals, 0.1);
}

function percentileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function round(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** 权重和自检：配置写错时立刻暴露，而不是算出一个奇怪的总分 */
export function weightsSumTo1(): boolean {
  const s = DIMENSION_KEYS.reduce((a, k) => a + SCORING_CONFIG.weights[k], 0);
  return Math.abs(s - 1) < 1e-9;
}

export { JOINT_WEIGHT_SUM };
