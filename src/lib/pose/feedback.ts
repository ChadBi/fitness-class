/**
 * 实时/总结反馈的规则引擎。
 *
 * 铁律：每一条反馈都必须由某个实测数值触发，且把数值一起展示出来。
 * 没有达到触发条件的项不会出现，更不会出现「随便挑一句鼓励语」。
 * 这样教师看到「左膝平均差 24°」时能自己核对，而不是只能信一个形容词。
 */

import { JOINT_MAP } from "./angles";
import { SCORING_CONFIG, DIMENSION_LABELS } from "./scoring-config";
import type {
  DimensionScores,
  FeedbackItem,
  JointDeviation,
  SegmentScore,
} from "./types";

export interface FeedbackInput {
  dimensions: DimensionScores;
  totalScore: number;
  jointDeviations: readonly JointDeviation[];
  /** 学生用时 / 模板时长 */
  durationRatio: number;
  /** DTW 覆盖到的模板帧比例 */
  coverage: number;
  validFrameRatio: number;
  segmentScores: readonly SegmentScore[];
}

/** 触发「某关节偏差明显」的角度阈值（度） */
const JOINT_DEV_THRESHOLD = 15;
/** 触发「左右不对称」的额外不对称阈值（度） */
const ASYM_THRESHOLD = 12;
/** 触发「幅度不足」的比值阈值 */
const AMPLITUDE_THRESHOLD = 0.7;
/** 触发「完整度不足」的覆盖阈值 */
const COVERAGE_THRESHOLD = 0.8;
/** 触发「有效帧不足」的阈值 */
const VALID_FRAME_THRESHOLD = 0.6;

const LEVEL_ORDER: Record<FeedbackItem["level"], number> = {
  bad: 0,
  warn: 1,
  info: 2,
  good: 3,
};

