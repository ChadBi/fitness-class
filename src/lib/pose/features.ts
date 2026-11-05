/**
 * 单帧特征提取。
 *
 * 只用关节角 + 左右对称差 + 躯干倾角三类特征，理由：
 *  - 角度对拍摄距离不敏感（归一化后进一步消除人体比例差异）；
 *  - 全部可解释，教师能对着数字说「这里差了 20 度」；
 *  - 计算量极小，15fps 实时跑得动。
 *
 * 刻意没有使用手腕/脚踝的绝对坐标：那会把「手抬到多高」和「人站得多远」混在一起。
 */

import { computeJointAngles, torsoTiltDeg } from "./angles";
import { POSE_VISIBILITY_THRESHOLD } from "./config";
import type { NormLandmarks } from "./normalize";
import type { FrameFeatures } from "./types";

/** 左右对称差的四个部位 */
const SYMMETRY_PAIRS = [
  { key: "elbow", left: "left_elbow", right: "right_elbow" },
  { key: "shoulder", left: "left_shoulder", right: "right_shoulder" },
  { key: "hip", left: "left_hip", right: "right_hip" },
  { key: "knee", left: "left_knee", right: "right_knee" },
] as const;

/**
 * 从一帧归一化关键点提取特征。
 *
 * @param pts 归一化后的关键点（null 表示该帧没识别到人）
 * @param t 时间戳（毫秒）
 */
export function extractFeatures(pts: NormLandmarks | null, t: number): FrameFeatures {
  const angles = computeJointAngles(pts, POSE_VISIBILITY_THRESHOLD);
  const asym: FrameFeatures["asym"] = {};

  for (const p of SYMMETRY_PAIRS) {
    const l = angles[p.left];
    const r = angles[p.right];
    if (l === undefined || r === undefined) continue;
    asym[p.key] = Math.abs(l - r);
  }

  return {
    t,
    angles,
    asym,
    torsoTilt: pts ? torsoTiltDeg(pts) : 0,
    validJoints: Object.keys(angles).length,
  };
}

/** 一段序列里至少要有这么多关节才算这一帧可用 */
export const MIN_VALID_JOINTS = 4;

/** 该帧是否足够可信，可用于评分 */
export function isUsableFrame(f: FrameFeatures): boolean {
  return f.validJoints >= MIN_VALID_JOINTS;
}
