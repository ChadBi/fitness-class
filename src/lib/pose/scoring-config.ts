/**
 * 评分规则配置（版本化）。
 *
 * 这里刻意用 TS 常量而不是 JSON 文件：
 *   JSON 要在运行时读磁盘，而生产镜像是 `output: "standalone"`，
 *   Dockerfile 的 runner 阶段并不会 COPY `data/`——线上会直接读不到。
 *   写成 TS 常量在构建期就被打进 bundle，部署零风险。
 *
 * 规则一改必须同时改 `version`，否则历史记录无法区分口径。
 * 本版本为**试验性**规则：权重来自常见教学经验，未经教师集体确认，
 * 因此页面必须展示 EXPERIMENTAL_NOTICE。
 */

import type { DimensionKey } from "./types";

export interface ScoringConfig {
  version: string;
  /** 五个维度的权重，必须合计为 1 */
  weights: Record<DimensionKey, number>;
  /** 每 1° 平均角度差扣多少分（沿用原 AIPE 的 1.2，便于教师理解口径） */
  anglePenalty: number;
  /** 每 1° 额外左右不对称扣多少分 */
  symmetryPenalty: number;
  /** 时间漂移扣分系数：漂移 40% 归零 */
  rhythmPenalty: number;
  /** 有效帧比例低于此值直接判定「无法评分」，不猜分数 */
  minValidFrameRatio: number;
  /** 模板某关节活动范围小于此值时，该关节不参与幅度评分（几乎不动，比值无意义） */
  minTemplateRomDeg: number;
  /** 试验性等级分界（与国标 90/80/60 无关，页面必须说明） */
  bands: { excellent: number; good: number; pass: number };
}

export const SCORING_CONFIG: ScoringConfig = {
  version: "exp-v1",
  weights: {
    posture: 0.35,
    amplitude: 0.2,
    symmetry: 0.15,
    completeness: 0.15,
    rhythm: 0.15,
  },
  anglePenalty: 1.2,
  symmetryPenalty: 2.0,
  rhythmPenalty: 250,
  minValidFrameRatio: 0.3,
  minTemplateRomDeg: 10,
  bands: { excellent: 85, good: 70, pass: 55 },
};

/** 维度中文名 */
export const DIMENSION_LABELS: Record<DimensionKey, string> = {
  posture: "姿态准确度",
  amplitude: "动作幅度",
  symmetry: "左右协调性",
  completeness: "动作完整度",
  rhythm: "节奏一致性",
};

export const DIMENSION_KEYS: readonly DimensionKey[] = [
  "posture",
  "amplitude",
  "symmetry",
  "completeness",
  "rhythm",
];

/** 试验性等级文案。刻意不用「优秀/良好/及格」以外的国标措辞 */
export function experimentalBand(total: number): string {
  const b = SCORING_CONFIG.bands;
  if (total >= b.excellent) return "优秀";
  if (total >= b.good) return "良好";
  if (total >= b.pass) return "合格";
  return "待提高";
}