export function buildFeedback(input: FeedbackInput): FeedbackItem[] {
  const items: FeedbackItem[] = [];
  const { jointDeviations, dimensions, durationRatio, coverage, validFrameRatio } = input;

  /* ── 1. 关节级偏差：只报超过阈值的，按偏差从大到小 ── */
  const sorted = [...jointDeviations].sort((a, b) => b.meanAbs - a.meanAbs);
  for (const d of sorted) {
    if (d.meanAbs < JOINT_DEV_THRESHOLD) continue;
    const def = JOINT_MAP[d.joint];
    if (!def) continue;

    const text = jointMessage(d, def.label);
    items.push({
      code: `joint.${d.joint}.${d.meanSigned < 0 ? "under" : "over"}`,
      level: d.meanAbs >= 30 ? "bad" : "warn",
      text,
      metric: round1(d.meanAbs),
      metricUnit: "°",
    });
  }

  /* ── 2. 左右协调性 ── */
  const excessAsym =
    (100 - dimensions.symmetry) / SCORING_CONFIG.symmetryPenalty;
  if (excessAsym > ASYM_THRESHOLD) {
    items.push({
      code: "symmetry.excess",
      level: excessAsym >= 25 ? "bad" : "warn",
      text: `左右动作不对称，两侧角度差比标准平均多 ${round1(excessAsym)}°，注意两侧发力一致`,
      metric: round1(excessAsym),
      metricUnit: "°",
    });
  }

  /* ── 3. 动作幅度 ── */
  const amplitudeRatio = dimensions.amplitude / 100;
  if (amplitudeRatio < AMPLITUDE_THRESHOLD) {
    items.push({
      code: "amplitude.low",
      level: amplitudeRatio < 0.5 ? "bad" : "warn",
      text: `动作幅度整体偏小，关节活动范围只有标准的 ${Math.round(amplitudeRatio * 100)}%`,
      metric: Math.round(amplitudeRatio * 100),
      metricUnit: "%",
    });
  }

  /* ── 4. 节奏 ── */
  if (durationRatio > 1.2) {
    items.push({
      code: "rhythm.slow",
      level: "warn",
      text: `动作节奏偏慢，用时是标准的 ${Math.round(durationRatio * 100)}%，跟不上音乐节拍`,
      metric: Math.round(durationRatio * 100),
      metricUnit: "%",
    });
  } else if (durationRatio < 0.85) {
    items.push({
      code: "rhythm.fast",
      level: "warn",
      text: `动作节奏偏快，用时只有标准的 ${Math.round(durationRatio * 100)}%，可能有动作被跳过`,
      metric: Math.round(durationRatio * 100),
      metricUnit: "%",
    });
  }

  /* ── 5. 完整度 ── */
  if (coverage < COVERAGE_THRESHOLD) {
    items.push({
      code: "completeness.coverage",
      level: coverage < 0.6 ? "bad" : "warn",
      text: `有 ${Math.round((1 - coverage) * 100)}% 的标准动作没有被完整完成，可能中途漏做或动作过短`,
      metric: Math.round(coverage * 100),
      metricUnit: "%",
    });
  }

  /* ── 6. 采集质量：这不是学生的问题，但要明确告知，避免误读分数 ── */
  if (validFrameRatio < VALID_FRAME_THRESHOLD) {
    items.push({
      code: "capture.validFrameRatio",
      level: "info",
      text: `有效识别帧仅 ${Math.round(validFrameRatio * 100)}%，请确保全身入镜、光线充足、不要背对镜头`,
      metric: Math.round(validFrameRatio * 100),
      metricUnit: "%",
    });
  }

  /* ── 7. 偏差最大的那一段单独点名 ── */
  if (input.segmentScores.length > 0) {
    const worst = [...input.segmentScores].sort((a, b) => a.score - b.score)[0];
    if (worst && worst.score < 60 && worst.worstJoint) {
      const label = JOINT_MAP[worst.worstJoint]?.label ?? worst.worstJoint;
      items.push({
        code: "segment.worst",
        level: "warn",
        text: `「${worst.name}」这一段偏差最大，主要问题在${label}（平均差 ${round1(
          worst.worstJointDeviation
        )}°）`,
        metric: round1(worst.score),
        metricUnit: "分",
      });
    }
  }

  /* ── 8. 正面反馈同样要有依据 ── */
  if (items.length === 0 && input.totalScore >= SCORING_CONFIG.bands.excellent) {
    items.push({
      code: "overall.excellent",
      level: "good",
      text: `各关节平均偏差在 ${JOINT_DEV_THRESHOLD}° 以内，动作与标准高度一致`,
      metric: round1(input.totalScore),
      metricUnit: "分",
    });
  }

  if (items.length === 0) {
    items.push({
      code: "overall.ok",
      level: "good",
      text: `未检测到超过阈值的偏差项，总分 ${round1(input.totalScore)} 分`,
      metric: round1(input.totalScore),
      metricUnit: "分",
    });
  }

  // 严重的排前面；同级别按 code 稳定排序，避免每次刷新顺序乱跳
  items.sort((a, b) => {
    const lv = LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level];
    return lv !== 0 ? lv : a.code.localeCompare(b.code);
  });

  return items;
}

/** 按关节类型和偏差方向生成具体到肢体的文案 */
function jointMessage(d: JointDeviation, label: string): string {
  const deg = round1(d.meanAbs);
  const under = d.meanSigned < 0;

  switch (d.joint) {
    case "left_elbow":
    case "right_elbow":
      return under
        ? `${label}抬起角度不足，比标准平均小 ${deg}°`
        : `${label}弯曲过度，比标准平均大 ${deg}°`;
    case "left_knee":
    case "right_knee":
      return under
        ? `${label}关节伸展不充分，比标准平均小 ${deg}°`
        : `${label}弯曲过度，比标准平均大 ${deg}°`;
    case "left_shoulder":
    case "right_shoulder":
      return under
        ? `${label}抬起幅度不够，比标准平均小 ${deg}°`
        : `${label}外展角度偏大，比标准平均大 ${deg}°`;
    case "left_hip":
    case "right_hip":
      return under
        ? `${label}关节打开不足，比标准平均小 ${deg}°`
        : `${label}关节打开过度，比标准平均大 ${deg}°`;
    default:
      return `${label}角度偏离标准 ${deg}°`;
  }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 维度中文名，页面直接复用 */
export { DIMENSION_LABELS };
